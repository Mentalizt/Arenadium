import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionControls, DashAimState } from './components/ActionControls';
import {
  ArenaViewport,
  DashCommand,
  DashCooldownState,
  type LiveSelfPlayAgentTrace,
} from './components/ArenaViewport';
import { BuildModal } from './components/BuildModal';
import { LoadingScreen } from './components/LoadingScreen';
import { MainMenu } from './components/MainMenu';
import { MultiModal } from './components/MultiModal';
import { RlTrainingPanel } from './components/RlTrainingPanel';
import { SoloDraftModal } from './components/SoloDraftModal';
import { VirtualJoystick } from './components/VirtualJoystick';
import {
  ARENA_BLOCKS,
  ArenaBlock,
  BUILDABLE_CATALOG,
  BlockRotationDeg,
  BuildableBlockKind,
  CAMERA_SPEC,
} from './game/arenaPhysics';
import { getBlockThumbnails, preloadBlockThumbnails } from './game/blockMeshes';
import {
  type RlPolicy,
  type RlTrainingState,
  createInitialRlTrainingState,
  sanitizeRlTrainingState,
} from './game/rlPolicy';
import {
  TRAINING_ROUND_DURATION_SEC,
  recordLiveTrainingOutcome,
  trainRlStep,
} from './game/rlTrainer';
import {
  DEFAULT_MATCH_SETTINGS,
  DraftActor,
  DraftCardState,
  GameMode,
  MatchSettings,
  SOLO_MATCH_SPEC,
  SoloPhase,
  TeamMode,
  generateDraftPool,
  pickAiDraftCardForTeam,
} from './game/soloMatch';
import {
  PlayerPoseSnapshot,
  PlayerSlotId,
  PublicMultiRoomView,
} from './server/multiRooms';
import { SeaMode } from './game/seaSystem';
import { soundEngine } from './game/soundEffects';

type AppScreen = 'loading' | 'title' | 'playing';

const CAMERA_DIST_STORAGE_KEY = 'arenadium_cam_dist_v2';
const SEA_MODE_STORAGE_KEY = 'arenadium_sea_mode_v1';
const RENDER_SCALE_STORAGE_KEY = 'arenadium_render_scale_v1';
const TARGET_FPS_STORAGE_KEY = 'arenadium_target_fps_v1';
const RL_BRAIN_STORAGE_KEY = 'arenadium_rl_v3_state';
const USE_TRAINED_BOT_STORAGE_KEY = 'arenadium_use_trained_bot_v1';

export type RenderScaleOption = 0.5 | 1 | 1.5 | 2;
const RENDER_SCALE_OPTIONS: readonly RenderScaleOption[] = [0.5, 1, 1.5, 2];

function loadInitialRenderScale(): RenderScaleOption {
  try {
    const raw = window.localStorage.getItem(RENDER_SCALE_STORAGE_KEY);
    if (raw === '0.5' || raw === '1' || raw === '1.5' || raw === '2') {
      return Number(raw) as RenderScaleOption;
    }
  } catch {
    // Ignore storage unavailability
  }
  return 1;
}

function loadInitialTargetFps(): 30 | 60 {
  try {
    const raw = window.localStorage.getItem(TARGET_FPS_STORAGE_KEY);
    if (raw === '30' || raw === '60') return Number(raw) as 30 | 60;
  } catch {
    // Ignore storage unavailability
  }
  return 60;
}

function loadInitialSeaMode(): SeaMode {
  try {
    const raw = window.localStorage.getItem(SEA_MODE_STORAGE_KEY);
    if (raw === 'lava' || raw === 'water') return raw;
  } catch {
    // Ignore storage unavailability
  }
  return 'water';
}

function loadInitialCameraDistance(): number {
  try {
    const raw = window.localStorage.getItem(CAMERA_DIST_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Math.round(Number(raw));
      if (
        Number.isFinite(parsed) &&
        parsed >= CAMERA_SPEC.minDistance &&
        parsed <= CAMERA_SPEC.maxDistance
      ) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage unavailability
  }
  return CAMERA_SPEC.defaultDistance;
}

function loadInitialRlState(): RlTrainingState {
  try {
    const raw = window.localStorage.getItem(RL_BRAIN_STORAGE_KEY);
    if (raw) {
      return sanitizeRlTrainingState(JSON.parse(raw));
    }
  } catch {
    // Ignore storage unavailability
  }
  return createInitialRlTrainingState();
}

function loadInitialUseTrainedInMatches(): boolean {
  try {
    const raw = window.localStorage.getItem(USE_TRAINED_BOT_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // Ignore storage unavailability
  }
  return true;
}

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('loading');
  const [sceneReady, setSceneReady] = useState(false);
  const [thumbsProgress, setThumbsProgress] = useState(0);
  const [thumbsReady, setThumbsReady] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [multiModalOpen, setMultiModalOpen] = useState(false);
  const [buildModalOpen, setBuildModalOpen] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>('test');
  const [matchSettings, setMatchSettings] = useState<MatchSettings>(() => ({
    ...DEFAULT_MATCH_SETTINGS,
  }));
  const [soloPhase, setSoloPhase] = useState<SoloPhase>('draft');
  const [soloRound, setSoloRound] = useState(1);
  const [roundStarter, setRoundStarter] = useState<DraftActor>('player');
  const [draftCards, setDraftCards] = useState<DraftCardState[]>([]);
  const [draftTurn, setDraftTurn] = useState<DraftActor>('player');
  const [draftTimeLeft, setDraftTimeLeft] = useState<number>(
    DEFAULT_MATCH_SETTINGS.draftPickSec,
  );
  const [playerDraftSlots, setPlayerDraftSlots] = useState<
    Array<{ kind: BuildableBlockKind; placed: boolean }>
  >([]);
  const [activePlacementSlot, setActivePlacementSlot] = useState<number | null>(null);
  const [soloPlacementSkipped, setSoloPlacementSkipped] = useState(false);
  const [leftMoveSkipped, setLeftMoveSkipped] = useState(false);
  const [rightMoveSkipped, setRightMoveSkipped] = useState(false);
  const [aiDraftKinds, setAiDraftKinds] = useState<BuildableBlockKind[]>([]);
  const [aiPlacedCount, setAiPlacedCount] = useState(0);
  const [aiPlacementCmd, setAiPlacementCmd] = useState<{
    seq: number;
    kind: BuildableBlockKind;
  } | null>(null);
  const [leftAiPlacedCount, setLeftAiPlacedCount] = useState(0);
  const [leftAiPlacementCmd, setLeftAiPlacementCmd] = useState<{
    seq: number;
    kind: BuildableBlockKind;
  } | null>(null);
  const [watchCameraTarget, setWatchCameraTarget] = useState<
    'overview' | 'left' | 'right'
  >('overview');
  const [phaseTimeLeft, setPhaseTimeLeft] = useState<number>(
    DEFAULT_MATCH_SETTINGS.turnDurationSec,
  );
  const [playerScore, setPlayerScore] = useState(0);
  const [aiScore, setAiScore] = useState(0);
  const [playerDeathsInTurn, setPlayerDeathsInTurn] = useState(0);
  const [aiDeathsInTurn, setAiDeathsInTurn] = useState(0);
  const [restoreRoundSeq, setRestoreRoundSeq] = useState(0);
  const [soloWinner, setSoloWinner] = useState<'player' | 'ai' | null>(null);

  // Multiplayer WebSocket state
  const [wsConnected, setWsConnected] = useState(false);
  const [wsClientId, setWsClientId] = useState<string | null>(null);
  const [multiRoom, setMultiRoom] = useState<PublicMultiRoomView | null>(null);
  const [multiError, setMultiError] = useState<string | null>(null);
  const [multiActiveSlot, setMultiActiveSlot] = useState<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const remotePosesRef = useRef<Record<string, PlayerPoseSnapshot>>({});
  const lastMultiResetSeqRef = useRef<number>(0);

  const [selectedBuildKind, setSelectedBuildKind] = useState<BuildableBlockKind | null>(
    null,
  );
  const [buildRotationDeg, setBuildRotationDeg] = useState<BlockRotationDeg>(0);
  const [canPlaceBlock, setCanPlaceBlock] = useState(true);
  const [confirmBuildSeq, setConfirmBuildSeq] = useState(0);
  const [cameraDistance, setCameraDistance] = useState<number>(loadInitialCameraDistance);
  const [seaMode, setSeaMode] = useState<SeaMode>(loadInitialSeaMode);
  const [renderScale, setRenderScale] = useState<RenderScaleOption>(loadInitialRenderScale);
  const [targetFps, setTargetFps] = useState<30 | 60>(loadInitialTargetFps);

  const [sprintHeld, setSprintHeld] = useState(false);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rlState, setRlState] = useState<RlTrainingState>(loadInitialRlState);
  const rlStateRef = useRef<RlTrainingState>(rlState);
  rlStateRef.current = rlState;
  const liveAgentTracesRef = useRef<LiveSelfPlayAgentTrace[]>([]);
  const [useTrainedInMatches, setUseTrainedInMatches] = useState<boolean>(
    loadInitialUseTrainedInMatches,
  );
  const [isAutoTraining, setIsAutoTraining] = useState(false);
  const [isTrainingBatchBusy, setIsTrainingBatchBusy] = useState(false);

  const [dashCommand, setDashCommand] = useState<DashCommand>({
    seq: 0,
    direction: null,
  });
  const [resetSeq, setResetSeq] = useState(0);
  const [clearSeq, setClearSeq] = useState(0);
  const [dashCooldown, setDashCooldown] = useState<DashCooldownState>({
    ratio: 0,
    remainingSec: 0,
  });

  const joystickVectorRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const keyboardVectorRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const dashAimRef = useRef<DashAimState>({ active: false, x: 0, z: 0 });
  const arenaBlocksRef = useRef<ArenaBlock[]>([...ARENA_BLOCKS]);
  const [keyboardVisual, setKeyboardVisual] = useState<{ x: number; z: number }>({
    x: 0,
    z: 0,
  });
  const keysPressedRef = useRef<Set<string>>(new Set());

  const isPaused =
    settingsOpen ||
    (gameMode === 'test' && buildModalOpen) ||
    ((gameMode === 'solo' || gameMode === 'watch') &&
      (soloPhase === 'draft' || soloPhase === 'gameover')) ||
    (gameMode === 'multi' &&
      (!multiRoom ||
        multiRoom.phase === 'lobby' ||
        multiRoom.phase === 'draft' ||
        multiRoom.phase === 'gameover'));
  const isMenuOrLoading = screen !== 'playing';

  // Startup preloader: fonts + all 14 3D block thumbnails + first WebGL stadium frame
  useEffect(() => {
    let cancelled = false;

    const loadFonts =
      typeof document !== 'undefined' && document.fonts?.ready
        ? document.fonts.ready.catch(() => undefined)
        : Promise.resolve();
    loadFonts.then(() => {
      if (!cancelled) setFontsReady(true);
    });

    preloadBlockThumbnails((loaded, total) => {
      if (!cancelled && total > 0) {
        setThumbsProgress(loaded / total);
      }
    }).then(() => {
      if (!cancelled) {
        setThumbsProgress(1);
        setThumbsReady(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Sync persisted RlTrainingState with server (/api/rl-brain -> data/rl-brain.json)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/rl-brain')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload || !payload.state) return;
        const serverState = sanitizeRlTrainingState(payload.state);
        const localState = rlStateRef.current;
        if (serverState.totalMatches >= localState.totalMatches) {
          setRlState(serverState);
          try {
            window.localStorage.setItem(
              RL_BRAIN_STORAGE_KEY,
              JSON.stringify(serverState),
            );
          } catch {
            // Ignore storage errors
          }
        } else {
          void fetch('/api/rl-brain', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: localState }),
          }).catch(() => {});
        }
      })
      .catch(() => {
        // Fallback to local state silently if server unreachable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const persistRlState = useCallback((nextState: RlTrainingState) => {
    const clean = sanitizeRlTrainingState(nextState);
    rlStateRef.current = clean;
    setRlState(clean);
    try {
      window.localStorage.setItem(RL_BRAIN_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage errors
    }
    void fetch('/api/rl-brain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: clean }),
    }).catch(() => {});
  }, []);

  const batchTrainingCancelRef = useRef(0);
  useEffect(() => {
    return () => {
      batchTrainingCancelRef.current += 1;
    };
  }, []);

  const handleTrainBatch = useCallback(
    (count: number) => {
      if (isTrainingBatchBusy || isAutoTraining) return;
      const runId = ++batchTrainingCancelRef.current;
      setIsTrainingBatchBusy(true);
      let remaining = Math.max(1, Math.round(count));

      const stepChunk = () => {
        if (batchTrainingCancelRef.current !== runId || remaining <= 0) {
          setIsTrainingBatchBusy(false);
          return;
        }
        const next = trainRlStep(rlStateRef.current);
        remaining -= 1;
        if (remaining === 0 || remaining % 4 === 0) {
          persistRlState(next);
        } else {
          const clean = sanitizeRlTrainingState(next);
          rlStateRef.current = clean;
          setRlState(clean);
        }
        if (remaining > 0) {
          window.setTimeout(stepChunk, 16);
        } else {
          setIsTrainingBatchBusy(false);
        }
      };

      window.setTimeout(stepChunk, 16);
    },
    [isAutoTraining, isTrainingBatchBusy, persistRlState],
  );

  const handleResetBrain = useCallback(() => {
    batchTrainingCancelRef.current += 1;
    setIsTrainingBatchBusy(false);
    setIsAutoTraining(false);
    const fresh = createInitialRlTrainingState();
    rlStateRef.current = fresh;
    setRlState(fresh);
    try {
      window.localStorage.setItem(RL_BRAIN_STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // Ignore storage errors
    }
    void fetch('/api/rl-brain/reset', { method: 'POST' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.state) {
          const clean = sanitizeRlTrainingState(payload.state);
          rlStateRef.current = clean;
          setRlState(clean);
        }
      })
      .catch(() => {});
  }, []);

  const handleToggleUseTrainedInMatches = useCallback(() => {
    setUseTrainedInMatches((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(USE_TRAINED_BOT_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!isAutoTraining || screen !== 'playing' || gameMode !== 'selfplay' || settingsOpen) {
      return;
    }
    let cancelled = false;
    let timerId = 0;
    const stepAuto = () => {
      if (cancelled) return;
      const next = trainRlStep(rlStateRef.current);
      persistRlState(next);
      if (!cancelled) {
        timerId = window.setTimeout(stepAuto, 60);
      }
    };
    timerId = window.setTimeout(stepAuto, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [gameMode, isAutoTraining, persistRlState, screen, settingsOpen]);

  const activeLeftRlPolicy = useMemo<RlPolicy | null>(() => {
    if (gameMode === 'selfplay') return rlState.champion;
    if (gameMode === 'watch' && useTrainedInMatches && rlState.totalMatches > 0) {
      return { ...rlState.champion, epsilon: 0 };
    }
    return null;
  }, [gameMode, rlState.champion, rlState.totalMatches, useTrainedInMatches]);

  const activeRightRlPolicy = useMemo<RlPolicy | null>(() => {
    if (gameMode === 'selfplay') return rlState.challenger;
    if (
      (gameMode === 'solo' || gameMode === 'watch') &&
      useTrainedInMatches &&
      rlState.totalMatches > 0
    ) {
      return { ...rlState.champion, epsilon: 0 };
    }
    return null;
  }, [
    gameMode,
    rlState.challenger,
    rlState.champion,
    rlState.totalMatches,
    useTrainedInMatches,
  ]);

  const loadingProgress =
    (fontsReady ? 15 : 5) +
    Math.round(thumbsProgress * 55) +
    (sceneReady ? 30 : 0);
  const loadingStatusLabel = !sceneReady
    ? 'Preparing 3D arena...'
    : !thumbsReady
      ? 'Loading block models...'
      : !fontsReady
        ? 'Loading fonts...'
        : 'Ready';

  const beginSoloDraft = useCallback(
    (roundNum: number, starter: DraftActor) => {
      const pool = generateDraftPool(Math.random);
      setSoloRound(roundNum);
      setRoundStarter(starter);
      setDraftCards(pool.map((entry) => ({ entry, pickedBy: null })));
      setDraftTurn(starter);
      setDraftTimeLeft(matchSettings.draftPickSec);
      setPlayerDraftSlots([]);
      setActivePlacementSlot(null);
      setSoloPlacementSkipped(false);
      setLeftMoveSkipped(false);
      setRightMoveSkipped(false);
      setAiDraftKinds([]);
      setAiPlacedCount(0);
      setAiPlacementCmd(null);
      setLeftAiPlacedCount(0);
      setLeftAiPlacementCmd(null);
      setPlayerDeathsInTurn(0);
      setAiDeathsInTurn(0);
      setSelectedBuildKind(null);
      setSoloPhase('draft');
    },
    [matchSettings.draftPickSec],
  );

  const handleStartSolo = useCallback(() => {
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setBuildModalOpen(false);
    setMultiModalOpen(false);
    setSettingsOpen(false);
    setSoloWinner(null);
    setPlayerScore(0);
    setAiScore(0);
    arenaBlocksRef.current = [...ARENA_BLOCKS];
    setClearSeq((n) => n + 1);
    setGameMode('solo');
    const firstStarter: DraftActor = Math.random() < 0.5 ? 'player' : 'ai';
    beginSoloDraft(1, firstStarter);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setScreen('playing');
  }, [beginSoloDraft]);

  const handleStartWatch = useCallback(() => {
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setBuildModalOpen(false);
    setMultiModalOpen(false);
    setSettingsOpen(false);
    setIsAutoTraining(false);
    setSoloWinner(null);
    setPlayerScore(0);
    setAiScore(0);
    setWatchCameraTarget('overview');
    arenaBlocksRef.current = [...ARENA_BLOCKS];
    setClearSeq((n) => n + 1);
    setGameMode('watch');
    const firstStarter: DraftActor = Math.random() < 0.5 ? 'player' : 'ai';
    beginSoloDraft(1, firstStarter);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setScreen('playing');
  }, [beginSoloDraft]);

  const handleStartSelfPlay = useCallback(() => {
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setBuildModalOpen(false);
    setMultiModalOpen(false);
    setSettingsOpen(false);
    setSoloWinner(null);
    setPlayerScore(0);
    setAiScore(0);
    setWatchCameraTarget('overview');
    arenaBlocksRef.current = [...ARENA_BLOCKS];
    setClearSeq((n) => n + 1);
    setGameMode('selfplay');
    setPhaseTimeLeft(TRAINING_ROUND_DURATION_SEC);
    const firstStarter: DraftActor = Math.random() < 0.5 ? 'player' : 'ai';
    beginSoloDraft(1, firstStarter);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setScreen('playing');
  }, [beginSoloDraft]);

  const sendWsMessage = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const wantsWsConnection =
    multiModalOpen || gameMode === 'multi' || multiRoom !== null;

  useEffect(() => {
    if (!wantsWsConnection) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) {
          setWsConnected(true);
        }
      };

      ws.onmessage = (evt) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(String(evt.data));
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'welcome') {
            setWsClientId(String(msg.clientId ?? ''));
          } else if (msg.type === 'joined' || msg.type === 'room_state') {
            if (msg.clientId) setWsClientId(String(msg.clientId));
            const roomView = msg.room as PublicMultiRoomView;
            setMultiRoom(roomView);
            setMultiError(null);
          } else if (msg.type === 'left') {
            setMultiRoom(null);
            setMultiActiveSlot(null);
            setSelectedBuildKind(null);
          } else if (msg.type === 'player_pose' && typeof msg.slotId === 'string') {
            remotePosesRef.current[msg.slotId] = {
              x: Number(msg.x ?? 0),
              y: Number(msg.y ?? 4),
              z: Number(msg.z ?? 0),
              facingAngle: Number(msg.facingAngle ?? 0),
              sprint: Boolean(msg.sprint),
              dashActive: Boolean(msg.dashActive),
            };
          } else if (msg.type === 'error' && typeof msg.error === 'string') {
            setMultiError(msg.error);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setWsConnected(false);
        wsRef.current = null;
        reconnectTimer = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        // Closed handler triggers reconnect silently
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [wantsWsConnection]);

  // Synchronize Multi room state transitions with screen, build cursor & resets
  const myMultiPlayer =
    multiRoom?.players.find((p) => p.clientId === wsClientId) ?? null;
  const myMultiSlotId: PlayerSlotId = myMultiPlayer?.slotId ?? 'left_0';

  useEffect(() => {
    if (!multiRoom) return;

    if (multiRoom.phase === 'lobby') {
      setSelectedBuildKind(null);
      setMultiActiveSlot(null);
      if (gameMode === 'multi' && screen === 'playing') {
        setScreen('title');
        setMultiModalOpen(true);
      }
      return;
    }

    // Active match phases: enter playing viewport automatically
    setGameMode('multi');
    setMultiModalOpen(false);
    setBuildModalOpen(false);
    if (screen !== 'playing') {
      setScreen('playing');
    }

    if (multiRoom.resetSeq !== lastMultiResetSeqRef.current) {
      lastMultiResetSeqRef.current = multiRoom.resetSeq;
      remotePosesRef.current = {};
      setMultiActiveSlot(null);
      setSelectedBuildKind(null);
      setResetSeq((n) => n + 1);
    }

    if (multiRoom.phase === 'placement') {
      const mySlots = multiRoom.playerSlots[myMultiSlotId] ?? [];
      const skipped = multiRoom.placementSkippedSlots.includes(myMultiSlotId);
      if (skipped) {
        setSelectedBuildKind(null);
        setMultiActiveSlot(null);
      } else {
        const curSlot =
          multiActiveSlot !== null &&
          multiActiveSlot < mySlots.length &&
          !mySlots[multiActiveSlot].placed
            ? multiActiveSlot
            : mySlots.findIndex((s) => !s.placed);
        if (curSlot >= 0) {
          if (multiActiveSlot !== curSlot) {
            setMultiActiveSlot(curSlot);
            setSelectedBuildKind(mySlots[curSlot].kind);
            setBuildRotationDeg(0);
            setCanPlaceBlock(true);
          }
        } else {
          if (multiActiveSlot !== null) setMultiActiveSlot(null);
          if (selectedBuildKind !== null) setSelectedBuildKind(null);
        }
      }
    } else if (selectedBuildKind !== null) {
      setSelectedBuildKind(null);
      setMultiActiveSlot(null);
    }
  }, [
    gameMode,
    multiActiveSlot,
    multiRoom,
    myMultiSlotId,
    screen,
    selectedBuildKind,
  ]);

  useEffect(() => {
    if (screen !== 'loading') return;
    if (fontsReady && thumbsReady && sceneReady) {
      const autostartParam =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('autostart')
          : null;
      const timer = window.setTimeout(() => {
        if (autostartParam === 'solo') {
          handleStartSolo();
        } else if (autostartParam === 'watch') {
          handleStartWatch();
        } else if (autostartParam === 'selfplay') {
          handleStartSelfPlay();
        } else if (autostartParam === '1') {
          setGameMode('test');
          setScreen('playing');
        } else {
          setScreen('title');
        }
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [
    fontsReady,
    handleStartSelfPlay,
    handleStartSolo,
    handleStartWatch,
    sceneReady,
    screen,
    thumbsReady,
  ]);

  useEffect(() => {
    if (screen === 'loading') {
      document.body.dataset.state = 'loading';
    } else if (screen === 'title') {
      document.body.dataset.state =
        settingsOpen || multiModalOpen ? 'paused' : 'title';
    } else if (
      ((gameMode === 'solo' || gameMode === 'watch') && soloPhase === 'gameover') ||
      (gameMode === 'multi' && multiRoom?.phase === 'gameover')
    ) {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = isPaused ? 'paused' : 'playing';
    }
  }, [
    gameMode,
    isPaused,
    multiModalOpen,
    multiRoom?.phase,
    screen,
    settingsOpen,
    soloPhase,
  ]);

  // Track fullscreen state cleanly without forcing landscape orientation
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    onFsChange();
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  // Keep mobile screen awake while the game tab is open and visible via Screen Wake Lock API
  useEffect(() => {
    type WakeLockSentinelLike = {
      released?: boolean;
      release: () => Promise<void>;
      addEventListener?: (type: 'release', listener: () => void) => void;
      removeEventListener?: (type: 'release', listener: () => void) => void;
    };
    type NavigatorWithWakeLock = Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<WakeLockSentinelLike>;
      };
    };

    const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithWakeLock) : null;
    if (!nav?.wakeLock || typeof nav.wakeLock.request !== 'function') {
      return;
    }

    let disposed = false;
    let requestInFlight = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const handleRelease = () => {
      sentinel = null;
    };

    const requestWakeLock = async () => {
      if (disposed || requestInFlight) return;
      if (document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;

      requestInFlight = true;
      try {
        const nextSentinel = await nav.wakeLock!.request('screen');
        if (disposed || document.visibilityState !== 'visible') {
          await nextSentinel.release().catch(() => {});
          return;
        }
        sentinel = nextSentinel;
        sentinel.addEventListener?.('release', handleRelease);
      } catch {
        // Ignore if blocked by battery saver, iframe policy, or missing gesture
      } finally {
        requestInFlight = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      } else if (sentinel) {
        sentinel.removeEventListener?.('release', handleRelease);
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };

    const handleUserGesture = () => {
      if (!sentinel || sentinel.released) {
        void requestWakeLock();
      }
    };

    void requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pointerdown', handleUserGesture, { passive: true });
    window.addEventListener('keydown', handleUserGesture, { passive: true });

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointerdown', handleUserGesture);
      window.removeEventListener('keydown', handleUserGesture);
      if (sentinel) {
        sentinel.removeEventListener?.('release', handleRelease);
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, []);

  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen restriction inside embedded iframes
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore
    }
  }, []);

  const triggerDash = useCallback(
    (direction: { x: number; z: number } | null = null) => {
      setDashCommand((prev) => ({ seq: prev.seq + 1, direction }));
    },
    [],
  );

  const handleDashAimChange = useCallback((aim: DashAimState) => {
    dashAimRef.current = aim;
  }, []);

  const handleSprintHoldChange = useCallback((held: boolean) => {
    setSprintHeld((prev) => {
      if (prev !== held && held) {
        soundEngine.playSprintToggle(true);
      }
      return held;
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleCameraDistanceChange = useCallback((nextVal: number) => {
    const clamped = Math.round(
      Math.max(CAMERA_SPEC.minDistance, Math.min(CAMERA_SPEC.maxDistance, nextVal)),
    );
    setCameraDistance(clamped);
    try {
      window.localStorage.setItem(CAMERA_DIST_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage unavailability
    }
  }, []);

  const toggleSeaMode = useCallback(() => {
    setSeaMode((prev) => {
      const next: SeaMode = prev === 'water' ? 'lava' : 'water';
      try {
        window.localStorage.setItem(SEA_MODE_STORAGE_KEY, next);
      } catch {
        // Ignore storage unavailability
      }
      return next;
    });
  }, []);

  const handleStartTest = useCallback(() => {
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setSelectedBuildKind(null);
    setBuildModalOpen(false);
    setMultiModalOpen(false);
    setSettingsOpen(false);
    setSoloWinner(null);
    setGameMode('test');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setScreen('playing');
  }, []);

  const handleRenderScaleChange = useCallback((nextScale: RenderScaleOption) => {
    setRenderScale(nextScale);
    try {
      window.localStorage.setItem(RENDER_SCALE_STORAGE_KEY, String(nextScale));
    } catch {
      // Ignore storage unavailability
    }
  }, []);

  const toggleTargetFps = useCallback(() => {
    setTargetFps((prev) => {
      const next: 30 | 60 = prev === 60 ? 30 : 60;
      try {
        window.localStorage.setItem(TARGET_FPS_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage unavailability
      }
      return next;
    });
  }, []);

  const handleReturnToMainMenu = useCallback(() => {
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setSelectedBuildKind(null);
    setBuildModalOpen(false);
    setMultiModalOpen(false);
    setSettingsOpen(false);
    setIsAutoTraining(false);
    setSoloWinner(null);
    if (multiRoom) {
      sendWsMessage({ type: 'leave_room' });
      setMultiRoom(null);
    }
    setScreen('title');
  }, [multiRoom, sendWsMessage]);

  const restartArena = useCallback(() => {
    if (gameMode === 'solo') {
      handleStartSolo();
      return;
    }
    if (gameMode === 'watch') {
      handleStartWatch();
      return;
    }
    if (gameMode === 'selfplay') {
      handleStartSelfPlay();
      return;
    }
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setSelectedBuildKind(null);
    setResetSeq((n) => n + 1);
    setSettingsOpen(false);
  }, [gameMode, handleStartSelfPlay, handleStartSolo, handleStartWatch]);

  const clearArenaExceptBases = useCallback(() => {
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setSelectedBuildKind(null);
    setClearSeq((n) => n + 1);
    setSettingsOpen(false);
  }, []);

  const handleSelectBlock = useCallback((kind: BuildableBlockKind) => {
    setSelectedBuildKind(kind);
    setBuildRotationDeg(0);
    setCanPlaceBlock(true);
    setBuildModalOpen(false);
  }, []);

  const handleRotateBuild = useCallback(() => {
    setBuildRotationDeg((prev) => ((prev + 90) % 360) as BlockRotationDeg);
  }, []);

  const handleCancelBuild = useCallback(() => {
    setSelectedBuildKind(null);
    if (gameMode === 'solo') {
      setActivePlacementSlot(null);
    } else if (gameMode === 'multi') {
      setMultiActiveSlot(null);
    }
  }, [gameMode]);

  const draftCardsRef = useRef<DraftCardState[]>([]);
  draftCardsRef.current = draftCards;
  const playerDraftSlotsRef = useRef<Array<{ kind: BuildableBlockKind; placed: boolean }>>([]);
  playerDraftSlotsRef.current = playerDraftSlots;
  const activePlacementSlotRef = useRef<number | null>(null);
  activePlacementSlotRef.current = activePlacementSlot;

  const handleConfirmBuild = useCallback(() => {
    setConfirmBuildSeq((s) => s + 1);
  }, []);

  const handleBuildPlaced = useCallback(() => {
    if (gameMode === 'multi') {
      setSelectedBuildKind(null);
      setMultiActiveSlot(null);
      return;
    }
    if (gameMode === 'solo' && soloPhase === 'placement') {
      const prev = playerDraftSlotsRef.current;
      const idx = activePlacementSlotRef.current ?? prev.findIndex((s) => !s.placed);
      if (idx < 0 || idx >= prev.length) {
        setSelectedBuildKind(null);
        setActivePlacementSlot(null);
        return;
      }
      const next = prev.map((s, i) => (i === idx ? { ...s, placed: true } : s));
      playerDraftSlotsRef.current = next;
      setPlayerDraftSlots(next);

      const nextPendingIdx = next.findIndex((s) => !s.placed);
      if (nextPendingIdx >= 0) {
        activePlacementSlotRef.current = nextPendingIdx;
        setActivePlacementSlot(nextPendingIdx);
        setSelectedBuildKind(next[nextPendingIdx].kind);
        setBuildRotationDeg(0);
      } else {
        activePlacementSlotRef.current = null;
        setActivePlacementSlot(null);
        setSelectedBuildKind(null);
      }
      return;
    }
    setSelectedBuildKind(null);
  }, [gameMode, soloPhase]);

  const handleSkipTurn = useCallback(() => {
    if (gameMode === 'multi' && multiRoom) {
      if (multiRoom.phase === 'placement') {
        setSelectedBuildKind(null);
        setMultiActiveSlot(null);
        sendWsMessage({ type: 'skip_placement' });
      } else if (multiRoom.phase === 'move') {
        sendWsMessage({ type: 'skip_move' });
      }
      return;
    }

    if (gameMode !== 'solo' && gameMode !== 'watch' && gameMode !== 'selfplay') return;
    if (soloPhase === 'placement') {
      setSoloPlacementSkipped(true);
      setSelectedBuildKind(null);
      setActivePlacementSlot(null);
      return;
    }
    if (soloPhase !== 'move') return;
    if (gameMode === 'solo') {
      setLeftMoveSkipped(true);
      return;
    }
    // Watch / Self-Play mode: spectator skip button advances immediately
    keysPressedRef.current.clear();
    keyboardVectorRef.current = { x: 0, z: 0 };
    setKeyboardVisual({ x: 0, z: 0 });
    setSprintHeld(false);
    setRestoreRoundSeq((n) => n + 1);
    setResetSeq((n) => n + 1);
    const nextStarter: DraftActor = roundStarter === 'player' ? 'ai' : 'player';
    beginSoloDraft(soloRound + 1, nextStarter);
  }, [
    beginSoloDraft,
    gameMode,
    multiRoom,
    roundStarter,
    sendWsMessage,
    soloPhase,
    soloRound,
  ]);

  const canSkipTurn =
    screen === 'playing' &&
    (((gameMode === 'solo' || gameMode === 'watch' || gameMode === 'selfplay') &&
      ((soloPhase === 'placement' && !soloPlacementSkipped) ||
        (soloPhase === 'move' &&
          (gameMode === 'watch' || gameMode === 'selfplay' || !leftMoveSkipped)))) ||
      (gameMode === 'multi' &&
        Boolean(multiRoom) &&
        ((multiRoom!.phase === 'placement' &&
          !multiRoom!.placementSkippedSlots.includes(myMultiSlotId)) ||
          (multiRoom!.phase === 'move' &&
            !multiRoom!.moveSkippedSlots.includes(myMultiSlotId)))));

  const commitDraftPick = useCallback(
    (cardIdx: number, actor: DraftActor) => {
      const prev = draftCardsRef.current;
      const pickedTotalBefore = prev.filter((c) => c.pickedBy !== null).length;
      const actorCountBefore = prev.filter((c) => c.pickedBy === actor).length;
      if (
        pickedTotalBefore >= SOLO_MATCH_SPEC.picksPerPlayer * 2 ||
        actorCountBefore >= SOLO_MATCH_SPEC.picksPerPlayer ||
        cardIdx < 0 ||
        cardIdx >= prev.length ||
        prev[cardIdx].pickedBy !== null
      ) {
        return;
      }
      const pickedKind = prev[cardIdx].entry.kind;
      const nextCards = prev.map((c, i) =>
        i === cardIdx ? { ...c, pickedBy: actor } : c,
      );
      draftCardsRef.current = nextCards;
      setDraftCards(nextCards);

      if (actor === 'player') {
        setPlayerDraftSlots((slots) => [...slots, { kind: pickedKind, placed: false }]);
      } else {
        setAiDraftKinds((kinds) => [...kinds, pickedKind]);
      }

      const totalPicked = nextCards.filter((c) => c.pickedBy !== null).length;
      if (totalPicked < SOLO_MATCH_SPEC.picksPerPlayer * 2) {
        setDraftTurn(actor === 'player' ? 'ai' : 'player');
        setDraftTimeLeft(matchSettings.draftPickSec);
      }
    },
    [matchSettings.draftPickSec],
  );

  // Draft countdown & AI pick automation (Solo + Watch + silent Self-Play)
  useEffect(() => {
    if (
      screen !== 'playing' ||
      (gameMode !== 'solo' && gameMode !== 'watch' && gameMode !== 'selfplay') ||
      soloPhase !== 'draft' ||
      settingsOpen
    ) {
      return;
    }

    if (gameMode === 'selfplay') {
      const t = window.setTimeout(() => {
        const cardsCopy = draftCardsRef.current.map((c) => ({ ...c }));
        const leftPicks: BuildableBlockKind[] = [];
        const rightPicks: BuildableBlockKind[] = [];
        let actor: DraftActor = draftTurn;
        while (leftPicks.length + rightPicks.length < SOLO_MATCH_SPEC.picksPerPlayer * 2) {
          const team = actor === 'player' ? 'left' : 'right';
          const policy = team === 'left' ? activeLeftRlPolicy : activeRightRlPolicy;
          const existing = actor === 'player' ? leftPicks : rightPicks;
          const idx = pickAiDraftCardForTeam(
            team,
            cardsCopy,
            arenaBlocksRef.current,
            existing,
            Math.random,
            policy,
          );
          if (idx < 0 || cardsCopy[idx]?.pickedBy !== null) break;
          cardsCopy[idx].pickedBy = actor;
          existing.push(cardsCopy[idx].entry.kind);
          actor = actor === 'player' ? 'ai' : 'player';
        }
        draftCardsRef.current = cardsCopy;
        setDraftCards(cardsCopy);
        setPlayerDraftSlots(leftPicks.map((kind) => ({ kind, placed: false })));
        setAiDraftKinds(rightPicks);
        setPhaseTimeLeft(TRAINING_ROUND_DURATION_SEC);
        setSoloPhase('placement');
      }, 45);
      return () => window.clearTimeout(t);
    }

    const totalPicked = draftCards.filter((c) => c.pickedBy !== null).length;
    if (totalPicked >= SOLO_MATCH_SPEC.picksPerPlayer * 2) {
      const t = window.setTimeout(() => {
        const slots = playerDraftSlotsRef.current;
        setPhaseTimeLeft(matchSettings.turnDurationSec);
        setSoloPhase('placement');
        if (gameMode === 'solo' && slots.length > 0) {
          setActivePlacementSlot(0);
          setSelectedBuildKind(slots[0].kind);
          setBuildRotationDeg(0);
          setCanPlaceBlock(true);
        }
      }, 450);
      return () => window.clearTimeout(t);
    }

    if (draftTurn === 'ai' || gameMode === 'watch') {
      const botTeam = draftTurn === 'player' ? 'left' : 'right';
      const existingKinds =
        draftTurn === 'player'
          ? playerDraftSlots.map((s) => s.kind)
          : aiDraftKinds;
      const botPolicy =
        botTeam === 'left' ? activeLeftRlPolicy : activeRightRlPolicy;
      const delayMs = gameMode === 'watch' ? 480 : 750;
      const aiDelay = window.setTimeout(() => {
        const chosenIdx = pickAiDraftCardForTeam(
          botTeam,
          draftCards,
          arenaBlocksRef.current,
          existingKinds,
          Math.random,
          botPolicy,
        );
        if (chosenIdx >= 0) {
          commitDraftPick(chosenIdx, draftTurn);
        }
      }, delayMs);
      return () => window.clearTimeout(aiDelay);
    }

    if (draftTimeLeft <= 0) {
      const fallbackIdx = draftCards.findIndex((c) => c.pickedBy === null);
      if (fallbackIdx >= 0) {
        commitDraftPick(fallbackIdx, 'player');
      }
      return;
    }

    const tickTimer = window.setInterval(() => {
      setDraftTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(tickTimer);
  }, [
    activeLeftRlPolicy,
    activeRightRlPolicy,
    aiDraftKinds,
    commitDraftPick,
    draftCards,
    draftTimeLeft,
    draftTurn,
    gameMode,
    matchSettings.turnDurationSec,
    playerDraftSlots,
    screen,
    settingsOpen,
    soloPhase,
  ]);

  // Simultaneous Placement & Move timers + auto-advance (Solo + Watch + Self-Play)
  useEffect(() => {
    if (
      screen !== 'playing' ||
      (gameMode !== 'solo' && gameMode !== 'watch' && gameMode !== 'selfplay') ||
      settingsOpen ||
      (soloPhase !== 'placement' && soloPhase !== 'move')
    ) {
      return;
    }

    const isBotMatch = gameMode === 'watch' || gameMode === 'selfplay';

    if (soloPhase === 'placement') {
      const allPlayerDone = isBotMatch
        ? soloPlacementSkipped ||
          (playerDraftSlots.length >= SOLO_MATCH_SPEC.picksPerPlayer &&
            leftAiPlacedCount >= playerDraftSlots.length)
        : soloPlacementSkipped ||
          (playerDraftSlots.length >= SOLO_MATCH_SPEC.picksPerPlayer &&
            playerDraftSlots.every((s) => s.placed));
      const allAiPlaced =
        aiDraftKinds.length >= SOLO_MATCH_SPEC.picksPerPlayer &&
        aiPlacedCount >= aiDraftKinds.length;
      if (
        (isBotMatch && soloPlacementSkipped) ||
        (allPlayerDone && allAiPlaced)
      ) {
        const t = window.setTimeout(() => {
          setSelectedBuildKind(null);
          setActivePlacementSlot(null);
          setPhaseTimeLeft(
            gameMode === 'selfplay'
              ? TRAINING_ROUND_DURATION_SEC
              : matchSettings.turnDurationSec,
          );
          setResetSeq((n) => n + 1);
          setSoloPhase('move');
        }, soloPlacementSkipped ? 180 : gameMode === 'selfplay' ? 200 : 400);
        return () => window.clearTimeout(t);
      }
    }

    const leftDoneInMove =
      leftMoveSkipped || playerDeathsInTurn >= matchSettings.maxDeathsPerTurn;
    const rightDoneInMove =
      rightMoveSkipped || aiDeathsInTurn >= matchSettings.maxDeathsPerTurn;

    if (soloPhase === 'move' && leftDoneInMove && rightDoneInMove) {
      const bothSkippedByChoice = leftMoveSkipped && rightMoveSkipped;
      const t = window.setTimeout(() => {
        if (gameMode === 'selfplay') {
          persistRlState(
            recordLiveTrainingOutcome(rlStateRef.current, {
              winner: 'draw',
              durationSec: Math.max(1, TRAINING_ROUND_DURATION_SEC - phaseTimeLeft),
              championPickedKinds: playerDraftSlotsRef.current.map((s) => s.kind),
              challengerPickedKinds: aiDraftKinds,
              championDeathsCount: playerDeathsInTurn,
              challengerDeathsCount: aiDeathsInTurn,
              arenaBlocks: arenaBlocksRef.current,
              agentTraces: liveAgentTracesRef.current,
            }),
          );
        }
        keysPressedRef.current.clear();
        keyboardVectorRef.current = { x: 0, z: 0 };
        setKeyboardVisual({ x: 0, z: 0 });
        setSprintHeld(false);
        setRestoreRoundSeq((n) => n + 1);
        setResetSeq((n) => n + 1);
        const nextStarter: DraftActor = roundStarter === 'player' ? 'ai' : 'player';
        beginSoloDraft(soloRound + 1, nextStarter);
      }, bothSkippedByChoice ? 180 : gameMode === 'selfplay' ? 320 : 650);
      return () => window.clearTimeout(t);
    }

    if (phaseTimeLeft <= 0) {
      if (soloPhase === 'placement') {
        setSelectedBuildKind(null);
        setActivePlacementSlot(null);
        setPhaseTimeLeft(
          gameMode === 'selfplay'
            ? TRAINING_ROUND_DURATION_SEC
            : matchSettings.turnDurationSec,
        );
        setResetSeq((n) => n + 1);
        setSoloPhase('move');
      } else {
        if (gameMode === 'selfplay') {
          persistRlState(
            recordLiveTrainingOutcome(rlStateRef.current, {
              winner: 'draw',
              durationSec: TRAINING_ROUND_DURATION_SEC,
              championPickedKinds: playerDraftSlotsRef.current.map((s) => s.kind),
              challengerPickedKinds: aiDraftKinds,
              championDeathsCount: playerDeathsInTurn,
              challengerDeathsCount: aiDeathsInTurn,
              arenaBlocks: arenaBlocksRef.current,
              agentTraces: liveAgentTracesRef.current,
            }),
          );
        }
        setRestoreRoundSeq((n) => n + 1);
        setResetSeq((n) => n + 1);
        const nextStarter: DraftActor = roundStarter === 'player' ? 'ai' : 'player';
        beginSoloDraft(soloRound + 1, nextStarter);
      }
      return;
    }

    const interval = window.setInterval(() => {
      setPhaseTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    aiDeathsInTurn,
    aiDraftKinds,
    aiPlacedCount,
    beginSoloDraft,
    gameMode,
    leftAiPlacedCount,
    leftMoveSkipped,
    matchSettings.maxDeathsPerTurn,
    matchSettings.turnDurationSec,
    persistRlState,
    phaseTimeLeft,
    playerDeathsInTurn,
    playerDraftSlots,
    rightMoveSkipped,
    roundStarter,
    screen,
    settingsOpen,
    soloPhase,
    soloPlacementSkipped,
    soloRound,
  ]);

  // Trigger AI's 2 simultaneous placements during the Placement phase
  useEffect(() => {
    if (
      screen !== 'playing' ||
      (gameMode !== 'solo' && gameMode !== 'watch' && gameMode !== 'selfplay') ||
      soloPhase !== 'placement' ||
      settingsOpen
    ) {
      return;
    }
    if (aiPlacedCount >= aiDraftKinds.length) return;
    const delayMs =
      soloPlacementSkipped
        ? 140
        : gameMode === 'selfplay'
          ? 280
          : aiPlacedCount === 0
            ? 850
            : 1050;
    const t = window.setTimeout(() => {
      const kind = aiDraftKinds[aiPlacedCount];
      if (kind) {
        setAiPlacementCmd((prev) => ({ seq: (prev?.seq ?? 0) + 1, kind }));
      }
    }, delayMs);
    return () => window.clearTimeout(t);
  }, [
    aiDraftKinds,
    aiPlacedCount,
    gameMode,
    screen,
    settingsOpen,
    soloPhase,
    soloPlacementSkipped,
  ]);

  // Trigger Left (Red) Bot's 2 simultaneous placements during Watch & Self-Play Placement phase
  useEffect(() => {
    if (
      screen !== 'playing' ||
      (gameMode !== 'watch' && gameMode !== 'selfplay') ||
      soloPhase !== 'placement' ||
      settingsOpen
    ) {
      return;
    }
    if (leftAiPlacedCount >= playerDraftSlots.length) return;
    const delayMs =
      soloPlacementSkipped
        ? 140
        : gameMode === 'selfplay'
          ? 240
          : leftAiPlacedCount === 0
            ? 650
            : 950;
    const t = window.setTimeout(() => {
      const slot = playerDraftSlots[leftAiPlacedCount];
      if (slot) {
        setLeftAiPlacementCmd((prev) => ({
          seq: (prev?.seq ?? 0) + 1,
          kind: slot.kind,
        }));
      }
    }, delayMs);
    return () => window.clearTimeout(t);
  }, [
    gameMode,
    leftAiPlacedCount,
    playerDraftSlots,
    screen,
    settingsOpen,
    soloPhase,
    soloPlacementSkipped,
  ]);

  const recomputeKeyboardVector = useCallback(() => {
    const keys = keysPressedRef.current;
    let x = 0;
    let z = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) z -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) z += 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    keyboardVectorRef.current = { x, z };
    setKeyboardVisual({ x, z });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (screen === 'loading') return;

      if (screen === 'title') {
        if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && !e.repeat) {
          e.preventDefault();
          if (multiModalOpen) {
            setMultiModalOpen(false);
          } else {
            setSettingsOpen((prev) => !prev);
          }
          return;
        }
        if (
          (e.code === 'Enter' || e.code === 'Space') &&
          !settingsOpen &&
          !multiModalOpen &&
          !e.repeat
        ) {
          e.preventDefault();
          handleStartSolo();
        }
        return;
      }

      if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && !e.repeat) {
        e.preventDefault();
        if (buildModalOpen) {
          setBuildModalOpen(false);
        } else {
          setSettingsOpen((prev) => !prev);
        }
        return;
      }

      if (e.code === 'Space' && !e.repeat && !settingsOpen && !buildModalOpen && canSkipTurn) {
        e.preventDefault();
        handleSkipTurn();
        return;
      }

      if (isPaused) return;

      if (selectedBuildKind !== null) {
        if (e.code === 'KeyR' && !e.repeat) {
          e.preventDefault();
          handleRotateBuild();
          return;
        }
        if ((e.code === 'Enter' || (e.code === 'Space' && gameMode === 'test')) && !e.repeat) {
          e.preventDefault();
          handleConfirmBuild();
          return;
        }
      } else if (e.code === 'Space' && !e.repeat && gameMode === 'test') {
        e.preventDefault();
        triggerDash(null);
        return;
      }

      if (
        [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
        ].includes(e.code)
      ) {
        e.preventDefault();
        keysPressedRef.current.add(e.code);
        recomputeKeyboardVector();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (keysPressedRef.current.has(e.code)) {
        keysPressedRef.current.delete(e.code);
        recomputeKeyboardVector();
      }
    };

    const handleBlurOrVisibility = () => {
      keysPressedRef.current.clear();
      keyboardVectorRef.current = { x: 0, z: 0 };
      setKeyboardVisual({ x: 0, z: 0 });
      setSprintHeld(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlurOrVisibility);
    document.addEventListener('visibilitychange', handleBlurOrVisibility);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlurOrVisibility);
      document.removeEventListener('visibilitychange', handleBlurOrVisibility);
    };
  }, [
    buildModalOpen,
    canSkipTurn,
    gameMode,
    handleConfirmBuild,
    handleRotateBuild,
    handleSkipTurn,
    handleStartSolo,
    isPaused,
    multiModalOpen,
    recomputeKeyboardVector,
    screen,
    selectedBuildKind,
    settingsOpen,
    triggerDash,
  ]);

  const handleJoystickChange = useCallback((x: number, z: number) => {
    joystickVectorRef.current = { x, z };
  }, []);

  const blockThumbnails = useMemo(
    () => (thumbsReady ? getBlockThumbnails() : null),
    [thumbsReady],
  );

  const viewportShellStyle: React.CSSProperties = {
    position: 'fixed',
    inset: 0,
    width: '100vw',
    height: '100dvh',
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-slate-950">
      <div
        data-testid="viewport-shell"
        className="overflow-hidden bg-slate-950"
        style={viewportShellStyle}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Fullscreen Isolated 3D WebGL Viewport */}
        <ArenaViewport
          paused={isPaused || screen !== 'playing'}
          menuActive={isMenuOrLoading}
          gameMode={gameMode}
          soloPhase={
            gameMode === 'solo' || gameMode === 'watch' || gameMode === 'selfplay'
              ? soloPhase
              : null
          }
          multiPhase={gameMode === 'multi' ? (multiRoom?.phase ?? null) : null}
          teamMode={multiRoom?.teamMode ?? '1v1'}
          localSlotId={myMultiSlotId}
          maxDeathsPerTurn={
            gameMode === 'multi'
              ? (multiRoom?.settings.maxDeathsPerTurn ?? DEFAULT_MATCH_SETTINGS.maxDeathsPerTurn)
              : matchSettings.maxDeathsPerTurn
          }
          restoreRoundSeq={restoreRoundSeq}
          externalBlocks={gameMode === 'multi' ? multiRoom?.blocks : undefined}
          remotePosesRef={remotePosesRef}
          deathsThisTurn={multiRoom?.deathsThisTurn}
          sprintActive={sprintHeld}
          cameraDistance={cameraDistance}
          seaMode={gameMode === 'multi' && multiRoom ? multiRoom.seaMode : seaMode}
          renderScale={renderScale}
          targetFps={targetFps}
          leftRlPolicy={activeLeftRlPolicy}
          rightRlPolicy={activeRightRlPolicy}
          liveAgentTracesRef={liveAgentTracesRef}
          joystickVectorRef={joystickVectorRef}
          keyboardVectorRef={keyboardVectorRef}
          dashAimRef={dashAimRef}
          dashCommand={dashCommand}
          resetSeq={resetSeq}
          clearSeq={clearSeq}
          selectedBuildKind={selectedBuildKind}
          buildRotationDeg={buildRotationDeg}
          confirmBuildSeq={confirmBuildSeq}
          aiPlacementCmd={aiPlacementCmd}
          leftAiPlacementCmd={leftAiPlacementCmd}
          watchCameraTarget={watchCameraTarget}
          onCanPlaceChange={setCanPlaceBlock}
          onBuildPlaced={handleBuildPlaced}
          onAiPlacementDone={() => {
            setAiPlacedCount((c) => c + 1);
          }}
          onLeftAiPlacementDone={() => {
            setLeftAiPlacedCount((c) => c + 1);
          }}
          onBlocksChange={(blocks) => {
            arenaBlocksRef.current = blocks;
          }}
          onSoloDeathsChange={(pDeaths, aDeaths) => {
            setPlayerDeathsInTurn(pDeaths);
            setAiDeathsInTurn(aDeaths);
          }}
          onBotMoveSkip={(team) => {
            if (team === 'left') {
              setLeftMoveSkipped(true);
            } else {
              setRightMoveSkipped(true);
            }
          }}
          onGoalReached={(winner) => {
            setSelectedBuildKind(null);
            setActivePlacementSlot(null);
            if (gameMode === 'selfplay') {
              persistRlState(
                recordLiveTrainingOutcome(rlStateRef.current, {
                  winner: winner === 'player' ? 'champion' : 'challenger',
                  durationSec: Math.max(1, TRAINING_ROUND_DURATION_SEC - phaseTimeLeft),
                  championPickedKinds: playerDraftSlotsRef.current.map((s) => s.kind),
                  challengerPickedKinds: aiDraftKinds,
                  championDeathsCount: playerDeathsInTurn,
                  challengerDeathsCount: aiDeathsInTurn,
                  arenaBlocks: arenaBlocksRef.current,
                  agentTraces: liveAgentTracesRef.current,
                }),
              );
              const nextP = winner === 'player' ? playerScore + 1 : playerScore;
              const nextA = winner === 'ai' ? aiScore + 1 : aiScore;
              if (nextP >= matchSettings.targetScore || nextA >= matchSettings.targetScore) {
                setPlayerScore(0);
                setAiScore(0);
                arenaBlocksRef.current = [...ARENA_BLOCKS];
                setClearSeq((n) => n + 1);
                beginSoloDraft(1, winner === 'player' ? 'ai' : 'player');
              } else {
                setPlayerScore(nextP);
                setAiScore(nextA);
                setRestoreRoundSeq((n) => n + 1);
                setResetSeq((n) => n + 1);
                beginSoloDraft(soloRound + 1, winner === 'player' ? 'ai' : 'player');
              }
              return;
            }
            if (winner === 'player') {
              const nextP = playerScore + 1;
              setPlayerScore(nextP);
              if (nextP >= matchSettings.targetScore) {
                setSoloWinner('player');
                setSoloPhase('gameover');
              } else {
                setRestoreRoundSeq((n) => n + 1);
                setResetSeq((n) => n + 1);
                beginSoloDraft(soloRound + 1, 'ai');
              }
            } else {
              const nextA = aiScore + 1;
              setAiScore(nextA);
              if (nextA >= matchSettings.targetScore) {
                setSoloWinner('ai');
                setSoloPhase('gameover');
              } else {
                setRestoreRoundSeq((n) => n + 1);
                setResetSeq((n) => n + 1);
                beginSoloDraft(soloRound + 1, 'player');
              }
            }
          }}
          onMultiPlaceBlock={(x, z, rotationDeg) => {
            const slots = multiRoom?.playerSlots[myMultiSlotId] ?? [];
            const chosenIdx =
              multiActiveSlot !== null &&
              multiActiveSlot < slots.length &&
              !slots[multiActiveSlot].placed
                ? multiActiveSlot
                : slots.findIndex((s) => !s.placed);
            sendWsMessage({
              type: 'place_block',
              slotIndex: chosenIdx,
              x,
              z,
              rotationDeg,
            });
          }}
          onLocalPoseSync={(pose) => {
            sendWsMessage({ type: 'pose', ...pose });
          }}
          onMultiDeath={() => {
            sendWsMessage({ type: 'report_death' });
          }}
          onMultiGoalTouch={() => {
            sendWsMessage({ type: 'report_goal' });
          }}
          onMultiWorldBlockEvent={(blockId, cause) => {
            sendWsMessage({ type: 'report_block_event', blockId, cause });
          }}
          onDashCooldownUpdate={setDashCooldown}
          onSprintHoldChange={handleSprintHoldChange}
          onSceneReady={() => setSceneReady(true)}
        />

        {/* Startup Loading Screen */}
        {screen === 'loading' && (
          <LoadingScreen
            progress={loadingProgress}
            statusLabel={loadingStatusLabel}
          />
        )}

        {/* Main Menu over Live 3D Arena */}
        {screen === 'title' && (
          <MainMenu
            isFullscreen={isFullscreen}
            matchSettings={matchSettings}
            onChangeMatchSettings={setMatchSettings}
            onStartSolo={handleStartSolo}
            onStartWatch={handleStartWatch}
            onStartSelfPlay={handleStartSelfPlay}
            onOpenMulti={() => setMultiModalOpen(true)}
            onStartTest={handleStartTest}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleFullscreen={
              isFullscreen ? exitFullscreen : enterFullscreen
            }
          />
        )}

        {/* Room-Code Multiplayer Lobby Modal */}
        {screen === 'title' && multiModalOpen && (
          <MultiModal
            connected={wsConnected}
            clientId={wsClientId}
            room={multiRoom}
            errorMsg={multiError}
            onClearError={() => setMultiError(null)}
            onCreateRoom={(name) => sendWsMessage({ type: 'create_room', name })}
            onJoinRoom={(name, code) =>
              sendWsMessage({ type: 'join_room', name, code })
            }
            onLeaveRoom={() => {
              sendWsMessage({ type: 'leave_room' });
              setMultiRoom(null);
            }}
            onSwitchTeam={(team) => sendWsMessage({ type: 'switch_team', team })}
            onSetTeamMode={(mode: TeamMode) =>
              sendWsMessage({ type: 'set_team_mode', teamMode: mode })
            }
            onUpdateConfig={(nextSettings, nextSea) =>
              sendWsMessage({
                type: 'update_config',
                settings: nextSettings,
                seaMode: nextSea,
              })
            }
            onSendChat={(text) => sendWsMessage({ type: 'chat_send', text })}
            onStartMatch={() => sendWsMessage({ type: 'start_match' })}
            onClose={() => setMultiModalOpen(false)}
          />
        )}

        {/* Gameplay HUD Overlay */}
        {screen === 'playing' && (
          <div className="absolute inset-0 z-10 pointer-events-none">
            {/* Top-Left: Build icon ONLY in Test mode; Skip icon in Solo & Multi Placement/Move */}
            {gameMode === 'test' && (
              <button
                type="button"
                data-testid="build-open-btn"
                aria-label="Build"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setSettingsOpen(false);
                  setBuildModalOpen(true);
                }}
                className="pointer-events-auto absolute top-[10px] left-[10px] w-[32px] h-[32px] flex items-center justify-center text-slate-100 hover:text-sky-300 cursor-pointer"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="w-[28px] h-[28px]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
              </button>
            )}

            {canSkipTurn && (
              <button
                type="button"
                data-testid="skip-turn-btn"
                aria-label="Skip Turn"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleSkipTurn();
                }}
                className="pointer-events-auto absolute top-[10px] left-[10px] w-[32px] h-[32px] flex items-center justify-center text-slate-100 hover:text-amber-300 cursor-pointer"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="w-[28px] h-[28px]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polygon points="4 5 12 12 4 19 4 5" />
                  <polygon points="12 5 19 12 12 19 12 5" />
                  <line x1="20" y1="5" x2="20" y2="19" />
                </svg>
              </button>
            )}

            {/* Top-Center: 1-unit (32px) wide Phase Timer + Score & Lives */}
            {(((gameMode === 'solo' || gameMode === 'watch' || gameMode === 'selfplay') &&
              (soloPhase === 'placement' || soloPhase === 'move')) ||
              (gameMode === 'multi' &&
                multiRoom &&
                (multiRoom.phase === 'placement' || multiRoom.phase === 'move'))) && (() => {
              const isMultiActive = gameMode === 'multi' && multiRoom;
              const isWatchActive = gameMode === 'watch';
              const isSelfPlayActive = gameMode === 'selfplay';
              const curPhase = isMultiActive ? multiRoom.phase : soloPhase;
              const totalSec = isMultiActive
                ? multiRoom.settings.turnDurationSec
                : isSelfPlayActive
                  ? TRAINING_ROUND_DURATION_SEC
                  : matchSettings.turnDurationSec;
              const timeLeft = isMultiActive ? multiRoom.phaseTimeLeft : phaseTimeLeft;
              const leftScoreVal = isMultiActive ? multiRoom.scores.left : playerScore;
              const rightScoreVal = isMultiActive ? multiRoom.scores.right : aiScore;
              const goalScore = isMultiActive
                ? multiRoom.settings.targetScore
                : matchSettings.targetScore;
              const maxD = isMultiActive
                ? multiRoom.settings.maxDeathsPerTurn
                : matchSettings.maxDeathsPerTurn;
              const myD = isMultiActive
                ? (multiRoom.deathsThisTurn[myMultiSlotId] ?? 0)
                : playerDeathsInTurn;
              const livesLeft = Math.max(0, maxD - myD);

              return (
                <div className="absolute top-[10px] left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none">
                  <div className="flex items-center gap-3">
                    {(isMultiActive || isWatchActive || isSelfPlayActive || goalScore > 1) && (
                      <span
                        data-testid="match-score-left"
                        className="font-mono-num text-sm font-bold text-rose-400"
                      >
                        {leftScoreVal}
                      </span>
                    )}
                    <div
                      data-testid="solo-phase-timer"
                      aria-label={
                        curPhase === 'placement'
                          ? `Placement Time: ${timeLeft} seconds`
                          : `Move Time: ${timeLeft} seconds`
                      }
                      className="relative w-[32px] h-[32px] rounded-full flex items-center justify-center"
                      style={{ backgroundColor: 'rgba(15, 23, 42, 0.9)' }}
                    >
                      <svg
                        viewBox="0 0 32 32"
                        className="absolute inset-0 w-full h-full -rotate-90"
                        aria-hidden="true"
                      >
                        <circle
                          cx="16"
                          cy="16"
                          r="14"
                          fill="none"
                          stroke="rgba(148, 163, 184, 0.25)"
                          strokeWidth="2.5"
                        />
                        <circle
                          cx="16"
                          cy="16"
                          r="14"
                          fill="none"
                          stroke={
                            timeLeft <= 5
                              ? '#fb7185'
                              : curPhase === 'placement'
                                ? '#38bdf8'
                                : '#f59e0b'
                          }
                          strokeWidth="2.5"
                          strokeDasharray={2 * Math.PI * 14}
                          strokeDashoffset={
                            2 *
                            Math.PI *
                            14 *
                            (1 - Math.min(1, timeLeft / Math.max(1, totalSec)))
                          }
                          strokeLinecap="round"
                        />
                      </svg>
                      <span
                        className={`font-mono-num text-[12px] font-bold leading-none ${
                          timeLeft <= 5 ? 'text-rose-300' : 'text-white'
                        }`}
                      >
                        {timeLeft}
                      </span>
                    </div>
                    {(isMultiActive || isWatchActive || isSelfPlayActive || goalScore > 1) && (
                      <span
                        data-testid="match-score-right"
                        className="font-mono-num text-sm font-bold text-sky-400"
                      >
                        {rightScoreVal}
                      </span>
                    )}
                  </div>
                  <span className="mt-0.5 text-[10px] font-medium text-slate-200 whitespace-nowrap">
                    {isSelfPlayActive
                      ? curPhase === 'placement'
                        ? `Self-Play Placing · ${leftAiPlacedCount}/${playerDraftSlots.length} - ${aiPlacedCount}/${aiDraftKinds.length}`
                        : `Champion vs Challenger · Round ${soloRound}`
                      : isWatchActive
                        ? curPhase === 'placement'
                          ? `Bots Placing · ${leftAiPlacedCount}/${playerDraftSlots.length} - ${aiPlacedCount}/${aiDraftKinds.length}`
                          : `Bot Battle · Round ${soloRound}`
                        : curPhase === 'placement'
                          ? 'Place'
                          : `Move · Lives ${livesLeft}/${maxD}`}
                  </span>
                </div>
              );
            })()}

            {/* Top-Right: 1-unit (32x32px) bare Settings icon */}
            <button
              type="button"
              data-testid="settings-btn"
              aria-label="Settings"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                setBuildModalOpen(false);
                setSettingsOpen(true);
              }}
              className="pointer-events-auto absolute top-[10px] right-[10px] w-[32px] h-[32px] flex items-center justify-center text-slate-100 hover:text-sky-300 cursor-pointer"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-[28px] h-[28px]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>

            {/* Bottom-Left: 96x96px Joystick (hidden in Watch & Self-Play modes) */}
            {gameMode !== 'watch' && gameMode !== 'selfplay' && (
              <div className="absolute left-[32px] bottom-[48px]">
                <VirtualJoystick
                  onVectorChange={handleJoystickChange}
                  keyboardVector={keyboardVisual}
                />
              </div>
            )}

            {/* Actor-Critic RL Self-Play Training Panel */}
            {gameMode === 'selfplay' && (
              <RlTrainingPanel
                rlState={rlState}
                isAutoTraining={isAutoTraining}
                isBatchBusy={isTrainingBatchBusy}
                useTrainedInMatches={useTrainedInMatches}
                onTrainBatch={handleTrainBatch}
                onToggleAutoTrain={() => setIsAutoTraining((v) => !v)}
                onToggleUseTrainedInMatches={handleToggleUseTrainedInMatches}
                onResetBrain={handleResetBrain}
              />
            )}

            {/* Watch & Self-Play Camera Switcher (bottom-right in Self-Play to avoid SelfPlayPanel overlap) */}
            {(gameMode === 'watch' || gameMode === 'selfplay') &&
              (soloPhase === 'placement' || soloPhase === 'move' || gameMode === 'selfplay') && (
                <div
                  data-testid="watch-camera-bar"
                  className={`pointer-events-auto absolute flex items-center gap-1.5 p-1 rounded-xl border border-slate-700/90 shadow-xl ${
                    gameMode === 'selfplay'
                      ? 'bottom-3 right-3'
                      : 'bottom-[22px] left-1/2 -translate-x-1/2'
                  }`}
                  style={{ backgroundColor: 'rgba(15, 23, 42, 0.9)' }}
                >
                  {(
                    [
                      { id: 'overview', label: 'Overview', activeClass: 'bg-amber-400 text-slate-950' },
                      {
                        id: 'left',
                        label: gameMode === 'selfplay' ? 'Champion' : 'Red Bot',
                        activeClass: 'bg-rose-500 text-white',
                      },
                      {
                        id: 'right',
                        label: gameMode === 'selfplay' ? 'Challenger' : 'Blue Bot',
                        activeClass: 'bg-sky-500 text-slate-950',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = watchCameraTarget === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`watch-cam-${opt.id}`}
                        onClick={() => setWatchCameraTarget(opt.id)}
                        className={`px-3 py-1.5 rounded-lg font-display text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? opt.activeClass
                            : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

            {/* Bottom-Center: Player's Drafted Blocks during Solo OR Multi Placement Phase */}
            {((gameMode === 'solo' && soloPhase === 'placement') ||
              (gameMode === 'multi' && multiRoom?.phase === 'placement')) && (() => {
              const isMultiPlacement = gameMode === 'multi' && multiRoom;
              const slots = isMultiPlacement
                ? (multiRoom.playerSlots[myMultiSlotId] ?? [])
                : playerDraftSlots;
              const activeIdx = isMultiPlacement ? multiActiveSlot : activePlacementSlot;
              const skippedLocal = isMultiPlacement
                ? multiRoom.placementSkippedSlots.includes(myMultiSlotId)
                : soloPlacementSkipped;
              const subHeader = isMultiPlacement
                ? skippedLocal
                  ? 'Turn skipped — waiting for other players...'
                  : `Room ${multiRoom.code} · Simultaneous placement`
                : soloPlacementSkipped
                  ? 'Turn skipped — opponent finishing...'
                  : `Opponent Placed: ${aiPlacedCount}/${aiDraftKinds.length}`;

              return (
                <div
                  data-testid="solo-placement-tray"
                  className="pointer-events-auto absolute bottom-[22px] left-1/2 -translate-x-1/2 flex flex-col items-center gap-1"
                >
                  <div className="text-[11px] font-medium text-slate-200">
                    {subHeader}
                  </div>
                  {!skippedLocal && (
                    <div className="flex items-center gap-2">
                      {slots.map((slot, idx) => {
                        const entry = BUILDABLE_CATALOG.find((c) => c.kind === slot.kind)!;
                        const thumbs = blockThumbnails ?? getBlockThumbnails();
                        const isActive = activeIdx === idx && !slot.placed;
                        return (
                          <button
                            key={`${slot.kind}-${idx}`}
                            type="button"
                            disabled={slot.placed}
                            data-testid={`solo-slot-${idx}`}
                            onClick={() => {
                              if (slot.placed) return;
                              if (isMultiPlacement) {
                                setMultiActiveSlot(idx);
                              } else {
                                setActivePlacementSlot(idx);
                              }
                              setSelectedBuildKind(slot.kind);
                              setBuildRotationDeg(0);
                              setCanPlaceBlock(true);
                            }}
                            className={`min-w-[148px] px-2.5 py-1.5 rounded-xl border flex items-center gap-2 ${
                              slot.placed
                                ? 'border-emerald-500/50 bg-slate-900/75 opacity-60 cursor-default'
                                : isActive
                                  ? 'border-sky-400 bg-slate-900 cursor-pointer'
                                  : 'border-slate-700 bg-slate-900/90 hover:border-slate-500 cursor-pointer'
                            }`}
                          >
                            <img
                              src={thumbs[slot.kind]}
                              alt={entry.name}
                              className="w-8 h-8 object-contain shrink-0 pointer-events-none"
                            />
                            <div className="min-w-0 text-left">
                              <div className="font-display text-[11px] font-bold text-white truncate">
                                {entry.name}
                              </div>
                              <div className="text-[10px] text-slate-300">
                                {slot.placed ? 'Placed' : isActive ? 'Active' : 'Select'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Bottom-Right: 64x64px Action/Build Buttons (hidden in Watch & Self-Play modes) */}
            {gameMode !== 'watch' && gameMode !== 'selfplay' && (
              <div className="absolute right-[32px] bottom-[32px]">
                <ActionControls
                  onDash={triggerDash}
                  onDashAimChange={handleDashAimChange}
                  onSprintHoldChange={handleSprintHoldChange}
                  sprintActive={sprintHeld}
                  dashCooldownRatio={dashCooldown.ratio}
                  buildModeActive={selectedBuildKind !== null}
                  canPlaceBlock={canPlaceBlock}
                  onBuildConfirm={handleConfirmBuild}
                  onBuildCancel={handleCancelBuild}
                  onBuildRotate={handleRotateBuild}
                />
              </div>
            )}
          </div>
        )}

        {/* Test-only Free Build Picker Modal */}
        {screen === 'playing' && gameMode === 'test' && buildModalOpen && (
          <BuildModal
            onSelectBlock={handleSelectBlock}
            onResetPosition={restartArena}
            onClearArena={clearArenaExceptBases}
            onClose={() => setBuildModalOpen(false)}
          />
        )}

        {/* Solo & Watch Turn-based Draft Modal */}
        {screen === 'playing' &&
          (gameMode === 'solo' || gameMode === 'watch') &&
          soloPhase === 'draft' && (() => {
            const isWatch = gameMode === 'watch';
            const totalPicked = draftCards.filter((c) => c.pickedBy !== null).length;
            const isDone = totalPicked >= SOLO_MATCH_SPEC.picksPerPlayer * 2;
            const mappedCards = isWatch
              ? draftCards.map((c) => ({
                  ...c,
                  pickedName:
                    c.pickedBy === 'player'
                      ? 'Red Bot'
                      : c.pickedBy === 'ai'
                        ? 'Blue Bot'
                        : null,
                }))
              : draftCards;

            return (
              <SoloDraftModal
                roundNumber={soloRound}
                cards={mappedCards}
                currentTurn={draftTurn}
                pickTimeLeftSec={draftTimeLeft}
                playerPickCount={playerDraftSlots.length}
                aiPickCount={aiDraftKinds.length}
                isMyTurnOverride={isWatch ? false : undefined}
                activeTurnLabelOverride={
                  isWatch
                    ? isDone
                      ? 'Draft Complete'
                      : draftTurn === 'player'
                        ? 'Red Bot Picking'
                        : 'Blue Bot Picking'
                    : undefined
                }
                progressLabelOverride={
                  isWatch
                    ? `Red ${playerDraftSlots.length}/${SOLO_MATCH_SPEC.picksPerPlayer} · Blue ${aiDraftKinds.length}/${SOLO_MATCH_SPEC.picksPerPlayer}`
                    : undefined
                }
                onSelectCard={(idx) => {
                  if (!isWatch && draftTurn === 'player') {
                    commitDraftPick(idx, 'player');
                  }
                }}
              />
            );
          })()}

        {/* Multi Turn-based Draft Modal (1v1 = 2 picks/player, 2v2 = 1 pick/player) */}
        {screen === 'playing' &&
          gameMode === 'multi' &&
          multiRoom?.phase === 'draft' && (() => {
            const mappedCards: DraftCardState[] = multiRoom.draftCards.map((c) => ({
              entry: c.entry,
              pickedBy: c.pickedTeam === 'left' ? 'player' : c.pickedTeam === 'right' ? 'ai' : null,
              pickedSlotId: c.pickedBySlotId,
              pickedTeam: c.pickedTeam,
              pickedName: c.pickedName,
            }));
            const currentActor = multiRoom.players.find(
              (p) => p.slotId === multiRoom.currentDraftSlotId,
            );
            const isDraftDone =
              multiRoom.draftStepIdx >= multiRoom.draftTotalSteps ||
              !multiRoom.currentDraftSlotId;
            const isMine =
              !isDraftDone &&
              multiRoom.currentDraftSlotId === myMultiSlotId;
            const turnLabel = isDraftDone
              ? 'Draft Complete'
              : isMine
                ? 'Your Turn'
                : `${currentActor?.name ?? 'Player'} Picking`;

            return (
              <SoloDraftModal
                roundNumber={multiRoom.round}
                cards={mappedCards}
                pickTimeLeftSec={multiRoom.phaseTimeLeft}
                isDraftCompleteOverride={isDraftDone}
                isMyTurnOverride={isMine}
                activeTurnLabelOverride={turnLabel}
                progressLabelOverride={`Pick ${Math.min(multiRoom.draftStepIdx, multiRoom.draftTotalSteps)}/${multiRoom.draftTotalSteps}`}
                onSelectCard={(idx) => {
                  if (isMine) {
                    sendWsMessage({ type: 'draft_pick', cardIndex: idx });
                  }
                }}
              />
            );
          })()}

        {/* Solo & Watch Match Victory / Defeat Modal */}
        {screen === 'playing' &&
          (gameMode === 'solo' || gameMode === 'watch') &&
          soloPhase === 'gameover' && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center p-3 pointer-events-auto"
            style={{ backgroundColor: 'rgba(2, 6, 23, 0.8)' }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Match Result"
              data-testid="solo-gameover-modal"
              className="w-[288px] max-w-[92%] rounded-2xl border border-slate-700 p-4 shadow-2xl text-center"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.96)' }}
            >
              <h2
                className={`font-display text-xl font-bold mb-1 ${
                  gameMode === 'watch'
                    ? soloWinner === 'player'
                      ? 'text-rose-400'
                      : 'text-sky-400'
                    : soloWinner === 'player'
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                }`}
              >
                {gameMode === 'watch'
                  ? soloWinner === 'player'
                    ? 'Red Bot Wins!'
                    : 'Blue Bot Wins!'
                  : soloWinner === 'player'
                    ? 'You Win!'
                    : 'Opponent Wins'}
              </h2>
              <p className="text-[11px] text-slate-300 mb-3">
                {gameMode === 'watch'
                  ? `Score: Red ${playerScore} - ${aiScore} Blue (Round ${soloRound})`
                  : matchSettings.targetScore > 1
                    ? `Score: ${playerScore} - ${aiScore} (Round ${soloRound})`
                    : soloWinner === 'player'
                      ? `You reached the opponent's cube in Round ${soloRound}.`
                      : `Opponent reached your cube in Round ${soloRound}.`}
              </p>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  data-testid="solo-rematch-btn"
                  data-start="true"
                  onClick={gameMode === 'watch' ? handleStartWatch : handleStartSolo}
                  className="w-full py-2 px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-display text-xs font-bold cursor-pointer"
                >
                  {gameMode === 'watch' ? 'Watch Again' : 'Play Again'}
                </button>
                <button
                  type="button"
                  data-testid="solo-menu-btn"
                  onClick={handleReturnToMainMenu}
                  className="w-full py-1.5 px-3 rounded-xl border border-slate-700 text-slate-200 hover:border-slate-500 hover:text-white text-[11px] font-semibold cursor-pointer"
                >
                  Back to Main Menu
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Multi Match Victory / Defeat Modal */}
        {screen === 'playing' &&
          gameMode === 'multi' &&
          multiRoom?.phase === 'gameover' && (() => {
            const myTeam = myMultiPlayer?.team ?? 'left';
            const won = multiRoom.winnerTeam === myTeam;
            const isHost = multiRoom.hostClientId === wsClientId;
            return (
              <div
                className="absolute inset-0 z-30 flex items-center justify-center p-3 pointer-events-auto"
                style={{ backgroundColor: 'rgba(2, 6, 23, 0.8)' }}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Multiplayer Match Result"
                  data-testid="multi-gameover-modal"
                  className="w-[288px] max-w-[92%] rounded-2xl border border-slate-700 p-4 shadow-2xl text-center"
                  style={{ backgroundColor: 'rgba(15, 23, 42, 0.96)' }}
                >
                  <h2
                    className={`font-display text-xl font-bold mb-1 ${
                      won ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {won ? 'Your Team Wins!' : 'Opponent Team Wins'}
                  </h2>
                  <p className="text-[11px] text-slate-300 mb-3">
                    Score: Red {multiRoom.scores.left} - {multiRoom.scores.right} Blue
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {isHost ? (
                      <button
                        type="button"
                        data-testid="multi-return-lobby-btn"
                        onClick={() => sendWsMessage({ type: 'return_lobby' })}
                        className="w-full py-2 px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-display text-xs font-bold cursor-pointer"
                      >
                        Return to Lobby
                      </button>
                    ) : (
                      <div className="text-[11px] text-slate-400 py-1">
                        Waiting for host to return to lobby...
                      </div>
                    )}
                    <button
                      type="button"
                      data-testid="multi-gameover-menu-btn"
                      onClick={handleReturnToMainMenu}
                      className="w-full py-1.5 px-3 rounded-xl border border-slate-700 text-slate-200 hover:border-slate-500 hover:text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Back to Main Menu
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

        {/* Settings Modal:
            Header (tight): Title + Close
            1. General options (Camera, Sound, Sea Mode, Fullscreen, Match actions)
            2. Performance options (Resolution DPR, Target FPS)
            3. Navigation actions (Main Menu, Resume) */}
        {settingsOpen && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center p-2 sm:p-3"
            style={{ backgroundColor: 'rgba(2, 6, 23, 0.72)' }}
            onClick={() => setSettingsOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Settings"
              data-testid="settings-modal"
              className="w-[332px] max-w-[94vw] max-h-[94dvh] overflow-y-auto rounded-2xl border border-slate-700 p-2.5 shadow-2xl"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.96)' }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Tight Modal Header */}
              <div className="flex items-center justify-between pb-1 mb-1.5 border-b border-slate-800/90">
                <h2 className="font-display text-sm font-bold text-white leading-none">
                  Settings
                </h2>
                <button
                  type="button"
                  aria-label="Close Settings"
                  onClick={() => setSettingsOpen(false)}
                  className="w-6 h-6 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center text-xs leading-none cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Section 1: Other Settings */}
              <div data-testid="settings-section-general">
                <div className="flex items-center gap-2 mb-2">
                  <svg
                    viewBox="0 0 24 24"
                    className="w-4 h-4 text-sky-400 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M23 7l-7 5 7 5V7z" />
                    <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                  </svg>
                  <input
                    type="range"
                    data-testid="camera-distance-slider"
                    aria-label="Camera Distance"
                    min={CAMERA_SPEC.minDistance}
                    max={CAMERA_SPEC.maxDistance}
                    step={1}
                    value={cameraDistance}
                    onChange={(e) => handleCameraDistanceChange(Number(e.target.value))}
                    className="flex-1 accent-sky-400 cursor-pointer"
                  />
                  <span
                    data-testid="camera-distance-value"
                    className="font-mono-num text-xs font-bold text-sky-300 w-8 text-right shrink-0"
                  >
                    {cameraDistance}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    data-testid="sound-toggle-btn"
                    onClick={toggleMute}
                    className={`py-1.5 px-2 rounded-xl border text-xs font-medium cursor-pointer flex items-center justify-center gap-1 transition-colors ${
                      muted
                        ? 'border-slate-700 text-slate-400 hover:text-slate-200'
                        : 'border-sky-500/40 text-slate-100 hover:border-sky-400'
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="w-4 h-4 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      {muted ? (
                        <>
                          <line x1="23" y1="9" x2="17" y2="15" />
                          <line x1="17" y1="9" x2="23" y2="15" />
                        </>
                      ) : (
                        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      )}
                    </svg>
                    <span>{muted ? 'Muted' : 'Sound'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="sea-mode-toggle-btn"
                    onClick={toggleSeaMode}
                    className={`py-1.5 px-2 rounded-xl border text-xs font-medium cursor-pointer flex items-center justify-center gap-1 transition-colors ${
                      seaMode === 'lava'
                        ? 'border-orange-500/60 text-orange-300 hover:border-orange-400'
                        : 'border-cyan-500/50 text-cyan-200 hover:border-cyan-400'
                    }`}
                  >
                    {seaMode === 'lava' ? (
                      <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4 shrink-0 text-orange-400"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 2c1.5 3 4 4.5 4 8a4 4 0 1 1-8 0c0-1.5.5-2.8 1.4-4" />
                        <path d="M12 18a2 2 0 0 0 2-2c0-1.3-1-2-2-3.2-1 1.2-2 1.9-2 3.2a2 2 0 0 0 2 2z" />
                      </svg>
                    ) : (
                      <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4 shrink-0 text-cyan-300"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
                      </svg>
                    )}
                    <span>{seaMode === 'lava' ? 'Lava' : 'Water'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="fullscreen-toggle-btn"
                    onClick={isFullscreen ? exitFullscreen : enterFullscreen}
                    className={`py-1.5 px-2 rounded-xl border text-xs font-medium cursor-pointer flex items-center justify-center gap-1 transition-colors ${
                      isFullscreen
                        ? 'border-sky-500/40 text-sky-300'
                        : 'border-slate-700 text-slate-100 hover:border-slate-500'
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="w-4 h-4 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                    </svg>
                    <span>Fullscreen</span>
                  </button>
                </div>

                {screen === 'playing' && gameMode !== 'test' && (
                  <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                    {gameMode === 'solo' || gameMode === 'watch' || gameMode === 'selfplay' ? (
                      <button
                        type="button"
                        data-testid="restart-match-btn"
                        onClick={
                          gameMode === 'selfplay'
                            ? handleStartSelfPlay
                            : gameMode === 'watch'
                              ? handleStartWatch
                              : handleStartSolo
                        }
                        className="py-1.5 px-2 rounded-xl border border-slate-700 text-slate-200 hover:border-slate-500 hover:text-white text-xs font-medium cursor-pointer"
                      >
                        Restart Match
                      </button>
                    ) : (
                      <div className="py-1.5 px-2 rounded-xl border border-slate-800 text-slate-400 text-xs text-center">
                        Room {multiRoom?.code ?? ''}
                      </div>
                    )}

                    <button
                      type="button"
                      data-testid="settings-skip-btn"
                      disabled={!canSkipTurn}
                      onClick={() => {
                        setSettingsOpen(false);
                        handleSkipTurn();
                      }}
                      className={`py-1.5 px-2 rounded-xl border text-xs font-medium ${
                        canSkipTurn
                          ? 'border-amber-500/50 text-amber-300 hover:border-amber-400 cursor-pointer'
                          : 'border-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      Skip Turn
                    </button>
                  </div>
                )}
              </div>

              {/* Section 2: Performance Options */}
              <div
                data-testid="settings-section-performance"
                className="mt-2 pt-1.5 border-t border-slate-800/90"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Performance
                  </span>
                  <span className="font-mono-num text-[10px] text-sky-300">
                    Resolution: {renderScale}x
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Resolution"
                  className="grid grid-cols-4 gap-1 mb-1"
                >
                  {RENDER_SCALE_OPTIONS.map((opt) => {
                    const active = renderScale === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        data-testid={`perf-scale-${opt}`}
                        aria-pressed={active}
                        onClick={() => handleRenderScaleChange(opt)}
                        className={`py-1 px-1.5 rounded-lg border font-mono-num text-[11px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white'
                        }`}
                      >
                        {opt}x
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid="perf-fps-btn"
                  onClick={toggleTargetFps}
                  className={`w-full py-1 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    targetFps === 60
                      ? 'border-sky-500/40 text-slate-100 hover:border-sky-400'
                      : 'border-emerald-500/40 text-emerald-200 hover:border-emerald-400'
                  }`}
                >
                  FPS: {targetFps}
                </button>
              </div>

              {/* Section 3: Main Menu & Resume */}
              <div
                data-testid="settings-section-actions"
                className={`mt-2 pt-1.5 border-t border-slate-800/90 ${
                  screen === 'playing' ? 'grid grid-cols-2 gap-1.5' : ''
                }`}
              >
                {screen === 'playing' && (
                  <button
                    type="button"
                    data-testid="menu-return-btn"
                    onClick={handleReturnToMainMenu}
                    className="py-1.5 px-2.5 rounded-xl border border-slate-700 text-slate-200 hover:border-slate-500 hover:text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Main Menu
                  </button>
                )}

                <button
                  type="button"
                  data-testid="resume-btn"
                  onClick={() => setSettingsOpen(false)}
                  className="w-full py-1.5 px-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-[11px] cursor-pointer"
                >
                  Resume
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
