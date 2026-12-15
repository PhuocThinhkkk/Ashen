# 3D Model & Skin Asset Pipeline

> [!NOTE]
> The legacy flat `assets/raw/{players,bosses}/` and `convert_unrigged.py` scripts have been replaced by the unified multi-skin pipeline.
> Read [`docs/SKIN_PIPELINE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/SKIN_PIPELINE.md) for the full schema, `dyn_*` cloth bone naming contract, and automated `skin.json` socket calibration guide.

## Core Pipeline Rules (Strict Architectural Contract)

1. **External Baking & One Single Naming Convention:**
   - Static models are converted into rigged/animated models by an external script **before** being placed into `assets/raw/`.
   - That external script uses **one single naming convention** (`mixamorig:*` skeleton + `dyn_*` cloth bones + standardized clip names).
   - **Never** add runtime bone/clip renaming, alias fallback tables, or rigging normalization inside this TypeScript codebase.
2. **JSON Metadata + One Unified Set of Functions:**
   - All per-model descriptions, proportions, socket transforms, collider scales, and cloth overrides live in each skin's `skin.json` metadata.
   - Runtime code (`CharacterRigAssembler`, `CloakTrackController`, `BossCharacter`, `PlayerCharacter`) must handle all models uniformly through **one single set of functions** — never add per-model `if/else` or `switch` special-case branches in game code.

## Essential Commands

```bash
# Compile all raw skin bundles (pub & priv) -> model.glb + skin.json + preview.png
npm run skins:build

# Rebuild a single skin and re-render its portrait thumbnail
npm run skins:build -- --skin ashen_knight --force-previews

# Inspect compiled runtime GLBs and verify Mixamo track compliance
npm run inspect:model
```
