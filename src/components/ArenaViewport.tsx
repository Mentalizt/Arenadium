import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  ARENA_BLOCKS,
  ArenaBlock,
  BOT_SPEC,
  BUILD_RULES_SPEC,
  BlockRotationDeg,
  BotAgentState,
  BotTargetInput,
  BuildableBlockKind,
  CROSSBOW_SPEC,
  ENEMY_SPEC,
  FAN_SPEC,
  FRAGILE_SPEC,
  HALF_TERRAIN_L,
  HALF_TERRAIN_W,
  HAZARD_SPEC,
  LAUNCHER_SPEC,
  MINE_SPEC,
  MOVEMENT_SPEC,
  MovingBlockDynamicState,
  PLAYER_SPEC,
  TEAM_COLORS,
  TELEPORTER_SPEC,
  WATER_SPEC,
  canPlaceBlock,
  checkHazardHit,
  checkSweptHazardHit,
  clampBlockCenterToArena,
  clampToArenaBarrier,
  computeBarrierHitDistance,
  computeBlackHolePullVelocity,
  computeDashEndPosition,
  computeFanWindVelocity,
  computeIceVelocityStep,
  computeLauncherShotVelocity,
  computeLedgeSlipStep,
  computeSegmentWallHitDistance,
  distancePointToSegment2D,
  doesBoxIntersectBombBlast,
  doesCorpseOverlapBlock,
  getCameraOffsets,
  getClippedFanWindLength,
  getClippedFireBeamLengths,
  getDirectionFromRotationDeg,
  getEffectiveBlockSize,
  getFireYawRad,
  getFragileCrackStage,
  getLauncherPadPopOffset,
  getMoveSpeed,
  getSpikeExtensionRatio,
  getSpinnerAngleRad,
  getSupportHeightAt,
  isGroundedForDash,
  isPointInsideBombBlast,
  isWaterFloorDeath,
  resolveBlockCollisions,
  shouldBlocksRun,
  shouldClearArenaForBlockLimit,
  stepBotAIAgents,
  stepBuildCursor,
  stepMovingBlockDynamic,
  stepPlayerPosition,
} from '../game/arenaPhysics';
import {
  BlockMeshHandles,
  BoltMeshHandle,
  FloatingCorpseMeshHandle,
  createBuildableBlockMesh,
  createCrossbowBoltMesh,
  createFloatingCorpseMesh,
} from '../game/blockMeshes';
import { type RlPolicy } from '../game/rlPolicy';
import { createSquadAgentPolicy } from '../game/rlTrainer';
import {
  type AiMoveDecision,
  GameMode,
  GOAL_CUBE_SPEC,
  SoloPhase,
  TeamMode,
  computeAiMoveStep,
  computeAiMoveStepForTeam,
  didTouchGoalCube,
  planAiBlockPlacement,
  planAiBlockPlacementForTeam,
} from '../game/soloMatch';
import {
  MultiPhase,
  PlayerPoseSnapshot,
  PlayerSlotId,
} from '../server/multiRooms';
import { SeaMode } from '../game/seaSystem';
import { buildArenaScene } from '../game/stadiumBuilder';
import { mixColorWithEmissive } from '../game/unlitShading';
import { soundEngine } from '../game/soundEffects';
import { DashAimState } from './ActionControls';

export interface DashCommand {
  seq: number;
  direction: { x: number; z: number } | null;
}

export interface DashCooldownState {
  ratio: number;
  remainingSec: number;
}

export interface AiPlacementCommand {
  seq: number;
  kind: BuildableBlockKind;
}

export interface LiveSelfPlayAgentTrace {
  team: 'left' | 'right';
  index: number;
  maxProgress: number;
  deaths: number;
  goalReached: boolean;
  moveTrace: Record<string, number>;
}

interface ArenaViewportProps {
  paused: boolean;
  menuActive?: boolean;
  gameMode?: GameMode;
  soloPhase?: SoloPhase | null;
  multiPhase?: MultiPhase | null;
  teamMode?: TeamMode;
  localSlotId?: PlayerSlotId;
  maxDeathsPerTurn?: number;
  restoreRoundSeq?: number;
  externalBlocks?: ArenaBlock[];
  remotePosesRef?: React.MutableRefObject<Record<string, PlayerPoseSnapshot>>;
  deathsThisTurn?: Record<string, number>;
  sprintActive: boolean;
  cameraDistance: number;
  seaMode: SeaMode;
  joystickVectorRef: React.MutableRefObject<{ x: number; z: number }>;
  keyboardVectorRef: React.MutableRefObject<{ x: number; z: number }>;
  dashAimRef: React.MutableRefObject<DashAimState>;
  dashCommand: DashCommand;
  resetSeq: number;
  clearSeq: number;
  selectedBuildKind: BuildableBlockKind | null;
  buildRotationDeg: BlockRotationDeg;
  confirmBuildSeq: number;
  aiPlacementCmd?: AiPlacementCommand | null;
  leftAiPlacementCmd?: AiPlacementCommand | null;
  watchCameraTarget?: 'overview' | 'left' | 'right';
  onCanPlaceChange: (canPlace: boolean) => void;
  onBuildPlaced: () => void;
  onAiPlacementDone?: (seq: number, placed: boolean) => void;
  onLeftAiPlacementDone?: (seq: number, placed: boolean) => void;
  onBlocksChange?: (blocks: ArenaBlock[]) => void;
  onGoalReached?: (winner: 'player' | 'ai') => void;
  onSoloDeathsChange?: (playerDeaths: number, aiDeaths: number) => void;
  onBotMoveSkip?: (team: 'left' | 'right') => void;
  onMultiPlaceBlock?: (
    x: number,
    z: number,
    rotationDeg: BlockRotationDeg,
  ) => void;
  onLocalPoseSync?: (pose: PlayerPoseSnapshot) => void;
  onMultiDeath?: () => void;
  onMultiGoalTouch?: () => void;
  onMultiWorldBlockEvent?: (
    blockId: string,
    cause: 'mine_step' | 'fragile_break',
  ) => void;
  onDashCooldownUpdate: (cd: DashCooldownState) => void;
  onSprintHoldChange: (held: boolean) => void;
  onSceneReady?: () => void;
  renderScale?: number;
  targetFps?: 30 | 60;
  particlesEnabled?: boolean;
  leftRlPolicy?: RlPolicy | null;
  rightRlPolicy?: RlPolicy | null;
  liveAgentTracesRef?: React.MutableRefObject<LiveSelfPlayAgentTrace[]>;
}

interface ParticleSlot {
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
}

interface PlacedBlockEntry {
  data: ArenaBlock;
  anchorX: number;
  anchorZ: number;
  movingState: MovingBlockDynamicState;
  lastShotIdx: number;
  launcherPopTimer?: number;
  fragileCracking?: boolean;
  fragileTimer?: number;
  fragileStage?: number;
  botState?: BotAgentState;
  handles: BlockMeshHandles;
}

interface ActiveArrow {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  handle: BoltMeshHandle;
}

interface FloatingCorpse {
  x: number;
  z: number;
  phase: number;
  handle: FloatingCorpseMeshHandle;
}

const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _dummyMat = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _pColor = new THREE.Color();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _planeNormal = new THREE.Vector3(0, 1, 0);
const _aimPlane = new THREE.Plane(_planeNormal, 0);
const _aimHit = new THREE.Vector3();
const _remotePos = new THREE.Vector3();
const BARRIER_EDGES = ['left', 'right', 'top', 'bottom'] as const;

export const ArenaViewport: React.FC<ArenaViewportProps> = ({
  paused,
  menuActive = false,
  gameMode = 'test',
  soloPhase = null,
  multiPhase = null,
  teamMode = '1v1',
  localSlotId = 'left_0',
  maxDeathsPerTurn = 3,
  restoreRoundSeq = 0,
  externalBlocks,
  remotePosesRef,
  deathsThisTurn,
  sprintActive,
  cameraDistance,
  seaMode,
  joystickVectorRef,
  keyboardVectorRef,
  dashAimRef,
  dashCommand,
  resetSeq,
  clearSeq,
  selectedBuildKind,
  buildRotationDeg,
  confirmBuildSeq,
  aiPlacementCmd = null,
  leftAiPlacementCmd = null,
  watchCameraTarget = 'overview',
  onCanPlaceChange,
  onBuildPlaced,
  onAiPlacementDone,
  onLeftAiPlacementDone,
  onBlocksChange,
  onGoalReached,
  onSoloDeathsChange,
  onBotMoveSkip,
  onMultiPlaceBlock,
  onLocalPoseSync,
  onMultiDeath,
  onMultiGoalTouch,
  onMultiWorldBlockEvent,
  onDashCooldownUpdate,
  onSprintHoldChange,
  onSceneReady,
  renderScale = 1,
  targetFps = 60,
  particlesEnabled = true,
  leftRlPolicy = null,
  rightRlPolicy = null,
  liveAgentTracesRef,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);

  const pausedRef = useRef(paused);
  const menuActiveRef = useRef(menuActive);
  const gameModeRef = useRef<GameMode>(gameMode);
  const soloPhaseRef = useRef<SoloPhase | null>(soloPhase);
  const multiPhaseRef = useRef<MultiPhase | null>(multiPhase);
  const teamModeRef = useRef<TeamMode>(teamMode);
  const localSlotIdRef = useRef<PlayerSlotId>(localSlotId);
  const maxDeathsRef = useRef<number>(maxDeathsPerTurn);
  const watchCameraTargetRef = useRef<'overview' | 'left' | 'right'>(watchCameraTarget);
  const remotePosesPropRef = useRef(remotePosesRef);
  const deathsThisTurnRef = useRef(deathsThisTurn);
  const sprintActiveRef = useRef(sprintActive);
  const cameraDistanceRef = useRef(cameraDistance);
  const seaModeRef = useRef(seaMode);
  const selectedBuildKindRef = useRef(selectedBuildKind);
  const buildRotationRef = useRef(buildRotationDeg);
  const onCanPlaceRef = useRef(onCanPlaceChange);
  const onBuildPlacedRef = useRef(onBuildPlaced);
  const onAiPlacementDoneRef = useRef(onAiPlacementDone);
  const onLeftAiPlacementDoneRef = useRef(onLeftAiPlacementDone);
  const onBlocksChangeRef = useRef(onBlocksChange);
  const onGoalReachedRef = useRef(onGoalReached);
  const onSoloDeathsChangeRef = useRef(onSoloDeathsChange);
  const onBotMoveSkipRef = useRef(onBotMoveSkip);
  const onMultiPlaceBlockRef = useRef(onMultiPlaceBlock);
  const onLocalPoseSyncRef = useRef(onLocalPoseSync);
  const onMultiDeathRef = useRef(onMultiDeath);
  const onMultiGoalTouchRef = useRef(onMultiGoalTouch);
  const onMultiWorldBlockEventRef = useRef(onMultiWorldBlockEvent);
  const onDashCooldownRef = useRef(onDashCooldownUpdate);
  const onSprintHoldChangeRef = useRef(onSprintHoldChange);
  const onSceneReadyRef = useRef(onSceneReady);
  const renderScaleRef = useRef(renderScale);
  const targetFpsRef = useRef(targetFps);
  const particlesEnabledRef = useRef(particlesEnabled);
  const leftRlPolicyRef = useRef<RlPolicy | null>(leftRlPolicy);
  const rightRlPolicyRef = useRef<RlPolicy | null>(rightRlPolicy);
  const liveAgentTracesPropRef = useRef(liveAgentTracesRef);

  pausedRef.current = paused;
  menuActiveRef.current = menuActive;
  gameModeRef.current = gameMode;
  soloPhaseRef.current = soloPhase;
  multiPhaseRef.current = multiPhase;
  teamModeRef.current = teamMode;
  localSlotIdRef.current = localSlotId;
  maxDeathsRef.current = maxDeathsPerTurn;
  watchCameraTargetRef.current = watchCameraTarget;
  remotePosesPropRef.current = remotePosesRef;
  deathsThisTurnRef.current = deathsThisTurn;
  sprintActiveRef.current = sprintActive;
  cameraDistanceRef.current = cameraDistance;
  seaModeRef.current = seaMode;
  selectedBuildKindRef.current = selectedBuildKind;
  buildRotationRef.current = buildRotationDeg;
  onCanPlaceRef.current = onCanPlaceChange;
  onBuildPlacedRef.current = onBuildPlaced;
  onAiPlacementDoneRef.current = onAiPlacementDone;
  onLeftAiPlacementDoneRef.current = onLeftAiPlacementDone;
  onBlocksChangeRef.current = onBlocksChange;
  onGoalReachedRef.current = onGoalReached;
  onSoloDeathsChangeRef.current = onSoloDeathsChange;
  onBotMoveSkipRef.current = onBotMoveSkip;
  onMultiPlaceBlockRef.current = onMultiPlaceBlock;
  onLocalPoseSyncRef.current = onLocalPoseSync;
  onMultiDeathRef.current = onMultiDeath;
  onMultiGoalTouchRef.current = onMultiGoalTouch;
  onMultiWorldBlockEventRef.current = onMultiWorldBlockEvent;
  onDashCooldownRef.current = onDashCooldownUpdate;
  onSprintHoldChangeRef.current = onSprintHoldChange;
  onSceneReadyRef.current = onSceneReady;
  renderScaleRef.current = renderScale;
  targetFpsRef.current = targetFps;
  particlesEnabledRef.current = particlesEnabled;
  leftRlPolicyRef.current = leftRlPolicy;
  rightRlPolicyRef.current = rightRlPolicy;
  liveAgentTracesPropRef.current = liveAgentTracesRef;

  const dashTriggerRef = useRef<((dir: { x: number; z: number } | null) => void) | null>(
    null,
  );
  const resetTriggerRef = useRef<(() => void) | null>(null);
  const clearArenaTriggerRef = useRef<(() => void) | null>(null);
  const restoreRoundTriggerRef = useRef<(() => void) | null>(null);
  const externalBlocksSyncRef = useRef<((blocks: ArenaBlock[]) => void) | null>(null);
  const seaModeSyncRef = useRef<((mode: SeaMode) => void) | null>(null);
  const renderScaleSyncRef = useRef<((scale: number) => void) | null>(null);
  const particlesSyncRef = useRef<((enabled: boolean) => void) | null>(null);
  const markPausedDirtyRef = useRef<(() => void) | null>(null);
  const buildSelectSyncRef = useRef<((kind: BuildableBlockKind | null) => void) | null>(
    null,
  );
  const buildRotateSyncRef = useRef<((deg: BlockRotationDeg) => void) | null>(null);
  const confirmBuildTriggerRef = useRef<(() => void) | null>(null);
  const aiPlaceTriggerRef = useRef<((seq: number, kind: BuildableBlockKind) => void) | null>(
    null,
  );
  const leftAiPlaceTriggerRef = useRef<((seq: number, kind: BuildableBlockKind) => void) | null>(
    null,
  );

  useEffect(() => {
    if (dashCommand.seq > 0) {
      dashTriggerRef.current?.(dashCommand.direction);
    }
  }, [dashCommand]);

  useEffect(() => {
    if (resetSeq > 0) {
      resetTriggerRef.current?.();
      markPausedDirtyRef.current?.();
    }
  }, [resetSeq]);

  useEffect(() => {
    if (clearSeq > 0) {
      clearArenaTriggerRef.current?.();
      markPausedDirtyRef.current?.();
    }
  }, [clearSeq]);

  useEffect(() => {
    if (restoreRoundSeq > 0) {
      restoreRoundTriggerRef.current?.();
      markPausedDirtyRef.current?.();
    }
  }, [restoreRoundSeq]);

  useEffect(() => {
    if (gameMode === 'multi' && externalBlocks) {
      externalBlocksSyncRef.current?.(externalBlocks);
      markPausedDirtyRef.current?.();
    }
  }, [externalBlocks, gameMode]);

  useEffect(() => {
    seaModeSyncRef.current?.(seaMode);
    markPausedDirtyRef.current?.();
  }, [seaMode]);

  useEffect(() => {
    renderScaleSyncRef.current?.(renderScale);
    markPausedDirtyRef.current?.();
  }, [renderScale]);

  useEffect(() => {
    particlesSyncRef.current?.(particlesEnabled);
    markPausedDirtyRef.current?.();
  }, [particlesEnabled]);

  useEffect(() => {
    markPausedDirtyRef.current?.();
  }, [paused, menuActive, cameraDistance, watchCameraTarget]);

  useEffect(() => {
    buildSelectSyncRef.current?.(selectedBuildKind);
    markPausedDirtyRef.current?.();
  }, [selectedBuildKind]);

  useEffect(() => {
    buildRotateSyncRef.current?.(buildRotationDeg);
    markPausedDirtyRef.current?.();
  }, [buildRotationDeg]);

  const lastConfirmSeqRef = useRef(0);
  const lastAiPlacementSeqRef = useRef(0);
  const lastLeftAiPlacementSeqRef = useRef(0);

  useEffect(() => {
    if (confirmBuildSeq > 0 && confirmBuildSeq !== lastConfirmSeqRef.current) {
      lastConfirmSeqRef.current = confirmBuildSeq;
      confirmBuildTriggerRef.current?.();
    }
  }, [confirmBuildSeq]);

  useEffect(() => {
    if (
      aiPlacementCmd &&
      aiPlacementCmd.seq > 0 &&
      aiPlacementCmd.seq !== lastAiPlacementSeqRef.current
    ) {
      lastAiPlacementSeqRef.current = aiPlacementCmd.seq;
      aiPlaceTriggerRef.current?.(aiPlacementCmd.seq, aiPlacementCmd.kind);
    }
  }, [aiPlacementCmd]);

  useEffect(() => {
    if (
      leftAiPlacementCmd &&
      leftAiPlacementCmd.seq > 0 &&
      leftAiPlacementCmd.seq !== lastLeftAiPlacementSeqRef.current
    ) {
      lastLeftAiPlacementSeqRef.current = leftAiPlacementCmd.seq;
      leftAiPlaceTriggerRef.current?.(leftAiPlacementCmd.seq, leftAiPlacementCmd.kind);
    }
  }, [leftAiPlacementCmd]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(renderScaleRef.current);
    renderer.setSize(container.clientWidth || 1440, container.clientHeight || 900);

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'arena-canvas');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);

    const camera = new THREE.PerspectiveCamera(
      48,
      (container.clientWidth || 1440) / (container.clientHeight || 900),
      0.5,
      300,
    );

    const built = buildArenaScene(
      scene,
      renderer,
      seaModeRef.current,
    );
    built.particleMesh.visible = false;

    let needsPausedRender = true;
    markPausedDirtyRef.current = () => {
      needsPausedRender = true;
    };
    seaModeSyncRef.current = (mode: SeaMode) => {
      built.ocean.setMode(mode);
      needsPausedRender = true;
    };
    renderScaleSyncRef.current = (scale: number) => {
      renderer.setPixelRatio(scale);
      renderer.setSize(
        container.clientWidth || window.innerWidth,
        container.clientHeight || window.innerHeight,
      );
      needsPausedRender = true;
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const placedBlocks: PlacedBlockEntry[] = [];
    const roundRestorableSnapshots: ArenaBlock[] = [];
    const activeArrows: ActiveArrow[] = [];
    const floatingCorpses: FloatingCorpse[] = [];
    let nextBlockId = 1;
    let ghostHandles: BlockMeshHandles | null = null;
    let lastValidBroadcast: boolean | null = null;

    let leftBotStationarySec = 0;
    let rightBotStationarySec = 0;
    let lastLeftBotPos = { x: 0, z: 0 };
    let lastRightBotPos = { x: 0, z: 0 };
    let lastTrackedSoloPhase: string | null = null;
    let leftAiIsIdle = false;
    let rightAiIsIdle = false;
    let leftCarryDelta = { x: 0, z: 0 };
    let rightCarryDelta = { x: 0, z: 0 };

    const buildCursor = {
      x: -16,
      z: 0,
      stepCooldown: 0,
    };

    const allBlocksCache: ArenaBlock[] = [...ARENA_BLOCKS];
    const activePortalsCache: PlacedBlockEntry[] = [];
    const syncPlacedBlocksCache = () => {
      allBlocksCache.length = ARENA_BLOCKS.length;
      for (let i = 0; i < ARENA_BLOCKS.length; i++) {
        allBlocksCache[i] = ARENA_BLOCKS[i];
      }
      activePortalsCache.length = 0;
      for (let i = 0; i < placedBlocks.length; i++) {
        const entry = placedBlocks[i];
        allBlocksCache.push(entry.data);
        if (entry.data.kind === 'teleporter_1x1') {
          activePortalsCache.push(entry);
        }
      }
    };
    const getAllBlocks = (): ArenaBlock[] => allBlocksCache;

    const getSlotSpawn = (slotId: PlayerSlotId) => {
      switch (slotId) {
        case 'left_1':
          return {
            x: PLAYER_SPEC.spawnX,
            y: PLAYER_SPEC.spawnY,
            z: PLAYER_SPEC.spawnZ + 1.0,
            facing: Math.PI / 2,
            facingX: 1,
            facingZ: 0,
            team: 'left' as const,
            colorHex: 0xf43f5e,
          };
        case 'right_0':
          return {
            x: ENEMY_SPEC.spawnX,
            y: ENEMY_SPEC.spawnY,
            z: ENEMY_SPEC.spawnZ,
            facing: -Math.PI / 2,
            facingX: -1,
            facingZ: 0,
            team: 'right' as const,
            colorHex: TEAM_COLORS.right,
          };
        case 'right_1':
          return {
            x: ENEMY_SPEC.spawnX,
            y: ENEMY_SPEC.spawnY,
            z: ENEMY_SPEC.spawnZ - 1.0,
            facing: -Math.PI / 2,
            facingX: -1,
            facingZ: 0,
            team: 'right' as const,
            colorHex: 0x60a5fa,
          };
        default:
          return {
            x: PLAYER_SPEC.spawnX,
            y: PLAYER_SPEC.spawnY,
            z: PLAYER_SPEC.spawnZ,
            facing: Math.PI / 2,
            facingX: 1,
            facingZ: 0,
            team: 'left' as const,
            colorHex: TEAM_COLORS.left,
          };
      }
    };

    const initialCam = getCameraOffsets(cameraDistanceRef.current);

    const sim = {
      time: 0,
      px: PLAYER_SPEC.spawnX,
      py: PLAYER_SPEC.spawnY,
      pz: PLAYER_SPEC.spawnZ,
      vy: 0,
      launchVx: 0,
      launchVz: 0,
      launchGravity: 26,
      teleportCooldown: 0,
      iceVx: 0,
      iceVz: 0,
      lastMoveVx: 0,
      lastMoveVz: 0,
      wasOnIce: false,
      onStickySurface: false,
      facingX: 1,
      facingZ: 0,
      facingAngle: Math.PI / 2,
      walkDist: 0,
      squashY: 1,
      squashXZ: 1,
      dashTimer: 0,
      dashCooldown: 0,
      dashStartX: PLAYER_SPEC.spawnX,
      dashStartZ: PLAYER_SPEC.spawnZ,
      dashTargetX: PLAYER_SPEC.spawnX,
      dashTargetZ: PLAYER_SPEC.spawnZ,
      respawnTimer: 0,
      playerDeathsThisTurn: 0,
      enemyX: ENEMY_SPEC.spawnX,
      enemyY: ENEMY_SPEC.spawnY,
      enemyZ: ENEMY_SPEC.spawnZ,
      enemyVy: 0,
      enemyLaunchVx: 0,
      enemyLaunchVz: 0,
      enemyLaunchGravity: 26,
      enemyTeleportCooldown: 0,
      enemyRespawnTimer: 0,
      enemyDeathsThisTurn: 0,
      enemyDashTimer: 0,
      enemyDashCooldown: 0,
      enemyDashStartX: ENEMY_SPEC.spawnX,
      enemyDashStartZ: ENEMY_SPEC.spawnZ,
      enemyDashTargetX: ENEMY_SPEC.spawnX,
      enemyDashTargetZ: ENEMY_SPEC.spawnZ,
      enemyIceVx: 0,
      enemyIceVz: 0,
      enemyLastMoveVx: 0,
      enemyLastMoveVz: 0,
      enemyWasOnIce: false,
      enemyFacingAngle: -Math.PI / 2,
      enemyWalkDist: 0,
      goalWinReported: false,
      barrierCooldownSound: 0,
      barrierFlashes: { left: 0, right: 0, top: 0, bottom: 0 },
      camX: PLAYER_SPEC.spawnX,
      camY: PLAYER_SPEC.spawnY + 0.4 + initialCam.offsetY,
      camZ: PLAYER_SPEC.spawnZ + initialCam.offsetZ,
      camOffY: initialCam.offsetY,
      camOffZ: initialCam.offsetZ,
      lookX: PLAYER_SPEC.spawnX,
      lookY: PLAYER_SPEC.spawnY + 0.4,
      lookZ: PLAYER_SPEC.spawnZ,
      hudEmitTimer: 0,
      poseEmitTimer: 0,
    };

    interface LiveSelfPlayAgent {
      team: 'left' | 'right';
      index: number;
      x: number;
      y: number;
      z: number;
      spawnX: number;
      spawnZ: number;
      vy: number;
      launchVx: number;
      launchVz: number;
      launchGravity: number;
      portalCooldown: number;
      iceVx: number;
      iceVz: number;
      lastMoveVx: number;
      lastMoveVz: number;
      wasOnIce: boolean;
      facingAngle: number;
      walkDist: number;
      squashY: number;
      squashXZ: number;
      dashTimer: number;
      dashCooldown: number;
      dashStartX: number;
      dashStartZ: number;
      dashTargetX: number;
      dashTargetZ: number;
      preX: number;
      preY: number;
      preZ: number;
      preSupportBlockId: string | null;
      wasDashingThisStep: boolean;
      respawnTimer: number;
      deathsThisTurn: number;
      aiTimer: number;
      lastDecision: AiMoveDecision | null;
      maxProgress: number;
      goalReached: boolean;
      moveTrace: Record<string, number>;
    }

    const createLiveAgents = (team: 'left' | 'right'): LiveSelfPlayAgent[] => {
      const spawn = team === 'left' ? PLAYER_SPEC : ENEMY_SPEC;
      return Array.from({ length: 10 }, (_, i) => {
        const spawnZ = -1.35 + (i / 9) * 2.7;
        return {
          team,
          index: i,
          x: spawn.spawnX,
          y: PLAYER_SPEC.spawnY,
          z: spawnZ,
          spawnX: spawn.spawnX,
          spawnZ,
          vy: 0,
          launchVx: 0,
          launchVz: 0,
          launchGravity: 26,
          portalCooldown: 0,
          iceVx: 0,
          iceVz: 0,
          lastMoveVx: 0,
          lastMoveVz: 0,
          wasOnIce: false,
          facingAngle: team === 'left' ? Math.PI / 2 : -Math.PI / 2,
          walkDist: 0,
          squashY: 1,
          squashXZ: 1,
          dashTimer: 0,
          dashCooldown: 0,
          dashStartX: spawn.spawnX,
          dashStartZ: spawnZ,
          dashTargetX: spawn.spawnX,
          dashTargetZ: spawnZ,
          preX: spawn.spawnX,
          preY: PLAYER_SPEC.spawnY,
          preZ: spawnZ,
          preSupportBlockId: null,
          wasDashingThisStep: false,
          respawnTimer: 0,
          deathsThisTurn: 0,
          aiTimer: (i % 4) * 0.03,
          lastDecision: null,
          maxProgress: 0,
          goalReached: false,
          moveTrace: {},
        };
      });
    };

    const resetLiveAgent = (bot: LiveSelfPlayAgent, isRespawn: boolean = false) => {
      bot.x = bot.spawnX;
      bot.y = PLAYER_SPEC.spawnY;
      bot.z = bot.spawnZ;
      bot.vy = 0;
      bot.launchVx = 0;
      bot.launchVz = 0;
      bot.launchGravity = 26;
      bot.portalCooldown = 0;
      bot.iceVx = 0;
      bot.iceVz = 0;
      bot.lastMoveVx = 0;
      bot.lastMoveVz = 0;
      bot.wasOnIce = false;
      bot.facingAngle = bot.team === 'left' ? Math.PI / 2 : -Math.PI / 2;
      bot.dashTimer = 0;
      bot.dashCooldown = 0;
      bot.preX = bot.spawnX;
      bot.preY = PLAYER_SPEC.spawnY;
      bot.preZ = bot.spawnZ;
      bot.preSupportBlockId = null;
      bot.wasDashingThisStep = false;
      bot.aiTimer = 0;
      bot.lastDecision = null;
      bot.respawnTimer = isRespawn ? 1.0 : 0;
      if (!isRespawn) {
        bot.deathsThisTurn = 0;
        bot.maxProgress = 0;
        bot.goalReached = false;
        bot.moveTrace = {};
      }
    };

    const liveChampions = createLiveAgents('left');
    const liveChallengers = createLiveAgents('right');

    const syncLiveAgentTracesToParent = () => {
      const target = liveAgentTracesPropRef.current;
      if (!target) return;
      target.current = [...liveChampions, ...liveChallengers].map((b) => ({
        team: b.team,
        index: b.index,
        maxProgress: Number(b.maxProgress.toFixed(2)),
        deaths: b.deathsThisTurn,
        goalReached: b.goalReached,
        moveTrace: { ...b.moveTrace },
      }));
    };

    camera.position.set(sim.camX, sim.camY, sim.camZ);
    camera.lookAt(sim.lookX, sim.lookY, sim.lookZ);

    const particlePool: ParticleSlot[] = Array.from({ length: 64 }, () => ({
      active: false,
      age: 0,
      life: 0.4,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      scale: 1,
    }));
    let particleCursor = 0;
    let hasActiveParticles = false;

    particlesSyncRef.current = (enabled: boolean) => {
      if (!enabled) {
        for (let i = 0; i < particlePool.length; i++) {
          particlePool[i].active = false;
        }
        hasActiveParticles = false;
        built.particleMesh.visible = false;
      }
      needsPausedRender = true;
    };

    const spawnParticle = (
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      life: number,
      scale: number,
      colorHex: number,
    ) => {
      if (!particlesEnabledRef.current) return;
      const idx = particleCursor;
      particleCursor = (particleCursor + 1) % particlePool.length;
      const p = particlePool[idx];
      p.active = true;
      p.age = 0;
      p.life = life;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.scale = scale;
      hasActiveParticles = true;
      built.particleMesh.visible = true;
      _pColor.setHex(colorHex);
      built.particleMesh.setColorAt(idx, _pColor);
      if (built.particleMesh.instanceColor) {
        built.particleMesh.instanceColor.needsUpdate = true;
      }
    };

    const spawnBurst = (x: number, y: number, z: number, colorHex: number) => {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        spawnParticle(
          x,
          y + 0.4,
          z,
          Math.cos(a) * (1.8 + Math.random() * 2.2),
          1.8 + Math.random() * 2.2,
          Math.sin(a) * (1.8 + Math.random() * 2.2),
          0.38 + Math.random() * 0.16,
          0.95,
          colorHex,
        );
      }
    };

    const refreshGhostValidityAndTransform = () => {
      const kind = selectedBuildKindRef.current;
      if (!kind || !ghostHandles) return;
      const deg = buildRotationRef.current;
      const eff = getEffectiveBlockSize(kind, deg);
      const clamped = clampBlockCenterToArena(
        buildCursor.x,
        buildCursor.z,
        eff.width,
        eff.depth,
      );
      buildCursor.x = clamped.x;
      buildCursor.z = clamped.z;

      built.buildGhostGroup.position.set(buildCursor.x, 0, buildCursor.z);
      built.buildGhostGroup.rotation.y = -(deg * Math.PI) / 180;

      const valid = canPlaceBlock(
        buildCursor.x,
        buildCursor.z,
        eff.width,
        eff.depth,
        getAllBlocks(),
        kind,
        deg,
        eff.bottomY,
        eff.height,
      );
      ghostHandles.setGhostValid?.(valid);
      if (lastValidBroadcast !== valid) {
        lastValidBroadcast = valid;
        onCanPlaceRef.current(valid);
      }
    };

    const syncBuildKind = (kind: BuildableBlockKind | null) => {
      if (ghostHandles) {
        built.buildGhostGroup.remove(ghostHandles.root);
        ghostHandles.dispose();
        ghostHandles = null;
      }
      lastValidBroadcast = null;

      if (!kind) {
        built.buildGhostGroup.visible = false;
        built.buildGridLines.visible = false;
        return;
      }

      built.buildGridLines.visible = true;

      const deg = buildRotationRef.current;
      const eff = getEffectiveBlockSize(kind, deg);
      // Start placement cursor 6 units ahead (or right underneath player for bots), nudging to nearest valid cell if occupied
      const gridStep = kind === 'bot_16x24' ? 0.5 : 1.0;
      const baseX =
        kind === 'bot_16x24'
          ? Math.round(sim.px * 2) / 2
          : Math.round(sim.px + (sim.px < 0 ? 6 : -6));
      const baseZ =
        kind === 'bot_16x24' ? Math.round(sim.pz * 2) / 2 : Math.round(sim.pz);
      const existing = getAllBlocks();
      let chosen = clampBlockCenterToArena(baseX, baseZ, eff.width, eff.depth);
      const maxSearchR =
        kind === 'bot_16x24' || kind === 'teleporter_1x1' || kind === 'mine_1x1'
          ? 24
          : 12;
      if (
        !canPlaceBlock(
          chosen.x,
          chosen.z,
          eff.width,
          eff.depth,
          existing,
          kind,
          deg,
          eff.bottomY,
          eff.height,
        )
      ) {
        outer: for (let r = 1; r <= maxSearchR; r++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
              const cand = clampBlockCenterToArena(
                baseX + dx * gridStep,
                baseZ + dz * gridStep,
                eff.width,
                eff.depth,
              );
              if (
                canPlaceBlock(
                  cand.x,
                  cand.z,
                  eff.width,
                  eff.depth,
                  existing,
                  kind,
                  deg,
                  eff.bottomY,
                  eff.height,
                )
              ) {
                chosen = cand;
                break outer;
              }
            }
          }
        }
      }
      buildCursor.x = chosen.x;
      buildCursor.z = chosen.z;
      buildCursor.stepCooldown = 0;

      ghostHandles = createBuildableBlockMesh(kind, { ghost: true });
      built.buildGhostGroup.add(ghostHandles.root);
      built.buildGhostGroup.visible = true;
      refreshGhostValidityAndTransform();
    };

    const syncBuildRotation = () => {
      refreshGhostValidityAndTransform();
    };

    const syncTeleporterPairColors = () => {
      syncPlacedBlocksCache();
      activePortalsCache.forEach((portal, idx) => {
        const pairIndex = Math.floor(idx / 2);
        const hex =
          TELEPORTER_SPEC.pairColors[pairIndex % TELEPORTER_SPEC.pairColors.length];
        portal.handles.teleporterMats?.forEach((mat) => {
          if (mat instanceof THREE.MeshBasicMaterial) {
            mat.color.setHex(hex);
          }
        });
      });
    };

    const mountBlockEntry = (blockData: ArenaBlock, emitParticlesHex?: number) => {
      const kind = blockData.kind as BuildableBlockKind;
      const handles = createBuildableBlockMesh(kind);
      handles.root.position.set(blockData.x, 0, blockData.z);
      handles.root.rotation.y = -(blockData.rotationDeg * Math.PI) / 180;
      built.placedBlocksGroup.add(handles.root);

      const botState: BotAgentState | undefined =
        kind === 'bot_16x24'
          ? {
              id: blockData.id,
              x: blockData.x,
              y: 4,
              z: blockData.z,
              dirX: 1,
              dirZ: 0,
              spawnX: blockData.x,
              spawnY: 4,
              spawnZ: blockData.z,
            }
          : undefined;
      const anchorX = blockData.anchorX ?? blockData.x;
      const anchorZ = blockData.anchorZ ?? blockData.z;
      blockData.anchorX = anchorX;
      blockData.anchorZ = anchorZ;

      placedBlocks.push({
        data: blockData,
        anchorX,
        anchorZ,
        movingState: { distanceTraveled: 0, forward: true },
        lastShotIdx: 0,
        launcherPopTimer: 0,
        fragileCracking: false,
        fragileTimer: 0,
        fragileStage: 0,
        botState,
        handles,
      });
      if (kind === 'teleporter_1x1') {
        syncTeleporterPairColors();
      } else {
        syncPlacedBlocksCache();
      }

      // Remove any floating corpses that just had a block placed over them
      for (let ci = floatingCorpses.length - 1; ci >= 0; ci--) {
        const c = floatingCorpses[ci];
        if (
          doesCorpseOverlapBlock(
            c.x,
            c.z,
            blockData.x,
            blockData.z,
            blockData.width,
            blockData.depth,
          )
        ) {
          built.corpsesGroup.remove(c.handle.root);
          c.handle.dispose();
          floatingCorpses.splice(ci, 1);
        }
      }

      if (emitParticlesHex !== undefined) {
        soundEngine.playSprintToggle(true);
        spawnBurst(blockData.x, blockData.height - 0.2, blockData.z, emitParticlesHex);
      }
    };

    const spawnBlockInArena = (
      kind: BuildableBlockKind,
      rawX: number,
      rawZ: number,
      deg: BlockRotationDeg,
      accentHex: number,
    ): boolean => {
      const eff = getEffectiveBlockSize(kind, deg);
      const clamped = clampBlockCenterToArena(rawX, rawZ, eff.width, eff.depth);
      const allBlocks = getAllBlocks();
      if (
        !canPlaceBlock(
          clamped.x,
          clamped.z,
          eff.width,
          eff.depth,
          allBlocks,
          kind,
          deg,
          eff.bottomY,
          eff.height,
        )
      ) {
        return false;
      }

      const blockData: ArenaBlock = {
        id: `built-${nextBlockId++}`,
        kind,
        x: clamped.x,
        z: clamped.z,
        width: eff.width,
        depth: eff.depth,
        height: eff.height,
        bottomY: eff.bottomY,
        rotationDeg: deg,
        placedAtSec: sim.time,
        anchorX: clamped.x,
        anchorZ: clamped.z,
      };
      mountBlockEntry(blockData, accentHex);
      if (shouldClearArenaForBlockLimit(getAllBlocks())) {
        clearAllExceptBases(gameModeRef.current === 'test');
        soundEngine.playBarrierBump();
        spawnBurst(0, 4.4, 0, 0xfacc15);
      }
      onBlocksChangeRef.current?.(getAllBlocks());
      refreshGhostValidityAndTransform();
      return true;
    };

    const confirmBuildPlacement = () => {
      const kind = selectedBuildKindRef.current;
      if (!kind) return;
      const deg = buildRotationRef.current;
      const eff = getEffectiveBlockSize(kind, deg);
      const clamped = clampBlockCenterToArena(
        buildCursor.x,
        buildCursor.z,
        eff.width,
        eff.depth,
      );
      if (gameModeRef.current === 'multi') {
        const valid = canPlaceBlock(
          clamped.x,
          clamped.z,
          eff.width,
          eff.depth,
          getAllBlocks(),
          kind,
          deg,
          eff.bottomY,
          eff.height,
        );
        if (!valid) {
          soundEngine.playBarrierBump();
          return;
        }
        onMultiPlaceBlockRef.current?.(clamped.x, clamped.z, deg);
        onBuildPlacedRef.current();
        return;
      }
      const ok = spawnBlockInArena(kind, clamped.x, clamped.z, deg, 0x38bdf8);
      if (!ok) {
        soundEngine.playBarrierBump();
        return;
      }
      onBuildPlacedRef.current();
    };

    buildSelectSyncRef.current = syncBuildKind;
    buildRotateSyncRef.current = syncBuildRotation;
    confirmBuildTriggerRef.current = confirmBuildPlacement;
    aiPlaceTriggerRef.current = (seq: number, kind: BuildableBlockKind) => {
      const plan = planAiBlockPlacement(
        kind,
        getAllBlocks(),
        Math.random,
        rightRlPolicyRef.current,
      );
      if (!plan) {
        onAiPlacementDoneRef.current?.(seq, false);
        return;
      }
      const placed = spawnBlockInArena(
        kind,
        plan.x,
        plan.z,
        plan.rotationDeg,
        TEAM_COLORS.right,
      );
      onAiPlacementDoneRef.current?.(seq, placed);
    };
    leftAiPlaceTriggerRef.current = (seq: number, kind: BuildableBlockKind) => {
      const plan = planAiBlockPlacementForTeam(
        'left',
        kind,
        getAllBlocks(),
        Math.random,
        leftRlPolicyRef.current,
      );
      if (!plan) {
        onLeftAiPlacementDoneRef.current?.(seq, false);
        return;
      }
      const placed = spawnBlockInArena(
        kind,
        plan.x,
        plan.z,
        plan.rotationDeg,
        TEAM_COLORS.left,
      );
      onLeftAiPlacementDoneRef.current?.(seq, placed);
    };
    restoreRoundTriggerRef.current = () => {
      if (roundRestorableSnapshots.length > 0) {
        let addedAny = false;
        while (roundRestorableSnapshots.length > 0) {
          const snap = roundRestorableSnapshots.shift()!;
          if (!placedBlocks.some((p) => p.data.id === snap.id)) {
            mountBlockEntry(
              { ...snap, placedAtSec: sim.time },
              0x38bdf8,
            );
            addedAny = true;
          }
        }
        if (addedAny) {
          if (shouldClearArenaForBlockLimit(getAllBlocks())) {
            clearAllExceptBases(false);
          }
          onBlocksChangeRef.current?.(getAllBlocks());
        }
      }
    };
    externalBlocksSyncRef.current = (serverBlocks: ArenaBlock[]) => {
      const incoming = serverBlocks.filter(
        (b) => b.kind !== 'base_left' && b.kind !== 'base_right',
      );
      const incomingMap = new Map(incoming.map((b) => [b.id, b]));
      let changed = false;
      for (let i = placedBlocks.length - 1; i >= 0; i--) {
        const cur = placedBlocks[i];
        if (!incomingMap.has(cur.data.id)) {
          if (cur.data.kind === 'bomb_4x6') {
            soundEngine.playBarrierBump();
            spawnBurst(cur.data.x, 4.3, cur.data.z, 0xf97316);
          } else if (cur.data.kind === 'mine_1x1' || cur.data.kind === 'fragile_4x4') {
            spawnBurst(cur.data.x, cur.data.height + 0.1, cur.data.z, 0xfbbf24);
          }
          built.placedBlocksGroup.remove(cur.handles.root);
          cur.handles.dispose();
          placedBlocks.splice(i, 1);
          changed = true;
        }
      }
      for (const b of incoming) {
        if (!placedBlocks.some((p) => p.data.id === b.id)) {
          mountBlockEntry({ ...b, placedAtSec: sim.time }, 0x38bdf8);
          changed = true;
        }
      }
      if (changed) {
        syncTeleporterPairColors();
        onBlocksChangeRef.current?.(getAllBlocks());
        refreshGhostValidityAndTransform();
      }
    };

    const triggerDash = (explicitDir: { x: number; z: number } | null) => {
      if (pausedRef.current || selectedBuildKindRef.current !== null || sim.respawnTimer > 0) return;
      if (sim.dashCooldown > 0 || sim.dashTimer > 0) return;
      const allBlocksNow = getAllBlocks();
      if (!isGroundedForDash(sim.px, sim.py, sim.pz, PLAYER_SPEC.radiusUnits, allBlocksNow, sim.vy)) {
        return;
      }

      let dirX = 0;
      let dirZ = 0;

      if (explicitDir && Math.hypot(explicitDir.x, explicitDir.z) > 0.05) {
        dirX = explicitDir.x;
        dirZ = explicitDir.z;
      } else if (
        lastMouseClient.hasMoved &&
        performance.now() - lastTouchEventAt >= 700
      ) {
        // PC Space key dash: dash directly toward current mouse cursor position
        updateMouseDashAim(lastMouseClient.x, lastMouseClient.y);
        dirX = mouseDashDir.x;
        dirZ = mouseDashDir.z;
      } else {
        const jv = joystickVectorRef.current;
        const kv = keyboardVectorRef.current;
        dirX = Math.hypot(jv.x, jv.z) > 0.12 ? jv.x : kv.x;
        dirZ = Math.hypot(jv.x, jv.z) > 0.12 ? jv.z : kv.z;
        if (Math.hypot(dirX, dirZ) < 0.08) {
          dirX = sim.facingX;
          dirZ = sim.facingZ;
        }
      }

      const len = Math.hypot(dirX, dirZ);
      const nx = len > 1e-6 ? dirX / len : 1;
      const nz = len > 1e-6 ? dirZ / len : 0;

      sim.facingX = nx;
      sim.facingZ = nz;
      sim.facingAngle = Math.atan2(nx, nz);

      const dashRes = computeDashEndPosition(
        sim.px,
        sim.pz,
        nx,
        nz,
        MOVEMENT_SPEC.dashDistance,
        sim.py,
        allBlocksNow,
      );

      sim.dashStartX = sim.px;
      sim.dashStartZ = sim.pz;
      sim.dashTargetX = dashRes.endX;
      sim.dashTargetZ = dashRes.endZ;
      sim.dashTimer = MOVEMENT_SPEC.dashDuration;
      sim.dashCooldown = MOVEMENT_SPEC.dashCooldown;
      sim.vy = 0;
      sim.launchVx = 0;
      sim.launchVz = 0;
      sim.launchGravity = 26;
      sim.hudEmitTimer = 0.1;
      const dashCarry = getMoveSpeed(sprintActiveRef.current, 'ice_4x4');
      sim.iceVx = 0;
      sim.iceVz = 0;
      sim.lastMoveVx = nx * dashCarry;
      sim.lastMoveVz = nz * dashCarry;
      sim.wasOnIce = false;
      sim.squashY = 0.78;
      sim.squashXZ = 1.24;

      soundEngine.playDash();

      for (let i = 0; i < 12; i++) {
        spawnParticle(
          sim.px,
          sim.py + 0.35 + Math.random() * 0.4,
          sim.pz,
          -nx * (2 + Math.random() * 3) + (Math.random() - 0.5) * 1.4,
          1.2 + Math.random() * 2.0,
          -nz * (2 + Math.random() * 3) + (Math.random() - 0.5) * 1.4,
          0.3 + Math.random() * 0.18,
          1.0,
          TEAM_COLORS.left,
        );
      }
    };

    const spawnFloatingCorpse = (
      x: number,
      z: number,
      yawRad: number,
      teamHex: number,
    ) => {
      while (floatingCorpses.length >= BUILD_RULES_SPEC.maxCorpses) {
        const oldest = floatingCorpses.shift()!;
        built.corpsesGroup.remove(oldest.handle.root);
        oldest.handle.dispose();
      }
      const cx = Math.max(-HALF_TERRAIN_W + 0.65, Math.min(HALF_TERRAIN_W - 0.65, x));
      const cz = Math.max(-HALF_TERRAIN_L + 0.65, Math.min(HALF_TERRAIN_L - 0.65, z));
      const handle = createFloatingCorpseMesh(teamHex);
      handle.root.position.set(cx, WATER_SPEC.height, cz);
      handle.root.rotation.y = yawRad;
      built.corpsesGroup.add(handle.root);
      floatingCorpses.push({
        x: cx,
        z: cz,
        phase: Math.random() * Math.PI * 2,
        handle,
      });
    };

    const clearAllExceptBases = (respawnCharacters: boolean) => {
      while (placedBlocks.length > 0) {
        const p = placedBlocks.pop()!;
        built.placedBlocksGroup.remove(p.handles.root);
        p.handles.dispose();
      }
      roundRestorableSnapshots.length = 0;
      while (activeArrows.length > 0) {
        const a = activeArrows.pop()!;
        built.projectilesGroup.remove(a.handle.root);
        a.handle.dispose();
      }
      while (floatingCorpses.length > 0) {
        const c = floatingCorpses.pop()!;
        built.corpsesGroup.remove(c.handle.root);
        c.handle.dispose();
      }
      syncPlacedBlocksCache();
      if (respawnCharacters) {
        sim.playerDeathsThisTurn = 0;
        sim.enemyDeathsThisTurn = 0;
        respawnPlayer();
        respawnEnemy();
      }
    };

    const respawnPlayer = () => {
      const sp =
        gameModeRef.current === 'multi'
          ? getSlotSpawn(localSlotIdRef.current)
          : getSlotSpawn('left_0');
      sim.respawnTimer = 0;
      sim.px = sp.x;
      sim.py = sp.y;
      sim.pz = sp.z;
      sim.vy = 0;
      sim.launchVx = 0;
      sim.launchVz = 0;
      sim.launchGravity = 26;
      sim.teleportCooldown = 0;
      sim.iceVx = 0;
      sim.iceVz = 0;
      sim.lastMoveVx = 0;
      sim.lastMoveVz = 0;
      sim.wasOnIce = false;
      sim.onStickySurface = false;
      sim.facingX = sp.facingX;
      sim.facingZ = sp.facingZ;
      sim.facingAngle = sp.facing;
      sim.dashTimer = 0;
      sim.dashCooldown = 0;
      const charHandle =
        built.slotCharacters[
          gameModeRef.current === 'multi' ? localSlotIdRef.current : 'left_0'
        ];
      charHandle.rootGroup.visible = true;
      charHandle.rootGroup.position.set(sim.px, sim.py, sim.pz);
      lastEmittedDashActive = false;
      onDashCooldownRef.current({ ratio: 0, remainingSec: 0 });
    };

    const killPlayer = () => {
      if (sim.respawnTimer > 0) return;
      sim.vy = 0;
      sim.launchVx = 0;
      sim.launchVz = 0;
      sim.iceVx = 0;
      sim.iceVz = 0;
      sim.lastMoveVx = 0;
      sim.lastMoveVz = 0;
      sim.dashTimer = 0;
      mouseDashHeld = false;
      built.dashPreviewGroup.visible = false;

      if (
        gameModeRef.current === 'solo' ||
        gameModeRef.current === 'watch' ||
        gameModeRef.current === 'selfplay'
      ) {
        sim.playerDeathsThisTurn += 1;
        onSoloDeathsChangeRef.current?.(
          sim.playerDeathsThisTurn,
          sim.enemyDeathsThisTurn,
        );
        sim.respawnTimer =
          sim.playerDeathsThisTurn >= maxDeathsRef.current ? Infinity : 1.0;
      } else if (gameModeRef.current === 'multi') {
        const curServerDeaths =
          deathsThisTurnRef.current?.[localSlotIdRef.current] ?? 0;
        sim.respawnTimer =
          curServerDeaths + 1 >= maxDeathsRef.current ? Infinity : 1.0;
        onMultiDeathRef.current?.();
      } else {
        sim.respawnTimer = 1.0;
      }

      const charHandle =
        built.slotCharacters[
          gameModeRef.current === 'multi' ? localSlotIdRef.current : 'left_0'
        ];
      charHandle.rootGroup.visible = false;
    };

    const respawnEnemy = () => {
      sim.enemyRespawnTimer = 0;
      sim.enemyX = ENEMY_SPEC.spawnX;
      sim.enemyY = ENEMY_SPEC.spawnY;
      sim.enemyZ = ENEMY_SPEC.spawnZ;
      sim.enemyVy = 0;
      sim.enemyLaunchVx = 0;
      sim.enemyLaunchVz = 0;
      sim.enemyLaunchGravity = 26;
      sim.enemyTeleportCooldown = 0;
      sim.enemyDashTimer = 0;
      sim.enemyDashCooldown = 0;
      sim.enemyIceVx = 0;
      sim.enemyIceVz = 0;
      sim.enemyLastMoveVx = 0;
      sim.enemyLastMoveVz = 0;
      sim.enemyWasOnIce = false;
      sim.enemyFacingAngle = -Math.PI / 2;
      sim.enemyWalkDist = 0;
      built.enemyGroup.visible = true;
      built.enemyGroup.position.set(sim.enemyX, sim.enemyY, sim.enemyZ);
    };

    const killEnemy = () => {
      if (sim.enemyRespawnTimer > 0) return;
      if (
        gameModeRef.current === 'solo' ||
        gameModeRef.current === 'watch' ||
        gameModeRef.current === 'selfplay'
      ) {
        sim.enemyDeathsThisTurn += 1;
        onSoloDeathsChangeRef.current?.(
          sim.playerDeathsThisTurn,
          sim.enemyDeathsThisTurn,
        );
        sim.enemyRespawnTimer =
          sim.enemyDeathsThisTurn >= maxDeathsRef.current ? Infinity : 1.0;
      } else {
        sim.enemyRespawnTimer = 1.0;
      }
      sim.enemyVy = 0;
      sim.enemyLaunchVx = 0;
      sim.enemyLaunchVz = 0;
      sim.enemyIceVx = 0;
      sim.enemyIceVz = 0;
      sim.enemyLastMoveVx = 0;
      sim.enemyLastMoveVz = 0;
      sim.enemyWasOnIce = false;
      sim.enemyDashTimer = 0;
      built.enemyGroup.visible = false;
    };

    dashTriggerRef.current = triggerDash;
    resetTriggerRef.current = () => {
      sim.goalWinReported = false;
      sim.playerDeathsThisTurn = 0;
      sim.enemyDeathsThisTurn = 0;
      leftBotStationarySec = 0;
      rightBotStationarySec = 0;
      onSoloDeathsChangeRef.current?.(0, 0);
      respawnPlayer();
      respawnEnemy();
      for (const c of liveChampions) resetLiveAgent(c, false);
      for (const c of liveChallengers) resetLiveAgent(c, false);
      syncLiveAgentTracesToParent();
      lastLeftBotPos = { x: sim.px, z: sim.pz };
      lastRightBotPos = { x: sim.enemyX, z: sim.enemyZ };
      for (const entry of placedBlocks) {
        entry.data.placedAtSec = sim.time;
        entry.lastShotIdx = 0;
        entry.launcherPopTimer = 0;
        entry.fragileCracking = false;
        entry.fragileTimer = 0;
        entry.fragileStage = 0;
        if (entry.handles.fragileCrackGroups) {
          entry.handles.fragileCrackGroups.forEach((g) => {
            g.visible = false;
          });
        }
        if (entry.handles.fragileSlabMat) {
          entry.handles.fragileSlabMat.color.setHex(
            mixColorWithEmissive(0xd97706, 0x78350f, 0.22),
          );
        }
        if (entry.handles.spikePlate) {
          entry.handles.spikePlate.position.y = entry.data.height - 1.0;
        }
        if (entry.handles.spinnerPivot) {
          entry.handles.spinnerPivot.rotation.y = 0;
        }
        if (entry.handles.fireTurretPivot) {
          entry.handles.fireTurretPivot.rotation.y = 0;
        }
        if (entry.handles.fireFwdOuter) entry.handles.fireFwdOuter.visible = false;
        if (entry.handles.fireFwdCore) entry.handles.fireFwdCore.visible = false;
        if (entry.handles.fireBwdOuter) entry.handles.fireBwdOuter.visible = false;
        if (entry.handles.fireBwdCore) entry.handles.fireBwdCore.visible = false;
        if (entry.handles.crossbowLoadedBolt) entry.handles.crossbowLoadedBolt.visible = true;
        if (entry.handles.launcherPlate) {
          entry.handles.launcherPlate.position.y = entry.data.height - 0.15;
        }
        if (entry.handles.fanWindStreams) {
          entry.handles.fanWindStreams.forEach((s) => {
            s.mesh.visible = false;
          });
        }
        if (entry.botState) {
          entry.botState.x = entry.botState.spawnX;
          entry.botState.y = entry.botState.spawnY;
          entry.botState.z = entry.botState.spawnZ;
          entry.botState.dirX = 1;
          entry.botState.dirZ = 0;
          entry.data.x = entry.botState.spawnX;
          entry.data.z = entry.botState.spawnZ;
          entry.handles.root.position.set(entry.botState.spawnX, 0, entry.botState.spawnZ);
        }
        if (entry.data.kind === 'moving_2x2') {
          entry.data.x = entry.anchorX;
          entry.data.z = entry.anchorZ;
          entry.movingState.distanceTraveled = 0;
          entry.movingState.forward = true;
          entry.handles.root.position.set(entry.anchorX, 0, entry.anchorZ);
        }
      }
      while (activeArrows.length > 0) {
        const a = activeArrows.pop()!;
        built.projectilesGroup.remove(a.handle.root);
        a.handle.dispose();
      }
    };

    clearArenaTriggerRef.current = () => {
      sim.goalWinReported = false;
      for (const c of liveChampions) resetLiveAgent(c, false);
      for (const c of liveChallengers) resetLiveAgent(c, false);
      clearAllExceptBases(true);
      onBlocksChangeRef.current?.(getAllBlocks());
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const aspect = Math.max(0.4, w / Math.max(1, h));
      camera.aspect = aspect;
      camera.fov = aspect < 1.35 ? Math.min(68, Math.round(48 + (1.35 - aspect) * 28)) : 48;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(renderScaleRef.current);
      renderer.setSize(w, h);
      needsPausedRender = true;
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift' && !e.repeat) {
        onSprintHoldChangeRef.current(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        onSprintHoldChangeRef.current(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // PC Mouse controls: Left-click hold aims Dash -> release triggers Dash; Right-click hold triggers Sprint; Space dashes toward cursor
    let mouseDashHeld = false;
    let mouseSprintHeld = false;
    let lastTouchEventAt = 0;
    const lastMouseClient = {
      x: 0,
      y: 0,
      hasMoved: false,
      dirtyBuildRay: false,
      dirtyAimRay: false,
    };
    const mouseDashDir = { x: 1, z: 0 };

    const updateMouseDashAim = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      _aimPlane.set(_planeNormal, -sim.py);
      _raycaster.setFromCamera(_pointerNdc, camera);
      if (_raycaster.ray.intersectPlane(_aimPlane, _aimHit)) {
        const dx = _aimHit.x - sim.px;
        const dz = _aimHit.z - sim.pz;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.12) {
          mouseDashDir.x = dx / dist;
          mouseDashDir.z = dz / dist;
          return;
        }
      }
      mouseDashDir.x = sim.facingX;
      mouseDashDir.z = sim.facingZ;
    };

    const updateBuildCursorFromPointer = (clientX: number, clientY: number) => {
      const kind = selectedBuildKindRef.current;
      if (!kind) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      _aimPlane.set(_planeNormal, -4.0);
      _raycaster.setFromCamera(_pointerNdc, camera);
      if (_raycaster.ray.intersectPlane(_aimPlane, _aimHit)) {
        const eff = getEffectiveBlockSize(kind, buildRotationRef.current);
        const stepX = kind === 'bot_16x24' ? Math.round(_aimHit.x * 2) / 2 : Math.round(_aimHit.x);
        const stepZ = kind === 'bot_16x24' ? Math.round(_aimHit.z * 2) / 2 : Math.round(_aimHit.z);
        const clamped = clampBlockCenterToArena(stepX, stepZ, eff.width, eff.depth);
        if (clamped.x !== buildCursor.x || clamped.z !== buildCursor.z) {
          buildCursor.x = clamped.x;
          buildCursor.z = clamped.z;
          refreshGhostValidityAndTransform();
        }
      }
    };

    const onCanvasTouchStart = () => {
      lastTouchEventAt = performance.now();
    };

    const onCanvasMouseDown = (e: MouseEvent) => {
      if (performance.now() - lastTouchEventAt < 700) return;
      lastMouseClient.x = e.clientX;
      lastMouseClient.y = e.clientY;
      lastMouseClient.hasMoved = true;
      if (pausedRef.current || menuActiveRef.current) return;
      if (selectedBuildKindRef.current !== null) {
        if (e.button === 0 && e.target === renderer.domElement) {
          updateBuildCursorFromPointer(e.clientX, e.clientY);
          confirmBuildPlacement();
        } else if (e.button === 2) {
          e.preventDefault();
        }
        return;
      }
      const moveBlockedByPhase =
        ((gameModeRef.current === 'solo' ||
          gameModeRef.current === 'watch' ||
          gameModeRef.current === 'selfplay') &&
          soloPhaseRef.current !== 'move') ||
        (gameModeRef.current === 'multi' && multiPhaseRef.current !== 'move') ||
        gameModeRef.current === 'watch' ||
        gameModeRef.current === 'selfplay';
      if (moveBlockedByPhase || sim.respawnTimer > 0) {
        return;
      }
      if (e.button === 0) {
        mouseDashHeld = true;
        updateMouseDashAim(e.clientX, e.clientY);
      } else if (e.button === 2) {
        e.preventDefault();
        mouseSprintHeld = true;
        onSprintHoldChangeRef.current(true);
      }
    };

    const onWindowMouseMove = (e: MouseEvent) => {
      lastMouseClient.x = e.clientX;
      lastMouseClient.y = e.clientY;
      lastMouseClient.hasMoved = true;
      if (
        !pausedRef.current &&
        !menuActiveRef.current &&
        selectedBuildKindRef.current !== null &&
        performance.now() - lastTouchEventAt >= 700
      ) {
        if (e.target === renderer.domElement) {
          lastMouseClient.dirtyBuildRay = true;
        }
        return;
      }
      if (mouseDashHeld) {
        lastMouseClient.dirtyAimRay = true;
      }
    };

    const onWindowMouseUp = (e: MouseEvent) => {
      if (e.button === 0 && mouseDashHeld) {
        mouseDashHeld = false;
        updateMouseDashAim(e.clientX, e.clientY);
        const canDashPhase =
          (gameModeRef.current !== 'solo' || soloPhaseRef.current === 'move') &&
          (gameModeRef.current !== 'multi' || multiPhaseRef.current === 'move') &&
          gameModeRef.current !== 'watch' &&
          gameModeRef.current !== 'selfplay';
        if (
          !pausedRef.current &&
          selectedBuildKindRef.current === null &&
          canDashPhase
        ) {
          triggerDash({ x: mouseDashDir.x, z: mouseDashDir.z });
        }
      } else if (e.button === 2 && mouseSprintHeld) {
        mouseSprintHeld = false;
        onSprintHoldChangeRef.current(false);
      }
    };

    const onCanvasContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onMouseBlur = () => {
      mouseDashHeld = false;
      if (mouseSprintHeld) {
        mouseSprintHeld = false;
        onSprintHoldChangeRef.current(false);
      }
    };

    renderer.domElement.addEventListener('touchstart', onCanvasTouchStart, { passive: true });
    renderer.domElement.addEventListener('mousedown', onCanvasMouseDown);
    renderer.domElement.addEventListener('contextmenu', onCanvasContextMenu);
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('blur', onMouseBlur);

    let frameId = 0;
    let disposed = false;
    let firstFrameSignaled = false;
    let menuCamPhase = 0;
    let lastTime = performance.now();
    let lastRafNow = lastTime;
    let avgRafMs = 16.67;
    let nextFrameDue = lastTime;
    let lastEmittedDashActive = false;
    let stepDustTimer = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const rawRafDelta = now - lastRafNow;
      lastRafNow = now;
      if (rawRafDelta >= 2 && rawRafDelta <= 40) {
        avgRafMs = avgRafMs * 0.9 + rawRafDelta * 0.1;
      }

      const curTargetFps = targetFpsRef.current;
      const targetFrameMs = 1000 / curTargetFps;
      // On ~60Hz PC monitors (avgRafMs >= 13.5ms), let native VSync drive 60 FPS directly
      // so DWM/Chrome +/-2ms jitter never drops a frame to 33ms. Only throttle on 30 FPS or >75Hz displays.
      const needsPacer = curTargetFps < 60 || avgRafMs < 13.5;
      if (!isSoftwareGl && needsPacer && now < nextFrameDue - 2.0) {
        frameId = requestAnimationFrame(tick);
        return;
      }
      if (!isSoftwareGl && needsPacer) {
        nextFrameDue = Math.max(now + targetFrameMs, nextFrameDue + targetFrameMs);
        if (nextFrameDue - now > targetFrameMs * 2) {
          nextFrameDue = now + targetFrameMs;
        }
      }

      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.1);

      // Process deferred mouse raycasting at most once per rendered frame
      if (lastMouseClient.dirtyBuildRay) {
        lastMouseClient.dirtyBuildRay = false;
        if (!pausedRef.current && !menuActiveRef.current && selectedBuildKindRef.current !== null) {
          updateBuildCursorFromPointer(lastMouseClient.x, lastMouseClient.y);
        }
      }
      if (lastMouseClient.dirtyAimRay) {
        lastMouseClient.dirtyAimRay = false;
        if (mouseDashHeld) {
          updateMouseDashAim(lastMouseClient.x, lastMouseClient.y);
        }
      }

      const fullyPausedStatic = pausedRef.current && !menuActiveRef.current;
      if (fullyPausedStatic && !needsPausedRender && firstFrameSignaled) {
        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
        return;
      }
      if (fullyPausedStatic) {
        needsPausedRender = false;
      } else {
        needsPausedRender = true;
      }

      let currentSpeed = 0;
      const buildKind = selectedBuildKindRef.current;
      const isSolo = gameModeRef.current === 'solo';
      const isWatch =
        gameModeRef.current === 'watch' || gameModeRef.current === 'selfplay';
      const isMulti = gameModeRef.current === 'multi';
      const curSoloPhase = soloPhaseRef.current;
      const curMultiPhase = multiPhaseRef.current;
      const charactersFrozen =
        ((isSolo || isWatch) && (curSoloPhase === 'draft' || curSoloPhase === 'gameover')) ||
        (isMulti &&
          (curMultiPhase === 'lobby' ||
            curMultiPhase === 'draft' ||
            curMultiPhase === 'gameover'));
      const blocksActive = shouldBlocksRun(
        gameModeRef.current,
        curSoloPhase,
        curMultiPhase,
        pausedRef.current,
        menuActiveRef.current,
      );
      let allBlocks = getAllBlocks();

      const showGoalCubes = isSolo || isMulti || isWatch;
      built.leftGoalCubeGroup.visible = showGoalCubes;
      built.rightGoalCubeGroup.visible = showGoalCubes;
      if (showGoalCubes) {
        const hoverY =
          GOAL_CUBE_SPEC.bottomY +
          GOAL_CUBE_SPEC.size / 2 +
          0.05 +
          Math.sin(sim.time * 2.4) * 0.05;
        built.leftGoalSpinGroup.position.y = hoverY;
        built.rightGoalSpinGroup.position.y = hoverY;
        built.leftGoalSpinGroup.rotation.y = sim.time * 1.85;
        built.rightGoalSpinGroup.rotation.y = -sim.time * 1.85;
      }

      if (menuActiveRef.current) {
        menuCamPhase += dt;
        built.ocean.update(dt);
      } else if (!pausedRef.current && !charactersFrozen) {
        const frameDt = dt;
        built.ocean.update(frameDt);
        leftAiIsIdle = false;
        rightAiIsIdle = false;
        leftCarryDelta.x = 0;
        leftCarryDelta.z = 0;
        rightCarryDelta.x = 0;
        rightCarryDelta.z = 0;

        // Animate floating corpses horizontally bobbing on the sea waves
        const waveSpd = seaModeRef.current === 'lava' ? 0.56 : 0.95;
        const waveAmp = seaModeRef.current === 'lava' ? 0.13 : 0.16;
        const corpseTime = sim.time + frameDt;
        for (const c of floatingCorpses) {
          const waveBob =
            Math.sin(c.x * 0.54 * 1.15 + corpseTime * waveSpd * 1.35 + c.phase) *
            Math.cos(c.z * 0.54 * 0.95 + corpseTime * waveSpd * 1.05) *
            waveAmp;
          c.handle.root.position.y = WATER_SPEC.height + waveBob;
          c.handle.body.rotation.z = Math.sin(corpseTime * 1.45 + c.phase) * 0.14;
          c.handle.root.rotation.x = Math.cos(corpseTime * 1.15 + c.phase) * 0.08;
        }

        const subSteps = frameDt > 0.05 ? Math.ceil(frameDt / 0.05) : 1;
        const stepDt = frameDt / subSteps;
        for (let subStepIdx = 0; subStepIdx < subSteps; subStepIdx++) {
          const dt = stepDt;
          if (blocksActive) {
            sim.time += dt;
          }

        if (Number.isFinite(sim.respawnTimer) && sim.respawnTimer > 0) {
          sim.respawnTimer = Math.max(0, sim.respawnTimer - dt);
          if (sim.respawnTimer <= 0) {
            const sp = isMulti
              ? getSlotSpawn(localSlotIdRef.current)
              : getSlotSpawn('left_0');
            respawnPlayer();
            spawnBurst(sp.x, sp.y + 0.3, sp.z, sp.colorHex);
          }
        }
        if (Number.isFinite(sim.enemyRespawnTimer) && sim.enemyRespawnTimer > 0) {
          sim.enemyRespawnTimer = Math.max(0, sim.enemyRespawnTimer - dt);
          if (sim.enemyRespawnTimer <= 0) {
            respawnEnemy();
            spawnBurst(ENEMY_SPEC.spawnX, ENEMY_SPEC.spawnY + 0.3, ENEMY_SPEC.spawnZ, TEAM_COLORS.right);
          }
        }

        const isSelfPlay = gameModeRef.current === 'selfplay';
        const playerAlive = sim.respawnTimer <= 0 && !isSelfPlay;
        const enemyAlive = !isMulti && !isSelfPlay && sim.enemyRespawnTimer <= 0;

        const preStepPx = sim.px;
        const preStepPy = sim.py;
        const preStepPz = sim.pz;
        const preStepEnemyX = sim.enemyX;
        const preStepEnemyY = sim.enemyY;
        const preStepEnemyZ = sim.enemyZ;
        const wasPlayerDashing = sim.dashTimer > 0;
        const wasEnemyDashing = sim.enemyDashTimer > 0;

        // Check which block currently supports player/enemy/selfplay bots BEFORE moving platforms shift
        const prePlayerSupport = playerAlive
          ? getSupportHeightAt(
              sim.px,
              sim.pz,
              sim.py,
              PLAYER_SPEC.radiusUnits,
              allBlocks,
            )
          : { height: 0, blockId: null, blockKind: null };
        const preEnemySupport = enemyAlive
          ? getSupportHeightAt(
              sim.enemyX,
              sim.enemyZ,
              sim.enemyY,
              PLAYER_SPEC.radiusUnits,
              allBlocks,
            )
          : { height: 0, blockId: null, blockKind: null };
        if (isSelfPlay) {
          for (const bot of [...liveChampions, ...liveChallengers]) {
            if (bot.deathsThisTurn >= maxDeathsRef.current || bot.respawnTimer > 0) continue;
            bot.preX = bot.x;
            bot.preY = bot.y;
            bot.preZ = bot.z;
            bot.wasDashingThisStep = bot.dashTimer > 0;
            bot.preSupportBlockId = getSupportHeightAt(
              bot.x,
              bot.z,
              bot.y,
              PLAYER_SPEC.radiusUnits,
              allBlocks,
            ).blockId;
          }
        }

        const syncSelfPlayDeathsToHud = () => {
          const maxD = maxDeathsRef.current;
          const leftEliminated = liveChampions.every((b) => b.deathsThisTurn >= maxD);
          const rightEliminated = liveChallengers.every((b) => b.deathsThisTurn >= maxD);
          const leftAvgDeaths = Math.floor(
            liveChampions.reduce((s, b) => s + b.deathsThisTurn, 0) / 10,
          );
          const rightAvgDeaths = Math.floor(
            liveChallengers.reduce((s, b) => s + b.deathsThisTurn, 0) / 10,
          );
          const nextPDeaths = leftEliminated
            ? maxD
            : Math.min(Math.max(0, maxD - 1), leftAvgDeaths);
          const nextADeaths = rightEliminated
            ? maxD
            : Math.min(Math.max(0, maxD - 1), rightAvgDeaths);
          if (nextPDeaths !== sim.playerDeathsThisTurn || nextADeaths !== sim.enemyDeathsThisTurn) {
            sim.playerDeathsThisTurn = nextPDeaths;
            sim.enemyDeathsThisTurn = nextADeaths;
            onSoloDeathsChangeRef.current?.(nextPDeaths, nextADeaths);
          }
        };

        if (sim.teleportCooldown > 0) {
          sim.teleportCooldown = Math.max(0, sim.teleportCooldown - dt);
        }
        if (sim.enemyTeleportCooldown > 0) {
          sim.enemyTeleportCooldown = Math.max(0, sim.enemyTeleportCooldown - dt);
        }

        // Animate placed hazard, crossbow, bomb, launcher, fragile, portal, blackhole, mine & moving blocks ONLY when blocksActive
        let detonatedBombPos: { x: number; z: number } | null = null;
        let explodedMineIdx: number | null = null;
        if (!blocksActive) {
          for (const entry of placedBlocks) {
            if (entry.handles.fireFwdOuter) entry.handles.fireFwdOuter.visible = false;
            if (entry.handles.fireFwdCore) entry.handles.fireFwdCore.visible = false;
            if (entry.handles.fireBwdOuter) entry.handles.fireBwdOuter.visible = false;
            if (entry.handles.fireBwdCore) entry.handles.fireBwdCore.visible = false;
            if (entry.handles.fireTurretPivot) entry.handles.fireTurretPivot.rotation.y = 0;
            if (entry.handles.crossbowLoadedBolt) entry.handles.crossbowLoadedBolt.visible = true;
            if (entry.handles.spikePlate) {
              entry.handles.spikePlate.position.y = entry.data.height - 1.0;
            }
            if (entry.handles.spinnerPivot) entry.handles.spinnerPivot.rotation.y = 0;
            if (entry.handles.launcherPlate) {
              entry.handles.launcherPlate.position.y = entry.data.height - 0.15;
            }
            if (entry.handles.fanWindStreams) {
              for (const s of entry.handles.fanWindStreams) s.mesh.visible = false;
            }
            if (
              entry.data.kind === 'mine_1x1' &&
              entry.handles.mineLed &&
              entry.handles.mineLed.material instanceof THREE.MeshBasicMaterial
            ) {
              entry.handles.mineLed.material.color.setHex(0xfacc15);
              entry.handles.mineLed.scale.setScalar(0.85);
            }
            if (entry.handles.bombBeacon) entry.handles.bombBeacon.scale.setScalar(1);
            if (entry.handles.bombCoreRing) entry.handles.bombCoreRing.scale.set(1, 1, 1);
            if (entry.handles.bhCoreMesh) entry.handles.bhCoreMesh.scale.setScalar(1);
          }
        }
        for (let entryIdx = 0; blocksActive && entryIdx < placedBlocks.length; entryIdx++) {
          const entry = placedBlocks[entryIdx];
          const elapsed = Math.max(0, sim.time - entry.data.placedAtSec);
          if (entry.data.kind === 'bomb_4x6') {
            if (elapsed >= BUILD_RULES_SPEC.bombFuseSec) {
              detonatedBombPos = { x: entry.data.x, z: entry.data.z };
              break;
            }
            const blinkSpeed = 10 + (elapsed / BUILD_RULES_SPEC.bombFuseSec) * 26;
            const pulse = 1 + Math.abs(Math.sin(elapsed * blinkSpeed)) * 0.48;
            if (entry.handles.bombBeacon) {
              entry.handles.bombBeacon.scale.setScalar(pulse);
            }
            if (entry.handles.bombCoreRing) {
              const rPulse = 1 + Math.sin(elapsed * blinkSpeed) * 0.08;
              entry.handles.bombCoreRing.scale.set(rPulse, rPulse, 1);
            }
          } else if (entry.data.kind === 'launcher_4x4') {
            if ((entry.launcherPopTimer ?? 0) > 0) {
              entry.launcherPopTimer = Math.max(0, (entry.launcherPopTimer ?? 0) - dt);
            }
            const launchIdx = Math.floor(elapsed / LAUNCHER_SPEC.periodSec);
            if (launchIdx > entry.lastShotIdx) {
              entry.lastShotIdx = launchIdx;
              entry.launcherPopTimer = LAUNCHER_SPEC.popDurationSec;
              const shot = computeLauncherShotVelocity(entry.data.rotationDeg);
              let firedAny = false;
              if (playerAlive && prePlayerSupport.blockId === entry.data.id) {
                sim.vy = shot.vy;
                sim.launchVx = shot.vx;
                sim.launchVz = shot.vz;
                sim.launchGravity = LAUNCHER_SPEC.gravity;
                sim.py = entry.data.height + 0.06;
                sim.dashTimer = 0;
                sim.squashY = 1.28;
                sim.squashXZ = 0.78;
                firedAny = true;
              }
              if (enemyAlive && preEnemySupport.blockId === entry.data.id) {
                sim.enemyVy = shot.vy;
                sim.enemyLaunchVx = shot.vx;
                sim.enemyLaunchVz = shot.vz;
                sim.enemyLaunchGravity = LAUNCHER_SPEC.gravity;
                sim.enemyY = entry.data.height + 0.06;
                sim.enemyDashTimer = 0;
                firedAny = true;
              }
              if (isSelfPlay) {
                for (const bot of [...liveChampions, ...liveChallengers]) {
                  if (bot.deathsThisTurn >= maxDeathsRef.current || bot.respawnTimer > 0) continue;
                  if (bot.preSupportBlockId === entry.data.id) {
                    bot.vy = shot.vy;
                    bot.launchVx = shot.vx;
                    bot.launchVz = shot.vz;
                    bot.launchGravity = LAUNCHER_SPEC.gravity;
                    bot.y = entry.data.height + 0.06;
                    bot.dashTimer = 0;
                    firedAny = true;
                  }
                }
              }
              if (firedAny) {
                soundEngine.playDash();
                spawnBurst(
                  entry.data.x,
                  entry.data.height + 0.25,
                  entry.data.z,
                  0x4ade80,
                );
              }
            }
            if (entry.handles.launcherPlate) {
              entry.handles.launcherPlate.position.y =
                entry.data.height -
                0.15 +
                getLauncherPadPopOffset(entry.launcherPopTimer ?? 0);
            }
          } else if (entry.data.kind === 'fragile_4x4') {
            let someoneStanding =
              (playerAlive && prePlayerSupport.blockId === entry.data.id) ||
              (enemyAlive && preEnemySupport.blockId === entry.data.id);
            if (!someoneStanding && isSelfPlay) {
              for (const bot of [...liveChampions, ...liveChallengers]) {
                if (bot.deathsThisTurn >= maxDeathsRef.current || bot.respawnTimer > 0) continue;
                if (bot.preSupportBlockId === entry.data.id) {
                  someoneStanding = true;
                  break;
                }
              }
            }
            if (someoneStanding) {
              entry.fragileCracking = true;
              entry.fragileTimer = (entry.fragileTimer ?? 0) + dt;
              const stage = getFragileCrackStage(entry.fragileTimer);
              if (stage !== (entry.fragileStage ?? 0)) {
                entry.fragileStage = stage;
                if (stage >= 1 && stage <= 3) {
                  soundEngine.playBarrierBump();
                  spawnBurst(
                    entry.data.x,
                    entry.data.height + 0.05,
                    entry.data.z,
                    0xfbbf24,
                  );
                }
              }
              if (entry.handles.fragileCrackGroups) {
                entry.handles.fragileCrackGroups[0].visible = stage >= 1;
                entry.handles.fragileCrackGroups[1].visible = stage >= 2;
                entry.handles.fragileCrackGroups[2].visible = stage >= 3;
              }
              const jitter = stage >= 1 ? Math.sin(sim.time * 42) * 0.025 * stage : 0;
              entry.handles.root.position.set(
                entry.data.x + jitter,
                0,
                entry.data.z + jitter * 0.5,
              );
              if (entry.handles.fragileSlabMat) {
                entry.handles.fragileSlabMat.color.setHex(
                  stage === 0
                    ? 0xd97706
                    : stage === 1
                      ? 0xea580c
                      : stage === 2
                        ? 0xf97316
                        : 0xfef08a,
                );
              }
            } else {
              entry.fragileCracking = false;
              entry.handles.root.position.set(entry.data.x, 0, entry.data.z);
            }
          } else if (entry.data.kind === 'teleporter_1x1') {
            if (entry.handles.teleporterRing) {
              entry.handles.teleporterRing.rotation.z += dt * 3.2;
              entry.handles.teleporterRing.position.y =
                entry.data.bottomY + 0.075 + Math.sin(sim.time * 4.5) * 0.025;
            }
            if (entry.handles.teleporterBeam) {
              const s = 0.92 + Math.sin(sim.time * 5.2) * 0.08;
              entry.handles.teleporterBeam.scale.set(s, 1, s);
            }
          } else if (entry.data.kind === 'blackhole_1x1') {
            if (entry.handles.bhCoreMesh) {
              const breathe = 1 + Math.sin(sim.time * 3.4) * 0.14;
              entry.handles.bhCoreMesh.scale.setScalar(breathe);
            }
            if (entry.handles.bhOrbitGroup) {
              entry.handles.bhOrbitGroup.rotation.y += dt * 4.2;
              entry.handles.bhOrbitGroup.rotation.z =
                Math.sin(sim.time * 1.9) * 0.22;
            }
          } else if (entry.data.kind === 'mine_1x1') {
            const armed = elapsed >= MINE_SPEC.armDelaySec;
            if (entry.handles.mineLed && entry.handles.mineLed.material instanceof THREE.MeshBasicMaterial) {
              if (!armed) {
                entry.handles.mineLed.material.color.setHex(0xfacc15);
                entry.handles.mineLed.scale.setScalar(0.85);
              } else {
                const blink = Math.sin(sim.time * 10) > 0;
                entry.handles.mineLed.material.color.setHex(
                  blink ? 0xef4444 : 0x7f1d1d,
                );
                entry.handles.mineLed.scale.setScalar(blink ? 1.25 : 0.9);
              }
            }
            if (armed) {
              const hitP =
                playerAlive &&
                Math.abs(sim.py - 4.0) <= 0.85 &&
                Math.hypot(sim.px - entry.data.x, sim.pz - entry.data.z) <=
                  MINE_SPEC.triggerRadius;
              const hitE =
                enemyAlive &&
                Math.abs(sim.enemyY - 4.0) <= 0.85 &&
                Math.hypot(sim.enemyX - entry.data.x, sim.enemyZ - entry.data.z) <=
                  MINE_SPEC.triggerRadius;
              let hitSelfPlay = false;
              if (isSelfPlay) {
                for (const bot of [...liveChampions, ...liveChallengers]) {
                  if (
                    bot.deathsThisTurn < maxDeathsRef.current &&
                    bot.respawnTimer <= 0 &&
                    Math.abs(bot.y - 4.0) <= 0.85 &&
                    Math.hypot(bot.x - entry.data.x, bot.z - entry.data.z) <=
                      MINE_SPEC.triggerRadius
                  ) {
                    hitSelfPlay = true;
                    break;
                  }
                }
              }
              if (hitP || hitE || hitSelfPlay) {
                explodedMineIdx = entryIdx;
                break;
              }
            }
          } else if (entry.data.kind === 'spike_4x4' && entry.handles.spikePlate) {
            const ext = getSpikeExtensionRatio(elapsed);
            entry.handles.spikePlate.position.y = entry.data.height - 1.0 + ext * 1.0;
          } else if (entry.data.kind === 'spinner_4x4' && entry.handles.spinnerPivot) {
            // Child pivot inside handles.root (root already applies entry.data.rotationDeg)
            entry.handles.spinnerPivot.rotation.y = getSpinnerAngleRad(elapsed, 0);
          } else if (entry.data.kind === 'fire_1x1' && entry.handles.fireTurretPivot) {
            // World yaw for physics clipping & collision; child pivot adds elapsed spin only
            const worldYaw = getFireYawRad(elapsed, entry.data.rotationDeg);
            entry.handles.fireTurretPivot.rotation.y = getFireYawRad(elapsed, 0);
            const clipped = getClippedFireBeamLengths(entry.data, worldYaw, allBlocks);
            const corePulse = 0.92 + Math.sin(sim.time * 18) * 0.08;
            const maxLen = HAZARD_SPEC.fireLengthUnits;

            if (entry.handles.fireFwdOuter && entry.handles.fireFwdCore) {
              const rFwd = clipped.forwardLen / maxLen;
              entry.handles.fireFwdOuter.visible = clipped.forwardLen > 0.05;
              entry.handles.fireFwdCore.visible = clipped.forwardLen > 0.05;
              entry.handles.fireFwdOuter.scale.set(1, 1, Math.max(0.01, rFwd));
              entry.handles.fireFwdOuter.position.z = 0.5 + clipped.forwardLen / 2;
              entry.handles.fireFwdCore.scale.set(corePulse, corePulse, Math.max(0.01, rFwd));
              entry.handles.fireFwdCore.position.z = 0.5 + (clipped.forwardLen * 0.88) / 2;
            }
            if (entry.handles.fireBwdOuter && entry.handles.fireBwdCore) {
              const rBwd = clipped.backwardLen / maxLen;
              entry.handles.fireBwdOuter.visible = clipped.backwardLen > 0.05;
              entry.handles.fireBwdCore.visible = clipped.backwardLen > 0.05;
              entry.handles.fireBwdOuter.scale.set(1, 1, Math.max(0.01, rBwd));
              entry.handles.fireBwdOuter.position.z = -(0.5 + clipped.backwardLen / 2);
              entry.handles.fireBwdCore.scale.set(corePulse, corePulse, Math.max(0.01, rBwd));
              entry.handles.fireBwdCore.position.z = -(0.5 + (clipped.backwardLen * 0.88) / 2);
            }
          } else if (entry.data.kind === 'crossbow_1x1') {
            const shotIdx =
              elapsed >= CROSSBOW_SPEC.firstShotOffsetSec
                ? Math.floor(
                    (elapsed - CROSSBOW_SPEC.firstShotOffsetSec) /
                      CROSSBOW_SPEC.firePeriodSec,
                  ) + 1
                : 0;
            const timeSinceLast =
              shotIdx === 0
                ? elapsed
                : (elapsed - CROSSBOW_SPEC.firstShotOffsetSec) %
                  CROSSBOW_SPEC.firePeriodSec;
            if (entry.handles.crossbowLoadedBolt) {
              entry.handles.crossbowLoadedBolt.visible =
                shotIdx === 0 || timeSinceLast > CROSSBOW_SPEC.firePeriodSec - 0.65;
            }
            if (shotIdx > entry.lastShotIdx) {
              entry.lastShotIdx = shotIdx;
              const dir = getDirectionFromRotationDeg(entry.data.rotationDeg);
              const handle = createCrossbowBoltMesh();
              const sx = entry.data.x + dir.x * 0.52;
              const sz = entry.data.z + dir.z * 0.52;
              handle.root.position.set(sx, CROSSBOW_SPEC.arrowY, sz);
              handle.root.rotation.y = -(entry.data.rotationDeg * Math.PI) / 180;
              built.projectilesGroup.add(handle.root);
              activeArrows.push({
                x: sx,
                y: CROSSBOW_SPEC.arrowY,
                z: sz,
                dirX: dir.x,
                dirZ: dir.z,
                handle,
              });
            }
          } else if (entry.data.kind === 'moving_2x2') {
            const prevX = entry.data.x;
            const prevZ = entry.data.z;
            const mv = stepMovingBlockDynamic(
              entry.data,
              entry.anchorX,
              entry.anchorZ,
              entry.movingState,
              allBlocks,
              dt,
            );
            entry.movingState.distanceTraveled = mv.distanceTraveled;
            entry.movingState.forward = mv.forward;
            entry.data.x = mv.x;
            entry.data.z = mv.z;
            entry.handles.root.position.set(mv.x, 0, mv.z);
            if (entry.handles.movingArrowGroup) {
              entry.handles.movingArrowGroup.rotation.y = mv.forward ? 0 : Math.PI;
            }
            const dxB = mv.x - prevX;
            const dzB = mv.z - prevZ;
            const currentBlocks = placedBlocks.map((p) => p.data);
            if (prePlayerSupport.blockId === entry.data.id) {
              const carried = stepPlayerPosition(
                sim.px,
                sim.pz,
                dxB,
                dzB,
                PLAYER_SPEC.radiusUnits,
                sim.py,
                currentBlocks,
              );
              leftCarryDelta.x += carried.x - sim.px;
              leftCarryDelta.z += carried.z - sim.pz;
              sim.px = carried.x;
              sim.pz = carried.z;
            }
            if (preEnemySupport.blockId === entry.data.id) {
              const carriedE = stepPlayerPosition(
                sim.enemyX,
                sim.enemyZ,
                dxB,
                dzB,
                PLAYER_SPEC.radiusUnits,
                sim.enemyY,
                currentBlocks,
              );
              rightCarryDelta.x += carriedE.x - sim.enemyX;
              rightCarryDelta.z += carriedE.z - sim.enemyZ;
              sim.enemyX = carriedE.x;
              sim.enemyZ = carriedE.z;
            }
            if (gameModeRef.current === 'selfplay') {
              for (const bot of [...liveChampions, ...liveChallengers]) {
                if (bot.deathsThisTurn >= maxDeathsRef.current || bot.respawnTimer > 0) continue;
                if (bot.preSupportBlockId === entry.data.id) {
                  const carried = stepPlayerPosition(
                    bot.x,
                    bot.z,
                    dxB,
                    dzB,
                    PLAYER_SPEC.radiusUnits,
                    bot.y,
                    currentBlocks,
                  );
                  bot.x = carried.x;
                  bot.z = carried.z;
                }
              }
            }
            for (const botEntry of placedBlocks) {
              if (botEntry.data.kind === 'bot_16x24' && botEntry.botState) {
                const b = botEntry.botState;
                if (
                  Math.abs(b.y - entry.data.height) < 0.25 &&
                  Math.abs(b.x - prevX) <= entry.data.width / 2 + 0.08 &&
                  Math.abs(b.z - prevZ) <= entry.data.depth / 2 + 0.08
                ) {
                  b.x += dxB;
                  b.z += dzB;
                  b.spawnX += dxB;
                  b.spawnZ += dzB;
                  botEntry.data.x = b.x;
                  botEntry.data.z = b.z;
                  botEntry.handles.root.position.set(b.x, 0, b.z);
                }
              }
            }
          } else if (entry.data.kind === 'fan_wall') {
            if (entry.handles.fanBladePivot) {
              entry.handles.fanBladePivot.rotation.x -= dt * 11.5;
            }
            if (entry.handles.fanWindStreams) {
              const clippedLen = getClippedFanWindLength(entry.data, allBlocks);
              const maxX = 0.25 + clippedLen;
              for (const stream of entry.handles.fanWindStreams) {
                if (clippedLen <= 0.16) {
                  stream.mesh.visible = false;
                  continue;
                }
                const t = (stream.phase + sim.time * stream.speed) % 1;
                if (stream.kind === 'tube') {
                  const headX = 0.35 + t * clippedLen;
                  const avail = Math.max(0.02, maxX - (headX - stream.baseLen * 0.5));
                  const lenScale = Math.min(1, avail / stream.baseLen);
                  const rPulse = Math.sin(t * Math.PI) * 0.85 + 0.15;
                  stream.mesh.visible = avail > 0.18 && lenScale > 0.08;
                  stream.mesh.position.set(
                    headX,
                    stream.baseY + Math.sin(sim.time * 5 + stream.phase * 10) * 0.05,
                    stream.baseZ + Math.cos(sim.time * 4 + stream.phase * 8) * 0.05,
                  );
                  stream.mesh.scale.set(lenScale, rPulse, rPulse);
                } else {
                  const ringX = 0.4 + t * Math.max(0.1, clippedLen - 0.15);
                  const fadeScale = Math.sin(t * Math.PI);
                  const scaleYZ = (0.7 + t * 0.45) * (0.35 + 0.65 * fadeScale);
                  stream.mesh.visible = clippedLen > 0.45 && fadeScale > 0.12;
                  stream.mesh.position.set(ringX, stream.baseY, stream.baseZ);
                  stream.mesh.scale.set(1, scaleYZ, scaleYZ);
                  stream.mesh.rotation.x = sim.time * 2.5 + stream.phase * 6;
                }
              }
            }
          } else if (entry.data.kind === 'bot_16x24' && entry.botState) {
            const botTargets: BotTargetInput[] = [];
            const selfPlayById = new Map<string, LiveSelfPlayAgent>();
            if (playerAlive && buildKind === null) {
              botTargets.push({ id: 'player', x: sim.px, y: sim.py, z: sim.pz });
            }
            if (enemyAlive) {
              botTargets.push({ id: 'enemy', x: sim.enemyX, y: sim.enemyY, z: sim.enemyZ });
            }
            if (isSelfPlay) {
              for (const spBot of [...liveChampions, ...liveChallengers]) {
                if (spBot.deathsThisTurn >= maxDeathsRef.current || spBot.respawnTimer > 0) continue;
                const spId = `${spBot.team}_${spBot.index}`;
                selfPlayById.set(spId, spBot);
                botTargets.push({ id: spId, x: spBot.x, y: spBot.y, z: spBot.z });
              }
            }
            const botStep = stepBotAIAgents(
              entry.botState,
              botTargets,
              allBlocks,
              dt,
            );
            entry.data.x = entry.botState.x;
            entry.data.z = entry.botState.z;
            entry.handles.root.position.set(entry.botState.x, 0, entry.botState.z);
            if (entry.handles.botFacingGroup) {
              const curY = entry.handles.botFacingGroup.rotation.y;
              const diff =
                ((botStep.facingYawRad - curY + Math.PI * 3) % (Math.PI * 2)) -
                Math.PI;
              entry.handles.botFacingGroup.rotation.y += diff * Math.min(1, 10 * dt);
            }
            for (const push of botStep.pushes) {
              if (push.pushVx === 0 && push.pushVz === 0) continue;
              if (push.id === 'player') {
                if (playerAlive && buildKind === null && sim.dashTimer <= 0) {
                  const pushed = stepPlayerPosition(
                    sim.px,
                    sim.pz,
                    push.pushVx * dt,
                    push.pushVz * dt,
                    PLAYER_SPEC.radiusUnits,
                    sim.py,
                    allBlocks,
                  );
                  sim.px = pushed.x;
                  sim.pz = pushed.z;
                }
              } else if (push.id === 'enemy') {
                if (enemyAlive && sim.enemyDashTimer <= 0) {
                  const pushedE = stepPlayerPosition(
                    sim.enemyX,
                    sim.enemyZ,
                    push.pushVx * dt,
                    push.pushVz * dt,
                    PLAYER_SPEC.radiusUnits,
                    sim.enemyY,
                    allBlocks,
                  );
                  sim.enemyX = pushedE.x;
                  sim.enemyZ = pushedE.z;
                }
              } else {
                const spBot = selfPlayById.get(push.id);
                if (spBot && spBot.dashTimer <= 0) {
                  const pushedSp = stepPlayerPosition(
                    spBot.x,
                    spBot.z,
                    push.pushVx * dt,
                    push.pushVz * dt,
                    PLAYER_SPEC.radiusUnits,
                    spBot.y,
                    allBlocks,
                  );
                  spBot.x = pushedSp.x;
                  spBot.z = pushedSp.z;
                }
              }
            }
            // Enforce hard cylinder separation so no character overlaps inside bot mesh
            const minSep = BOT_SPEC.radiusUnits + PLAYER_SPEC.radiusUnits;
            if (playerAlive && Math.abs(sim.py - entry.botState.y) < 1.1) {
              const dxB = sim.px - entry.botState.x;
              const dzB = sim.pz - entry.botState.z;
              const distB = Math.hypot(dxB, dzB);
              if (distB < minSep) {
                const nxB = distB > 1e-4 ? dxB / distB : entry.botState.dirX;
                const nzB = distB > 1e-4 ? dzB / distB : entry.botState.dirZ;
                const sepRes = stepPlayerPosition(
                  sim.px,
                  sim.pz,
                  nxB * (minSep - distB),
                  nzB * (minSep - distB),
                  PLAYER_SPEC.radiusUnits,
                  sim.py,
                  allBlocks,
                );
                sim.px = sepRes.x;
                sim.pz = sepRes.z;
              }
            }
            if (enemyAlive && Math.abs(sim.enemyY - entry.botState.y) < 1.1) {
              const dxE = sim.enemyX - entry.botState.x;
              const dzE = sim.enemyZ - entry.botState.z;
              const distE = Math.hypot(dxE, dzE);
              if (distE < minSep) {
                const nxE = distE > 1e-4 ? dxE / distE : entry.botState.dirX;
                const nzE = distE > 1e-4 ? dzE / distE : entry.botState.dirZ;
                const sepResE = stepPlayerPosition(
                  sim.enemyX,
                  sim.enemyZ,
                  nxE * (minSep - distE),
                  nzE * (minSep - distE),
                  PLAYER_SPEC.radiusUnits,
                  sim.enemyY,
                  allBlocks,
                );
                sim.enemyX = sepResE.x;
                sim.enemyZ = sepResE.z;
              }
            }
            if (isSelfPlay) {
              for (const spBot of selfPlayById.values()) {
                if (Math.abs(spBot.y - entry.botState.y) < 1.1) {
                  const dxS = spBot.x - entry.botState.x;
                  const dzS = spBot.z - entry.botState.z;
                  const distS = Math.hypot(dxS, dzS);
                  if (distS < minSep) {
                    const nxS = distS > 1e-4 ? dxS / distS : entry.botState.dirX;
                    const nzS = distS > 1e-4 ? dzS / distS : entry.botState.dirZ;
                    const sepResS = stepPlayerPosition(
                      spBot.x,
                      spBot.z,
                      nxS * (minSep - distS),
                      nzS * (minSep - distS),
                      PLAYER_SPEC.radiusUnits,
                      spBot.y,
                      allBlocks,
                    );
                    spBot.x = sepResS.x;
                    spBot.z = sepResS.z;
                  }
                }
              }
            }
          }
        }

        // Remove shattered fragile platforms (>= 2.0s) — restored next round unless destroyed by bomb
        for (let fi = placedBlocks.length - 1; blocksActive && fi >= 0; fi--) {
          const entry = placedBlocks[fi];
          if (
            entry.data.kind === 'fragile_4x4' &&
            entry.fragileCracking &&
            getFragileCrackStage(entry.fragileTimer ?? 0) >= 4
          ) {
            soundEngine.playBarrierBump();
            for (let k = 0; k < 20; k++) {
              const ang = (k / 20) * Math.PI * 2;
              spawnParticle(
                entry.data.x + (Math.random() - 0.5) * 2.4,
                entry.data.height,
                entry.data.z + (Math.random() - 0.5) * 2.4,
                Math.cos(ang) * (1.2 + Math.random() * 2.2),
                1.0 + Math.random() * 1.8,
                Math.sin(ang) * (1.2 + Math.random() * 2.2),
                0.45,
                1.1,
                0xd97706,
              );
            }
            if (isMulti) {
              onMultiWorldBlockEventRef.current?.(entry.data.id, 'fragile_break');
            } else {
              roundRestorableSnapshots.push({ ...entry.data });
            }
            built.placedBlocksGroup.remove(entry.handles.root);
            entry.handles.dispose();
            placedBlocks.splice(fi, 1);
            syncPlacedBlocksCache();
          }
        }

        // Detonate triggered mine — restored next round unless destroyed by bomb
        if (explodedMineIdx !== null && placedBlocks[explodedMineIdx]) {
          const mineEntry = placedBlocks[explodedMineIdx];
          const mx = mineEntry.data.x;
          const mz = mineEntry.data.z;
          if (isMulti) {
            onMultiWorldBlockEventRef.current?.(mineEntry.data.id, 'mine_step');
          } else {
            roundRestorableSnapshots.push({ ...mineEntry.data });
          }
          built.placedBlocksGroup.remove(mineEntry.handles.root);
          mineEntry.handles.dispose();
          placedBlocks.splice(explodedMineIdx, 1);
          syncPlacedBlocksCache();

          soundEngine.playBarrierBump();
          for (let i = 0; i < 28; i++) {
            const ang = (i / 28) * Math.PI * 2;
            const spd = 2.0 + Math.random() * 5.2;
            spawnParticle(
              mx,
              4.35,
              mz,
              Math.cos(ang) * spd,
              2.2 + Math.random() * 3.8,
              Math.sin(ang) * spd,
              0.42 + Math.random() * 0.2,
              1.25,
              i % 2 === 0 ? 0xef4444 : 0xfacc15,
            );
          }

          if (
            playerAlive &&
            Math.abs(sim.py - 4.0) <= 1.2 &&
            Math.hypot(sim.px - mx, sim.pz - mz) <= MINE_SPEC.blastRadius
          ) {
            spawnBurst(sim.px, sim.py, sim.pz, TEAM_COLORS.left);
            killPlayer();
          }
          if (
            enemyAlive &&
            Math.abs(sim.enemyY - 4.0) <= 1.2 &&
            Math.hypot(sim.enemyX - mx, sim.enemyZ - mz) <= MINE_SPEC.blastRadius
          ) {
            spawnBurst(sim.enemyX, sim.enemyY, sim.enemyZ, TEAM_COLORS.right);
            killEnemy();
          }
          if (isSelfPlay) {
            let anySelfPlayMineDeath = false;
            for (const bot of [...liveChampions, ...liveChallengers]) {
              if (
                bot.deathsThisTurn < maxDeathsRef.current &&
                bot.respawnTimer <= 0 &&
                Math.abs(bot.y - 4.0) <= 1.2 &&
                Math.hypot(bot.x - mx, bot.z - mz) <= MINE_SPEC.blastRadius
              ) {
                spawnBurst(
                  bot.x,
                  bot.y,
                  bot.z,
                  bot.team === 'left' ? TEAM_COLORS.left : TEAM_COLORS.right,
                );
                bot.deathsThisTurn += 1;
                resetLiveAgent(bot, true);
                anySelfPlayMineDeath = true;
              }
            }
            if (anySelfPlayMineDeath) syncSelfPlayDeathsToHud();
          }
        }

        if (detonatedBombPos && !isMulti) {
          const bx = detonatedBombPos.x;
          const bz = detonatedBombPos.z;
          soundEngine.playBarrierBump();
          for (let i = 0; i < 36; i++) {
            const ang = (i / 36) * Math.PI * 2;
            const spd = 2.5 + Math.random() * 6.5;
            spawnParticle(
              bx,
              4.3,
              bz,
              Math.cos(ang) * spd,
              2.2 + Math.random() * 4.5,
              Math.sin(ang) * spd,
              0.5 + Math.random() * 0.25,
              1.4,
              i % 2 === 0 ? 0xf97316 : 0xfacc15,
            );
          }

          // Destroy only placed blocks inside the 4x4x6 blast volume centered on (bx, bz)
          let removedTeleporter = false;
          for (let bi = placedBlocks.length - 1; bi >= 0; bi--) {
            const p = placedBlocks[bi];
            if (doesBoxIntersectBombBlast(p.data, bx, bz)) {
              if (p.data.kind === 'teleporter_1x1') removedTeleporter = true;
              built.placedBlocksGroup.remove(p.handles.root);
              p.handles.dispose();
              placedBlocks.splice(bi, 1);
            }
          }
          // Bomb permanently destroys round-restorable mines/fragile within blast volume too
          for (let ri = roundRestorableSnapshots.length - 1; ri >= 0; ri--) {
            if (doesBoxIntersectBombBlast(roundRestorableSnapshots[ri], bx, bz)) {
              roundRestorableSnapshots.splice(ri, 1);
            }
          }
          if (removedTeleporter) {
            syncTeleporterPairColors();
          } else {
            syncPlacedBlocksCache();
          }

          // Destroy only active arrows inside the 4x4x6 blast volume
          for (let ai = activeArrows.length - 1; ai >= 0; ai--) {
            const a = activeArrows[ai];
            if (
              isPointInsideBombBlast(
                a.x,
                a.y,
                a.z,
                bx,
                bz,
                CROSSBOW_SPEC.arrowRadius,
                0.25,
              )
            ) {
              built.projectilesGroup.remove(a.handle.root);
              a.handle.dispose();
              activeArrows.splice(ai, 1);
            }
          }

          // Destroy only corpses inside the 4x4x6 blast volume
          for (let ci = floatingCorpses.length - 1; ci >= 0; ci--) {
            const c = floatingCorpses[ci];
            if (
              isPointInsideBombBlast(
                c.x,
                WATER_SPEC.height,
                c.z,
                bx,
                bz,
                PLAYER_SPEC.radiusUnits,
                0.25,
              )
            ) {
              built.corpsesGroup.remove(c.handle.root);
              c.handle.dispose();
              floatingCorpses.splice(ci, 1);
            }
          }

          // Kill characters caught inside the 4x4x6 blast volume (1s respawn delay)
          if (
            playerAlive &&
            isPointInsideBombBlast(
              sim.px,
              sim.py,
              sim.pz,
              bx,
              bz,
              PLAYER_SPEC.radiusUnits,
              PLAYER_SPEC.heightUnits,
            )
          ) {
            spawnBurst(sim.px, sim.py, sim.pz, TEAM_COLORS.left);
            killPlayer();
          }
          if (
            enemyAlive &&
            isPointInsideBombBlast(
              sim.enemyX,
              sim.enemyY,
              sim.enemyZ,
              bx,
              bz,
              PLAYER_SPEC.radiusUnits,
              PLAYER_SPEC.heightUnits,
            )
          ) {
            spawnBurst(sim.enemyX, sim.enemyY, sim.enemyZ, TEAM_COLORS.right);
            killEnemy();
          }
          if (isSelfPlay) {
            let anySelfPlayBombDeath = false;
            for (const bot of [...liveChampions, ...liveChallengers]) {
              if (
                bot.deathsThisTurn < maxDeathsRef.current &&
                bot.respawnTimer <= 0 &&
                isPointInsideBombBlast(
                  bot.x,
                  bot.y,
                  bot.z,
                  bx,
                  bz,
                  PLAYER_SPEC.radiusUnits,
                  PLAYER_SPEC.heightUnits,
                )
              ) {
                spawnBurst(
                  bot.x,
                  bot.y,
                  bot.z,
                  bot.team === 'left' ? TEAM_COLORS.left : TEAM_COLORS.right,
                );
                bot.deathsThisTurn += 1;
                resetLiveAgent(bot, true);
                anySelfPlayBombDeath = true;
              }
            }
            if (anySelfPlayBombDeath) syncSelfPlayDeathsToHud();
          }
        }

        allBlocks = getAllBlocks();

        if (sim.dashCooldown > 0) {
          sim.dashCooldown = Math.max(0, sim.dashCooldown - dt);
        }
        if (sim.barrierCooldownSound > 0) {
          sim.barrierCooldownSound = Math.max(0, sim.barrierCooldownSound - dt);
        }

        const allowCharacterMove =
          (!isSolo || curSoloPhase === 'move') &&
          (!isWatch || curSoloPhase === 'move') &&
          (!isMulti || curMultiPhase === 'move');
        if (buildKind !== null) {
          // Build Placement Mode: Joystick/WASD moves block cursor in 32px increments (16px for 16x16px bots)
          const jv = joystickVectorRef.current;
          const kv = keyboardVectorRef.current;
          const inX = Math.hypot(jv.x, jv.z) > 0.2 ? jv.x : kv.x;
          const inZ = Math.hypot(jv.x, jv.z) > 0.2 ? jv.z : kv.z;

          if (Math.hypot(inX, inZ) > 0.22) {
            buildCursor.stepCooldown -= dt;
            if (buildCursor.stepCooldown <= 0) {
              buildCursor.stepCooldown = 0.14;
              const stepInc = buildKind === 'bot_16x24' ? 0.5 : 1.0;
              const stepX = Math.abs(inX) > 0.35 ? Math.sign(inX) * stepInc : 0;
              const stepZ = Math.abs(inZ) > 0.35 ? Math.sign(inZ) * stepInc : 0;
              if (stepX !== 0 || stepZ !== 0) {
                const eff = getEffectiveBlockSize(buildKind, buildRotationRef.current);
                const next = stepBuildCursor(
                  buildCursor.x,
                  buildCursor.z,
                  stepX,
                  stepZ,
                  eff.width,
                  eff.depth,
                );
                buildCursor.x = next.x;
                buildCursor.z = next.z;
                refreshGhostValidityAndTransform();
              }
            }
          } else {
            buildCursor.stepCooldown = 0;
          }
        } else if (allowCharacterMove && playerAlive && sim.dashTimer > 0) {
          sim.dashTimer = Math.max(0, sim.dashTimer - dt);
          const t = 1 - sim.dashTimer / MOVEMENT_SPEC.dashDuration;
          const eased = 1 - Math.pow(1 - t, 3);
          const desiredX =
            sim.dashStartX + (sim.dashTargetX - sim.dashStartX) * eased;
          const desiredZ =
            sim.dashStartZ + (sim.dashTargetZ - sim.dashStartZ) * eased;

          const res = stepPlayerPosition(
            sim.px,
            sim.pz,
            desiredX - sim.px,
            desiredZ - sim.pz,
            PLAYER_SPEC.radiusUnits,
            sim.py,
            allBlocks,
          );
          sim.px = res.x;
          sim.pz = res.z;
          currentSpeed = MOVEMENT_SPEC.dashDistance / MOVEMENT_SPEC.dashDuration;

          if (res.hitBarrier && res.hitEdge) {
            sim.barrierFlashes[res.hitEdge] = 1;
            if (sim.barrierCooldownSound <= 0) {
              sim.barrierCooldownSound = 0.28;
              soundEngine.playBarrierBump();
            }
          }
        } else if (allowCharacterMove && playerAlive) {
          let inX = 0;
          let inZ = 0;
          let mag = 0;
          let botSprint = sprintActiveRef.current;

          if (isWatch) {
            const leftAiStep = computeAiMoveStepForTeam(
              'left',
              sim.px,
              sim.py,
              sim.pz,
              sim.dashCooldown,
              allBlocks,
              sim.time,
              activeArrows,
              sim.iceVx,
              sim.iceVz,
              leftRlPolicyRef.current,
            );
            if (
              leftAiStep.wantsDash &&
              sim.dashCooldown <= 0 &&
              isGroundedForDash(sim.px, sim.py, sim.pz, PLAYER_SPEC.radiusUnits, allBlocks, sim.vy)
            ) {
              const dashEndL = computeDashEndPosition(
                sim.px,
                sim.pz,
                leftAiStep.dashDirX,
                leftAiStep.dashDirZ,
                MOVEMENT_SPEC.dashDistance,
                sim.py,
                allBlocks,
              );
              sim.facingX = leftAiStep.dashDirX;
              sim.facingZ = leftAiStep.dashDirZ;
              sim.facingAngle = Math.atan2(leftAiStep.dashDirX, leftAiStep.dashDirZ);
              sim.dashStartX = sim.px;
              sim.dashStartZ = sim.pz;
              sim.dashTargetX = dashEndL.endX;
              sim.dashTargetZ = dashEndL.endZ;
              sim.dashTimer = MOVEMENT_SPEC.dashDuration;
              sim.dashCooldown = MOVEMENT_SPEC.dashCooldown;
              sim.vy = 0;
              sim.launchVx = 0;
              sim.launchVz = 0;
              sim.launchGravity = 26;
              const dashCarryL = getMoveSpeed(true, 'ice_4x4');
              sim.iceVx = 0;
              sim.iceVz = 0;
              sim.lastMoveVx = leftAiStep.dashDirX * dashCarryL;
              sim.lastMoveVz = leftAiStep.dashDirZ * dashCarryL;
              sim.wasOnIce = false;
              sim.squashY = 0.78;
              sim.squashXZ = 1.24;
              soundEngine.playDash();
              mag = 0;
            } else {
              inX = leftAiStep.moveX;
              inZ = leftAiStep.moveZ;
              mag = Math.hypot(inX, inZ);
              botSprint = leftAiStep.sprint;
              if (mag <= 0.05 && !leftAiStep.wantsDash) {
                leftAiIsIdle = true;
              }
            }
          } else {
            const jv = joystickVectorRef.current;
            const kv = keyboardVectorRef.current;
            inX = Math.hypot(jv.x, jv.z) > 0.08 ? jv.x : kv.x;
            inZ = Math.hypot(jv.x, jv.z) > 0.08 ? jv.z : kv.z;
            mag = Math.hypot(inX, inZ);
            if (mag > 1) {
              inX /= mag;
              inZ /= mag;
            }
          }

          const preMoveSupport = getSupportHeightAt(
            sim.px,
            sim.pz,
            sim.py,
            PLAYER_SPEC.radiusUnits,
            allBlocks,
          );
          const surfaceKind =
            sim.py <= preMoveSupport.height + 0.08 ? preMoveSupport.blockKind : null;
          sim.onStickySurface = surfaceKind === 'sticky_4x4';

          let stepDx = 0;
          let stepDz = 0;

          if (surfaceKind === 'ice_4x4') {
            if (!sim.wasOnIce) {
              sim.iceVx = sim.lastMoveVx;
              sim.iceVz = sim.lastMoveVz;
            }
            const targetIceSpeed = getMoveSpeed(botSprint, 'ice_4x4');
            const iceVel = computeIceVelocityStep(
              sim.iceVx,
              sim.iceVz,
              mag > 0.05 ? inX : 0,
              mag > 0.05 ? inZ : 0,
              targetIceSpeed,
              dt,
            );
            sim.iceVx = iceVel.vx;
            sim.iceVz = iceVel.vz;
            sim.lastMoveVx = sim.iceVx;
            sim.lastMoveVz = sim.iceVz;
            sim.wasOnIce = true;
            stepDx = sim.iceVx * dt;
            stepDz = sim.iceVz * dt;
            currentSpeed = Math.hypot(sim.iceVx, sim.iceVz);
          } else {
            sim.wasOnIce = false;
            sim.iceVx = 0;
            sim.iceVz = 0;
            if (mag > 0.05) {
              const moveSpeed = getMoveSpeed(botSprint, surfaceKind);
              currentSpeed = moveSpeed * Math.min(1, mag);
              stepDx = inX * moveSpeed * dt;
              stepDz = inZ * moveSpeed * dt;
              sim.lastMoveVx = inX * moveSpeed;
              sim.lastMoveVz = inZ * moveSpeed;
            } else {
              sim.lastMoveVx = 0;
              sim.lastMoveVz = 0;
            }
          }

          if (mag > 0.05) {
            sim.facingX = inX / mag;
            sim.facingZ = inZ / mag;
            sim.facingAngle = Math.atan2(sim.facingX, sim.facingZ);
          }

          if (Math.hypot(stepDx, stepDz) > 1e-5) {
            const res = stepPlayerPosition(
              sim.px,
              sim.pz,
              stepDx,
              stepDz,
              PLAYER_SPEC.radiusUnits,
              sim.py,
              allBlocks,
            );
            const movedDist = Math.hypot(res.x - sim.px, res.z - sim.pz);
            sim.walkDist += movedDist;
            sim.px = res.x;
            sim.pz = res.z;

            if (res.hitBarrier && res.hitEdge) {
              sim.barrierFlashes[res.hitEdge] = 1;
              if (surfaceKind === 'ice_4x4') {
                if (res.hitEdge === 'left' || res.hitEdge === 'right') sim.iceVx = 0;
                if (res.hitEdge === 'top' || res.hitEdge === 'bottom') sim.iceVz = 0;
              }
              if (sim.barrierCooldownSound <= 0) {
                sim.barrierCooldownSound = 0.32;
                soundEngine.playBarrierBump();
              }
            }

            stepDustTimer -= dt;
            if (stepDustTimer <= 0) {
              stepDustTimer =
                botSprint && !sim.onStickySurface ? 0.06 : 0.16;
              const inWater = sim.py < WATER_SPEC.height;
              spawnParticle(
                sim.px,
                inWater ? WATER_SPEC.height + 0.06 : sim.py + 0.08,
                sim.pz,
                (Math.random() - 0.5) * 0.7,
                0.7 + Math.random() * 0.7,
                (Math.random() - 0.5) * 0.7,
                0.28,
                botSprint && !sim.onStickySurface ? 0.8 : 0.5,
                inWater
                  ? 0x7dd3fc
                  : surfaceKind === 'sticky_4x4'
                    ? 0xfbbf24
                    : surfaceKind === 'ice_4x4'
                      ? 0xbae6fd
                      : botSprint
                        ? 0xf59e0b
                        : 0xe2e8f0,
              );
            }
          }
        }

        // Solo & Watch Opponent AI movement & dashing toward Left's Goal Cube during Action Phase
        if (sim.enemyDashCooldown > 0) {
          sim.enemyDashCooldown = Math.max(0, sim.enemyDashCooldown - dt);
        }
        if ((isSolo || isWatch) && curSoloPhase === 'move' && enemyAlive) {
          if (sim.enemyDashTimer > 0) {
            sim.enemyDashTimer = Math.max(0, sim.enemyDashTimer - dt);
            const et = 1 - sim.enemyDashTimer / MOVEMENT_SPEC.dashDuration;
            const eEased = 1 - Math.pow(1 - et, 3);
            const desiredEx =
              sim.enemyDashStartX + (sim.enemyDashTargetX - sim.enemyDashStartX) * eEased;
            const desiredEz =
              sim.enemyDashStartZ + (sim.enemyDashTargetZ - sim.enemyDashStartZ) * eEased;
            const eRes = stepPlayerPosition(
              sim.enemyX,
              sim.enemyZ,
              desiredEx - sim.enemyX,
              desiredEz - sim.enemyZ,
              PLAYER_SPEC.radiusUnits,
              sim.enemyY,
              allBlocks,
            );
            sim.enemyWalkDist += Math.hypot(eRes.x - sim.enemyX, eRes.z - sim.enemyZ);
            sim.enemyX = eRes.x;
            sim.enemyZ = eRes.z;
          } else {
            const aiStep = computeAiMoveStep(
              sim.enemyX,
              sim.enemyY,
              sim.enemyZ,
              sim.enemyDashCooldown,
              allBlocks,
              sim.time,
              activeArrows,
              sim.enemyIceVx,
              sim.enemyIceVz,
              rightRlPolicyRef.current,
            );
            if (
              aiStep.wantsDash &&
              sim.enemyDashCooldown <= 0 &&
              isGroundedForDash(sim.enemyX, sim.enemyY, sim.enemyZ, PLAYER_SPEC.radiusUnits, allBlocks, sim.enemyVy)
            ) {
              const dashEnd = computeDashEndPosition(
                sim.enemyX,
                sim.enemyZ,
                aiStep.dashDirX,
                aiStep.dashDirZ,
                MOVEMENT_SPEC.dashDistance,
                sim.enemyY,
                allBlocks,
              );
              sim.enemyDashStartX = sim.enemyX;
              sim.enemyDashStartZ = sim.enemyZ;
              sim.enemyDashTargetX = dashEnd.endX;
              sim.enemyDashTargetZ = dashEnd.endZ;
              sim.enemyDashTimer = MOVEMENT_SPEC.dashDuration;
              sim.enemyDashCooldown = MOVEMENT_SPEC.dashCooldown;
              sim.enemyVy = 0;
              sim.enemyLaunchVx = 0;
              sim.enemyLaunchVz = 0;
              sim.enemyLaunchGravity = 26;
              const dashCarryE = getMoveSpeed(true, 'ice_4x4');
              sim.enemyIceVx = 0;
              sim.enemyIceVz = 0;
              sim.enemyLastMoveVx = aiStep.dashDirX * dashCarryE;
              sim.enemyLastMoveVz = aiStep.dashDirZ * dashCarryE;
              sim.enemyWasOnIce = false;
              sim.enemyFacingAngle = Math.atan2(aiStep.dashDirX, aiStep.dashDirZ);
              soundEngine.playDash();
            } else {
              const eSupp = getSupportHeightAt(
                sim.enemyX,
                sim.enemyZ,
                sim.enemyY,
                PLAYER_SPEC.radiusUnits,
                allBlocks,
              );
              const eSurfaceKind =
                sim.enemyY <= eSupp.height + 0.08 ? eSupp.blockKind : null;
              const eMag = Math.hypot(aiStep.moveX, aiStep.moveZ);
              let eStepDx = 0;
              let eStepDz = 0;

              if (eSurfaceKind === 'ice_4x4') {
                if (!sim.enemyWasOnIce) {
                  sim.enemyIceVx = sim.enemyLastMoveVx;
                  sim.enemyIceVz = sim.enemyLastMoveVz;
                }
                const targetEnemyIceSpeed = getMoveSpeed(aiStep.sprint, 'ice_4x4');
                const enemyIceVel = computeIceVelocityStep(
                  sim.enemyIceVx,
                  sim.enemyIceVz,
                  eMag > 0.05 ? aiStep.moveX : 0,
                  eMag > 0.05 ? aiStep.moveZ : 0,
                  targetEnemyIceSpeed,
                  dt,
                );
                sim.enemyIceVx = enemyIceVel.vx;
                sim.enemyIceVz = enemyIceVel.vz;
                sim.enemyLastMoveVx = sim.enemyIceVx;
                sim.enemyLastMoveVz = sim.enemyIceVz;
                sim.enemyWasOnIce = true;
                eStepDx = sim.enemyIceVx * dt;
                eStepDz = sim.enemyIceVz * dt;
              } else {
                sim.enemyWasOnIce = false;
                sim.enemyIceVx = 0;
                sim.enemyIceVz = 0;
                if (eMag > 0.05) {
                  const eSpeed = getMoveSpeed(aiStep.sprint, eSurfaceKind);
                  eStepDx = aiStep.moveX * eSpeed * dt;
                  eStepDz = aiStep.moveZ * eSpeed * dt;
                  sim.enemyLastMoveVx = aiStep.moveX * eSpeed;
                  sim.enemyLastMoveVz = aiStep.moveZ * eSpeed;
                } else {
                  sim.enemyLastMoveVx = 0;
                  sim.enemyLastMoveVz = 0;
                }
              }

              if (Math.hypot(eStepDx, eStepDz) > 1e-5) {
                const eStep = stepPlayerPosition(
                  sim.enemyX,
                  sim.enemyZ,
                  eStepDx,
                  eStepDz,
                  PLAYER_SPEC.radiusUnits,
                  sim.enemyY,
                  allBlocks,
                );
                sim.enemyWalkDist += Math.hypot(eStep.x - sim.enemyX, eStep.z - sim.enemyZ);
                sim.enemyX = eStep.x;
                sim.enemyZ = eStep.z;
                if (eStep.hitBarrier && eStep.hitEdge && eSurfaceKind === 'ice_4x4') {
                  if (eStep.hitEdge === 'left' || eStep.hitEdge === 'right') sim.enemyIceVx = 0;
                  if (eStep.hitEdge === 'top' || eStep.hitEdge === 'bottom') sim.enemyIceVz = 0;
                }
                if (eMag > 0.05) {
                  sim.enemyFacingAngle = Math.atan2(aiStep.moveX, aiStep.moveZ);
                }
              } else if (!aiStep.wantsDash) {
                rightAiIsIdle = true;
              }
            }
          }
        }

        if (isSelfPlay && curSoloPhase === 'move') {
          const activePortals = activePortalsCache;
          for (const bot of [...liveChampions, ...liveChallengers]) {
            if (bot.deathsThisTurn >= maxDeathsRef.current) continue;
            if (bot.respawnTimer > 0) {
              bot.respawnTimer = Math.max(0, bot.respawnTimer - dt);
              continue;
            }
            bot.dashCooldown = Math.max(0, bot.dashCooldown - dt);
            bot.portalCooldown = Math.max(0, bot.portalCooldown - dt);

            const isLeft = bot.team === 'left';
            const basePolicy = isLeft ? leftRlPolicyRef.current : rightRlPolicyRef.current;
            const botPolicy = basePolicy ? createSquadAgentPolicy(basePolicy, bot.index, 10) : null;

            if (bot.dashTimer > 0) {
              bot.dashTimer = Math.max(0, bot.dashTimer - dt);
              const t = 1 - bot.dashTimer / MOVEMENT_SPEC.dashDuration;
              const eased = 1 - Math.pow(1 - t, 3);
              const desiredX = bot.dashStartX + (bot.dashTargetX - bot.dashStartX) * eased;
              const desiredZ = bot.dashStartZ + (bot.dashTargetZ - bot.dashStartZ) * eased;
              const dRes = stepPlayerPosition(
                bot.x,
                bot.z,
                desiredX - bot.x,
                desiredZ - bot.z,
                PLAYER_SPEC.radiusUnits,
                bot.y,
                allBlocks,
              );
              bot.walkDist += Math.hypot(dRes.x - bot.x, dRes.z - bot.z);
              bot.x = dRes.x;
              bot.z = dRes.z;
              if (bot.dashTimer <= 0) {
                bot.aiTimer = 0;
              }
            } else {
              bot.aiTimer -= dt;
              const hasNearbyArrow =
                activeArrows.length > 0 &&
                activeArrows.some(
                  (arr) =>
                    Math.abs(arr.x - bot.x) < 8.5 && Math.abs(arr.z - bot.z) < 2.5,
                );
              const hasNearbyDynamicHazard = allBlocks.some(
                (b) =>
                  (b.kind === 'fire_1x1' ||
                    b.kind === 'spinner_4x4' ||
                    b.kind === 'spike_4x4' ||
                    b.kind === 'bomb_4x6' ||
                    b.kind === 'bot_16x24') &&
                  Math.hypot(b.x - bot.x, b.z - bot.z) < 7.5,
              );
              if (
                !bot.lastDecision ||
                bot.aiTimer <= 0 ||
                hasNearbyArrow ||
                hasNearbyDynamicHazard ||
                bot.lastDecision.wantsDash
              ) {
                bot.lastDecision = computeAiMoveStepForTeam(
                  bot.team,
                  bot.x,
                  bot.y,
                  bot.z,
                  bot.dashCooldown,
                  allBlocks,
                  sim.time,
                  activeArrows,
                  bot.iceVx,
                  bot.iceVz,
                  botPolicy,
                  Math.random,
                  bot.moveTrace,
                );
                bot.aiTimer = 0.125;
              }
              const aiStep = bot.lastDecision;
              if (
                aiStep.wantsDash &&
                bot.dashCooldown <= 0 &&
                isGroundedForDash(bot.x, bot.y, bot.z, PLAYER_SPEC.radiusUnits, allBlocks, bot.vy)
              ) {
                const dashEnd = computeDashEndPosition(
                  bot.x,
                  bot.z,
                  aiStep.dashDirX,
                  aiStep.dashDirZ,
                  MOVEMENT_SPEC.dashDistance,
                  bot.y,
                  allBlocks,
                );
                bot.dashStartX = bot.x;
                bot.dashStartZ = bot.z;
                bot.dashTargetX = dashEnd.endX;
                bot.dashTargetZ = dashEnd.endZ;
                bot.dashTimer = MOVEMENT_SPEC.dashDuration;
                bot.dashCooldown = MOVEMENT_SPEC.dashCooldown;
                bot.facingAngle = Math.atan2(aiStep.dashDirX, aiStep.dashDirZ);
                bot.vy = 0;
                bot.launchVx = 0;
                bot.launchVz = 0;
                bot.launchGravity = 26;
                const dashCarryS = getMoveSpeed(true, 'ice_4x4');
                bot.iceVx = 0;
                bot.iceVz = 0;
                bot.lastMoveVx = aiStep.dashDirX * dashCarryS;
                bot.lastMoveVz = aiStep.dashDirZ * dashCarryS;
                bot.wasOnIce = false;
              } else {
                const supUnder = getSupportHeightAt(
                  bot.x,
                  bot.z,
                  bot.y,
                  PLAYER_SPEC.radiusUnits,
                  allBlocks,
                );
                const surfaceKind =
                  bot.y <= supUnder.height + 0.08 ? supUnder.blockKind : null;
                const eMag = Math.hypot(aiStep.moveX, aiStep.moveZ);
                let stepDx = 0;
                let stepDz = 0;

                if (surfaceKind === 'ice_4x4') {
                  if (!bot.wasOnIce) {
                    bot.iceVx = bot.lastMoveVx;
                    bot.iceVz = bot.lastMoveVz;
                  }
                  const targetIceSpeed = getMoveSpeed(aiStep.sprint, 'ice_4x4');
                  const iceStep = computeIceVelocityStep(
                    bot.iceVx,
                    bot.iceVz,
                    eMag > 0.05 ? aiStep.moveX : 0,
                    eMag > 0.05 ? aiStep.moveZ : 0,
                    targetIceSpeed,
                    dt,
                  );
                  bot.iceVx = iceStep.vx;
                  bot.iceVz = iceStep.vz;
                  bot.lastMoveVx = bot.iceVx;
                  bot.lastMoveVz = bot.iceVz;
                  bot.wasOnIce = true;
                  stepDx = bot.iceVx * dt;
                  stepDz = bot.iceVz * dt;
                } else {
                  bot.wasOnIce = false;
                  bot.iceVx = 0;
                  bot.iceVz = 0;
                  if (eMag > 0.05) {
                    const moveSpeed = getMoveSpeed(aiStep.sprint, surfaceKind);
                    stepDx = aiStep.moveX * moveSpeed * dt;
                    stepDz = aiStep.moveZ * moveSpeed * dt;
                    bot.lastMoveVx = aiStep.moveX * moveSpeed;
                    bot.lastMoveVz = aiStep.moveZ * moveSpeed;
                  } else {
                    bot.lastMoveVx = 0;
                    bot.lastMoveVz = 0;
                  }
                }

                if (Math.hypot(stepDx, stepDz) > 1e-5) {
                  const moveRes = stepPlayerPosition(
                    bot.x,
                    bot.z,
                    stepDx,
                    stepDz,
                    PLAYER_SPEC.radiusUnits,
                    bot.y,
                    allBlocks,
                  );
                  bot.walkDist += Math.hypot(moveRes.x - bot.x, moveRes.z - bot.z);
                  bot.x = moveRes.x;
                  bot.z = moveRes.z;
                  if (moveRes.hitBarrier && moveRes.hitEdge && surfaceKind === 'ice_4x4') {
                    if (moveRes.hitEdge === 'left' || moveRes.hitEdge === 'right') bot.iceVx = 0;
                    if (moveRes.hitEdge === 'top' || moveRes.hitEdge === 'bottom') bot.iceVz = 0;
                  }
                }
                if (eMag > 0.05) {
                  bot.facingAngle = Math.atan2(aiStep.moveX, aiStep.moveZ);
                }

                // External wind, black hole, and launcher horizontal flight (identical to player/enemy)
                const fanWind = computeFanWindVelocity(
                  bot.x,
                  bot.y,
                  bot.z,
                  PLAYER_SPEC.radiusUnits,
                  allBlocks,
                );
                const bh = computeBlackHolePullVelocity(bot.x, bot.y, bot.z, allBlocks);
                const extVx = fanWind.vx + bh.vx + bot.launchVx;
                const extVz = fanWind.vz + bh.vz + bot.launchVz;
                if (Math.hypot(extVx, extVz) > 0.01) {
                  const extRes = stepPlayerPosition(
                    bot.x,
                    bot.z,
                    extVx * dt,
                    extVz * dt,
                    PLAYER_SPEC.radiusUnits,
                    bot.y,
                    allBlocks,
                  );
                  bot.x = extRes.x;
                  bot.z = extRes.z;
                  if (extRes.hitBarrier || extRes.collidedBlockId) {
                    bot.launchVx = 0;
                    bot.launchVz = 0;
                  }
                }
              }
            }

            // Teleporter pairing check (bidirectional pairs [0<->1], [2<->3], identical to player/enemy)
            if (
              activePortals.length >= 2 &&
              bot.portalCooldown <= 0 &&
              Math.abs(bot.y - 4.0) <= 0.6
            ) {
              for (let pi = 0; pi < activePortals.length; pi++) {
                const partnerIdx = pi % 2 === 0 ? pi + 1 : pi - 1;
                if (partnerIdx >= activePortals.length) continue;
                const src = activePortals[pi];
                const dst = activePortals[partnerIdx];
                if (
                  Math.hypot(bot.x - src.data.x, bot.z - src.data.z) <=
                  TELEPORTER_SPEC.triggerRadius
                ) {
                  spawnBurst(bot.x, bot.y + 0.3, bot.z, 0x22d3ee);
                  bot.x = dst.data.x;
                  bot.y = 4.0;
                  bot.z = dst.data.z;
                  bot.vy = 0;
                  bot.launchVx = 0;
                  bot.launchVz = 0;
                  bot.dashTimer = 0;
                  bot.portalCooldown = TELEPORTER_SPEC.cooldownSec;
                  spawnBurst(bot.x, bot.y + 0.3, bot.z, 0xa855f7);
                  break;
                }
              }
            }

            // Gravity / Support / Ledge Slip / Falling wall collisions (identical to player/enemy)
            if (bot.dashTimer > 0) {
              bot.vy = 0;
            } else {
              const sup = getSupportHeightAt(
                bot.x,
                bot.z,
                bot.y,
                PLAYER_SPEC.radiusUnits,
                allBlocks,
              );
              if (bot.y > sup.height) {
                const isLaunched = Math.hypot(bot.launchVx, bot.launchVz) > 0.1;
                const slip = isLaunched
                  ? { handled: false, x: bot.x, y: bot.y, z: bot.z, vy: bot.vy }
                  : computeLedgeSlipStep(
                      bot.x,
                      bot.y,
                      bot.z,
                      bot.vy,
                      dt,
                      PLAYER_SPEC.radiusUnits,
                      allBlocks,
                    );
                if (slip.handled) {
                  bot.x = slip.x;
                  bot.y = slip.y;
                  bot.z = slip.z;
                  bot.vy = slip.vy;
                  const slipBarrier = clampToArenaBarrier(
                    bot.x,
                    bot.z,
                    PLAYER_SPEC.radiusUnits,
                  );
                  bot.x = slipBarrier.x;
                  bot.z = slipBarrier.z;
                } else {
                  bot.vy -= bot.launchGravity * dt;
                  bot.y += bot.vy * dt;
                  if (bot.y <= sup.height) {
                    bot.y = sup.height;
                    bot.vy = 0;
                    bot.launchVx = 0;
                    bot.launchVz = 0;
                    bot.launchGravity = 26;
                  }
                  const postFallPush = resolveBlockCollisions(
                    bot.x,
                    bot.z,
                    PLAYER_SPEC.radiusUnits,
                    allBlocks,
                    bot.y,
                  );
                  const postFallBarrier = clampToArenaBarrier(
                    postFallPush.x,
                    postFallPush.z,
                    PLAYER_SPEC.radiusUnits,
                  );
                  bot.x = postFallBarrier.x;
                  bot.z = postFallBarrier.z;
                }
              } else {
                bot.y = sup.height;
                bot.vy = 0;
                bot.launchVx = 0;
                bot.launchVz = 0;
                bot.launchGravity = 26;
              }
            }

            // Water floor death check
            if (isWaterFloorDeath(bot.y)) {
              soundEngine.playBarrierBump();
              spawnBurst(
                bot.x,
                WATER_SPEC.height,
                bot.z,
                seaModeRef.current === 'lava' ? 0xf97316 : 0x06b6d4,
              );
              bot.deathsThisTurn++;
              resetLiveAgent(bot, true);
              syncSelfPlayDeathsToHud();
              continue;
            }
          }
        }

        // Phase tracking & 5-second bot stationary auto-skip
        if (curSoloPhase !== lastTrackedSoloPhase) {
          lastTrackedSoloPhase = curSoloPhase;
          leftBotStationarySec = 0;
          rightBotStationarySec = 0;
          lastLeftBotPos = { x: sim.px, z: sim.pz };
          lastRightBotPos = { x: sim.enemyX, z: sim.enemyZ };
        }

        if (curSoloPhase === 'move' && subStepIdx === subSteps - 1) {
          const stationaryDt = Math.min(Math.max(rawDt, 0.001), 0.1);
          if (isWatch && playerAlive) {
            if (leftAiIsIdle) {
              lastLeftBotPos.x += leftCarryDelta.x;
              lastLeftBotPos.z += leftCarryDelta.z;
            }
            const movedL = Math.hypot(sim.px - lastLeftBotPos.x, sim.pz - lastLeftBotPos.z);
            if (movedL < 0.25) {
              const prevL = leftBotStationarySec;
              leftBotStationarySec += stationaryDt;
              if (prevL < 5.0 && leftBotStationarySec >= 5.0) {
                onBotMoveSkipRef.current?.('left');
              }
            } else {
              leftBotStationarySec = 0;
              lastLeftBotPos = { x: sim.px, z: sim.pz };
            }
          }

          if ((isSolo || isWatch) && enemyAlive) {
            if (rightAiIsIdle) {
              lastRightBotPos.x += rightCarryDelta.x;
              lastRightBotPos.z += rightCarryDelta.z;
            }
            const movedR = Math.hypot(sim.enemyX - lastRightBotPos.x, sim.enemyZ - lastRightBotPos.z);
            if (movedR < 0.25) {
              const prevR = rightBotStationarySec;
              rightBotStationarySec += stationaryDt;
              if (prevR < 5.0 && rightBotStationarySec >= 5.0) {
                onBotMoveSkipRef.current?.('right');
              }
            } else {
              rightBotStationarySec = 0;
              lastRightBotPos = { x: sim.enemyX, z: sim.enemyZ };
            }
          }
        }

        // Apply active fan wind push AND black-hole gravitational pull onto player & opponent
        if (blocksActive && playerAlive && buildKind === null && sim.dashTimer <= 0) {
          const pWind = computeFanWindVelocity(
            sim.px,
            sim.py,
            sim.pz,
            PLAYER_SPEC.radiusUnits,
            allBlocks,
          );
          const pBh = computeBlackHolePullVelocity(sim.px, sim.py, sim.pz, allBlocks);
          const extVx = pWind.vx + pBh.vx + sim.launchVx;
          const extVz = pWind.vz + pBh.vz + sim.launchVz;
          if (Math.hypot(extVx, extVz) > 0.01) {
            const windStep = stepPlayerPosition(
              sim.px,
              sim.pz,
              extVx * dt,
              extVz * dt,
              PLAYER_SPEC.radiusUnits,
              sim.py,
              allBlocks,
            );
            sim.px = windStep.x;
            sim.pz = windStep.z;
            if (windStep.hitBarrier || windStep.collidedBlockId) {
              sim.launchVx = 0;
              sim.launchVz = 0;
            }
          }
        }
        if (blocksActive && enemyAlive && sim.enemyDashTimer <= 0) {
          const eWind = computeFanWindVelocity(
            sim.enemyX,
            sim.enemyY,
            sim.enemyZ,
            PLAYER_SPEC.radiusUnits,
            allBlocks,
          );
          const eBh = computeBlackHolePullVelocity(
            sim.enemyX,
            sim.enemyY,
            sim.enemyZ,
            allBlocks,
          );
          const eExtVx = eWind.vx + eBh.vx + sim.enemyLaunchVx;
          const eExtVz = eWind.vz + eBh.vz + sim.enemyLaunchVz;
          if (Math.hypot(eExtVx, eExtVz) > 0.01) {
            const enemyWindStep = stepPlayerPosition(
              sim.enemyX,
              sim.enemyZ,
              eExtVx * dt,
              eExtVz * dt,
              PLAYER_SPEC.radiusUnits,
              sim.enemyY,
              allBlocks,
            );
            sim.enemyX = enemyWindStep.x;
            sim.enemyZ = enemyWindStep.z;
            if (enemyWindStep.hitBarrier || enemyWindStep.collidedBlockId) {
              sim.enemyLaunchVx = 0;
              sim.enemyLaunchVz = 0;
            }
          }
        }

        // Teleporter pairing check (bidirectional pairs: [0<->1], [2<->3], ...)
        const activePortals = activePortalsCache;
        if (blocksActive && activePortals.length >= 2) {
          if (
            playerAlive &&
            buildKind === null &&
            sim.teleportCooldown <= 0 &&
            Math.abs(sim.py - 4.0) <= 0.6
          ) {
            for (let pi = 0; pi < activePortals.length; pi++) {
              const partnerIdx = pi % 2 === 0 ? pi + 1 : pi - 1;
              if (partnerIdx >= activePortals.length) continue;
              const src = activePortals[pi];
              const dst = activePortals[partnerIdx];
              if (
                Math.hypot(sim.px - src.data.x, sim.pz - src.data.z) <=
                TELEPORTER_SPEC.triggerRadius
              ) {
                spawnBurst(sim.px, sim.py + 0.3, sim.pz, 0x22d3ee);
                sim.px = dst.data.x;
                sim.py = 4.0;
                sim.pz = dst.data.z;
                sim.vy = 0;
                sim.launchVx = 0;
                sim.launchVz = 0;
                sim.dashTimer = 0;
                sim.teleportCooldown = TELEPORTER_SPEC.cooldownSec;
                soundEngine.playDash();
                spawnBurst(sim.px, sim.py + 0.3, sim.pz, 0xa855f7);
                break;
              }
            }
          }
          if (
            enemyAlive &&
            sim.enemyTeleportCooldown <= 0 &&
            Math.abs(sim.enemyY - 4.0) <= 0.6
          ) {
            for (let pi = 0; pi < activePortals.length; pi++) {
              const partnerIdx = pi % 2 === 0 ? pi + 1 : pi - 1;
              if (partnerIdx >= activePortals.length) continue;
              const src = activePortals[pi];
              const dst = activePortals[partnerIdx];
              if (
                Math.hypot(sim.enemyX - src.data.x, sim.enemyZ - src.data.z) <=
                TELEPORTER_SPEC.triggerRadius
              ) {
                spawnBurst(sim.enemyX, sim.enemyY + 0.3, sim.enemyZ, 0x22d3ee);
                sim.enemyX = dst.data.x;
                sim.enemyY = 4.0;
                sim.enemyZ = dst.data.z;
                sim.enemyVy = 0;
                sim.enemyLaunchVx = 0;
                sim.enemyLaunchVz = 0;
                sim.enemyDashTimer = 0;
                sim.enemyTeleportCooldown = TELEPORTER_SPEC.cooldownSec;
                spawnBurst(sim.enemyX, sim.enemyY + 0.3, sim.enemyZ, 0xa855f7);
                break;
              }
            }
          }
        }

        // Vertical support & gravity across base + placed + moving blocks
        // Suspend gravity & post-fall lip push during active dash so block-to-block dashes cross gaps cleanly
        if (playerAlive) {
          if (sim.dashTimer > 0) {
            sim.vy = 0;
          } else {
            const support = getSupportHeightAt(
              sim.px,
              sim.pz,
              sim.py,
              PLAYER_SPEC.radiusUnits,
              allBlocks,
            );
            if (sim.py > support.height) {
              const prevY = sim.py;
              const isLaunched = Math.hypot(sim.launchVx, sim.launchVz) > 0.1;
              const slip = isLaunched
                ? { handled: false, x: sim.px, y: sim.py, z: sim.pz, vy: sim.vy }
                : computeLedgeSlipStep(
                    sim.px,
                    sim.py,
                    sim.pz,
                    sim.vy,
                    dt,
                    PLAYER_SPEC.radiusUnits,
                    allBlocks,
                  );
              if (slip.handled) {
                sim.px = slip.x;
                sim.py = slip.y;
                sim.pz = slip.z;
                sim.vy = slip.vy;
                const slipBarrier = clampToArenaBarrier(
                  sim.px,
                  sim.pz,
                  PLAYER_SPEC.radiusUnits,
                );
                sim.px = slipBarrier.x;
                sim.pz = slipBarrier.z;
              } else {
                sim.vy -= sim.launchGravity * dt;
                sim.py += sim.vy * dt;
                if (prevY > WATER_SPEC.height && sim.py <= WATER_SPEC.height) {
                  const splashHex = seaModeRef.current === 'lava' ? 0xf97316 : 0xbae6fd;
                  for (let i = 0; i < 10; i++) {
                    const a = (i / 10) * Math.PI * 2;
                    spawnParticle(
                      sim.px,
                      WATER_SPEC.height + 0.08,
                      sim.pz,
                      Math.cos(a) * (1.2 + Math.random()),
                      1.6 + Math.random() * 1.2,
                      Math.sin(a) * (1.2 + Math.random()),
                      0.34,
                      0.85,
                      splashHex,
                    );
                  }
                }
                if (sim.py <= support.height) {
                  sim.py = support.height;
                  sim.vy = 0;
                  sim.launchVx = 0;
                  sim.launchVz = 0;
                  sim.launchGravity = 26;
                  sim.squashY = 0.8;
                  sim.squashXZ = 1.2;
                }

                // Keep solid block walls impenetrable when falling freely past walls
                const postFallPush = resolveBlockCollisions(
                  sim.px,
                  sim.pz,
                  PLAYER_SPEC.radiusUnits,
                  allBlocks,
                  sim.py,
                );
                const postFallBarrier = clampToArenaBarrier(
                  postFallPush.x,
                  postFallPush.z,
                  PLAYER_SPEC.radiusUnits,
                );
                sim.px = postFallBarrier.x;
                sim.pz = postFallBarrier.z;
              }
            } else {
              sim.py = support.height;
              sim.vy = 0;
              sim.launchVx = 0;
              sim.launchVz = 0;
              sim.launchGravity = 26;
            }

            // Falling into water/lava and touching the arena floor (y <= 0) kills and leaves a floating horizontal corpse
            if (isWaterFloorDeath(sim.py)) {
              soundEngine.playBarrierBump();
              spawnBurst(
                sim.px,
                WATER_SPEC.height,
                sim.pz,
                seaModeRef.current === 'lava' ? 0xf97316 : TEAM_COLORS.left,
              );
              spawnFloatingCorpse(sim.px, sim.pz, sim.facingAngle, TEAM_COLORS.left);
              killPlayer();
            }
          }
        }

        // Vertical support & gravity for Blue opponent (suspend during active dash just like player)
        if (enemyAlive) {
          if (sim.enemyDashTimer > 0) {
            sim.enemyVy = 0;
          } else {
            const enemySupport = getSupportHeightAt(
              sim.enemyX,
              sim.enemyZ,
              sim.enemyY,
              PLAYER_SPEC.radiusUnits,
              allBlocks,
            );
            if (sim.enemyY > enemySupport.height) {
              const isEnemyLaunched =
                Math.hypot(sim.enemyLaunchVx, sim.enemyLaunchVz) > 0.1;
              const eSlip = isEnemyLaunched
                ? {
                    handled: false,
                    x: sim.enemyX,
                    y: sim.enemyY,
                    z: sim.enemyZ,
                    vy: sim.enemyVy,
                  }
                : computeLedgeSlipStep(
                    sim.enemyX,
                    sim.enemyY,
                    sim.enemyZ,
                    sim.enemyVy,
                    dt,
                    PLAYER_SPEC.radiusUnits,
                    allBlocks,
                  );
              if (eSlip.handled) {
                sim.enemyX = eSlip.x;
                sim.enemyY = eSlip.y;
                sim.enemyZ = eSlip.z;
                sim.enemyVy = eSlip.vy;
                const eBarrier = clampToArenaBarrier(
                  sim.enemyX,
                  sim.enemyZ,
                  PLAYER_SPEC.radiusUnits,
                );
                sim.enemyX = eBarrier.x;
                sim.enemyZ = eBarrier.z;
              } else {
                sim.enemyVy -= sim.enemyLaunchGravity * dt;
                sim.enemyY += sim.enemyVy * dt;
                if (sim.enemyY <= enemySupport.height) {
                  sim.enemyY = enemySupport.height;
                  sim.enemyVy = 0;
                  sim.enemyLaunchVx = 0;
                  sim.enemyLaunchVz = 0;
                  sim.enemyLaunchGravity = 26;
                }
                const eFallPush = resolveBlockCollisions(
                  sim.enemyX,
                  sim.enemyZ,
                  PLAYER_SPEC.radiusUnits,
                  allBlocks,
                  sim.enemyY,
                );
                const eFallBarrier = clampToArenaBarrier(
                  eFallPush.x,
                  eFallPush.z,
                  PLAYER_SPEC.radiusUnits,
                );
                sim.enemyX = eFallBarrier.x;
                sim.enemyZ = eFallBarrier.z;
              }
            } else {
              sim.enemyY = enemySupport.height;
              sim.enemyVy = 0;
              sim.enemyLaunchVx = 0;
              sim.enemyLaunchVz = 0;
              sim.enemyLaunchGravity = 26;
            }
            if (isWaterFloorDeath(sim.enemyY)) {
              soundEngine.playBarrierBump();
              spawnBurst(
                sim.enemyX,
                WATER_SPEC.height,
                sim.enemyZ,
                seaModeRef.current === 'lava' ? 0xf97316 : TEAM_COLORS.right,
              );
              spawnFloatingCorpse(sim.enemyX, sim.enemyZ, -Math.PI / 2, TEAM_COLORS.right);
              killEnemy();
            }
          }
        }

        // Advance active crossbow bolts (8 u/s), check character hits, and block on walls/fans AND arena barrier
        for (let i = activeArrows.length - 1; blocksActive && i >= 0; i--) {
          const arrow = activeArrows[i];
          const stepDist = CROSSBOW_SPEC.arrowSpeed * dt;
          const wallHitDist = computeSegmentWallHitDistance(
            arrow.x,
            arrow.z,
            arrow.dirX,
            arrow.dirZ,
            stepDist + 0.3,
            allBlocks,
            arrow.y,
            0.05,
          );
          const barrierHit = computeBarrierHitDistance(
            arrow.x,
            arrow.z,
            arrow.dirX,
            arrow.dirZ,
            stepDist + 0.15,
          );

          let stopDist: number | null = null;
          let stopKind: 'wall' | 'barrier' | null = null;
          if (wallHitDist !== null) {
            stopDist = wallHitDist;
            stopKind = 'wall';
          }
          if (
            barrierHit !== null &&
            (stopDist === null || barrierHit.dist < stopDist)
          ) {
            stopDist = barrierHit.dist;
            stopKind = 'barrier';
          }

          const travelCap =
            stopDist !== null ? Math.min(stepDist, stopDist) : stepDist;
          const nextX = arrow.x + arrow.dirX * travelCap;
          const nextZ = arrow.z + arrow.dirZ * travelCap;

          const hitRadius = PLAYER_SPEC.radiusUnits + CROSSBOW_SPEC.arrowRadius;
          const playerInY =
            playerAlive &&
            sim.py <= arrow.y + 0.25 &&
            sim.py + PLAYER_SPEC.heightUnits >= arrow.y - 0.25;
          const hitPlayer =
            playerInY &&
            distancePointToSegment2D(sim.px, sim.pz, arrow.x, arrow.z, nextX, nextZ) <=
              hitRadius;

          if (hitPlayer) {
            soundEngine.playBarrierBump();
            spawnBurst(sim.px, sim.py, sim.pz, 0x10b981);
            killPlayer();
            built.projectilesGroup.remove(arrow.handle.root);
            arrow.handle.dispose();
            activeArrows.splice(i, 1);
            continue;
          }

          const enemyInY =
            enemyAlive &&
            sim.enemyY <= arrow.y + 0.25 &&
            sim.enemyY + PLAYER_SPEC.heightUnits >= arrow.y - 0.25;
          const hitEnemy =
            enemyInY &&
            distancePointToSegment2D(
              sim.enemyX,
              sim.enemyZ,
              arrow.x,
              arrow.z,
              nextX,
              nextZ,
            ) <= hitRadius;

          if (hitEnemy) {
            soundEngine.playBarrierBump();
            spawnBurst(sim.enemyX, sim.enemyY, sim.enemyZ, TEAM_COLORS.right);
            killEnemy();
            built.projectilesGroup.remove(arrow.handle.root);
            arrow.handle.dispose();
            activeArrows.splice(i, 1);
            continue;
          }

          if (isSelfPlay) {
            let hitSpBot: LiveSelfPlayAgent | null = null;
            for (const bot of [...liveChampions, ...liveChallengers]) {
              if (bot.deathsThisTurn >= maxDeathsRef.current || bot.respawnTimer > 0) continue;
              const botInY =
                bot.y <= arrow.y + 0.25 &&
                bot.y + PLAYER_SPEC.heightUnits >= arrow.y - 0.25;
              if (
                botInY &&
                distancePointToSegment2D(
                  bot.x,
                  bot.z,
                  arrow.x,
                  arrow.z,
                  nextX,
                  nextZ,
                ) <= hitRadius
              ) {
                hitSpBot = bot;
                break;
              }
            }
            if (hitSpBot) {
              soundEngine.playBarrierBump();
              spawnBurst(
                hitSpBot.x,
                hitSpBot.y,
                hitSpBot.z,
                hitSpBot.team === 'left' ? TEAM_COLORS.left : TEAM_COLORS.right,
              );
              hitSpBot.deathsThisTurn++;
              resetLiveAgent(hitSpBot, true);
              syncSelfPlayDeathsToHud();
              built.projectilesGroup.remove(arrow.handle.root);
              arrow.handle.dispose();
              activeArrows.splice(i, 1);
              continue;
            }
          }

          if (stopDist !== null && stopKind !== null) {
            const hx = arrow.x + arrow.dirX * stopDist;
            const hz = arrow.z + arrow.dirZ * stopDist;
            if (stopKind === 'barrier' && barrierHit) {
              sim.barrierFlashes[barrierHit.edge] = 1;
              spawnBurst(hx, arrow.y - 0.25, hz, 0x38bdf8);
            } else {
              spawnBurst(hx, arrow.y - 0.3, hz, 0xa855f7);
            }
            built.projectilesGroup.remove(arrow.handle.root);
            arrow.handle.dispose();
            activeArrows.splice(i, 1);
            continue;
          }

          arrow.x = nextX;
          arrow.z = nextZ;
          arrow.handle.root.position.set(arrow.x, arrow.y, arrow.z);

          if (
            Math.abs(arrow.x) > HALF_TERRAIN_W + 0.2 ||
            Math.abs(arrow.z) > HALF_TERRAIN_L + 0.2
          ) {
            built.projectilesGroup.remove(arrow.handle.root);
            arrow.handle.dispose();
            activeArrows.splice(i, 1);
          }
        }

        // Swept hazard kill check for player character (prevents fast dashes or dt steps skipping thin flames/spikes)
        if (blocksActive && playerAlive && sim.respawnTimer <= 0) {
          const playerHazard = checkSweptHazardHit(
            preStepPx,
            preStepPy,
            preStepPz,
            sim.px,
            sim.py,
            sim.pz,
            PLAYER_SPEC.radiusUnits,
            allBlocks,
            sim.time,
            wasPlayerDashing || sim.dashTimer > 0,
          );
          if (playerHazard.killed) {
            soundEngine.playBarrierBump();
            spawnBurst(playerHazard.hitX, playerHazard.hitY, playerHazard.hitZ, 0xf97316);
            killPlayer();
            sim.hudEmitTimer = 0.1;
          }
        }

        // Swept hazard kill check for right-side opponent character (identical to player)
        if (blocksActive && enemyAlive && sim.enemyRespawnTimer <= 0) {
          const enemyHazard = checkSweptHazardHit(
            preStepEnemyX,
            preStepEnemyY,
            preStepEnemyZ,
            sim.enemyX,
            sim.enemyY,
            sim.enemyZ,
            PLAYER_SPEC.radiusUnits,
            allBlocks,
            sim.time,
            wasEnemyDashing || sim.enemyDashTimer > 0,
          );
          if (enemyHazard.killed) {
            soundEngine.playBarrierBump();
            spawnBurst(enemyHazard.hitX, enemyHazard.hitY, enemyHazard.hitZ, TEAM_COLORS.right);
            killEnemy();
          }
        }

        // Swept hazard kill check, progress & goal detection for Self-Play bots (identical to player/enemy)
        if (isSelfPlay && curSoloPhase === 'move') {
          let anySpHazDeath = false;
          for (const bot of [...liveChampions, ...liveChallengers]) {
            if (bot.deathsThisTurn >= maxDeathsRef.current || bot.respawnTimer > 0) continue;
            const botHaz = checkSweptHazardHit(
              bot.preX,
              bot.preY,
              bot.preZ,
              bot.x,
              bot.y,
              bot.z,
              PLAYER_SPEC.radiusUnits,
              allBlocks,
              sim.time,
              bot.wasDashingThisStep || bot.dashTimer > 0,
            );
            if (botHaz.killed) {
              soundEngine.playBarrierBump();
              spawnBurst(botHaz.hitX, botHaz.hitY + 0.4, botHaz.hitZ, 0xf43f5e);
              bot.deathsThisTurn++;
              resetLiveAgent(bot, true);
              anySpHazDeath = true;
              continue;
            }

            const isLeft = bot.team === 'left';
            const forwardProg = isLeft
              ? Math.max(0, bot.x - PLAYER_SPEC.spawnX)
              : Math.max(0, ENEMY_SPEC.spawnX - bot.x);
            if (forwardProg > bot.maxProgress) {
              bot.maxProgress = forwardProg;
            }

            const targetGoal = isLeft ? GOAL_CUBE_SPEC.right : GOAL_CUBE_SPEC.left;
            if (
              !sim.goalWinReported &&
              didTouchGoalCube(
                bot.x,
                bot.y,
                bot.z,
                PLAYER_SPEC.radiusUnits,
                PLAYER_SPEC.heightUnits,
                targetGoal,
              )
            ) {
              bot.goalReached = true;
              syncLiveAgentTracesToParent();
              sim.goalWinReported = true;
              soundEngine.playSprintToggle(true);
              spawnBurst(
                targetGoal.x,
                5.05,
                targetGoal.z,
                isLeft ? TEAM_COLORS.left : TEAM_COLORS.right,
              );
              onGoalReachedRef.current?.(isLeft ? 'player' : 'ai');
            }
          }
          if (anySpHazDeath) syncSelfPlayDeathsToHud();
          if (subStepIdx === subSteps - 1) {
            syncLiveAgentTracesToParent();
          }
        }
        // Solo, Watch & Multi goal cube touch check during Action Phase
        if ((isSolo || isWatch) && curSoloPhase === 'move' && !sim.goalWinReported) {
          if (
            playerAlive &&
            didTouchGoalCube(
              sim.px,
              sim.py,
              sim.pz,
              PLAYER_SPEC.radiusUnits,
              PLAYER_SPEC.heightUnits,
              GOAL_CUBE_SPEC.right,
            )
          ) {
            sim.goalWinReported = true;
            soundEngine.playSprintToggle(true);
            spawnBurst(GOAL_CUBE_SPEC.right.x, 5.05, GOAL_CUBE_SPEC.right.z, TEAM_COLORS.left);
            onGoalReachedRef.current?.('player');
          } else if (
            enemyAlive &&
            didTouchGoalCube(
              sim.enemyX,
              sim.enemyY,
              sim.enemyZ,
              PLAYER_SPEC.radiusUnits,
              PLAYER_SPEC.heightUnits,
              GOAL_CUBE_SPEC.left,
            )
          ) {
            sim.goalWinReported = true;
            soundEngine.playBarrierBump();
            spawnBurst(GOAL_CUBE_SPEC.left.x, 5.05, GOAL_CUBE_SPEC.left.z, TEAM_COLORS.right);
            onGoalReachedRef.current?.('ai');
          }
        } else if (
          isMulti &&
          curMultiPhase === 'move' &&
          playerAlive &&
          !sim.goalWinReported
        ) {
          const myTeam = localSlotIdRef.current.startsWith('left') ? 'left' : 'right';
          const targetGoal = myTeam === 'left' ? GOAL_CUBE_SPEC.right : GOAL_CUBE_SPEC.left;
          if (
            didTouchGoalCube(
              sim.px,
              sim.py,
              sim.pz,
              PLAYER_SPEC.radiusUnits,
              PLAYER_SPEC.heightUnits,
              targetGoal,
            )
          ) {
            sim.goalWinReported = true;
            soundEngine.playSprintToggle(true);
            spawnBurst(
              targetGoal.x,
              5.05,
              targetGoal.z,
              myTeam === 'left' ? TEAM_COLORS.left : TEAM_COLORS.right,
            );
            onMultiGoalTouchRef.current?.();
          }
        }

        }

        // Throttled local pose sync to Multi WebSocket server
        if (isMulti && curMultiPhase === 'move') {
          sim.poseEmitTimer += frameDt;
          if (sim.poseEmitTimer >= 0.05) {
            sim.poseEmitTimer = 0;
            onLocalPoseSyncRef.current?.({
              x: sim.px,
              y: sim.py,
              z: sim.pz,
              facingAngle: sim.facingAngle,
              sprint: sprintActiveRef.current && !sim.onStickySurface,
              dashActive: sim.dashTimer > 0,
            });
          }
        }
      }

      sim.squashY = THREE.MathUtils.damp(sim.squashY, 1, 14, dt);
      sim.squashXZ = THREE.MathUtils.damp(sim.squashXZ, 1, 14, dt);
      const bob =
        currentSpeed > 0.2 ? Math.abs(Math.sin(sim.walkDist * 4.5)) * 0.06 : 0;

      const activeLocalSlot: PlayerSlotId =
        gameModeRef.current === 'multi' ? localSlotIdRef.current : 'left_0';
      const localChar = built.slotCharacters[activeLocalSlot];
      const localBaseHex = getSlotSpawn(activeLocalSlot).colorHex;

      localChar.rootGroup.position.set(sim.px, sim.py, sim.pz);
      localChar.bodyGroup.position.y = bob;
      localChar.bodyGroup.scale.set(sim.squashXZ, sim.squashY, sim.squashXZ);
      localChar.ringMesh.position.y =
        sim.py < WATER_SPEC.height ? WATER_SPEC.height - sim.py + 0.03 : 0.025;

      const angleDiff =
        ((sim.facingAngle - localChar.bodyGroup.rotation.y + Math.PI * 3) %
          (Math.PI * 2)) -
        Math.PI;
      localChar.bodyGroup.rotation.y += angleDiff * Math.min(1, 14 * dt);

      const isSprinting = sprintActiveRef.current && !sim.onStickySurface;
      const targetHex =
        sim.dashTimer > 0
          ? 0xfca5a5
          : sim.onStickySurface
            ? 0xf59e0b
            : isSprinting
              ? 0xf59e0b
              : localBaseHex;
      localChar.beltMat.color.setHex(
        mixColorWithEmissive(
          targetHex,
          targetHex,
          isSprinting || sim.dashTimer > 0 ? 1.1 : 0.65,
        ),
      );
      localChar.ringMat.color.setHex(targetHex);
      localChar.ringMat.opacity = isSprinting ? 0.95 : 0.8;
      localChar.rootGroup.visible =
        gameModeRef.current !== 'selfplay' && sim.respawnTimer <= 0;

      if (gameModeRef.current === 'multi') {
        for (const c of built.selfPlayCharacters.champions) c.rootGroup.visible = false;
        for (const c of built.selfPlayCharacters.challengers) c.rootGroup.visible = false;
        const allSlots: PlayerSlotId[] =
          teamModeRef.current === '2v2'
            ? ['left_0', 'left_1', 'right_0', 'right_1']
            : ['left_0', 'right_0'];
        const hiddenSlots: PlayerSlotId[] =
          teamModeRef.current === '2v2' ? [] : ['left_1', 'right_1'];
        for (const h of hiddenSlots) {
          built.slotCharacters[h].rootGroup.visible = false;
        }
        const remoteMap = remotePosesPropRef.current?.current ?? {};
        const deathsMap = deathsThisTurnRef.current ?? {};
        for (const slotId of allSlots) {
          if (slotId === activeLocalSlot) continue;
          const char = built.slotCharacters[slotId];
          const isEliminated = (deathsMap[slotId] ?? 0) >= maxDeathsRef.current;
          if (isEliminated) {
            char.rootGroup.visible = false;
            continue;
          }
          const pose = remoteMap[slotId];
          const fallback = getSlotSpawn(slotId);
          const rx = pose ? pose.x : fallback.x;
          const ry = pose ? pose.y : fallback.y;
          const rz = pose ? pose.z : fallback.z;
          const rFacing = pose ? pose.facingAngle : fallback.facing;
          char.rootGroup.visible = true;
          _remotePos.set(rx, ry, rz);
          char.rootGroup.position.lerp(_remotePos, Math.min(1, 18 * dt));
          const rDiff =
            ((rFacing - char.bodyGroup.rotation.y + Math.PI * 3) % (Math.PI * 2)) -
            Math.PI;
          char.bodyGroup.rotation.y += rDiff * Math.min(1, 14 * dt);
          const rBeltHex = pose?.dashActive
            ? 0xfca5a5
            : pose?.sprint
              ? 0xf59e0b
              : fallback.colorHex;
          char.beltMat.color.setHex(
            mixColorWithEmissive(
              rBeltHex,
              rBeltHex,
              pose?.dashActive || pose?.sprint ? 1.0 : 0.65,
            ),
          );
        }
      } else {
        built.slotCharacters.left_1.rootGroup.visible = false;
        built.slotCharacters.right_1.rootGroup.visible = false;
        if (gameModeRef.current === 'selfplay') {
          localChar.rootGroup.visible = false;
          built.enemyGroup.visible = false;

          for (let i = 0; i < 10; i++) {
            const champHandle = built.selfPlayCharacters.champions[i];
            const cBot = liveChampions[i];
            if (cBot.deathsThisTurn >= maxDeathsRef.current || cBot.respawnTimer > 0) {
              champHandle.rootGroup.visible = false;
            } else {
              champHandle.rootGroup.visible = true;
              champHandle.rootGroup.position.set(cBot.x, cBot.y, cBot.z);
              champHandle.bodyGroup.position.y =
                cBot.walkDist > 0 ? Math.abs(Math.sin(cBot.walkDist * 4.5)) * 0.05 : 0;
              champHandle.bodyGroup.rotation.y = cBot.facingAngle;
              champHandle.beltMat.color.setHex(
                cBot.dashTimer > 0 ? 0xfca5a5 : TEAM_COLORS.left,
              );
              champHandle.ringMesh.position.y =
                cBot.y < WATER_SPEC.height ? WATER_SPEC.height - cBot.y + 0.03 : 0.025;
            }

            const chalHandle = built.selfPlayCharacters.challengers[i];
            const rBot = liveChallengers[i];
            if (rBot.deathsThisTurn >= maxDeathsRef.current || rBot.respawnTimer > 0) {
              chalHandle.rootGroup.visible = false;
            } else {
              chalHandle.rootGroup.visible = true;
              chalHandle.rootGroup.position.set(rBot.x, rBot.y, rBot.z);
              chalHandle.bodyGroup.position.y =
                rBot.walkDist > 0 ? Math.abs(Math.sin(rBot.walkDist * 4.5)) * 0.05 : 0;
              chalHandle.bodyGroup.rotation.y = rBot.facingAngle;
              chalHandle.beltMat.color.setHex(
                rBot.dashTimer > 0 ? 0x93c5fd : TEAM_COLORS.right,
              );
              chalHandle.ringMesh.position.y =
                rBot.y < WATER_SPEC.height ? WATER_SPEC.height - rBot.y + 0.03 : 0.025;
            }
          }
        } else {
          for (const c of built.selfPlayCharacters.champions) c.rootGroup.visible = false;
          for (const c of built.selfPlayCharacters.challengers) c.rootGroup.visible = false;
          built.enemyGroup.visible = sim.enemyRespawnTimer <= 0;
          built.enemyGroup.position.set(sim.enemyX, sim.enemyY, sim.enemyZ);
          const enemyAngleDiff =
            ((sim.enemyFacingAngle - built.enemyBodyGroup.rotation.y + Math.PI * 3) %
              (Math.PI * 2)) -
            Math.PI;
          built.enemyBodyGroup.rotation.y += enemyAngleDiff * Math.min(1, 14 * dt);
          built.enemyBodyGroup.position.y =
            sim.enemyWalkDist > 0 ? Math.abs(Math.sin(sim.enemyWalkDist * 4.5)) * 0.05 : 0;
        }
      }

      // Dash aim preview (touch drag OR PC left-click hold)
      const touchAim = dashAimRef.current;
      const aimActive = touchAim.active || mouseDashHeld;
      const aimX = mouseDashHeld ? mouseDashDir.x : touchAim.x;
      const aimZ = mouseDashHeld ? mouseDashDir.z : touchAim.z;
      if (
        aimActive &&
        sim.respawnTimer <= 0 &&
        sim.dashCooldown <= 0.01 &&
        !pausedRef.current &&
        buildKind === null &&
        isGroundedForDash(sim.px, sim.py, sim.pz, PLAYER_SPEC.radiusUnits, allBlocks, sim.vy)
      ) {
        const previewEnd = computeDashEndPosition(
          sim.px,
          sim.pz,
          aimX,
          aimZ,
          MOVEMENT_SPEC.dashDistance,
          sim.py,
          allBlocks,
        );
        const travel = Math.max(0.2, previewEnd.traveledDistance);
        const previewY = Math.max(sim.py, WATER_SPEC.height) + 0.05;
        built.dashPreviewGroup.visible = true;
        built.dashPreviewBeam.position.set(sim.px, previewY, sim.pz);
        built.dashPreviewBeam.rotation.set(0, Math.atan2(aimX, aimZ), 0);
        built.dashPreviewBeam.scale.set(1, 1, travel);
        built.dashPreviewTarget.position.set(previewEnd.endX, previewY + 0.005, previewEnd.endZ);
      } else {
        built.dashPreviewGroup.visible = false;
      }

      for (let ei = 0; ei < BARRIER_EDGES.length; ei++) {
        const edge = BARRIER_EDGES[ei];
        const mesh = built.barrierFlashMeshes[edge];
        const v = sim.barrierFlashes[edge];
        if (v > 0.01) {
          sim.barrierFlashes[edge] = Math.max(0, v - dt * 3.5);
          mesh.visible = true;
          (mesh.material as THREE.MeshBasicMaterial).opacity =
            sim.barrierFlashes[edge] * 0.45;
        } else {
          mesh.visible = false;
        }
      }

      if (hasActiveParticles && !fullyPausedStatic) {
        let stillActive = false;
        for (let i = 0; i < particlePool.length; i++) {
          const p = particlePool[i];
          if (!p.active) {
            _dummyScale.set(0, 0, 0);
            _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
            built.particleMesh.setMatrixAt(i, _dummyMat);
            continue;
          }
          p.age += dt;
          if (p.age >= p.life) {
            p.active = false;
            _dummyScale.set(0, 0, 0);
            _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
            built.particleMesh.setMatrixAt(i, _dummyMat);
            continue;
          }
          stillActive = true;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.vy -= 4.5 * dt;
          const s = p.scale * (1 - p.age / p.life);
          _dummyPos.set(p.x, p.y, p.z);
          _dummyScale.set(s, s, s);
          _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
          built.particleMesh.setMatrixAt(i, _dummyMat);
        }
        built.particleMesh.instanceMatrix.needsUpdate = true;
        hasActiveParticles = stillActive;
        built.particleMesh.visible = stillActive;
      }

      // Camera: Main menu scenic overview, Watch mode full-arena / bot-tracking, Bird's-Eye during construction, 45° Follow Camera otherwise
      const camOffsets = getCameraOffsets(cameraDistanceRef.current);
      const isBuildMode = buildKind !== null;
      const isMenuMode = menuActiveRef.current;
      const watchTarget = watchCameraTargetRef.current;
      const isWatchOverview = isWatch && watchTarget === 'overview';
      const selfPlayFocusBot =
        gameModeRef.current === 'selfplay' && !isWatchOverview
          ? watchTarget === 'right'
            ? liveChallengers.reduce(
                (best, cur) =>
                  cur.deathsThisTurn < maxDeathsRef.current &&
                  (best === null || cur.x < best.x)
                    ? cur
                    : best,
                null as LiveSelfPlayAgent | null,
              ) ?? liveChallengers[0]
            : liveChampions.reduce(
                (best, cur) =>
                  cur.deathsThisTurn < maxDeathsRef.current &&
                  (best === null || cur.x > best.x)
                    ? cur
                    : best,
                null as LiveSelfPlayAgent | null,
              ) ?? liveChampions[0]
          : null;
      const targetLookX = isMenuMode
        ? Math.sin(menuCamPhase * 0.22) * 5.5
        : isBuildMode
          ? buildCursor.x
          : isWatchOverview
            ? 0
            : selfPlayFocusBot
              ? selfPlayFocusBot.x
              : isWatch && watchTarget === 'right'
                ? sim.enemyX
                : sim.px;
      const targetLookY = isMenuMode
        ? 3.2
        : isBuildMode
          ? 4.0
          : isWatchOverview
            ? 3.4
            : selfPlayFocusBot
              ? selfPlayFocusBot.y + 0.4
              : isWatch && watchTarget === 'right'
                ? sim.enemyY + 0.4
                : sim.py + 0.4;
      const targetLookZ = isMenuMode
        ? Math.cos(menuCamPhase * 0.16) * 2.5
        : isBuildMode
          ? buildCursor.z
          : isWatchOverview
            ? 0
            : selfPlayFocusBot
              ? selfPlayFocusBot.z
              : isWatch && watchTarget === 'right'
                ? sim.enemyZ
                : sim.pz;
      const targetOffY = isMenuMode
        ? 18.5
        : isBuildMode
          ? Math.max(26, camOffsets.distance * 1.18)
          : isWatchOverview
            ? Math.max(21, camOffsets.distance * 1.1)
            : camOffsets.offsetY;
      const targetOffZ = isMenuMode
        ? 23.0
        : isBuildMode
          ? 1.8
          : isWatchOverview
            ? Math.max(22, camOffsets.distance * 1.12)
            : camOffsets.offsetZ;

      const dampFactor = fullyPausedStatic ? 1 : 1 - Math.exp(-10 * dt);
      sim.lookX += (targetLookX - sim.lookX) * dampFactor;
      sim.lookY += (targetLookY - sim.lookY) * dampFactor;
      sim.lookZ += (targetLookZ - sim.lookZ) * dampFactor;
      sim.camOffY += (targetOffY - sim.camOffY) * dampFactor;
      sim.camOffZ += (targetOffZ - sim.camOffZ) * dampFactor;

      _camTarget.set(sim.lookX, sim.lookY, sim.lookZ);
      _camDesired.set(
        sim.lookX,
        sim.lookY + sim.camOffY,
        sim.lookZ + sim.camOffZ,
      );

      sim.camX = _camDesired.x;
      sim.camY = _camDesired.y;
      sim.camZ = _camDesired.z;

      camera.position.set(sim.camX, sim.camY, sim.camZ);
      camera.lookAt(_camTarget);

      sim.hudEmitTimer += dt;
      if (
        (sim.dashCooldown > 0 || lastEmittedDashActive) &&
        (sim.hudEmitTimer >= 0.1 || sim.dashCooldown <= 0)
      ) {
        sim.hudEmitTimer = 0;
        lastEmittedDashActive = sim.dashCooldown > 0;
        onDashCooldownRef.current({
          ratio: sim.dashCooldown / MOVEMENT_SPEC.dashCooldown,
          remainingSec: sim.dashCooldown,
        });
      }

      renderer.render(scene, camera);

      if (!firstFrameSignaled) {
        firstFrameSignaled = true;
        onSceneReadyRef.current?.();
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('touchstart', onCanvasTouchStart);
      renderer.domElement.removeEventListener('mousedown', onCanvasMouseDown);
      renderer.domElement.removeEventListener('contextmenu', onCanvasContextMenu);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('blur', onMouseBlur);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      if (ghostHandles) {
        ghostHandles.dispose();
      }
      placedBlocks.forEach((p) => p.handles.dispose());
      activeArrows.forEach((a) => a.handle.dispose());
      floatingCorpses.forEach((c) => c.handle.dispose());

      built.disposables.geometries.forEach((g) => g.dispose());
      built.disposables.materials.forEach((m) => m.dispose());
      built.disposables.textures.forEach((t) => t.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [dashAimRef, joystickVectorRef, keyboardVectorRef]);

  return <div ref={mountRef} className="w-full h-full relative" />;
};
