import { SkinRegistry } from '../../config/skins/SkinRegistry';
import type { TabRenderContext } from './types';

export function renderModelsTab(ctx: TabRenderContext): void {
  const el = ctx.container;

  const pOptions = ctx.config.playerModels
    .map((m) => `<option value="${m.id}" ${m.id === ctx.config.currentPlayerModel ? 'selected' : ''}>${m.name}</option>`)
    .join('');

  const bOptions = ctx.config.bossModels
    .map((m) => `<option value="${m.id}" ${m.id === ctx.config.currentBossModel ? 'selected' : ''}>${m.name}</option>`)
    .join('');

  const activePlayerSkin = SkinRegistry.resolveSkin('player', ctx.config.currentPlayerModel);
  const activeBossSkin = SkinRegistry.resolveSkin('boss', ctx.config.currentBossModel);
  const activePlayerName = activePlayerSkin?.name ?? ctx.config.currentPlayerModel;
  const activeBossName = activeBossSkin?.name ?? ctx.config.currentBossModel;

  el.innerHTML = `
    <div id="model-select-panel" class="settings-section">
      <div class="model-select-header">
        <span class="model-select-badge">REGISTRY</span>
        <h3 class="model-select-title">COMBATANTS</h3>
        <button id="model-select-toggle" class="model-select-toggle" type="button">Hide</button>
      </div>

      <div id="model-select-body" class="model-select-body">
        <h3 class="section-title">3D CHARACTER ARMATURES</h3>
        <p class="section-desc">Hot-swap rigged humanoid player and boss skins at runtime or open the full Warrior &amp; Foe sanctuary selector.</p>

        <div class="control-row">
          <div class="control-info">
            <span class="control-label">Player Skin (Knight)</span>
            <span class="control-sub">Rebinds hand sockets, weapon offsets, collider scale, and combat animation clips.</span>
          </div>
          <select id="player-model-select" class="settings-select model-dropdown">
            ${pOptions}
          </select>
        </div>

        <div class="control-row">
          <div class="control-info">
            <span class="control-label">Boss Skin (Titan)</span>
            <span class="control-sub">Rebinds greatsword sockets and colossal boss animations.</span>
          </div>
          <select id="boss-model-select" class="settings-select model-dropdown">
            ${bOptions}
          </select>
        </div>

        <div class="settings-skin-preview-strip">
          ${
            activePlayerSkin
              ? `<div class="settings-skin-mini-card">
                   <img src="${activePlayerSkin.previewUrl}" alt="${activePlayerName}" />
                   <div class="settings-skin-mini-meta">
                     <span class="settings-skin-mini-role">WARRIOR (KNIGHT)</span>
                     <span class="settings-skin-mini-name">${activePlayerName}</span>
                   </div>
                 </div>`
              : ''
          }
          ${
            activeBossSkin
              ? `<div class="settings-skin-mini-card">
                   <img src="${activeBossSkin.previewUrl}" alt="${activeBossName}" />
                   <div class="settings-skin-mini-meta">
                     <span class="settings-skin-mini-role">FOE (GUARDIAN)</span>
                     <span class="settings-skin-mini-name">${activeBossName}</span>
                   </div>
                 </div>`
              : ''
          }
        </div>

        <div id="model-select-status" class="model-status-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px;">
          <span>Active: <b>${activePlayerName}</b> vs <b>${activeBossName}</b></span>
          ${
            ctx.config.onOpenCharacterSelect
              ? '<button id="open-character-select-from-settings" class="cs-btn cs-btn-primary" type="button" style="padding:7px 14px;font-size:0.74rem;">OPEN WARRIOR &amp; FOE</button>'
              : ''
          }
        </div>
      </div>
    </div>
  `;

  // Bind Player Dropdown
  const playerSelect = el.querySelector<HTMLSelectElement>('#player-model-select');
  playerSelect?.addEventListener('change', async () => {
    await ctx.config.onPlayerModelChange(playerSelect.value);
    ctx.config.currentPlayerModel = playerSelect.value;
    ctx.renderCurrentTab();
  });

  // Bind Boss Dropdown
  const bossSelect = el.querySelector<HTMLSelectElement>('#boss-model-select');
  bossSelect?.addEventListener('change', async () => {
    await ctx.config.onBossModelChange(bossSelect.value);
    ctx.config.currentBossModel = bossSelect.value;
    ctx.renderCurrentTab();
  });

  // Bind Collapse Toggle
  const toggleBtn = el.querySelector<HTMLButtonElement>('#model-select-toggle');
  const bodyEl = el.querySelector<HTMLElement>('#model-select-body');
  toggleBtn?.addEventListener('click', () => {
    const isCollapsed = bodyEl?.classList.toggle('collapsed');
    toggleBtn.textContent = isCollapsed ? 'Show' : 'Hide';
  });

  // Bind Warrior & Foe Selector launch button
  const openSelectBtn = el.querySelector<HTMLButtonElement>('#open-character-select-from-settings');
  openSelectBtn?.addEventListener('click', () => {
    ctx.closeModal();
    ctx.config.onOpenCharacterSelect?.();
  });
}
