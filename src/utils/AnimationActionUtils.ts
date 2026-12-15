import * as THREE from 'three';
import { splitClipByBodyPart } from './AnimationSplitter';

export interface ActionSetupOptions {
  enabled?: boolean;
  paused?: boolean;
  loop?: THREE.AnimationActionLoopStyles;
  clampWhenFinished?: boolean;
  timeScale?: number;
  weight?: number;
  reset?: boolean;
  stopFirst?: boolean;
  play?: boolean;
}

/**
 * Applies standard Three.js AnimationAction flags in one declarative call.
 * Intended for setup and state-transition edges (never allocates).
 */
export function configureAction(
  action: THREE.AnimationAction,
  opts: ActionSetupOptions,
): THREE.AnimationAction {
  if (opts.stopFirst) action.stop();
  if (opts.reset) action.reset();
  if (opts.enabled !== undefined) action.enabled = opts.enabled;
  if (opts.paused !== undefined) action.paused = opts.paused;
  if (opts.loop !== undefined) {
    action.setLoop(opts.loop, opts.loop === THREE.LoopRepeat ? Infinity : 1);
  }
  if (opts.clampWhenFinished !== undefined) {
    action.clampWhenFinished = opts.clampWhenFinished;
  }
  if (opts.timeScale !== undefined) {
    action.setEffectiveTimeScale(opts.timeScale);
  }
  if (opts.weight !== undefined) {
    action.setEffectiveWeight(opts.weight);
  }
  if (opts.play === true) {
    if (!action.isRunning()) action.play();
  } else if (opts.play === false) {
    if (action.isRunning()) action.stop();
  }
  return action;
}

/**
 * Looks up or lazily splits an AnimationClip into upper/lower body subclips.
 */
export function getOrSplitClip(
  clip: THREE.AnimationClip,
  cache: Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>,
): { upper: THREE.AnimationClip; lower: THREE.AnimationClip } {
  let split = cache.get(clip.name);
  if (!split) {
    split = splitClipByBodyPart(clip);
    cache.set(clip.name, split);
  }
  return split;
}

/**
 * Stops and zeroes weights on every action in `actions` except `keepA`, `keepB`,
 * and any action in `ignoreSet`.
 */
export function stopActionsExcept(
  actions: Iterable<THREE.AnimationAction>,
  keepA: THREE.AnimationAction | null,
  keepB: THREE.AnimationAction | null = null,
  ignoreSet?: ReadonlySet<THREE.AnimationAction>,
): void {
  for (const action of actions) {
    if (action === keepA || action === keepB || ignoreSet?.has(action)) {
      continue;
    }
    action.stop();
    action.setEffectiveWeight(0);
  }
}

/**
 * Transitions an AnimationAction in, crossfading from `prevAction` when distinct,
 * or fading in from zero when starting fresh.
 */
export function startCrossfadedAction(
  nextAction: THREE.AnimationAction,
  prevAction: THREE.AnimationAction | null,
  fadeDuration: number,
  loop: THREE.AnimationActionLoopStyles,
  clampWhenFinished: boolean,
  timeScale: number,
  forceRestart = false,
): void {
  configureAction(nextAction, {
    enabled: true,
    paused: false,
    loop,
    clampWhenFinished,
    timeScale,
  });

  if (prevAction && prevAction !== nextAction) {
    nextAction.reset();
    nextAction.setEffectiveWeight(1.0);
    prevAction.crossFadeTo(nextAction, fadeDuration, false);
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.play();
    return;
  }

  if (forceRestart || !nextAction.isRunning()) {
    nextAction.reset();
    nextAction.setEffectiveWeight(1.0);
    if (fadeDuration > 0 && !forceRestart) {
      nextAction.fadeIn(fadeDuration);
    }
    nextAction.play();
  }
}
