import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = path.join(process.cwd(), 'artifacts/screenshots/skin-pipeline');

test.describe('Multi-Skin Model & Weapon Socket Verification', () => {
  test('pub and priv skins swap cleanly, animate without console errors, and maintain valid weapon sockets', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('ERR_NETWORK_CHANGED') && !text.includes('ERR_NAME_NOT_RESOLVED')) {
          errors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?quickstart=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => {
        const d = window.__THREE_GAME_DIAGNOSTICS__;
        return Boolean(window.__THREE_GAME_TEST_HOOKS__) && d?.assetsLoaded === true && (d?.frame ?? 0) > 10;
      },
      { timeout: 25000 },
    );
    await page.waitForTimeout(300);

    // 1. Verify default pub skins (ashen_knight + malakhor)
    const pubPlayerDist = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getPlayerWeaponDistanceToHand?.() ?? 999);
    const pubBossDist = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossWeaponDistanceToHand?.() ?? 999);
    expect(pubPlayerDist).toBeLessThan(0.5);
    expect(pubBossDist).toBeLessThan(0.55);

    // 2. Check priv skins if present on disk
    const hasVagrant = fs.existsSync(path.join(process.cwd(), 'public/assets/models/players/knight/skins/priv/vagrant_knight/model.glb'));
    const hasSmasher = fs.existsSync(path.join(process.cwd(), 'public/assets/models/bosses/titan/skins/priv/adam_smasher/model.glb'));

    if (hasSmasher) {
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setBossModel?.('adam_smasher'));
      await page.waitForTimeout(450);
      const bossDist = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getBossWeaponDistanceToHand?.() ?? 999);
      expect(bossDist).toBeLessThan(0.6);

      // Move closer without crossing jump-trigger radius, wait 250ms, capture full idle/walk pose of Adam Smasher
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(1050);
      await page.keyboard.up('KeyW');
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOT_DIR, 'smasher_game_combat.png') });
    }

    if (hasVagrant) {
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setPlayerModel?.('vagrant_knight'));
      await page.waitForTimeout(500);
      const dist = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.getPlayerWeaponDistanceToHand?.() ?? 999);
      expect(dist).toBeLessThan(0.5);

      // Idle screenshot (rear/three-quarter)
      await page.screenshot({ path: path.join(SHOT_DIR, 'vk_game_idle.png') });

      // Walk toward camera (KeyS) so front & sword grip face camera cleanly!
      await page.keyboard.down('KeyS');
      await page.waitForTimeout(380);
      await page.keyboard.up('KeyS');
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOT_DIR, 'vk_front_grip.png') });

      // Trigger light attack + screenshot mid-swing
      await page.mouse.click(640, 360);
      await page.waitForTimeout(280);
      await page.screenshot({ path: path.join(SHOT_DIR, 'vk_game_attack.png') });

      // Trigger roll/run forward + screenshot
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SHOT_DIR, 'vk_game_run.png') });
      await page.keyboard.up('KeyW');
    }

    expect(errors).toEqual([]);
  });
});
