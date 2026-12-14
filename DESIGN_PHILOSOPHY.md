# Engineering & Design Philosophy

This document defines the non-negotiable architectural and performance principles for **souls-browser**. Every refactor, new gameplay system, and bug fix must satisfy **both** clean software design and locked **60 FPS** browser execution simultaneously.

---

## 1. The Dual Mandate

1. **Clean, Pattern-Driven Architecture** — Zero God classes, zero boolean flag soup, zero duplicated math/boilerplate, and zero hardcoded magic numbers hidden inside control flow.
2. **Zero-Allocation Hot Loops** — Clean OOP and design patterns must never introduce per-frame Garbage Collection (GC) pressure, megamorphic V8 property lookups, or extra WebGL draw calls.

---

## 2. Core Design Patterns (How to Design Systems)

### A. Flat Composition Root (Over Deep Inheritance)
- Top-level entities and orchestrators (`PlayerCharacter`, `BossCharacter`, `Game`) are **thin composition roots**, not monolithic owners of every timer, physics curve, and animation clip.
- Split responsibilities into focused, single-responsibility collaborators (e.g., `CombatState`, `LocomotionController`, `ActionRunner`, `Animator`, `Weapon`).
- Keep inheritance shallow (**depth <= 1**). Initialize **all** fields in the constructor with consistent types (`null` or `0` for unset) so V8 keeps monomorphic hidden classes.

### B. Pre-Allocated State + Strategy (Anti-"Field Soup")
- Never accumulate 10+ loose booleans (`isWindingUp`, `isStriking`, `isRecovering`, `isPivot180`, `isRunStopping`) on an entity class.
- Model behaviors/states as **pre-allocated Strategy/State objects** instantiated **once** at entity spawn/init and swapped by reference (`this.currentAction = next`).
- Each action/state owns its own `const enum` phase, local timer, trigger guards, and `private readonly` scratch vectors (`THREE.Vector3`, `THREE.Quaternion`).
- Never instantiate `new State()`, `new Action()`, or `new Command()` during gameplay transitions.

### C. Frozen Flyweight Configs (`Object.freeze`)
- All gameplay tuning—frame windows, speeds, turn rates, stamina costs, ranges, damage, poise, VFX caps, and probability weights—must live in `Object.freeze()` Flyweight modules under `src/config/`.
- Never hardcode tuning constants or movement velocities inside `switch` or `if/else` branches.

### D. Typed Primitive Observer Signals
- Decouple simulation/combat entities from `VFXSystem`, `AudioSystem`, `Hud`, and `SoulslikeCamera` using typed signal callbacks/buses (e.g., `BossCombatSignals.ts`).
- Pass raw primitives (`(x: number, y: number, z: number)` or `(damage: number, isHeavy: boolean)`) instead of allocating `{ ... }` event payload objects per frame.

### E. Data-Driven Tables Over `if/else` Special Cases
- When adding variants (attacks, kinematic root-motion curves, dodge directions, AI weighted choices, character skins), express differences as **data descriptors or lookup tables** evaluated by one shared execution path—never `if (id === 'a') ... else if (id === 'b') ...`.

### F. Single Source of Truth for Math & Rig Assembly
- Centralize recurring spatial/kinematic math (angle wrapping, XZ yaw targeting, yaw-to-forward/right basis vectors, circular arena clamping, frame-rate-independent exponential damping `1 - exp(-rate * dt)`) in shared zero-allocation helpers—never copy-paste trig blocks across entity/camera/collision files.
- Share character GLB loading, height normalization, debug-mesh hiding, material fixes, weapon/hand sockets, contact shadows, and cloth binding through a unified assembler rather than duplicating setup across `PlayerCharacter`, `BossCharacter`, and `RemotePlayerProxy`.

---

## 3. Mandatory 60 FPS Hot-Loop Invariants

Never violate these rules inside `update(dt)`, `fixedUpdate()`, collision checks, or render callbacks:

1. **Zero Per-Frame Heap Allocations:** Never call `new THREE.Vector3()`, `new THREE.Quaternion()`, `new THREE.Color()`, `new Set()`, `.slice()`, `.shift()`, `.map()`, `.filter()`, `.forEach()`, `Object.keys()`, `{ ... }` object literals, or inline arrow closures inside hot loops. Use module-level or constructor-bound scratch instances and indexed `for` loops.
2. **Single World-Matrix Cascade:** Run `modelScene.updateMatrixWorld(true)` once after `mixer.update(delta)` so sockets, IK, hitboxes, and cloth read fresh transforms without redundant bone traversals.
3. **Zero-Weight Clip Culling:** Stop unused `AnimationMixer` clips when weight drops to `<= 0.001` (keeping the base idle clip alive when master locomotion weight `> 0` to prevent T-pose gaps).
4. **Pooled / GPU-Driven Effects & Dirty-Checked UI:** Pool transient VFX/audio voices, update `BufferAttribute` slices in-place (`addUpdateRange`), disable unused phase lights, and skip redundant DOM writes/reflows in `Hud`.

---

## 4. Refactor & Implementation Protocol (Ask Before Building)

1. **Ask About Target Architecture First:** Before writing code for any refactor slice, new subsystem, or structural change, **stop and ask the user** to align on the exact architecture for the next step (module boundaries, chosen design pattern, config layout, and backward-compatibility surface).
2. **Incremental Vertical Slices:** Never attempt a whole-codebase rewrite in one pass. Work in focused, reversible slices:
   `Baseline Metrics -> Confirm Architecture -> Implement 1 Slice -> Verify (tsc/build + Playwright + Profiler) -> Update ARCHITECTURE.md`.
3. **Preserve Exact Gameplay Feel:** Structural refactors must preserve frame timings, hitboxes, i-frames, roll-cancels, and combat responsiveness unless a behavior change is explicitly requested.
