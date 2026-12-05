#!/usr/bin/env python3
"""
scripts/prepare_base_model.py
Dynamic, model-agnostic Blender pre-processor that converts any downloaded
3D character (.glb / .gltf / .fbx) into a clean, lightweight, Mixamo-mapped
`base.glb` ready for `scripts/process_mixamo.py`.

Features:
  - Dynamic humanoid bone auto-renaming to `mixamorig:*` (Rigify, UE, Sketchfab, .x_NN, etc.)
  - Automatic detection & preservation of secondary cloth/cloak chains (c_tail, cloak, cape, etc.)
  - Optional stripping of unwanted materials/meshes (e.g. --strip-mat roses_mat)
  - Optional mesh decimation to hit a target triangle budget (--target-tris 25000)
  - Automatic texture downscaling (--max-tex 512) to keep GLB size lightweight

Usage:
  blender --background --python scripts/prepare_base_model.py -- \\
    --input <raw_model.glb> --output assets/raw/players/<id>/base.glb \\
    [--target-tris 25000] [--max-tex 512] [--strip-mat roses_mat]
"""

import argparse
import re
import sys
from pathlib import Path

try:
    import bpy
except ImportError:
    bpy = None


CLOTH_BONE_RE = re.compile(r"(^dyn_(?:cape|skirt|hair|acc)_|c_tail|cloak|cape|cloth|scarf|ribbon|skirt)", re.IGNORECASE)


def _strip_bone_affixes(name: str) -> tuple[str, str]:
    """Returns (clean_core_lower, side_hint) where side_hint is 'Left', 'Right', or ''."""
    s = name.strip()
    if s.lower().startswith("mixamorig:"):
        s = s[10:]
    elif s.lower().startswith("mixamorig"):
        s = s[9:]

    # Remove common rig prefixes
    s = re.sub(r"^(DEF-|ORG-|MCH-|Bip\d+_|ValveBiped_|Armature_)", "", s, flags=re.IGNORECASE)
    # Remove trailing .x_41 / .001 / _01
    s = re.sub(r"\.x_\d+$", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\.\d{3}$", "", s)

    side = ""
    if re.search(r"(^|[._\-])(l|left)([._\-]|\d|$)", s, re.IGNORECASE) or "left" in s.lower():
        side = "Left"
    elif re.search(r"(^|[._\-])(r|right)([._\-]|\d|$)", s, re.IGNORECASE) or "right" in s.lower():
        side = "Right"

    core = re.sub(r"(^|[._\-])(left|right|l|r)([._\-]|$)", "_", s, flags=re.IGNORECASE)
    core = re.sub(r"[^a-z0-9]+", "_", core.lower()).strip("_")
    return core, side


def normalize_armature_bones(armature_obj) -> dict[str, str]:
    """
    Dynamically maps humanoid bones on any armature to `mixamorig:*` names
    while leaving secondary cloth/cloak chains intact.
    Returns a dict of {old_name: new_name} for renamed bones.
    """
    if armature_obj is None or armature_obj.type != "ARMATURE":
        return {}

    bones = armature_obj.data.bones
    # Skip if already predominantly Mixamo-named
    mixamo_count = sum(1 for b in bones if b.name.startswith("mixamorig:"))
    if mixamo_count >= 15:
        return {}

    renamed: dict[str, str] = {}
    used_targets = {b.name for b in bones}

    # Exact core token -> Mixamo suffix
    NO_SIDE_MAP = {
        "hips": "Hips",
        "pelvis": "Hips",
        "hip": "Hips",
        "spine": "Spine",
        "spine_01": "Spine",
        "spine1": "Spine1",
        "spine_02": "Spine1",
        "spine2": "Spine2",
        "spine_03": "Spine2",
        "chest": "Spine2",
        "upper_chest": "Spine2",
        "upperchest": "Spine2",
        "neck": "Neck",
        "neck_01": "Neck",
        "head": "Head",
    }

    SIDE_MAP = {
        "clavicle": "Shoulder",
        "shoulder": "Shoulder",
        "collar": "Shoulder",
        "upperarm": "Arm",
        "upper_arm": "Arm",
        "arm": "Arm",
        "forearm": "ForeArm",
        "lowerarm": "ForeArm",
        "lower_arm": "ForeArm",
        "hand": "Hand",
        "wrist": "Hand",
        "thigh": "UpLeg",
        "upleg": "UpLeg",
        "upperleg": "UpLeg",
        "upper_leg": "UpLeg",
        "calf": "Leg",
        "shin": "Leg",
        "lowerleg": "Leg",
        "lower_leg": "Leg",
        "leg": "Leg",
        "foot": "Foot",
        "ankle": "Foot",
        "toe": "ToeBase",
        "toebase": "ToeBase",
        "toe_base": "ToeBase",
        "ball": "ToeBase",
    }

    FINGERS = ("thumb", "index", "middle", "ring", "pinky", "little")

    for bone in list(bones):
        if bone.name.startswith("mixamorig:") or CLOTH_BONE_RE.search(bone.name):
            continue

        core, side = _strip_bone_affixes(bone.name)
        if not side and abs(bone.head_local.x) > 0.02:
            # Blender armature local +X is character's left in many GLTF rigs, -X in others;
            # only infer side when name lacked a side token
            side = "Left" if bone.head_local.x > 0 else "Right"

        target_suffix = None
        if core in NO_SIDE_MAP:
            target_suffix = NO_SIDE_MAP[core]
        elif side and core in SIDE_MAP:
            target_suffix = f"{side}{SIDE_MAP[core]}"
        elif side:
            # Check finger bones like thumb_01, index_1, pinky_02
            for f_name in FINGERS:
                m = re.match(rf"^{f_name}_?0?([1-4])$", core)
                if m:
                    f_cap = "Pinky" if f_name == "little" else f_name.capitalize()
                    target_suffix = f"{side}Hand{f_cap}{m.group(1)}"
                    break

        if not target_suffix:
            continue

        target_name = f"mixamorig:{target_suffix}"
        if target_name in used_targets:
            continue

        old_name = bone.name
        bone.name = target_name
        used_targets.add(target_name)
        renamed[old_name] = target_name

    # Ensure cloth root bones are parented under mixamorig:Spine (or Hips) if orphaned at root
    spine_bone = armature_obj.data.bones.get("mixamorig:Spine") or armature_obj.data.bones.get("mixamorig:Hips")
    if spine_bone and any(CLOTH_BONE_RE.search(b.name) for b in armature_obj.data.bones):
        bpy.context.view_layer.objects.active = armature_obj
        bpy.ops.object.mode_set(mode="EDIT")
        edit_bones = armature_obj.data.edit_bones
        e_spine = edit_bones.get(spine_bone.name)
        if e_spine:
            for eb in edit_bones:
                if CLOTH_BONE_RE.search(eb.name) and eb.parent is None:
                    eb.parent = e_spine
        bpy.ops.object.mode_set(mode="OBJECT")

    return renamed


def detect_cloth_chains(armature_obj) -> list[list[str]]:
    """
    Dynamically discovers secondary cloth/cloak bone chains on any armature,
    returning each chain ordered from root to tip.
    """
    if armature_obj is None or armature_obj.type != "ARMATURE":
        return []

    cloth_bones = {
        b.name: b
        for b in armature_obj.data.bones
        if not b.name.startswith("mixamorig:") and CLOTH_BONE_RE.search(b.name)
    }
    if not cloth_bones:
        return []

    # Roots are cloth bones whose parent is NOT a cloth bone
    roots = [
        b for b in cloth_bones.values()
        if b.parent is None or b.parent.name not in cloth_bones
    ]

    chains: list[list[str]] = []
    for root in roots:
        chain = [root.name]
        curr = root
        while True:
            cloth_children = [c for c in curr.children if c.name in cloth_bones]
            if not cloth_children:
                break
            curr = cloth_children[0]
            chain.append(curr.name)
        chains.append(chain)

    return chains


def _run_cli():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Dynamic raw model normalizer -> base.glb")
    parser.add_argument("--input", required=True, help="Raw .glb/.gltf/.fbx input path")
    parser.add_argument("--output", required=True, help="Output normalized base.glb path")
    parser.add_argument("--target-tris", type=int, default=25000, help="Target total triangle budget")
    parser.add_argument("--max-tex", type=int, default=512, help="Max texture dimension (px)")
    parser.add_argument("--strip-mat", action="append", default=[], help="Material name substring to strip")
    parser.add_argument("--strip-mesh", action="append", default=["icosphere"], help="Mesh name substring to strip")
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    inp = Path(args.input).resolve()
    out = Path(args.output).resolve()

    if inp.suffix.lower() == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(inp))
    else:
        bpy.ops.import_scene.gltf(filepath=str(inp))

    # Strip unwanted meshes/materials
    strip_mats = [m.lower() for m in args.strip_mat]
    strip_meshes = [m.lower() for m in args.strip_mesh]
    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            continue
        lower_name = obj.name.lower()
        mat_hit = any(
            slot.material and any(sm in slot.material.name.lower() for sm in strip_mats)
            for slot in obj.material_slots
        )
        mesh_hit = any(sm in lower_name for sm in strip_meshes)
        if mat_hit or mesh_hit:
            bpy.data.objects.remove(obj, do_unlink=True)

    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm:
        renamed = normalize_armature_bones(arm)
        chains = detect_cloth_chains(arm)
        print(f"[PrepareBase] Renamed {len(renamed)} bones to mixamorig:*, detected {len(chains)} cloth chain(s): {chains}")

    # Decimate meshes proportionally if above target_tris
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    total_tris = sum(len(o.data.polygons) for o in meshes)
    if args.target_tris > 0 and total_tris > args.target_tris:
        ratio = max(0.08, args.target_tris / float(total_tris))
        for obj in meshes:
            if len(obj.data.polygons) > 300:
                mod = obj.modifiers.new(name="AutoDecimate", type="DECIMATE")
                mod.ratio = ratio
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.modifier_apply(modifier=mod.name)

    # Downscale oversized packed/loaded textures
    if args.max_tex > 0:
        for img in bpy.data.images:
            w, h = img.size[0], img.size[1]
            if w > args.max_tex or h > args.max_tex:
                scale = args.max_tex / float(max(w, h))
                img.scale(max(1, int(w * scale)), max(1, int(h * scale)))

    # Clear any baked animations from raw download
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    if arm and arm.animation_data:
        arm.animation_data_clear()

    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    print(f"[PrepareBase] Saved {out} ({out.stat().st_size / (1024*1024):.2f} MB)")


if __name__ == "__main__" and bpy is not None:
    _run_cli()
