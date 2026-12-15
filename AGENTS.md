# Agent Instructions & Guidelines

This document provides essential instructions, architectural guidelines, and skill references for any AI agent working on this codebase.

> **STRICT ARCHITECTURAL MANDATE:** Before designing, refactoring, or adding any system, read [`docs/DESIGN_PHILOSOPHY.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/DESIGN_PHILOSOPHY.md) and [`docs/ARCHITECTURE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/ARCHITECTURE.md). All code must strictly follow their design patterns (Flat Composition, Pre-Allocated State+Strategy, Frozen Flyweight configs, Typed Primitive Observers, Data-Driven tables, Centralized zero-alloc math) and locked 60 FPS hot-loop invariants.

---

## Project Documentation (`docs/`)

All project markdown documentation lives under [`docs/`](file:///c:/Users/hp/projects/app/souls-browser/docs):

| Document | Purpose |
| :--- | :--- |
| [`docs/DESIGN_PHILOSOPHY.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/DESIGN_PHILOSOPHY.md) | Core design patterns, 60 FPS hot-loop invariants, and refactoring protocol |
| [`docs/ARCHITECTURE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/ARCHITECTURE.md) | Engine loop, Boss & Player module layouts, invariants, and perf baseline |
| [`docs/HANDOFF.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/HANDOFF.md) | Project handoff notes and milestone status |
| [`docs/MODEL_PIPELINE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/MODEL_PIPELINE.md) | GLB character/weapon import, scaling, and socket bone conventions |
| [`docs/SKIN_PIPELINE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/SKIN_PIPELINE.md) | Multi-skin registry (`SkinRegistry`), public/private skins, and overrides |
| [`docs/DUAL_TRACK_ASSET_TEST_HARNESS.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/DUAL_TRACK_ASSET_TEST_HARNESS.md) | `asset-test.html` dual-track duel, socket tuning, and inspection harness |
| [`docs/SYSTEM_ARCHITECTURE_AND_MULTIPLAYER_ROADMAP.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/SYSTEM_ARCHITECTURE_AND_MULTIPLAYER_ROADMAP.md) | System architecture overview and multiplayer roadmap |
| [`docs/VFX_FIX_SESSION_CONTEXT.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/VFX_FIX_SESSION_CONTEXT.md) | VFX (`three.quarks`, ribbons, decals) architecture and troubleshooting |

---

## 0. Mandatory Pre-Implementation Architecture Alignment

**ALWAYS ask the user about the architecture to implement for the next step before writing code** whenever starting a refactor slice, new gameplay/engine module, or multi-file architectural change:
1. Propose the concrete next slice (target files, module seams, design pattern, config placement, and what existing behavior stays unchanged).
2. Explicitly ask the user to confirm or adjust the architectural approach for that step before making file edits.
3. Execute only one focused, reversible slice at a time (`Baseline -> Align on Architecture -> Implement Slice -> Verify Build/Tests/Profiler -> Update docs/ARCHITECTURE.md & docs/HANDOFF.md`).
4. **Always Update Handoff & Architecture Docs:** Whenever code, subsystems, configs, or milestone status change, update [`docs/HANDOFF.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/HANDOFF.md) and [`docs/ARCHITECTURE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/ARCHITECTURE.md) before finishing.

---

## 1. Project Overview & Architecture

- **Stack:** Three.js (`^0.184.0`), TypeScript (strict mode), Vite (`^8.3.6`), Playwright (`^1.60.0`), Web Audio API, `three.quarks` (`^0.17.1`).
- **Design Philosophy:** Elden Ring / Dark Souls third-person boss encounter running locally in the browser at a locked 60 FPS. See [`docs/DESIGN_PHILOSOPHY.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/DESIGN_PHILOSOPHY.md) for strict architecture & pattern rules.
- **Fixed Timestep Simulation:** 60Hz update loop in `src/core/Loop.ts` decoupling game logic from display framerate.
- **Root Motion Combat Kinematics:** Movements and attacks are driven by `src/combat/KinematicCombatController.ts`.

---

## 2. Specialized Domain Skills in `.agents/skills/`

Specialized domain skills, design references, and scripts are maintained in the `.agents/skills/` directory. When working on any relevant sub-domain, **read the corresponding skill and its references first**:

| Skill Directory | Focus Area | Key References to Read |
| :--- | :--- | :--- |
| [`.agents/skills/browser-game-architect/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/browser-game-architect/SKILL.md) | **Design patterns & 60fps architecture** (Flat Composition, State+Strategy, Flyweights, zero-alloc hot loops) | [`docs/DESIGN_PHILOSOPHY.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/DESIGN_PHILOSOPHY.md), [`docs/ARCHITECTURE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/ARCHITECTURE.md) |
| [`.agents/skills/code-simplification/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/code-simplification/SKILL.md) | Consolidating duplicated logic, flattening nesting, preserving exact behavior | — |
| [`.agents/skills/performance-optimization/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/performance-optimization/SKILL.md) | Bottleneck diagnosis, baseline-first optimization workflow | — |
| [`.agents/skills/threejs-gameplay-systems/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-gameplay-systems/SKILL.md) | Combat mechanics, locomotion feel, state machines, encounters, hitstop | [`references/game-feel.md`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-gameplay-systems/references/game-feel.md), [`references/genre-design.md`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-gameplay-systems/references/genre-design.md) |
| [`.agents/skills/threejs-aaa-graphics-builder/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-aaa-graphics-builder/SKILL.md) | Lighting, materials, PBR shaders, particle systems, post-processing | [`references/shader-cookbook.md`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-aaa-graphics-builder/references/shader-cookbook.md) |
| [`.agents/skills/threejs-game-ui-designer/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-game-ui-designer/SKILL.md) | Dark-fantasy HUD, health bars, typography, responsive layout (0% emojis) | [`references/ui-patterns.md`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-game-ui-designer/references/ui-patterns.md) |
| [`.agents/skills/threejs-debug-profiler/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-debug-profiler/SKILL.md) | Performance profiling, 1% low FPS, draw calls, frame time tracking | Profiler and telemetry integration |
| [`.agents/skills/threejs-3d-generator/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-3d-generator/SKILL.md) | 3D models, glTF/GLB optimization, rig validation, animation retargeting | [`references/api-notes.md`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-3d-generator/references/api-notes.md), [`references/threejs-integration.md`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-3d-generator/references/threejs-integration.md) |
| [`.agents/skills/threejs-audio-generator/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-audio-generator/SKILL.md) | Web Audio sound synthesis, combat swooshes, impact audio, spatial sound | Web Audio architecture |
| [`.agents/skills/threejs-qa-release/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-qa-release/SKILL.md) | End-to-end testing, visual assertions, Playwright harness, diagnostics | [`references/visual-test-harness.md`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-qa-release/references/visual-test-harness.md) |
| [`.agents/skills/threejs-game-director/`](file:///c:/Users/hp/projects/app/souls-browser/.agents/skills/threejs-game-director/SKILL.md) | High-level encounter design, camera framing, pacing, player experience | Pacing & encounter design |

---

## 3. Core Combat & Gameplay Rules

1. **Healing Potion Decrement & Interruption:**
   - `healCharges` must **only** decrement when the heal actually happens (at ~55% progress in `PlayerDrinkController.update`, alongside `ctx.heal(PLAYER_CONFIG.flask.healAmount)` — `70` HP).
   - Never decrement charges in `startDrink()`. If interrupted before 55% (via damage stagger or roll-cancel), the charge naturally remains intact without complex increment/refund logic.
   - Dodge roll is permitted during drinking (`PlayerDodgeAction.start` triggers `drinkController.interrupt(ctx)`), allowing roll-cancels.

2. **Boss Configuration & Modular Architecture:**
   - Combat tuning, Phase 1/2 pacing, and per-action timing/damage live in `Object.freeze()` Flyweight configs under [`src/config/boss/`](file:///c:/Users/hp/projects/app/souls-browser/src/config/boss/actions/index.ts) (`bossPacing.config.ts` and `actions/*.config.ts`), consumed by [`src/combat/FrameCombat.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/combat/FrameCombat.ts), [`src/config/bossAttackConfig.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/config/bossAttackConfig.ts), and `BOSS_CONFIG` at the top of [`src/entities/boss/BossAI.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/entities/boss/BossAI.ts).
   - Never hardcode movement velocities or turn rates inside switch branches.
   - [`BossCharacter`](file:///c:/Users/hp/projects/app/souls-browser/src/entities/BossCharacter.ts) is a flat composition root (`combatState`, `locomotion`, `bodyController`, `actionRunner`) with pre-allocated State+Strategy actions in [`src/entities/boss/actions/`](file:///c:/Users/hp/projects/app/souls-browser/src/entities/boss/actions/BossActionRunner.ts) and primitive signals in [`BossCombatSignals.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/entities/boss/combat/BossCombatSignals.ts). See [`docs/ARCHITECTURE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/ARCHITECTURE.md) for module layout and mandatory 60fps hot-loop invariants (zero per-frame allocations, zero-weight directional clip culling keeping `idleAction` active when `master > 0`, single `modelScene.updateMatrixWorld(true)`, dirty-checked compositor HUD, and GPU dust).

3. **Hand Socket Transforms:**
   - Default sockets for weapon and healing flask are configured in [`src/combat/WeaponSocketConfig.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/combat/WeaponSocketConfig.ts).
   - Visual tuning can be inspected and exported via Window 3 in [`asset-test.html`](file:///c:/Users/hp/projects/app/souls-browser/asset-test.html).

---

## 4. Model Pipeline & Compose-Method Rules (For All Future Agents)

1. **External Model Baking & Single Naming Convention ([`docs/MODEL_PIPELINE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/MODEL_PIPELINE.md)):**
   - Models placed into `assets/raw/` are already converted into animated rigs by an external script on **one single naming convention** (`mixamorig:*` + `dyn_*`).
   - All per-model differences live in `skin.json` metadata; runtime TypeScript code must handle all models through **one unified set of functions** (no runtime renaming, alias fallbacks, or per-model special-case branches).
2. **Compose-Method & Shared Utilities ([`docs/ARCHITECTURE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/ARCHITECTURE.md)):**
   - Keep orchestration/setup/update methods concise (5–20 lines) by extracting well-named helpers and reusing shared modules: [`SpatialMath.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/math/SpatialMath.ts), [`AnimationActionUtils.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/utils/AnimationActionUtils.ts), [`CharacterRigAssembler.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/utils/CharacterRigAssembler.ts), [`QuarksPoolUtils.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/vfx/QuarksPoolUtils.ts), [`AudioEngineContext.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/audio/AudioEngineContext.ts), [`StatusBarView.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/ui/hud/StatusBarView.ts), and [`src/combat/kinematics/`](file:///c:/Users/hp/projects/app/souls-browser/src/combat/KinematicData.ts).
3. **Access Owner Subsystems Directly:**
   - Do **not** add forwarding animation/locomotion/weapon shims to `BossCharacter` or `PlayerCharacter`; access `boss.bodyController`, `boss.locomotion`, `boss.weapon`, `boss.combatState` and `player.animator`, `player.combatState` directly.

