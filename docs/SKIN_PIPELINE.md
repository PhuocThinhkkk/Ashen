# Multi-Skin, Auto-Socket & Unified Cloth Physics Pipeline

This document specifies how character skins (`pub/` and `priv/`), batch animation merging (`npm run skins:build`), anatomical `skin.json` socket generation, auto-rendered `preview.png` thumbnails, and the generic `dyn_*` Verlet cloth solver work in `souls-browser`.

---

## 1. Directory Architecture & Public/Private Separation

Raw pre-animation-merge `.glb` models live in `assets/raw/models/`, while compiled runtime bundles live under `public/assets/models/`:

```text
assets/raw/models/
├── players/
│   └── knight/
│       ├── knight.glb                 # Reference player skeleton/proportions (~1.80m)
│       └── skins/
│           ├── pub/<skin_id>/model.glb    # Tracked in Git (default public skins)
│           └── priv/<skin_id>/model.glb   # Gitignored (local/private skins)
└── bosses/
    └── titan/
        ├── titan.glb                  # Reference boss skeleton/proportions (~2.45m)
        └── skins/
            ├── pub/<skin_id>/model.glb    # Tracked in Git
            └── priv/<skin_id>/model.glb   # Gitignored

public/assets/models/
├── players/knight/skins/{pub,priv}/<skin_id>/
│   ├── model.glb                      # Skin merged with all Knight Mixamo NLA clips
│   ├── skin.json                      # Metadata, sockets, colliderScale, clothOverrides
│   └── preview.png                    # 512x512 studio portrait thumbnail
└── bosses/titan/skins/{pub,priv}/<skin_id>/
    ├── model.glb                      # Skin merged with all Boss Mixamo NLA clips
    ├── skin.json
    └── preview.png
```

### Gitignore & Zero-404 Deployment Rules
- `.gitignore` excludes `**/skins/priv/` and `public/assets/models/skins-manifest.priv.json`.
- `vite.config.ts` (`skinRegistryPlugin`) scans `public/assets/models/**/skins/{pub,priv}/*/skin.json` at build/dev time and injects the discovered records directly into [`src/config/skins/SkinRegistry.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/config/skins/SkinRegistry.ts) with live HMR invalidation.
- Public CI/CD deployments bundle only `pub/` skins (including `pub/ashen_knight` and `pub/malakhor`) with zero 404 errors and zero manual TypeScript edits when adding new skins.

---

## 2. Input Contract for `assets/raw/models/**/skins/**`

Every raw `model.glb` placed into `assets/raw/models/<role>/<entity>/skins/{pub,priv}/<skin_id>/model.glb` MUST satisfy:
1. **Standard Skeleton:** Humanoid bones rigged to `mixamorig:*` (`mixamorig:Hips`, `Spine`, `Spine1`, `Spine2`, `Neck`, `Head`, `LeftShoulder`/`RightShoulder`, `Arm`/`ForeArm`/`Hand`, fingers, `UpLeg`/`Leg`/`Foot`/`ToeBase`).
2. **Applied Rest Transforms & Facing:** Scale/rotation baked (`transform_apply(rotation=True, scale=True)`), feet grounded at local `Y = 0` (`Z = 0` in Blender Z-up), facing **-Z forward, Y up** in glTF world space, normalized height (~`1.80m` for Player Knight skins; ~`2.45m` for Boss Titan skins).
3. **Cloth Naming Standard (`dyn_*`):** Any secondary simulated bones use `dyn_<type>_<chainId>_<index>` (`cape`, `skirt`, `hair`, `acc`), preserving transforms and Blender `bone.userData` (`export_extras=True`). Skins with `0` cloth bones (e.g., robotic/plate rigs) run in O(1) fast-exit mode with zero simulation overhead.

> **Invariant:** `npm run skins:build` NEVER renames bones, rescales, or modifies rest poses inside `assets/raw/models/`.

---

## 3. Unified Batch Build (`npm run skins:build`)

```bash
# Incremental / full batch build across all pub & priv skins
npm run skins:build

# Target a specific skin and re-render its portrait thumbnail
npm run skins:build -- --skin vagrant_knight --force-previews

# Force regenerate skin.json sockets from bone geometry (overwrites manual tweaks!)
npm run skins:build -- --skin adam_smasher --force-json --force-previews

# Inspect compiled runtime GLBs & verify track compliance
npm run inspect:model
```

### Pipeline Stages
1. **Animation Merge (`scripts/process_mixamo.py --preserve-raw-rig`):** Merges shared Knight (`assets/raw/anims/{shared,player}`) or Boss (`assets/raw/anims/{shared,boss}`) Mixamo `.fbx` clips onto the raw skin armature using orientation-preserving retargeting while keeping `dyn_*` transforms and `bone.userData` untouched (`export_extras=True`).
2. **Anatomical Socket Calibration (`scripts/generate_skin_metadata.py`):** Only when `skin.json` does not exist yet (or `--force-json` is passed):
   - **`weaponSocket` (`mixamorigRightHand`):** Computes palm grip center (`~0.45` along Wrist -> `RightHandMiddle1` + palmar cross-product offset from `Thumb1`/`Pinky1`), aligns rotation delta against the reference rig (`knight.glb` / `titan.glb`) + default socket, and scales offsets by height ratio.
   - **`potionSocket` (`mixamorigLeftHand`):** Same palm-basis alignment for Knight flask offhand.
   - **`colliderScale`:** Measures 70th-percentile radial vertex thickness around `mixamorigSpine1` / `mixamorigHips` relative to the reference model (e.g. `1.0` default, `1.25` bulky plate, `1.34` cybernetic dreadnought).
   - Manual edits to `skin.json` (including optional `clothOverrides`) are **always preserved** on subsequent `npm run skins:build` runs unless `--force-json` is passed.
3. **Headless Portrait Previews (`scripts/render-skin-previews.mjs`):** Launches Playwright Chromium with Three.js studio lighting and captures framed `512x512` bust portraits (`preview.png`).

---

## 4. `skin.json` Schema Reference

```json
{
  "id": "ashen_knight",
  "name": "Ashen Knight",
  "description": "Weathered sanctuary plate paired with a flowing crimson-trimmed mantle.",
  "role": "player",
  "classId": "knight",
  "weaponSocket": { "posX": -31.7, "posY": 23.0, "posZ": -3.3, "rotX": -80, "rotY": -72, "rotZ": 174, "scale": 53 },
  "potionSocket": { "posX": -3.3, "posY": 16.4, "posZ": -3.3, "rotX": -96, "rotY": 95, "rotZ": 84, "scale": 20 },
  "colliderScale": 1.0,
  "clothOverrides": {
    "cape_center": { "type": "cape", "stiffness": 0.0, "drag": 0.905, "gravityScale": 1.0, "radius": 0.032 }
  }
}
```

---

## 5. Unified Data-Driven Cloth Physics (`CloakTrackController.ts`)

[`src/utils/CloakTrackController.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/utils/CloakTrackController.ts) implements a zero-allocation world-space Verlet & 7-capsule solver supporting branching `dyn_(cape|skirt|hair|acc)_<chainId>_<index>` hierarchies:

| Garment Type | Behavior & Collider Profile |
| :--- | :--- |
| **`cape`** | Shoulder clearance bias (`collarBackBias`), aerodynamic sprint slipstream, curvature smoothing, back-body half-space anti-tunneling guard, 7 body capsules (torso, pelvis, head, thighs, calves). |
| **`skirt`** | Radial 360-degree hip drape (`collarBackBias` & backward half-space guard disabled so front/side panels drape freely over thighs). |
| **`hair`** | Reduced gravity (`~0.53x`), higher rest-pose stiffness, collides cleanly against `head` and upper torso capsules. |
| **`acc`** | Belts, scabbard straps, ribbons — compact collision radius, crisp high damping. |

Tuning priority (highest wins): `skin.json` `clothOverrides[type_chainId | chainId]` -> Blender `bone.userData` (`clothType`, `clothStiffness`, `clothDrag`, `clothGravity`, `clothRadius`) -> `GARMENT_PROFILES[type]`.

---

## 6. Adding a New Skin in 3 Steps

1. Prepare a clean `-Z`-forward, `Y`-up `mixamorig:*` `.glb` (`1.80m` Knight or `2.45m` Titan) with optional `dyn_*` cloth chains and save it to:
   `assets/raw/models/players/knight/skins/priv/<my_skin>/model.glb` (or `pub/` / `bosses/titan/`).
2. Run `npm run skins:build -- --skin <my_skin>`.
3. Launch `npm run dev` — the skin immediately appears inside the **WARRIOR & FOE** Elden Ring selection UI (with its auto-generated `preview.png`, sockets, and collider sizing) without editing any source file.
