import { SettingsManager } from '../systems/SettingsManager';
import { PerformanceProfiler } from '../systems/PerformanceProfiler';
import { UI_ICONS } from './icons';
import type { ModelOption, UnifiedSettingsModalConfig, SettingsTabId, TabRenderContext } from './settings/types';
import { updateTelemetryValues } from './settings/PerformanceTab';
import { renderModelsTab } from './settings/ModelsTab';
import { SETTINGS_TABS, SETTINGS_TAB_MAP } from './settings/tabRegistry';

export type { ModelOption, UnifiedSettingsModalConfig };

export class UnifiedSettingsModal {
  private container: HTMLElement;
  private isOpen = false;
  private activeTab: SettingsTabId = 'graphics';
  private config: UnifiedSettingsModalConfig;
  private settingsManager = SettingsManager.getInstance();
  private profiler = PerformanceProfiler.getInstance();
  private telemetryInterval: number | null = null;

  // Cached DOM elements
  private triggerBtn: HTMLButtonElement | null = null;
  private modalEl: HTMLElement | null = null;
  private tabContentEl: HTMLElement | null = null;
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(config: UnifiedSettingsModalConfig) {
    this.config = config;
    this.container = document.body;
    this.initUI();
    this.bindGlobalKeys();
  }

  private initUI(): void {
    // 1. Setup Trigger Button in Top-Right
    this.triggerBtn = document.querySelector<HTMLButtonElement>('#game-settings-btn');
    if (!this.triggerBtn) {
      this.triggerBtn = document.createElement('button');
      this.triggerBtn.id = 'game-settings-btn';
      this.triggerBtn.className = 'unified-settings-btn icon-only';
      this.triggerBtn.setAttribute('aria-label', 'Settings');
      this.triggerBtn.setAttribute('title', 'Settings');
      this.triggerBtn.innerHTML = UI_ICONS.GEAR;
      this.container.appendChild(this.triggerBtn);
    }

    this.triggerBtn.addEventListener('click', () => {
      this.toggle();
    });

    const navHtml = SETTINGS_TABS.map(
      (t) => `<button class="settings-tab-btn" data-tab="${t.id}"><span class="tab-num">${t.numeral}</span> ${t.label}</button>`,
    ).join('');

    // 2. Build Modal Structure
    this.modalEl = document.createElement('div');
    this.modalEl.id = 'unified-settings-modal';
    this.modalEl.className = 'unified-settings-modal hidden';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-label', 'Game Settings & Diagnostics');

    this.modalEl.innerHTML = `
      <div class="settings-modal-backdrop"></div>
      <div class="settings-modal-window">
        <header class="settings-modal-header">
          <div class="settings-title-group">
            <span class="settings-badge">SANCTUARY ARCHITECTURE</span>
            <h2 class="settings-main-title">SETTINGS & TELEMETRY</h2>
          </div>
          <button id="settings-close-btn" class="settings-close-btn" aria-label="Close Settings">${UI_ICONS.CLOSE}</button>
        </header>

        <div class="settings-modal-body">
          <aside class="settings-sidebar">
            <nav class="settings-tabs" role="tablist" aria-label="Settings Categories">
              ${navHtml}
            </nav>
          </aside>

          <main id="settings-tab-content" class="settings-tab-content"></main>
        </div>
      </div>
    `;

    this.container.appendChild(this.modalEl);
    this.tabContentEl = this.modalEl.querySelector<HTMLElement>('#settings-tab-content')!;

    // Backdrop & Close events
    this.modalEl.querySelector('.settings-modal-backdrop')?.addEventListener('click', () => this.close());
    this.modalEl.querySelector('#settings-close-btn')?.addEventListener('click', () => this.close());

    // Tab buttons event delegation
    const tabBtns = this.modalEl.querySelectorAll<HTMLButtonElement>('.settings-tab-btn');
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab') as SettingsTabId;
        if (tab) this.switchTab(tab);
      });
    });

    this.renderCurrentTab();
  }

  private bindGlobalKeys(): void {
    this.keydownHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.isOpen) {
        this.close();
      }
    };
    window.addEventListener('keydown', this.keydownHandler);
  }

  public open(): void {
    this.isOpen = true;
    this.modalEl?.classList.remove('hidden');
    this.triggerBtn?.classList.add('active');
    this.renderCurrentTab();

    if (this.activeTab === 'performance') {
      this.startTelemetryLoop();
    }
  }

  public close(): void {
    this.isOpen = false;
    this.modalEl?.classList.add('hidden');
    this.triggerBtn?.classList.remove('active');
    this.stopTelemetryLoop();
  }

  public toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  public switchTab(tab: SettingsTabId): void {
    this.activeTab = tab;
    const tabBtns = this.modalEl?.querySelectorAll<HTMLButtonElement>('.settings-tab-btn');
    tabBtns?.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });

    this.renderCurrentTab();

    if (tab === 'performance') {
      this.startTelemetryLoop();
    } else {
      this.stopTelemetryLoop();
    }
  }

  private getTabContext(): TabRenderContext | null {
    if (!this.tabContentEl) return null;
    return {
      container: this.tabContentEl,
      config: this.config,
      settingsManager: this.settingsManager,
      profiler: this.profiler,
      icons: UI_ICONS,
      closeModal: () => this.close(),
      renderCurrentTab: () => this.renderCurrentTab(),
      switchTab: (tab: SettingsTabId) => this.switchTab(tab),
    };
  }

  private renderCurrentTab(): void {
    const ctx = this.getTabContext();
    if (!ctx) return;

    const tabBtns = this.modalEl?.querySelectorAll<HTMLButtonElement>('.settings-tab-btn');
    tabBtns?.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === this.activeTab);
    });

    SETTINGS_TAB_MAP.get(this.activeTab)?.render(ctx);
  }

  /**
   * [Purpose]: Starts high-frequency polling interval to refresh profiler telemetry values when performance tab is active.
   * @condition Invoked when opening settings modal or switching to the 'performance' telemetry tab.
   * @param none Operates on modal DOM elements, activeTab state, and profiler telemetry data.
   * @returns Initializes interval timer (120ms) updating FPS, frametimes, and drawcall statistics.
   */
  private startTelemetryLoop(): void {
    if (this.telemetryInterval !== null) return;
    this.telemetryInterval = window.setInterval(() => {
      if (!this.isOpen || this.activeTab !== 'performance') {
        this.stopTelemetryLoop();
        return;
      }
      updateTelemetryValues(this.tabContentEl, this.profiler);
    }, 120);
  }

  private stopTelemetryLoop(): void {
    if (this.telemetryInterval !== null) {
      clearInterval(this.telemetryInterval);
      this.telemetryInterval = null;
    }
  }

  public syncModels(playerModelId: string, bossModelId: string): void {
    this.config.currentPlayerModel = playerModelId;
    this.config.currentBossModel = bossModelId;
    if (this.isOpen && this.activeTab === 'models') {
      const ctx = this.getTabContext();
      if (ctx) renderModelsTab(ctx);
    }
  }

  public dispose(): void {
    this.stopTelemetryLoop();
    if (this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    this.modalEl?.remove();
  }
}
