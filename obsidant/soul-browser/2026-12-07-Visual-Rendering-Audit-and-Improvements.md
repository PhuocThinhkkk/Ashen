---
title: "Visual & Rendering Quality Audit + Dark-Fantasy Lighting & Atmosphere Improvements"
date: 2026-12-07
branch: feat/boss-attack-refactor-phase2-opt
commit_base: 9692837
tags:
  - souls-browser
  - threejs
  - rendering
  - art-direction
  - visual-audit
---

# Visual & Rendering Quality Audit and Improvements (2026-12-07)

Comprehensive rendering audit comparing `souls-browser` against **Dark Souls III** and **Elden Ring**, followed by Pass 1, Pass 2, and a targeted 360° atmosphere/lighting/material polish pass.

---

## 1. Baseline Diagnosis (Before Changes)

| Visual Area | Baseline Issue Observed | DS3 / Elden Ring Benchmark |
| :--- | :--- | :--- |
| **Skin Previews & Character Select** | `Vagrant Knight` collapsed into a near-black silhouette (`render-skin-previews.mjs` had no `scene.environment` PMREM). `Ashen Knight` white plates looked chalky/over-exposed (`fillLight = 1.4`, `exposure = 1.28`), and opaque `#090b10` square PNGs created vertical seams in role cards. | Studio PBR portraits with HDRI/PMREM reflections so dark iron gleams as brushed gunmetal, balanced key/rim lighting, and seamless vignette framing. |
| **Initial Arena VFX Leak** | `VFXSystem.prewarm()` triggered `GroundSlamVFX` at `(0, -9999, 0)` which clamped to `y = 0.03` at `(0,0,0)`, and `reset()` called `ps.restart()` instead of stopping particles—leaving a blown-out golden ring, smoke, and ground crack at spawn. | Clean, atmospheric arena entry; impact VFX only fire on actual combat strikes. |
| **Moon & Horizon** | `PerspectiveCamera` `far = 100` clipped `MoonSkyBackdrop` (`dist = 175`). Linear `Fog(0x0b101a, 16, 60)` + missing `SRGBColorSpace` on the procedural floor texture created a hard horizon cut-off. | Exponential distance fog dissolving seamlessly into a starry, moonlit cloudy night sky dome. |
| **Lighting, Shadows & Ruins** | Flat cool lighting (`hemiLight = 0.7`, same-hue cool rim), `PCFShadowMap` without `normalBias`, empty horizon without perimeter architecture, and muted/shared `top_armor_mat` emissives. | Strong directional moon-aligned key light, deep shadow contrast, warm horizontal amber rim separation, long cast shadows from ruined monoliths, and glowing crimson accents. |

### Baseline Screenshots
![Before - Character Select Role](images/01_before_char_select_role.png)
![Before - Knight Skins (Vagrant Knight crushed black)](images/03_before_char_select_knight_skins.png)
![Before - Arena Initial (Prewarm VFX leak & empty sky)](images/04_before_arena_initial.png)

---

## 2. Improvements Implemented Today

### Pass 1: Pipeline, Sky, Fog & Prewarm VFX Fixes (`9692837`)
- **Camera Far Plane & Exponential Fog:** Increased `camera.far` from `100` to `260` in `src/game/Game.ts` and `src/systems/SoulslikeCamera.ts`; switched `scene.fog` to `THREE.FogExp2(0x101622, 0.020)`.
- **Prewarm VFX Leak Fix:** Added `GroundDecalPool.reset()` in `src/vfx/groundSlam/GroundDecalPool.ts` and replaced `ps.restart()` with `ps.stop(); ps.particles.length = 0;` inside `reset()` across `GroundSlamVFX.ts`, `EstusHealVFX.ts`, `RoarShockwaveVFX.ts`, `SparkBurstVFX.ts`, and `VFXSystem.ts` (with `batchRenderer.update(0)` flush).
- **Arena Floor Color Space & Roughness Breakup:** Set `floorTexture.colorSpace = THREE.SRGBColorSpace`, added procedural `createPlainRoughness()` (`roughnessMap`), and expanded the floor plane to `260×260` (`repeat(52, 52)`) in `src/world/Arena.ts`.

### Pass 2: PBR Materials, Shadows & Portrait Studio (`9692837`)
- **Shadow Quality & IBL:** Switched `renderer.shadowMap.type` to `THREE.PCFSoftShadowMap` (`src/core/Renderer.ts`), added `shadow.normalBias = 0.022`, and enabled `environmentLighting: true` by default in `src/systems/SettingsManager.ts`.
- **GLB Material Normalization:** Added `applyDarkFantasyMaterialFixes()` in `src/utils/DarkEnvironment.ts` (hooked into `PlayerCharacter.ts` and `BossCharacter.ts`) to convert `cloak` `BLEND` materials to crisp `alphaTest = 0.35` cutouts with `depthWrite = true` and maintain `envMapIntensity >= 1.2`.
- **Skin Preview Studio:** Added `PMREMGenerator` HDR light-card environment, balanced direct lights (`exposure = 1.12`, `fillLight = 0.45`), and transparent alpha output (`alpha: true`) in `scripts/render-skin-previews.mjs`.

### Final Polish: Moon-Aligned Shadows, Starry Sky Shader, 360° Ruined Pillars & Horn Glow
- **Moon-Aligned Key & Deep Shadow Contrast (`src/game/Game.ts`, `src/world/Arena.ts`):**
  - Positioned `MoonSkyBackdrop` at `(-28, 42, -145)` inside the initial camera view behind Malakhor, and aligned `moonLight.position` to `(-24, 36, -124)` so shadows cast forward toward the player.
  - Set `floorMat.envMapIntensity = 0.22`, `hemiLight` intensity to `0.18`, and aimed warm amber `rimLight` (`0xd4844a`, `0.95`) horizontally from `(28, 3.5, 18)`.
- **Long Pillar Shadows & Varied Ruins (`src/world/Arena.ts`):**
  - Built procedural weathered stone pillars (stepped plinth + tapered 8-sided shaft + jagged broken top cap with vertex displacement and stone albedo/roughness maps) in a single 24-instance `THREE.InstancedMesh` (`radius = 28m–42m`, heights `~2.5m–13m`, organic tilts `±0.06 rad`).
  - Enabled `castShadow = true` on the pillar `InstancedMesh` and expanded `moonLight` shadow frustum to `[-46, 46]` (`near = 50`, `far = 200`, `2048×2048`).
  - Replaced the thin light boundary ring with a subtle dark weathered stone/ash border (`0x26211c`, `receiveShadow = true`).
- **Starry Cloudy Night Sky Shader (`src/utils/DarkEnvironment.ts`):**
  - Upgraded `createNightSkyDome(moonDirPos)` fragment shader with multi-scale procedural stars, wispy FBM night clouds with silver-blue rim scattering near `uMoonDir`, wide atmospheric moon glow, and `#include <tonemapping_fragment>` / `#include <colorspace_fragment>` so horizon color matches `scene.fog.color` seamlessly.
- **Masked Crimson Horn/Accent Emissive (`src/utils/DarkEnvironment.ts`, `scripts/render-skin-previews.mjs`):**
  - Added `createRedAccentEmissiveMap()` isolating saturated red pixels on shared `top_armor_mat` (`emissive: 0xd92626`, `emissiveIntensity: 1.65`) so crimson helmet horns and accents glow cleanly without tinting white armor.
  - Re-rendered all 4 skin `preview.png` thumbnails via `node scripts/build-skins.mjs --force-previews`.

---

## 3. Verification & Visual Results (After Polish)

- **Build:** `npm run build` (`tsc && vite build`) — **0 errors** (465ms).
- **Playwright Functional/VFX Suite:** `tests/visual.spec.ts` + `tests/vfx-combat.spec.ts` — **11 passed**.
- **Runtime Telemetry (Headless Capture):** Draw calls reduced from **41 → 19**, **33,405 triangles**, **0 console errors**.

### Multi-Angle & Modal Verification Screenshots
![Final North 0° - Moon, Starry Clouds & Long Shadows](images/final_view1_north_moon_shadows.png)
![Final East 90° - Sideways Across Long Pillar Shadows](images/final_view2_east_pillar_shadows.png)
![Final South 180° - Looking Away from Moon](images/final_view3_south_180deg.png)
![Final West 270° - Perimeter Ruins & Seamless Horizon](images/final_view4_west_270deg.png)
![Final Elevated Wide - Arena Floor Roughness & Shadows](images/final_view5_elevated_wide.png)
![Final Player Close-Up - Rim Lighting & Crimson Horn Glow](images/final_view6_player_closeup_3q.png)
![Final Knight Appearance Modal - Re-rendered PMREM Portraits](images/final_view7_knight_appearance_modal.png)

---

## 4. Next Steps (Pending)
- **Hardware FPS Gate:** Run `npx playwright test tests/performance-profiler-run.spec.ts --project=desktop-chrome` + `node scripts/analyze-report.mjs` to confirm `>= 58–60 FPS` and `0` spikes `> 25ms`.
- **Pass 3 (Optional):** Evaluate `EffectComposer` + MSAA `WebGLRenderTarget` + selective high-threshold `UnrealBloomPass` + subtle vignette/color-grading if hardware frame-time budget has headroom.
