import * as THREE from 'three';
import { SkinRegistry } from '../config/skins/SkinRegistry';
import { StatusBarView } from '../ui/hud/StatusBarView';
import { SettingsManager } from './SettingsManager';

export interface HudModelControls {
  playerModels: { id: string; name: string }[];
  currentPlayerModel: string;
  onPlayerModelChange: (modelId: string) => Promise<void> | void;
  bossModels: { id: string; name: string }[];
  currentBossModel: string;
  onBossModelChange: (modelId: string) => Promise<void> | void;
}

interface PooledDamageSlot {
  wrapper: HTMLDivElement;
  textEl: HTMLSpanElement;
  active: boolean;
  timer: number;
  duration: number;
}

export class Hud {
  private readonly playerHpBar: StatusBarView;
  private readonly playerStaminaBar: StatusBarView;
  private readonly bossHpBar: StatusBarView;
  private readonly bossNameEl: HTMLElement | null;

  private readonly lockonReticle: HTMLElement;
  private readonly damageContainer: HTMLElement;
  private readonly deathOverlay: HTMLElement;
  private readonly victoryOverlay: HTMLElement;
  private readonly fpsDisplay: HTMLElement | null;
  private readonly potionHud: HTMLElement | null;
  private readonly potionChargesBadge: HTMLElement | null;

  private fpsFrames = 0;
  private fpsWindowStartMs = 0;
  private static readonly FPS_SAMPLE_WINDOW_MS = 350;

  // Cached DOM state to eliminate redundant 60Hz style/text mutations
  private lastHealCharges = -1;
  private lastLockonVisible: boolean | null = null;
  private lastReticleX = Number.NaN;
  private lastReticleY = Number.NaN;
  private lastDeathVisible: boolean | null = null;
  private lastVictoryVisible: boolean | null = null;

  // Damage Number Object Pool
  private readonly damagePool: PooledDamageSlot[] = [];
  private readonly damagePoolSize = 10;
  private damagePoolIndex = 0;

  constructor(modelControls?: HudModelControls) {
    this.playerHpBar = new StatusBarView(
      this.getEl('#player-hp-fill'),
      this.getEl('#player-hp-chip'),
      this.getEl('#player-hp-text'),
      100,
      45.0,
    );
    this.playerStaminaBar = new StatusBarView(
      this.getEl('#player-stamina-fill'),
      null,
      this.getEl('#player-stamina-text'),
      100,
      0,
    );
    this.bossHpBar = new StatusBarView(
      this.getEl('#boss-hp-fill'),
      this.getEl('#boss-hp-chip'),
      null,
      420,
      60.0,
    );
    this.bossNameEl = document.querySelector<HTMLElement>('#boss-name');

    this.lockonReticle = this.getEl('#lockon-reticle');
    this.damageContainer = this.getEl('#damage-container');
    this.deathOverlay = this.getEl('#death-overlay');
    this.victoryOverlay = this.getEl('#victory-overlay');
    this.fpsDisplay = document.querySelector<HTMLElement>('#fps-display');
    this.potionHud = document.querySelector<HTMLElement>('#potion-hud');
    this.potionChargesBadge = document.querySelector<HTMLElement>('#potion-charges-badge');

    // Pre-allocate 10 DOM slots upfront to eliminate runtime allocations & reflow
    this.damageContainer.innerHTML = '';
    for (let i = 0; i < this.damagePoolSize; i++) {
      const wrapper = document.createElement('div');
      wrapper.className = 'damage-number-slot';
      wrapper.style.display = 'none';

      const textEl = document.createElement('span');
      textEl.className = 'damage-number-text';
      wrapper.appendChild(textEl);

      this.damageContainer.appendChild(wrapper);
      this.damagePool.push({
        wrapper,
        textEl,
        active: false,
        timer: 0,
        duration: 0.85,
      });
    }

    if (modelControls) {
      this.syncModels(modelControls.currentPlayerModel, modelControls.currentBossModel);
    }
  }

  public syncModels(_playerModelId: string, bossModelId: string): void {
    const bossSkin = SkinRegistry.resolveSkin('boss', bossModelId);
    if (this.bossNameEl && bossSkin) {
      this.bossNameEl.textContent = bossSkin.name.toUpperCase();
    }
  }

  public setSelectionHidden(_hidden: boolean): void {
    // Legacy inline model panel removed; character selection uses CharacterSelectionModal
  }

  public update(
    delta: number,
    playerHp: number,
    playerMaxHp: number,
    playerStamina: number,
    playerMaxStamina: number,
    bossHp: number,
    bossMaxHp: number,
    isLockedOn: boolean,
    reticleScreenPos: THREE.Vector2 | null,
    isPlayerDead: boolean,
    isBossDead: boolean,
    healCharges = 2,
    maxHealCharges = 2,
  ): void {
    this.updateHealCharges(healCharges, maxHealCharges);

    this.playerHpBar.update(playerHp, playerMaxHp, delta);
    this.playerStaminaBar.update(playerStamina, playerMaxStamina, delta);
    this.bossHpBar.update(bossHp, bossMaxHp, delta);

    // 4. Lock-On Reticle (GPU-composited translate3d, dirty-checked)
    const showReticle = Boolean(isLockedOn && reticleScreenPos);
    if (showReticle !== this.lastLockonVisible) {
      this.lastLockonVisible = showReticle;
      if (showReticle) {
        this.lockonReticle.classList.remove('hidden');
      } else {
        this.lockonReticle.classList.add('hidden');
      }
    }
    if (showReticle && reticleScreenPos) {
      const rx = Math.round(reticleScreenPos.x * 2) * 0.5;
      const ry = Math.round(reticleScreenPos.y * 2) * 0.5;
      if (rx !== this.lastReticleX || ry !== this.lastReticleY) {
        this.lastReticleX = rx;
        this.lastReticleY = ry;
        this.lockonReticle.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
      }
    }

    // 5. Game Over / Victory Banners (dirty-checked)
    if (isPlayerDead !== this.lastDeathVisible) {
      this.lastDeathVisible = isPlayerDead;
      if (isPlayerDead) {
        this.deathOverlay.classList.remove('hidden');
      } else {
        this.deathOverlay.classList.add('hidden');
      }
    }

    if (isBossDead !== this.lastVictoryVisible) {
      this.lastVictoryVisible = isBossDead;
      if (isBossDead) {
        this.victoryOverlay.classList.remove('hidden');
      } else {
        this.victoryOverlay.classList.add('hidden');
      }
    }

    // 6. Update active damage numbers
    for (let i = 0; i < this.damagePoolSize; i++) {
      const slot = this.damagePool[i];
      if (slot.active) {
        slot.timer += delta;
        if (slot.timer >= slot.duration) {
          slot.active = false;
          slot.wrapper.style.display = 'none';
          slot.wrapper.classList.remove('anim-active');
        }
      }
    }
  }

  public spawnDamageNumber(amount: number, screenX: number, screenY: number, isPlayerDamage = false): void {
    if (!SettingsManager.getInstance().data.vfx.damageNumbers) return;

    const slot = this.damagePool[this.damagePoolIndex];
    this.damagePoolIndex = (this.damagePoolIndex + 1) % this.damagePoolSize;

    const scatterX = Math.round(screenX + (Math.random() - 0.5) * 32);
    const scatterY = Math.round(screenY + (Math.random() - 0.5) * 20);

    slot.textEl.textContent = `${Math.round(amount)}`;
    slot.textEl.className = `damage-number-text ${isPlayerDamage ? 'player-damage' : ''}`;

    // GPU-composited translate3d without modifying style.left / style.top
    slot.wrapper.style.transform = `translate3d(${scatterX}px, ${scatterY}px, 0)`;
    slot.wrapper.style.display = 'block';

    slot.wrapper.classList.remove('anim-active');
    requestAnimationFrame(() => {
      if (slot.active) {
        slot.wrapper.classList.add('anim-active');
      }
    });

    slot.active = true;
    slot.timer = 0;
  }

  public updateHealCharges(charges: number, _maxCharges = 2): void {
    if (charges === this.lastHealCharges) return;
    this.lastHealCharges = charges;
    if (this.potionChargesBadge) {
      this.potionChargesBadge.textContent = `${charges}`;
    }
    if (this.potionHud) {
      if (charges <= 0) {
        this.potionHud.classList.add('empty');
      } else {
        this.potionHud.classList.remove('empty');
      }
    }
  }

  public reset(): void {
    this.lastDeathVisible = false;
    this.lastVictoryVisible = false;
    this.lastLockonVisible = false;
    this.lastReticleX = Number.NaN;
    this.lastReticleY = Number.NaN;
    this.lastHealCharges = -1;
    this.deathOverlay.classList.add('hidden');
    this.victoryOverlay.classList.add('hidden');
    this.lockonReticle.classList.add('hidden');
    for (const slot of this.damagePool) {
      slot.active = false;
      slot.wrapper.style.display = 'none';
      slot.wrapper.classList.remove('anim-active');
      slot.timer = 0;
    }
    this.damagePoolIndex = 0;
    this.fpsFrames = 0;
    this.fpsWindowStartMs = 0;
  }

  /**
   * [Purpose]: Measures actual rendered FPS from wall-clock elapsed time via performance.now()
   * over a rolling 350ms window, decoupled from fixed-timestep simulation substeps.
   * @param nowMs Current high-resolution timestamp in milliseconds.
   */
  public recordRenderFrame(nowMs = performance.now()): void {
    if (this.fpsWindowStartMs === 0) {
      this.fpsWindowStartMs = nowMs;
      this.fpsFrames = 0;
      return;
    }

    this.fpsFrames++;
    const elapsedMs = nowMs - this.fpsWindowStartMs;
    if (elapsedMs >= Hud.FPS_SAMPLE_WINDOW_MS) {
      const currentFps = Math.min(999, Math.round((this.fpsFrames * 1000) / Math.max(1, elapsedMs)));
      if (this.fpsDisplay) {
        this.fpsDisplay.textContent = `FPS: ${currentFps}`;
        if (currentFps >= 50) {
          this.fpsDisplay.style.color = '#7ef29d';
        } else if (currentFps >= 30) {
          this.fpsDisplay.style.color = '#e5c158';
        } else {
          this.fpsDisplay.style.color = '#ff5555';
        }
      }
      this.fpsFrames = 0;
      this.fpsWindowStartMs = nowMs;
    }
  }

  private getEl(selector: string): HTMLElement {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Missing HUD element: ${selector}`);
    return el;
  }
}
