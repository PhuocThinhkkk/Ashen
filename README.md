# Souls Browser — The Ashen Sanctuary

A third-person Dark Souls / Elden Ring-inspired boss duel running locally in the browser at a locked **60Hz** fixed-timestep simulation (`Three.js` + `TypeScript` + `Vite` + `Web Audio` + `three.quarks`).

---

## Quick Start

```bash
# Install dependencies
npm install

# Build all raw skins -> runtime bundles (model.glb, skin.json, preview.png)
npm run skins:build

# Start Vite dev server (http://127.0.0.1:5188/)
npm run dev

# Production TypeScript check & bundle
npm run build
```

When visiting `/` interactively, the **WARRIOR & FOE** Gothic selection overlay opens immediately after shader prewarm (you can also re-open it anytime from `#top-actions` or **Settings -> COMBATANTS**). Append `?quickstart=1` (`http://127.0.0.1:5188/?quickstart=1`) to enter combat immediately with the default skins (`Ashen Knight` vs `Malakhor`).

---

## Architecture Highlights

- **Simulation & Kinematics:** Fixed 60Hz loop ([`src/core/Loop.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/core/Loop.ts)), root-motion melee & dodge kinematics ([`src/combat/KinematicCombatController.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/combat/KinematicCombatController.ts)), upper/lower animation splitting, and left-hand 2H greatsword IK.
- **Boss AI:** Modular LIFO goal-stack AI ([`src/entities/boss/BossAI.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/entities/boss/BossAI.ts)), Flyweight `Object.freeze()` Phase 1/2 action configs under [`src/config/boss/`](file:///c:/Users/hp/projects/app/souls-browser/src/config/boss/actions/index.ts), directional strafing, heal punishment, and Phase 2 Battlecry ignition.
- **Multi-Skin & Unified Cloth Physics Pipeline:** Zero-hardcode Vite skin registry ([`src/config/skins/SkinRegistry.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/config/skins/SkinRegistry.ts)), public/private skin separation (`pub/` tracked, `priv/` gitignored), automated anatomical socket calibration, and zero-GC world-space Verlet + 7-capsule cloth physics ([`src/utils/CloakTrackController.ts`](file:///c:/Users/hp/projects/app/souls-browser/src/utils/CloakTrackController.ts)). See [`docs/SKIN_PIPELINE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/SKIN_PIPELINE.md) for the complete asset contract and CLI reference.
- **Dual-Track Inspector:** Open `http://127.0.0.1:5188/asset-test.html` to inspect raw animation retargeting, hand weapon sockets, and combat duels in isolation.

---

## Verification & Scripts

| Command | Description |
| :--- | :--- |
| `npm run build` | Strict TypeScript type-check (`tsc`) + Vite production bundle |
| `npm run skins:build` | Merge Mixamo NLA tracks, calibrate `skin.json`, capture `preview.png` thumbnails |
| `npm run inspect:model` | Validate skeletons, triangle counts, and animation clips across `public/assets/models/` |
| `npx playwright test --project=desktop-chrome` | Run full end-to-end UI, cloak Verlet, combat, VFX, AI, and profiler Playwright suites |
| `node scripts/analyze-report.mjs` | Analyze `artifacts/performance/combat-stress-report.json` frame timings & CPU/WebGL spikes |
