import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = path.join(process.cwd(), 'artifacts/screenshots/ui');

test.describe('Elden Ring-Style Gothic Character & Skin Selection UI', () => {
  test('walks through Role Split, Boss Carousel, Knight Base Stats, Knight Skin Carousel, and dynamic Boss HUD updates', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('ERR_NETWORK_CHANGED') && !text.includes('ERR_NAME_NOT_RESOLVED')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Wait for modal to appear immediately on startup after prewarm
    const modal = page.locator('#character-selection-modal');
    await expect(modal).toBeVisible({ timeout: 30_000 });

    // 1. Step 1: Dual Role Split (PLAYER vs BOSS)
    await expect(page.locator('#cs-role-player-card')).toBeVisible();
    await expect(page.locator('#cs-role-boss-card')).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, 'ui-1-role-split.png') });

    // Verify 0 horizontal overflow and 0 emojis in selection modal text
    const layoutCheck1 = await page.evaluate(() => {
      const m = document.querySelector('#character-selection-modal');
      const txt = m?.textContent ?? '';
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        hasEmoji: /\p{Extended_Pictographic}/u.test(txt),
      };
    });
    expect(layoutCheck1.overflowX).toBe(false);
    expect(layoutCheck1.hasEmoji).toBe(false);

    // 2. Step 2A: Click BOSS role -> Boss Horizontal Carousel (preview.png, name, desc, NO stats)
    await page.locator('#cs-role-boss-card').click();
    await expect(page.locator('#cs-carousel-track')).toBeVisible();
    await expect(page.locator('#cs-carousel-prev')).toBeVisible();
    await expect(page.locator('#cs-carousel-next')).toBeVisible();
    await expect(page.locator('.cs-attr-grid')).toHaveCount(0);

    const hasSmasher = fs.existsSync(
      path.join(process.cwd(), 'public/assets/models/bosses/titan/skins/priv/adam_smasher/model.glb'),
    );
    if (hasSmasher) {
      await page.locator('.cs-skin-card[data-skin-id="adam_smasher"]').click();
      await expect(page.locator('.cs-skin-card[data-skin-id="adam_smasher"]')).toHaveClass(/selected/);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, 'ui-2a-boss-carousel.png') });
    await page.locator('#cs-confirm-step-btn').click();

    // 3. Step 2B: Back on Role Split -> Click PLAYER role -> Elden Ring Character Base (Knight + starting gear, no Attribute Points)
    await expect(page.locator('#cs-role-player-card')).toBeVisible();
    await page.locator('#cs-role-player-card').click();
    await expect(page.locator('#cs-knight-base-card')).toBeVisible();
    await expect(page.locator('.cs-attr-grid')).toHaveCount(0);
    await expect(page.locator('.cs-attr-row')).toHaveCount(0);
    await expect(page.locator('.cs-equip-item')).toHaveCount(3);
    await page.screenshot({ path: path.join(SHOT_DIR, 'ui-2b-knight-base.png') });

    // 4. Step 3: Click Knight portrait plate -> Knight Skin Horizontal Carousel (preview.png, name, desc, NO stats)
    await page.locator('#cs-knight-base-card').click();
    await expect(page.locator('#cs-carousel-track')).toBeVisible();
    await expect(page.locator('.cs-attr-grid')).toHaveCount(0);

    const hasVagrant = fs.existsSync(
      path.join(process.cwd(), 'public/assets/models/players/knight/skins/priv/vagrant_knight/model.glb'),
    );
    if (hasVagrant) {
      await page.locator('.cs-skin-card[data-skin-id="vagrant_knight"]').click();
      await expect(page.locator('.cs-skin-card[data-skin-id="vagrant_knight"]')).toHaveClass(/selected/);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, 'ui-3-knight-skins.png') });

    // Confirm Appearance -> Confirm Warrior -> Enter Sanctuary
    await page.locator('#cs-confirm-step-btn').click();
    await expect(page.locator('#cs-knight-base-card')).toBeVisible();
    await page.locator('#cs-confirm-step-btn').click();
    await expect(page.locator('#cs-enter-sanctuary-btn')).toBeVisible();
    await page.locator('#cs-enter-sanctuary-btn').click();

    // Wait for modal to close and arena to reflect selected combatants
    await expect(modal).toBeHidden({ timeout: 25_000 });
    await page.waitForTimeout(450);

    const bossHudName = (await page.locator('#boss-name').textContent())?.trim() ?? '';
    if (hasSmasher) {
      expect(bossHudName).toBe('ADAM SMASHER');
    } else {
      expect(bossHudName).toContain('MALAKHOR');
    }
    await page.screenshot({ path: path.join(SHOT_DIR, 'ui-4-arena-swapped.png') });

    // 5. Re-open via #top-actions button and via Settings -> COMBATANTS
    await expect(page.locator('#character-select-btn')).toBeVisible();
    await page.locator('#character-select-btn').click();
    await expect(modal).toBeVisible();
    await page.locator('#cs-close-btn').click();
    await expect(modal).toBeHidden();

    await page.locator('#game-settings-btn').click();
    await page.locator('.settings-tab-btn[data-tab="models"]').click();
    await expect(page.locator('.settings-skin-mini-card')).toHaveCount(2);
    await page.locator('#open-character-select-from-settings').click();
    await expect(modal).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});
