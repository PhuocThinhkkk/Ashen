# 3D Model & Skin Asset Pipeline

> [!NOTE]
> The legacy flat `assets/raw/{players,bosses}/` and `convert_unrigged.py` scripts have been replaced by the unified multi-skin pipeline.
> Read [`docs/SKIN_PIPELINE.md`](file:///c:/Users/hp/projects/app/souls-browser/docs/SKIN_PIPELINE.md) for the full schema, `dyn_*` cloth bone naming contract, and automated `skin.json` socket calibration guide.

## Essential Commands

```bash
# Compile all raw skin bundles (pub & priv) -> model.glb + skin.json + preview.png
npm run skins:build

# Rebuild a single skin and re-render its portrait thumbnail
npm run skins:build -- --skin ashen_knight --force-previews

# Inspect compiled runtime GLBs and verify Mixamo track compliance
npm run inspect:model
```
