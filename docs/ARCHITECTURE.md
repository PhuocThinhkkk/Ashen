# Architecture & Performance Guide

## 1. Engine & Simulation Loop

- **Fixed Timestep Loop ([`src/core/Loop.ts`](src/core/Loop.ts)):** Decouples 60Hz fixed simulation (`fixedDt = 1/60`) from display refresh rates. `onFrameStart` invokes `PerformanceProfiler.beginFrame()` at the true start of each frame so `wallFps` and `cpuTimeMs` match actual browser frame intervals.
- **Zero-Allocation Spatial Math ([`src/math/SpatialMath.ts`](src/math/SpatialMath.ts)):** Centralizes shortest-arc yaw wrapping (`wrapAngleRad`), XZ target yaw (`yawToTargetXZ`, `yawFromDirectionXZ`), yaw stepping/lerping (`rotateYawTowards`, `lerpYawTowards`), XZ forward/right basis vectors, camera-relative movement projection (`cameraMoveXZ`), circular arena clamping (`clampCircleXZ`), soft capsule separation (`separateEntitiesXZ`), and frame-rate-independent damping (`expAlpha`) across Player, Boss, Camera (`SoulslikeCamera`), Arena, Collision, VFX, and `RemotePlayerProxy`.
- **Shared Rig Assembler ([`src/utils/CharacterRigAssembler.ts`](src/utils/CharacterRigAssembler.ts)):** Centralizes GLTF character loading, target-height scaling, `-Z` forward alignment, debug helper mesh hiding, dark-fantasy PBR fixes, cloak controller binding, right/left-hand & spine bone socket resolution, weapon socket attachment, and contact shadow creation across `PlayerCharacter`, `BossCharacter`, and `RemotePlayerProxy`.
- **Data-Driven Root-Motion Kinematics & Swept Collision ([`src/combat/KinematicCombatController.ts`](src/combat/KinematicCombatController.ts), [`src/combat/WeaponCollisionSystem.ts`](src/combat/WeaponCollisionSystem.ts)):** Drives ground slides (`slideSineOut`), leap arcs (`jumpLeap`), and dodge hops (`dodgeHop`) via `rootMotion.curve` descriptors and numeric bitmask event tracking (`vfxFiredMask` / `audioFiredMask`) with zero per-frame allocations; `SweptBladeTracker` and `GameCollisionResolver.applyBossHitToPlayerFeedback` unify zero-alloc swept blade tests and hit feedback across the main game and Window 2 (`DuelCombatResolver.ts`).
- **Game Orchestrator ([`src/game/Game.ts`](src/game/Game.ts)):** Delegates dark-fantasy scene/shadow setup (`SceneEnvironmentBuilder.ts`), edge-triggered audio/profiler cues (`CombatAudioTriggerMonitor.ts`), pre-warmed VFX/audio pools, pre-allocated `collisionContext`, and `BossCombatSignalBus` callbacks.

---

## 2. Boss Entity Architecture (`Malakhor`)

`BossCharacter` ([`src/entities/BossCharacter.ts`](src/entities/BossCharacter.ts)) acts as a **flat composition root** owning four pre-allocated, single-responsibility subsystems instantiated once at construction time, plus backward-compatible pass-through accessors for diagnostics, test hooks, and duel stages.

```text
src/
├── config/boss/
│   ├── bossPacing.config.ts               # Frozen Phase 1/2 speeds, sword aura & blade trail configs
│   ├── bossOpenerWeights.config.ts        # Frozen close-range combo opener probability tables
│   └── actions/                           # Flyweight Object.freeze() per-action configs
│       ├── types.ts                       # BossActionId, BossMeleeActionConfig, BossDodgeDirection
│       ├── lightSlash.config.ts           # Swift Greatsword Slash (attack_light)
│       ├── downwardCleave.config.ts       # Downward Cleave (attack_heavy)
│       ├── slashCombo.config.ts           # Relentless Flurry (attack_combo)
│       ├── spinMaelstrom.config.ts        # Ashen Maelstrom (attack_360)
│       ├── spartanKick.config.ts          # Spartan Kick (kick)
│       ├── slideAttack.config.ts          # Ashen Slide Cleave (attack_slide)
│       ├── jumpAttack.config.ts           # Leaping Wrath (attack_jump)
│       ├── phase2Roar.config.ts           # Phase 2 Battlecry & Roar VFX tuning
│       ├── repositionDodge.config.ts      # Directional Jump Reposition tables
│       └── index.ts                       # Shared frozen lookup registry
│
└── entities/boss/
    ├── BossAI.ts                          # Goal-stack AI dispatching BossActionRunner & locomotion
    ├── BossWeapon.ts                      # Greatsword mesh, blade locators, deterministic Phase 2 flame
    ├── BossTwoHandIK.ts                   # Analytical left-arm 2H grip IK
    ├── animation/
    │   ├── BossLocomotionAnimator.ts      # 6-clip locomotion blend, stride phase, zero-weight culling
    │   ├── BossTurnLayerController.ts     # Split upper/lower turn footwork + hysteresis yaw stepping
    │   ├── BossRepositionLayerController.ts # Directional dodge lower clips + baked upper guard overlay
    │   └── BossUpperLowerBodyController.ts# Facade coordinating full-body fades, turns, dodges & T-pose guard
    ├── combat/
    │   ├── BossCombatState.ts             # HP, poise, isPhase2, BossLifecycleState const enum, telegraphGlow
    │   ├── BossCombatResolver.ts          # Pure weapon/capsule collision resolution helpers
    │   └── BossCombatSignals.ts           # Typed primitive Observer signal bus
    └── actions/
        ├── IBossAction.ts                 # BossActionPhase const enum, IBossAction, BossActionHost
        ├── BaseBossMeleeAction.ts         # Shallow 1-level Template Method (windup/active/recovery/combo)
        ├── BossActionRunner.ts            # Pre-allocates & caches all 9 actions; swaps active ref
        ├── LightSlashAction.ts
        ├── DownwardCleaveAction.ts
        ├── SlashComboAction.ts
        ├── SpinMaelstromAction.ts
        ├── SpartanKickAction.ts
        ├── SlideAttackAction.ts
        ├── JumpAttackAction.ts
        ├── Phase2RoarAction.ts
        └── RepositionDodgeAction.ts
```

### Selected Design Patterns

1. **Flat Composition (over deep inheritance):** `BossCharacter` delegates to `combatState`, `locomotion`, `bodyController`, and `actionRunner`. Fixed constructor field initialization preserves monomorphic V8 hidden classes.
2. **State + Strategy (`IBossAction` + `BossActionRunner`):** All 9 concrete boss action objects are pre-allocated **once** in `BossActionRunner`'s constructor and swapped by reference (`this.currentAction`). Each action encapsulates its own `BossActionPhase` (`const enum`), local timers, trigger guards, and scratch vectors.
3. **Shallow 1-Level Template Method (`BaseBossMeleeAction`):** Shares windup/active/recovery progression, telegraph glow, combo followups, and recovery roll-evade triggers across the 7 melee actions (inheritance depth = 1) while keeping `Phase2RoarAction` and `RepositionDodgeAction` standalone.
4. **Flyweight (`src/config/boss/`):** Tuning constants, animation clip bindings, timings, and VFX numbers live in `Object.freeze()` config modules shared by `FrameCombat.ts` (`BOSS_ATTACKS`), `bossAttackConfig.ts`, `BossAI.ts` (`BOSS_CONFIG`), and action classes.
5. **Typed Primitive Observer (`BossCombatSignalBus`):** Emits primitive callbacks (`(x, y, z)`, `(dirX, dirZ, force, dist)`, `(damage, x, y, z)`) consumed by `Game.bindBossSignals()` without allocating `{ ... }` event payloads or temporary vectors.

---

## 3. Player Entity Architecture

`PlayerCharacter` ([`src/entities/PlayerCharacter.ts`](src/entities/PlayerCharacter.ts)) follows the same **flat composition + pre-allocated State+Strategy + frozen Flyweight** architecture as `BossCharacter`, with pass-through accessors preserving compatibility with HUD, collision, and Playwright test hooks:

```text
src/
├── config/player/
│   └── player.config.ts                   # Frozen PLAYER_CONFIG flyweight (stats, physics, locomotion, combat, dodge, flask)
└── entities/player/
    ├── PlayerDualLayerAnimator.ts         # Upper/lower split clip mixer, normalized sync, T-pose guard
    ├── PlayerSpineTilt.ts                 # Procedural target-lock spine pitch tilt
    ├── HealingFlask.ts                    # Estus flask mesh & left-hand socket helper
    ├── combat/
    │   └── PlayerCombatState.ts           # HP, stamina, PlayerLifecycleState & PlayerAttackPhaseCode const enums, overlay flags
    └── actions/
        ├── IPlayerAction.ts               # PlayerActionKind const enum, PlayerActionContext, IPlayerAction
        ├── PlayerActionRunner.ts          # Pre-allocates & dispatches action strategies + Estus overlay
        ├── PlayerDrinkController.ts       # Concurrent Estus sip overlay (strictly decrements charges at 55% progress)
        ├── PlayerDodgeAction.ts           # Roll startup/i-frames/recovery + roll-cancel drink interruption
        ├── PlayerAttackAction.ts          # Ground combo chains, recovery dodge-cancel, mid-air attack start
        ├── PlayerStaggerAction.ts         # Damage intake, hit stagger velocity damping, knockback, death transition
        ├── PlayerJumpAction.ts            # Jump impulse, gravity integration, landing dust/audio, mid-air attack lunge
        └── PlayerLocomotionAction.ts      # Walk, sprint, 4-way lock-on strafe, 180° pivot inertia, run-stop slide

Phase 1 Compose-Method additions:
- `src/utils/AnimationActionUtils.ts`: shared `configureAction`, `getOrSplitClip`, `stopActionsExcept`, `startCrossfadedAction` used across Boss & Player layer animators.
- `src/config/cloth/clothProfiles.config.ts`: frozen `GARMENT_PROFILES` & `GARMENT_PRIORITY_RANK` Flyweights for `CloakTrackController` (single-pass landmark discovery + zero-alloc Verlet steps).
- `src/entities/boss/ai/BossStrafeController.ts` & `BossApproachController.ts`: extracted `STRAFE_INSPECT` & `APPROACH` steering from `BossAI.ts`; removed forwarding animation/locomotion/weapon shims from `BossCharacter.ts` and `PlayerCharacter.ts`.

Phase 2 VFX & World additions:
- `src/vfx/QuarksPoolUtils.ts`, `src/config/vfx/vfxStyles.config.ts`, `src/vfx/FootDustVFX.ts`, `src/utils/ProceduralTextureUtils.ts`: shared `three.quarks` pool helpers, frozen slash-arc style table (`resolveSlashArcStyle`), zero-alloc `VFXSystem.getActiveCounts()` & `GroundSlamVFX.triggerGroundSlam()`, idle `EstusHealVFX` point-light culling, and shared 2D simplex noise GLSL + cached attributes in `SlashArcRibbon.ts`.
- `src/world/ArenaEnvironmentLoader.ts`: extracted the 5 gothic arena GLB loaders and shared hoisted ember materials out of `Arena.ts`; data-driven `ENV_LIGHT_CARDS` in `DarkEnvironment.ts`.

Phase 3 Audio additions:
- `src/audio/AudioEngineContext.ts`, `src/audio/SfxBufferBank.ts`: single-source gesture unlock, GainNode bus routing, and single in-flight SFX load guard (fixing pre-context fetch & double-load races); shared per-context white-noise `AudioBuffer` in `audioSynthUtils.ts` and consolidated synth recipes in `SfxGenerators`.
- `src/audio/BossMusicVoice.ts`, `src/audio/BossMusicPresetLoader.ts`: unified buffer/stream playback voice & preset loader for `BossMusicController.ts`.

Phase 4 & 5 Orchestration, UI, Kinematics & Harness additions:
- `src/game/GameModelSwapCoordinator.ts`: unified model swap/prewarm/UI-sync coordinator for `Game.ts`; split `prepareMatch()` into `loadCoreAssets`, `prewarmSceneAndShaders`, and `transitionToSanctuary`.
- `src/ui/hud/StatusBarView.ts`, `src/ui/icons.ts`, `src/ui/settings/tabRegistry.ts`: dirty-checked status bar meters, shared SVG icons, data-driven settings tab registry, and scroll-preserving `CharacterSelectionModal`.
- `src/combat/kinematics/` (`types.ts`, `dodge.kinematic.ts`, `attacks.kinematic.ts`, `locomotion.kinematic.ts`): modular kinematic tables with O(1) `Map` lookup in `KinematicData.ts`.
- `src/asset-test/HarnessSceneSetup.ts`: extracted stage/lighting setup from `asset-test.ts`, removed global DOM prototype monkey-patches and dead files (`WaveformCanvasRenderer.ts`, `ModelRigLoader.ts`), and made `CombatDuelStage.update()` zero-allocation with frame-driven combo chaining.
```

---

## 4. Mandatory 60fps Hot-Loop Invariants

Every future edit to combat, boss actions, animation, HUD, or VFX must preserve these verified invariants:

1. **Zero Per-Frame Heap Allocations:** Never call `new THREE.Vector3()`, `new THREE.Quaternion()`, `new THREE.Color()`, `new Set()`, `.slice()`, `.shift()`, or allocate closures/`{ ... }` payloads inside `update(dt)` paths. Use module-level or constructor-bound scratch instances and fixed typed-array ring buffers (`Float64Array` in `PerformanceProfiler`).
2. **Zero-Weight `AnimationMixer` Clip Culling:** `BossLocomotionAnimator.applyLocomotionActionWeight` keeps `idleAction` active when `master > 0` (`cullZeroWeight = false` to prevent T-pose edge cases during crossfades) and stops all 5 directional locomotion clips whenever `weight <= 0.001 || master <= 0`.
3. **Single World-Matrix Cascade:** `BossCharacter.update()` runs a single `this.modelScene.updateMatrixWorld(true)` after `mixer.update(delta)` so sockets and `BossTwoHandIK` read fresh transforms without cascading per-bone updates (`BossTwoHandIK` only updates left-arm matrices when `gripWeight > 0.005`).
4. **Dirty-Checked Compositor HUD:** `Hud.ts` caches previously rendered values and skips redundant DOM writes; lock-on reticle tracking uses `transform: translate3d(...)` (`will-change: transform`) instead of layout `left`/`top`, and damage popups restart CSS animations via `requestAnimationFrame` without synchronous `offsetWidth` reflows.
5. **GPU-Driven Particle & Partial Trail Uploads:** Arena ambient dust animates via GPU vertex `ShaderMaterial` (`uTime` uniform) with zero CPU vertex uploads (`Arena.ts`); weapon ribbons upload only the active vertex/UV slice via `clearUpdateRanges()` / `addUpdateRange()` (`SlashArcRibbon.ts`).
6. **Bounded Lighting & Fragment Overdraw:** `BossWeapon` disables its Phase 2 `PointLight` in Phase 1 (`intensity = 0`, `visible = false`, `castShadow = false`) and uses deterministic trig flicker; `moonLight.shadow.camera` frustum is tightened around the active arena; `GroundSlamVFX` / `BOSS_ROAR_VFX_CONFIG` keep particle counts capped for locked 60fps frame budgets.

---

## 5. Performance Verification Baseline

Run the standalone stress recorder and report analyzer after any hot-loop, animation, VFX, or HUD change:

```bash
npx playwright test tests/performance-profiler-run.spec.ts --project=desktop-chrome
node scripts/analyze-report.mjs
```

Verified baseline after the Part 1 + Part 2 refactor (`1,187` stress frames):
- **Wall-Clock FPS:** `59 FPS` average (`60 FPS` at end of stress phase)
- **Engine Work:** `207 FPS` average (`4.52 ms` avg frame work: `1.25 ms` CPU logic, `3.27 ms` WebGL render)
- **1% Low / Spikes:** `102 FPS` 1% low, `0` spikes `> 25ms`, `0` spikes `> 33.3ms`
- **Scene Budget:** `32` draw calls, `198,551` triangles, `59.8 MB` JS heap
