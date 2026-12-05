import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const VIRTUAL_SKIN_REGISTRY_ID = 'virtual:skin-registry';
const RESOLVED_SKIN_REGISTRY_ID = `\0${VIRTUAL_SKIN_REGISTRY_ID}`;

interface RawSkinRecord {
  id: string;
  name: string;
  description: string;
  role: 'player' | 'boss';
  classId: string;
  visibility: 'pub' | 'priv';
  entityId: string;
  hasPreview: boolean;
  weaponSocket: Record<string, number>;
  potionSocket?: Record<string, number>;
  colliderScale: number;
  clothOverrides?: Record<string, unknown>;
}

function scanRuntimeSkins(publicModelsDir: string): RawSkinRecord[] {
  const results: RawSkinRecord[] = [];
  if (!fs.existsSync(publicModelsDir)) return results;

  for (const roleDir of ['players', 'bosses'] as const) {
    const roleRoot = path.join(publicModelsDir, roleDir);
    if (!fs.existsSync(roleRoot)) continue;

    for (const entityDirent of fs.readdirSync(roleRoot, { withFileTypes: true })) {
      if (!entityDirent.isDirectory()) continue;
      const entityId = entityDirent.name;
      const skinsRoot = path.join(roleRoot, entityId, 'skins');
      if (!fs.existsSync(skinsRoot)) continue;

      for (const visibility of ['pub', 'priv'] as const) {
        const visDir = path.join(skinsRoot, visibility);
        if (!fs.existsSync(visDir)) continue;

        const skinDirs = fs
          .readdirSync(visDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .sort((a, b) => a.name.localeCompare(b.name));

        for (const skinDirent of skinDirs) {
          const skinDir = path.join(visDir, skinDirent.name);
          const jsonPath = path.join(skinDir, 'skin.json');
          const glbPath = path.join(skinDir, 'model.glb');
          if (!fs.existsSync(jsonPath) || !fs.existsSync(glbPath)) continue;

          try {
            const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            const id = typeof parsed.id === 'string' && parsed.id ? parsed.id : skinDirent.name;
            const role: 'player' | 'boss' = roleDir === 'bosses' ? 'boss' : 'player';
            results.push({
              ...parsed,
              id,
              role,
              classId: typeof parsed.classId === 'string' && parsed.classId ? parsed.classId : entityId,
              visibility,
              entityId,
              hasPreview: fs.existsSync(path.join(skinDir, 'preview.png')),
            });
          } catch (err) {
            console.warn(`[skin-registry] Failed to parse ${jsonPath}:`, err);
          }
        }
      }
    }
  }

  return results;
}

function skinRegistryPlugin(): Plugin {
  let publicModelsDir = path.resolve(process.cwd(), 'public', 'assets', 'models');

  return {
    name: 'souls-skin-registry',
    configResolved(config) {
      publicModelsDir = path.resolve(config.root, 'public', 'assets', 'models');
    },
    resolveId(id) {
      if (id === VIRTUAL_SKIN_REGISTRY_ID) {
        return RESOLVED_SKIN_REGISTRY_ID;
      }
      return undefined;
    },
    load(id) {
      if (id === RESOLVED_SKIN_REGISTRY_ID) {
        const skins = scanRuntimeSkins(publicModelsDir);
        return `export const discoveredSkins = ${JSON.stringify(skins, null, 2)};`;
      }
      return undefined;
    },
    transform(code, id) {
      const cleanId = id.split('?')[0].replace(/\\/g, '/');
      if (cleanId.endsWith('/src/config/skins/SkinRegistry.ts')) {
        const skins = scanRuntimeSkins(publicModelsDir);
        return {
          code: `const __VITE_SKIN_REGISTRY__ = ${JSON.stringify(skins, null, 2)};\n${code}`,
          map: null,
        };
      }
      return null;
    },
    configureServer(server) {
      const normalizedModelsDir = publicModelsDir.replace(/\\/g, '/');
      const handleFsChange = (filePath: string) => {
        const norm = filePath.replace(/\\/g, '/');
        if (norm.startsWith(normalizedModelsDir) && (norm.endsWith('skin.json') || norm.endsWith('model.glb') || norm.endsWith('preview.png'))) {
          const virtualMod = server.moduleGraph.getModuleById(RESOLVED_SKIN_REGISTRY_ID);
          if (virtualMod) server.moduleGraph.invalidateModule(virtualMod);
          const regPath = path.resolve(process.cwd(), 'src/config/skins/SkinRegistry.ts').replace(/\\/g, '/');
          const regMod = server.moduleGraph.getModuleById(regPath);
          if (regMod) server.moduleGraph.invalidateModule(regMod);
        }
      };
      server.watcher.on('add', handleFsChange);
      server.watcher.on('change', handleFsChange);
      server.watcher.on('unlink', handleFsChange);
    },
  };
}

export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [skinRegistryPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5188,
    strictPort: true,
    cors: true,
    watch: {
      ignored: ['**/dist/**', '**/artifacts/**', '**/test-results/**'],
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4188,
    strictPort: true,
    cors: true,
  },
  build: {
    sourcemap: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        main: 'index.html',
        assetTest: 'asset-test.html',
      },
    },
  },
});
