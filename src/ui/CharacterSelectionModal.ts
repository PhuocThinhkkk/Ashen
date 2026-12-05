import { SkinRegistry } from '../config/skins/SkinRegistry';
import type { SkinEntry } from '../config/skins/SkinTypes';

export type SelectionScreenStep = 'role' | 'bossSkins' | 'playerClass' | 'knightSkins';

export interface CharacterSelectionModalConfig {
  currentPlayerSkinId: string;
  currentBossSkinId: string;
  onConfirmSelection: (playerSkinId: string, bossSkinId: string) => Promise<void> | void;
}

const ICONS = {
  BACK: `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>`,
  PREV: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>`,
  NEXT: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>`,
  CLOSE: `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`,
  WEAPON: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"></path><path d="m13 19 6-6"></path><path d="m16 16 4 4"></path><path d="m19 21 2-2"></path></svg>`,
  FLASK: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6"></path><path d="M10 3v4.5l-4.5 7.5A4 4 0 0 0 8.9 21h6.2a4 4 0 0 0 3.4-6L14 7.5V3"></path></svg>`,
  ARMOR: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>`,
};

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Elden Ring-inspired Gothic Role, Character Base, and Skin Selection Overlay.
 * Strictly free of emojis; displays `preview.png`, skin lore name/description,
 * and Knight base class 9-stat attribute table + equipment icons.
 */
export class CharacterSelectionModal {
  private readonly modalEl: HTMLElement;
  private readonly config: CharacterSelectionModalConfig;
  private step: SelectionScreenStep = 'role';
  private pendingPlayerSkinId: string;
  private pendingBossSkinId: string;
  private isApplying = false;
  private isOpen = false;
  private readonly keydownHandler: (e: KeyboardEvent) => void;

  constructor(config: CharacterSelectionModalConfig) {
    this.config = config;
    this.pendingPlayerSkinId = config.currentPlayerSkinId;
    this.pendingBossSkinId = config.currentBossSkinId;

    this.modalEl = document.createElement('div');
    this.modalEl.id = 'character-selection-modal';
    this.modalEl.className = 'cs-modal hidden';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.modalEl.setAttribute('aria-label', 'Warrior and Foe Selection');
    document.body.appendChild(this.modalEl);

    this.keydownHandler = (e: KeyboardEvent) => {
      if (!this.isOpen) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (this.step === 'knightSkins') {
          this.setStep('playerClass');
        } else if (this.step === 'bossSkins' || this.step === 'playerClass') {
          this.setStep('role');
        } else {
          this.close();
        }
      }
    };
    window.addEventListener('keydown', this.keydownHandler);
  }

  public isModalOpen(): boolean {
    return this.isOpen;
  }

  public open(currentPlayerSkinId?: string, currentBossSkinId?: string): void {
    if (currentPlayerSkinId) this.pendingPlayerSkinId = currentPlayerSkinId;
    if (currentBossSkinId) this.pendingBossSkinId = currentBossSkinId;
    this.step = 'role';
    this.isOpen = true;
    this.modalEl.classList.remove('hidden');
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.render();
  }

  public close(): void {
    this.isOpen = false;
    this.modalEl.classList.add('hidden');
  }

  public syncModels(playerSkinId: string, bossSkinId: string): void {
    this.pendingPlayerSkinId = playerSkinId;
    this.pendingBossSkinId = bossSkinId;
    if (this.isOpen) {
      this.render();
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.keydownHandler);
    this.modalEl.remove();
  }

  private setStep(next: SelectionScreenStep): void {
    this.step = next;
    this.render();
  }

  private async confirmAndEnterSanctuary(): Promise<void> {
    if (this.isApplying) return;
    this.isApplying = true;
    const enterBtn = this.modalEl.querySelector<HTMLButtonElement>('#cs-enter-sanctuary-btn');
    if (enterBtn) {
      enterBtn.disabled = true;
      enterBtn.textContent = 'SUMMONING...';
    }
    try {
      await this.config.onConfirmSelection(this.pendingPlayerSkinId, this.pendingBossSkinId);
      this.close();
    } finally {
      this.isApplying = false;
    }
  }

  private render(): void {
    const activePlayer =
      SkinRegistry.resolveSkin('player', this.pendingPlayerSkinId) ??
      SkinRegistry.getPlayerSkins()[0];
    const activeBoss =
      SkinRegistry.resolveSkin('boss', this.pendingBossSkinId) ??
      SkinRegistry.getBossSkins()[0];

    let headerKicker = 'THE ASHEN SANCTUARY';
    let headerTitle = 'CHOOSE YOUR DESTINY';
    let showBack = false;
    let bodyHtml = '';
    let footerHtml = '';

    if (this.step === 'role') {
      headerKicker = 'THE ASHEN SANCTUARY';
      headerTitle = 'WARRIOR & FOE';
      showBack = false;
      bodyHtml = this.renderRoleSplit(activePlayer, activeBoss);
      footerHtml = `
        <div class="cs-footer-summary">
          Active Trial: <strong>${escapeHtml(activePlayer.name)}</strong> vs <strong>${escapeHtml(activeBoss.name)}</strong>
        </div>
        <div class="cs-footer-actions">
          <button id="cs-enter-sanctuary-btn" class="cs-btn cs-btn-primary" type="button">ENTER SANCTUARY</button>
        </div>
      `;
    } else if (this.step === 'bossSkins') {
      headerKicker = 'FOE REGISTRY';
      headerTitle = 'SELECT GUARDIAN';
      showBack = true;
      const bossSkins = SkinRegistry.getBossSkins();
      bodyHtml = this.renderSkinCarousel(bossSkins, this.pendingBossSkinId, 'boss');
      footerHtml = `
        <div class="cs-footer-summary">
          Guardian: <strong>${escapeHtml(activeBoss.name)}</strong> (${bossSkins.length} available)
        </div>
        <div class="cs-footer-actions">
          <button id="cs-confirm-step-btn" class="cs-btn cs-btn-primary" type="button">CONFIRM GUARDIAN</button>
        </div>
      `;
    } else if (this.step === 'playerClass') {
      headerKicker = 'PLAYER LINEAGE';
      headerTitle = 'CHARACTER BASE';
      showBack = true;
      bodyHtml = this.renderKnightBase(activePlayer);
      footerHtml = `
        <div class="cs-footer-summary">
          Base Class: <strong>Knight</strong> — Skin: <strong>${escapeHtml(activePlayer.name)}</strong>
        </div>
        <div class="cs-footer-actions">
          <button id="cs-open-knight-skins-btn" class="cs-btn" type="button">BROWSE KNIGHT SKINS</button>
          <button id="cs-confirm-step-btn" class="cs-btn cs-btn-primary" type="button">CONFIRM WARRIOR</button>
        </div>
      `;
    } else {
      headerKicker = 'KNIGHT LINEAGE';
      headerTitle = 'KNIGHT APPEARANCE';
      showBack = true;
      const knightSkins = SkinRegistry.getPlayerSkins('knight');
      bodyHtml = this.renderSkinCarousel(knightSkins, this.pendingPlayerSkinId, 'player');
      footerHtml = `
        <div class="cs-footer-summary">
          Appearance: <strong>${escapeHtml(activePlayer.name)}</strong> (${knightSkins.length} available)
        </div>
        <div class="cs-footer-actions">
          <button id="cs-confirm-step-btn" class="cs-btn cs-btn-primary" type="button">CONFIRM APPEARANCE</button>
        </div>
      `;
    }

    this.modalEl.innerHTML = `
      <div class="cs-backdrop"></div>
      <section class="cs-panel">
        <header class="cs-header">
          <div class="cs-header-left">
            ${
              showBack
                ? `<button id="cs-back-btn" class="cs-btn cs-btn-ghost" type="button">${ICONS.BACK}<span>BACK</span></button>`
                : ''
            }
            <div class="cs-title-stack">
              <span class="cs-kicker">${headerKicker}</span>
              <h2 class="cs-title">${headerTitle}</h2>
            </div>
          </div>
          <button id="cs-close-btn" class="cs-btn cs-btn-ghost" type="button" aria-label="Close Selection">${ICONS.CLOSE}</button>
        </header>
        <div class="cs-body">
          ${bodyHtml}
        </div>
        <footer class="cs-footer">
          ${footerHtml}
        </footer>
      </section>
    `;

    this.bindEvents();
  }

  private renderRoleSplit(activePlayer: SkinEntry, activeBoss: SkinEntry): string {
    return `
      <div class="cs-role-grid">
        <button id="cs-role-player-card" class="cs-role-card" type="button">
          <div class="cs-role-portrait-wrap">
            <img class="cs-role-portrait" src="${escapeHtml(activePlayer.previewUrl)}" alt="${escapeHtml(activePlayer.name)}" />
            <span class="cs-role-badge">PLAYER ROLE</span>
          </div>
          <div class="cs-role-meta">
            <h3 class="cs-role-name">WARRIOR</h3>
            <p class="cs-role-sub">Inspect the Knight character base, attributes, starting armaments, and select armor skins.</p>
            <div class="cs-role-active">
              <span>Knight — ${escapeHtml(activePlayer.name)}</span>
              <span>CUSTOMIZE &rsaquo;</span>
            </div>
          </div>
        </button>

        <button id="cs-role-boss-card" class="cs-role-card" type="button">
          <div class="cs-role-portrait-wrap">
            <img class="cs-role-portrait" src="${escapeHtml(activeBoss.previewUrl)}" alt="${escapeHtml(activeBoss.name)}" />
            <span class="cs-role-badge">BOSS ROLE</span>
          </div>
          <div class="cs-role-meta">
            <h3 class="cs-role-name">FOE</h3>
            <p class="cs-role-sub">Choose which colossal sanctuary guardian awaits across the battleground.</p>
            <div class="cs-role-active">
              <span>${escapeHtml(activeBoss.name)}</span>
              <span>SELECT FOE &rsaquo;</span>
            </div>
          </div>
        </button>
      </div>
    `;
  }

  private renderKnightBase(activePlayer: SkinEntry): string {
    const cls = SkinRegistry.getPlayerClass('knight');
    const a = cls.attributes;
    const stats: Array<[string, number, boolean?]> = [
      ['Level', a.level, true],
      ['Vigor', a.vigor],
      ['Mind', a.mind],
      ['Endurance', a.endurance],
      ['Strength', a.strength],
      ['Dexterity', a.dexterity],
      ['Intelligence', a.intelligence],
      ['Faith', a.faith],
      ['Arcane', a.arcane],
    ];

    const statsHtml = stats
      .map(
        ([label, val, isLevel]) => `
        <div class="cs-attr-row ${isLevel ? 'is-level' : ''}">
          <span class="cs-attr-label">${label}</span>
          <span class="cs-attr-val">${val}</span>
        </div>`,
      )
      .join('');

    const equipHtml = cls.equipment
      .map((eq) => {
        const iconSvg =
          eq.slot === 'weapon' ? ICONS.WEAPON : eq.slot === 'flask' ? ICONS.FLASK : ICONS.ARMOR;
        return `
        <div class="cs-equip-item">
          <div class="cs-equip-icon">${iconSvg}</div>
          <div class="cs-equip-text">
            <span class="cs-equip-slot">${escapeHtml(eq.slot)}</span>
            <span class="cs-equip-name">${escapeHtml(eq.name)}</span>
          </div>
        </div>`;
      })
      .join('');

    return `
      <div class="cs-base-layout">
        <button id="cs-knight-base-card" class="cs-knight-plate" type="button">
          <div class="cs-knight-portrait-frame">
            <img class="cs-knight-portrait" src="${escapeHtml(activePlayer.previewUrl)}" alt="${escapeHtml(activePlayer.name)}" />
          </div>
          <div class="cs-knight-plate-info">
            <span class="cs-class-subtitle">${escapeHtml(cls.subtitle)}</span>
            <h3 class="cs-class-name">${escapeHtml(cls.name)}</h3>
            <p class="cs-class-desc">${escapeHtml(cls.description)}</p>
            <div class="cs-skin-pill">
              <span>Skin: ${escapeHtml(activePlayer.name)}</span>
              <span>SKINS &rsaquo;</span>
            </div>
          </div>
        </button>

        <div class="cs-stats-column">
          <div class="cs-section-box">
            <h4 class="cs-section-heading">ATTRIBUTE POINTS</h4>
            <div class="cs-attr-grid">${statsHtml}</div>
          </div>
          <div class="cs-section-box">
            <h4 class="cs-section-heading">STARTING EQUIPMENT</h4>
            <div class="cs-equip-grid">${equipHtml}</div>
          </div>
        </div>
      </div>
    `;
  }

  private renderSkinCarousel(
    skins: SkinEntry[],
    selectedId: string,
    role: 'player' | 'boss',
  ): string {
    const cards = skins
      .map((skin) => {
        const isSelected = skin.id === selectedId;
        return `
        <button
          class="cs-skin-card ${isSelected ? 'selected' : ''}"
          type="button"
          data-skin-id="${escapeHtml(skin.id)}"
          data-skin-role="${role}"
        >
          <div class="cs-skin-thumb-wrap">
            <img class="cs-skin-thumb" src="${escapeHtml(skin.previewUrl)}" alt="${escapeHtml(skin.name)}" />
            ${isSelected ? '<span class="cs-skin-selected-tag">SELECTED</span>' : ''}
          </div>
          <div class="cs-skin-info">
            <h3 class="cs-skin-name">${escapeHtml(skin.name)}</h3>
            <p class="cs-skin-desc">${escapeHtml(skin.description)}</p>
          </div>
        </button>`;
      })
      .join('');

    return `
      <div class="cs-carousel-shell">
        <button id="cs-carousel-prev" class="cs-carousel-nav" type="button" aria-label="Previous Skin">${ICONS.PREV}</button>
        <div id="cs-carousel-track" class="cs-carousel-track">
          ${cards}
        </div>
        <button id="cs-carousel-next" class="cs-carousel-nav" type="button" aria-label="Next Skin">${ICONS.NEXT}</button>
      </div>
    `;
  }

  private bindEvents(): void {
    this.modalEl.querySelector('#cs-close-btn')?.addEventListener('click', () => this.close());
    this.modalEl.querySelector('#cs-back-btn')?.addEventListener('click', () => {
      if (this.step === 'knightSkins') {
        this.setStep('playerClass');
      } else {
        this.setStep('role');
      }
    });

    this.modalEl.querySelector('#cs-role-player-card')?.addEventListener('click', () => {
      this.setStep('playerClass');
    });
    this.modalEl.querySelector('#cs-role-boss-card')?.addEventListener('click', () => {
      this.setStep('bossSkins');
    });

    this.modalEl.querySelector('#cs-knight-base-card')?.addEventListener('click', () => {
      this.setStep('knightSkins');
    });
    this.modalEl.querySelector('#cs-open-knight-skins-btn')?.addEventListener('click', () => {
      this.setStep('knightSkins');
    });

    this.modalEl.querySelector('#cs-enter-sanctuary-btn')?.addEventListener('click', () => {
      void this.confirmAndEnterSanctuary();
    });

    this.modalEl.querySelector('#cs-confirm-step-btn')?.addEventListener('click', () => {
      if (this.step === 'knightSkins') {
        this.setStep('playerClass');
      } else {
        this.setStep('role');
      }
    });

    // Horizontal Carousel Arrows + Skin Selection
    const track = this.modalEl.querySelector<HTMLElement>('#cs-carousel-track');
    this.modalEl.querySelector('#cs-carousel-prev')?.addEventListener('click', () => {
      if (track) track.scrollBy({ left: -310, behavior: 'smooth' });
    });
    this.modalEl.querySelector('#cs-carousel-next')?.addEventListener('click', () => {
      if (track) track.scrollBy({ left: 310, behavior: 'smooth' });
    });

    this.modalEl.querySelectorAll<HTMLElement>('.cs-skin-card').forEach((card) => {
      card.addEventListener('click', () => {
        const skinId = card.dataset.skinId;
        const role = card.dataset.skinRole;
        if (!skinId) return;
        if (role === 'boss') {
          this.pendingBossSkinId = skinId;
        } else if (role === 'player') {
          this.pendingPlayerSkinId = skinId;
        }
        this.render();
      });
    });
  }
}
