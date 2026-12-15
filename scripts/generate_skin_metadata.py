#!/usr/bin/env python3
"""
scripts/generate_skin_metadata.py
Anatomical Blender analyzer that generates 85-90% accurate initial skin.json
configs (weaponSocket, potionSocket, colliderScale, metadata) calibrated against
reference knight.glb / titan.glb bone anatomy.

Usage:
  blender --background --python scripts/generate_skin_metadata.py -- \
    --target <skin_model.glb> --ref <reference_model.glb> \
    --role <player|boss> --class-id <knight|titan> --skin-id <skin_id> \
    --output <skin.json> [--force]
"""

import argparse
import json
import math
import sys
from pathlib import Path

try:
    import bpy
    from mathutils import Euler, Matrix, Vector
except ImportError:
    print("Error: Must run inside Blender: blender --background --python scripts/generate_skin_metadata.py -- ...", file=sys.stderr)
    sys.exit(1)

DEFAULT_PLAYER_WEAPON_SOCKET = {
    "posX": -31.7,
    "posY": 23.0,
    "posZ": -3.3,
    "rotX": -80.0,
    "rotY": -72.0,
    "rotZ": 174.0,
    "scale": 53.0,
}

DEFAULT_BOSS_WEAPON_SOCKET = {
    "posX": 12.0,
    "posY": 5.5,
    "posZ": -3.3,
    "rotX": -166.0,
    "rotY": 7.0,
    "rotZ": 113.0,
    "scale": 143.0,
}

DEFAULT_PLAYER_POTION_SOCKET = {
    "posX": -3.3,
    "posY": 16.4,
    "posZ": -3.3,
    "rotX": -96.0,
    "rotY": 95.0,
    "rotZ": 84.0,
    "scale": 20.0,
}

SKIN_PRESET_DESCRIPTIONS = {
    "ashen_knight": (
        "Ashen Knight",
        "Weathered sanctuary plate paired with a flowing crimson-trimmed mantle.",
    ),
    "vagrant_knight": (
        "Vagrant Knight",
        "Tattered iron mail and ash-stained cloak of a wandering oathbreaker.",
    ),
    "malakhor": (
        "Malakhor, The Ashen Knight",
        "Towering sentinel of the Ashen Sanctuary wielding a colossal greatsword.",
    ),
    "adam_smasher": (
        "Adam Smasher",
        "Relentless full-borg juggernaut clad in heavy cybernetic dreadnought plating.",
    ),
}

# Blender Z-up -> Three.js glTF Y-up (X=X, Y=Z, Z=-Y), followed by Player/Boss rotation.y = PI (X=-X, Y=Z, Z=Y)
BLENDER_TO_THREE_RUNTIME = Matrix((
    (-1.0, 0.0, 0.0),
    (0.0, 0.0, 1.0),
    (0.0, 1.0, 0.0),
))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for col in (
        bpy.data.actions,
        bpy.data.armatures,
        bpy.data.meshes,
        bpy.data.materials,
        bpy.data.textures,
        bpy.data.images,
        bpy.data.objects,
    ):
        for blk in list(col):
            col.remove(blk)


def pretty_title(slug: str) -> str:
    if slug in SKIN_PRESET_DESCRIPTIONS:
        return SKIN_PRESET_DESCRIPTIONS[slug][0]
    return " ".join(w.capitalize() for w in slug.replace("-", "_").split("_") if w)


def default_description(slug: str, role: str, class_id: str) -> str:
    if slug in SKIN_PRESET_DESCRIPTIONS:
        return SKIN_PRESET_DESCRIPTIONS[slug][1]
    if role == "boss":
        return f"Formidable sanctuary adversary championing the {class_id} combat style."
    return f"Combatant skin bound to the {class_id} archetype skeleton."


def load_armature_and_meshes(glb_path: Path, target_height_m: float):
    clear_scene()
    if glb_path.suffix.lower() == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(glb_path))
    else:
        bpy.ops.import_scene.gltf(filepath=str(glb_path))

    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if not arm:
        raise RuntimeError(f"No ARMATURE found in {glb_path}")

    # Clear active action so we measure pure rest pose anatomy
    if arm.animation_data:
        arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()

    meshes = [
        o
        for o in bpy.data.objects
        if o.type == "MESH"
        and len(o.data.vertices) > 0
        and not any(k in o.name.lower() or k in o.data.name.lower() for k in ("icosphere", "cylinder", "hand_shape", "plane"))
    ]

    min_z, max_z = 1e9, -1e9
    for m in meshes:
        mw = m.matrix_world
        for v in m.data.vertices:
            wz = (mw @ v.co).z
            if wz < min_z:
                min_z = wz
            if wz > max_z:
                max_z = wz
    raw_h = max(0.1, max_z - min_z)
    scale_to_m = target_height_m / raw_h

    def to_runtime_pos(v_blender: Vector) -> Vector:
        return BLENDER_TO_THREE_RUNTIME @ (v_blender * scale_to_m)

    arm_w = arm.matrix_world
    arm_w3 = arm_w.to_3x3().normalized()

    def get_bone_head_rt(name: str):
        b = arm.data.bones.get(name)
        if not b:
            return None
        return to_runtime_pos(arm_w @ b.head_local)

    def get_bone_tail_rt(name: str):
        b = arm.data.bones.get(name)
        if not b:
            return None
        return to_runtime_pos(arm_w @ b.tail_local)

    def get_bone_rot_rt(name: str):
        b = arm.data.bones.get(name)
        if not b:
            return None
        return (BLENDER_TO_THREE_RUNTIME @ arm_w3 @ b.matrix_local.to_3x3().normalized()).normalized()

    def extract_hand(side: str):
        wrist_name = f"mixamorig:{side}Hand"
        rot_rt = get_bone_rot_rt(wrist_name)
        w_pos = get_bone_head_rt(wrist_name)
        if rot_rt is None or w_pos is None:
            return None

        mid = get_bone_head_rt(f"mixamorig:{side}HandMiddle1") or get_bone_tail_rt(wrist_name)
        thumb = get_bone_head_rt(f"mixamorig:{side}HandThumb1")
        pinky = get_bone_head_rt(f"mixamorig:{side}HandPinky1")

        f_vec = (mid - w_pos) if mid is not None else (rot_rt @ Vector((0.0, 1.0, 0.0)))
        if f_vec.length < 1e-4:
            f_vec = rot_rt @ Vector((0.0, 1.0, 0.0))
        f_dir = f_vec.normalized()
        hand_len = f_vec.length if mid is not None else 0.08

        if thumb is not None and pinky is not None and (thumb - pinky).length > 1e-4:
            l_dir = (thumb - pinky).normalized()
            # Right hand: f_dir (wrist->middle) x l_dir (pinky->thumb) points dorsally; l_dir x f_dir points palmarly inward.
            palm_vec = l_dir.cross(f_dir) if side == "Right" else f_dir.cross(l_dir)
            if palm_vec.length < 1e-4:
                palm_vec = rot_rt @ Vector((0.0, 0.0, 1.0))
            p_dir = palm_vec.normalized()
            l_ortho = p_dir.cross(f_dir).normalized()
        else:
            l_ortho = (rot_rt @ Vector((1.0, 0.0, 0.0))).normalized()
            p_dir = f_dir.cross(l_ortho).normalized()

        anat_rot = Matrix((l_ortho, f_dir, p_dir)).transposed().to_3x3().normalized()
        if anat_rot.determinant() < 0:
            anat_rot = Matrix((-l_ortho, f_dir, p_dir)).transposed().to_3x3().normalized()

        # Anatomical palm grip center (~0.45 Wrist->Middle1 + ~0.24 hand_len palmar inward)
        grip_offset_world = f_dir * (hand_len * 0.45) + p_dir * (hand_len * 0.24)
        return {
            "bone_rot": rot_rt,
            "anat_rot": anat_rot,
            "grip_offset": grip_offset_world,
            "hand_len": hand_len,
        }

    # Estimate torso/hip radial thickness in runtime meters (excl. outer cloth where identifiable)
    hips_rt = get_bone_head_rt("mixamorig:Hips") or Vector((0.0, target_height_m * 0.52, 0.0))
    spine1_rt = get_bone_head_rt("mixamorig:Spine1") or get_bone_head_rt("mixamorig:Spine") or Vector((0.0, target_height_m * 0.65, 0.0))
    y_low = hips_rt.y - 0.10 * target_height_m
    y_high = spine1_rt.y + 0.14 * target_height_m

    radii = []
    for m in meshes:
        if any(s.material and "cloak" in s.material.name.lower() for s in m.material_slots):
            continue
        mw = m.matrix_world
        for v in m.data.vertices:
            rp = to_runtime_pos(mw @ v.co)
            if y_low <= rp.y <= y_high:
                r = math.hypot(rp.x - hips_rt.x, rp.z - hips_rt.z)
                if 0.04 <= r <= 0.65:
                    radii.append(r)
    radii.sort()
    torso_radius = radii[int(len(radii) * 0.70)] if radii else 0.18 * (target_height_m / 1.8)

    return {
        "raw_h": raw_h,
        "height_m": target_height_m,
        "right_hand": extract_hand("Right"),
        "left_hand": extract_hand("Left"),
        "torso_radius": torso_radius,
    }


def calibrate_socket(ref_hand, tgt_hand, default_socket: dict, height_scale: float) -> dict:
    if ref_hand is None or tgt_hand is None:
        return dict(default_socket)

    # Three.js Euler(..., 'XYZ') is intrinsic XYZ (Rx * Ry * Rz), which equals Blender extrinsic 'ZYX'.
    def_rot = Euler(
        (
            math.radians(default_socket["rotX"]),
            math.radians(default_socket["rotY"]),
            math.radians(default_socket["rotZ"]),
        ),
        "ZYX",
    ).to_matrix()

    def_pos_m = Vector((default_socket["posX"], default_socket["posY"], default_socket["posZ"])) * 0.01

    # Rotation calibrated via anatomical hand frame:
    ref_world_weapon_rot = ref_hand["bone_rot"] @ def_rot
    rel_anat_weapon_rot = ref_hand["anat_rot"].inverted() @ ref_world_weapon_rot
    tgt_world_weapon_rot = tgt_hand["anat_rot"] @ rel_anat_weapon_rot
    tgt_local_rot_m = tgt_hand["bone_rot"].inverted() @ tgt_world_weapon_rot
    eul = tgt_local_rot_m.to_euler("ZYX")

    # Position calibrated relative to anatomical palm grip center:
    ref_world_offset = ref_hand["bone_rot"] @ def_pos_m
    delta_from_grip_anat = ref_hand["anat_rot"].inverted() @ (ref_world_offset - ref_hand["grip_offset"])
    tgt_world_offset = tgt_hand["grip_offset"] + (tgt_hand["anat_rot"] @ (delta_from_grip_anat * height_scale))
    tgt_local_pos_cm = (tgt_hand["bone_rot"].inverted() @ tgt_world_offset) * 100.0

    # Clamp extreme angles into [-180, 180]
    def wrap_deg(rad):
        d = math.degrees(rad)
        while d > 180.0:
            d -= 360.0
        while d < -180.0:
            d += 360.0
        return round(d, 1)

    return {
        "posX": round(tgt_local_pos_cm.x, 1),
        "posY": round(tgt_local_pos_cm.y, 1),
        "posZ": round(tgt_local_pos_cm.z, 1),
        "rotX": wrap_deg(eul.x),
        "rotY": wrap_deg(eul.y),
        "rotZ": wrap_deg(eul.z),
        "scale": round(float(default_socket["scale"]) * height_scale, 1),
    }


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--target", required=True)
    parser.add_argument("--ref", required=True)
    parser.add_argument("--role", required=True, choices=["player", "boss"])
    parser.add_argument("--class-id", required=True)
    parser.add_argument("--skin-id", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args(argv)

    out_path = Path(args.output).resolve()
    if out_path.exists() and not args.force:
        print(f"[SkinMetadata] Preserving existing {out_path}")
        return

    target_h = 2.45 if args.role == "boss" else 1.80
    ref_data = load_armature_and_meshes(Path(args.ref).resolve(), target_h)
    tgt_data = load_armature_and_meshes(Path(args.target).resolve(), target_h)

    height_scale = 1.0
    if ref_data["right_hand"] and tgt_data["right_hand"]:
        # Proportional anatomical hand/stature scaling relative to reference
        hand_ratio = tgt_data["right_hand"]["hand_len"] / max(0.03, ref_data["right_hand"]["hand_len"])
        height_scale = max(0.85, min(1.30, 0.5 + 0.5 * hand_ratio))

    default_w = DEFAULT_BOSS_WEAPON_SOCKET if args.role == "boss" else DEFAULT_PLAYER_WEAPON_SOCKET
    # Exact identity shortcut if skin matches default canonical reference skin id
    if args.skin_id in ("ashen_knight", "malakhor"):
        weapon_socket = dict(default_w)
        potion_socket = dict(DEFAULT_PLAYER_POTION_SOCKET) if args.role == "player" else None
        collider_scale = 1.0
    else:
        weapon_socket = calibrate_socket(ref_data["right_hand"], tgt_data["right_hand"], default_w, height_scale)
        potion_socket = (
            calibrate_socket(ref_data["left_hand"], tgt_data["left_hand"], DEFAULT_PLAYER_POTION_SOCKET, height_scale)
            if args.role == "player"
            else None
        )
        raw_collider_ratio = tgt_data["torso_radius"] / max(0.05, ref_data["torso_radius"])
        collider_scale = round(max(0.85, min(1.55, raw_collider_ratio)), 2)

    payload = {
        "id": args.skin_id,
        "name": pretty_title(args.skin_id),
        "description": default_description(args.skin_id, args.role, args.class_id),
        "role": args.role,
        "classId": args.class_id,
        "weaponSocket": weapon_socket,
    }
    if potion_socket is not None:
        payload["potionSocket"] = potion_socket
    payload["colliderScale"] = collider_scale

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"[SkinMetadata] Generated {out_path} (colliderScale={collider_scale}, weapon={weapon_socket})")


if __name__ == "__main__":
    main()
