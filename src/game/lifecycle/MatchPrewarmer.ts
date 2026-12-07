import type * as THREE from 'three';
import type { PlayerCharacter } from '../../entities/PlayerCharacter';
import type { BossCharacter } from '../../entities/BossCharacter';
import type { VFXSystem } from '../../systems/VFXSystem';

export class MatchPrewarmer {
  private static prewarmMixerActions(
    mixer: THREE.AnimationMixer | null,
    actions: Iterable<THREE.AnimationAction>,
  ): void {
    if (!mixer) return;
    const temporaryStarted: Array<{
      action: THREE.AnimationAction;
      wasEnabled: boolean;
      prevWeight: number;
    }> = [];
    for (const action of actions) {
      if (!action.isRunning()) {
        temporaryStarted.push({
          action,
          wasEnabled: action.enabled,
          prevWeight: action.weight,
        });
        action.enabled = true;
        action.play();
        action.setEffectiveWeight(0.0001);
      }
    }
    mixer.update(0.001);
    for (const item of temporaryStarted) {
      item.action.stop();
      item.action.reset();
      item.action.enabled = item.wasEnabled;
      item.action.setEffectiveWeight(item.prevWeight);
    }
  }

  public static prewarmPlayerMixer(player: PlayerCharacter): void {
    if (!player.mixer) return;
    const allActions: THREE.AnimationAction[] = [
      ...player.upperActions.values(),
      ...player.lowerActions.values(),
      ...player.actions.values(),
    ];
    MatchPrewarmer.prewarmMixerActions(player.mixer, allActions);
  }

  public static prewarmBossMixer(boss: BossCharacter): void {
    if (!boss.mixer) return;
    const bossAny = boss as any;
    if (bossAny.rawClips) {
      for (const clip of bossAny.rawClips) {
        bossAny.getAction?.(clip.name);
      }
    }
    const allActions: THREE.AnimationAction[] = [
      ...boss.actions.values(),
      ...boss.dodgeLowerActions.values(),
    ];
    if (boss.turnLeftAction) allActions.push(boss.turnLeftAction);
    if (boss.turnRightAction) allActions.push(boss.turnRightAction);
    MatchPrewarmer.prewarmMixerActions(boss.mixer, allActions);
  }

  /**
   * [Purpose]: Plays all entity animation clips at near-zero weight and steps mixers to pre-bind bone interpolants.
   * @condition Called during match initialization or after a skin swap to eliminate first-use hitching.
   * @param player Local player character; boss is the boss character entity containing animation actions.
   * @returns Mutates mixer action play states and advances bone hierarchies to pre-compile bindings.
   */
  public static prewarmAnimationMixers(player: PlayerCharacter, boss: BossCharacter): void {
    MatchPrewarmer.prewarmPlayerMixer(player);
    MatchPrewarmer.prewarmBossMixer(boss);
  }

  /**
   * [Purpose]: Pre-warms mixer bindings and compiles WebGL shaders after a player or boss skin swap.
   * @condition Called after `loadModel()` completes on runtime skin changes so combat does not hitch on first frame.
   */
  public static prewarmSwappedModels(
    player: PlayerCharacter,
    boss: BossCharacter,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    options: { prewarmPlayer?: boolean; prewarmBoss?: boolean } = {},
  ): void {
    if (options.prewarmPlayer) {
      MatchPrewarmer.prewarmPlayerMixer(player);
    }
    if (options.prewarmBoss) {
      MatchPrewarmer.prewarmBossMixer(boss);
    }

    const prevFlaskVisible = player.flaskMesh ? player.flaskMesh.visible : false;
    if (options.prewarmPlayer && player.flaskMesh) {
      player.flaskMesh.visible = true;
    }
    if (options.prewarmBoss) {
      boss.weapon.setPrewarmAuraVisible(true);
    }

    renderer.compile(scene, camera);
    renderer.render(scene, camera);

    if (options.prewarmBoss) {
      boss.weapon.setPrewarmAuraVisible(false);
    }
    if (options.prewarmPlayer && player.flaskMesh) {
      player.flaskMesh.visible = prevFlaskVisible;
    }
  }

  /**
   * [Purpose]: Pre-compiles WebGL shader programs and initializes particle buffers before gameplay starts.
   * @condition Called during the match initialization sequence after scene graphs and lights are populated.
   * @param renderer Active WebGLRenderer; scene and camera define compile target; vfx is the particle system.
   * @returns Compiles GPU shader pipeline upfront to eliminate frame drops on first visual effect trigger.
   */
  public static prewarmRendererAndShaders(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    vfx: VFXSystem,
  ): void {
    vfx.prewarm(renderer, camera);
    renderer.compile(scene, camera);
  }
}
