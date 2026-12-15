/**
 * Dirty-checked status bar meter (fill + optional delayed chip + optional numeric text)
 * avoiding redundant 60Hz DOM style/text mutations.
 */
export class StatusBarView {
  private readonly fillEl: HTMLElement;
  private readonly chipEl: HTMLElement | null;
  private readonly textEl: HTMLElement | null;
  private readonly chipLagRate: number;

  private chipValue: number;
  private lastFillPct = -1;
  private lastChipPct = -1;
  private lastText = '';

  constructor(
    fillEl: HTMLElement,
    chipEl: HTMLElement | null,
    textEl: HTMLElement | null,
    initialChipValue: number,
    chipLagRate = 0,
  ) {
    this.fillEl = fillEl;
    this.chipEl = chipEl;
    this.textEl = textEl;
    this.chipValue = initialChipValue;
    this.chipLagRate = chipLagRate;
  }

  public resetChip(value: number): void {
    this.chipValue = value;
  }

  public update(current: number, max: number, delta: number): void {
    const safeMax = max > 0 ? max : 1;
    const pct = Math.round(Math.max(0, Math.min(100, (current / safeMax) * 100)) * 10) / 10;
    if (pct !== this.lastFillPct) {
      this.lastFillPct = pct;
      this.fillEl.style.width = `${pct}%`;
    }

    if (this.textEl) {
      const text = `${Math.ceil(current)} / ${max}`;
      if (text !== this.lastText) {
        this.lastText = text;
        this.textEl.textContent = text;
      }
    }

    if (this.chipEl && this.chipLagRate > 0) {
      if (this.chipValue > current) {
        this.chipValue = Math.max(current, this.chipValue - delta * this.chipLagRate);
      } else {
        this.chipValue = current;
      }
      const chipPct =
        Math.round(Math.max(0, Math.min(100, (this.chipValue / safeMax) * 100)) * 10) / 10;
      if (chipPct !== this.lastChipPct) {
        this.lastChipPct = chipPct;
        this.chipEl.style.width = `${chipPct}%`;
      }
    }
  }
}
