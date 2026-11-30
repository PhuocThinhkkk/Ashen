---
name: browser-game-architect
description: Profile, diagnose, refactor, and optimize TypeScript + Three.js or WebGL browser games for clean modular OOP architecture and stutter-free 60fps performance without regressing gameplay. Use when splitting bloated entity/combat files, fixing frame-time drops or GC spikes, diagnosing CPU vs. GPU bottlenecks, extracting tuning constants, or building new gameplay, AI, camera, animation, or VFX systems.
---

# Browser Game Architect & 60fps Optimizer

Measure before changing behavior, then enforce two non-negotiable standards simultaneously:
1. **Clean, encapsulated OOP / Data-Oriented structure** (no God classes, no loose "field soup").
2. **Zero-allocation hot loops and lean WebGL budgets** (no Garbage Collection spikes, draw-call bloat, or GPU stalls).

---

## 1. Diagnostic & Execution Workflow

### Step 1: Establish a Repeatable Encounter & Read-Only Audit
Before editing code, capture a baseline and audit the target files (delegate read-only codebase scanning to a `medium`-effort subagent if available):
- **Deterministic Baseline:** Pick a repeatable representative encounter and record viewport, quality settings, player/enemy state, active effects, frame-time samples, WebGL draw calls, triangle count, texture count, and console warnings so before/after comparisons are like-for-like.
- **Diagnose the Limiting Side:**
  - **Suspect CPU** when simulation ticks, heap allocations, DOM/HUD updates, pathfinding, animation mixer resets, or per-frame scans scale with active entities.
  - **Suspect GPU** when resolution, overdraw, dynamic shadows, transparent particles, post-processing, draw calls, geometry uploads, or texture bandwidth dominate.
- **Architecture & Smell Map:** Identify oversized classes (>250 lines) mixing unrelated responsibilities, "field soup" (parent classes holding >8–10 loose timers, boolean flags, or `x/y/z` float triplets), and hardcoded magic numbers.

### Step 2: Apply Low-Risk, Incremental Refactors (`Code -> Verify -> Commit`)
- **One Focused Concern per Commit:** Never batch an entire refactor into a single giant commit. Implement one clean slice, verify, write a short descriptive commit message, and commit before starting the next step.
- **Prioritize Reversible, High-Impact Fixes:** Reuse geometry/materials, pool transient effects, cull inactive/offscreen work, throttle noncritical UI updates, cap particle counts, and update only changed transforms. Keep render quality settings explicit and reversible, and degrade decorative effects before combat readability or controls.

### Step 3: Guard the Result & Update Agent Docs
- Run `npx tsc --noEmit`, `npm run build`, and any Playwright/automated test suites before every commit.
- Re-run the deterministic encounter to verify frame time, visual correctness, collision/contact behavior, memory stability, input responsiveness, reduced motion, and a clean console. Close temporary dev servers, benchmarks, and browser tabs when finished.
- Update `ARCHITECTURE.md` after structural refactors with the updated module map, config file locations, and hot-loop invariants.

---

## 2. Clean Architecture & Anti-"Field Soup" Rules

- **Flat Composition over Deep Inheritance:** Split large entities into focused, single-responsibility controllers (`LocomotionController`, `CombatController`, `AnimationController`, `AIController`) instantiated **once** in the parent constructor and updated via direct method calls. Avoid deep inheritance chains that cause V8 megamorphic property lookups.
- **Encapsulate State in Pre-Allocated Sub-Classes:** Never dump 20+ attack/state timers and coordinates onto a parent class. Give each attack or state its own self-contained class holding its private timer, `const enum` phase, and `private readonly` scratch vectors—instantiated **once** at spawn and swapped by reference:
  ```typescript
  const enum AttackPhase { Idle = 0, Windup = 1, Active = 2, Recovery = 3 }

  export class SlideAttack implements BossAttack {
    private phase = AttackPhase.Idle;
    private timer = 0;
    private hasHit = false;
    private readonly dir = new THREE.Vector3(); // Allocated once at spawn
    // Only this class touches its own state
  }
  ```
- **Collapse Boolean Flags Into `const enum`:** Replace clusters of `isWindingUp`, `isStriking`, `isRecovering` booleans with a single `const enum` state/phase field plus one `timer`.
- **Group Coordinate Triplets:** Replace `startX, startY, startZ` float fields with `private readonly` `THREE.Vector3` fields on the specific sub-class that owns them, mutated in-place via `.set()` / `.copy()`.
- **Frozen Flyweight Configs:** Extract gameplay tuning values (frame windows, speeds, ranges, knockback, damage, VFX caps) into `Object.freeze()` config modules (`src/config/...`) so logic classes stay clean and declarative.
- **Typed Primitive Signals (Observer Pattern):** Decouple combat/AI from VFX, Audio, Camera Shake, and HUD using typed listener arrays passing raw primitives (`(damage: number, x: number, y: number, z: number) => void`) instead of `{ ... }` event payload objects.

---

## 3. Hot-Loop & Three.js 60fps Invariants

Never violate these rules inside `update(dt)`, `fixedUpdate()`, or render callbacks:

- **Zero Heap Allocations in Hot Paths:**
  - **NEVER** call `new THREE.Vector3()`, `new THREE.Quaternion()`, `new THREE.Matrix4()`, `new THREE.Euler()`, or `new THREE.Color()` inside `update(dt)`. Declare module-level scratch instances (`const _v1 = new THREE.Vector3()`) and reuse them.
  - **NEVER** allocate `{ ... }` object literals, `[ ... ]` array spreads, or inline arrow closures per frame.
  - **NEVER** call `.map()`, `.filter()`, `.forEach()`, or `Object.keys()` in hot loops—use indexed `for (let i = 0; i < arr.length; i++)` loops.
  - **NEVER** instantiate `new State()` or `new Command()` on transitions or keypresses—pre-allocate all states and fixed-slot input buffers at initialization.
- **Monomorphic Class Shapes:** Initialize every class field in the `constructor` in a consistent order (use `null` or `0` for unset values). Never attach new properties dynamically after construction.
- **Pool Transient Effects & Update Buffers In-Place:**
  - Pre-allocate fixed pools for projectiles, active hitboxes, particle emitters, and Web Audio voices at load time; toggle via an `active` flag or `Float32Array` mask.
  - Update existing `BufferAttribute` typed arrays in-place (`attr.needsUpdate = true`) instead of creating new geometries/attributes per frame.
- **GPU, Draw-Call & Lighting Hygiene:**
  - Never attach `castShadow = true` to fast-moving weapon, projectile, or particle `PointLight` instances.
  - Batch repeated static/environmental meshes with `THREE.InstancedMesh`, and cull inactive or offscreen work.
  - Dispose unused geometries, materials, and textures on scene teardown.
- **UI Throttling & True Wall-Clock FPS Telemetry:**
  - Throttle noncritical DOM/HUD updates so DOM reflows never run every frame.
  - Calculate HUD FPS from unclamped `performance.now()` elapsed wall-clock time over a rolling `250ms–500ms` window—never from a clamped simulation `dt`.
