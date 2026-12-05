#!/usr/bin/env python3
"""
scripts/process_mixamo.py
Headless Blender script to combine a base character FBX with a shared folder of animation FBX clips.
Renames animation clips to standardized game state names BEFORE exporting to GLB, guaranteeing
zero-config runtime compatibility.

CLI Usage:
    blender --background --python scripts/process_mixamo.py -- --base <base_fbx> --anims <anims_dir> --output <output_glb>
    or:
    blender --background --python scripts/process_mixamo.py -- <base_fbx> <anims_dir> <output_glb>
"""

import math
import os
import re
import sys
from pathlib import Path

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from prepare_base_model import detect_cloth_chains, normalize_armature_bones

try:
    import bpy
    from mathutils import Euler, Matrix, Quaternion, Vector
except ImportError:
    print(
        "Error: This script must be run inside Blender in background mode:\n"
        "       blender --background --python scripts/process_mixamo.py -- --base <base_fbx> --anims <anims_dir> --output <output_glb>",
        file=sys.stderr,
    )
    sys.exit(1)


# Standard animation mapping priorities
# Maps standardized game state names to list of candidate action/file name patterns in order of priority
PLAYER_STANDARD_TARGETS = {
    "idle": ["great_sword_idle", "idle"],
    "walk": ["great_sword_walk_forward", "walk"],
    "walk_backward": ["great_sword_walk_backward"],
    "strafe_left": ["great_sword_strafe_left"],
    "strafe_right": ["great_sword_strafe_right"],
    "run": ["great_sword_run", "run"],
    "turn_180": ["great_sword_180_run_turn", "great_sword_180_walk_turn", "180_run_turn"],
    "run_to_stop": ["run_to_stop"],
    "dodge": ["stand_to_roll", "roll"],
    "attack_light": ["great_sword_light_attack", "attack_light"],
    "attack_heavy": ["standing_melee_attack_downward", "great_sword_light_attack"],
    "drinking": ["drinking", "drink"],
    "jumping": ["jumping", "jump"],
    "hit": ["great_sword_impact", "impact", "hit"],
    "death": ["great_sword_impact", "hit", "death", "die"],
}

BOSS_STANDARD_TARGETS = {
    "idle": ["great_sword_idle", "idle"],
    "walking": ["great_sword_walk_forward", "walk"],
    "walk_backward": ["great_sword_walk_backward"],
    "strafe_left": ["great_sword_strafe_left"],
    "strafe_right": ["great_sword_strafe_right"],
    "run": ["great_sword_run", "run"],
    "dodge_front": ["standing_dodge_forward"],
    "dodge_back": ["standing_dodge_backward"],
    "dodge_left": ["standing_dodge_left"],
    "dodge_right": ["standing_dodge_right"],
    "attack_heavy": ["standing_melee_attack_downward", "attack_heavy"],
    "attack_combo": ["standing_melee_combo_attack_ver_2", "combo_attack"],
    "attack_jump": ["standing_melee_run_jump_attack", "jump_attack"],
    "attack_360": ["standing_melee_attack_360_low_heavy_attack", "360_attack"],
    "attack_slide": ["great_sword_slide_attack", "slide_attack"],
    "kick": ["great_sword_kick", "kick"],
    "attack_light": ["great_sword_light_attack"],
    "taunt_battlecry": ["standing_taunt_battlecry", "battlecry", "taunt"],
    "special": ["standing_taunt_battlecry", "standing_melee_attack_360_low_heavy_attack", "attack_360", "special"],
    "hit": ["great_sword_impact", "hit"],
    "die": ["great_sword_impact", "hit", "die", "death"],
}


def normalize_stem(stem: str) -> str:
    """Converts filename stem into clean snake_case."""
    if "|" in stem:
        stem = stem.split("|")[-1]
    s = re.sub(r"[\s\.\-]+", "_", stem)
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s)
    s = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1_\2", s)
    s = re.sub(r"[^a-zA-Z0-9_]+", "_", s)
    s = re.sub(r"_+", "_", s)
    return s.strip("_").lower()


def find_best_action(actions, target_patterns):
    """
    Finds the action that best matches target patterns with length > 2 frames.
    Avoids 1-frame placeholder/base poses.
    """
    # 1. Try patterns with length > 2 frames
    for pat in target_patterns:
        pat_clean = pat.lower().strip("|")
        pat_alnum = re.sub(r"[^a-z0-9]", "", pat_clean)
        for a in actions:
            name_lower = a.name.lower()
            stem_lower = a.get("source_stem", "").lower()
            length = a.frame_range[1] - a.frame_range[0]
            if length <= 2:
                continue
            if pat.startswith("|") and (name_lower.endswith(pat.lower()) or stem_lower.endswith(pat.lower())):
                return a
            norm_name = normalize_stem(a.name)
            norm_stem = normalize_stem(stem_lower) if stem_lower else ""
            norm_alnum = re.sub(r"[^a-z0-9]", "", norm_name)
            stem_alnum = re.sub(r"[^a-z0-9]", "", norm_stem)
            if pat_alnum and (
                pat_alnum == norm_alnum
                or norm_alnum.endswith(pat_alnum)
                or pat_alnum in norm_alnum
                or (stem_alnum and (pat_alnum == stem_alnum or stem_alnum.endswith(pat_alnum) or pat_alnum in stem_alnum))
            ):
                return a

    # 2. Relax length check if nothing found
    for pat in target_patterns:
        pat_clean = pat.lower().strip("|")
        pat_alnum = re.sub(r"[^a-z0-9]", "", pat_clean)
        for a in actions:
            name_lower = a.name.lower()
            if pat.startswith("|") and name_lower.endswith(pat.lower()):
                return a
            norm_name = normalize_stem(a.name)
            norm_alnum = re.sub(r"[^a-z0-9]", "", norm_name)
            if pat_alnum and (pat_alnum == norm_alnum or norm_alnum.endswith(pat_alnum) or pat_alnum in norm_alnum):
                return a

    return None


def parse_args():
    # Collect args passed after '--'
    if "--" in sys.argv:
        raw_args = sys.argv[sys.argv.index("--") + 1 :]
    else:
        raw_args = []

    base_fbx = None
    anims_dir = None
    output_glb = None
    category = "auto"
    preserve_raw_rig = False

    i = 0
    while i < len(raw_args):
        arg = raw_args[i]
        if arg in ("--base", "-b") and i + 1 < len(raw_args):
            base_fbx = raw_args[i + 1]
            i += 2
        elif arg in ("--anims", "-a") and i + 1 < len(raw_args):
            anims_dir = raw_args[i + 1]
            i += 2
        elif arg in ("--output", "-o") and i + 1 < len(raw_args):
            output_glb = raw_args[i + 1]
            i += 2
        elif arg in ("--category", "-c") and i + 1 < len(raw_args):
            category = raw_args[i + 1].lower()
            i += 2
        elif arg == "--preserve-raw-rig":
            preserve_raw_rig = True
            i += 1
        else:
            # Positional arguments fallback
            if base_fbx is None:
                base_fbx = arg
            elif anims_dir is None:
                anims_dir = arg
            elif output_glb is None:
                output_glb = arg
            i += 1

    if not base_fbx or not output_glb:
        print(
            "Error: Missing required arguments.\n"
            "Usage: blender --background --python scripts/process_mixamo.py -- "
            "--base <base_fbx> --anims <anims_dir> --output <output_glb> [--preserve-raw-rig]",
            file=sys.stderr,
        )
        sys.exit(1)

    base_path = Path(base_fbx).resolve()
    anims_path = Path(anims_dir).resolve() if anims_dir else None
    output_path = Path(output_glb).resolve()

    if category == "auto" and anims_path:
        anims_str = str(anims_path).lower()
        if "player" in anims_str:
            category = "player"
        elif "boss" in anims_str:
            category = "boss"

    return base_path, anims_path, output_path, category, preserve_raw_rig


def clear_scene():
    """Wipes the Blender scene to factory defaults and frees all data blocks."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for block in list(bpy.data.actions):
        bpy.data.actions.remove(block)
    for block in list(bpy.data.armatures):
        bpy.data.armatures.remove(block)
    for block in list(bpy.data.meshes):
        bpy.data.meshes.remove(block)
    for block in list(bpy.data.materials):
        bpy.data.materials.remove(block)
    for block in list(bpy.data.textures):
        bpy.data.textures.remove(block)
    for block in list(bpy.data.images):
        bpy.data.images.remove(block)
    for block in list(bpy.data.objects):
        bpy.data.objects.remove(block)


def find_main_armature():
    """Finds the primary character armature."""
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    if not armatures:
        return None
    for arm in armatures:
        if arm.parent is None:
            return arm
    return armatures[0]


# ---------------------------------------------------------------------------
# Cách B: Orthonormal World-Space Retargeting + Baked Blender Cloak Physics
# ---------------------------------------------------------------------------

RETARGET_BONES = [
    "mixamorig:Hips",
    "mixamorig:Spine",
    "mixamorig:Spine1",
    "mixamorig:Spine2",
    "mixamorig:Neck",
    "mixamorig:Head",
    "mixamorig:LeftShoulder",
    "mixamorig:LeftArm",
    "mixamorig:LeftForeArm",
    "mixamorig:LeftHand",
    "mixamorig:RightShoulder",
    "mixamorig:RightArm",
    "mixamorig:RightForeArm",
    "mixamorig:RightHand",
    "mixamorig:LeftUpLeg",
    "mixamorig:LeftLeg",
    "mixamorig:LeftFoot",
    "mixamorig:LeftToeBase",
    "mixamorig:RightUpLeg",
    "mixamorig:RightLeg",
    "mixamorig:RightFoot",
    "mixamorig:RightToeBase",
]

LOOPING_CLIPS = {"idle", "walk", "walk_backward", "strafe_left", "strafe_right", "run"}


def _reset_armature_pose(arm):
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _compute_hand_axis(arm, side):
    pinky = arm.data.bones.get(f"mixamorig:{side}HandPinky1")
    thumb = arm.data.bones.get(f"mixamorig:{side}HandThumb1")
    if not pinky or not thumb:
        return None
    arm_m = arm.matrix_world.to_3x3().normalized()
    p_pos = arm_m @ pinky.head_local
    t_pos = arm_m @ thumb.head_local
    v = t_pos - p_pos
    if v.length < 1e-5:
        return None
    return v.normalized()


def _retarget_and_bake_action(src_arm, src_action, tgt_arm, std_name, cloth_chains, preserve_cloth_bones=False):
    """Retargets Mixamo src_action onto tgt_arm (preserving original rig + weights)
    and optionally bakes 2-pass damped cloth physics onto cloth chains when not preserving raw cloth."""
    if not src_arm.animation_data:
        src_arm.animation_data_create()
    src_arm.animation_data.action = src_action
    if hasattr(src_arm.animation_data, "action_slot") and hasattr(src_action, "slots") and len(src_action.slots) > 0:
        src_arm.animation_data.action_slot = src_action.slots[0]

    # Calibrate source rest world matrices from identity pose
    saved_src_act = src_arm.animation_data.action
    src_arm.animation_data.action = None
    _reset_armature_pose(src_arm)
    bpy.context.view_layer.update()

    src_arm_w = src_arm.matrix_world.copy()
    src_arm_w3 = src_arm_w.to_3x3().normalized()
    tgt_arm_w = tgt_arm.matrix_world.copy()
    tgt_arm_w3 = tgt_arm_w.to_3x3().normalized()

    src_rest_rot = {}
    for b in src_arm.data.bones:
        src_rest_rot[b.name] = src_arm_w3 @ b.matrix_local.to_3x3().normalized()

    tgt_rest_rot = {}
    for b in tgt_arm.data.bones:
        tgt_rest_rot[b.name] = tgt_arm_w3 @ b.matrix_local.to_3x3().normalized()

    # Detect 1-spine rig (e.g. forgotten_knight has Spine but no Spine1/Spine2)
    single_spine = (
        "mixamorig:Spine" in tgt_arm.data.bones
        and "mixamorig:Spine1" not in tgt_arm.data.bones
        and "mixamorig:Spine2" in src_arm.data.bones
    )

    # Align target rest pose bone directions to Mixamo T-Pose (fixes A-pose -> T-pose double folding)
    hand_axes_tgt = {f"mixamorig:{s}Hand": _compute_hand_axis(tgt_arm, s) for s in ("Left", "Right")}
    hand_axes_src = {f"mixamorig:{s}Hand": _compute_hand_axis(src_arm, s) for s in ("Left", "Right")}
    aligned_tgt_rest = {}
    for bname, t_rot in tgt_rest_rot.items():
        src_lookup = "mixamorig:Spine2" if (bname == "mixamorig:Spine" and single_spine) else bname
        if src_lookup in src_rest_rot:
            tgt_y = (t_rot @ Vector((0.0, 1.0, 0.0))).normalized()
            src_y = (src_rest_rot[src_lookup] @ Vector((0.0, 1.0, 0.0))).normalized()
            q_dir = tgt_y.rotation_difference(src_y)
            r_mat = q_dir.to_matrix() @ t_rot
            t_ax = hand_axes_tgt.get(bname)
            s_ax = hand_axes_src.get(bname)
            if t_ax is not None and s_ax is not None:
                t_ax_al = q_dir.to_matrix() @ t_ax
                t_proj = t_ax_al - src_y * t_ax_al.dot(src_y)
                s_proj = s_ax - src_y * s_ax.dot(src_y)
                if t_proj.length > 1e-4 and s_proj.length > 1e-4:
                    q_twist = t_proj.normalized().rotation_difference(s_proj.normalized())
                    r_mat = q_twist.to_matrix() @ r_mat
            aligned_tgt_rest[bname] = r_mat

    src_hips_b = src_arm.data.bones.get("mixamorig:Hips")
    tgt_hips_b = tgt_arm.data.bones.get("mixamorig:Hips")
    src_hips_z = (src_arm_w @ src_hips_b.head_local).z if src_hips_b else 1.0
    tgt_hips_z = (tgt_arm_w @ tgt_hips_b.head_local).z if tgt_hips_b else 1.0
    hips_scale = tgt_hips_z / max(0.01, src_hips_z)

    # Restore source action
    src_arm.animation_data.action = saved_src_act
    if hasattr(src_arm.animation_data, "action_slot") and hasattr(src_action, "slots") and len(src_action.slots) > 0:
        src_arm.animation_data.action_slot = src_action.slots[0]

    # Prepare target action
    new_act = bpy.data.actions.new(name=std_name)
    new_act.use_fake_user = True
    tgt_arm.animation_data.action = new_act
    _reset_armature_pose(tgt_arm)

    f_start = int(round(src_action.frame_range[0]))
    f_end = int(round(src_action.frame_range[1]))
    if f_end <= f_start:
        f_end = f_start + 1
    fps = float(bpy.context.scene.render.fps or 24.0)
    dt = 1.0 / max(1.0, fps)

    # Sort active bones strictly parent-before-child so computed_world_rot is always exact
    def _bone_depth(bone_name):
        b = tgt_arm.data.bones.get(bone_name)
        d = 0
        while b and b.parent:
            d += 1
            b = b.parent
        return d

    active_bones = sorted(
        [b for b in RETARGET_BONES if b in tgt_arm.pose.bones],
        key=_bone_depth,
    )
    cloth_bone_chains = [
        [tgt_arm.pose.bones[cname] for cname in chain if cname in tgt_arm.pose.bones]
        for chain in cloth_chains
    ]
    cloth_bone_chains = [c for c in cloth_bone_chains if c]
    spine_pb = tgt_arm.pose.bones.get("mixamorig:Spine") or tgt_arm.pose.bones.get("mixamorig:Hips")
    prev_quats = {}
    first_quats = {}
    first_hips_loc = None
    is_loop = std_name in LOOPING_CLIPS

    # Pass 1: Retarget core skeleton onto zero-based frames [0 .. n_frames-1]
    n_frames = (f_end - f_start) + 1
    spine_positions = []
    spine_forwards = []
    spine_rights = []

    for idx in range(n_frames):
        src_f = f_start + idx
        out_f = idx
        bpy.context.scene.frame_set(src_f)
        bpy.context.view_layer.update()

        computed_world_rot = {}
        loop_blend = 0.0
        if is_loop and n_frames >= 4:
            if idx == n_frames - 1:
                loop_blend = 1.0
            elif idx == n_frames - 2:
                loop_blend = 0.45

        for bname in active_bones:
            tgt_pb = tgt_arm.pose.bones[bname]
            src_lookup = "mixamorig:Spine2" if (bname == "mixamorig:Spine" and single_spine) else bname
            src_pb = src_arm.pose.bones.get(src_lookup)
            if not src_pb:
                continue

            src_pose_rot = src_arm_w3 @ src_pb.matrix.to_3x3().normalized()
            delta_rot = src_pose_rot @ src_rest_rot[src_lookup].inverted()

            # Soft-damp shoulders slightly so pauldrons stay clean while hands clasp
            if bname in ("mixamorig:LeftShoulder", "mixamorig:RightShoulder"):
                delta_q = Quaternion((1.0, 0.0, 0.0, 0.0)).slerp(delta_rot.to_quaternion(), 0.85)
                delta_rot = delta_q.to_matrix()

            tgt_world_rot = delta_rot @ aligned_tgt_rest.get(bname, tgt_rest_rot[bname])
            computed_world_rot[bname] = tgt_world_rot

            # Convert desired world rotation into local bone quaternion using analytical parent_w3
            if tgt_pb.parent:
                parent_w3 = computed_world_rot.get(
                    tgt_pb.parent.name,
                    tgt_arm_w3 @ tgt_pb.parent.bone.matrix_local.to_3x3().normalized(),
                )
                bone_rest_rel = tgt_pb.parent.bone.matrix_local.to_3x3().inverted() @ tgt_pb.bone.matrix_local.to_3x3()
                local_m3 = bone_rest_rel.inverted() @ parent_w3.inverted() @ tgt_world_rot
            else:
                bone_rest_m3 = tgt_pb.bone.matrix_local.to_3x3()
                local_m3 = bone_rest_m3.inverted() @ tgt_arm_w3.inverted() @ tgt_world_rot

            tgt_pb.rotation_mode = "QUATERNION"
            q_local = local_m3.to_quaternion().normalized()
            if idx == 0:
                first_quats[bname] = q_local.copy()
            elif loop_blend > 0.0 and bname in first_quats:
                q_target = first_quats[bname]
                if q_local.dot(q_target) < 0.0:
                    q_target = -q_target
                q_local = q_local.slerp(q_target, loop_blend).normalized()

            if bname in prev_quats and prev_quats[bname].dot(q_local) < 0.0:
                q_local = -q_local
            prev_quats[bname] = q_local.copy()
            tgt_pb.rotation_quaternion = q_local
            tgt_pb.keyframe_insert(data_path="rotation_quaternion", frame=out_f)

            if bname == "mixamorig:Hips":
                src_hips_pos = src_arm_w @ src_pb.head
                tgt_hips_rest = tgt_arm_w @ tgt_pb.bone.head_local
                desired_w = Vector((
                    src_hips_pos.x * hips_scale,
                    src_hips_pos.y * hips_scale,
                    src_hips_pos.z * hips_scale,
                ))
                delta_w = desired_w - tgt_hips_rest
                h_loc = tgt_pb.bone.matrix_local.to_3x3().inverted() @ (tgt_arm_w3.inverted() @ delta_w)
                if idx == 0:
                    first_hips_loc = h_loc.copy()
                elif loop_blend > 0.0 and first_hips_loc is not None:
                    h_loc = h_loc.lerp(first_hips_loc, loop_blend)
                tgt_pb.location = h_loc
                tgt_pb.keyframe_insert(data_path="location", frame=out_f)

        # Record world spine trajectory (computed directly from Hips/Spine world)
        sw_rot = computed_world_rot.get("mixamorig:Spine") or computed_world_rot.get("mixamorig:Hips") or tgt_arm_w3
        hips_pb = tgt_arm.pose.bones.get("mixamorig:Hips")
        spine_pos = (tgt_arm_w @ hips_pb.bone.head_local) if hips_pb else Vector((0.0, 0.0, 1.0))
        if hips_pb:
            spine_pos = spine_pos + (tgt_arm_w3 @ (hips_pb.bone.matrix_local.to_3x3() @ hips_pb.location))
        spine_positions.append(spine_pos)
        fwd = (tgt_arm_w3 @ Vector((0.0, -1.0, 0.0))).normalized()
        rgt = (tgt_arm_w3 @ Vector((1.0, 0.0, 0.0))).normalized()
        hips_w3 = computed_world_rot.get("mixamorig:Hips")
        if hips_w3 is not None:
            fwd_cand = Vector((hips_w3[0][2], hips_w3[1][2], 0.0))
            if fwd_cand.length > 0.1:
                fwd = fwd_cand.normalized()
                rgt = Vector((fwd.y, -fwd.x, 0.0)).normalized()
        spine_forwards.append(fwd)
        spine_rights.append(rgt)

    # Pass 2: Bake clean minimal rest-drape base onto cloth chains unless preserving raw dyn_* bones untouched
    if (not preserve_cloth_bones) and cloth_bone_chains and len(spine_positions) >= 2:
        # Only Link 0 gets shoulder clearance loft so lower links hang smoothly without scorpion-tail upward curl
        base_loft_weights = [1.0, 0.12, -0.06, -0.08]
        wave_amp_weights = [0.25, 0.45, 0.68, 0.88]

        # Minimal base profile: (base_pitch_rad, pitch_wave_rad, base_roll_rad, roll_wave_rad, wave_cycles)
        CLIP_WAVE_PROFILES = {
            "idle": (0.10, 0.06, 0.0, 0.04, 1),
            "walk": (0.18, 0.08, 0.0, 0.05, 2),
            "walking": (0.18, 0.08, 0.0, 0.05, 2),
            "walk_backward": (0.16, 0.06, 0.0, 0.06, 2),
            "strafe_left": (0.15, 0.07, 0.16, 0.06, 2),
            "strafe_right": (0.15, 0.07, -0.16, 0.06, 2),
            "run": (0.26, 0.10, 0.0, 0.06, 2),
            "run_to_stop": (0.16, 0.08, 0.0, 0.05, 1),
            "turn_180": (0.18, 0.08, 0.14, 0.07, 1),
            "dodge": (0.26, 0.10, 0.0, 0.06, 1),
            "dodge_front": (0.26, 0.10, 0.0, 0.06, 1),
            "dodge_back": (0.18, 0.08, 0.0, 0.06, 1),
            "dodge_left": (0.18, 0.08, 0.18, 0.07, 1),
            "dodge_right": (0.18, 0.08, -0.18, 0.07, 1),
            "jumping": (0.22, 0.09, 0.0, 0.05, 1),
        }
        base_pitch, pitch_wave, base_roll, roll_wave, wave_cycles = CLIP_WAVE_PROFILES.get(
            std_name, (0.14, 0.07, 0.0, 0.05, 1)
        )

        w_right = (tgt_arm_w3 @ Vector((1.0, 0.0, 0.0))).normalized()
        w_back = (tgt_arm_w3 @ Vector((0.0, 1.0, 0.0))).normalized()

        for chain_idx, cloak_bones in enumerate(cloth_bone_chains):
            n_links = len(cloak_bones)
            local_pitch_axes = []
            local_roll_axes = []
            for c_pb in cloak_bones:
                c_rest_m3 = (tgt_arm_w3 @ c_pb.bone.matrix_local.to_3x3()).normalized()
                inv_c = c_rest_m3.inverted()
                local_pitch_axes.append((inv_c @ w_right).normalized())
                local_roll_axes.append((inv_c @ w_back).normalized())

            prev_cloak_q = [None] * n_links
            vel_p_smooth = 0.0
            vel_r_smooth = 0.0

            for idx in range(n_frames):
                out_f = idx
                prev_idx = (idx - 1) % n_frames if is_loop else max(0, idx - 1)
                vel = (spine_positions[idx] - spine_positions[prev_idx]) / dt
                fwd_speed = vel.dot(spine_forwards[idx])
                side_speed = vel.dot(spine_rights[idx])
                vert_speed = vel.z

                vel_p_target = max(-0.04, fwd_speed * 0.03) + max(0.0, -vert_speed * 0.05)
                vel_r_target = max(-0.18, min(0.18, -side_speed * 0.04))
                vel_p_smooth += (vel_p_target - vel_p_smooth) * 0.35
                vel_r_smooth += (vel_r_target - vel_r_smooth) * 0.35

                t_norm = idx / max(1, n_frames - 1)
                phase = 2.0 * math.pi * wave_cycles * t_norm + chain_idx * 0.4

                for i, c_pb in enumerate(cloak_bones):
                    loft_w = base_loft_weights[min(i, len(base_loft_weights) - 1)]
                    wave_w = wave_amp_weights[min(i, len(wave_amp_weights) - 1)]
                    lag = i * 0.95
                    p_val = (
                        (base_pitch + vel_p_smooth) * loft_w
                        + (
                            pitch_wave * math.sin(phase - lag)
                            + (pitch_wave * 0.30) * math.cos(2.0 * phase - lag * 1.3)
                        ) * wave_w
                    )
                    # Keep every link clear behind the body in baked pose (no inward leg clip)
                    p_val = max(-0.08 if i > 0 else 0.06, min(0.55, p_val))

                    r_val = (
                        (base_roll + vel_r_smooth) * loft_w
                        + roll_wave * math.cos(phase - lag * 0.8) * wave_w
                    )
                    r_val = max(-0.45, min(0.45, r_val))

                    c_pb.rotation_mode = "QUATERNION"
                    q_p = Quaternion(local_pitch_axes[i], p_val)
                    q_r = Quaternion(local_roll_axes[i], r_val)
                    q_cloak = (q_p @ q_r).normalized()
                    if prev_cloak_q[i] is not None and prev_cloak_q[i].dot(q_cloak) < 0.0:
                        q_cloak = -q_cloak
                    prev_cloak_q[i] = q_cloak.copy()
                    c_pb.rotation_quaternion = q_cloak
                    c_pb.keyframe_insert(data_path="rotation_quaternion", frame=out_f)

    return new_act


def main():
    base_fbx, anims_dir, output_glb, category, preserve_raw_rig = parse_args()

    if not base_fbx.exists():
        print(f"Error: Base FBX file not found: {base_fbx}", file=sys.stderr)
        sys.exit(1)

    print(f"[Blender Pipeline] Initializing clean Blender workspace...")
    clear_scene()

    print(f"[Blender Pipeline] Importing base model: {base_fbx.name}")
    if base_fbx.suffix.lower() == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(base_fbx))
    else:
        bpy.ops.import_scene.gltf(filepath=str(base_fbx))

    main_armature = find_main_armature()
    if not main_armature:
        print("Error: Could not find ARMATURE object in base model.", file=sys.stderr)
        sys.exit(1)

    print(f"[Blender Pipeline] Found main armature: '{main_armature.name}' (category: {category}, preserve_raw_rig: {preserve_raw_rig})")

    # Locate all character meshes (supports both single-mesh FBX and multi-mesh GLB), excluding debug artifacts
    char_meshes = [
        o for o in bpy.data.objects
        if o.type == "MESH" and not any(k in o.name.lower() or k in o.data.name.lower() for k in ("icosphere", "hand_shape"))
    ]
    keep_objects = set(char_meshes)
    keep_objects.add(main_armature)
    if main_armature.parent is not None:
        keep_objects.add(main_armature.parent)

    # Purge all extraneous helper geometry, camera/light, and unused nodes
    for obj in list(bpy.data.objects):
        if obj not in keep_objects:
            print(f"[Blender Pipeline] Purging non-character object: '{obj.name}' ({obj.type})")
            bpy.data.objects.remove(obj, do_unlink=True)

    if preserve_raw_rig:
        renamed_bones = {}
        # Clear only residual actions from raw model before merging tracks
        for act in list(bpy.data.actions):
            bpy.data.actions.remove(act)
    else:
        renamed_bones = normalize_armature_bones(main_armature)
        if renamed_bones:
            print(f"[Blender Pipeline] Auto-renamed {len(renamed_bones)} humanoid bones to mixamorig:*")

    cloth_chains = detect_cloth_chains(main_armature)
    uses_custom_retarget = preserve_raw_rig or base_fbx.suffix.lower() in (".glb", ".gltf") or bool(cloth_chains) or bool(renamed_bones)
    if uses_custom_retarget:
        print(f"[Blender Pipeline] Enabling Cach B retargeting (detected {len(cloth_chains)} cloth chain(s): {cloth_chains})")

    # Reset emission on all materials so character doesn't blow out into a blinding white mesh
    for mat in list(bpy.data.materials):
        if mat and mat.node_tree:
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    if "Emission Strength" in node.inputs:
                        node.inputs["Emission Strength"].default_value = 0.0
                    if "Emission Color" in node.inputs:
                        node.inputs["Emission Color"].default_value = (0, 0, 0, 1)

    if not main_armature.animation_data:
        main_armature.animation_data_create()

    # Discover animation files from assets/raw/anims/ (single source of truth)
    anim_files = []
    search_dirs = []

    raw_anims = Path(__file__).resolve().parent.parent / "assets" / "raw" / "anims"
    if raw_anims.exists() and raw_anims.is_dir():
        search_dirs.append(raw_anims)
        shared_dir = raw_anims / "shared"
        if shared_dir.exists() and shared_dir.is_dir():
            search_dirs.append(shared_dir)
        cat_dir = raw_anims / category
        if cat_dir.exists() and cat_dir.is_dir():
            search_dirs.append(cat_dir)
        req_player = raw_anims / "player"
        if req_player.exists() and req_player.is_dir():
            search_dirs.append(req_player)
        req_boss = raw_anims / "boss"
        if req_boss.exists() and req_boss.is_dir():
            search_dirs.append(req_boss)

    if anims_dir and anims_dir.exists() and anims_dir.is_dir():
        search_dirs.append(anims_dir)

    seen_paths = set()
    for s_dir in search_dirs:
        for ext in ("*.fbx", "*.FBX", "*.glb", "*.gltf"):
            for p in s_dir.glob(ext):
                resolved = p.resolve()
                # Exclude T-pose base models and base meshes from animation sources
                if "t-pose" in resolved.name.lower() or resolved.stem.lower() == "base":
                    continue
                if resolved not in seen_paths:
                    seen_paths.add(resolved)
                    anim_files.append(resolved)
    anim_files.sort()

    print(f"[Blender Pipeline] Found {len(anim_files)} animation sources across {len(search_dirs)} directories.")

    all_imported_actions = []
    existing_actions = set(bpy.data.actions)
    existing_objects = set(bpy.context.scene.objects)
    src_arm = None

    for anim_path in anim_files:
        try:
            if anim_path.suffix.lower() == ".fbx":
                bpy.ops.import_scene.fbx(filepath=str(anim_path))
            else:
                bpy.ops.import_scene.gltf(filepath=str(anim_path))
        except Exception as e:
            print(f"  Warning: Failed to import {anim_path.name}: {e}")
            continue

        new_acts = list(set(bpy.data.actions) - existing_actions)
        new_objs = list(set(bpy.context.scene.objects) - existing_objects)

        for act in new_acts:
            act.use_fake_user = True
            act["source_stem"] = anim_path.stem
            # Overwrite default Mixamo action name (e.g. 'Armature|mixamo.com|Layer0') with the source file stem
            act.name = anim_path.stem
            all_imported_actions.append(act)
            existing_actions.add(act)

        for obj in new_objs:
            if uses_custom_retarget and src_arm is None and obj.type == "ARMATURE":
                src_arm = obj
                existing_objects.add(obj)
                continue
            try:
                bpy.data.objects.remove(obj, do_unlink=True)
            except Exception:
                pass
            existing_objects.discard(obj)

    targets = (
        PLAYER_STANDARD_TARGETS if category == "player" else BOSS_STANDARD_TARGETS
    )

    merged_tracks = []
    assigned_actions = set()

    for std_name, candidate_patterns in targets.items():
        # Find best matching action from all imported actions
        best_act = find_best_action(
            [a for a in all_imported_actions if a not in assigned_actions],
            candidate_patterns,
        )
        if not best_act:
            # Fallback allowing reuse if needed
            best_act = find_best_action(all_imported_actions, candidate_patterns)

        if not best_act:
            print(f"  Warning: No action found matching standard track '{std_name}' (patterns: {candidate_patterns})")
            continue

        if uses_custom_retarget and src_arm is not None:
            act_to_use = _retarget_and_bake_action(
                src_arm, best_act, main_armature, std_name, cloth_chains, preserve_cloth_bones=preserve_raw_rig
            )
            assigned_actions.add(best_act)
        else:
            act_to_use = best_act
            if best_act in assigned_actions:
                act_to_use = best_act.copy()
            assigned_actions.add(act_to_use)
            act_to_use.name = std_name
            act_to_use.use_fake_user = True

        track = main_armature.animation_data.nla_tracks.new()
        track.name = std_name

        strip = track.strips.new(
            std_name,
            int(act_to_use.frame_range[0]),
            act_to_use,
        )
        strip.action_frame_start = act_to_use.frame_range[0]
        strip.action_frame_end = act_to_use.frame_range[1]

        # Action Slot compatibility for Blender 4.4 / 5.x
        if hasattr(strip, "action_slot") and strip.action_slot is None:
            if hasattr(strip, "action_suitable_slots") and strip.action_suitable_slots:
                strip.action_slot = strip.action_suitable_slots[0]
            elif hasattr(act_to_use, "slots") and len(act_to_use.slots) > 0:
                strip.action_slot = act_to_use.slots[0]

        merged_tracks.append(std_name)
        duration_s = (act_to_use.frame_range[1] - act_to_use.frame_range[0]) / 24.0
        print(f"[Blender Pipeline] Standardized track '{std_name}' -> '{act_to_use.name}' ({act_to_use.frame_range[0]}..{act_to_use.frame_range[1]}, ~{duration_s:.2f}s)")

    print(f"[Blender Pipeline] Successfully embedded {len(merged_tracks)} standardized NLA tracks: {merged_tracks}")

    # Remove any leftover actions not part of the active standardized tracks
    for act in list(bpy.data.actions):
        if act.name not in merged_tracks:
            bpy.data.actions.remove(act)

    # Purge any leftover objects so scene contains strictly the character armature and meshes
    for obj in list(bpy.data.objects):
        if obj not in keep_objects:
            bpy.data.objects.remove(obj, do_unlink=True)

    # Clear active action so glTF exporter evaluates NLA tracks cleanly
    if main_armature.animation_data:
        main_armature.animation_data.action = None

    # Ensure output directory exists
    output_glb.parent.mkdir(parents=True, exist_ok=True)

    print(f"[Blender Pipeline] Exporting standardized GLB: {output_glb.name}...")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in keep_objects:
        if obj.name in bpy.data.objects:
            obj.select_set(True)
    bpy.context.view_layer.objects.active = main_armature

    bpy.ops.export_scene.gltf(
        filepath=str(output_glb),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_nla_strips=True,
        export_extras=True,
        export_def_bones=False,
        export_cameras=False,
        export_lights=False,
        export_optimize_animation_size=not uses_custom_retarget,
    )

    size_mb = output_glb.stat().st_size / (1024 * 1024)
    print(f"[Blender Pipeline] Finished {output_glb.name} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
