import type { SettingsTabId, TabRenderContext } from './types';
import { renderPerformanceTab } from './PerformanceTab';
import { renderGraphicsTab } from './GraphicsTab';
import { renderModelsTab } from './ModelsTab';
import { renderGameplayTab } from './GameplayTab';
import { renderGeneralTab } from './GeneralTab';
import { renderMultiplayerTab } from './MultiplayerTab';
import { renderAudioTab } from './AudioTab';

export interface SettingsTabEntry {
  readonly id: SettingsTabId;
  readonly numeral: string;
  readonly label: string;
  readonly render: (ctx: TabRenderContext) => void;
}

export const SETTINGS_TABS: ReadonlyArray<SettingsTabEntry> = Object.freeze([
  { id: 'graphics', numeral: 'I', label: 'GRAPHICS & VFX', render: renderGraphicsTab },
  { id: 'performance', numeral: 'II', label: 'DIAGNOSTICS', render: renderPerformanceTab },
  { id: 'models', numeral: 'III', label: 'COMBATANTS', render: renderModelsTab },
  { id: 'gameplay', numeral: 'IV', label: 'KINEMATICS', render: renderGameplayTab },
  { id: 'general', numeral: 'V', label: 'SYSTEM', render: renderGeneralTab },
  { id: 'multiplayer', numeral: 'VI', label: 'ONLINE DUEL', render: renderMultiplayerTab },
  { id: 'audio', numeral: 'VII', label: 'AUDIO', render: renderAudioTab },
]);

export const SETTINGS_TAB_MAP: ReadonlyMap<SettingsTabId, SettingsTabEntry> = new Map(
  SETTINGS_TABS.map((t) => [t.id, t]),
);
