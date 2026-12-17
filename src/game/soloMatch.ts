import {
  ARENA_BLOCKS,
  type ArenaBlock,
  BLACKHOLE_SPEC,
  BUILDABLE_CATALOG,
  type BlockRotationDeg,
  type BuildableBlockKind,
  type BuildableCatalogEntry,
  CROSSBOW_SPEC,
  FAN_SPEC,
  HALF_TERRAIN_L,
  HALF_TERRAIN_W,
  LAUNCHER_SPEC,
  MINE_SPEC,
  MOVEMENT_SPEC,
  PLAYER_SPEC,
  canPlaceBlock,
  checkHazardHit,
  clampBlockCenterToArena,
  computeBarrierHitDistance,
  computeDashEndPosition,
  computeSegmentWallHitDistance,
  distancePointToSegment2D,
  doesBoxIntersectBombBlast,
  getDirectionFromRotationDeg,
  getEffectiveBlockSize,
  getSpikeExtensionRatio,
  getSupportHeightAt,
  isGroundedForDash,
  isPointInsideBombBlast,
  isSpikeTrapActive,
  stepPlayerPosition,
} from './arenaPhysics.ts';
import {
  type RlDraftRole,
  type RlDraftState,
  type RlPlatformTactic,
  type RlPolicy,
  type RlTrapTactic,
  selectMoveActionFromPolicy,
  selectPlatformTacticFromPolicy,
  selectTrapTacticFromPolicy,
} from './rlPolicy.ts';

interface CachedGraphEdge {
  to: ArenaBlock;
  needsDash: boolean;
  cost: number;
  portalSrc?: ArenaBlock;
}

interface NavGraphCacheEntry {
  key: string;
  walkable: ArenaBlock[];
  trapFreeMap: Map<string, boolean>;
  openNowMap: Map<string, boolean>;
  safeLaneMap: Map<string, boolean>;
  adj: Map<string, CachedGraphEdge[]>;
  dijkstraCache: Map<
    string,
    {
      distCost: Map<string, number>;
      prevMap: Map<
        string,
        { from: string; needsDash: boolean; portalSrc?: ArenaBlock }
      >;
    }
  >;
}

const navGraphCacheMap = new Map<string, NavGraphCacheEntry>();

export type GameMode = 'test' | 'solo' | 'multi' | 'watch' | 'selfplay';
export type TeamMode = '1v1' | '2v2';
export type SoloPhase = 'draft' | 'placement' | 'move' | 'gameover';
export type DraftActor = 'player' | 'ai';

export interface MatchSettings {
  turnDurationSec: number; // 10..90, default 30
  draftPickSec: number; // 10..30, default 10
  targetScore: number; // 1..5, default 1
  maxDeathsPerTurn: number; // 1..5, default 3
}

export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
  turnDurationSec: 30,
  draftPickSec: 10,
  targetScore: 1,
  maxDeathsPerTurn: 3,
};

export function clampMatchSettings(partial?: Partial<MatchSettings>): MatchSettings {
  const clampInt = (
    val: unknown,
    min: number,
    max: number,
    fallback: number,
  ): number => {
    const num = typeof val === 'number' ? val : Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  };
  return {
    turnDurationSec: clampInt(
      partial?.turnDurationSec,
      10,
      90,
      DEFAULT_MATCH_SETTINGS.turnDurationSec,
    ),
    draftPickSec: clampInt(
      partial?.draftPickSec,
      10,
      30,
      DEFAULT_MATCH_SETTINGS.draftPickSec,
    ),
    targetScore: clampInt(
      partial?.targetScore,
      1,
      5,
      DEFAULT_MATCH_SETTINGS.targetScore,
    ),
    maxDeathsPerTurn: clampInt(
      partial?.maxDeathsPerTurn,
      1,
      5,
      DEFAULT_MATCH_SETTINGS.maxDeathsPerTurn,
    ),
  };
}

export interface GoalCubeDef {
  team: 'left' | 'right';
  x: number;
  z: number;
  bottomY: number;
  size: number;
}

export const GOAL_CUBE_SPEC: {
  size: number;
  bottomY: number;
  left: GoalCubeDef;
  right: GoalCubeDef;
} = {
  size: 1.0, // 1x1x1 unit
  bottomY: 4.55, // strictly higher than 4.5 units
  left: {
    team: 'left',
    x: -23.25, // on base_left [-24..-20], 0.25u clear of left barrier (-24)
    z: 0,
    bottomY: 4.55,
    size: 1.0,
  },
  right: {
    team: 'right',
    x: 23.25, // on base_right [+20..+24], 0.25u clear of right barrier (+24)
    z: 0,
    bottomY: 4.55,
    size: 1.0,
  },
};

export const SOLO_MATCH_SPEC = {
  turnDurationSec: 30,
  draftPickSec: 10,
  draftCardCount: 6,
  minPlatformCards: 2,
  picksPerPlayer: 2,
  bombSpawnChance: Number((4 / 17).toFixed(4)),
} as const;

export interface DraftCardState {
  entry: BuildableCatalogEntry;
  pickedBy: DraftActor | null;
  pickedSlotId?: string | null;
  pickedTeam?: 'left' | 'right' | null;
  pickedName?: string | null;
}

export function didTouchGoalCube(
  px: number,
  py: number,
  pz: number,
  radius: number,
  height: number,
  cube: GoalCubeDef,
): boolean {
  const cubeTopY = cube.bottomY + cube.size;
  if (py > cubeTopY + 0.05 || py + height < cube.bottomY - 0.12) {
    return false;
  }
  const half = cube.size / 2;
  const cx = Math.max(cube.x - half, Math.min(px, cube.x + half));
  const cz = Math.max(cube.z - half, Math.min(pz, cube.z + half));
  const dist = Math.hypot(px - cx, pz - cz);
  return dist <= radius + 0.08;
}

export function generateDraftPool(
  rng: () => number = Math.random,
): BuildableCatalogEntry[] {
  const platforms = BUILDABLE_CATALOG.filter((e) => e.category === 'platform');
  const others = BUILDABLE_CATALOG.filter((e) => e.category !== 'platform');

  const shuffleInPlace = <T,>(arr: T[]): T[] => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  };

  const shuffledPlatforms = shuffleInPlace([...platforms]);
  const guaranteedPlatforms = shuffledPlatforms.slice(
    0,
    SOLO_MATCH_SPEC.minPlatformCards,
  );

  const remainingSlots =
    SOLO_MATCH_SPEC.draftCardCount - guaranteedPlatforms.length; // 4
  const remainingCandidates = shuffleInPlace([
    ...shuffledPlatforms.slice(SOLO_MATCH_SPEC.minPlatformCards),
    ...others,
  ]);
  const selectedRemaining = remainingCandidates.slice(0, remainingSlots);

  return shuffleInPlace([...guaranteedPlatforms, ...selectedRemaining]);
}

function getWalkableDecks(blocks: readonly ArenaBlock[]): ArenaBlock[] {
  return blocks.filter(
    (b) =>
      b.height === 4 &&
      b.kind !== 'crossbow_1x1' &&
      b.kind !== 'fire_1x1' &&
      b.kind !== 'bot_16x24' &&
      b.kind !== 'teleporter_1x1' &&
      b.kind !== 'mine_1x1' &&
      b.kind !== 'bomb_4x6' &&
      b.kind !== 'blackhole_1x1',
  );
}

export function isBlockTrapFreeForLanding(
  block: ArenaBlock,
  allBlocks: readonly ArenaBlock[],
): boolean {
  if (
    block.kind === 'spike_4x4' ||
    block.kind === 'spinner_4x4' ||
    block.kind === 'barbed_4x4'
  ) {
    return false;
  }
  for (const other of allBlocks) {
    if (other.id === block.id) continue;
    const isDangerOverlay =
      other.kind === 'barbed_4x4' ||
      other.kind === 'mine_1x1' ||
      other.kind === 'blackhole_1x1' ||
      other.kind === 'bot_16x24' ||
      other.kind === 'fire_1x1' ||
      other.kind === 'crossbow_1x1' ||
      other.kind === 'bomb_4x6';
    if (!isDangerOverlay) continue;
    if (other.kind === 'bomb_4x6') {
      if (doesBoxIntersectBombBlast(block, other.x, other.z)) return false;
      continue;
    }
    const pad = other.kind === 'blackhole_1x1' ? 0.9 : 0.25;
    const overlapX =
      Math.abs(other.x - block.x) <= block.width / 2 + other.width / 2 + pad;
    const overlapZ =
      Math.abs(other.z - block.z) <= block.depth / 2 + other.depth / 2 + pad;
    if (overlapX && overlapZ) return false;
  }
  return true;
}

function hasNoTopOverlayOnDeck(
  block: ArenaBlock,
  allBlocks: readonly ArenaBlock[],
): boolean {
  for (const other of allBlocks) {
    if (other.id === block.id) continue;
    const isOverlay =
      other.kind === 'barbed_4x4' ||
      other.kind === 'mine_1x1' ||
      other.kind === 'blackhole_1x1' ||
      other.kind === 'bot_16x24' ||
      other.kind === 'fire_1x1' ||
      other.kind === 'crossbow_1x1' ||
      other.kind === 'bomb_4x6' ||
      other.kind === 'wall_air' ||
      other.kind === 'fan_wall';
    if (!isOverlay) continue;
    if (other.kind === 'bomb_4x6') {
      if (doesBoxIntersectBombBlast(block, other.x, other.z)) return false;
      continue;
    }
    const pad = other.kind === 'blackhole_1x1' ? 0.9 : 0.2;
    const overlapX =
      Math.abs(other.x - block.x) <= block.width / 2 + other.width / 2 + pad;
    const overlapZ =
      Math.abs(other.z - block.z) <= block.depth / 2 + other.depth / 2 + pad;
    if (overlapX && overlapZ) return false;
  }
  return true;
}

export function isSpikeSafeForWindow(
  block: Pick<ArenaBlock, 'kind' | 'placedAtSec'>,
  simTimeSec: number,
  windowSec: number = 0.55,
): boolean {
  if (block.kind !== 'spike_4x4') return true;
  const steps = Math.max(2, Math.ceil(windowSec / 0.08));
  for (let i = 0; i <= steps; i++) {
    const t = simTimeSec + (windowSec * i) / steps;
    const elapsed = Math.max(0, t - block.placedAtSec);
    if (getSpikeExtensionRatio(elapsed) > 0.1) return false;
  }
  return true;
}

function isPointOutsideSpinnerSweep(
  px: number,
  pz: number,
  spinner: Pick<ArenaBlock, 'x' | 'z'>,
): boolean {
  return Math.hypot(px - spinner.x, pz - spinner.z) >= 1.92;
}

export function isPlatformOpenTopped(
  block: ArenaBlock,
  allBlocks: readonly ArenaBlock[],
  simTimeSec?: number,
): boolean {
  if (block.kind === 'spike_4x4') {
    if (simTimeSec === undefined) return false;
    return (
      hasNoTopOverlayOnDeck(block, allBlocks) &&
      isSpikeSafeForWindow(block, simTimeSec, 0.55)
    );
  }
  if (!isBlockTrapFreeForLanding(block, allBlocks)) return false;
  // Also reject platforms obstructed by aerial walls or fans standing over the deck
  for (const other of allBlocks) {
    if (other.id === block.id) continue;
    if (other.kind !== 'wall_air' && other.kind !== 'fan_wall') continue;
    const overlapX =
      Math.abs(other.x - block.x) <= block.width / 2 + other.width / 2 + 0.15;
    const overlapZ =
      Math.abs(other.z - block.z) <= block.depth / 2 + other.depth / 2 + 0.15;
    if (overlapX && overlapZ) return false;
  }
  return true;
}

export function isWithinForward120Cone(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): boolean {
  // Right-side bot advances toward -X (Left bot uses mirrored coordinates)
  const fwd = -(toX - fromX);
  const lat = Math.abs(toZ - fromZ);
  return fwd > 0.25 && lat <= fwd * Math.tan(Math.PI / 3) + 0.05; // +/- 60 deg = 120 deg cone
}

function getBoxEdgeGap(
  a: Pick<ArenaBlock, 'x' | 'z' | 'width' | 'depth'>,
  b: Pick<ArenaBlock, 'x' | 'z' | 'width' | 'depth'>,
): number {
  const gapX = Math.max(0, Math.abs(a.x - b.x) - (a.width + b.width) / 2);
  const gapZ = Math.max(0, Math.abs(a.z - b.z) - (a.depth + b.depth) / 2);
  return Math.hypot(gapX, gapZ);
}

function getWestwardConnectedBridge(blocks: readonly ArenaBlock[]): {
  minEdgeX: number;
  decks: ArenaBlock[];
  frontierDeck: ArenaBlock;
} {
  const walkable = getWalkableDecks(blocks);
  const visited = new Set<string>(['right']);
  const queue: ArenaBlock[] = [];
  const start = walkable.find((b) => b.id === 'right') ?? ARENA_BLOCKS[1];
  queue.push(start);
  const decks: ArenaBlock[] = [];
  let minEdgeX = start.x - start.width / 2;
  let frontierDeck = start;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    decks.push(cur);
    const leftEdge = cur.x - cur.width / 2;
    if (leftEdge < minEdgeX) {
      minEdgeX = leftEdge;
      frontierDeck = cur;
    }

    for (const nxt of walkable) {
      if (visited.has(nxt.id)) continue;
      if (getBoxEdgeGap(cur, nxt) <= 4.3) {
        visited.add(nxt.id);
        queue.push(nxt);
      }
    }
  }
  return { minEdgeX, decks, frontierDeck };
}

export function getWestwardBridgeProgress(blocks: readonly ArenaBlock[]): number {
  return getWestwardConnectedBridge(blocks).minEdgeX;
}

export function getEastwardBridgeProgress(blocks: readonly ArenaBlock[]): number {
  const walkable = getWalkableDecks(blocks);
  const visited = new Set<string>(['left']);
  const queue: ArenaBlock[] = [];
  const start = walkable.find((b) => b.id === 'left') ?? ARENA_BLOCKS[0];
  queue.push(start);
  let maxEdgeX = start.x + start.width / 2;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const rightEdge = cur.x + cur.width / 2;
    if (rightEdge > maxEdgeX) maxEdgeX = rightEdge;

    for (const nxt of walkable) {
      if (visited.has(nxt.id)) continue;
      const gapX = Math.max(
        0,
        Math.abs(cur.x - nxt.x) - (cur.width + nxt.width) / 2,
      );
      const gapZ = Math.max(
        0,
        Math.abs(cur.z - nxt.z) - (cur.depth + nxt.depth) / 2,
      );
      if (Math.hypot(gapX, gapZ) <= 4.3) {
        visited.add(nxt.id);
        queue.push(nxt);
      }
    }
  }
  return maxEdgeX;
}

function getObstacleBlockerValue(block: ArenaBlock): number {
  switch (block.kind) {
    case 'wall_air':
    case 'barbed_4x4':
    case 'spike_4x4':
    case 'spinner_4x4':
    case 'blackhole_1x1':
    case 'fire_1x1':
    case 'crossbow_1x1':
    case 'mine_1x1':
    case 'bot_16x24':
      return 3.5;
    case 'sticky_4x4':
    case 'fan_wall':
      return 2.0;
    default:
      return 0;
  }
}

export function classifyDraftState(existingBlocks: readonly ArenaBlock[]): RlDraftState {
  const minReachX = getWestwardBridgeProgress(existingBlocks);
  const forwardBlocked = existingBlocks.some(
    (b) =>
      b.kind !== 'base_left' &&
      b.kind !== 'base_right' &&
      getObstacleBlockerValue(b) > 0 &&
      b.x < minReachX + 1 &&
      b.x >= minReachX - 6.5 &&
      Math.abs(b.z) <= 4,
  );
  if (forwardBlocked) return 'blocked_lane';

  const ownSideTraps = existingBlocks.filter(
    (b) =>
      b.kind !== 'base_left' &&
      b.kind !== 'base_right' &&
      getObstacleBlockerValue(b) > 0 &&
      b.x >= -2 &&
      Math.abs(b.z) <= 7,
  ).length;
  if (ownSideTraps >= 2) return 'under_trap_pressure';

  if (minReachX <= -11) return 'goal_push';
  if (minReachX <= 4) return 'mid_race';
  return 'opening';
}

export function classifyDraftStateForTeam(
  team: 'left' | 'right',
  existingBlocks: readonly ArenaBlock[],
): RlDraftState {
  if (team === 'right') return classifyDraftState(existingBlocks);
  return classifyDraftState(existingBlocks.map(mirrorBlockAcrossX));
}

export function pickAiDraftCard(
  cards: readonly DraftCardState[],
  existingBlocks: readonly ArenaBlock[],
  aiPickedKinds: readonly BuildableBlockKind[],
  rng: () => number = Math.random,
  rlPolicy: RlPolicy | null = null,
): number {
  const available = cards
    .map((c, idx) => ({ c, idx }))
    .filter((item) => item.c.pickedBy === null);
  if (available.length === 0) return -1;

  const eps = rlPolicy ? Math.max(0, Math.min(1, rlPolicy.epsilon)) : 0;
  if (rlPolicy && eps > 0.01 && rng() < eps) {
    // Pure ε-greedy exploration: zero-knowledge bots explore cards uniformly
    const pick = available[Math.floor(rng() * available.length)];
    return pick.idx;
  }

  const minReachX = getWestwardBridgeProgress(existingBlocks);
  const needsBridge = minReachX > -17.5;
  const aiAlreadyHasPlatform = aiPickedKinds.some(
    (k) => BUILDABLE_CATALOG.find((e) => e.kind === k)?.category === 'platform',
  );
  const aiAlreadyHasTrap = aiPickedKinds.some((k) => {
    const cat = BUILDABLE_CATALOG.find((e) => e.kind === k)?.category;
    return (
      cat === 'trap' ||
      k === 'wall_air' ||
      k === 'fan_wall' ||
      k === 'blackhole_1x1' ||
      k === 'bot_16x24'
    );
  });
  const ownSideTrapsCount = existingBlocks.filter(
    (b) =>
      b.kind !== 'base_left' &&
      b.kind !== 'base_right' &&
      getObstacleBlockerValue(b) > 0 &&
      b.x >= -4 &&
      Math.abs(b.z) <= 7,
  ).length;
  const forwardObstacleBlocking = existingBlocks.some(
    (b) =>
      b.kind !== 'base_left' &&
      b.kind !== 'base_right' &&
      getObstacleBlockerValue(b) > 0 &&
      b.x < minReachX + 1 &&
      b.x >= minReachX - 6.5 &&
      Math.abs(b.z) <= 4,
  );
  const openPlayerDecks = existingBlocks.filter(
    (b) =>
      b.height === 4 &&
      b.kind !== 'base_left' &&
      b.kind !== 'base_right' &&
      b.x <= 8 &&
      isBlockTrapFreeForLanding(b, existingBlocks),
  ).length;
  const solidAddonDecks = existingBlocks.filter(
    (b) =>
      (b.kind === 'flat_4x4' ||
        b.kind === 'flat_2x6' ||
        b.kind === 'sticky_4x4' ||
        b.kind === 'ice_4x4') &&
      b.x <= 8 &&
      isBlockTrapFreeForLanding(b, existingBlocks),
  ).length;
  const unpairedPortal =
    existingBlocks.filter((b) => b.kind === 'teleporter_1x1').length % 2 === 1;

  const draftState = rlPolicy ? classifyDraftState(existingBlocks) : 'opening';
  const learnedBlend = rlPolicy ? 1 - eps : 0;

  let bestIdx = available[0].idx;
  let bestScore = -Infinity;

  for (const { c, idx } of available) {
    const k = c.entry.kind;
    let baseScore = rng() * 0.45;

    if (c.entry.category === 'platform') {
      if (forwardObstacleBlocking) baseScore += 12.5;
      else if (needsBridge && !aiAlreadyHasPlatform) baseScore += 12.0;
      else if (needsBridge && !aiAlreadyHasTrap) baseScore += minReachX > -8 ? 5.6 : 4.2;
      else if (needsBridge) baseScore += 7.5;
      else baseScore += 2.2;

      if (k === 'flat_2x6') baseScore += 3.0;
      else if (k === 'flat_4x4') baseScore += 2.6;
      else if (k === 'moving_2x2') baseScore += 1.6;
      else if (k === 'ice_4x4') baseScore += 1.2;
      else if (k === 'fragile_4x4') baseScore += 0.9;
    } else if (c.entry.category === 'trap') {
      let baseTrap =
        needsBridge && !aiAlreadyHasPlatform
          ? 2.5
          : !aiAlreadyHasTrap
            ? 7.8
            : 5.8;
      if (k === 'crossbow_1x1') baseTrap += 2.6;
      else if (k === 'spike_4x4') baseTrap += 2.3;
      else if (k === 'spinner_4x4') baseTrap += 2.2;
      else if (k === 'fire_1x1') baseTrap += 2.0;
      else if (k === 'barbed_4x4') baseTrap += openPlayerDecks > 0 ? 2.5 : -3.5;
      else if (k === 'mine_1x1') baseTrap += solidAddonDecks > 0 ? 2.6 : -4.0;
      baseScore += Math.max(0, baseTrap);
    } else {
      const baseSpecial =
        needsBridge && !aiAlreadyHasPlatform
          ? 2.0
          : !aiAlreadyHasTrap
            ? 6.6
            : 5.2;
      baseScore += baseSpecial;
      if (k === 'bomb_4x6') {
        baseScore += ownSideTrapsCount >= 2 ? 16.0 : ownSideTrapsCount === 1 ? 11.0 : 7.0;
      } else if (k === 'launcher_4x4') baseScore += needsBridge ? 3.8 : 2.2;
      else if (k === 'wall_air') baseScore += 2.3;
      else if (k === 'bot_16x24') baseScore += solidAddonDecks > 0 ? 2.6 : -3.5;
      else if (k === 'blackhole_1x1') baseScore += 2.2;
      else if (k === 'fan_wall') baseScore += openPlayerDecks > 0 ? 2.5 : 1.6;
      else if (k === 'teleporter_1x1') baseScore += unpairedPortal ? 4.5 : 2.0;
    }

    let score = baseScore;
    if (rlPolicy) {
      const qStateCard = rlPolicy.draftValues[draftState]?.[k] ?? 0;
      const role: RlDraftRole =
        k === 'bomb_4x6'
          ? 'pick_bomb'
          : c.entry.category === 'platform'
            ? aiAlreadyHasPlatform
              ? 'pick2_bridge'
              : 'pick1_bridge'
            : aiAlreadyHasPlatform
              ? 'pick2_trap'
              : 'pick1_utility';
      const roleLogit = rlPolicy.draftRoleLogits[role] ?? 0;
      // Blend learned Actor-Critic contextual draft preference as exploration decreases
      score = baseScore * (0.65 + 0.35 * eps) + (qStateCard * 2.4 + roleLogit * 1.4) * learnedBlend;
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
}

export interface PlannedPlacement {
  x: number;
  z: number;
  rotationDeg: BlockRotationDeg;
}

export function planAiBlockPlacement(
  kind: BuildableBlockKind,
  existingBlocks: readonly ArenaBlock[],
  rng: () => number = Math.random,
  rlPolicy: RlPolicy | null = null,
  preferredTactic?: RlPlatformTactic | RlTrapTactic,
): PlannedPlacement | null {
  const entry = BUILDABLE_CATALOG.find((e) => e.kind === kind)!;
  const candidateRotations: BlockRotationDeg[] = entry.rotatable
    ? [180, 90, 270, 0]
    : [0];

  const tryCandidate = (
    rawX: number,
    rawZ: number,
    rot: BlockRotationDeg,
  ): PlannedPlacement | null => {
    const eff = getEffectiveBlockSize(kind, rot);
    const stepX = kind === 'bot_16x24' ? Math.round(rawX * 2) / 2 : Math.round(rawX);
    const stepZ = kind === 'bot_16x24' ? Math.round(rawZ * 2) / 2 : Math.round(rawZ);
    const clamped = clampBlockCenterToArena(stepX, stepZ, eff.width, eff.depth);
    if (
      canPlaceBlock(
        clamped.x,
        clamped.z,
        eff.width,
        eff.depth,
        existingBlocks,
        kind,
        rot,
        eff.bottomY,
        eff.height,
      )
    ) {
      return { x: clamped.x, z: clamped.z, rotationDeg: rot };
    }
    return null;
  };

  const walkable = getWalkableDecks(existingBlocks);
  const minReachX = getWestwardBridgeProgress(existingBlocks);
  const playerReachX = getEastwardBridgeProgress(existingBlocks);
  const jitterZ = rng() < 0.5 ? [0, -2, 2, -4, 4, -6, 6] : [0, 2, -2, 4, -4, 6, -6];

  // Early zero-knowledge RL exploration during block placement
  const placeEps = rlPolicy ? Math.max(0, Math.min(1, rlPolicy.epsilon)) : 0;
  if (placeEps > 0.35 && rng() < placeEps * 0.35) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const randX = Math.round((rng() * 34 - 17) / 2) * 2;
      const randZ = Math.round((rng() * 16 - 8) / 2) * 2;
      const randRot = candidateRotations[Math.floor(rng() * candidateRotations.length)];
      const randHit = tryCandidate(randX, randZ, randRot);
      if (randHit) return randHit;
    }
  }

  // 1. Bomb: aggressively destroy enemy traps/hazards, or blow up enemy bridge/forward decks!
  if (kind === 'bomb_4x6') {
    let bestBomb: PlannedPlacement | null = null;
    let bestScore = -Infinity;

    const ownSideTraps = existingBlocks.filter(
      (b) =>
        b.kind !== 'base_left' &&
        b.kind !== 'base_right' &&
        b.x >= -4 &&
        getObstacleBlockerValue(b) > 0,
    );

    const bombPts: Array<[number, number]> = [];
    const addedKeys = new Set<string>();
    const pushBombPt = (px: number, pz: number) => {
      const rx = Math.round(px);
      const rz = Math.round(pz);
      const key = `${rx},${rz}`;
      if (addedKeys.has(key)) return;
      addedKeys.add(key);
      bombPts.push([rx, rz]);
    };

    // Scan offsets around each trap on own side
    for (const trap of ownSideTraps) {
      for (const dx of [0, -1.5, 1.5, -2, 2, -2.5, 2.5]) {
        for (const dz of [0, -1.5, 1.5, -2, 2, -2.5, 2.5]) {
          pushBombPt(trap.x + dx, trap.z + dz);
        }
      }
    }

    // Scan grid on own side
    for (let cx = 0; cx <= 20; cx += 2) {
      for (let cz = -8; cz <= 8; cz += 2) {
        pushBombPt(cx, cz);
      }
    }

    // Scan enemy side traps
    const enemyTraps = existingBlocks.filter(
      (b) =>
        b.kind !== 'base_left' &&
        b.kind !== 'base_right' &&
        b.x < -4 &&
        getObstacleBlockerValue(b) > 0,
    );
    for (const trap of enemyTraps) {
      for (const dx of [0, -1.5, 1.5, -2, 2]) {
        for (const dz of [0, -1.5, 1.5, -2, 2]) {
          pushBombPt(trap.x + dx, trap.z + dz);
        }
      }
    }

    // If few/no traps exist, target opponent's forward bridge decks to blow them up!
    const enemyDecks = existingBlocks.filter(
      (b) =>
        b.kind !== 'base_left' &&
        b.kind !== 'base_right' &&
        b.x <= 2 &&
        b.height === 4,
    );
    for (const deck of enemyDecks) {
      for (const dx of [0, -1.5, 1.5, -2, 2]) {
        for (const dz of [0, -1.5, 1.5, -2, 2]) {
          pushBombPt(deck.x + dx, deck.z + dz);
        }
      }
    }

    for (let cx = -2; cx >= -18; cx -= 2) {
      for (let cz = -6; cz <= 6; cz += 2) {
        pushBombPt(cx, cz);
      }
    }

    for (const [bx, bz] of bombPts) {
      const cand = tryCandidate(bx, bz, 0);
      if (!cand) continue;

      let score = 0;
      let ownTrapsDestroyed = 0;
      let otherTrapsDestroyed = 0;
      let enemyDecksDestroyed = 0;

      for (const b of existingBlocks) {
        if (b.kind === 'base_left' || b.kind === 'base_right') continue;
        if (!doesBoxIntersectBombBlast(b, cand.x, cand.z)) continue;

        const trapVal = getObstacleBlockerValue(b);
        if (trapVal > 0) {
          if (b.x >= -4) {
            ownTrapsDestroyed++;
            score += trapVal * 12.0; // Massive score for clearing own-side traps!
          } else {
            otherTrapsDestroyed++;
            score += trapVal * 2.5;
          }
        } else if (b.x >= 0) {
          // Own clean bridge platform destroyed penalty
          score -= 1.8;
        } else {
          // Destroying enemy bridge platform / structure is highly rewarding!
          enemyDecksDestroyed++;
          score += 7.5;
        }
      }

      // High reward for multi-trap cluster detonations on own side
      if (ownTrapsDestroyed >= 2) {
        score += ownTrapsDestroyed * 20.0;
      }

      if (score > bestScore) {
        bestScore = score;
        bestBomb = cand;
      }
    }

    if (bestBomb && bestScore > 0.1) return bestBomb;

    // Guaranteed fallback: place bomb on enemy side / center advance corridor
    for (let bx = Math.round(playerReachX + 2); bx >= -18; bx -= 2) {
      for (const bz of jitterZ) {
        const cand = tryCandidate(bx, bz, 0);
        if (cand) return cand;
      }
    }
  }

  // 2. Teleporter: NEVER place side-by-side! Spaced far across arena (>=14u apart, >=10u from any portal)
  if (kind === 'teleporter_1x1') {
    const existingPortals = existingBlocks.filter((b) => b.kind === 'teleporter_1x1');
    const isSecondOfPair = existingPortals.length % 2 === 1;

    const candidateDecks = [...existingBlocks].filter(
      (b) =>
        b.height === 4 &&
        b.kind !== 'base_left' &&
        b.kind !== 'base_right' &&
        b.kind !== 'spike_4x4' &&
        b.kind !== 'spinner_4x4' &&
        b.kind !== 'barbed_4x4',
    );

    let bestPortal: PlannedPlacement | null = null;
    let bestPortalScore = -Infinity;

    for (const deck of candidateDecks) {
      for (const ox of [0, -1, 1, -0.5, 0.5]) {
        for (const oz of [0, -1, 1, -0.5, 0.5]) {
          const hit = tryCandidate(deck.x + ox, deck.z + oz, 0);
          if (!hit) continue;

          // RULE: NEVER place within 10 units of ANY existing portal!
          const minDistToAny = existingPortals.reduce(
            (min, p) => Math.min(min, Math.hypot(hit.x - p.x, hit.z - p.z)),
            Infinity,
          );
          if (minDistToAny < 10.0) continue;

          let score = 0;
          if (isSecondOfPair) {
            // Second portal: MUST pair with last portal and be far across arena (>=14u, opposite half)
            const partner = existingPortals[existingPortals.length - 1];
            const distToPartner = Math.hypot(hit.x - partner.x, hit.z - partner.z);
            if (distToPartner < 14.0) continue;
            score = distToPartner * 2.0 - hit.x * 2.5;
          } else {
            // First portal: prefer close to AI home base (+X, e.g. x >= 8)
            score = hit.x * 2.5 - Math.abs(hit.z) * 0.5;
          }

          if (score > bestPortalScore) {
            bestPortalScore = score;
            bestPortal = hit;
          }
        }
      }
    }

    if (bestPortal) return bestPortal;
  }

  // 3. Deck-top traps (mine, bot, barbed wire): prioritize opponent's open-top platforms (x <= 8)
  if (kind === 'mine_1x1' || kind === 'bot_16x24' || kind === 'barbed_4x4') {
    const openOpponentDecks = [...existingBlocks]
      .filter(
        (b) =>
          b.height === 4 &&
          b.kind !== 'base_left' &&
          b.kind !== 'base_right',
      )
      .sort((a, b) => {
        const aFree = isBlockTrapFreeForLanding(a, existingBlocks) ? 0 : 1;
        const bFree = isBlockTrapFreeForLanding(b, existingBlocks) ? 0 : 1;
        if (aFree !== bFree) return aFree - bFree;
        const aOpp = a.x <= 6 ? 0 : 1;
        const bOpp = b.x <= 6 ? 0 : 1;
        if (aOpp !== bOpp) return aOpp - bOpp;
        return a.x - b.x;
      });

    for (const deck of openOpponentDecks) {
      if (kind === 'barbed_4x4') {
        for (const [ox, oz] of [[0, 0], [-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]]) {
          const hit = tryCandidate(deck.x + ox, deck.z + oz, 0);
          if (hit) return hit;
        }
      } else {
        for (const ox of [0, -1, 1, -0.5, 0.5]) {
          for (const oz of [0, -1, 1, -0.5, 0.5]) {
            const hit = tryCandidate(deck.x + ox, deck.z + oz, 0);
            if (hit) return hit;
          }
        }
      }
    }
  }

  // 4. Launcher: point westward (-X, 180 deg) so 8u landing hits an open walkable platform/base!
  if (kind === 'launcher_4x4') {
    let bestLauncher: PlannedPlacement | null = null;
    let bestLauncherScore = -Infinity;

    for (let x = Math.round(minReachX + 2); x >= -16; x -= 1) {
      for (const z of jitterZ) {
        const cand = tryCandidate(x, z, 180);
        if (!cand) continue;
        const landX = cand.x - LAUNCHER_SPEC.distance;
        const landZ = cand.z;
        const landingDeck = walkable.find(
          (w) =>
            Math.abs(landX - w.x) <= w.width / 2 - 0.1 &&
            Math.abs(landZ - w.z) <= w.depth / 2 - 0.1 &&
            isBlockTrapFreeForLanding(w, existingBlocks),
        );
        const gapFromBridge = Math.max(0, minReachX - (cand.x + 2));
        if (gapFromBridge > 4.2) continue;

        let score = (landingDeck ? 25 : 5) - cand.x * 0.6 - Math.abs(cand.z) * 0.25;
        if (landingDeck?.id === 'left') score += 18;
        if (score > bestLauncherScore) {
          bestLauncherScore = score;
          bestLauncher = cand;
        }
      }
    }
    if (bestLauncher) return bestLauncher;
  }

  // 5. Platforms:
  if (entry.category === 'platform') {
    const bridge = getWestwardConnectedBridge(existingBlocks);
    const isReachableFromBridge = (
      x: number,
      z: number,
      width: number,
      depth: number,
    ): boolean =>
      bridge.decks.some(
        (d) => getBoxEdgeGap(d, { x, z, width, depth }) <= 4.15,
      );

    // 5a. Check if there is an obstacle or dangerous trap blocking the AI's forward bridge path!
    // If so, place a lateral bypass platform above or below the choke point so the bot can detour cleanly!
    const forwardObstacles = existingBlocks.filter(
      (b) =>
        b.kind !== 'base_left' &&
        b.kind !== 'base_right' &&
        b.x <= minReachX + 2.5 &&
        b.x >= minReachX - 6.5 &&
        Math.abs(b.z - bridge.frontierDeck.z) <= 5.5 &&
        (getObstacleBlockerValue(b) > 0 ||
          (b.height === 4 && !isBlockTrapFreeForLanding(b, existingBlocks))),
    );

    if (forwardObstacles.length > 0) {
      const blockedObs = forwardObstacles.sort((a, b) => a.x - b.x)[0];
      const preferredRots: BlockRotationDeg[] =
        kind === 'flat_2x6' ? [0, 180, 90, 270] : [0];
      const bypassZOffsets =
        blockedObs.z >= 0
          ? [
              blockedObs.z - 4.0,
              blockedObs.z - 5.0,
              blockedObs.z - 3.5,
              blockedObs.z + 4.0,
              blockedObs.z + 5.0,
            ]
          : [
              blockedObs.z + 4.0,
              blockedObs.z + 5.0,
              blockedObs.z + 3.5,
              blockedObs.z - 4.0,
              blockedObs.z - 5.0,
            ];
      const bypassXOffsets = [
        blockedObs.x - 1.5,
        blockedObs.x,
        blockedObs.x - 3.0,
        minReachX - 2.0,
      ].filter((bx) => bx <= minReachX + 0.5);

      for (const bz of bypassZOffsets) {
        for (const bx of bypassXOffsets) {
          for (const rot of preferredRots) {
            const hit = tryCandidate(bx, bz, rot);
            if (hit && hit.x <= minReachX + 1.0) {
              const eff = getEffectiveBlockSize(kind, rot);
              if (!isReachableFromBridge(hit.x, hit.z, eff.width, eff.depth)) {
                continue;
              }
              const testDeck: ArenaBlock = {
                id: 'tmp_bypass',
                kind,
                x: hit.x,
                z: hit.z,
                width: eff.width,
                depth: eff.depth,
                height: eff.height,
                bottomY: eff.bottomY,
                rotationDeg: hit.rotationDeg,
                placedAtSec: 0,
              };
              if (isBlockTrapFreeForLanding(testDeck, existingBlocks)) {
                return hit;
              }
            }
          }
        }
      }
    }

    // 5b. Check if an existing westward launcher needs an 8u landing platform
    const launchers = existingBlocks.filter((b) => b.kind === 'launcher_4x4');
    for (const ln of launchers) {
      const dir = getDirectionFromRotationDeg(ln.rotationDeg);
      if (dir.x > 0) continue;
      const targetX = ln.x + dir.x * LAUNCHER_SPEC.distance;
      const targetZ = ln.z + dir.z * LAUNCHER_SPEC.distance;
      const hasLanding = walkable.some(
        (w) =>
          Math.abs(targetX - w.x) <= w.width / 2 &&
          Math.abs(targetZ - w.z) <= w.depth / 2,
      );
      if (!hasLanding) {
        const preferredRots: BlockRotationDeg[] =
          kind === 'flat_2x6' ? [90, 270, 0, 180] : [0];
        for (const rot of preferredRots) {
          const hit = tryCandidate(targetX, targetZ, rot);
          if (hit) return hit;
        }
      }
    }

    // 5c. Extend bridge westward from frontier deck with intentional dash spacing (2.0 - 3.5u gaps)
    const preferredRots: BlockRotationDeg[] =
      kind === 'flat_2x6'
        ? [90, 270, 0, 180]
        : kind === 'moving_2x2'
          ? [180, 90, 270]
          : [0];
    const platTactic: RlPlatformTactic =
      preferredTactic === 'dash_gap' ||
      preferredTactic === 'safe_close' ||
      preferredTactic === 'flank_lateral'
        ? preferredTactic
        : rlPolicy
          ? selectPlatformTacticFromPolicy(rlPolicy, forwardObstacles.length > 0, rng)
          : 'dash_gap';
    const dashGaps =
      kind === 'moving_2x2'
        ? [3.5, 3, 2.5, 1.5]
        : platTactic === 'safe_close'
          ? [1.5, 2, 0, 1, 3, 3.5]
          : [3, 2, 3.5, 1, 0];
    const fz = Math.round(bridge.frontierDeck.z);
    const frontierZs =
      platTactic === 'flank_lateral'
        ? [fz + 4, fz - 4, fz, ...jitterZ]
        : [fz, ...jitterZ.map((z) => fz + z), ...jitterZ];

    for (const gap of dashGaps) {
      for (const zOff of frontierZs) {
        for (const rot of preferredRots) {
          const eff = getEffectiveBlockSize(kind, rot);
          const tx =
            kind === 'moving_2x2'
              ? Math.max(-14, minReachX - gap - eff.width / 2)
              : Math.max(-20, minReachX - gap - eff.width / 2);
          const hit = tryCandidate(tx, zOff, rot);
          if (hit && isReachableFromBridge(hit.x, hit.z, eff.width, eff.depth)) {
            return hit;
          }
        }
      }
    }
    // 5d. Systematic forward extension towards left base (-X)
    for (let x = Math.min(14, Math.round(minReachX - 1.5)); x >= -20; x -= 1) {
      for (const zOff of frontierZs) {
        for (const rot of preferredRots) {
          const eff = getEffectiveBlockSize(kind, rot);
          const hit = tryCandidate(x, zOff, rot);
          if (hit && isReachableFromBridge(hit.x, hit.z, eff.width, eff.depth)) {
            return hit;
          }
        }
      }
    }
  }

  // 6. Crossbow: pick corridor shot covering maximum player-side walkable blocks without wall obstruction
  if (kind === 'crossbow_1x1') {
    let bestCrossbow: PlannedPlacement | null = null;
    let bestScore = -Infinity;
    const rots: BlockRotationDeg[] = [180, 0, 90, 270];

    for (let cx = -13; cx <= 13; cx += 2) {
      for (let cz = -10; cz <= 10; cz += 2) {
        for (const rot of rots) {
          const cand = tryCandidate(cx, cz, rot);
          if (!cand) continue;
          const dir = getDirectionFromRotationDeg(rot);
          const wallHit = computeSegmentWallHitDistance(
            cand.x,
            cand.z,
            dir.x,
            dir.z,
            48,
            existingBlocks,
            4.48,
            0.05,
          );
          const barHit = computeBarrierHitDistance(cand.x, cand.z, dir.x, dir.z, 48);
          let maxLen = 48;
          if (wallHit !== null) maxLen = Math.min(maxLen, wallHit);
          if (barHit !== null) maxLen = Math.min(maxLen, barHit.dist);
          if (maxLen < 4) continue;

          let coveredScore = maxLen * 0.12;
          const trapTactic: RlTrapTactic =
            preferredTactic === 'enemy_tip' ||
            preferredTactic === 'center_choke' ||
            preferredTactic === 'goal_defense'
              ? preferredTactic
              : rlPolicy
                ? selectTrapTacticFromPolicy(rlPolicy, rng)
                : 'enemy_tip';
          for (const w of walkable) {
            if (w.x > 6) continue;
            const along = (w.x - cand.x) * dir.x + (w.z - cand.z) * dir.z;
            const across = Math.abs(-(w.x - cand.x) * dir.z + (w.z - cand.z) * dir.x);
            const deckHalfCross = Math.abs(dir.x) > 0.5 ? w.depth / 2 : w.width / 2;
            if (along > 0 && along <= maxLen && across <= deckHalfCross + 0.5) {
              const zoneWeight =
                w.id === 'left'
                  ? trapTactic === 'goal_defense'
                    ? 11
                    : 8
                  : w.x < -6
                    ? trapTactic === 'enemy_tip'
                      ? 7.5
                      : 5
                    : trapTactic === 'center_choke'
                      ? 7.5
                      : 5;
              coveredScore += zoneWeight;
            }
          }
          if (coveredScore > bestScore) {
            bestScore = coveredScore;
            bestCrossbow = cand;
          }
        }
      }
    }
    if (bestCrossbow) return bestCrossbow;
  }

  // 7. Fan: position next to player-side platforms blowing toward water/lava drops or hazards
  if (kind === 'fan_wall') {
    let bestFan: PlannedPlacement | null = null;
    let bestFanScore = -Infinity;
    const playerDecks = walkable.filter((w) => w.id !== 'right' && w.x <= 6);
    const hazards = existingBlocks.filter(
      (b) =>
        b.kind === 'spike_4x4' ||
        b.kind === 'spinner_4x4' ||
        b.kind === 'barbed_4x4' ||
        b.kind === 'fire_1x1' ||
        b.kind === 'blackhole_1x1' ||
        b.kind === 'mine_1x1',
    );
    const fanSides: Array<{ dx: number; dz: number; rot: BlockRotationDeg }> = [
      { dx: 0, dz: -1, rot: 90 }, // north edge blowing south (+Z)
      { dx: 0, dz: 1, rot: 270 }, // south edge blowing north (-Z)
      { dx: 1, dz: 0, rot: 180 }, // east edge blowing west (-X)
      { dx: -1, dz: 0, rot: 0 }, // west edge blowing east (+X)
    ];

    for (const deck of playerDecks) {
      for (const side of fanSides) {
        const fx = deck.x + side.dx * (deck.width / 2 + 0.6);
        const fz = deck.z + side.dz * (deck.depth / 2 + 0.6);
        const cand = tryCandidate(fx, fz, side.rot);
        if (!cand) continue;
        const dir = getDirectionFromRotationDeg(side.rot);
        // Check downstream across 4..6u: does it blow off platform into water OR into a hazard?
        const downX = cand.x + dir.x * (deck.width + 2.2);
        const downZ = cand.z + dir.z * (deck.depth + 2.2);
        const hasCatchDeck = walkable.some(
          (w) =>
            Math.abs(downX - w.x) <= w.width / 2 &&
            Math.abs(downZ - w.z) <= w.depth / 2,
        );
        const blowsIntoTrap = hazards.some((h) => {
          const along = (h.x - cand.x) * dir.x + (h.z - cand.z) * dir.z;
          const across = Math.abs(-(h.x - cand.x) * dir.z + (h.z - cand.z) * dir.x);
          return along > 0.5 && along <= FAN_SPEC.rangeUnits && across <= 1.8;
        });
        const score =
          (blowsIntoTrap ? 12 : 0) +
          (!hasCatchDeck ? 9 : 1) +
          (deck.x < 0 ? 4 : 0);
        if (score > bestFanScore) {
          bestFanScore = score;
          bestFan = cand;
        }
      }
    }
    if (bestFan) return bestFan;
  }

  // 8. Non-deck traps & aerial walls: block along opponent's advance lane using learned Trap Tactic
  const laneTactic: RlTrapTactic =
    preferredTactic === 'enemy_tip' ||
    preferredTactic === 'center_choke' ||
    preferredTactic === 'goal_defense'
      ? preferredTactic
      : rlPolicy
        ? selectTrapTacticFromPolicy(rlPolicy, rng)
        : 'enemy_tip';
  const safeBaseLeadX =
    kind === 'fire_1x1' || kind === 'blackhole_1x1' || kind === 'fan_wall'
      ? Math.max(-12, Math.round(playerReachX + 2))
      : Math.round(playerReachX + 2);
  const blockLaneXs =
    laneTactic === 'center_choke'
      ? [-2, 0, -4, 2, -6, 4, safeBaseLeadX, -8, -10, -12, -14]
      : laneTactic === 'goal_defense'
        ? [-12, -10, -8, -14, -6, -4, safeBaseLeadX, -2, 0, 2, 4]
        : [
            safeBaseLeadX,
            Math.max(-12, Math.round(playerReachX + 4)),
            Math.round(playerReachX + 1),
            -12,
            -10,
            -8,
            -6,
            -4,
            -2,
            0,
            2,
            4,
            -14,
          ];
  for (const lx of blockLaneXs) {
    if (lx > 6) continue; // NEVER place traps in AI's own backfield
    for (const lz of jitterZ) {
      for (const rot of candidateRotations) {
        const hit = tryCandidate(lx, lz, rot);
        if (hit) return hit;
      }
    }
  }

  // 9. Fallback: forward-only platforms (never build behind minReachX or in rear territory)
  if (entry.category === 'platform') {
    const maxForwardX = Math.min(14, Math.round(minReachX));
    for (let x = maxForwardX; x >= -20; x -= 2) {
      for (let z = -8; z <= 8; z += 2) {
        for (const rot of candidateRotations) {
          const hit = tryCandidate(x, z, rot);
          if (hit) return hit;
        }
      }
    }
    return null;
  }

  // Traps & specials fallback: only place forward in opponent/center territory (x <= 4), never behind AI
  for (let x = 4; x >= -16; x -= 2) {
    for (let z = -8; z <= 8; z += 2) {
      for (const rot of candidateRotations) {
        const hit = tryCandidate(x, z, rot);
        if (hit) return hit;
      }
    }
  }

  return null;
}

export interface AiMoveDecision {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  wantsDash: boolean;
  dashDirX: number;
  dashDirZ: number;
}

function isPointInsideAnyBombBlast(
  px: number,
  py: number,
  pz: number,
  allBlocks: readonly ArenaBlock[],
  extraMargin: number = 0.2,
): ArenaBlock | null {
  for (const b of allBlocks) {
    if (b.kind !== 'bomb_4x6') continue;
    if (
      isPointInsideBombBlast(
        px,
        py,
        pz,
        b.x,
        b.z,
        PLAYER_SPEC.radiusUnits + extraMargin,
        PLAYER_SPEC.heightUnits,
      )
    ) {
      return b;
    }
  }
  return null;
}

function getSafestLandingPointOnBlock(
  target: ArenaBlock,
  refX: number,
  refZ: number,
  allBlocks: readonly ArenaBlock[],
  simTimeSec: number,
): { x: number; z: number } {
  const marginX = Math.min(0.65, Math.max(0.3, target.width / 2 - 0.35));
  const marginZ = Math.min(0.65, Math.max(0.3, target.depth / 2 - 0.35));
  const nearX = Math.max(
    target.x - target.width / 2 + marginX,
    Math.min(target.x + target.width / 2 - marginX, refX),
  );
  const nearZ = Math.max(
    target.z - target.depth / 2 + marginZ,
    Math.min(target.z + target.depth / 2 - marginZ, refZ),
  );

  const edgePadX = Math.min(0.48, Math.max(0.25, target.width / 2 - 0.35));
  const edgePadZ = Math.min(0.48, Math.max(0.25, target.depth / 2 - 0.35));
  const laneZNeg = Math.max(target.z - target.depth / 2 + edgePadZ, target.z - 1.45);
  const laneZPos = Math.min(target.z + target.depth / 2 - edgePadZ, target.z + 1.45);
  const laneXNeg = Math.max(target.x - target.width / 2 + edgePadX, target.x - 1.45);
  const laneXPos = Math.min(target.x + target.width / 2 - edgePadX, target.x + 1.45);

  const candidates: Array<[number, number]> = [
    [nearX, nearZ],
    [target.x, target.z],
    [nearX, Math.max(target.z - target.depth / 2 + 0.6, target.z - 1.0)],
    [nearX, Math.min(target.z + target.depth / 2 - 0.6, target.z + 1.0)],
    [nearX, laneZNeg],
    [nearX, laneZPos],
    [target.x, Math.max(target.z - target.depth / 2 + 0.6, target.z - 1.0)],
    [target.x, Math.min(target.z + target.depth / 2 - 0.6, target.z + 1.0)],
    [target.x, laneZNeg],
    [target.x, laneZPos],
    [laneXNeg, laneZNeg],
    [laneXNeg, laneZPos],
    [laneXPos, laneZNeg],
    [laneXPos, laneZPos],
  ];
  if (target.kind === 'spinner_4x4') {
    candidates.unshift(
      [target.x + 1.56, target.z + 1.56],
      [target.x + 1.56, target.z - 1.56],
      [target.x - 1.56, target.z + 1.56],
      [target.x - 1.56, target.z - 1.56],
      [target.x, target.z + 1.7],
      [target.x, target.z - 1.7],
    );
  }

  let best = { x: nearX, z: nearZ };
  let bestScore = -Infinity;

  for (const [cx, cz] of candidates) {
    const haz = checkHazardHit(
      cx,
      4.0,
      cz,
      PLAYER_SPEC.radiusUnits,
      allBlocks,
      simTimeSec + 0.15,
    );
    if (haz.killed) continue;
    if (isPointInsideAnyBombBlast(cx, 4.0, cz, allBlocks, 0.2)) continue;

    let fullRotationSafe = true;
    if (target.kind === 'spinner_4x4') {
      for (const dtCheck of [0, 0.15, 0.3, 0.45, 0.6]) {
        const rotHaz = checkHazardHit(
          cx,
          4.0,
          cz,
          PLAYER_SPEC.radiusUnits + 0.08,
          allBlocks,
          simTimeSec + dtCheck,
        );
        if (rotHaz.killed) {
          fullRotationSafe = false;
          break;
        }
      }
    }

    let minDangerDist = 99;
    for (const b of allBlocks) {
      if (
        b.kind === 'mine_1x1' ||
        b.kind === 'bot_16x24' ||
        b.kind === 'blackhole_1x1' ||
        b.kind === 'spinner_4x4' ||
        b.kind === 'barbed_4x4' ||
        b.kind === 'fire_1x1' ||
        b.kind === 'bomb_4x6'
      ) {
        const d = Math.hypot(cx - b.x, cz - b.z);
        if (d < minDangerDist) minDangerDist = d;
      }
    }
    const mineDanger = allBlocks.some(
      (b) =>
        b.kind === 'mine_1x1' &&
        Math.hypot(cx - b.x, cz - b.z) <= MINE_SPEC.triggerRadius + 0.25,
    );
    if (mineDanger) continue;

    const distFromNear = Math.hypot(cx - nearX, cz - nearZ);
    const spinnerBonus = target.kind === 'spinner_4x4' && fullRotationSafe ? 18 : 0;
    const score =
      spinnerBonus + Math.min(4, minDangerDist) * 3 - distFromNear * 0.8;
    if (score > bestScore) {
      bestScore = score;
      best = { x: cx, z: cz };
    }
  }

  return best;
}

function classifyDashDirectionTier(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  targetDepth: number,
): { tier: 0 | 1 | 2 | 3; fwd: number; lat: number } {
  // Right-side bot advances toward -X (mirrored automatically for left team)
  const fwd = -(toX - fromX);
  const lat = Math.abs(toZ - fromZ);
  if (fwd > 0.65 && lat <= Math.max(2.0, targetDepth * 0.5)) {
    return { tier: 0, fwd, lat }; // Ön taraf (Forward)
  }
  if (isWithinForward120Cone(fromX, fromZ, toX, toZ)) {
    return { tier: 1, fwd, lat }; // Ön çapraz (120 derece koni içi)
  }
  if (fwd >= -0.85) {
    return { tier: 2, fwd, lat }; // Yana (Sideways)
  }
  return { tier: 3, fwd, lat }; // Geri (Backward)
}

function isDashPathClearOfHazards(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
): boolean {
  let hasNearHazard = false;
  let hasNearRotating = false;
  let hasNearBomb = false;

  for (const b of blocks) {
    if (b.kind === 'spinner_4x4') {
      const distToSpinner = distancePointToSegment2D(b.x, b.z, startX, startZ, endX, endZ);
      if (distToSpinner < 1.88) {
        return false;
      }
      if (distToSpinner < 2.6) {
        hasNearHazard = true;
        hasNearRotating = true;
      }
    } else if (b.kind === 'spike_4x4') {
      const distToSpike = distancePointToSegment2D(b.x, b.z, startX, startZ, endX, endZ);
      if (distToSpike < 2.05) {
        if (!isSpikeSafeForWindow(b, simTimeSec, MOVEMENT_SPEC.dashDuration + 0.2)) {
          return false;
        }
      }
      if (distToSpike < 3.4) hasNearHazard = true;
    } else if (b.kind === 'fire_1x1') {
      if (distancePointToSegment2D(b.x, b.z, startX, startZ, endX, endZ) <= 7.2) {
        hasNearHazard = true;
        hasNearRotating = true;
      }
    } else if (b.kind === 'barbed_4x4') {
      if (distancePointToSegment2D(b.x, b.z, startX, startZ, endX, endZ) <= 3.6) {
        hasNearHazard = true;
      }
    } else if (b.kind === 'blackhole_1x1') {
      if (distancePointToSegment2D(b.x, b.z, startX, startZ, endX, endZ) <= 1.2) {
        hasNearHazard = true;
      }
    } else if (b.kind === 'bomb_4x6') {
      if (distancePointToSegment2D(b.x, b.z, startX, startZ, endX, endZ) <= 3.5) {
        hasNearBomb = true;
      }
    }
  }

  if (!hasNearHazard && !hasNearBomb) {
    return true;
  }

  // Dense swept check (~0.25u spacing) matching ArenaViewport swept dash checks,
  // plus a small forward time-lead buffer so rotating fire beams never clip mid-dash
  const steps = 20;
  for (let i = 1; i <= steps; i++) {
    const frac = i / steps;
    const sx = startX + (endX - startX) * frac;
    const sz = startZ + (endZ - startZ) * frac;
    if (hasNearHazard) {
      const padRadius = i >= 2 ? PLAYER_SPEC.radiusUnits + 0.08 : PLAYER_SPEC.radiusUnits;
      const sampleT = simTimeSec + MOVEMENT_SPEC.dashDuration * frac;
      const hazNow = checkHazardHit(sx, 4.0, sz, padRadius, blocks, sampleT);
      if (hazNow.killed) return false;
      if (hasNearRotating) {
        const hazLead = checkHazardHit(sx, 4.0, sz, PLAYER_SPEC.radiusUnits + 0.05, blocks, sampleT + 0.04);
        if (hazLead.killed && (hazLead.reason === 'fire' || hazLead.reason === 'spinner')) {
          return false;
        }
      }
    }
    if (hasNearBomb && frac >= 0.75 && isPointInsideAnyBombBlast(sx, 4.0, sz, blocks, 0.2)) {
      return false;
    }
  }
  return true;
}

function isDashLandingSafeAfterWindow(
  endX: number,
  endZ: number,
  landedBlock: ArenaBlock,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
): boolean {
  // 1. Spike Trap Landing:
  // Never dash onto a spike_4x4 unless spikes are lowered and stay down for at least 0.85s after landing,
  // AND the top deck is completely empty of overlays (no mine, barbed wire, wall, black hole, etc.)!
  if (landedBlock.kind === 'spike_4x4') {
    if (!hasNoTopOverlayOnDeck(landedBlock, blocks)) return false;
    if (!isSpikeSafeForWindow(landedBlock, simTimeSec, MOVEMENT_SPEC.dashDuration + 0.55)) {
      return false;
    }
  }
  let hasNearFire = false;
  for (const b of blocks) {
    if (
      b.kind === 'spike_4x4' &&
      Math.abs(endX - b.x) <= b.width / 2 + 0.1 &&
      Math.abs(endZ - b.z) <= b.depth / 2 + 0.1
    ) {
      if (!hasNoTopOverlayOnDeck(b, blocks)) return false;
      if (!isSpikeSafeForWindow(b, simTimeSec, MOVEMENT_SPEC.dashDuration + 0.55)) {
        return false;
      }
    } else if (b.kind === 'spinner_4x4') {
      if (Math.hypot(endX - b.x, endZ - b.z) < 1.88) {
        return false;
      }
    } else if (b.kind === 'fire_1x1') {
      if (Math.hypot(endX - b.x, endZ - b.z) <= 7.2) {
        hasNearFire = true;
      }
    }
  }

  // 3. Fire Breather Landing Window:
  // Ensure a rotating fire beam is not sweeping into the landing spot right upon arrival
  if (hasNearFire) {
    for (const dtOffset of [0, 0.1, 0.22]) {
      const postHaz = checkHazardHit(
        endX,
        4.0,
        endZ,
        PLAYER_SPEC.radiusUnits + 0.06,
        blocks,
        simTimeSec + MOVEMENT_SPEC.dashDuration + dtOffset,
      );
      if (postHaz.killed && postHaz.reason === 'fire') {
        return false;
      }
    }
  }

  return true;
}

function isWalkPointTrapFree(
  x: number,
  y: number,
  z: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
): boolean {
  const haz = checkHazardHit(
    x,
    y,
    z,
    PLAYER_SPEC.radiusUnits + 0.16,
    blocks,
    simTimeSec + 0.14,
  );
  if (haz.killed) return false;
  if (isPointInsideAnyBombBlast(x, y, z, blocks, 0.25)) return false;

  for (const b of blocks) {
    if (b.kind === 'mine_1x1') {
      if (Math.hypot(x - b.x, z - b.z) <= MINE_SPEC.triggerRadius + PLAYER_SPEC.radiusUnits + 0.25) {
        return false;
      }
    } else if (b.kind === 'blackhole_1x1') {
      if (Math.hypot(x - b.x, z - b.z) <= BLACKHOLE_SPEC.coreRadius + 0.65) {
        return false;
      }
    } else if (b.kind === 'bot_16x24') {
      if (Math.hypot(x - b.x, z - b.z) <= 0.75) {
        return false;
      }
    } else if (b.kind === 'spinner_4x4') {
      if (Math.hypot(x - b.x, z - b.z) < 1.6) {
        return false;
      }
    } else if (
      b.kind === 'wall_air' ||
      b.kind === 'fan_wall' ||
      b.kind === 'crossbow_1x1' ||
      b.kind === 'fire_1x1'
    ) {
      const pad = PLAYER_SPEC.radiusUnits + 0.2;
      if (
        Math.abs(x - b.x) <= b.width / 2 + pad &&
        Math.abs(z - b.z) <= b.depth / 2 + pad
      ) {
        return false;
      }
    }
  }
  return true;
}

function isWalkPointSafeFromTraps(
  x: number,
  y: number,
  z: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
): boolean {
  const supp = getSupportHeightAt(x, z, y, 0.08, blocks);
  if (supp.height < 3.5) return false;
  return isWalkPointTrapFree(x, y, z, blocks, simTimeSec);
}

function hasSafeWalkSpotOnDeck(
  deck: ArenaBlock,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
): boolean {
  if (deck.kind === 'barbed_4x4') return false;
  const padX = Math.min(0.45, Math.max(0.2, deck.width / 2 - 0.3));
  const padZ = Math.min(0.45, Math.max(0.2, deck.depth / 2 - 0.3));
  const xs = [deck.x - deck.width / 2 + padX, deck.x, deck.x + deck.width / 2 - padX];
  const zs = [deck.z - deck.depth / 2 + padZ, deck.z, deck.z + deck.depth / 2 - padZ];
  for (const px of xs) {
    for (const pz of zs) {
      if (isWalkPointTrapFree(px, 4.0, pz, blocks, simTimeSec)) {
        return true;
      }
    }
  }
  return false;
}

function steerWalkDirectionAvoidingTraps(
  enemyX: number,
  enemyY: number,
  enemyZ: number,
  dirX: number,
  dirZ: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
): { nx: number; nz: number; clear: boolean } {
  let blockedByTrapOnGround = false;
  for (const distProbe of [0.5, 0.95, 1.35]) {
    const px = enemyX + dirX * distProbe;
    const pz = enemyZ + dirZ * distProbe;
    const supp = getSupportHeightAt(px, pz, enemyY, 0.08, blocks);
    if (supp.height < 3.5) break; // Reached water/gap edge, handled by gap-dash or edge-wait
    if (!isWalkPointTrapFree(px, enemyY, pz, blocks, simTimeSec)) {
      blockedByTrapOnGround = true;
      break;
    }
  }
  if (!blockedByTrapOnGround) {
    return { nx: dirX, nz: dirZ, clear: true };
  }

  let bestDir: { nx: number; nz: number; score: number } | null = null;
  const anglesDeg = [18, -18, 35, -35, 52, -52, 68, -68, 85, -85];
  for (const deg of anglesDeg) {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const cx = dirX * cos - dirZ * sin;
    const cz = dirX * sin + dirZ * cos;

    const okNear = isWalkPointSafeFromTraps(
      enemyX + cx * 0.5,
      enemyY,
      enemyZ + cz * 0.5,
      blocks,
      simTimeSec,
    );
    if (!okNear) continue;
    const okMid = isWalkPointSafeFromTraps(
      enemyX + cx * 0.95,
      enemyY,
      enemyZ + cz * 0.95,
      blocks,
      simTimeSec,
    );
    if (!okMid) continue;

    const in120 = isWithinForward120Cone(enemyX, enemyZ, enemyX + cx * 2, enemyZ + cz * 2);
    const forwardAlign = -cx; // stronger progress toward -X
    const alignToTarget = cx * dirX + cz * dirZ;
    const score = (in120 ? 10 : 0) + forwardAlign * 3 + alignToTarget * 2 - Math.abs(deg) * 0.01;
    if (!bestDir || score > bestDir.score) {
      bestDir = { nx: cx, nz: cz, score };
    }
  }

  if (bestDir) {
    return { nx: bestDir.nx, nz: bestDir.nz, clear: true };
  }
  return { nx: dirX, nz: dirZ, clear: false };
}

function selectBestDashDecision(
  enemyX: number,
  enemyY: number,
  enemyZ: number,
  startBlock: ArenaBlock,
  walkable: readonly ArenaBlock[],
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
  preferTargetBlockId?: string,
  allowBackward: boolean = false,
  requireOpen120Cone: boolean = false,
): AiMoveDecision | null {
  let bestDecision: AiMoveDecision | null = null;
  let bestKey: [number, number, number, number, number, number] | null = null;

  const isBetterKey = (
    a: [number, number, number, number, number, number],
    b: [number, number, number, number, number, number] | null,
  ): boolean => {
    if (!b) return true;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] < b[i];
    }
    return false;
  };

  for (const w of walkable) {
    if (w.id === startBlock.id) continue;
    if (requireOpen120Cone && !isPlatformOpenTopped(w, blocks, simTimeSec)) continue;
    // When dashing off a moving block, prefer solid/static decks unless none work
    const movingPenalty = startBlock.kind === 'moving_2x2' && w.kind === 'moving_2x2' ? 1 : 0;

    const safest = getSafestLandingPointOnBlock(w, enemyX, enemyZ, blocks, simTimeSec);
    const pointCandidates: Array<[number, number]> = [
      [safest.x, safest.z],
      [w.x, w.z],
    ];
    if (w.kind === 'spinner_4x4') {
      pointCandidates.push(
        [w.x + 1.56, w.z + 1.56],
        [w.x + 1.56, w.z - 1.56],
        [w.x - 1.56, w.z + 1.56],
        [w.x - 1.56, w.z - 1.56],
      );
    }
    const nearX = Math.max(w.x - w.width / 2 + 0.65, Math.min(w.x + w.width / 2 - 0.65, enemyX));
    const nearZ = Math.max(w.z - w.depth / 2 + 0.65, Math.min(w.z + w.depth / 2 - 0.65, enemyZ));
    pointCandidates.push([nearX, nearZ]);

    for (const [tx, tz] of pointCandidates) {
      const dx = tx - enemyX;
      const dz = tz - enemyZ;
      const d = Math.hypot(dx, dz);
      if (d < 0.2) continue;
      const dvx = dx / d;
      const dvz = dz / d;

      const simDash = computeDashEndPosition(
        enemyX,
        enemyZ,
        dvx,
        dvz,
        MOVEMENT_SPEC.dashDistance,
        enemyY,
        blocks,
      );
      const landingSupp = getSupportHeightAt(simDash.endX, simDash.endZ, 4.0, 0.05, blocks);
      if (landingSupp.height < 3.5 || !landingSupp.blockId) continue;
      if (landingSupp.blockId === startBlock.id) continue;
      if (simDash.traveledDistance < (requireOpen120Cone ? 1.1 : 0.7)) continue;

      const landedBlock = walkable.find((b) => b.id === landingSupp.blockId);
      if (!landedBlock) continue;

      if (requireOpen120Cone) {
        if (!isPlatformOpenTopped(landedBlock, blocks, simTimeSec)) continue;
        if (!isWithinForward120Cone(enemyX, enemyZ, simDash.endX, simDash.endZ)) continue;
        if (landedBlock.id !== 'left' && landedBlock.x >= startBlock.x - 0.5) continue;
        // Require either a real water gap to cross OR jumping directly onto Goal ('left')
        // so seamlessly touching walking bridges are crossed on foot without wasting dash cooldown!
        if (landedBlock.id !== 'left' && getBoxEdgeGap(startBlock, landedBlock) <= 0.35) {
          continue;
        }
        const insetMargin = landedBlock.kind === 'moving_2x2' ? 0.45 : 0.25;
        const wellInside =
          Math.abs(simDash.endX - landedBlock.x) <= landedBlock.width / 2 - insetMargin &&
          Math.abs(simDash.endZ - landedBlock.z) <= landedBlock.depth / 2 - insetMargin;
        if (!wellInside) continue;
      }

      if (landedBlock.kind === 'moving_2x2') {
        const marginOk =
          Math.abs(simDash.endX - landedBlock.x) <= landedBlock.width / 2 - 0.4 &&
          Math.abs(simDash.endZ - landedBlock.z) <= landedBlock.depth / 2 - 0.4;
        if (!marginOk) continue;
      }

      if (!isDashPathClearOfHazards(enemyX, enemyZ, simDash.endX, simDash.endZ, blocks, simTimeSec)) {
        continue;
      }
      if (!isDashLandingSafeAfterWindow(simDash.endX, simDash.endZ, landedBlock, blocks, simTimeSec)) {
        continue;
      }

      const dirInfo = classifyDashDirectionTier(
        enemyX,
        enemyZ,
        simDash.endX,
        simDash.endZ,
        landedBlock.depth,
      );
      if (!allowBackward && dirInfo.tier === 3) continue;

      const isOpen = isPlatformOpenTopped(landedBlock, blocks, simTimeSec);
      const isGoal = landedBlock.id === 'left' ? 0 : 1;
      const trapRank = isOpen ? 0 : 1;
      const routeRank = landedBlock.id === preferTargetBlockId ? 0 : 1;

      // Priority order:
      // 1) Goal block ('left')
      // 2) Open-topped / trap-free platform (0) beats trapped (1)
      // 3) Direction tier: Forward (0) -> 120-deg Front-Diagonal (1) -> Sideways (2) -> Backward (3)
      // 4) Non-moving off moving_2x2, matching Dijkstra hop, furthest progress toward -X
      const key: [number, number, number, number, number, number] = [
        isGoal,
        trapRank,
        dirInfo.tier,
        movingPenalty,
        routeRank,
        landedBlock.x + dirInfo.lat * 0.15,
      ];

      if (isBetterKey(key, bestKey)) {
        bestKey = key;
        bestDecision = {
          moveX: dvx,
          moveZ: dvz,
          sprint: true,
          wantsDash: true,
          dashDirX: dvx,
          dashDirZ: dvz,
        };
      }
    }
  }

  return bestDecision;
}

function getIceBrakeVector(
  enemyX: number,
  enemyZ: number,
  curVx: number,
  curVz: number,
  startBlock: ArenaBlock,
): { x: number; z: number } {
  const speed = Math.hypot(curVx, curVz);
  const toCenterX = startBlock.x - enemyX;
  const toCenterZ = startBlock.z - enemyZ;
  const cDist = Math.hypot(toCenterX, toCenterZ);
  const cx = cDist > 1e-4 ? toCenterX / cDist : 0;
  const cz = cDist > 1e-4 ? toCenterZ / cDist : 0;

  if (speed > 0.35) {
    const bx = -(curVx / speed) * 0.72 + cx * 0.28;
    const bz = -(curVz / speed) * 0.72 + cz * 0.28;
    const bMag = Math.hypot(bx, bz);
    if (bMag > 1e-4) {
      return { x: bx / bMag, z: bz / bMag };
    }
  }
  return { x: cx, z: cz };
}

export function computeAiMoveStep(
  enemyX: number,
  enemyY: number,
  enemyZ: number,
  enemyDashCooldown: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
  projectiles?: ReadonlyArray<{
    x: number;
    y: number;
    z: number;
    dirX: number;
    dirZ: number;
  }>,
  curVx: number = 0,
  curVz: number = 0,
  rlPolicy: RlPolicy | null = null,
  rng: () => number = Math.random,
  rlMoveTrace?: Record<string, number>,
): AiMoveDecision {
  const idle: AiMoveDecision = {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    wantsDash: false,
    dashDirX: -1,
    dashDirZ: 0,
  };

  if (enemyY < 3.6) return idle;

  const curSupport = getSupportHeightAt(
    enemyX,
    enemyZ,
    enemyY,
    PLAYER_SPEC.radiusUnits,
    blocks,
  );
  const walkable = getWalkableDecks(blocks);

  // Recovery: if slightly off block edge, steer back toward nearest deck center
  if (!curSupport.blockId) {
    const nearest = walkable.find(
      (b) =>
        Math.abs(enemyX - b.x) <= b.width / 2 + 0.8 &&
        Math.abs(enemyZ - b.z) <= b.depth / 2 + 0.8,
    );
    if (nearest) {
      const rx = nearest.x - enemyX;
      const rz = nearest.z - enemyZ;
      const rd = Math.hypot(rx, rz);
      if (rd > 1e-4) {
        return {
          moveX: rx / rd,
          moveZ: rz / rd,
          sprint: false,
          wantsDash: false,
          dashDirX: rx / rd,
          dashDirZ: rz / rd,
        };
      }
    }
    return idle;
  }

  const startBlock = walkable.find((b) => b.id === curSupport.blockId);
  if (!startBlock) return idle;

  const isGrounded = isGroundedForDash(
    enemyX,
    enemyY,
    enemyZ,
    PLAYER_SPEC.radiusUnits,
    blocks,
  );
  const canDashNow = isGrounded && enemyDashCooldown <= 0.02;

  const isOnIce = startBlock.kind === 'ice_4x4';
  const curSpeed = Math.hypot(curVx, curVz);

  // Ice predictive edge-glide safety: if sliding fast on ice_4x4 toward water or a lethal hazard,
  // either dash cleanly onto a safe platform or actively counter-steer/brake BEFORE slipping off!
  if (isOnIce && curSpeed > 1.25) {
    let iceControlScale = 1.0;
    if (rlPolicy) {
      const iceChoice = selectMoveActionFromPolicy(
        rlPolicy,
        'ice_surface',
        'control_brake',
        'fast_slide',
        rng,
        rlMoveTrace,
      );
      iceControlScale = iceChoice === 'control_brake' ? 1.22 : 0.72;
    }
    const lookAhead = Math.min(1.95, (0.48 + curSpeed * 0.14) * iceControlScale);
    const dirVx = curVx / curSpeed;
    const dirVz = curVz / curSpeed;
    const glideX = enemyX + dirVx * lookAhead;
    const glideZ = enemyZ + dirVz * lookAhead;
    const glideSupp = getSupportHeightAt(glideX, glideZ, enemyY, 0.05, blocks);
    const glideHaz = checkHazardHit(
      glideX,
      enemyY,
      glideZ,
      PLAYER_SPEC.radiusUnits,
      blocks,
      simTimeSec + 0.2,
    );
    if (
      glideSupp.height < 3.5 ||
      glideHaz.killed ||
      isPointInsideAnyBombBlast(glideX, enemyY, glideZ, blocks, 0.2)
    ) {
      if (canDashNow) {
        const iceEscapeDash = selectBestDashDecision(
          enemyX,
          enemyY,
          enemyZ,
          startBlock,
          walkable,
          blocks,
          simTimeSec,
          undefined,
          false,
        );
        if (iceEscapeDash) return iceEscapeDash;
      }
      const brake = getIceBrakeVector(enemyX, enemyZ, curVx, curVz, startBlock);
      return {
        moveX: brake.x,
        moveZ: brake.z,
        sprint: false,
        wantsDash: false,
        dashDirX: brake.x || -1,
        dashDirZ: brake.z,
      };
    }
  }

  // 0. Ticking Bomb Emergency Escape: if currently inside an active bomb's 4x4x6 blast volume, flee immediately!
  const tickingBombHere = isPointInsideAnyBombBlast(enemyX, enemyY, enemyZ, blocks, 0.25);
  if (tickingBombHere) {
    const awayX = enemyX - tickingBombHere.x;
    const awayZ = enemyZ - tickingBombHere.z;
    const escapeDirs: Array<[number, number]> = [
      [-1, 0],
      [awayX, awayZ],
      [0, -1],
      [0, 1],
      [1, 0],
    ];
    if (canDashNow) {
      for (const [ex, ez] of escapeDirs) {
        const emag = Math.hypot(ex, ez);
        if (emag < 1e-4) continue;
        const edx = ex / emag;
        const edz = ez / emag;
        const simDash = computeDashEndPosition(
          enemyX,
          enemyZ,
          edx,
          edz,
          MOVEMENT_SPEC.dashDistance,
          enemyY,
          blocks,
        );
        const supp = getSupportHeightAt(
          simDash.endX,
          simDash.endZ,
          4.0,
          0.05,
          blocks,
        );
        if (supp.height < 3.5 || !supp.blockId || simDash.traveledDistance < 0.7) continue;
        if (!isDashPathClearOfHazards(enemyX, enemyZ, simDash.endX, simDash.endZ, blocks, simTimeSec)) {
          continue;
        }
        const haz = checkHazardHit(
          simDash.endX,
          4.0,
          simDash.endZ,
          PLAYER_SPEC.radiusUnits,
          blocks,
          simTimeSec + MOVEMENT_SPEC.dashDuration,
        );
        if (haz.killed || isPointInsideAnyBombBlast(simDash.endX, 4.0, simDash.endZ, blocks, 0.2)) {
          continue;
        }
        return {
          moveX: edx,
          moveZ: edz,
          sprint: true,
          wantsDash: true,
          dashDirX: edx,
          dashDirZ: edz,
        };
      }
    }
    let bestWalk: { x: number; z: number; distFromBomb: number } | null = null;
    for (const [ex, ez] of escapeDirs) {
      const emag = Math.hypot(ex, ez);
      if (emag < 1e-4) continue;
      const wdx = ex / emag;
      const wdz = ez / emag;
      const testStep = stepPlayerPosition(
        enemyX,
        enemyZ,
        wdx * 0.5,
        wdz * 0.5,
        PLAYER_SPEC.radiusUnits,
        enemyY,
        blocks,
      );
      const supp = getSupportHeightAt(
        testStep.x,
        testStep.z,
        enemyY,
        PLAYER_SPEC.radiusUnits,
        blocks,
      );
      if (supp.height < 3.5) continue;
      const haz = checkHazardHit(
        testStep.x,
        enemyY,
        testStep.z,
        PLAYER_SPEC.radiusUnits,
        blocks,
        simTimeSec + 0.15,
      );
      if (haz.killed) continue;
      const distFromBomb = Math.hypot(
        testStep.x - tickingBombHere.x,
        testStep.z - tickingBombHere.z,
      );
      if (!bestWalk || distFromBomb > bestWalk.distFromBomb) {
        bestWalk = { x: wdx, z: wdz, distFromBomb };
      }
    }
    if (bestWalk) {
      return {
        moveX: bestWalk.x,
        moveZ: bestWalk.z,
        sprint: true,
        wantsDash: false,
        dashDirX: bestWalk.x,
        dashDirZ: bestWalk.z,
      };
    }
  }

  // 1. Crossbow Arrow Awareness & Evasive Dodge:
  // Detect incoming arrows on collision course heading toward bot
  if (projectiles && projectiles.length > 0) {
    let closestThreat: {
      x: number;
      z: number;
      dirX: number;
      dirZ: number;
      dist: number;
    } | null = null;

    for (const proj of projectiles) {
      if (Math.abs(proj.y - enemyY) > 1.25) continue;
      const toBotX = enemyX - proj.x;
      const toBotZ = enemyZ - proj.z;
      const along = toBotX * proj.dirX + toBotZ * proj.dirZ;
      // Approaching within 7.5u
      if (along > 0.25 && along < 7.5) {
        const perp = Math.abs(-toBotX * proj.dirZ + toBotZ * proj.dirX);
        if (perp <= PLAYER_SPEC.radiusUnits + CROSSBOW_SPEC.arrowRadius + 0.45) {
          if (!closestThreat || along < closestThreat.dist) {
            closestThreat = { ...proj, dist: along };
          }
        }
      }
    }

    if (closestThreat) {
      // Perpendicular lateral directions
      const latLX = -closestThreat.dirZ;
      const latLZ = closestThreat.dirX;
      const latRX = closestThreat.dirZ;
      const latRZ = -closestThreat.dirX;

      // Dodge vector candidates (priority: forward towards opponent [-1,0], then lateral)
      const dodgeVectors: Array<[number, number]> = [
        [-1, 0],
        [latLX, latLZ],
        [latRX, latRZ],
        [-0.7 + latLX * 0.7, latLZ * 0.7],
        [-0.7 + latRX * 0.7, latRZ * 0.7],
        [1, 0],
      ];

      // Try dash dodge first if cooldown ready & grounded
      if (canDashNow) {
        let bestDash: { x: number; z: number; score: number } | null = null;
        for (const [vx, vz] of dodgeVectors) {
          const mag = Math.hypot(vx, vz);
          if (mag < 1e-4) continue;
          const dvx = vx / mag;
          const dvz = vz / mag;
          const simDash = computeDashEndPosition(
            enemyX,
            enemyZ,
            dvx,
            dvz,
            MOVEMENT_SPEC.dashDistance,
            enemyY,
            blocks,
          );
          const landingSupp = getSupportHeightAt(
            simDash.endX,
            simDash.endZ,
            4.0,
            0.05,
            blocks,
          );
          if (landingSupp.height < 3.5 || !landingSupp.blockId || simDash.traveledDistance < 0.7) continue; // NEVER drop into water or bump immediately!

          if (!isDashPathClearOfHazards(enemyX, enemyZ, simDash.endX, simDash.endZ, blocks, simTimeSec)) {
            continue;
          }
          const landedBlock = walkable.find((b) => b.id === landingSupp.blockId);
          if (landedBlock && !isDashLandingSafeAfterWindow(simDash.endX, simDash.endZ, landedBlock, blocks, simTimeSec)) {
            continue;
          }
          const landingHaz = checkHazardHit(
            simDash.endX,
            4.0,
            simDash.endZ,
            PLAYER_SPEC.radiusUnits,
            blocks,
            simTimeSec + MOVEMENT_SPEC.dashDuration,
          );
          if (
            landingHaz.killed ||
            isPointInsideAnyBombBlast(simDash.endX, 4.0, simDash.endZ, blocks, 0.2)
          ) {
            continue;
          }

          // Check if landing spot escapes the projectile line
          const postToBotX = simDash.endX - closestThreat.x;
          const postToBotZ = simDash.endZ - closestThreat.z;
          const postPerp = Math.abs(
            -postToBotX * closestThreat.dirZ + postToBotZ * closestThreat.dirX,
          );
          const postAlong =
            postToBotX * closestThreat.dirX + postToBotZ * closestThreat.dirZ;
          if (
            postPerp <=
              PLAYER_SPEC.radiusUnits + CROSSBOW_SPEC.arrowRadius + 0.35 &&
            postAlong > 0
          ) {
            continue;
          }

          // Prioritize forward movement towards opponent (-X)
          const score = -simDash.endX * 3.0;
          if (!bestDash || score > bestDash.score) {
            bestDash = { x: dvx, z: dvz, score };
          }
        }

        if (bestDash) {
          return {
            moveX: bestDash.x,
            moveZ: bestDash.z,
            sprint: true,
            wantsDash: true,
            dashDirX: bestDash.x,
            dashDirZ: bestDash.z,
          };
        }
      }

      // If dash not ready or no safe dash landing, sidestep laterally on current platform
      for (const [vx, vz] of [
        [latLX, latLZ],
        [latRX, latRZ],
        [-1, 0],
      ]) {
        const mag = Math.hypot(vx, vz);
        if (mag < 1e-4) continue;
        const svx = vx / mag;
        const svz = vz / mag;
        const testStep = stepPlayerPosition(
          enemyX,
          enemyZ,
          svx * 0.45,
          svz * 0.45,
          PLAYER_SPEC.radiusUnits,
          enemyY,
          blocks,
        );
        const testSupp = getSupportHeightAt(
          testStep.x,
          testStep.z,
          enemyY,
          PLAYER_SPEC.radiusUnits,
          blocks,
        );
        if (testSupp.height >= 3.5) {
          return {
            moveX: svx,
            moveZ: svz,
            sprint: true,
            wantsDash: false,
            dashDirX: svx,
            dashDirZ: svz,
          };
        }
      }
    }
  }

  // Already on base_left -> head directly for Left's Goal Cube!
  if (startBlock.id === 'left') {
    const dx = GOAL_CUBE_SPEC.left.x - enemyX;
    const dz = GOAL_CUBE_SPEC.left.z - enemyZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return idle;
    const nx = dx / dist;
    const nz = dz / dist;
    let shouldDash = false;
    if (canDashNow && dist > 1.8 && dist <= 5.2) {
      const simDash = computeDashEndPosition(
        enemyX,
        enemyZ,
        nx,
        nz,
        MOVEMENT_SPEC.dashDistance,
        enemyY,
        blocks,
      );
      const landingSupp = getSupportHeightAt(simDash.endX, simDash.endZ, 4.0, 0.05, blocks);
      const landingHaz = checkHazardHit(
        simDash.endX,
        4.0,
        simDash.endZ,
        PLAYER_SPEC.radiusUnits,
        blocks,
        simTimeSec + MOVEMENT_SPEC.dashDuration,
      );
      shouldDash =
        landingSupp.height >= 3.5 &&
        simDash.traveledDistance >= 0.8 &&
        isDashPathClearOfHazards(enemyX, enemyZ, simDash.endX, simDash.endZ, blocks, simTimeSec) &&
        !landingHaz.killed &&
        !isPointInsideAnyBombBlast(simDash.endX, 4.0, simDash.endZ, blocks, 0.2);
    }
    return {
      moveX: nx,
      moveZ: nz,
      sprint: true,
      wantsDash: shouldDash,
      dashDirX: nx,
      dashDirZ: nz,
    };
  }

  interface GraphEdge {
    to: ArenaBlock;
    needsDash: boolean;
    cost: number;
    portalSrc?: ArenaBlock;
  }

  // Build compact fingerprint covering static layout + mirrored side + moving block positions + 10Hz spike phase
  const timeBucket10Hz = Math.round(simTimeSec * 10);
  let posHash = 0;
  let movingSig = '';
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    posHash = (posHash * 31 + Math.round(b.x * 10) * 17 + Math.round(b.z * 10) * 7 + i) | 0;
    if (b.kind === 'moving_2x2') {
      movingSig += `|${b.id}:${Math.round(b.x * 10)},${Math.round(b.z * 10)}`;
    } else if (b.kind === 'spike_4x4' || b.kind === 'fragile_4x4') {
      movingSig += `|s:${b.id}:${Math.round(b.placedAtSec * 10)}`;
    }
  }
  const blockSig = `${blocks[0]?.kind ?? ''}:${blocks.length}:${timeBucket10Hz}:${posHash}${movingSig}`;

  let cachedNav = navGraphCacheMap.get(blockSig);
  if (!cachedNav) {
    const adj = new Map<string, GraphEdge[]>();
    const trapFreeMap = new Map<string, boolean>();
    const openNowMap = new Map<string, boolean>();
    const safeLaneMap = new Map<string, boolean>();
    for (const b of walkable) {
      adj.set(b.id, []);
      const fullyFree = isBlockTrapFreeForLanding(b, blocks);
      const openNow = isPlatformOpenTopped(b, blocks, simTimeSec);
      trapFreeMap.set(b.id, fullyFree);
      openNowMap.set(b.id, openNow);
      safeLaneMap.set(
        b.id,
        fullyFree ||
          openNow ||
          (b.kind === 'spike_4x4' && hasNoTopOverlayOnDeck(b, blocks)) ||
          hasSafeWalkSpotOnDeck(b, blocks, simTimeSec),
      );
    }

    // Connect walkable platforms within dash reach (<= 4.35u)
    for (let i = 0; i < walkable.length; i++) {
      for (let j = i + 1; j < walkable.length; j++) {
        const a = walkable[i];
        const b = walkable[j];
        const gapX = Math.max(0, Math.abs(a.x - b.x) - (a.width + b.width) / 2);
        const gapZ = Math.max(0, Math.abs(a.z - b.z) - (a.depth + b.depth) / 2);
        let gap = Math.hypot(gapX, gapZ);

        // If either block is moving_2x2, check closest approach along travel distance
        if (a.kind === 'moving_2x2' || b.kind === 'moving_2x2') {
          const mv = a.kind === 'moving_2x2' ? a : b;
          const st = a.kind === 'moving_2x2' ? b : a;
          const ancX = mv.anchorX ?? mv.x;
          const ancZ = mv.anchorZ ?? mv.z;
          const dir = getDirectionFromRotationDeg(mv.rotationDeg);
          const nearMvX =
            dir.x !== 0
              ? Math.max(ancX, Math.min(ancX + dir.x * 6, st.x))
              : mv.x;
          const nearMvZ =
            dir.z !== 0
              ? Math.max(ancZ, Math.min(ancZ + dir.z * 6, st.z))
              : mv.z;
          const gX = Math.max(
            0,
            Math.abs(nearMvX - st.x) - (mv.width + st.width) / 2,
          );
          const gZ = Math.max(
            0,
            Math.abs(nearMvZ - st.z) - (mv.depth + st.depth) / 2,
          );
          gap = Math.min(gap, Math.hypot(gX, gZ));
        }

        if (gap <= 4.35) {
          const needsDash = gap > 0.35;
          const dirAtoB = classifyDashDirectionTier(a.x, a.z, b.x, b.z, b.depth);
          const dirBtoA = classifyDashDirectionTier(b.x, b.z, a.x, a.z, a.depth);
          const tierPenalty = (t: 0 | 1 | 2 | 3) =>
            t === 0 ? 0 : t === 1 ? 1.5 : t === 2 ? 3.5 : 7.0;
          const aTrapPen = trapFreeMap.get(a.id)
            ? 0
            : openNowMap.get(a.id)
              ? 2
              : safeLaneMap.get(a.id)
                ? 10
                : 60;
          const bTrapPen = trapFreeMap.get(b.id)
            ? 0
            : openNowMap.get(b.id)
              ? 2
              : safeLaneMap.get(b.id)
                ? 10
                : 60;
          const aCost = 1 + gap + tierPenalty(dirBtoA.tier) + aTrapPen;
          const bCost = 1 + gap + tierPenalty(dirAtoB.tier) + bTrapPen;
          adj.get(a.id)!.push({ to: b, needsDash, cost: bCost });
          adj.get(b.id)!.push({ to: a, needsDash, cost: aCost });
        }
      }
    }

    // Launcher flight edges (8u in rotation direction)
    for (const b of walkable) {
      if (b.kind !== 'launcher_4x4') continue;
      const dir = getDirectionFromRotationDeg(b.rotationDeg);
      const lx = b.x + dir.x * LAUNCHER_SPEC.distance;
      const lz = b.z + dir.z * LAUNCHER_SPEC.distance;
      const landing = walkable.find(
        (w) =>
          w.id !== b.id &&
          Math.abs(lx - w.x) <= w.width / 2 &&
          Math.abs(lz - w.z) <= w.depth / 2,
      );
      if (landing) {
        adj.get(b.id)!.push({
          to: landing,
          needsDash: false,
          cost: trapFreeMap.get(landing.id) ? 2 : 35,
        });
      }
    }

    // Bidirectional Teleporter edges between paired decks
    const portals = blocks.filter((b) => b.kind === 'teleporter_1x1');
    for (let pi = 0; pi + 1 < portals.length; pi += 2) {
      const pA = portals[pi];
      const pB = portals[pi + 1];
      const deckA = walkable.find(
        (w) =>
          Math.abs(pA.x - w.x) <= w.width / 2 &&
          Math.abs(pA.z - w.z) <= w.depth / 2,
      );
      const deckB = walkable.find(
        (w) =>
          Math.abs(pB.x - w.x) <= w.width / 2 &&
          Math.abs(pB.z - w.z) <= w.depth / 2,
      );
      if (deckA && deckB && deckA.id !== deckB.id) {
        adj.get(deckA.id)!.push({
          to: deckB,
          needsDash: false,
          cost: trapFreeMap.get(deckB.id) ? 1.5 : 35,
          portalSrc: pA,
        });
        adj.get(deckB.id)!.push({
          to: deckA,
          needsDash: false,
          cost: trapFreeMap.get(deckA.id) ? 1.5 : 35,
          portalSrc: pB,
        });
      }
    }

    cachedNav = {
      key: blockSig,
      walkable,
      trapFreeMap,
      openNowMap,
      safeLaneMap,
      adj,
      dijkstraCache: new Map(),
    };
    if (navGraphCacheMap.size >= 16) {
      const firstKey = navGraphCacheMap.keys().next().value;
      if (firstKey !== undefined) navGraphCacheMap.delete(firstKey);
    }
    navGraphCacheMap.set(blockSig, cachedNav);
  }

  const { trapFreeMap, openNowMap, safeLaneMap, adj } = cachedNav;

  // Dijkstra weighted shortest path favoring trap-free platforms (memoized per startBlock.id)
  let dijkstraRes = cachedNav.dijkstraCache.get(startBlock.id);
  if (!dijkstraRes) {
    const distCost = new Map<string, number>([[startBlock.id, 0]]);
    const prevMap = new Map<
      string,
      { from: string; needsDash: boolean; portalSrc?: ArenaBlock }
    >();
    const unvisited = new Set<string>(walkable.map((w) => w.id));

    while (unvisited.size > 0) {
      let curId: string | null = null;
      let lowestCost = Infinity;
      for (const id of unvisited) {
        const c = distCost.get(id) ?? Infinity;
        if (c < lowestCost) {
          lowestCost = c;
          curId = id;
        }
      }
      if (curId === null || !Number.isFinite(lowestCost)) break;
      unvisited.delete(curId);
      if (curId === 'left') break;

      const edges = adj.get(curId) ?? [];
      for (const edge of edges) {
        if (!unvisited.has(edge.to.id)) continue;
        const alt = lowestCost + edge.cost;
        if (alt < (distCost.get(edge.to.id) ?? Infinity)) {
          distCost.set(edge.to.id, alt);
          prevMap.set(edge.to.id, {
            from: curId,
            needsDash: edge.needsDash,
            portalSrc: edge.portalSrc,
          });
        }
      }
    }
    dijkstraRes = { distCost, prevMap };
    cachedNav.dijkstraCache.set(startBlock.id, dijkstraRes);
  }

  const { distCost, prevMap } = dijkstraRes;

  let bestTarget = startBlock;
  if (distCost.has('left')) {
    bestTarget = walkable.find((w) => w.id === 'left') ?? startBlock;
  } else {
    let bestWestScore = Math.hypot(
      startBlock.x - GOAL_CUBE_SPEC.left.x,
      startBlock.z,
    );
    for (const w of walkable) {
      if (!distCost.has(w.id) || w.id === startBlock.id) continue;
      const in120 = isWithinForward120Cone(startBlock.x, startBlock.z, w.x, w.z);
      const openNow = openNowMap.get(w.id) ?? false;
      const trapPen = trapFreeMap.get(w.id)
        ? 0
        : openNow
          ? 0.4
          : safeLaneMap.get(w.id)
            ? w.kind === 'spike_4x4'
              ? 2.5
              : 1.5
            : 8;
      const coneBonus = in120 && (trapFreeMap.get(w.id) || openNow) ? -1.5 : 0;
      const westScore =
        Math.hypot(w.x - GOAL_CUBE_SPEC.left.x, w.z) + trapPen + coneBonus;
      if (westScore < bestWestScore - 0.1) {
        bestWestScore = westScore;
        bestTarget = w;
      }
    }
  }

  // Zero-Knowledge RL Exploration in Movement (only active when rlPolicy.epsilon > 0 in training):
  const moveEps = rlPolicy ? Math.max(0, Math.min(1, rlPolicy.epsilon)) : 0;
  if (rlPolicy && moveEps > 0.04) {
    if (rng() < moveEps * 0.065) {
      const angleSpread = moveEps > 0.55 ? 0.45 + moveEps * 1.4 : 0.26 + moveEps * 0.6;
      const exploreAngle = Math.PI + (rng() * 2 - 1) * angleSpread;
      const ex = Math.cos(exploreAngle);
      const ez = Math.sin(exploreAngle);
      let tryBlindDash = false;
      if (canDashNow && moveEps > 0.65 && rng() < 0.05 * moveEps) {
        const expDash = computeDashEndPosition(
          enemyX,
          enemyZ,
          ex,
          ez,
          MOVEMENT_SPEC.dashDistance,
          enemyY,
          blocks,
        );
        const expSupp = getSupportHeightAt(expDash.endX, expDash.endZ, 4.0, 0.05, blocks);
        tryBlindDash =
          expSupp.height >= 3.5 &&
          expDash.traveledDistance >= 0.7 &&
          isDashPathClearOfHazards(enemyX, enemyZ, expDash.endX, expDash.endZ, blocks, simTimeSec);
      }
      return {
        moveX: ex,
        moveZ: ez,
        sprint: rng() < 0.5,
        wantsDash: tryBlindDash,
        dashDirX: ex,
        dashDirZ: ez,
      };
    }
  }

  // Moving block special handling (runs before static fallback so bots ALWAYS stay dead-center in transit!):
  // Always stay at the CENTER of moving_2x2 and transition ONLY via DASH (Forward -> Front-Diagonal -> Sideways, trap-free preferred)
  if (startBlock.kind === 'moving_2x2') {
    let preferHopId = bestTarget.id;
    while (prevMap.has(preferHopId)) {
      const step = prevMap.get(preferHopId)!;
      if (step.from === startBlock.id) break;
      preferHopId = step.from;
    }
    const cx = startBlock.x - enemyX;
    const cz = startBlock.z - enemyZ;
    const distToCenter = Math.hypot(cx, cz);

    if (canDashNow && distToCenter <= 0.45) {
      const movingAct = rlPolicy
        ? selectMoveActionFromPolicy(
            rlPolicy,
            'moving_deck',
            'center_ride_dash',
            'early_jump',
            rng,
            rlMoveTrace,
          )
        : 'center_ride_dash';
      if (movingAct === 'center_ride_dash' || distToCenter <= 0.28) {
        const exitDash = selectBestDashDecision(
          enemyX,
          enemyY,
          enemyZ,
          startBlock,
          walkable,
          blocks,
          simTimeSec,
          preferHopId !== startBlock.id ? preferHopId : undefined,
          false,
        );
        if (exitDash) {
          return exitDash;
        }
      }
    }

    // Hold dead-center on moving_2x2 without walking off to its edges
    if (distToCenter <= 0.08) {
      return {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        wantsDash: false,
        dashDirX: -1,
        dashDirZ: 0,
      };
    }
    const steerMag = Math.min(1, distToCenter * 2.5);
    return {
      moveX: (cx / distToCenter) * steerMag,
      moveZ: (cz / distToCenter) * steerMag,
      sprint: false,
      wantsDash: false,
      dashDirX: -1,
      dashDirZ: 0,
    };
  }

  // Fallback: If no graph path from startBlock, search forward in goal direction (-X)
  // for any platform reachable within dash reach (<= 4.85u) instead of getting stuck!
  if (bestTarget.id === startBlock.id) {
    let forwardReachableDeck: ArenaBlock | null = null;
    let closestForwardDist = Infinity;
    for (const w of walkable) {
      if (w.id === startBlock.id) continue;
      const gapX = Math.max(
        0,
        Math.abs(startBlock.x - w.x) - (startBlock.width + w.width) / 2,
      );
      const gapZ = Math.max(
        0,
        Math.abs(startBlock.z - w.z) - (startBlock.depth + w.depth) / 2,
      );
      const gap = Math.hypot(gapX, gapZ);
      if (gap <= 4.35 && w.x < startBlock.x + 0.5) {
        if (gap < closestForwardDist) {
          closestForwardDist = gap;
          forwardReachableDeck = w;
        }
      }
    }

    if (forwardReachableDeck) {
      bestTarget = forwardReachableDeck;
    } else {
      // Safely wait at current block center/near edge (or brake on ice!)
      if (isOnIce && curSpeed > 0.6) {
        const brake = getIceBrakeVector(enemyX, enemyZ, curVx, curVz, startBlock);
        return {
          moveX: brake.x,
          moveZ: brake.z,
          sprint: false,
          wantsDash: false,
          dashDirX: brake.x || -1,
          dashDirZ: brake.z,
        };
      }
      const safePt = getSafestLandingPointOnBlock(
        startBlock,
        startBlock.x - Math.max(0, startBlock.width / 2 - 0.7),
        startBlock.z,
        blocks,
        simTimeSec,
      );
      const dx = safePt.x - enemyX;
      const dz = safePt.z - enemyZ;
      const d = Math.hypot(dx, dz);
      if (d < 0.25) return idle;
      return {
        moveX: dx / d,
        moveZ: dz / d,
        sprint: false,
        wantsDash: false,
        dashDirX: dx / d,
        dashDirZ: dz / d,
      };
    }
  }

  // Walk back from bestTarget to find immediate next hop after startBlock
  let hopId = bestTarget.id;
  let hopNeedsDash = false;
  let hopPortalSrc: ArenaBlock | undefined;
  while (prevMap.has(hopId)) {
    const step = prevMap.get(hopId)!;
    if (step.from === startBlock.id) {
      hopNeedsDash = step.needsDash;
      hopPortalSrc = step.portalSrc;
      break;
    }
    hopId = step.from;
  }

  const nextBlock = walkable.find((b) => b.id === hopId);
  if (!nextBlock) return idle;

  // 2) Bot is boarding moving_2x2: wait at fixed edge spot until moving block arrives within dash range!
  if (nextBlock.kind === 'moving_2x2') {
    const gapToMvX = Math.max(
      0,
      Math.abs(startBlock.x - nextBlock.x) -
        (startBlock.width + nextBlock.width) / 2,
    );
    const gapToMvZ = Math.max(
      0,
      Math.abs(startBlock.z - nextBlock.z) -
        (startBlock.depth + nextBlock.depth) / 2,
    );
    const gapToMv = Math.hypot(gapToMvX, gapToMvZ);
    if (gapToMv > 4.2) {
      // Moving block is too far away: move to fixed anchor-facing edge and wait without pacing
      const edgeTarget = getSafestLandingPointOnBlock(
        startBlock,
        nextBlock.anchorX ?? nextBlock.x,
        nextBlock.anchorZ ?? nextBlock.z,
        blocks,
        simTimeSec,
      );
      const edx = edgeTarget.x - enemyX;
      const edz = edgeTarget.z - enemyZ;
      const edd = Math.hypot(edx, edz);
      if (edd < 0.35) {
        return {
          moveX: 0,
          moveZ: 0,
          sprint: false,
          wantsDash: false,
          dashDirX: nextBlock.x - enemyX,
          dashDirZ: nextBlock.z - enemyZ,
        };
      }
      return {
        moveX: edx / edd,
        moveZ: edz / edd,
        sprint: false,
        wantsDash: false,
        dashDirX: edx / edd,
        dashDirZ: edz / edd,
      };
    }
  }

  // Also prioritize open-topped platforms in the 120-degree forward cone!
  if (!hopPortalSrc && canDashNow) {
    const gapBetween = getBoxEdgeGap(startBlock, nextBlock);
    let wantsConeDash = true;
    if (rlPolicy && gapBetween < 0.8) {
      const gapChoice = selectMoveActionFromPolicy(
        rlPolicy,
        'gap_edge',
        'dash_across',
        'cautious_hold',
        rng,
        rlMoveTrace,
      );
      wantsConeDash = gapChoice === 'dash_across';
    }
    if (wantsConeDash) {
      const openConeDash = selectBestDashDecision(
        enemyX,
        enemyY,
        enemyZ,
        startBlock,
        walkable,
        blocks,
        simTimeSec,
        nextBlock.id,
        false,
        true,
      );
      if (openConeDash) {
        if (rlMoveTrace) {
          rlMoveTrace['gap_edge:dash_across'] =
            (rlMoveTrace['gap_edge:dash_across'] ?? 0) + 1;
        }
        return openConeDash;
      }
    }
  }

  // Calculate target landing point on near edge of next block
  let destX: number;
  let destZ: number;
  if (hopPortalSrc) {
    destX = hopPortalSrc.x;
    destZ = hopPortalSrc.z;
  } else {
    const landing = getSafestLandingPointOnBlock(
      nextBlock,
      enemyX,
      enemyZ,
      blocks,
      simTimeSec,
    );
    destX = landing.x;
    destZ = landing.z;
  }

  // Spinner_4x4 outer-rim routing:
  // When standing on or approaching a spinner_4x4, route around the safe outer side rim/corners (z = block.z +/- 1.58)
  // so characters NEVER walk or cut diagonally into the rotating cylinder!
  if (!hopPortalSrc) {
    if (startBlock.kind === 'spinner_4x4') {
      const prefSign = enemyZ >= startBlock.z ? 1 : -1;
      const safeZ = startBlock.z + prefSign * 1.58;

      if (enemyX > startBlock.x - 1.25) {
        // Still on rear half or mid section of spinner:
        // Walk along the safe outer side lane toward the front exit corner!
        destX = startBlock.x - 1.6;
        destZ = safeZ;
      } else {
        // On front corner/rim of spinner:
        // Ahead is nextBlock. Maintain safe side lane alignment so the character steps straight
        // forward (-X) off the spinner onto nextBlock without turning inward into the cylinder!
        const clampedNextZ = Math.max(
          nextBlock.z - nextBlock.depth / 2 + 0.45,
          Math.min(nextBlock.z + nextBlock.depth / 2 - 0.45, safeZ),
        );
        destX =
          nextBlock.x >= startBlock.x
            ? nextBlock.x - 1.2
            : nextBlock.x + nextBlock.width / 2 - 0.5;
        destZ = clampedNextZ;
      }
    } else if (nextBlock.kind === 'spinner_4x4') {
      // Approaching spinner_4x4 from an adjacent block:
      // Target the nearest rear safe corner/rim (x = nextBlock.x + 1.55, z = nextBlock.z +/- 1.58), NEVER the center drum!
      const prefSign = enemyZ >= nextBlock.z ? 1 : -1;
      const safeZ = nextBlock.z + prefSign * 1.58;
      destX = nextBlock.x + 1.55;
      destZ = safeZ;
    }
  }

  let dx = destX - enemyX;
  let dz = destZ - enemyZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return idle;
  let nx = dx / dist;
  let nz = dz / dist;

  // 120-degree cone trap-avoiding steering: if straight line approaches a mine, barbed, blackhole, guard bot, wall, or active trap,
  // smoothly steer around it inside the 120-degree cone instead of colliding or freezing!
  const steered = steerWalkDirectionAvoidingTraps(
    enemyX,
    enemyY,
    enemyZ,
    nx,
    nz,
    blocks,
    simTimeSec,
  );
  nx = steered.nx;
  nz = steered.nz;

  // Hazard timing: check active traps ahead (longer lookahead on ice so momentum doesn't carry into edge/trap)
  const hasTimedAhead =
    nextBlock.kind === 'spike_4x4' ||
    nextBlock.kind === 'spinner_4x4' ||
    blocks.some(
      (b) =>
        (b.kind === 'spike_4x4' || b.kind === 'fire_1x1' || b.kind === 'spinner_4x4') &&
        Math.hypot(b.x - enemyX, b.z - enemyZ) <= 5.0,
    );
  let cautionScale = 1.0;
  if (rlPolicy && hasTimedAhead) {
    const hazardChoice = selectMoveActionFromPolicy(
      rlPolicy,
      'timed_hazard',
      'wait_window',
      'rush_through',
      rng,
      rlMoveTrace,
    );
    cautionScale = hazardChoice === 'wait_window' ? 1.15 : 0.72;
  }
  const probeDist =
    (isOnIce ? Math.max(0.85, Math.min(1.45, 0.65 + curSpeed * 0.12)) : 0.55) *
    cautionScale;
  const probeX = enemyX + nx * probeDist;
  const probeZ = enemyZ + nz * probeDist;

  // 2. Spike Trap timing check: if nextBlock or target point is on a spike trap that is active or about to pop, WAIT!
  const targetSpikeBlock =
    nextBlock.kind === 'spike_4x4'
      ? nextBlock
      : blocks.find(
          (b) =>
            b.kind === 'spike_4x4' &&
            Math.abs(destX - b.x) <= b.width / 2 + 0.2 &&
            Math.abs(destZ - b.z) <= b.depth / 2 + 0.2,
        );
  if (
    targetSpikeBlock &&
    targetSpikeBlock.id !== startBlock.id &&
    !isSpikeSafeForWindow(targetSpikeBlock, simTimeSec, 0.5 * cautionScale)
  ) {
    if (isOnIce && curSpeed > 0.6) {
      const brake = getIceBrakeVector(enemyX, enemyZ, curVx, curVz, startBlock);
      return {
        moveX: brake.x,
        moveZ: brake.z,
        sprint: false,
        wantsDash: false,
        dashDirX: nx,
        dashDirZ: nz,
      };
    }
    // Spikes are active or about to pop: wait safely at edge!
    return {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      wantsDash: false,
      dashDirX: nx,
      dashDirZ: nz,
    };
  }

  // If already on spike trap and it will pop soon, sprint off immediately!
  const curIsSpike = startBlock.kind === 'spike_4x4';
  const urgentFlee =
    curIsSpike && !isSpikeSafeForWindow(startBlock, simTimeSec, 0.45);

  // 3. Dynamic Hazard Timing (Spinner & Fire Breather):
  // For Spinner, only check the actual short transit window (0.04s..0.16s) through probeX so bots never freeze when forward lane is clear!
  const probeHazNow = checkHazardHit(
    probeX,
    enemyY,
    probeZ,
    PLAYER_SPEC.radiusUnits,
    blocks,
    simTimeSec + 0.04,
  );
  const probeHazSpinnerTransit = checkHazardHit(
    probeX,
    enemyY,
    probeZ,
    PLAYER_SPEC.radiusUnits,
    blocks,
    simTimeSec + 0.16,
  );
  const probeHazFireSoon = checkHazardHit(
    probeX,
    enemyY,
    probeZ,
    PLAYER_SPEC.radiusUnits,
    blocks,
    simTimeSec + 0.45,
  );
  const isSpinnerBlocking =
    probeHazNow.reason === 'spinner' ||
    probeHazSpinnerTransit.reason === 'spinner';
  const isFireBlocking =
    probeHazNow.reason === 'fire' || probeHazFireSoon.reason === 'fire';

  if ((isSpinnerBlocking || isFireBlocking) && !urgentFlee) {
    // Can the bot dash cleanly over/through without landing inside blades?
    if (canDashNow) {
      const dirDash = selectBestDashDecision(
        enemyX,
        enemyY,
        enemyZ,
        startBlock,
        walkable,
        blocks,
        simTimeSec,
        nextBlock.id,
        false,
      );
      if (dirDash) return dirDash;
    }

    // If on spinner and already on or past the safe front rim, continue forward off the block rather than freezing!
    if (
      isSpinnerBlocking &&
      startBlock.kind === 'spinner_4x4' &&
      enemyX <= startBlock.x - 1.2
    ) {
      return {
        moveX: -1,
        moveZ: 0,
        sprint: true,
        wantsDash: false,
        dashDirX: -1,
        dashDirZ: 0,
      };
    }

    // Never freeze inside a spinner's sweep circle! Move immediately to nearest safe outer corner
    if (
      isSpinnerBlocking &&
      startBlock.kind === 'spinner_4x4' &&
      !isPointOutsideSpinnerSweep(enemyX, enemyZ, startBlock)
    ) {
      const escX =
        startBlock.x + (enemyX <= startBlock.x - 0.15 ? -1.56 : 1.56) - enemyX;
      const escZ =
        startBlock.z + (enemyZ >= startBlock.z ? 1.56 : -1.56) - enemyZ;
      const escDist = Math.hypot(escX, escZ);
      if (escDist > 0.05) {
        return {
          moveX: escX / escDist,
          moveZ: escZ / escDist,
          sprint: true,
          wantsDash: false,
          dashDirX: escX / escDist,
          dashDirZ: escZ / escDist,
        };
      }
    }

    if (isOnIce && curSpeed > 0.6) {
      const brake = getIceBrakeVector(enemyX, enemyZ, curVx, curVz, startBlock);
      return {
        moveX: brake.x,
        moveZ: brake.z,
        sprint: false,
        wantsDash: false,
        dashDirX: nx,
        dashDirZ: nz,
      };
    }

    // Cannot dash through safely: HOLD position at safe edge/corner and wait for spinner arm or fire beam to rotate away!
    return {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      wantsDash: false,
      dashDirX: nx,
      dashDirZ: nz,
    };
  }

  // 4. Emergency Dodge if ALREADY standing in lethal path of spinner or fire beam:
  const curStandingHaz = checkHazardHit(
    enemyX,
    enemyY,
    enemyZ,
    PLAYER_SPEC.radiusUnits,
    blocks,
    simTimeSec + 0.25,
  );
  if (
    (curStandingHaz.reason === 'spinner' || curStandingHaz.reason === 'fire') &&
    canDashNow
  ) {
    const emergencyDash = selectBestDashDecision(
      enemyX,
      enemyY,
      enemyZ,
      startBlock,
      walkable,
      blocks,
      simTimeSec,
      nextBlock.id,
      true,
    );
    if (emergencyDash) return emergencyDash;
  }

  // 5. Active Bomb Blast Hold: NEVER walk into a ticking bomb's 4x4x6 blast zone — wait 1.25s for it to detonate!
  if (isPointInsideAnyBombBlast(probeX, enemyY, probeZ, blocks, 0.2)) {
    if (isOnIce && curSpeed > 0.6) {
      const brake = getIceBrakeVector(enemyX, enemyZ, curVx, curVz, startBlock);
      return {
        moveX: brake.x,
        moveZ: brake.z,
        sprint: false,
        wantsDash: false,
        dashDirX: nx,
        dashDirZ: nz,
      };
    }
    return {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      wantsDash: false,
      dashDirX: nx,
      dashDirZ: nz,
    };
  }

  const hazardAhead = probeHazNow;
  if (hazardAhead.killed && !urgentFlee) {
    // Try dashing cleanly using general directional dash priority (forward -> front-diagonal -> sideways, trap-free preferred)
    if (canDashNow) {
      const hazDash = selectBestDashDecision(
        enemyX,
        enemyY,
        enemyZ,
        startBlock,
        walkable,
        blocks,
        simTimeSec,
        nextBlock.id,
        false,
      );
      if (hazDash) return hazDash;
    }
    if (isOnIce && curSpeed > 0.6) {
      const brake = getIceBrakeVector(enemyX, enemyZ, curVx, curVz, startBlock);
      return {
        moveX: brake.x,
        moveZ: brake.z,
        sprint: false,
        wantsDash: false,
        dashDirX: nx,
        dashDirZ: nz,
      };
    }
    // Otherwise hold safely instead of oscillating off edge
    return {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      wantsDash: false,
      dashDirX: nx,
      dashDirZ: nz,
    };
  }

  const probeSupport = getSupportHeightAt(
    probeX,
    probeZ,
    enemyY,
    0.08,
    blocks,
  );

  // If stepping forward drops into water -> dash using general priority (Forward -> Front-Diagonal -> Sideways, trap-free preferred)!
  if (probeSupport.height < 3.5) {
    if (canDashNow) {
      const gapDash = selectBestDashDecision(
        enemyX,
        enemyY,
        enemyZ,
        startBlock,
        walkable,
        blocks,
        simTimeSec,
        nextBlock.id,
        false,
      );
      if (gapDash) {
        if (rlMoveTrace) {
          rlMoveTrace['gap_edge:dash_across'] =
            (rlMoveTrace['gap_edge:dash_across'] ?? 0) + 1;
        }
        return gapDash;
      }
    }

    // On ice, actively brake/re-center instead of sliding off the rim while waiting for dash cooldown!
    if (isOnIce && curSpeed > 0.6) {
      const brake = getIceBrakeVector(enemyX, enemyZ, curVx, curVz, startBlock);
      return {
        moveX: brake.x,
        moveZ: brake.z,
        sprint: false,
        wantsDash: false,
        dashDirX: nx,
        dashDirZ: nz,
      };
    }

    // Dash not ready or landing not yet reachable: wait at edge rather than falling into water!
    return {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      wantsDash: false,
      dashDirX: nx,
      dashDirZ: nz,
    };
  }

  let wantsSprint = !isOnIce && (urgentFlee || !hopNeedsDash || dist > 1.35);
  if (rlPolicy && !isOnIce) {
    const bridgeAct = selectMoveActionFromPolicy(
      rlPolicy,
      'open_bridge',
      'sprint',
      'steady_walk',
      rng,
      rlMoveTrace,
    );
    wantsSprint = urgentFlee || bridgeAct === 'sprint';
  }
  return {
    moveX: nx,
    moveZ: nz,
    sprint: wantsSprint,
    wantsDash: false,
    dashDirX: nx,
    dashDirZ: nz,
  };
}

export function isClampSafeToArena(x: number, z: number): boolean {
  return (
    x >= -HALF_TERRAIN_W &&
    x <= HALF_TERRAIN_W &&
    z >= -HALF_TERRAIN_L &&
    z <= HALF_TERRAIN_L
  );
}

function mirrorRotationDegX(deg: BlockRotationDeg): BlockRotationDeg {
  if (deg === 0) return 180;
  if (deg === 180) return 0;
  return deg;
}

function mirrorBlockAcrossX(b: ArenaBlock): ArenaBlock {
  const preserveSpinRot = b.kind === 'fire_1x1' || b.kind === 'spinner_4x4';
  return {
    ...b,
    id: b.id === 'left' ? 'right' : b.id === 'right' ? 'left' : b.id,
    kind:
      b.kind === 'base_left'
        ? 'base_right'
        : b.kind === 'base_right'
          ? 'base_left'
          : b.kind,
    x: -b.x,
    anchorX: b.anchorX !== undefined ? -b.anchorX : undefined,
    rotationDeg: preserveSpinRot ? b.rotationDeg : mirrorRotationDegX(b.rotationDeg),
    mirrorSpinX: preserveSpinRot ? !b.mirrorSpinX : b.mirrorSpinX,
  };
}

export function pickAiDraftCardForTeam(
  team: 'left' | 'right',
  cards: readonly DraftCardState[],
  existingBlocks: readonly ArenaBlock[],
  pickedKinds: readonly BuildableBlockKind[],
  rng: () => number = Math.random,
  rlPolicy: RlPolicy | null = null,
): number {
  if (team === 'right') {
    return pickAiDraftCard(cards, existingBlocks, pickedKinds, rng, rlPolicy);
  }
  const mirroredCards: DraftCardState[] = cards.map((c) => ({
    ...c,
    pickedBy:
      c.pickedBy === 'player' ? 'ai' : c.pickedBy === 'ai' ? 'player' : null,
  }));
  const mirroredBlocks = existingBlocks.map(mirrorBlockAcrossX);
  return pickAiDraftCard(mirroredCards, mirroredBlocks, pickedKinds, rng, rlPolicy);
}

export function planAiBlockPlacementForTeam(
  team: 'left' | 'right',
  kind: BuildableBlockKind,
  existingBlocks: readonly ArenaBlock[],
  rng: () => number = Math.random,
  rlPolicy: RlPolicy | null = null,
  preferredTactic?: RlPlatformTactic | RlTrapTactic,
): PlannedPlacement | null {
  if (team === 'right') {
    return planAiBlockPlacement(kind, existingBlocks, rng, rlPolicy, preferredTactic);
  }
  const mirroredBlocks = existingBlocks.map(mirrorBlockAcrossX);
  const plan = planAiBlockPlacement(
    kind,
    mirroredBlocks,
    rng,
    rlPolicy,
    preferredTactic,
  );
  if (!plan) return null;
  return {
    x: -plan.x,
    z: plan.z,
    rotationDeg: mirrorRotationDegX(plan.rotationDeg),
  };
}

export function computeAiMoveStepForTeam(
  team: 'left' | 'right',
  px: number,
  py: number,
  pz: number,
  dashCooldown: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
  projectiles?: ReadonlyArray<{
    x: number;
    y: number;
    z: number;
    dirX: number;
    dirZ: number;
  }>,
  curVx: number = 0,
  curVz: number = 0,
  rlPolicy: RlPolicy | null = null,
  rng: () => number = Math.random,
  rlMoveTrace?: Record<string, number>,
): AiMoveDecision {
  if (team === 'right') {
    return computeAiMoveStep(
      px,
      py,
      pz,
      dashCooldown,
      blocks,
      simTimeSec,
      projectiles,
      curVx,
      curVz,
      rlPolicy,
      rng,
      rlMoveTrace,
    );
  }
  const mirroredBlocks = blocks.map(mirrorBlockAcrossX);
  const mirroredProjectiles = projectiles?.map((p) => ({
    x: -p.x,
    y: p.y,
    z: p.z,
    dirX: -p.dirX,
    dirZ: p.dirZ,
  }));
  const decision = computeAiMoveStep(
    -px,
    py,
    pz,
    dashCooldown,
    mirroredBlocks,
    simTimeSec,
    mirroredProjectiles,
    -curVx,
    curVz,
    rlPolicy,
    rng,
    rlMoveTrace,
  );
  return {
    moveX: -decision.moveX,
    moveZ: decision.moveZ,
    sprint: decision.sprint,
    wantsDash: decision.wantsDash,
    dashDirX: -decision.dashDirX,
    dashDirZ: decision.dashDirZ,
  };
}

