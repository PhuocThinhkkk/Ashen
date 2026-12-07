#!/usr/bin/env node
/**
 * scripts/build-skins.mjs
 * Unified Multi-Skin Asset Pipeline CLI (`npm run skins:build`).
 *
 * Processes all skin bundles under:
 *   assets/raw/models/players/<classId>/skins/{pub,priv}/<skinId>/model.glb
 *   assets/raw/models/bosses/<bossId>/skins/{pub,priv}/<skinId>/model.glb
 *
 * Outputs into public/assets/models/<category>/<entityId>/skins/{pub,priv}/<skinId>/:
 *   - model.glb    (shared animations merged via process_mixamo.py --preserve-raw-rig)
 *   - skin.json    (auto-generated from anatomical bone/mesh calibration when absent or --force-json)
 *   - preview.png  (512x512 Three.js portrait render)
 *
 * Also writes public/assets/models/skins-manifest.pub.json (tracked)
 * and public/assets/models/skins-manifest.priv.json (gitignored).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { renderPreviewsForSkins } from './render-skin-previews.mjs';

function resolveBlenderPath() {
  if (process.env.BLENDER_PATH && fs.existsSync(process.env.BLENDER_PATH)) {
    return process.env.BLENDER_PATH;
  }
  const probe = spawnSync('blender', ['--version'], { stdio: 'ignore' });
  if (probe.status === 0) return 'blender';
  if (process.platform === 'win32') {
    const base = 'C:\\Program Files\\Blender Foundation';
    if (fs.existsSync(base)) {
      const dirs = fs.readdirSync(base).sort().reverse();
      for (const d of dirs) {
        const exe = path.join(base, d, 'blender.exe');
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  throw new Error('Blender executable not found on PATH or in Program Files.');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const PATHS = {
  rawModelsRoot: path.join(ROOT_DIR, 'assets', 'raw', 'models'),
  animsRoot: path.join(ROOT_DIR, 'assets', 'raw', 'anims'),
  publicModelsRoot: path.join(ROOT_DIR, 'public', 'assets', 'models'),
  mergeScript: path.join(ROOT_DIR, 'scripts', 'process_mixamo.py'),
  metadataScript: path.join(ROOT_DIR, 'scripts', 'generate_skin_metadata.py'),
};

function findReferenceModel(roleRoot, entityId) {
  const glbCand = path.join(roleRoot, entityId, `${entityId}.glb`);
  if (fs.existsSync(glbCand)) return glbCand;
  const fbxCand = path.join(roleRoot, entityId, `${entityId}.fbx`);
  if (fs.existsSync(fbxCand)) return fbxCand;
  const pubFallback = path.join(roleRoot, entityId, 'skins', 'pub');
  if (fs.existsSync(pubFallback)) {
    const first = fs.readdirSync(pubFallback, { withFileTypes: true }).find((d) => d.isDirectory());
    if (first) {
      const m = path.join(pubFallback, first.name, 'model.glb');
      if (fs.existsSync(m)) return m;
    }
  }
  return null;
}

function collectAnimMtimeMax(role) {
  let maxMtime = 0;
  for (const sub of ['shared', role]) {
    const dir = path.join(PATHS.animsRoot, sub);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (/\.(fbx|glb|gltf)$/i.test(f)) {
        const m = fs.statSync(path.join(dir, f)).mtimeMs;
        if (m > maxMtime) maxMtime = m;
      }
    }
  }
  return maxMtime;
}

function discoverRawSkins() {
  const skins = [];
  if (!fs.existsSync(PATHS.rawModelsRoot)) return skins;

  for (const [roleDir, role] of [
    ['players', 'player'],
    ['bosses', 'boss'],
  ]) {
    const roleRoot = path.join(PATHS.rawModelsRoot, roleDir);
    if (!fs.existsSync(roleRoot)) continue;

    for (const ent of fs.readdirSync(roleRoot, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const entityId = ent.name;
      const refModel = findReferenceModel(roleRoot, entityId);
      const skinsRoot = path.join(roleRoot, entityId, 'skins');
      if (!fs.existsSync(skinsRoot)) continue;

      for (const visibility of ['pub', 'priv']) {
        const visDir = path.join(skinsRoot, visibility);
        if (!fs.existsSync(visDir)) continue;

        for (const skinDirEntry of fs.readdirSync(visDir, { withFileTypes: true })) {
          if (!skinDirEntry.isDirectory()) continue;
          const skinId = skinDirEntry.name;
          const rawDir = path.join(visDir, skinId);
          const rawModel = path.join(rawDir, 'model.glb');
          if (!fs.existsSync(rawModel)) {
            console.warn(`[skins:build] Skipping ${visibility}/${skinId}: missing model.glb`);
            continue;
          }

          const outDir = path.join(PATHS.publicModelsRoot, roleDir, entityId, 'skins', visibility, skinId);
          skins.push({
            role,
            roleDir,
            entityId,
            visibility,
            skinId,
            rawModel,
            refModel: refModel || rawModel,
            outDir,
            outModel: path.join(outDir, 'model.glb'),
            outJson: path.join(outDir, 'skin.json'),
            outPreview: path.join(outDir, 'preview.png'),
          });
        }
      }
    }
  }
  return skins;
}

function runBlender(blenderPath, scriptPath, extraArgs, label) {
  const args = ['--background', '--python', scriptPath, '--', ...extraArgs];
  const res = spawnSync(blenderPath, args, { stdio: 'inherit', encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`${label} failed with Blender exit code ${res.status}`);
  }
}

function writeSplitManifests(allSkins) {
  const pubRecords = [];
  const privRecords = [];

  for (const skin of allSkins) {
    if (!fs.existsSync(skin.outJson) || !fs.existsSync(skin.outModel)) continue;
    const json = JSON.parse(fs.readFileSync(skin.outJson, 'utf8'));
    const entry = {
      ...json,
      visibility: skin.visibility,
      entityId: skin.entityId,
    };
    if (skin.visibility === 'pub') pubRecords.push(entry);
    else privRecords.push(entry);
  }

  fs.mkdirSync(PATHS.publicModelsRoot, { recursive: true });
  fs.writeFileSync(
    path.join(PATHS.publicModelsRoot, 'skins-manifest.pub.json'),
    JSON.stringify({ skins: pubRecords }, null, 2) + '\n',
    'utf8',
  );
  if (privRecords.length > 0) {
    fs.writeFileSync(
      path.join(PATHS.publicModelsRoot, 'skins-manifest.priv.json'),
      JSON.stringify({ skins: privRecords }, null, 2) + '\n',
      'utf8',
    );
  }
}

async function main() {
  const args = process.argv.slice(2);
  const forceClean = args.includes('--clean') || args.includes('--fresh');
  const forceJson = args.includes('--force-json');
  const forcePreviews = args.includes('--force-previews') || forceClean;
  const skipPreviews = args.includes('--skip-previews');

  let filterSkin = null;
  const skinArgIdx = args.findIndex((a) => a === '--skin' || a === '-s');
  if (skinArgIdx !== -1 && args[skinArgIdx + 1]) {
    filterSkin = args[skinArgIdx + 1];
  }

  const blenderPath = resolveBlenderPath();
  const rawSkins = discoverRawSkins();
  const targetSkins = filterSkin ? rawSkins.filter((s) => s.skinId === filterSkin) : rawSkins;

  console.log(`=== Souls Browser Multi-Skin Build Pipeline ===`);
  console.log(`Blender: ${blenderPath}`);
  console.log(`Discovered skins: ${rawSkins.length} (processing: ${targetSkins.length})`);

  const playerAnimMtime = collectAnimMtimeMax('player');
  const bossAnimMtime = collectAnimMtimeMax('boss');
  const scriptMtime = Math.max(
    fs.statSync(PATHS.mergeScript).mtimeMs,
    fs.statSync(PATHS.metadataScript).mtimeMs,
  );

  const previewTasks = [];

  for (const skin of targetSkins) {
    const animMtime = skin.role === 'boss' ? bossAnimMtime : playerAnimMtime;
    const rawMtime = fs.statSync(skin.rawModel).mtimeMs;
    const newestInputMtime = Math.max(rawMtime, animMtime, scriptMtime);

    const modelNeedsBuild =
      forceClean || !fs.existsSync(skin.outModel) || newestInputMtime > fs.statSync(skin.outModel).mtimeMs;

    if (modelNeedsBuild) {
      console.log(`\n[MERGING] [${skin.role}/${skin.visibility}] ${skin.skinId}...`);
      fs.mkdirSync(skin.outDir, { recursive: true });
      runBlender(
        blenderPath,
        PATHS.mergeScript,
        [
          '--base',
          skin.rawModel,
          '--anims',
          PATHS.animsRoot,
          '--output',
          skin.outModel,
          '--category',
          skin.role,
          '--preserve-raw-rig',
        ],
        `Animation merge for ${skin.skinId}`,
      );
    } else {
      console.log(`[SKIP GLB] [${skin.role}/${skin.visibility}] ${skin.skinId} (up to date)`);
    }

    const jsonNeedsBuild = forceJson || !fs.existsSync(skin.outJson);
    if (jsonNeedsBuild) {
      console.log(`[METADATA] Generating anatomical skin.json for ${skin.skinId}...`);
      const metadataArgs = [
        '--target',
        skin.rawModel,
        '--ref',
        skin.refModel,
        '--role',
        skin.role,
        '--class-id',
        skin.entityId,
        '--skin-id',
        skin.skinId,
        '--output',
        skin.outJson,
      ];
      if (forceJson) metadataArgs.push('--force');
      runBlender(blenderPath, PATHS.metadataScript, metadataArgs, `Metadata generation for ${skin.skinId}`);
    } else {
      console.log(`[KEEP JSON] ${skin.skinId}/skin.json exists (pass --force-json to regenerate)`);
    }

    if (!skipPreviews) {
      const modelMtime = fs.existsSync(skin.outModel) ? fs.statSync(skin.outModel).mtimeMs : 0;
      const previewNeedsBuild =
        forcePreviews || !fs.existsSync(skin.outPreview) || modelMtime > fs.statSync(skin.outPreview).mtimeMs;
      if (previewNeedsBuild) {
        previewTasks.push({
          skinId: skin.skinId,
          role: skin.role,
          modelGlb: skin.outModel,
          previewPng: skin.outPreview,
        });
      }
    }
  }

  if (previewTasks.length > 0) {
    console.log(`\n[PREVIEWS] Capturing ${previewTasks.length} 512x512 portrait thumbnail(s)...`);
    await renderPreviewsForSkins(previewTasks);
  }

  writeSplitManifests(rawSkins);
  console.log(`\n[skins:build] Complete!`);
}

main().catch((err) => {
  console.error('[skins:build] Fatal error:', err);
  process.exit(1);
});
