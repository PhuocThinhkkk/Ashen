import * as THREE from 'three';
import { BOSS_ATTACKS, PLAYER_ATTACKS } from '../combat/FrameCombat';
import type { Game } from './Game';

export function installGameTestHooks(game: Game): void {
  const g = game as any;

  window.__THREE_GAME_TEST_HOOKS__ = {
    seed: (_n: number) => {},
    setPlayerHp: (hp: number) => {
      g.player.hp = hp;
      g.syncHud();
    },
    setState: (stateName: string) => {
      if (stateName === 'initial' || stateName === 'default') {
        g.resetRun();
      } else if (stateName === 'player_dead') {
        g.player.hp = 0;
        g.player.state = 'dead';
        g.player.playAction('death', 0.1, THREE.LoopOnce, true, 1.0);
        g.audio.stopBossMusic(1.5);
      } else if (stateName === 'boss_dead') {
        g.boss.hp = 0;
        g.boss.state = 'dead';
        g.boss.playAction('die', 0.1, THREE.LoopOnce, true, 1.0);
        g.audio.stopBossMusic(2.0);
      } else if (stateName === 'boss_phase2') {
        g.boss.hp = g.boss.maxHp * 0.45;
        g.boss.triggerPhase2(g.player.group.position);
        g.audio.transitionToBossPhase2();
      } else {
        throw new Error(`Unknown state: ${stateName}`);
      }
      g.syncHud();
      g.render();
      g.publishDiagnostics();
      return { state: stateName };
    },
    setPausedForScreenshot: (paused: boolean) => {
      g.pausedForScreenshot = paused;
      if (paused) {
        g.player.velocity.set(0, 0, 0);
      }
      g.render();
      g.publishDiagnostics();
    },
    hideDebugUi: (_hidden: boolean) => {
      g.settingsModal.close();
      g.characterSelectionModal.close();
    },
    openCharacterSelection: () => {
      g.openCharacterSelection();
    },
    toggleHitboxDebug: (visible?: boolean) => {
      return g.toggleHitboxDebug(visible);
    },
    isHitboxDebugVisible: () => {
      return g.player.hitboxDebugger.isVisible;
    },
    setPlayerModel: async (modelId: string) => {
      await g.setPlayerModel(modelId);
      return { playerModel: modelId };
    },
    setBossModel: async (modelId: string) => {
      await g.setBossModel(modelId);
      return { bossModel: modelId };
    },
    getPlayerWeaponDistanceToHand: () => {
      if (!g.player.handBone || !g.player.swordObject) return 999;
      const handPos = new THREE.Vector3();
      const swordPos = new THREE.Vector3();
      g.player.handBone.updateMatrixWorld(true);
      g.player.swordObject.updateMatrixWorld(true);
      g.player.handBone.getWorldPosition(handPos);
      g.player.swordObject.getWorldPosition(swordPos);
      return handPos.distanceTo(swordPos);
    },
    getBossWeaponDistanceToHand: () => {
      if (!g.boss.handBone || !g.boss.greatswordGroup) return 999;
      const handPos = new THREE.Vector3();
      const swordPos = new THREE.Vector3();
      g.boss.handBone.updateMatrixWorld(true);
      g.boss.greatswordGroup.updateMatrixWorld(true);
      g.boss.handBone.getWorldPosition(handPos);
      g.boss.greatswordGroup.getWorldPosition(swordPos);
      return handPos.distanceTo(swordPos);
    },
    triggerHeal: () => {
      g.player.startDrink();
    },
    triggerPlayerDamage: (damage: number, isHeavy = false) => {
      return g.player.takeDamage(damage, isHeavy);
    },
    triggerJump: () => {
      g.player.startJump();
    },
    triggerMidAirAttack: (isHeavy = false) => {
      g.player.startMidAirAttack(isHeavy ? PLAYER_ATTACKS.heavy : PLAYER_ATTACKS.light1);
    },
    getPlayerJumpDiagnostics: () => ({
      isGrounded: g.player.isGrounded,
      verticalVelocity: g.player.verticalVelocity,
      isAirborneAttack: g.player.isAirborneAttack,
      tiltAngle: g.player.currentTiltAngle,
      posY: g.player.group.position.y,
      upperClip: g.player.animator.currentUpperActionName,
      lowerClip: g.player.animator.currentLowerActionName,
    }),
    getPlayerDrinkDiagnostics: () => {
      const drinkAction = g.player.animator.upperActions.get('drinking');
      return {
        isDrinking: g.player.combatState.isDrinking,
        drinkTimer: g.player.combatState.drinkTimer,
        hasHealed: g.player.combatState.hasHealedDuringDrink,
        healCharges: g.player.combatState.healCharges,
        maxHealCharges: g.player.combatState.maxHealCharges,
        hp: g.player.hp,
        flaskVisible: g.player.flaskMesh ? g.player.flaskMesh.visible : false,
        upperClip: g.player.animator.currentUpperActionName,
        lowerClip: g.player.animator.currentLowerActionName,
        actionTime: drinkAction ? drinkAction.time : -1,
        actionDuration: drinkAction ? drinkAction.getClip().duration : -1,
        actionWeight: drinkAction ? drinkAction.getEffectiveWeight() : -1,
        actionRunning: drinkAction ? drinkAction.isRunning() : false,
        actionTimeScale: drinkAction ? drinkAction.getEffectiveTimeScale() : -1,
      };
    },
    triggerBossAttack: (attackKey: string) => {
      const atk = BOSS_ATTACKS[attackKey];
      if (atk) {
        g.boss.chooseAttack(atk);
      }
    },
    getBossAIDiagnostics: () => ({
      subgoal: g.boss.ai.getCurrentSubgoal()?.type ?? null,
      subgoalData: g.boss.ai.getCurrentSubgoal(),
      goalStack: g.boss.ai.goalStack.map((s: any) => ({ ...s })),
      attackCooldown: g.boss.ai.attackCooldown,
      strafeDir: g.boss.ai.strafeDir,
      isAttackActiveFrames: g.boss.ai.isAttackActiveFrames,
      locomotionWeights: { ...g.boss.locomotion.currentWeights },
      locomotionMasterWeight: g.boss.locomotion.locomotionMasterWeight,
      activeClip: g.boss.bodyController.currentActionName,
      upperClip: g.boss.bodyController.currentUpperActionName,
      lowerClip: g.boss.bodyController.currentLowerActionName,
      turnDirection: g.boss.bodyController.turnDirection,
      yaw: g.boss.group.rotation.y,
      strafeLeftTime: g.boss.locomotion.strafeLeftAction?.time ?? 0,
      strafeRightTime: g.boss.locomotion.strafeRightAction?.time ?? 0,
      turnLeftTime: g.boss.bodyController.turnLayer.turnLeftAction?.time ?? 0,
      turnRightTime: g.boss.bodyController.turnLayer.turnRightAction?.time ?? 0,
      runTime: g.boss.locomotion.runAction?.time ?? 0,
      repositionCooldown: g.boss.ai.repositionCooldown,
      recentHitCount: g.boss.ai.recentHitTimestamps.length,
      isRepositionActive: g.boss.locomotion.isRepositionActive,
      activeDodgeDirection: g.boss.bodyController.repositionLayer.activeDodgeDirection,
      dodgeActionRunning: !!g.boss.bodyController.repositionLayer.activeDodgeLowerAction?.isRunning(),
      repositionUpperWeight: g.boss.bodyController.repositionLayer.repositionUpperGuardAction?.getEffectiveWeight() ?? 0,
      repositionLowerWeight: g.boss.bodyController.repositionLayer.activeDodgeLowerAction?.getEffectiveWeight() ?? 0,
      leftHandGripDistance: g.boss.getLeftHandGripDistance(),
      twoHandIKWeight: g.boss.twoHandIK.gripWeight,
      hitboxDebugVisible: g.hitboxDebugOverlay.isVisible,
      locomotionWeightSum:
        (g.boss.locomotion.idleAction?.isRunning() ? g.boss.locomotion.idleAction.getEffectiveWeight() : 0) +
        (g.boss.locomotion.walkForwardAction?.isRunning() ? g.boss.locomotion.walkForwardAction.getEffectiveWeight() : 0) +
        (g.boss.locomotion.walkBackAction?.isRunning() ? g.boss.locomotion.walkBackAction.getEffectiveWeight() : 0) +
        (g.boss.locomotion.strafeLeftAction?.isRunning() ? g.boss.locomotion.strafeLeftAction.getEffectiveWeight() : 0) +
        (g.boss.locomotion.strafeRightAction?.isRunning() ? g.boss.locomotion.strafeRightAction.getEffectiveWeight() : 0) +
        (g.boss.locomotion.runAction?.isRunning() ? g.boss.locomotion.runAction.getEffectiveWeight() : 0),
      fullBodyActionRunningCount: Array.from((g.boss.bodyController.actions as Map<string, THREE.AnimationAction>).values()).filter(
        (a) => a.isRunning() && a.enabled && a.getEffectiveWeight() > 0.05,
      ).length,
    }),
    triggerBossReposition: (dir?: 'front' | 'back' | 'left' | 'right', intent: any = 'evade', skipAlign = false) => {
      g.boss.ai.repositionCooldown = 0;
      return g.boss.ai.triggerRepositionJump(g.player.group.position, g.arena, g.arena.radius, intent, dir, skipAlign);
    },
    setBossRepositionCooldown: (cd: number) => {
      g.boss.ai.repositionCooldown = cd;
    },
    queueBossCombo: (openerKey: string, followupKey: string) => {
      const opener = BOSS_ATTACKS[openerKey] || BOSS_ATTACKS.combo;
      const followup = BOSS_ATTACKS[followupKey] || BOSS_ATTACKS.downward;
      g.boss.ai.clearGoalStack();
      g.boss.ai.queueCombo(opener, followup);
    },
    setPlayerPosition: (pos: { x: number; y: number; z: number }) => {
      g.player.group.position.set(pos.x, pos.y, pos.z);
    },
    setBossPosition: (pos: { x: number; y: number; z: number }) => {
      g.boss.group.position.set(pos.x, pos.y, pos.z);
      g.publishDiagnostics();
    },
    setBossAttackCooldown: (cd: number) => {
      g.boss.ai.attackCooldown = cd;
    },
    setBossSubgoal: (subgoal: any) => {
      g.boss.ai.clearGoalStack();
      g.boss.ai.pushSubgoal(subgoal);
    },
    triggerGroundSlam: (pos?: any) => {
      const p = pos
        ? (pos instanceof THREE.Vector3 ? pos : new THREE.Vector3(pos.x, pos.y, pos.z))
        : g.boss.group.position.clone().add(new THREE.Vector3(0, 0, 2));
      g.vfx.triggerGroundSlam(p, g.arena.floorMesh);
    },
    triggerBloodBurst: (pos?: any, dir?: any) => {
      const p = pos
        ? (pos instanceof THREE.Vector3 ? pos : new THREE.Vector3(pos.x, pos.y, pos.z))
        : g.player.group.position.clone().add(new THREE.Vector3(0, 1, 0));
      const d = dir
        ? (dir instanceof THREE.Vector3 ? dir : new THREE.Vector3(dir.x, dir.y, dir.z))
        : new THREE.Vector3(0, 0.5, 1);
      g.vfx.spawnBloodBurst(p, d, true);
    },
    triggerHitSparks: (pos?: any, dir?: any) => {
      const p = pos
        ? (pos instanceof THREE.Vector3 ? pos : new THREE.Vector3(pos.x, pos.y, pos.z))
        : g.player.group.position.clone().add(new THREE.Vector3(0, 1, 0));
      const d = dir
        ? (dir instanceof THREE.Vector3 ? dir : new THREE.Vector3(dir.x, dir.y, dir.z))
        : new THREE.Vector3(0, 0.8, 0.6).normalize();
      g.vfx.spawnHitSparks(p, d, true);
    },
    triggerSlashArc: (origin?: THREE.Vector3, rotation?: THREE.Euler, color?: number | string) => {
      const o = origin || g.player.group.position.clone().add(new THREE.Vector3(0, 1, 0));
      const r = rotation || new THREE.Euler(0, g.player.group.rotation.y, 0);
      g.vfx.spawnSlashArc(o, r, 1.2, color || 0xffe066);
    },
    getVfxSystem: () => g.vfx,
    getProfiler: () => g.profiler,
    triggerRestart: () => g.resetRun(),
    getInputController: () => g.input,
    getMusicState: () => g.audio.bossMusic.getState(),
    startBossMusic: () => g.audio.startBossMusic(),
    stopBossMusic: (fade?: number) => g.audio.stopBossMusic(fade),
    transitionToBossPhase2: () => g.audio.transitionToBossPhase2(),
    getMobileDeviceController: () => g.mobileDeviceController,
    getAudioDiagnostics: () => g.audio.getAudioDiagnostics(),
    getCloakDiagnostics: () => ({
      player: g.player.getCloakDiagnostics(),
      boss: g.boss.getCloakDiagnostics(),
    }),
    setCameraOrbit: (yaw: number, pitch: number, dist?: number) => {
      g.cameraRig.yaw = yaw;
      g.cameraRig.pitch = pitch;
      if (typeof dist === 'number') {
        g.cameraRig.distance = dist;
      }
      g.cameraRig.snapTo(g.player.group.position, g.arena.radius);
      g.render();
    },
  };
}
