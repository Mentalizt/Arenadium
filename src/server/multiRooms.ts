import {
  ARENA_BLOCKS,
  type ArenaBlock,
  type BlockRotationDeg,
  type BuildableBlockKind,
  type BuildableCatalogEntry,
  canPlaceBlock,
  doesBoxIntersectBombBlast,
  getEffectiveBlockSize,
  shouldClearArenaForBlockLimit,
} from '../game/arenaPhysics.ts';
import {
  DEFAULT_MATCH_SETTINGS,
  GOAL_CUBE_SPEC,
  type MatchSettings,
  type TeamMode,
  clampMatchSettings,
  generateDraftPool,
} from '../game/soloMatch.ts';

export type PlayerSlotId = 'left_0' | 'left_1' | 'right_0' | 'right_1';
export type MultiPhase = 'lobby' | 'draft' | 'placement' | 'move' | 'gameover';

export interface MultiPlayerInfo {
  clientId: string;
  name: string;
  team: 'left' | 'right';
  slotId: PlayerSlotId;
  connected: boolean;
}

export interface MultiDraftCard {
  entry: BuildableCatalogEntry;
  pickedBySlotId: PlayerSlotId | null;
  pickedTeam: 'left' | 'right' | null;
  pickedName: string | null;
}

export interface LobbyChatMessage {
  id: string;
  senderName: string;
  team: 'left' | 'right';
  text: string;
  timestamp: number;
}

export interface PlayerPlacementSlot {
  kind: BuildableBlockKind;
  placed: boolean;
}

export interface PlayerPoseSnapshot {
  x: number;
  y: number;
  z: number;
  facingAngle: number;
  sprint: boolean;
  dashActive: boolean;
}

export interface MultiRoomState {
  code: string;
  hostClientId: string;
  teamMode: TeamMode;
  settings: MatchSettings;
  seaMode: 'water' | 'lava';
  phase: MultiPhase;
  round: number;
  roundStarterTeam: 'left' | 'right';
  scores: { left: number; right: number };
  winnerTeam: 'left' | 'right' | null;
  players: MultiPlayerInfo[];
  draftCards: MultiDraftCard[];
  draftOrder: PlayerSlotId[];
  draftStepIdx: number;
  phaseTimeLeft: number;
  playerSlots: Record<string, PlayerPlacementSlot[]>;
  placementSkippedSlots: PlayerSlotId[];
  moveSkippedSlots: PlayerSlotId[];
  deathsThisTurn: Record<string, number>;
  blocks: ArenaBlock[];
  roundRestorableBlocks: ArenaBlock[];
  pendingBombs: Array<{ id: string; x: number; z: number; explodeAtMs: number }>;
  restoreRoundSeq: number;
  resetSeq: number;
  simTimeSec: number;
  nextBlockSeq: number;
  poses: Record<string, PlayerPoseSnapshot>;
  chat: LobbyChatMessage[];
  lastActivityMs: number;
}

export interface PublicMultiRoomView {
  code: string;
  hostClientId: string;
  teamMode: TeamMode;
  settings: MatchSettings;
  seaMode: 'water' | 'lava';
  phase: MultiPhase;
  round: number;
  scores: { left: number; right: number };
  winnerTeam: 'left' | 'right' | null;
  players: MultiPlayerInfo[];
  draftCards: MultiDraftCard[];
  currentDraftSlotId: PlayerSlotId | null;
  draftStepIdx: number;
  draftTotalSteps: number;
  phaseTimeLeft: number;
  playerSlots: Record<string, PlayerPlacementSlot[]>;
  placementSkippedSlots: PlayerSlotId[];
  moveSkippedSlots: PlayerSlotId[];
  deathsThisTurn: Record<string, number>;
  blocks: ArenaBlock[];
  restoreRoundSeq: number;
  resetSeq: number;
  chat: LobbyChatMessage[];
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(rng() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function sanitizePlayerName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\r\n\t<>]/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned || 'Player';
}

export function sanitizeChatText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]/g, ' ')
    .trim()
    .slice(0, 160);
}

export function getRequiredPlayersCount(teamMode: TeamMode): number {
  return teamMode === '2v2' ? 4 : 2;
}

function getTeamCapacities(teamMode: TeamMode): number {
  return teamMode === '2v2' ? 2 : 1;
}

function getSlotForTeamIndex(team: 'left' | 'right', idx: number): PlayerSlotId {
  if (team === 'left') return idx === 0 ? 'left_0' : 'left_1';
  return idx === 0 ? 'right_0' : 'right_1';
}

function reassignRoomSlots(room: MultiRoomState): void {
  const leftPlayers = room.players.filter((p) => p.team === 'left');
  const rightPlayers = room.players.filter((p) => p.team === 'right');
  const cap = getTeamCapacities(room.teamMode);

  leftPlayers.forEach((p, i) => {
    p.slotId = i < cap ? getSlotForTeamIndex('left', i) : getSlotForTeamIndex('left', 1);
  });
  rightPlayers.forEach((p, i) => {
    p.slotId = i < cap ? getSlotForTeamIndex('right', i) : getSlotForTeamIndex('right', 1);
  });
}

function buildInitialPoses(): Record<string, PlayerPoseSnapshot> {
  return {
    left_0: { x: -22, y: 4, z: 0, facingAngle: Math.PI / 2, sprint: false, dashActive: false },
    left_1: { x: -22, y: 4, z: 1.0, facingAngle: Math.PI / 2, sprint: false, dashActive: false },
    right_0: { x: 22, y: 4, z: 0, facingAngle: -Math.PI / 2, sprint: false, dashActive: false },
    right_1: { x: 22, y: 4, z: -1.0, facingAngle: -Math.PI / 2, sprint: false, dashActive: false },
  };
}

export function createMultiRoom(
  hostClientId: string,
  hostName: string,
  code: string,
  nowMs: number = Date.now(),
): MultiRoomState {
  const safeName = sanitizePlayerName(hostName);
  return {
    code,
    hostClientId,
    teamMode: '1v1',
    settings: { ...DEFAULT_MATCH_SETTINGS },
    seaMode: 'water',
    phase: 'lobby',
    round: 1,
    roundStarterTeam: 'left',
    scores: { left: 0, right: 0 },
    winnerTeam: null,
    players: [
      {
        clientId: hostClientId,
        name: safeName,
        team: 'left',
        slotId: 'left_0',
        connected: true,
      },
    ],
    draftCards: [],
    draftOrder: [],
    draftStepIdx: 0,
    phaseTimeLeft: DEFAULT_MATCH_SETTINGS.draftPickSec,
    playerSlots: {},
    placementSkippedSlots: [],
    moveSkippedSlots: [],
    deathsThisTurn: {},
    blocks: [...ARENA_BLOCKS],
    roundRestorableBlocks: [],
    pendingBombs: [],
    restoreRoundSeq: 0,
    resetSeq: 0,
    simTimeSec: 0,
    nextBlockSeq: 1,
    poses: buildInitialPoses(),
    chat: [],
    lastActivityMs: nowMs,
  };
}

export function joinMultiRoom(
  room: MultiRoomState,
  clientId: string,
  rawName: string,
  nowMs: number = Date.now(),
): { ok: boolean; error?: string } {
  const existing = room.players.find((p) => p.clientId === clientId);
  if (existing) {
    existing.connected = true;
    existing.name = sanitizePlayerName(rawName);
    room.lastActivityMs = nowMs;
    return { ok: true };
  }

  if (room.phase !== 'lobby') {
    return { ok: false, error: 'Match has already started.' };
  }

  const maxPlayers = getRequiredPlayersCount(room.teamMode);
  if (room.players.length >= maxPlayers) {
    return { ok: false, error: 'Room is full.' };
  }

  const leftCount = room.players.filter((p) => p.team === 'left').length;
  const rightCount = room.players.filter((p) => p.team === 'right').length;
  const team: 'left' | 'right' = rightCount <= leftCount ? 'right' : 'left';
  const slotId = getSlotForTeamIndex(team, team === 'left' ? leftCount : rightCount);

  room.players.push({
    clientId,
    name: sanitizePlayerName(rawName),
    team,
    slotId,
    connected: true,
  });
  reassignRoomSlots(room);
  room.lastActivityMs = nowMs;
  return { ok: true };
}

export function leaveMultiRoom(
  room: MultiRoomState,
  clientId: string,
  nowMs: number = Date.now(),
): { shouldDeleteRoom: boolean } {
  const idx = room.players.findIndex((p) => p.clientId === clientId);
  if (idx < 0) return { shouldDeleteRoom: room.players.length === 0 };

  if (room.phase === 'lobby') {
    room.players.splice(idx, 1);
    reassignRoomSlots(room);
  } else {
    room.players[idx].connected = false;
  }

  if (room.hostClientId === clientId) {
    const nextHost = room.players.find((p) => p.connected) ?? room.players[0];
    if (nextHost) {
      room.hostClientId = nextHost.clientId;
    }
  }

  room.lastActivityMs = nowMs;
  const anyConnected = room.players.some((p) => p.connected);
  return { shouldDeleteRoom: !anyConnected || room.players.length === 0 };
}

export function switchPlayerTeam(
  room: MultiRoomState,
  clientId: string,
  targetTeam: 'left' | 'right',
): { ok: boolean; error?: string } {
  if (room.phase !== 'lobby') return { ok: false, error: 'Cannot switch teams outside the lobby.' };
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) return { ok: false, error: 'Player not found.' };
  if (player.team === targetTeam) return { ok: true };

  const cap = getTeamCapacities(room.teamMode);
  const targetCount = room.players.filter((p) => p.team === targetTeam).length;
  if (targetCount >= cap) {
    return { ok: false, error: 'Target team is full.' };
  }
  player.team = targetTeam;
  reassignRoomSlots(room);
  return { ok: true };
}

export function setRoomTeamMode(
  room: MultiRoomState,
  clientId: string,
  teamMode: TeamMode,
): { ok: boolean; error?: string } {
  if (room.hostClientId !== clientId) return { ok: false, error: 'Only the room host can change this.' };
  if (room.phase !== 'lobby') return { ok: false, error: 'Cannot change mode after the match starts.' };

  room.teamMode = teamMode;
  if (teamMode === '1v1') {
    // Rebalance first 2 players across left & right if needed
    const lefts = room.players.filter((p) => p.team === 'left');
    const rights = room.players.filter((p) => p.team === 'right');
    if (lefts.length > 1 && rights.length === 0) {
      lefts[1].team = 'right';
    } else if (rights.length > 1 && lefts.length === 0) {
      rights[1].team = 'left';
    }
  }
  reassignRoomSlots(room);
  return { ok: true };
}

export function updateRoomConfig(
  room: MultiRoomState,
  clientId: string,
  settings?: Partial<MatchSettings>,
  seaMode?: 'water' | 'lava',
): { ok: boolean; error?: string } {
  if (room.hostClientId !== clientId) return { ok: false, error: 'Only the room host can change this.' };
  if (room.phase !== 'lobby') return { ok: false, error: 'Cannot change settings outside the lobby.' };
  if (settings) {
    room.settings = clampMatchSettings({ ...room.settings, ...settings });
  }
  if (seaMode === 'water' || seaMode === 'lava') {
    room.seaMode = seaMode;
  }
  return { ok: true };
}

export function addRoomChatMessage(
  room: MultiRoomState,
  clientId: string,
  rawText: unknown,
  nowMs: number = Date.now(),
): { ok: boolean; error?: string } {
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) return { ok: false, error: 'Player not found.' };
  const text = sanitizeChatText(rawText);
  if (!text) return { ok: false, error: 'Empty message.' };

  room.chat.push({
    id: `${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    senderName: player.name,
    team: player.team,
    text,
    timestamp: nowMs,
  });
  if (room.chat.length > 50) {
    room.chat = room.chat.slice(room.chat.length - 50);
  }
  room.lastActivityMs = nowMs;
  return { ok: true };
}

export function buildDraftOrder(
  teamMode: TeamMode,
  starterTeam: 'left' | 'right',
): PlayerSlotId[] {
  if (teamMode === '1v1') {
    return starterTeam === 'left'
      ? ['left_0', 'right_0', 'left_0', 'right_0']
      : ['right_0', 'left_0', 'right_0', 'left_0'];
  }
  // 2v2: Every player picks ONLY 1 card in alternating team rotation!
  return starterTeam === 'left'
    ? ['left_0', 'right_0', 'left_1', 'right_1']
    : ['right_0', 'left_0', 'right_1', 'left_1'];
}

export function startMultiRound(
  room: MultiRoomState,
  roundNum: number,
  starterTeam: 'left' | 'right',
  rng: () => number = Math.random,
): void {
  room.round = roundNum;
  room.roundStarterTeam = starterTeam;
  room.phase = 'draft';
  room.draftOrder = buildDraftOrder(room.teamMode, starterTeam);
  room.draftStepIdx = 0;
  room.phaseTimeLeft = room.settings.draftPickSec;

  // Restore round-destroyed mines & fragile platforms (not bomb-destroyed)
  if (room.roundRestorableBlocks.length > 0) {
    for (const rBlock of room.roundRestorableBlocks) {
      if (!room.blocks.some((b) => b.id === rBlock.id)) {
        room.blocks.push({ ...rBlock, placedAtSec: room.simTimeSec });
      }
    }
    room.roundRestorableBlocks = [];
  }

  room.draftCards = generateDraftPool(rng).map((entry) => ({
    entry,
    pickedBySlotId: null,
    pickedTeam: null,
    pickedName: null,
  }));
  room.playerSlots = {};
  for (const p of room.players) {
    room.playerSlots[p.slotId] = [];
  }
  room.placementSkippedSlots = [];
  room.moveSkippedSlots = [];
  room.deathsThisTurn = {};
  room.pendingBombs = [];
  room.poses = buildInitialPoses();
  room.restoreRoundSeq += 1;
  room.resetSeq += 1;
}

export function startMultiMatch(
  room: MultiRoomState,
  clientId: string,
  rng: () => number = Math.random,
): { ok: boolean; error?: string } {
  if (room.hostClientId !== clientId) {
    return { ok: false, error: 'Only the room host can start the match.' };
  }
  const required = getRequiredPlayersCount(room.teamMode);
  const leftCount = room.players.filter((p) => p.team === 'left').length;
  const rightCount = room.players.filter((p) => p.team === 'right').length;
  const cap = getTeamCapacities(room.teamMode);

  if (room.players.length < required || leftCount !== cap || rightCount !== cap) {
    return {
      ok: false,
      error:
        room.teamMode === '2v2'
          ? '2v2 requires 2 players on each team (4 total).'
          : '1v1 requires 1 player on each team (2 total).',
    };
  }

  room.scores = { left: 0, right: 0 };
  room.winnerTeam = null;
  room.blocks = [...ARENA_BLOCKS];
  room.roundRestorableBlocks = [];
  room.simTimeSec = 0;
  room.nextBlockSeq = 1;
  const starter: 'left' | 'right' = rng() < 0.5 ? 'left' : 'right';
  startMultiRound(room, 1, starter, rng);
  return { ok: true };
}

export function returnMultiRoomToLobby(
  room: MultiRoomState,
  clientId: string,
): { ok: boolean; error?: string } {
  if (room.hostClientId !== clientId) {
    return { ok: false, error: 'Only the room host can return to the lobby.' };
  }
  room.phase = 'lobby';
  room.blocks = [...ARENA_BLOCKS];
  room.roundRestorableBlocks = [];
  room.pendingBombs = [];
  room.scores = { left: 0, right: 0 };
  room.winnerTeam = null;
  room.players = room.players.filter((p) => p.connected);
  reassignRoomSlots(room);
  return { ok: true };
}

export function commitMultiDraftPick(
  room: MultiRoomState,
  clientId: string,
  cardIndex: number,
  isTimeoutAuto: boolean = false,
): { ok: boolean; error?: string } {
  if (room.phase !== 'draft') return { ok: false, error: 'Not in draft phase.' };
  const activeSlot = room.draftOrder[room.draftStepIdx];
  if (!activeSlot) return { ok: false, error: 'Draft already finished.' };

  const actor = room.players.find((p) => p.slotId === activeSlot);
  if (!actor) return { ok: false, error: 'No active player for this turn.' };
  if (!isTimeoutAuto && actor.clientId !== clientId) {
    return { ok: false, error: 'It is not your turn.' };
  }

  let targetIdx = cardIndex;
  if (isTimeoutAuto) {
    targetIdx = room.draftCards.findIndex((c) => c.pickedBySlotId === null);
  }
  if (
    targetIdx < 0 ||
    targetIdx >= room.draftCards.length ||
    room.draftCards[targetIdx].pickedBySlotId !== null
  ) {
    return { ok: false, error: 'Invalid card selection.' };
  }

  const card = room.draftCards[targetIdx];
  card.pickedBySlotId = activeSlot;
  card.pickedTeam = actor.team;
  card.pickedName = actor.name;

  if (!room.playerSlots[activeSlot]) {
    room.playerSlots[activeSlot] = [];
  }
  room.playerSlots[activeSlot].push({ kind: card.entry.kind, placed: false });

  room.draftStepIdx += 1;
  if (room.draftStepIdx >= room.draftOrder.length) {
    room.phase = 'placement';
    room.phaseTimeLeft = room.settings.turnDurationSec;
    room.placementSkippedSlots = [];
  } else {
    room.phaseTimeLeft = room.settings.draftPickSec;
  }
  return { ok: true };
}

function getActiveConnectedSlots(room: MultiRoomState): PlayerSlotId[] {
  return room.players.filter((p) => p.connected).map((p) => p.slotId);
}

export function areAllPlayersPlacementDone(room: MultiRoomState): boolean {
  const activeSlots = getActiveConnectedSlots(room);
  if (activeSlots.length === 0) return false;
  return activeSlots.every((slotId) => {
    if (room.placementSkippedSlots.includes(slotId)) return true;
    const slots = room.playerSlots[slotId] ?? [];
    return slots.length > 0 && slots.every((s) => s.placed);
  });
}

function enterMovePhase(room: MultiRoomState, nowMs: number = Date.now()): void {
  room.phase = 'move';
  room.phaseTimeLeft = room.settings.turnDurationSec;
  room.moveSkippedSlots = [];
  room.deathsThisTurn = {};
  room.poses = buildInitialPoses();
  for (const bomb of room.pendingBombs) {
    bomb.explodeAtMs = nowMs + 1250;
  }
  room.resetSeq += 1;
}

export function placeMultiBlock(
  room: MultiRoomState,
  clientId: string,
  slotIndex: number,
  x: number,
  z: number,
  rotationDeg: BlockRotationDeg,
  nowMs: number = Date.now(),
): { ok: boolean; error?: string; placedBlock?: ArenaBlock } {
  if (room.phase !== 'placement') return { ok: false, error: 'Not in placement phase.' };
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) return { ok: false, error: 'Player not found.' };

  const slots = room.playerSlots[player.slotId] ?? [];
  const chosenIdx =
    slotIndex >= 0 && slotIndex < slots.length && !slots[slotIndex].placed
      ? slotIndex
      : slots.findIndex((s) => !s.placed);
  if (chosenIdx < 0) return { ok: false, error: 'No remaining blocks to place.' };

  const slotItem = slots[chosenIdx];
  const kind = slotItem.kind;
  const eff = getEffectiveBlockSize(kind, rotationDeg);
  if (
    !canPlaceBlock(
      x,
      z,
      eff.width,
      eff.depth,
      room.blocks,
      kind,
      rotationDeg,
      eff.bottomY,
      eff.height,
    )
  ) {
    return { ok: false, error: 'Cannot place block at this position.' };
  }

  const block: ArenaBlock = {
    id: `m-${room.nextBlockSeq++}`,
    kind,
    x,
    z,
    width: eff.width,
    depth: eff.depth,
    height: eff.height,
    bottomY: eff.bottomY,
    rotationDeg,
    placedAtSec: room.simTimeSec,
    anchorX: x,
    anchorZ: z,
  };
  room.blocks.push(block);
  if (kind === 'bomb_4x6') {
    room.pendingBombs.push({ id: block.id, x: block.x, z: block.z, explodeAtMs: nowMs + 1250 });
  }
  if (shouldClearArenaForBlockLimit(room.blocks)) {
    room.blocks = [...ARENA_BLOCKS];
    room.roundRestorableBlocks = [];
    room.pendingBombs = [];
  }
  slotItem.placed = true;
  room.lastActivityMs = nowMs;

  if (areAllPlayersPlacementDone(room)) {
    enterMovePhase(room, nowMs);
  }
  return { ok: true, placedBlock: block };
}

export function skipMultiPlacement(
  room: MultiRoomState,
  clientId: string,
  nowMs: number = Date.now(),
): { ok: boolean; error?: string } {
  if (room.phase !== 'placement') return { ok: false, error: 'Not in placement phase.' };
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) return { ok: false, error: 'Player not found.' };

  if (!room.placementSkippedSlots.includes(player.slotId)) {
    room.placementSkippedSlots.push(player.slotId);
  }
  if (areAllPlayersPlacementDone(room)) {
    enterMovePhase(room, nowMs);
  }
  return { ok: true };
}

export function skipMultiMove(
  room: MultiRoomState,
  clientId: string,
): { ok: boolean; error?: string } {
  if (room.phase !== 'move') return { ok: false, error: 'Not in move phase.' };
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) return { ok: false, error: 'Player not found.' };

  if (!room.moveSkippedSlots.includes(player.slotId)) {
    room.moveSkippedSlots.push(player.slotId);
  }
  const active = getActiveConnectedSlots(room);
  if (active.length > 0 && active.every((s) => room.moveSkippedSlots.includes(s))) {
    const nextStarter: 'left' | 'right' = room.roundStarterTeam === 'left' ? 'right' : 'left';
    startMultiRound(room, room.round + 1, nextStarter);
  }
  return { ok: true };
}

export function recordMultiDeath(
  room: MultiRoomState,
  clientId: string,
): { ok: boolean; roundEnded: boolean; eliminated: boolean } {
  if (room.phase !== 'move') return { ok: false, roundEnded: false, eliminated: false };
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) return { ok: false, roundEnded: false, eliminated: false };

  const cur = room.deathsThisTurn[player.slotId] ?? 0;
  const nextCount = cur + 1;
  room.deathsThisTurn[player.slotId] = nextCount;
  const eliminated = nextCount >= room.settings.maxDeathsPerTurn;

  // Check if ALL active connected players have reached maxDeathsPerTurn
  const active = getActiveConnectedSlots(room);
  const allEliminated =
    active.length > 0 &&
    active.every((slotId) => (room.deathsThisTurn[slotId] ?? 0) >= room.settings.maxDeathsPerTurn);

  if (allEliminated) {
    const nextStarter: 'left' | 'right' = room.roundStarterTeam === 'left' ? 'right' : 'left';
    startMultiRound(room, room.round + 1, nextStarter);
    return { ok: true, roundEnded: true, eliminated };
  }
  return { ok: true, roundEnded: false, eliminated };
}

export function reportMultiGoalTouch(
  room: MultiRoomState,
  clientId: string,
): { ok: boolean; error?: string; matchFinished: boolean } {
  if (room.phase !== 'move') return { ok: false, error: 'Not in move phase.', matchFinished: false };
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) return { ok: false, error: 'Player not found.', matchFinished: false };
  if ((room.deathsThisTurn[player.slotId] ?? 0) >= room.settings.maxDeathsPerTurn) {
    return { ok: false, error: 'No lives left this round.', matchFinished: false };
  }

  const targetCube = player.team === 'left' ? GOAL_CUBE_SPEC.right : GOAL_CUBE_SPEC.left;
  const pose = room.poses[player.slotId];
  if (pose) {
    const dist = Math.hypot(pose.x - targetCube.x, pose.z - targetCube.z);
    if (dist > 6.5) {
      return { ok: false, error: 'Not close enough to the goal cube.', matchFinished: false };
    }
  }

  room.scores[player.team] += 1;
  if (room.scores[player.team] >= room.settings.targetScore) {
    room.phase = 'gameover';
    room.winnerTeam = player.team;
    return { ok: true, matchFinished: true };
  }

  const nextStarter: 'left' | 'right' = room.roundStarterTeam === 'left' ? 'right' : 'left';
  startMultiRound(room, room.round + 1, nextStarter);
  return { ok: true, matchFinished: false };
}

export function handleMultiWorldBlockDestroyed(
  room: MultiRoomState,
  blockId: string,
  cause: 'mine_step' | 'fragile_break',
): boolean {
  const idx = room.blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) return false;
  const block = room.blocks[idx];
  if (
    (cause === 'mine_step' && block.kind !== 'mine_1x1') ||
    (cause === 'fragile_break' && block.kind !== 'fragile_4x4')
  ) {
    return false;
  }
  room.blocks.splice(idx, 1);
  if (!room.roundRestorableBlocks.some((b) => b.id === block.id)) {
    room.roundRestorableBlocks.push({ ...block });
  }
  return true;
}

export function processPendingBombs(
  room: MultiRoomState,
  nowMs: number,
): Array<{ x: number; z: number }> {
  if (room.phase !== 'move') return [];
  const exploded: Array<{ x: number; z: number }> = [];
  for (let i = room.pendingBombs.length - 1; i >= 0; i--) {
    const bomb = room.pendingBombs[i];
    if (nowMs < bomb.explodeAtMs) continue;
    room.pendingBombs.splice(i, 1);
    exploded.push({ x: bomb.x, z: bomb.z });

    // Remove blocks intersecting bomb blast permanently (both active & restorable!)
    room.blocks = room.blocks.filter(
      (b) => b.id !== bomb.id && !doesBoxIntersectBombBlast(b, bomb.x, bomb.z),
    );
    room.roundRestorableBlocks = room.roundRestorableBlocks.filter(
      (b) => !doesBoxIntersectBombBlast(b, bomb.x, bomb.z),
    );
  }
  return exploded;
}

export function tickMultiRoomOneSecond(
  room: MultiRoomState,
  nowMs: number = Date.now(),
): boolean {
  if (room.phase === 'lobby' || room.phase === 'gameover') return false;
  room.simTimeSec += 1;

  if (room.phase === 'draft') {
    if (room.phaseTimeLeft > 0) {
      room.phaseTimeLeft -= 1;
    }
    if (room.phaseTimeLeft <= 0) {
      commitMultiDraftPick(room, '', -1, true);
    }
    return true;
  }

  if (room.phase === 'placement') {
    if (room.phaseTimeLeft > 0) {
      room.phaseTimeLeft -= 1;
    }
    if (room.phaseTimeLeft <= 0) {
      enterMovePhase(room, nowMs);
    }
    return true;
  }

  if (room.phase === 'move') {
    if (room.phaseTimeLeft > 0) {
      room.phaseTimeLeft -= 1;
    }
    if (room.phaseTimeLeft <= 0) {
      const nextStarter: 'left' | 'right' = room.roundStarterTeam === 'left' ? 'right' : 'left';
      startMultiRound(room, room.round + 1, nextStarter);
    }
    return true;
  }

  return false;
}

export function toPublicMultiRoomView(room: MultiRoomState): PublicMultiRoomView {
  return {
    code: room.code,
    hostClientId: room.hostClientId,
    teamMode: room.teamMode,
    settings: { ...room.settings },
    seaMode: room.seaMode,
    phase: room.phase,
    round: room.round,
    scores: { ...room.scores },
    winnerTeam: room.winnerTeam,
    players: room.players.map((p) => ({ ...p })),
    draftCards: room.draftCards.map((c) => ({ ...c })),
    currentDraftSlotId: room.draftOrder[room.draftStepIdx] ?? null,
    draftStepIdx: room.draftStepIdx,
    draftTotalSteps: room.draftOrder.length,
    phaseTimeLeft: room.phaseTimeLeft,
    playerSlots: Object.fromEntries(
      Object.entries(room.playerSlots).map(([k, v]) => [k, v.map((s) => ({ ...s }))]),
    ),
    placementSkippedSlots: [...room.placementSkippedSlots],
    moveSkippedSlots: [...room.moveSkippedSlots],
    deathsThisTurn: { ...room.deathsThisTurn },
    blocks: room.blocks.map((b) => ({ ...b })),
    restoreRoundSeq: room.restoreRoundSeq,
    resetSeq: room.resetSeq,
    chat: room.chat.map((m) => ({ ...m })),
  };
}
