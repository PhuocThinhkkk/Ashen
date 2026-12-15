import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test.describe('Cloak Verlet Physics & Anti-Clipping Verification', () => {
  test('verifies dynamic cloak movement, S-curve curvature, and zero backward clipping with screenshots', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/?quickstart=1');
    await page.waitForFunction(
      () => {
        const h = window.__THREE_GAME_TEST_HOOKS__ as any;
        const d = h?.getCloakDiagnostics?.();
        return Boolean(d && d.player.nodeWorldPositions.length === 5 && d.player.nodeWorldPositions[4].y > 0.05);
      },
      { timeout: 25000 },
    );
    await page.waitForTimeout(700);

    // 1. IDLE STATE (two samples 500ms apart to confirm active breeze flutter, not frozen)
    await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setCameraOrbit(1.28, 0.22, 2.75));
    await page.waitForTimeout(150);
    const idleA = await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).getCloakDiagnostics());
    await page.waitForTimeout(500);
    const idleB = await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).getCloakDiagnostics());
    await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setCameraOrbit(1.28, 0.22, 2.75));
    await page.screenshot({ path: 'artifacts/screenshots/cloak-1-idle.png' });

    const idleHemDelta = Math.hypot(
      idleB.player.nodeWorldPositions[4].x - idleA.player.nodeWorldPositions[4].x,
      idleB.player.nodeWorldPositions[4].y - idleA.player.nodeWorldPositions[4].y,
      idleB.player.nodeWorldPositions[4].z - idleA.player.nodeWorldPositions[4].z,
    );
    console.log('[CLOAK IDLE A]', JSON.stringify(idleA.player));
    console.log('[CLOAK IDLE B]', JSON.stringify(idleB.player));
    console.log('[CLOAK IDLE HEM DELTA]', idleHemDelta.toFixed(4));

    // 2. SPRINT FORWARD (Shift + W) — strong trailing billow & smooth S-curve
    await page.keyboard.down('Shift');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(850);
    await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setCameraOrbit(1.38, 0.20, 2.75));
    const sprintDiag = await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).getCloakDiagnostics());
    await page.screenshot({ path: 'artifacts/screenshots/cloak-2-sprint.png' });
    await page.keyboard.up('KeyW');
    await page.keyboard.up('Shift');
    console.log('[CLOAK SPRINT]', JSON.stringify(sprintDiag.player));

    await page.waitForTimeout(300);

    // 3. DODGE WHIP — rapid spatial impulse & lateral inertia
    await page.keyboard.down('KeyD');
    await page.keyboard.press('Space');
    await page.waitForTimeout(260);
    await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setCameraOrbit(0.95, 0.26, 2.8));
    const whipDiag = await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).getCloakDiagnostics());
    await page.screenshot({ path: 'artifacts/screenshots/cloak-3-dodge-whip.png' });
    await page.keyboard.up('KeyD');
    console.log('[CLOAK DODGE WHIP]', JSON.stringify(whipDiag.player));

    await page.waitForTimeout(650);

    // 4. TRUE LOCKED-ON WALK BACKWARD (reset spacing so boss is cleanly ahead, lock-on KeyQ, walk backward KeyS)
    await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setState('initial'));
    await page.waitForTimeout(300);
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(200);
    await page.keyboard.down('KeyS');
    await page.waitForTimeout(750);
    const backDiag = await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).getCloakDiagnostics());
    await page.keyboard.up('KeyS');
    await page.keyboard.press('KeyQ');
    await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setCameraOrbit(1.38, 0.22, 2.75));
    await page.screenshot({ path: 'artifacts/screenshots/cloak-4-walk-back.png' });
    console.log('[CLOAK WALK BACK]', JSON.stringify(backDiag.player));

    // Mathematical assertions
    expect(idleA.player.chainCount).toBeGreaterThanOrEqual(1);
    expect(idleA.player.nodeWorldPositions.length).toBe(5);
    expect(idleHemDelta).toBeGreaterThan(0.01); // Actively swaying in idle breeze

    // Smooth curve flow during sprint: no sharp collar elbow kink & authentic 28°-95° Dark Souls trailing arc
    expect(sprintDiag.player.bendAnglesDeg[0]).toBeLessThan(56);
    expect(sprintDiag.player.bendAnglesDeg[1]).toBeLessThan(56);
    const maxSprintAngle = Math.max(...sprintDiag.player.segmentAnglesFromDownDeg);
    expect(maxSprintAngle).toBeGreaterThan(28);
    expect(maxSprintAngle).toBeLessThan(105);

    // Walking backward must preserve natural trailing wave and clean hip/leg clearance
    expect(backDiag.player.bendAnglesDeg[0]).toBeLessThan(56);
    expect(backDiag.player.minBackClearance).toBeGreaterThanOrEqual(0.15);
    expect(idleB.boss.chainCount).toBeGreaterThanOrEqual(1);

    // Optional priv skin coverage: Vagrant Knight (scaled colliders) & Adam Smasher (0-bone O(1) early exit)
    const hasVagrant = fs.existsSync(
      path.join(process.cwd(), 'public/assets/models/players/knight/skins/priv/vagrant_knight/model.glb'),
    );
    const hasSmasher = fs.existsSync(
      path.join(process.cwd(), 'public/assets/models/bosses/titan/skins/priv/adam_smasher/model.glb'),
    );

    if (hasVagrant) {
      await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setPlayerModel('vagrant_knight'));
      await page.waitForTimeout(450);
      const vkDiag = await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).getCloakDiagnostics());
      expect(vkDiag.player.chainCount).toBeGreaterThanOrEqual(1);
      expect(vkDiag.player.nodeWorldPositions.length).toBe(5);
    }

    if (hasSmasher) {
      await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).setBossModel('adam_smasher'));
      await page.waitForTimeout(450);
      const smashDiag = await page.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__ as any).getCloakDiagnostics());
      expect(smashDiag.boss.chainCount).toBe(0);
      expect(smashDiag.boss.nodeWorldPositions.length).toBe(0);
    }

    expect(consoleErrors).toEqual([]);
  });
});
