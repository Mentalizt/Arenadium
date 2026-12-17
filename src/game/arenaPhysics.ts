export const PIXELS_PER_UNIT = 32;

export const TERRAIN_SPEC = {
  width: 48, // X axis (-24 to +24)
  length: 28, // Z axis (-14 to +14)
  height: 0, // Y = 0 flat arena floor
} as const;

export const WATER_SPEC = {
  height: 1, // 1 unit high animated water (Y: 0 -> 1)
} as const;

export const HALF_TERRAIN_W = TERRAIN_SPEC.width / 2; // 24
export const HALF_TERRAIN_L = TERRAIN_SPEC.length / 2; // 14

export const STADIUM_GAP = 2; // 2 units between arena and stadium stands

export const BLOCK_SPEC = {
  width: 4,
  depth: 4,
  height: 4,
} as const;

export type BuildableBlockKind =
  | 'flat_4x4'
  | 'flat_2x6'
  | 'sticky_4x4'
  | 'ice_4x4'
  | 'launcher_4x4'
  | 'fragile_4x4'
  | 'spike_4x4'
  | 'spinner_4x4'
  | 'barbed_4x4'
  | 'fire_1x1'
  | 'crossbow_1x1'
  | 'moving_2x2'
  | 'wall_air'
  | 'fan_wall'
  | 'teleporter_1x1'
  | 'blackhole_1x1'
  | 'mine_1x1'
  | 'bot_16x24'
  | 'bomb_4x6';

export type ArenaBlockKind = 'base_left' | 'base_right' | BuildableBlockKind;

export type BlockRotationDeg = 0 | 90 | 180 | 270;

export interface ArenaBlock {
  id: string;
  kind: ArenaBlockKind;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number; // top Y elevation
  bottomY: number; // bottom Y elevation (0 for grounded, 3 for floating 1u-thick 2x2x4)
  rotationDeg: BlockRotationDeg;
  placedAtSec: number;
  anchorX?: number;
  anchorZ?: number;
  mirrorSpinX?: boolean;
}

export type BuildableCategory = 'platform' | 'trap' | 'special';

export interface BuildableCatalogEntry {
  kind: BuildableBlockKind;
  category: BuildableCategory;
  name: string;
  sizeLabel: string;
  summary: string;
  baseWidth: number;
  baseDepth: number;
  height: number;
  thickness: number;
  rotatable: boolean;
}

export const BUILDABLE_CATALOG: readonly BuildableCatalogEntry[] = [
  {
    kind: 'flat_4x4',
    category: 'platform',
    name: 'Flat Block',
    sizeLabel: '4×4×4 · Y:0–4',
    summary: 'Solid standard platform for safe crossing.',
    baseWidth: 4,
    baseDepth: 4,
    height: 4,
    thickness: 4,
    rotatable: false,
  },
  {
    kind: 'flat_2x6',
    category: 'platform',
    name: 'Long Bridge',
    sizeLabel: '2×6×4 · Y:0–4',
    summary: 'Narrow rotatable bridge for spanning wide gaps.',
    baseWidth: 2,
    baseDepth: 6,
    height: 4,
    thickness: 4,
    rotatable: true,
  },
  {
    kind: 'sticky_4x4',
    category: 'platform',
    name: 'Sticky Block',
    sizeLabel: '4×4×4 · Y:0–4',
    summary: 'Slows movement and disables sprinting, while dashing still works.',
    baseWidth: 4,
    baseDepth: 4,
    height: 4,
    thickness: 4,
    rotatable: false,
  },
  {
    kind: 'ice_4x4',
    category: 'platform',
    name: 'Ice Block',
    sizeLabel: '4×4×4 · Y:0–4',
    summary: 'Low-friction frozen surface that makes players slide.',
    baseWidth: 4,
    baseDepth: 4,
    height: 4,
    thickness: 4,
    rotatable: false,
  },
  {
    kind: 'moving_2x2',
    category: 'platform',
    name: 'Moving Block',
    sizeLabel: '2×2×1 · Y:3–4',
    summary: 'Floating platform that glides back and forth in the arrow direction.',
    baseWidth: 2,
    baseDepth: 2,
    height: 4,
    thickness: 1,
    rotatable: true,
  },
  {
    kind: 'fragile_4x4',
    category: 'platform',
    name: 'Fragile Block',
    sizeLabel: '4×4×1 · Y:3–4',
    summary: 'Floating platform that cracks and collapses shortly after being stepped on.',
    baseWidth: 4,
    baseDepth: 4,
    height: 4,
    thickness: 1,
    rotatable: false,
  },
  {
    kind: 'launcher_4x4',
    category: 'special',
    name: 'Launch Pad',
    sizeLabel: '4×4×4 · 5s',
    summary: 'Periodically launches nearby players in a high arc over obstacles.',
    baseWidth: 4,
    baseDepth: 4,
    height: 4,
    thickness: 4,
    rotatable: true,
  },
  {
    kind: 'spike_4x4',
    category: 'trap',
    name: 'Spike Trap',
    sizeLabel: '4×4×4 · 3s',
    summary: 'Periodically extends lethal spikes across its top surface.',
    baseWidth: 4,
    baseDepth: 4,
    height: 4,
    thickness: 4,
    rotatable: false,
  },
  {
    kind: 'spinner_4x4',
    category: 'trap',
    name: 'Spinning Blade',
    sizeLabel: '4×4×4 · Y:4+',
    summary: 'Sweeps a rotating spiked bar across the top to eliminate players.',
    baseWidth: 4,
    baseDepth: 4,
    height: 4,
    thickness: 4,
    rotatable: false,
  },
  {
    kind: 'barbed_4x4',
    category: 'trap',
    name: 'Barbed Wire',
    sizeLabel: '4×4×1 · Y:4–5',
    summary: 'Elevated wire hazard that eliminates anyone who touches it.',
    baseWidth: 4,
    baseDepth: 4,
    height: 5, // bottomY = 4, topY = 5
    thickness: 1,
    rotatable: false,
  },
  {
    kind: 'fire_1x1',
    category: 'trap',
    name: 'Flame Turret',
    sizeLabel: '1×1×4 · ≥7u',
    summary: 'Spins steadily and blasts twin streams of deadly fire.',
    baseWidth: 1,
    baseDepth: 1,
    height: 4,
    thickness: 4,
    rotatable: true,
  },
  {
    kind: 'crossbow_1x1',
    category: 'trap',
    name: 'Crossbow Turret',
    sizeLabel: '1×1×4 · 2s',
    summary: 'Fires deadly bolts straight ahead in the facing direction.',
    baseWidth: 1,
    baseDepth: 1,
    height: 4,
    thickness: 4,
    rotatable: true,
  },
  {
    kind: 'mine_1x1',
    category: 'trap',
    name: 'Landmine',
    sizeLabel: '1×1×0.22 · Top',
    summary: 'Placed on top of a platform and explodes when stepped on.',
    baseWidth: 1,
    baseDepth: 1,
    height: 4.22, // bottomY = 4, topY = 4.22
    thickness: 0.22,
    rotatable: false,
  },
  {
    kind: 'wall_air',
    category: 'special',
    name: 'Air Wall',
    sizeLabel: '0.5×4×2 · Y:4–6',
    summary: 'Floating barrier that blocks movement, bolts, fire, and wind.',
    baseWidth: 0.5,
    baseDepth: 4,
    height: 6, // bottomY = 4, topY = 6
    thickness: 2,
    rotatable: true,
  },
  {
    kind: 'fan_wall',
    category: 'special',
    name: 'Wind Fan',
    sizeLabel: '0.5×2×2 · ≥7u',
    summary: 'Blows a steady gust that pushes players in the facing direction.',
    baseWidth: 0.5,
    baseDepth: 2,
    height: 6, // bottomY = 4, topY = 6
    thickness: 2,
    rotatable: true,
  },
  {
    kind: 'teleporter_1x1',
    category: 'special',
    name: 'Teleporter',
    sizeLabel: '1×1×0.05 · Top',
    summary: 'Placed on top of a block to warp players to its paired portal.',
    baseWidth: 1,
    baseDepth: 1,
    height: 4.05, // thin layer bottomY = 4, topY = 4.05
    thickness: 0.05,
    rotatable: false,
  },
  {
    kind: 'blackhole_1x1',
    category: 'special',
    name: 'Black Hole',
    sizeLabel: '1×1×1 · ≥7u',
    summary: 'Floating vortex that pulls nearby players inward and eliminates them.',
    baseWidth: 1,
    baseDepth: 1,
    height: 5, // bottomY = 4, topY = 5
    thickness: 1,
    rotatable: false,
  },
  {
    kind: 'bot_16x24',
    category: 'special',
    name: 'Guard Bot',
    sizeLabel: '16×16×24 px',
    summary: 'Patrols its platform, chasing and shoving nearby players off edges.',
    baseWidth: 0.5,
    baseDepth: 0.5,
    height: 4.75, // bottomY = 4, topY = 4.75
    thickness: 0.75,
    rotatable: false,
  },
  {
    kind: 'bomb_4x6',
    category: 'special',
    name: 'Bomb',
    sizeLabel: '32 px · 4×4×6',
    summary: 'Detonates after placement to destroy nearby blocks except bases.',
    baseWidth: 1,
    baseDepth: 1,
    height: 5, // bottomY = 4, topY = 5
    thickness: 1,
    rotatable: false,
  },
] as const;

export const ARENA_BLOCKS: readonly ArenaBlock[] = [
  {
    id: 'left',
    kind: 'base_left',
    x: -HALF_TERRAIN_W + BLOCK_SPEC.width / 2, // -22
    z: 0,
    width: BLOCK_SPEC.width,
    depth: BLOCK_SPEC.depth,
    height: BLOCK_SPEC.height,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  },
  {
    id: 'right',
    kind: 'base_right',
    x: HALF_TERRAIN_W - BLOCK_SPEC.width / 2, // +22
    z: 0,
    width: BLOCK_SPEC.width,
    depth: BLOCK_SPEC.depth,
    height: BLOCK_SPEC.height,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  },
] as const;

export const ARENA_MAX_BLOCKS = 30;

export function shouldClearArenaForBlockLimit(
  blocks: readonly ArenaBlock[],
): boolean {
  return blocks.length >= ARENA_MAX_BLOCKS;
}

export const TEAM_COLORS = {
  left: 0xef4444, // Red
  right: 0x3b82f6, // Blue
  center: 0xfacc15, // Yellow
} as const;

export const PLAYER_SPEC = {
  widthPx: 16,
  depthPx: 16,
  heightPx: 32,
  diameterUnits: 16 / PIXELS_PER_UNIT, // 0.5
  radiusUnits: 16 / PIXELS_PER_UNIT / 2, // 0.25
  heightUnits: 32 / PIXELS_PER_UNIT, // 1.0
  spawnX: ARENA_BLOCKS[0].x, // -22
  spawnY: ARENA_BLOCKS[0].height, // 4
  spawnZ: ARENA_BLOCKS[0].z, // 0
} as const;

export const ENEMY_SPEC = {
  spawnX: ARENA_BLOCKS[1].x, // +22
  spawnY: ARENA_BLOCKS[1].height, // 4
  spawnZ: ARENA_BLOCKS[1].z, // 0
} as const;

export const MOVEMENT_SPEC = {
  baseSpeed: 4, // 4 units per second
  sprintMultiplier: 1.5, // +50% faster running (6 u/s)
  dashDistance: 5, // exactly 5 units dash
  dashDuration: 0.14, // seconds for dash travel
  dashCooldown: 1.1, // seconds between dashes
} as const;

export const CAMERA_SPEC = {
  pitchDegrees: 45, // 45 deg from below (+Z)
  fovDegrees: 48,
  minDistance: 8,
  maxDistance: 32,
  defaultDistance: 24,
} as const;

export function getCameraOffsets(distance: number): {
  distance: number;
  offsetY: number;
  offsetZ: number;
} {
  const clamped = Math.round(
    Math.max(CAMERA_SPEC.minDistance, Math.min(CAMERA_SPEC.maxDistance, distance)),
  );
  return {
    distance: clamped,
    offsetY: clamped / Math.SQRT2,
    offsetZ: clamped / Math.SQRT2,
  };
}

export const HAZARD_SPEC = {
  spikePeriodSec: 3.0,
  spikeActiveSec: 1.5,
  spikeHeightUnits: 1.0,
  spikeCoords: [-1.15, 0, 1.15] as readonly number[],
  spikeConeRadius: 0.26,
  spinnerWidthUnits: 0.5, // narrowed by 0.5 (1.0 -> 0.5)
  spinnerLengthUnits: 3.5, // lengthened by 0.5 (3.0 -> 3.5)
  spinnerAngularSpeed: 2.4, // rad/s clockwise
  spinnerZOffsets: [-1.45, -0.87, -0.29, 0.29, 0.87, 1.45] as readonly number[],
  spinnerSpikeReach: 0.48,
  spinnerSpikeBaseRadius: 0.085,
  fireCycleSec: 10.0,
  fireLengthUnits: 6.0,
  fireWidthUnits: 0.5,
  fireNozzleStartZ: 0.36,
} as const;

export const MOVING_BLOCK_SPEC = {
  travelDistance: 6.0, // moves 6 units back and forth
  oneWaySec: 2.5, // 5.0s full round-trip
  thickness: 1.0, // 1 unit thick floating slab (y: 3 -> 4)
} as const;

export const CROSSBOW_SPEC = {
  firePeriodSec: 2.0, // fires every 2 seconds
  firstShotOffsetSec: 0.25, // initial bolt shortly after placement, then every 2s
  arrowSpeed: 8.0, // 8 units/second
  arrowY: 4.48,
  arrowRadius: 0.14,
  arrowLength: 0.9,
  turretTopY: 4.75, // solid upper housing height so characters cannot enter crossbow
} as const;

export const FAN_SPEC = {
  widthUnits: 2.0,
  rangeUnits: 6.0,
  pushSpeed: 5.8,
} as const;

export const BOT_SPEC = {
  widthPx: 16,
  depthPx: 16,
  heightPx: 24,
  radiusUnits: 16 / PIXELS_PER_UNIT / 2, // 0.25
  heightUnits: 24 / PIXELS_PER_UNIT, // 0.75
  speed: MOVEMENT_SPEC.baseSpeed * 0.5, // half character speed (2.0 u/s)
  detectRadius: 4.0,
  pushSpeed: 5.4,
} as const;

export const BARRIER_SPEC = {
  heightUnits: 6, // raised 2 units higher (4 -> 6)
} as const;

export const BUILD_RULES_SPEC = {
  turretMinDistFromBase: 7, // fire, crossbow, fan, blackhole must stay >= 7u away from base blocks
  maxCorpses: 10,
  bombFuseSec: 1.25,
} as const;

export const BOMB_BLAST_SPEC = {
  widthUnits: 4,
  depthUnits: 4,
  heightUnits: 6, // kills/destroys inside [bx-2..bx+2] x [bz-2..bz+2] x [0..6]
} as const;

export const LAUNCHER_SPEC = {
  periodSec: 5.0,
  firstLaunchOffsetSec: 5.0, // fires every 5s cleanly (t = 5, 10, 15...)
  distance: 8.0, // launches up to 8 units horizontally
  flightDurationSec: 0.85,
  launchVy: 14.12, // peak y gain = 14.12^2 / (2 * 33.2) = 3.0 -> peak y = 7.0 (clears y=6 walls!)
  gravity: 33.2,
  popHeight: 0.5, // pops +0.5u upward ONLY during launch
  popDurationSec: 0.22,
} as const;

export const FRAGILE_SPEC = {
  crackIntervalSec: 0.5,
  breakSec: 2.0,
} as const;

export const TELEPORTER_SPEC = {
  radius: 0.5,
  triggerRadius: 0.62,
  cooldownSec: 1.0,
  pairColors: [0x22d3ee, 0xa855f7, 0x34d399, 0xf472b6, 0xfacc15] as readonly number[],
} as const;

export const BLACKHOLE_SPEC = {
  pullRadius: 6.0,
  minPullSpeed: 0.95,
  maxPullSpeed: 3.98,
  coreRadius: 0.34,
} as const;

export const MINE_SPEC = {
  triggerRadius: 0.72,
  blastRadius: 1.85,
  armDelaySec: 0.5,
} as const;

export interface Vec2 {
  x: number;
  z: number;
}

export interface BarrierClampResult {
  x: number;
  z: number;
  hitX: boolean;
  hitZ: boolean;
  hitEdge: 'left' | 'right' | 'top' | 'bottom' | null;
}

export function getMoveSpeed(
  sprintActive: boolean,
  surfaceKind: ArenaBlockKind | null = null,
): number {
  if (surfaceKind === 'sticky_4x4') {
    // Sticky block halves base speed (2 u/s) and blocks sprinting
    return MOVEMENT_SPEC.baseSpeed * 0.5;
  }
  return sprintActive
    ? MOVEMENT_SPEC.baseSpeed * MOVEMENT_SPEC.sprintMultiplier
    : MOVEMENT_SPEC.baseSpeed;
}

export function computeIceVelocityStep(
  curVx: number,
  curVz: number,
  inputX: number,
  inputZ: number,
  targetSpeed: number,
  dt: number,
): { vx: number; vz: number } {
  const inputMag = Math.hypot(inputX, inputZ);
  if (inputMag > 0.05) {
    const nx = inputX / Math.max(1, inputMag);
    const nz = inputZ / Math.max(1, inputMag);
    // Keep full speed + subtle ice glide boost so entering ice never slows the character down
    const iceSpeed = targetSpeed * 1.15;
    const goalVx = nx * iceSpeed;
    const goalVz = nz * iceSpeed;
    const accelAlpha = 1 - Math.exp(-3.6 * dt);
    return {
      vx: curVx + (goalVx - curVx) * accelAlpha,
      vz: curVz + (goalVz - curVz) * accelAlpha,
    };
  }
  // Very low ice friction produces a strong, long-lasting glide when input is released
  const glideDecay = Math.exp(-0.52 * dt);
  const nextVx = curVx * glideDecay;
  const nextVz = curVz * glideDecay;
  return {
    vx: Math.abs(nextVx) < 0.04 ? 0 : nextVx,
    vz: Math.abs(nextVz) < 0.04 ? 0 : nextVz,
  };
}

export function getDirectionFromRotationDeg(deg: BlockRotationDeg): Vec2 {
  switch (deg) {
    case 90:
      return { x: 0, z: 1 };
    case 180:
      return { x: -1, z: 0 };
    case 270:
      return { x: 0, z: -1 };
    default:
      return { x: 1, z: 0 };
  }
}

export function getMovingBlockState(
  anchorX: number,
  anchorZ: number,
  rotationDeg: BlockRotationDeg,
  elapsedSincePlacedSec: number,
): { x: number; z: number; distanceTraveled: number; forward: boolean } {
  const dir = getDirectionFromRotationDeg(rotationDeg);
  const clampedElapsed = Math.max(0, elapsedSincePlacedSec);
  const phase = (clampedElapsed / MOVING_BLOCK_SPEC.oneWaySec) * Math.PI;
  const ratio = 0.5 * (1 - Math.cos(phase));
  const dist = ratio * MOVING_BLOCK_SPEC.travelDistance;
  const forward = Math.sin(phase) >= 0;
  return {
    x: anchorX + dir.x * dist,
    z: anchorZ + dir.z * dist,
    distanceTraveled: dist,
    forward,
  };
}

export interface MovingBlockDynamicState {
  distanceTraveled: number;
  forward: boolean;
}

export function doesMovingBlockOverlapObstacle(
  nx: number,
  nz: number,
  block: Pick<ArenaBlock, 'id' | 'width' | 'depth' | 'bottomY' | 'height'>,
  allBlocks: readonly ArenaBlock[],
): boolean {
  const eps = 1e-4;
  const halfW = block.width / 2;
  const halfD = block.depth / 2;
  if (
    nx - halfW < -HALF_TERRAIN_W - eps ||
    nx + halfW > HALF_TERRAIN_W + eps ||
    nz - halfD < -HALF_TERRAIN_L - eps ||
    nz + halfD > HALF_TERRAIN_L + eps
  ) {
    return true;
  }

  for (const other of allBlocks) {
    if (other.id === block.id) continue;
    if (
      other.kind === 'bot_16x24' ||
      other.kind === 'mine_1x1' ||
      other.kind === 'teleporter_1x1' ||
      other.kind === 'barbed_4x4' ||
      other.kind === 'bomb_4x6' ||
      other.kind === 'blackhole_1x1' ||
      other.kind === 'wall_air' ||
      other.kind === 'fan_wall'
    ) {
      continue;
    }
    const overlapY =
      block.bottomY < other.height - eps && block.height > other.bottomY + eps;
    if (!overlapY) continue;
    const overlapX = Math.abs(nx - other.x) < halfW + other.width / 2 - eps;
    const overlapZ = Math.abs(nz - other.z) < halfD + other.depth / 2 - eps;
    if (overlapX && overlapZ) return true;
  }
  return false;
}

export function stepMovingBlockDynamic(
  block: Pick<ArenaBlock, 'id' | 'width' | 'depth' | 'bottomY' | 'height' | 'rotationDeg'>,
  anchorX: number,
  anchorZ: number,
  state: MovingBlockDynamicState,
  allBlocks: readonly ArenaBlock[],
  dt: number,
): { x: number; z: number; distanceTraveled: number; forward: boolean; bounced: boolean } {
  const dir = getDirectionFromRotationDeg(block.rotationDeg);
  const speed = MOVING_BLOCK_SPEC.travelDistance / MOVING_BLOCK_SPEC.oneWaySec;
  const totalMove = speed * Math.max(0, dt);
  const subSteps = Math.max(1, Math.ceil(totalMove / 0.08));
  const subDelta = totalMove / subSteps;

  let dist = state.distanceTraveled;
  let forward = state.forward;
  let bounced = false;

  for (let i = 0; i < subSteps; i++) {
    let nextDist = dist + (forward ? subDelta : -subDelta);
    if (nextDist >= MOVING_BLOCK_SPEC.travelDistance) {
      nextDist = MOVING_BLOCK_SPEC.travelDistance;
      const nxEnd = anchorX + dir.x * nextDist;
      const nzEnd = anchorZ + dir.z * nextDist;
      if (!doesMovingBlockOverlapObstacle(nxEnd, nzEnd, block, allBlocks)) {
        dist = nextDist;
      } else {
        bounced = true;
      }
      forward = false;
      continue;
    }
    if (nextDist <= 0) {
      nextDist = 0;
      const nxStart = anchorX;
      const nzStart = anchorZ;
      if (!doesMovingBlockOverlapObstacle(nxStart, nzStart, block, allBlocks)) {
        dist = 0;
      } else {
        bounced = true;
      }
      forward = true;
      continue;
    }

    const nx = anchorX + dir.x * nextDist;
    const nz = anchorZ + dir.z * nextDist;
    if (doesMovingBlockOverlapObstacle(nx, nz, block, allBlocks)) {
      forward = !forward;
      bounced = true;
    } else {
      dist = nextDist;
    }
  }

  return {
    x: anchorX + dir.x * dist,
    z: anchorZ + dir.z * dist,
    distanceTraveled: dist,
    forward,
    bounced,
  };
}

export function getEffectiveBlockSize(
  kind: BuildableBlockKind,
  rotationDeg: BlockRotationDeg,
): { width: number; depth: number; height: number; bottomY: number } {
  const entry = BUILDABLE_CATALOG.find((c) => c.kind === kind)!;
  const swapped = rotationDeg === 90 || rotationDeg === 270;
  return {
    width: swapped ? entry.baseDepth : entry.baseWidth,
    depth: swapped ? entry.baseWidth : entry.baseDepth,
    height: entry.height,
    bottomY: entry.height - entry.thickness,
  };
}

export function clampBlockCenterToArena(
  x: number,
  z: number,
  width: number,
  depth: number,
): { x: number; z: number } {
  const halfW = width / 2;
  const halfD = depth / 2;
  const minX = -HALF_TERRAIN_W + halfW;
  const maxX = HALF_TERRAIN_W - halfW;
  const minZ = -HALF_TERRAIN_L + halfD;
  const maxZ = HALF_TERRAIN_L - halfD;
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    z: Math.max(minZ, Math.min(maxZ, z)),
  };
}

export function stepBuildCursor(
  x: number,
  z: number,
  stepXUnits: number,
  stepZUnits: number,
  width: number,
  depth: number,
): { x: number; z: number } {
  // 1 unit = 32 px grid step
  const nextX = Math.round((x + stepXUnits) * 2) / 2;
  const nextZ = Math.round((z + stepZUnits) * 2) / 2;
  return clampBlockCenterToArena(nextX, nextZ, width, depth);
}

export function isTrapBlockKind(kind: ArenaBlockKind): boolean {
  return (
    kind === 'spike_4x4' ||
    kind === 'spinner_4x4' ||
    kind === 'barbed_4x4' ||
    kind === 'fire_1x1' ||
    kind === 'crossbow_1x1' ||
    kind === 'mine_1x1' ||
    kind === 'launcher_4x4'
  );
}

export function isTrapOrMovingBlockKind(kind: ArenaBlockKind): boolean {
  return (
    isTrapBlockKind(kind) ||
    kind === 'moving_2x2' ||
    kind === 'bot_16x24' ||
    kind === 'fragile_4x4' ||
    kind === 'teleporter_1x1' ||
    kind === 'blackhole_1x1'
  );
}

export function isWallLikeBlockKind(kind: ArenaBlockKind): boolean {
  return kind === 'wall_air' || kind === 'fan_wall';
}

export function isValidDeckAddonSupportKind(kind: ArenaBlockKind): boolean {
  return (
    kind === 'flat_4x4' ||
    kind === 'flat_2x6' ||
    kind === 'sticky_4x4' ||
    kind === 'ice_4x4'
  );
}

export function isValidBotSupportBlockKind(kind: ArenaBlockKind): boolean {
  return (
    kind === 'base_left' ||
    kind === 'base_right' ||
    isValidDeckAddonSupportKind(kind) ||
    kind === 'moving_2x2'
  );
}

export function isDeckAddonKind(kind: BuildableBlockKind | undefined): boolean {
  return kind === 'teleporter_1x1' || kind === 'mine_1x1';
}

export function isPointSupportedForDeckAddon(
  px: number,
  pz: number,
  blocks: readonly ArenaBlock[],
): boolean {
  let hasDeck = false;
  for (const b of blocks) {
    if (b.kind === 'bot_16x24' || b.kind === 'teleporter_1x1' || b.kind === 'mine_1x1') {
      continue;
    }
    if (
      b.height === 4 &&
      isValidDeckAddonSupportKind(b.kind) &&
      Math.abs(px - b.x) <= b.width / 2 + 1e-4 &&
      Math.abs(pz - b.z) <= b.depth / 2 + 1e-4
    ) {
      hasDeck = true;
    }
    if (
      (b.bottomY >= 4 ||
        b.kind === 'crossbow_1x1' ||
        b.kind === 'fire_1x1' ||
        isTrapBlockKind(b.kind)) &&
      Math.abs(px - b.x) < b.width / 2 + 0.1 &&
      Math.abs(pz - b.z) < b.depth / 2 + 0.1
    ) {
      return false;
    }
  }
  return hasDeck;
}

export function isPointSupportedForBot(
  px: number,
  pz: number,
  blocks: readonly ArenaBlock[],
): boolean {
  let hasSafeDeck = false;
  for (const b of blocks) {
    // Bots must never occlude themselves or other bots as static deck blockers
    if (b.kind === 'bot_16x24') continue;
    if (
      b.height === 4 &&
      isValidBotSupportBlockKind(b.kind) &&
      Math.abs(px - b.x) <= b.width / 2 + 1e-4 &&
      Math.abs(pz - b.z) <= b.depth / 2 + 1e-4
    ) {
      hasSafeDeck = true;
    }
    // Reject if an upper obstacle / trap turret / wall / barbed wire occupies y >= 4 here
    if (
      (b.bottomY >= 4 ||
        b.kind === 'crossbow_1x1' ||
        b.kind === 'fire_1x1' ||
        b.kind === 'launcher_4x4') &&
      Math.abs(px - b.x) < b.width / 2 + BOT_SPEC.radiusUnits &&
      Math.abs(pz - b.z) < b.depth / 2 + BOT_SPEC.radiusUnits
    ) {
      return false;
    }
  }
  return hasSafeDeck;
}

export function getMinEdgeDistanceToBaseBlocks(
  x: number,
  z: number,
  width: number,
  depth: number,
): number {
  const halfW = width / 2;
  const halfD = depth / 2;
  let minDist = Infinity;
  for (const base of ARENA_BLOCKS) {
    const gapX = Math.max(0, Math.abs(x - base.x) - (halfW + base.width / 2));
    const gapZ = Math.max(0, Math.abs(z - base.z) - (halfD + base.depth / 2));
    const d = Math.hypot(gapX, gapZ);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

export function isWaterFloorDeath(y: number): boolean {
  return y <= TERRAIN_SPEC.height + 1e-4;
}

export function doesBoxIntersectBombBlast(
  box: Pick<ArenaBlock, 'x' | 'z' | 'width' | 'depth' | 'bottomY' | 'height' | 'kind'>,
  bombX: number,
  bombZ: number,
): boolean {
  if (box.kind === 'base_left' || box.kind === 'base_right') return false;
  const eps = 1e-4;
  const halfBlastW = BOMB_BLAST_SPEC.widthUnits / 2;
  const halfBlastD = BOMB_BLAST_SPEC.depthUnits / 2;
  const overlapX = Math.abs(box.x - bombX) < halfBlastW + box.width / 2 - eps;
  const overlapZ = Math.abs(box.z - bombZ) < halfBlastD + box.depth / 2 - eps;
  const overlapY = box.bottomY < BOMB_BLAST_SPEC.heightUnits - eps && box.height > eps;
  return overlapX && overlapZ && overlapY;
}

export function isPointInsideBombBlast(
  px: number,
  py: number,
  pz: number,
  bombX: number,
  bombZ: number,
  radius: number = 0,
  actorHeight: number = 0,
): boolean {
  const halfBlastW = BOMB_BLAST_SPEC.widthUnits / 2;
  const halfBlastD = BOMB_BLAST_SPEC.depthUnits / 2;
  const inX = Math.abs(px - bombX) <= halfBlastW + radius;
  const inZ = Math.abs(pz - bombZ) <= halfBlastD + radius;
  const inY = py <= BOMB_BLAST_SPEC.heightUnits && py + actorHeight >= 0;
  return inX && inZ && inY;
}

export function doesCorpseOverlapBlock(
  corpseX: number,
  corpseZ: number,
  blockX: number,
  blockZ: number,
  blockWidth: number,
  blockDepth: number,
  corpseRadius: number = PLAYER_SPEC.radiusUnits,
): boolean {
  return (
    Math.abs(corpseX - blockX) <= blockWidth / 2 + corpseRadius &&
    Math.abs(corpseZ - blockZ) <= blockDepth / 2 + corpseRadius
  );
}

export function canPlaceBlock(
  x: number,
  z: number,
  width: number,
  depth: number,
  existingBlocks: readonly ArenaBlock[],
  kind?: BuildableBlockKind,
  rotationDeg: BlockRotationDeg = 0,
  bottomY: number = kind === 'wall_air' ||
  kind === 'fan_wall' ||
  kind === 'barbed_4x4' ||
  kind === 'bot_16x24' ||
  kind === 'bomb_4x6' ||
  kind === 'teleporter_1x1' ||
  kind === 'blackhole_1x1' ||
  kind === 'mine_1x1'
    ? 4
    : kind === 'moving_2x2' || kind === 'fragile_4x4'
      ? 3
      : 0,
  height: number = kind === 'wall_air' || kind === 'fan_wall'
    ? 6
    : kind === 'barbed_4x4' || kind === 'bomb_4x6' || kind === 'blackhole_1x1'
      ? 5
      : kind === 'bot_16x24'
        ? 4.75
        : kind === 'teleporter_1x1'
          ? 4.05
          : kind === 'mine_1x1'
            ? 4.22
            : 4,
): boolean {
  const eps = 1e-4;
  const halfW = width / 2;
  const halfD = depth / 2;

  if (
    x - halfW < -HALF_TERRAIN_W - eps ||
    x + halfW > HALF_TERRAIN_W + eps ||
    z - halfD < -HALF_TERRAIN_L - eps ||
    z + halfD > HALF_TERRAIN_L + eps
  ) {
    return false;
  }

  // Fire breather, crossbow, fan, and black hole must stay at least 7 units away from both starting blocks
  if (
    kind === 'fire_1x1' ||
    kind === 'crossbow_1x1' ||
    kind === 'fan_wall' ||
    kind === 'blackhole_1x1'
  ) {
    if (
      getMinEdgeDistanceToBaseBlocks(x, z, width, depth) <
      BUILD_RULES_SPEC.turretMinDistFromBase - eps
    ) {
      return false;
    }
  }

  // Round 1x1x1 fuse bomb at y=4..5: allowed anywhere inside arena EXCEPT overlapping starting blocks
  if (kind === 'bomb_4x6') {
    for (const base of ARENA_BLOCKS) {
      const overlapBaseX = Math.abs(x - base.x) < halfW + base.width / 2 - eps;
      const overlapBaseZ = Math.abs(z - base.z) < halfD + base.depth / 2 - eps;
      if (overlapBaseX && overlapBaseZ) return false;
    }
    return true;
  }

  // If moving 2x2x4 block, ensure its 6-unit destination also stays inside the arena
  if (kind === 'moving_2x2') {
    const dir = getDirectionFromRotationDeg(rotationDeg);
    const endX = x + dir.x * MOVING_BLOCK_SPEC.travelDistance;
    const endZ = z + dir.z * MOVING_BLOCK_SPEC.travelDistance;
    if (
      endX - halfW < -HALF_TERRAIN_W - eps ||
      endX + halfW > HALF_TERRAIN_W + eps ||
      endZ - halfD < -HALF_TERRAIN_L - eps ||
      endZ + halfD > HALF_TERRAIN_L + eps
    ) {
      return false;
    }
  }

  // Starting blocks cannot have traps or obstacles placed on top of them
  for (const base of ARENA_BLOCKS) {
    const overlapBaseX = Math.abs(x - base.x) < halfW + base.width / 2 - eps;
    const overlapBaseZ = Math.abs(z - base.z) < halfD + base.depth / 2 - eps;
    if (overlapBaseX && overlapBaseZ) {
      return false;
    }
  }

  // Deck-only add-ons (Teleporter & Mine): ONLY supported on solid flat/sticky/ice placed blocks
  if (isDeckAddonKind(kind)) {
    const insetX = Math.max(0.08, halfW - 0.12);
    const insetZ = Math.max(0.08, halfD - 0.12);
    const samplePts: Array<[number, number]> = [
      [x, z],
      [x - insetX, z - insetZ],
      [x + insetX, z - insetZ],
      [x - insetX, z + insetZ],
      [x + insetX, z + insetZ],
    ];
    for (const [cx, cz] of samplePts) {
      if (!isPointSupportedForDeckAddon(cx, cz, existingBlocks)) {
        return false;
      }
    }
  }

  // Bot 16x16x24: ONLY on empty top of non-trap solid deck blocks
  if (kind === 'bot_16x24') {
    const insetX = Math.max(0.08, halfW - 0.1);
    const insetZ = Math.max(0.08, halfD - 0.1);
    const samplePts: Array<[number, number]> = [
      [x, z],
      [x - insetX, z - insetZ],
      [x + insetX, z - insetZ],
      [x - insetX, z + insetZ],
      [x + insetX, z + insetZ],
    ];
    for (const [cx, cz] of samplePts) {
      let cornerSupported = false;
      for (const b of existingBlocks) {
        if (b.kind === 'bot_16x24') continue;
        if (!isValidBotSupportBlockKind(b.kind)) {
          if (
            b.height === 4 &&
            Math.abs(cx - b.x) < b.width / 2 - eps &&
            Math.abs(cz - b.z) < b.depth / 2 - eps
          ) {
            return false;
          }
          continue;
        }
        if (
          b.height === 4 &&
          Math.abs(cx - b.x) <= b.width / 2 + eps &&
          Math.abs(cz - b.z) <= b.depth / 2 + eps
        ) {
          cornerSupported = true;
        }
      }
      if (!cornerSupported) return false;
    }
  }

  const isAerialOverlay =
    kind === 'wall_air' ||
    kind === 'fan_wall' ||
    kind === 'barbed_4x4' ||
    kind === 'bot_16x24' ||
    kind === 'teleporter_1x1' ||
    kind === 'blackhole_1x1' ||
    kind === 'mine_1x1';

  const movingYBandOverlap = bottomY < 4 - eps && height > 3 + eps;
  const isNonSolidAddon = (k: ArenaBlockKind) =>
    k === 'bot_16x24' ||
    k === 'teleporter_1x1' ||
    k === 'mine_1x1' ||
    k === 'barbed_4x4' ||
    k === 'bomb_4x6' ||
    k === 'blackhole_1x1';

  // Moving block anchor must keep >= 1 unit clearance from any y:3..4 solid block (and vice versa)
  if (kind === 'moving_2x2') {
    for (const b of existingBlocks) {
      if (isNonSolidAddon(b.kind)) continue;
      if (b.bottomY < 4 - eps && b.height > 3 + eps) {
        const bx = b.anchorX ?? b.x;
        const bz = b.anchorZ ?? b.z;
        const gapX = Math.max(0, Math.abs(x - bx) - (halfW + b.width / 2));
        const gapZ = Math.max(0, Math.abs(z - bz) - (halfD + b.depth / 2));
        if (Math.hypot(gapX, gapZ) < 1.0 - eps) {
          return false;
        }
      }
    }
  } else if (movingYBandOverlap && (!kind || !isNonSolidAddon(kind))) {
    for (const b of existingBlocks) {
      if (b.kind !== 'moving_2x2') continue;
      const ax = b.anchorX ?? b.x;
      const az = b.anchorZ ?? b.z;
      const gapX = Math.max(0, Math.abs(x - ax) - (halfW + b.width / 2));
      const gapZ = Math.max(0, Math.abs(z - az) - (halfD + b.depth / 2));
      if (Math.hypot(gapX, gapZ) < 1.0 - eps) {
        return false;
      }
    }
  }

  for (const b of existingBlocks) {
    const overlapX = Math.abs(x - b.x) < halfW + b.width / 2 - eps;
    const overlapZ = Math.abs(z - b.z) < halfD + b.depth / 2 - eps;
    if (!overlapX || !overlapZ) continue;

    // Crossbow & fire turrets project above y=4, so nothing at y>=4 may sit directly on top
    const effTopB =
      b.kind === 'crossbow_1x1' || b.kind === 'fire_1x1' ? b.height + 0.75 : b.height;

    const overlapY = bottomY < effTopB - eps && height > b.bottomY + eps;
    if (overlapY) {
      return false;
    }

    // Stacking above y=4: Allowed on non-trap open blocks & moving blocks for aerial items, FORBIDDEN on traps
    if (kind === 'bot_16x24') {
      if (isTrapBlockKind(b.kind)) return false;
    } else if (isDeckAddonKind(kind)) {
      if (isTrapOrMovingBlockKind(b.kind)) return false;
    } else if (isAerialOverlay && isTrapOrMovingBlockKind(b.kind) && b.kind !== 'moving_2x2') {
      return false;
    }
    if (
      (b.kind === 'wall_air' ||
        b.kind === 'fan_wall' ||
        b.kind === 'barbed_4x4' ||
        b.kind === 'bot_16x24' ||
        b.kind === 'teleporter_1x1' ||
        b.kind === 'blackhole_1x1' ||
        b.kind === 'mine_1x1') &&
      kind &&
      (b.kind === 'bot_16x24'
        ? isTrapBlockKind(kind)
        : isDeckAddonKind(b.kind)
          ? isTrapOrMovingBlockKind(kind)
          : isTrapOrMovingBlockKind(kind) && kind !== 'moving_2x2')
    ) {
      return false;
    }
  }
  return true;
}

export function isCenterWithinBlockTop(
  x: number,
  z: number,
  block: Pick<ArenaBlock, 'x' | 'z' | 'width' | 'depth'>,
): boolean {
  return (
    Math.abs(x - block.x) <= block.width / 2 &&
    Math.abs(z - block.z) <= block.depth / 2
  );
}

export function getSupportHeightAt(
  x: number,
  z: number,
  currentY: number,
  _radius: number = PLAYER_SPEC.radiusUnits,
  blocks: readonly ArenaBlock[] = ARENA_BLOCKS,
): { height: number; blockId: string | null; blockKind: ArenaBlockKind | null } {
  let bestHeight: number = TERRAIN_SPEC.height;
  let bestBlockId: string | null = null;
  let bestBlockKind: ArenaBlockKind | null = null;

  for (const block of blocks) {
    // Non-walkable hazard/entity volumes cannot hold characters on top
    if (
      block.kind === 'crossbow_1x1' ||
      block.kind === 'barbed_4x4' ||
      block.kind === 'bot_16x24' ||
      block.kind === 'bomb_4x6' ||
      block.kind === 'teleporter_1x1' ||
      block.kind === 'blackhole_1x1' ||
      block.kind === 'mine_1x1'
    ) {
      continue;
    }
    // Character is supported only while at/above top deck AND at least half inside block footprint
    if (
      currentY >= block.height - 0.22 &&
      isCenterWithinBlockTop(x, z, block) &&
      block.height > bestHeight
    ) {
      bestHeight = block.height;
      bestBlockId = block.id;
      bestBlockKind = block.kind;
    }
  }
  return { height: bestHeight, blockId: bestBlockId, blockKind: bestBlockKind };
}

export function clampToArenaBarrier(
  x: number,
  z: number,
  radius: number = PLAYER_SPEC.radiusUnits,
): BarrierClampResult {
  const minX = -HALF_TERRAIN_W + radius;
  const maxX = HALF_TERRAIN_W - radius;
  const minZ = -HALF_TERRAIN_L + radius;
  const maxZ = HALF_TERRAIN_L - radius;

  let hitX = false;
  let hitZ = false;
  let hitEdge: BarrierClampResult['hitEdge'] = null;
  let clampedX = x;
  let clampedZ = z;

  if (x < minX) {
    clampedX = minX;
    hitX = true;
    hitEdge = 'left';
  } else if (x > maxX) {
    clampedX = maxX;
    hitX = true;
    hitEdge = 'right';
  }

  if (z < minZ) {
    clampedZ = minZ;
    hitZ = true;
    hitEdge = 'top';
  } else if (z > maxZ) {
    clampedZ = maxZ;
    hitZ = true;
    hitEdge = 'bottom';
  }

  return { x: clampedX, z: clampedZ, hitX, hitZ, hitEdge };
}

export function resolveBlockCollisions(
  x: number,
  z: number,
  radius: number = PLAYER_SPEC.radiusUnits,
  blocks: readonly ArenaBlock[] = ARENA_BLOCKS,
  playerY: number = 0,
  playerHeight: number = PLAYER_SPEC.heightUnits,
): { x: number; z: number; collidedBlockId: string | null } {
  let px = x;
  let pz = z;
  let collidedBlockId: string | null = null;

  for (const block of blocks) {
    // Non-blocking dynamic/trigger/singularity volumes
    if (
      block.kind === 'bot_16x24' ||
      block.kind === 'barbed_4x4' ||
      block.kind === 'teleporter_1x1' ||
      block.kind === 'blackhole_1x1' ||
      block.kind === 'mine_1x1'
    ) {
      continue;
    }
    // Crossbow & fire turrets stand solidly above y=4 so characters can never walk inside them
    const solidTopY =
      block.kind === 'crossbow_1x1'
        ? CROSSBOW_SPEC.turretTopY
        : block.kind === 'fire_1x1'
          ? 4.65
          : block.height;
    // Standing above the solid top -> no side collision
    if (playerY >= solidTopY - 0.005) continue;
    // Passing cleanly underneath an aerial block -> no collision
    if (playerY + playerHeight <= block.bottomY + 0.02) continue;

    const halfW = block.width / 2;
    const halfD = block.depth / 2;
    const minX = block.x - halfW;
    const maxX = block.x + halfW;
    const minZ = block.z - halfD;
    const maxZ = block.z + halfD;

    const closestX = Math.max(minX, Math.min(px, maxX));
    const closestZ = Math.max(minZ, Math.min(pz, maxZ));

    const dx = px - closestX;
    const dz = pz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      collidedBlockId = block.id;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        px += (dx / dist) * push;
        pz += (dz / dist) * push;
      } else {
        const penLeft = Math.abs(px - minX);
        const penRight = Math.abs(maxX - px);
        const penTop = Math.abs(pz - minZ);
        const penBottom = Math.abs(maxZ - pz);
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);

        if (minPen === penLeft) px = minX - radius;
        else if (minPen === penRight) px = maxX + radius;
        else if (minPen === penTop) pz = minZ - radius;
        else pz = maxZ + radius;
      }
    }
  }

  return { x: px, z: pz, collidedBlockId };
}

export function stepPlayerPosition(
  startX: number,
  startZ: number,
  dx: number,
  dz: number,
  radius: number = PLAYER_SPEC.radiusUnits,
  playerY: number = 0,
  blocks: readonly ArenaBlock[] = ARENA_BLOCKS,
): {
  x: number;
  z: number;
  hitBarrier: boolean;
  hitEdge: BarrierClampResult['hitEdge'];
  collidedBlockId: string | null;
} {
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / (radius * 0.5)));
  let cx = startX;
  let cz = startZ;
  let hitBarrier = false;
  let hitEdge: BarrierClampResult['hitEdge'] = null;
  let collidedBlockId: string | null = null;

  const stepX = dx / steps;
  const stepZ = dz / steps;

  for (let i = 0; i < steps; i++) {
    const nextX = cx + stepX;
    const nextZ = cz + stepZ;

    const blockRes = resolveBlockCollisions(nextX, nextZ, radius, blocks, playerY);
    if (blockRes.collidedBlockId) {
      collidedBlockId = blockRes.collidedBlockId;
    }

    const barrierRes = clampToArenaBarrier(blockRes.x, blockRes.z, radius);
    if (barrierRes.hitX || barrierRes.hitZ) {
      hitBarrier = true;
      hitEdge = barrierRes.hitEdge;
    }

    const finalBlock = resolveBlockCollisions(
      barrierRes.x,
      barrierRes.z,
      radius,
      blocks,
      playerY,
    );
    cx = finalBlock.x;
    cz = finalBlock.z;
  }

  return { x: cx, z: cz, hitBarrier, hitEdge, collidedBlockId };
}

export function computeDashEndPosition(
  startX: number,
  startZ: number,
  dirX: number,
  dirZ: number,
  distance: number = MOVEMENT_SPEC.dashDistance,
  playerY: number = 0,
  blocks: readonly ArenaBlock[] = ARENA_BLOCKS,
): {
  endX: number;
  endZ: number;
  traveledDistance: number;
  hitBarrier: boolean;
  hitEdge: BarrierClampResult['hitEdge'];
} {
  const len = Math.hypot(dirX, dirZ);
  const nx = len > 1e-6 ? dirX / len : 1;
  const nz = len > 1e-6 ? dirZ / len : 0;

  const res = stepPlayerPosition(
    startX,
    startZ,
    nx * distance,
    nz * distance,
    PLAYER_SPEC.radiusUnits,
    playerY,
    blocks,
  );
  const traveledDistance = Math.hypot(res.x - startX, res.z - startZ);

  return {
    endX: res.x,
    endZ: res.z,
    traveledDistance,
    hitBarrier: res.hitBarrier,
    hitEdge: res.hitEdge,
  };
}

export function isGroundedForDash(
  px: number,
  py: number,
  pz: number,
  radius: number = PLAYER_SPEC.radiusUnits,
  blocks: readonly ArenaBlock[] = ARENA_BLOCKS,
  vy: number = 0,
): boolean {
  if (vy > 1.2 || vy < -3.0) return false;
  const supp = getSupportHeightAt(px, pz, py, radius, blocks);
  if (!supp.blockId || supp.height < 3.5) return false;
  return Math.abs(py - supp.height) <= 0.15;
}

export function isSpikeTrapActive(elapsedSincePlacedSec: number): boolean {
  if (elapsedSincePlacedSec < 0) return false;
  const phase = elapsedSincePlacedSec % HAZARD_SPEC.spikePeriodSec;
  // Every 3 seconds: dormant 1.5s, then spikes pop 1u high for 1.5s ([1.5, 3.0))
  return phase >= HAZARD_SPEC.spikePeriodSec - HAZARD_SPEC.spikeActiveSec;
}

export function getSpikeExtensionRatio(elapsedSincePlacedSec: number): number {
  const phase =
    ((elapsedSincePlacedSec % HAZARD_SPEC.spikePeriodSec) + HAZARD_SPEC.spikePeriodSec) %
    HAZARD_SPEC.spikePeriodSec;
  const startActive = HAZARD_SPEC.spikePeriodSec - HAZARD_SPEC.spikeActiveSec; // 1.5
  if (phase < startActive - 0.12) return 0;
  if (phase < startActive) return (phase - (startActive - 0.12)) / 0.12;
  if (phase <= HAZARD_SPEC.spikePeriodSec - 0.12) return 1;
  return Math.max(0, (HAZARD_SPEC.spikePeriodSec - phase) / 0.12);
}

export function getSpinnerAngleRad(
  elapsedSincePlacedSec: number,
  baseRotationDeg: BlockRotationDeg = 0,
  mirrorSpinX: boolean = false,
): number {
  const baseRad = -(baseRotationDeg * Math.PI) / 180;
  const raw = baseRad - elapsedSincePlacedSec * HAZARD_SPEC.spinnerAngularSpeed;
  return mirrorSpinX ? -raw : raw;
}

export function getFireYawRad(
  elapsedSincePlacedSec: number,
  baseRotationDeg: BlockRotationDeg = 0,
  mirrorSpinX: boolean = false,
): number {
  const baseRad = -(baseRotationDeg * Math.PI) / 180;
  // Negative Y rotation in Three.js rotates clockwise when viewed from above
  const raw = baseRad - (elapsedSincePlacedSec / HAZARD_SPEC.fireCycleSec) * Math.PI * 2;
  return mirrorSpinX ? -raw : raw;
}

export function distancePointToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + t * abx), pz - (az + t * abz));
}

export function computeBarrierHitDistance(
  ox: number,
  oz: number,
  dirX: number,
  dirZ: number,
  maxDist: number,
): { dist: number; edge: 'left' | 'right' | 'top' | 'bottom' } | null {
  if (ox <= -HALF_TERRAIN_W) return { dist: 0, edge: 'left' };
  if (ox >= HALF_TERRAIN_W) return { dist: 0, edge: 'right' };
  if (oz <= -HALF_TERRAIN_L) return { dist: 0, edge: 'top' };
  if (oz >= HALF_TERRAIN_L) return { dist: 0, edge: 'bottom' };

  let bestDist: number | null = null;
  let bestEdge: 'left' | 'right' | 'top' | 'bottom' | null = null;

  if (dirX < -1e-6) {
    const t = (-HALF_TERRAIN_W - ox) / dirX;
    if (t >= 0 && t <= maxDist && (bestDist === null || t < bestDist)) {
      bestDist = t;
      bestEdge = 'left';
    }
  } else if (dirX > 1e-6) {
    const t = (HALF_TERRAIN_W - ox) / dirX;
    if (t >= 0 && t <= maxDist && (bestDist === null || t < bestDist)) {
      bestDist = t;
      bestEdge = 'right';
    }
  }

  if (dirZ < -1e-6) {
    const t = (-HALF_TERRAIN_L - oz) / dirZ;
    if (t >= 0 && t <= maxDist && (bestDist === null || t < bestDist)) {
      bestDist = t;
      bestEdge = 'top';
    }
  } else if (dirZ > 1e-6) {
    const t = (HALF_TERRAIN_L - oz) / dirZ;
    if (t >= 0 && t <= maxDist && (bestDist === null || t < bestDist)) {
      bestDist = t;
      bestEdge = 'bottom';
    }
  }

  return bestDist !== null && bestEdge ? { dist: bestDist, edge: bestEdge } : null;
}

export function computeSegmentWallHitDistance(
  ox: number,
  oz: number,
  dirX: number,
  dirZ: number,
  maxDist: number,
  blocks: readonly ArenaBlock[],
  projectileY: number = CROSSBOW_SPEC.arrowY,
  padding: number = 0.04,
): number | null {
  let closestT: number | null = null;

  for (const block of blocks) {
    if (!isWallLikeBlockKind(block.kind)) continue;
    if (projectileY < block.bottomY - 0.05 || projectileY > block.height + 0.05) {
      continue;
    }

    const minX = block.x - block.width / 2 - padding;
    const maxX = block.x + block.width / 2 + padding;
    const minZ = block.z - block.depth / 2 - padding;
    const maxZ = block.z + block.depth / 2 + padding;

    let tMin = 0;
    let tMax = maxDist;

    if (Math.abs(dirX) < 1e-8) {
      if (ox < minX || ox > maxX) continue;
    } else {
      const invX = 1 / dirX;
      let tx1 = (minX - ox) * invX;
      let tx2 = (maxX - ox) * invX;
      if (tx1 > tx2) {
        const tmp = tx1;
        tx1 = tx2;
        tx2 = tmp;
      }
      tMin = Math.max(tMin, tx1);
      tMax = Math.min(tMax, tx2);
      if (tMin > tMax) continue;
    }

    if (Math.abs(dirZ) < 1e-8) {
      if (oz < minZ || oz > maxZ) continue;
    } else {
      const invZ = 1 / dirZ;
      let tz1 = (minZ - oz) * invZ;
      let tz2 = (maxZ - oz) * invZ;
      if (tz1 > tz2) {
        const tmp = tz1;
        tz1 = tz2;
        tz2 = tmp;
      }
      tMin = Math.max(tMin, tz1);
      tMax = Math.min(tMax, tz2);
      if (tMin > tMax) continue;
    }

    if (tMin >= 0 && tMin <= maxDist) {
      if (closestT === null || tMin < closestT) {
        closestT = tMin;
      }
    }
  }

  return closestT;
}

export function getClippedFireBeamLengths(
  block: ArenaBlock,
  yawRad: number,
  blocks: readonly ArenaBlock[],
): { forwardLen: number; backwardLen: number } {
  const dirX = Math.sin(yawRad);
  const dirZ = Math.cos(yawRad);
  const nozzleOffset = 0.5;
  const maxLen = HAZARD_SPEC.fireLengthUnits;
  const beamY = block.height + 0.34;

  const oxFwd = block.x + dirX * nozzleOffset;
  const ozFwd = block.z + dirZ * nozzleOffset;
  const hitFwdWall = computeSegmentWallHitDistance(
    oxFwd,
    ozFwd,
    dirX,
    dirZ,
    maxLen,
    blocks,
    beamY,
    0.05,
  );
  const hitFwdBarrier = computeBarrierHitDistance(oxFwd, ozFwd, dirX, dirZ, maxLen);

  const oxBwd = block.x - dirX * nozzleOffset;
  const ozBwd = block.z - dirZ * nozzleOffset;
  const hitBwdWall = computeSegmentWallHitDistance(
    oxBwd,
    ozBwd,
    -dirX,
    -dirZ,
    maxLen,
    blocks,
    beamY,
    0.05,
  );
  const hitBwdBarrier = computeBarrierHitDistance(oxBwd, ozBwd, -dirX, -dirZ, maxLen);

  let forwardLen: number = maxLen;
  if (hitFwdWall !== null) forwardLen = Math.min(forwardLen, hitFwdWall);
  if (hitFwdBarrier !== null) forwardLen = Math.min(forwardLen, hitFwdBarrier.dist);

  let backwardLen: number = maxLen;
  if (hitBwdWall !== null) backwardLen = Math.min(backwardLen, hitBwdWall);
  if (hitBwdBarrier !== null) backwardLen = Math.min(backwardLen, hitBwdBarrier.dist);

  return {
    forwardLen: Math.max(0, forwardLen),
    backwardLen: Math.max(0, backwardLen),
  };
}

export function getClippedFanWindLength(
  block: ArenaBlock,
  blocks: readonly ArenaBlock[],
): number {
  const dir = getDirectionFromRotationDeg(block.rotationDeg);
  const frontOffset = 0.25;
  const ox = block.x + dir.x * frontOffset;
  const oz = block.z + dir.z * frontOffset;
  const windY = block.bottomY + 1.0;

  let len: number = FAN_SPEC.rangeUnits;
  const otherBlocks = blocks.filter((b) => b.id !== block.id);
  const wallHit = computeSegmentWallHitDistance(
    ox,
    oz,
    dir.x,
    dir.z,
    FAN_SPEC.rangeUnits,
    otherBlocks,
    windY,
    0.04,
  );
  if (wallHit !== null) len = Math.min(len, wallHit);

  const barrierHit = computeBarrierHitDistance(ox, oz, dir.x, dir.z, FAN_SPEC.rangeUnits);
  if (barrierHit !== null) len = Math.min(len, barrierHit.dist);

  return Math.max(0, len);
}

export function computeFanWindVelocity(
  px: number,
  py: number,
  pz: number,
  radius: number,
  blocks: readonly ArenaBlock[],
): { vx: number; vz: number } {
  let vx = 0;
  let vz = 0;
  const playerTopY = py + PLAYER_SPEC.heightUnits;

  for (const block of blocks) {
    if (block.kind !== 'fan_wall') continue;
    if (playerTopY < block.bottomY + 0.05 || py > block.height + 0.1) continue;

    const dir = getDirectionFromRotationDeg(block.rotationDeg);
    const dx = px - block.x;
    const dz = pz - block.z;
    const along = dx * dir.x + dz * dir.z;
    const across = Math.abs(-dx * dir.z + dz * dir.x);
    const reach = getClippedFanWindLength(block, blocks);

    if (
      reach > 0.1 &&
      along >= 0.15 &&
      along <= 0.25 + reach + radius &&
      across <= FAN_SPEC.widthUnits / 2 + radius * 0.45
    ) {
      const falloff = 1 - Math.max(0, Math.min(1, along / (reach + 0.25))) * 0.28;
      vx += dir.x * FAN_SPEC.pushSpeed * falloff;
      vz += dir.z * FAN_SPEC.pushSpeed * falloff;
    }
  }
  return { vx, vz };
}

export function computeLedgeSlipStep(
  px: number,
  py: number,
  pz: number,
  vy: number,
  dt: number,
  radius: number = PLAYER_SPEC.radiusUnits,
  blocks: readonly ArenaBlock[] = ARENA_BLOCKS,
): { handled: boolean; x: number; y: number; z: number; vy: number } {
  let slipBlock: ArenaBlock | null = null;
  let bestDist = Infinity;
  let bestClosestX = px;
  let bestClosestZ = pz;

  for (const block of blocks) {
    if (py < block.height - 0.38 || py > block.height + 0.05) continue;

    const minX = block.x - block.width / 2;
    const maxX = block.x + block.width / 2;
    const minZ = block.z - block.depth / 2;
    const maxZ = block.z + block.depth / 2;

    const cx = Math.max(minX, Math.min(px, maxX));
    const cz = Math.max(minZ, Math.min(pz, maxZ));
    const dx = px - cx;
    const dz = pz - cz;
    const dist = Math.hypot(dx, dz);

    // Character center is outside the deck (>50% off) while radius still overlaps the edge
    if (dist > 1e-6 && dist < radius - 1e-4 && dist < bestDist) {
      bestDist = dist;
      slipBlock = block;
      bestClosestX = cx;
      bestClosestZ = cz;
    }
  }

  if (!slipBlock) {
    return { handled: false, x: px, y: py, z: pz, vy };
  }

  const nx = (px - bestClosestX) / bestDist;
  const nz = (pz - bestClosestZ) / bestDist;
  const neededClearance = radius - bestDist;

  // Slide smoothly outward rather than snapping instantaneously
  const slideSpeed = 2.4;
  const stepOut = Math.min(neededClearance, slideSpeed * dt);
  const nextX = px + nx * stepOut;
  const nextZ = pz + nz * stepOut;

  const remainingPen = Math.max(0, neededClearance - stepOut);
  const bevelFraction = 1 - remainingPen / radius;
  const minBevelY = slipBlock.height - 0.36 * Math.max(0, Math.min(1, bevelFraction));

  const nextVy = Math.max(vy - 14 * dt, -4.2);
  const nextY = Math.max(minBevelY, py + nextVy * dt);

  return {
    handled: true,
    x: nextX,
    y: nextY,
    z: nextZ,
    vy: nextVy,
  };
}

export function isTouchingBlackHoleCore(
  px: number,
  py: number,
  pz: number,
  radius: number,
  block: Pick<ArenaBlock, 'x' | 'z' | 'bottomY' | 'height'>,
): boolean {
  const coreCenterY = (block.bottomY + block.height) / 2; // 4.5
  const closestY = Math.max(py, Math.min(coreCenterY, py + PLAYER_SPEC.heightUnits));
  const dy = closestY - coreCenterY;
  const horizDist = Math.hypot(px - block.x, pz - block.z);
  const surfaceGapXZ = Math.max(0, horizDist - radius);
  return Math.hypot(surfaceGapXZ, dy) <= BLACKHOLE_SPEC.coreRadius - 0.01;
}

export function checkHazardHit(
  px: number,
  py: number,
  pz: number,
  radius: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
): {
  killed: boolean;
  reason: 'spike' | 'spinner' | 'fire' | 'barbed' | 'blackhole' | null;
} {
  const playerTopY = py + PLAYER_SPEC.heightUnits;

  for (const block of blocks) {
    const elapsed = Math.max(0, simTimeSec - block.placedAtSec);

    if (block.kind === 'blackhole_1x1') {
      if (isTouchingBlackHoleCore(px, py, pz, radius, block)) {
        return { killed: true, reason: 'blackhole' };
      }
    } else if (block.kind === 'barbed_4x4') {
      if (playerTopY > block.bottomY + 0.02 && py < block.height - 0.01) {
        const hitX = Math.abs(px - block.x) <= block.width / 2 + radius * 0.9;
        const hitZ = Math.abs(pz - block.z) <= block.depth / 2 + radius * 0.9;
        if (hitX && hitZ) {
          return { killed: true, reason: 'barbed' };
        }
      }
    } else if (block.kind === 'spike_4x4') {
      const ext = getSpikeExtensionRatio(elapsed);
      if (ext > 0.12) {
        const spikeHeight = ext * HAZARD_SPEC.spikeHeightUnits;
        const spikeTopY = block.height + spikeHeight;
        if (py < spikeTopY && playerTopY > block.height + 0.05) {
          // Exact height-aware per-spike cone collision
          const relY = Math.max(0, py - block.height);
          const heightFraction = Math.max(0, Math.min(1, 1 - relY / spikeHeight));
          const effectiveSpikeR =
            HAZARD_SPEC.spikeConeRadius * Math.min(1, ext * 1.15) * heightFraction;
          const hitDist = effectiveSpikeR + radius;
          for (const sx of HAZARD_SPEC.spikeCoords) {
            for (const sz of HAZARD_SPEC.spikeCoords) {
              const dist = Math.hypot(px - (block.x + sx), pz - (block.z + sz));
              if (dist <= hitDist) {
                return { killed: true, reason: 'spike' };
              }
            }
          }
        }
      }
    } else if (block.kind === 'spinner_4x4') {
      const drumCenterY = block.height + 0.44;
      if (
        py <= drumCenterY + HAZARD_SPEC.spinnerSpikeReach &&
        playerTopY >= drumCenterY - HAZARD_SPEC.spinnerSpikeReach
      ) {
        const angle = getSpinnerAngleRad(elapsed, block.rotationDeg, block.mirrorSpinX);
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const drumR = HAZARD_SPEC.spinnerWidthUnits / 2; // 0.25
        const spikeLen = HAZARD_SPEC.spinnerSpikeReach - drumR;
        const sampleFractions = [0.1, 0.3, 0.5, 0.7, 0.9, 1.0];

        // Exact 3D tapered cone collision along the radial spikes — never kills unless a spike touches
        for (const zo of HAZARD_SPEC.spinnerZOffsets) {
          for (let a = 0; a < 4; a++) {
            const theta = (a * Math.PI) / 2 + (zo > 0 ? 0.35 : 0);
            const dirLocalX = Math.cos(theta);
            const dirLocalY = Math.sin(theta);

            for (const s of sampleFractions) {
              const r = drumR + s * spikeLen;
              const sy = drumCenterY + dirLocalY * r;
              if (sy < py || sy > playerTopY) continue;

              const coneR = HAZARD_SPEC.spinnerSpikeBaseRadius * (1 - s);
              const rx = dirLocalX * r;
              const sx = block.x + rx * cosA + zo * sinA;
              const sz = block.z - rx * sinA + zo * cosA;
              const dist = Math.hypot(px - sx, pz - sz);
              if (dist <= radius + coneR) {
                return { killed: true, reason: 'spinner' };
              }
            }
          }
        }
      }
    } else if (block.kind === 'fire_1x1') {
      const flameMinY = block.height + 0.13;
      const flameMaxY = block.height + 0.55;
      if (py <= flameMaxY && playerTopY >= flameMinY) {
        const yaw = getFireYawRad(elapsed, block.rotationDeg, block.mirrorSpinX);
        const dirX = Math.sin(yaw);
        const dirZ = Math.cos(yaw);
        const clipped = getClippedFireBeamLengths(block, yaw, blocks);
        const dx = px - block.x;
        const dz = pz - block.z;

        // Orthonormal local turret frame: +Z along yaw direction, +X perpendicular
        const localZ = dx * dirX + dz * dirZ;
        const localX = dx * dirZ - dz * dirX;

        const halfBeamW = HAZARD_SPEC.fireWidthUnits / 2; // 0.25
        const startZ = HAZARD_SPEC.fireNozzleStartZ; // 0.36
        const radiusSq = radius * radius;

        if (clipped.forwardLen > 0.05) {
          const endZ = 0.5 + clipped.forwardLen;
          const cx = Math.max(-halfBeamW, Math.min(localX, halfBeamW));
          const cz = Math.max(startZ, Math.min(localZ, endZ));
          const distSq = (localX - cx) * (localX - cx) + (localZ - cz) * (localZ - cz);
          if (distSq <= radiusSq) {
            return { killed: true, reason: 'fire' };
          }
        }

        if (clipped.backwardLen > 0.05) {
          const minZ = -(0.5 + clipped.backwardLen);
          const maxZ = -startZ;
          const cx = Math.max(-halfBeamW, Math.min(localX, halfBeamW));
          const cz = Math.max(minZ, Math.min(localZ, maxZ));
          const distSq = (localX - cx) * (localX - cx) + (localZ - cz) * (localZ - cz);
          if (distSq <= radiusSq) {
            return { killed: true, reason: 'fire' };
          }
        }
      }
    }
  }

  return { killed: false, reason: null };
}

export function checkSweptHazardHit(
  startX: number,
  startY: number,
  startZ: number,
  endX: number,
  endY: number,
  endZ: number,
  radius: number,
  blocks: readonly ArenaBlock[],
  simTimeSec: number,
  isDashing: boolean = false,
): {
  killed: boolean;
  reason: 'spike' | 'spinner' | 'fire' | 'barbed' | 'blackhole' | null;
  hitX: number;
  hitY: number;
  hitZ: number;
} {
  let hasAnyHazard = false;
  for (let i = 0; i < blocks.length; i++) {
    const k = blocks[i].kind;
    if (
      k === 'blackhole_1x1' ||
      k === 'barbed_4x4' ||
      k === 'spike_4x4' ||
      k === 'spinner_4x4' ||
      k === 'fire_1x1'
    ) {
      hasAnyHazard = true;
      break;
    }
  }
  if (!hasAnyHazard) {
    return { killed: false, reason: null, hitX: endX, hitY: endY, hitZ: endZ };
  }
  const dist = Math.hypot(endX - startX, endZ - startZ);
  const subSteps = Math.max(isDashing ? 4 : 2, Math.min(10, Math.ceil(dist / 0.2)));
  for (let s = 1; s <= subSteps; s++) {
    const frac = s / subSteps;
    const sx = startX + (endX - startX) * frac;
    const sy = startY + (endY - startY) * frac;
    const sz = startZ + (endZ - startZ) * frac;
    const haz = checkHazardHit(sx, sy, sz, radius, blocks, simTimeSec);
    if (haz.killed) {
      return { killed: true, reason: haz.reason, hitX: sx, hitY: sy, hitZ: sz };
    }
  }
  return { killed: false, reason: null, hitX: endX, hitY: endY, hitZ: endZ };
}

export interface BotAgentState {
  id: string;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  spawnX: number;
  spawnY: number;
  spawnZ: number;
}

export interface BotTargetInput {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface BotAgentStepResult {
  pushVx: number;
  pushVz: number;
  pushTargetId: string | null;
  pushes: Array<{ id: string; pushVx: number; pushVz: number }>;
  facingYawRad: number;
}

export interface BotStepResult {
  pushVx: number;
  pushVz: number;
  pushTarget: 'player' | 'enemy' | null;
  facingYawRad: number;
}

function isBotFootprintSafeAt(
  bx: number,
  bz: number,
  blocks: readonly ArenaBlock[],
): boolean {
  const r = BOT_SPEC.radiusUnits * 0.92;
  const pts: Array<[number, number]> = [
    [bx, bz],
    [bx - r, bz - r],
    [bx + r, bz - r],
    [bx - r, bz + r],
    [bx + r, bz + r],
  ];
  for (const [sx, sz] of pts) {
    if (
      sx < -HALF_TERRAIN_W + 0.02 ||
      sx > HALF_TERRAIN_W - 0.02 ||
      sz < -HALF_TERRAIN_L + 0.02 ||
      sz > HALF_TERRAIN_L - 0.02
    ) {
      return false;
    }
    if (!isPointSupportedForBot(sx, sz, blocks)) {
      return false;
    }
  }
  return true;
}

export function stepBotAIAgents(
  bot: BotAgentState,
  targets: readonly BotTargetInput[],
  blocks: readonly ArenaBlock[],
  dt: number,
): BotAgentStepResult {
  const candidates: Array<BotTargetInput & { dist: number }> = [];

  for (const t of targets) {
    const dist = Math.hypot(t.x - bot.x, t.z - bot.z);
    if (Math.abs(t.y - bot.y) < 1.25 && dist <= BOT_SPEC.detectRadius) {
      candidates.push({ ...t, dist });
    }
  }

  candidates.sort((a, b) => a.dist - b.dist);
  const target = candidates[0] ?? null;

  let moveX = 0;
  let moveZ = 0;
  let wantsMove = false;
  const stepDist = BOT_SPEC.speed * dt;

  if (target) {
    if (target.dist > 1e-4) {
      moveX = (target.x - bot.x) / target.dist;
      moveZ = (target.z - bot.z) / target.dist;
      bot.dirX = moveX;
      bot.dirZ = moveZ;
      wantsMove = true;
    }
  } else {
    // No character within 4 units -> return smoothly to original spawn position
    const toSpawnX = bot.spawnX - bot.x;
    const toSpawnZ = bot.spawnZ - bot.z;
    const distSpawn = Math.hypot(toSpawnX, toSpawnZ);
    if (distSpawn <= stepDist) {
      if (isBotFootprintSafeAt(bot.spawnX, bot.spawnZ, blocks)) {
        bot.x = bot.spawnX;
        bot.z = bot.spawnZ;
      }
    } else if (distSpawn > 1e-4) {
      moveX = toSpawnX / distSpawn;
      moveZ = toSpawnZ / distSpawn;
      bot.dirX = moveX;
      bot.dirZ = moveZ;
      wantsMove = true;
    }
  }

  if (wantsMove) {
    const tryX = bot.x + moveX * stepDist;
    const tryZ = bot.z + moveZ * stepDist;

    if (isBotFootprintSafeAt(tryX, tryZ, blocks)) {
      bot.x = tryX;
      bot.z = tryZ;
    } else {
      // Edge protection: slide safely along block edges without ever stepping off
      const canSlideX =
        Math.abs(moveX) > 0.05 && isBotFootprintSafeAt(tryX, bot.z, blocks);
      const canSlideZ =
        Math.abs(moveZ) > 0.05 && isBotFootprintSafeAt(bot.x, tryZ, blocks);

      if (canSlideX && (!canSlideZ || Math.abs(moveX) >= Math.abs(moveZ))) {
        bot.x = tryX;
      } else if (canSlideZ) {
        bot.z = tryZ;
      }
    }
  }

  // Push any character touching/within bump range
  const bumpRange = BOT_SPEC.radiusUnits + PLAYER_SPEC.radiusUnits + 0.22;
  const pushSpeed = Math.max(BOT_SPEC.pushSpeed, 6.2);
  const pushes: Array<{ id: string; pushVx: number; pushVz: number }> = [];

  for (const c of candidates) {
    const postDx = c.x - bot.x;
    const postDz = c.z - bot.z;
    const postDist = Math.hypot(postDx, postDz);
    if (postDist <= bumpRange) {
      const nx = postDist > 1e-4 ? postDx / postDist : bot.dirX;
      const nz = postDist > 1e-4 ? postDz / postDist : bot.dirZ;
      pushes.push({
        id: c.id,
        pushVx: nx * pushSpeed,
        pushVz: nz * pushSpeed,
      });
    }
  }

  const primary = pushes[0] ?? null;
  return {
    pushVx: primary ? primary.pushVx : 0,
    pushVz: primary ? primary.pushVz : 0,
    pushTargetId: primary ? primary.id : null,
    pushes,
    facingYawRad: Math.atan2(bot.dirX, bot.dirZ),
  };
}

export function stepBotAI(
  bot: BotAgentState,
  playerX: number,
  playerY: number,
  playerZ: number,
  blocks: readonly ArenaBlock[],
  dt: number,
  enemyPos?: { x: number; y: number; z: number },
): BotStepResult {
  const targets: BotTargetInput[] = [
    { id: 'player', x: playerX, y: playerY, z: playerZ },
  ];
  if (enemyPos) {
    targets.push({ id: 'enemy', x: enemyPos.x, y: enemyPos.y, z: enemyPos.z });
  }
  const res = stepBotAIAgents(bot, targets, blocks, dt);
  return {
    pushVx: res.pushVx,
    pushVz: res.pushVz,
    pushTarget: (res.pushTargetId as 'player' | 'enemy' | null) ?? null,
    facingYawRad: res.facingYawRad,
  };
}

export function getLauncherPadPopOffset(
  popTimerRemainingSec: number,
  durationSec: number = LAUNCHER_SPEC.popDurationSec,
): number {
  if (popTimerRemainingSec <= 0 || popTimerRemainingSec >= durationSec) return 0;
  const progress = (durationSec - popTimerRemainingSec) / durationSec;
  return Math.sin(progress * Math.PI) * LAUNCHER_SPEC.popHeight;
}

export function computeLauncherShotVelocity(rotationDeg: BlockRotationDeg): {
  vx: number;
  vy: number;
  vz: number;
} {
  const dir = getDirectionFromRotationDeg(rotationDeg);
  const exactFlightDuration = (2 * LAUNCHER_SPEC.launchVy) / LAUNCHER_SPEC.gravity;
  const horizSpeed = LAUNCHER_SPEC.distance / exactFlightDuration;
  return {
    vx: dir.x * horizSpeed,
    vy: LAUNCHER_SPEC.launchVy,
    vz: dir.z * horizSpeed,
  };
}

export function getFragileCrackStage(crackElapsedSec: number): 0 | 1 | 2 | 3 | 4 {
  if (crackElapsedSec >= FRAGILE_SPEC.breakSec) return 4;
  if (crackElapsedSec >= FRAGILE_SPEC.crackIntervalSec * 3) return 3;
  if (crackElapsedSec >= FRAGILE_SPEC.crackIntervalSec * 2) return 2;
  if (crackElapsedSec >= FRAGILE_SPEC.crackIntervalSec) return 1;
  return 0;
}

export function computeBlackHolePullVelocity(
  px: number,
  py: number,
  pz: number,
  blocks: readonly ArenaBlock[],
): { vx: number; vz: number; inPullField: boolean } {
  let vx = 0;
  let vz = 0;
  let inPullField = false;

  if (py < 2.0) {
    return { vx: 0, vz: 0, inPullField: false };
  }

  for (const block of blocks) {
    if (block.kind !== 'blackhole_1x1') continue;
    const dx = block.x - px;
    const dz = block.z - pz;
    const dist = Math.hypot(dx, dz);
    if (dist > BLACKHOLE_SPEC.pullRadius || dist < 0.08) continue;

    inPullField = true;
    const closeness = 1 - dist / BLACKHOLE_SPEC.pullRadius;
    const speed =
      BLACKHOLE_SPEC.minPullSpeed +
      (BLACKHOLE_SPEC.maxPullSpeed - BLACKHOLE_SPEC.minPullSpeed) *
        (closeness * closeness);
    vx += (dx / dist) * speed;
    vz += (dz / dist) * speed;
  }

  return { vx, vz, inPullField };
}

export function shouldBlocksRun(
  gameMode: 'test' | 'solo' | 'multi' | 'watch' | 'selfplay',
  soloPhase: string | null,
  multiPhase: string | null,
  paused: boolean,
  menuActive: boolean,
): boolean {
  if (paused || menuActive) return false;
  if (gameMode === 'solo' || gameMode === 'watch' || gameMode === 'selfplay') {
    return soloPhase === 'move';
  }
  if (gameMode === 'multi') return multiPhase === 'move';
  return true;
}


