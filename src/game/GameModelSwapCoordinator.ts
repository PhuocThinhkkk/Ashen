import type * as THREE from 'three';
import type { BossCharacter } from '../entities/BossCharacter';
import type { PlayerCharacter } from '../entities/PlayerCharacter';
import type { AudioSystem } from '../systems/AudioSystem';
import type { Hud } from '../systems/Hud';
import type { VFXSystem } from '../systems/VFXSystem';
import type { CharacterSelectionModal } from '../ui/CharacterSelectionModal';
import type { UnifiedSettingsModal } from '../ui/UnifiedSettingsModal';
import { MatchPrewarmer } from './lifecycle/MatchPrewarmer';

export interface GameModelSwapHost {
  player: PlayerCharacter;
  boss: BossCharacter;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  vfx: VFXSystem;
  audio: AudioSystem;
  hud: Hud;
  settingsModal: UnifiedSettingsModal;
  characterSelectionModal: CharacterSelectionModal;
  bindBossSignals(): void;
  render(): void;
  publishDiagnostics(): void;
}

/**
 * Coordinates dynamic Player/Boss skin swaps, shader/mixer prewarming,
 * and UI model synchronization across HUD, Settings, and Character Selection.
 */
export class GameModelSwapCoordinator {
  private readonly host: GameModelSwapHost;

  constructor(host: GameModelSwapHost) {
    this.host = host;
  }

  public async swapModels(
    playerModelId?: string,
    bossModelId?: string,
    renderAfter = false,
  ): Promise<void> {
    const swapPlayer = !!playerModelId && playerModelId !== this.host.player.modelId;
    const swapBoss = !!bossModelId && bossModelId !== this.host.boss.modelId;
    if (!swapPlayer && !swapBoss) return;

    const loads: Promise<void>[] = [];
    if (swapPlayer && playerModelId) {
      loads.push(
        this.host.player.loadModel(playerModelId).then(() => {
          this.host.player.setVfxAndAudio(this.host.vfx, this.host.audio);
        }),
      );
    }
    if (swapBoss && bossModelId) {
      loads.push(
        this.host.boss.loadModel(bossModelId).then(() => {
          this.host.bindBossSignals();
        }),
      );
    }

    await Promise.all(loads);
    MatchPrewarmer.prewarmSwappedModels(
      this.host.player,
      this.host.boss,
      this.host.renderer,
      this.host.scene,
      this.host.camera,
      { prewarmPlayer: swapPlayer, prewarmBoss: swapBoss },
    );

    this.syncAllModelViews();
    if (renderAfter) this.host.render();
    this.host.publishDiagnostics();
  }

  public syncAllModelViews(): void {
    const pId = this.host.player.modelId;
    const bId = this.host.boss.modelId;
    this.host.hud.syncModels(pId, bId);
    this.host.settingsModal.syncModels(pId, bId);
    this.host.characterSelectionModal.syncModels(pId, bId);
  }
}
