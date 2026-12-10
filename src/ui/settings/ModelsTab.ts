import { SkinRegistry } from '../../config/skins/SkinRegistry';
import type { TabRenderContext } from './types';

function renderSkinOptionCard(
  role: 'player' | 'boss',
  id: string,
  fallbackName: string,
  isSelected: boolean,
): string {
  const skin = SkinRegistry.resolveSkin(role, id);
  const name = skin?.name ?? fallbackName;
  const preview = skin?.previewUrl ?? '';
  return `
    <button
      type="button"
      class="settings-role-skin-btn ${isSelected ? 'active' : ''}"
      data-role="${role}"
      data-skin-id="${id}"
    >
      ${preview ? `<img src="${preview}" alt="${name}" />` : ''}
      <span class="settings-role-skin-name">${name}</span>
      ${isSelected ? '<span class="settings-role-skin-badge">EQUIPPED</span>' : ''}
    </button>
  `;
}

export function renderModelsTab(ctx: TabRenderContext): void {
  const el = ctx.container;

  const activePlayerSkin = SkinRegistry.resolveSkin('player', ctx.config.currentPlayerModel);
  const activeBossSkin = SkinRegistry.resolveSkin('boss', ctx.config.currentBossModel);
  const activePlayerName = activePlayerSkin?.name ?? ctx.config.currentPlayerModel;
  const activeBossName = activeBossSkin?.name ?? ctx.config.currentBossModel;

  const playerCards = ctx.config.playerModels
    .map((m) => renderSkinOptionCard('player', m.id, m.name, m.id === ctx.config.currentPlayerModel))
    .join('');

  const bossCards = ctx.config.bossModels
    .map((m) => renderSkinOptionCard('boss', m.id, m.name, m.id === ctx.config.currentBossModel))
    .join('');

  el.innerHTML = `
    <div id="model-select-panel" class="settings-section">
      <div class="settings-role-header">
        <div>
          <h3 class="section-title">WARRIOR &amp; FOE SKINS</h3>
          <p class="section-desc">Hot-swap rigged 3D armatures, weapon sockets, and combat animations at runtime.</p>
        </div>
        ${
          ctx.config.onOpenCharacterSelect
            ? '<button id="open-character-select-from-settings" class="btn-util" type="button">FULL SELECTOR</button>'
            : ''
        }
      </div>

      <div class="settings-role-grid">
        <div class="settings-role-col">
          <div class="settings-role-col-head">
            <span class="settings-skin-mini-role">WARRIOR (PLAYER)</span>
            <span class="settings-skin-mini-name">${activePlayerName}</span>
          </div>
          ${
            activePlayerSkin?.previewUrl
              ? `<div class="settings-role-hero"><img src="${activePlayerSkin.previewUrl}" alt="${activePlayerName}" /></div>`
              : ''
          }
          <div class="settings-role-skin-list">
            ${playerCards}
          </div>
        </div>

        <div class="settings-role-col">
          <div class="settings-role-col-head">
            <span class="settings-skin-mini-role">FOE (GUARDIAN)</span>
            <span class="settings-skin-mini-name">${activeBossName}</span>
          </div>
          ${
            activeBossSkin?.previewUrl
              ? `<div class="settings-role-hero"><img src="${activeBossSkin.previewUrl}" alt="${activeBossName}" /></div>`
              : ''
          }
          <div class="settings-role-skin-list">
            ${bossCards}
          </div>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll<HTMLButtonElement>('.settings-role-skin-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const role = btn.getAttribute('data-role');
      const skinId = btn.getAttribute('data-skin-id');
      if (!role || !skinId) return;
      if (role === 'player' && skinId !== ctx.config.currentPlayerModel) {
        await ctx.config.onPlayerModelChange(skinId);
        ctx.config.currentPlayerModel = skinId;
        ctx.renderCurrentTab();
      } else if (role === 'boss' && skinId !== ctx.config.currentBossModel) {
        await ctx.config.onBossModelChange(skinId);
        ctx.config.currentBossModel = skinId;
        ctx.renderCurrentTab();
      }
    });
  });

  const openSelectBtn = el.querySelector<HTMLButtonElement>('#open-character-select-from-settings');
  openSelectBtn?.addEventListener('click', () => {
    ctx.closeModal();
    ctx.config.onOpenCharacterSelect?.();
  });
}
