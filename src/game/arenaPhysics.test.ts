import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_BLOCKS,
  ARENA_MAX_BLOCKS,
  BARRIER_SPEC,
  BLACKHOLE_SPEC,
  BOMB_BLAST_SPEC,
  BOT_SPEC,
  BUILDABLE_CATALOG,
  BUILD_RULES_SPEC,
  CAMERA_SPEC,
  CROSSBOW_SPEC,
  ENEMY_SPEC,
  FAN_SPEC,
  FRAGILE_SPEC,
  HAZARD_SPEC,
  LAUNCHER_SPEC,
  MINE_SPEC,
  MOVEMENT_SPEC,
  MOVING_BLOCK_SPEC,
  PIXELS_PER_UNIT,
  PLAYER_SPEC,
  STADIUM_GAP,
  TELEPORTER_SPEC,
  TERRAIN_SPEC,
  WATER_SPEC,
  canPlaceBlock,
  checkHazardHit,
  checkSweptHazardHit,
  clampToArenaBarrier,
  computeBarrierHitDistance,
  computeBlackHolePullVelocity,
  computeDashEndPosition,
  computeFanWindVelocity,
  computeIceVelocityStep,
  computeLauncherShotVelocity,
  computeLedgeSlipStep,
  computeSegmentWallHitDistance,
  doesBoxIntersectBombBlast,
  doesCorpseOverlapBlock,
  doesMovingBlockOverlapObstacle,
  getCameraOffsets,
  getClippedFanWindLength,
  getClippedFireBeamLengths,
  getEffectiveBlockSize,
  getFireYawRad,
  getFragileCrackStage,
  getLauncherPadPopOffset,
  getMinEdgeDistanceToBaseBlocks,
  getMoveSpeed,
  getMovingBlockState,
  getSupportHeightAt,
  isCenterWithinBlockTop,
  isGroundedForDash,
  isPointInsideBombBlast,
  isSpikeTrapActive,
  isWaterFloorDeath,
  isTouchingBlackHoleCore,
  resolveBlockCollisions,
  shouldBlocksRun,
  shouldClearArenaForBlockLimit,
  stepBotAI,
  stepBotAIAgents,
  stepBuildCursor,
  stepMovingBlockDynamic,
  stepPlayerPosition,
  type ArenaBlock,
  type BotAgentState,
} from './arenaPhysics';
import { KRISTAL_SIGLIK_SPEC, LAVA_SEA_SPEC } from './seaSystem';

test('unit scale, 48x28x0 arena, 1-unit water, 8-32 camera range (default 24), and left/right spawns match specification', () => {
  assert.equal(PIXELS_PER_UNIT, 32);
  assert.equal(TERRAIN_SPEC.length, 28);
  assert.equal(TERRAIN_SPEC.width, 48);
  assert.equal(TERRAIN_SPEC.height, 0);
  assert.equal(WATER_SPEC.height, 1);
  assert.equal(STADIUM_GAP, 2);

  assert.equal(CAMERA_SPEC.pitchDegrees, 45);
  assert.equal(CAMERA_SPEC.minDistance, 8);
  assert.equal(CAMERA_SPEC.maxDistance, 32);
  assert.equal(CAMERA_SPEC.defaultDistance, 24);
  const cam24 = getCameraOffsets(24);
  assert.equal(cam24.distance, 24);
  assert.ok(Math.abs(Math.hypot(cam24.offsetY, cam24.offsetZ) - 24) < 1e-9);
  assert.equal(getCameraOffsets(5).distance, 8);
  assert.equal(getCameraOffsets(10).distance, 10);
  assert.equal(getCameraOffsets(40).distance, 32);

  assert.equal(PLAYER_SPEC.diameterUnits, 0.5);
  assert.equal(PLAYER_SPEC.heightUnits, 1);
  assert.equal(PLAYER_SPEC.spawnX, -22);
  assert.equal(PLAYER_SPEC.spawnY, 4);
  assert.equal(PLAYER_SPEC.spawnZ, 0);

  assert.equal(ENEMY_SPEC.spawnX, 22);
  assert.equal(ENEMY_SPEC.spawnY, 4);
  assert.equal(ENEMY_SPEC.spawnZ, 0);

  assert.equal(ARENA_BLOCKS.length, 2);
});

test('character falls when more than half leaves block and is pushed out without clipping into block walls', () => {
  // Left block spans X: -24..-20, Z: -2..+2
  assert.equal(getSupportHeightAt(-22, 0, 4).height, 4);
  assert.equal(getSupportHeightAt(-20.0, 1.9, 4).height, 4);
  // Center just past -20 edge (>50% off block) immediately loses support
  assert.equal(getSupportHeightAt(-19.99, 0, 4).height, 0);
  assert.equal(getSupportHeightAt(-22, 2.01, 4).height, 0);

  // As player drops below y=4 (e.g. y=3.95), collision pushes player out flush past -20 + 0.25 = -19.75
  const fallPush = resolveBlockCollisions(-19.95, 0, 0.25, ARENA_BLOCKS, 3.95);
  assert.equal(fallPush.collidedBlockId, 'left');
  assert.ok(fallPush.x >= -20 + 0.25 - 1e-6);
});

test('base speed is 4 units/s and sprint increases speed by 50% to 6 units/s', () => {
  assert.equal(MOVEMENT_SPEC.baseSpeed, 4);
  assert.equal(getMoveSpeed(false), 4);
  assert.equal(getMoveSpeed(true), 6);
  assert.equal(MOVEMENT_SPEC.dashDistance, 5);
});

test('invisible barrier clamps player inside 48x28 arena', () => {
  const rightHit = clampToArenaBarrier(28, 0);
  assert.equal(rightHit.x, 24 - PLAYER_SPEC.radiusUnits);
  assert.equal(rightHit.hitX, true);
  assert.equal(rightHit.hitEdge, 'right');

  const topHit = clampToArenaBarrier(0, -18);
  assert.equal(topHit.z, -14 + PLAYER_SPEC.radiusUnits);
  assert.equal(topHit.hitZ, true);
  assert.equal(topHit.hitEdge, 'top');
});

test('4x4x4 left and right center blocks prevent overlap at ground level but allow movement on top', () => {
  const groundRes = resolveBlockCollisions(-19.85, 0, 0.25, ARENA_BLOCKS, 0);
  assert.equal(groundRes.collidedBlockId, 'left');
  assert.ok(groundRes.x >= -20 + 0.25 - 1e-6);

  const topRes = resolveBlockCollisions(-21.5, 0.5, 0.25, ARENA_BLOCKS, 4);
  assert.equal(topRes.collidedBlockId, null);
  assert.equal(topRes.x, -21.5);
});

test('dash moves 5 units in dragged direction and respects barrier/blocks', () => {
  const openDash = computeDashEndPosition(0, 0, 0, -1, 5, 0);
  assert.equal(openDash.endX, 0);
  assert.ok(Math.abs(openDash.endZ + 5) < 1e-6);
  assert.ok(Math.abs(openDash.traveledDistance - 5) < 1e-6);
  assert.equal(openDash.hitBarrier, false);

  const clampedDash = computeDashEndPosition(21, 8, 1, 0, 5, 0);
  assert.equal(clampedDash.endX, 24 - PLAYER_SPEC.radiusUnits);
  assert.equal(clampedDash.hitBarrier, true);
  assert.equal(clampedDash.hitEdge, 'right');

  const blockDash = stepPlayerPosition(17, 0, 5, 0, 0.25, 0);
  assert.equal(blockDash.collidedBlockId, 'right');
  assert.ok(blockDash.x <= 20 - PLAYER_SPEC.radiusUnits + 1e-6);
});

test('2x6x4 block rotates 90 degrees and build placement prevents overlap while allowing flush adjacency', () => {
  const unrotated = getEffectiveBlockSize('flat_2x6', 0);
  assert.deepEqual(unrotated, { width: 2, depth: 6, height: 4, bottomY: 0 });

  const rotated = getEffectiveBlockSize('flat_2x6', 90);
  assert.deepEqual(rotated, { width: 6, depth: 2, height: 4, bottomY: 0 });

  assert.equal(canPlaceBlock(-18, 0, 4, 4, ARENA_BLOCKS), true);
  assert.equal(canPlaceBlock(-21, 0, 4, 4, ARENA_BLOCKS), false);

  const stepped = stepBuildCursor(-18, 0, 1, -1, 4, 4);
  assert.deepEqual(stepped, { x: -17, z: -1 });
});

test('spike (3s cycle / 1.5s active), 0.5x3.5 spinner, and fire hazards only kill when visually touching the hazard', () => {
  assert.equal(HAZARD_SPEC.spikePeriodSec, 3);
  assert.equal(HAZARD_SPEC.spikeActiveSec, 1.5);
  assert.equal(isSpikeTrapActive(0.8), false);
  assert.equal(isSpikeTrapActive(2.0), true);

  const spikeBlock: ArenaBlock = {
    id: 's1',
    kind: 'spike_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Dormant at t=0.8 -> safe everywhere
  assert.equal(checkHazardHit(0, 4, 0, 0.25, [spikeBlock], 0.8).killed, false);
  // Active at t=2.0 -> standing on spike (0,0) or (1.15,0) kills
  assert.equal(checkHazardHit(0, 4, 0, 0.25, [spikeBlock], 2.0).reason, 'spike');
  assert.equal(checkHazardHit(1.15, 4, 0, 0.25, [spikeBlock], 2.0).reason, 'spike');
  // Standing safely in open gap between spikes (0.58, 0.58) does NOT kill
  assert.equal(checkHazardHit(0.58, 4, 0.58, 0.25, [spikeBlock], 2.0).killed, false);

  // Spinner narrowed by 0.5 (0.5u) & lengthened by 0.5 (3.5u)
  assert.equal(HAZARD_SPEC.spinnerWidthUnits, 0.5);
  assert.equal(HAZARD_SPEC.spinnerLengthUnits, 3.5);
  const spinnerBlock: ArenaBlock = {
    id: 'sp1',
    kind: 'spinner_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Standing clear of rotating spikes (outside tip at 0.76/0.78 or between spike stations at (0.55,-1.16)) is SAFE
  assert.equal(checkHazardHit(1.4, 4, 1.4, 0.25, [spinnerBlock], 0).killed, false);
  assert.equal(checkHazardHit(0.78, 4, 1.45, 0.25, [spinnerBlock], 0).killed, false);
  assert.equal(checkHazardHit(0.76, 4, -1.45, 0.25, [spinnerBlock], 0).killed, false);
  assert.equal(checkHazardHit(0.55, 4, -1.16, 0.25, [spinnerBlock], 0).killed, false);
  // Touching the actual horizontal spike tip/cone at (0.68, 4, -1.45) at t=0 kills
  assert.equal(checkHazardHit(0.68, 4, -1.45, 0.25, [spinnerBlock], 0).reason, 'spinner');

  // Fire breather: 10s clockwise cycle, twin 6-unit beams of 0.5u width, immediate OBB edge contact
  const fireBlock: ArenaBlock = {
    id: 'f1',
    kind: 'fire_1x1',
    x: 0,
    z: 0,
    width: 1,
    depth: 1,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.ok(Math.abs(getFireYawRad(10) + Math.PI * 2) < 1e-9);
  assert.equal(checkHazardHit(0, 4, 5.0, 0.25, [fireBlock], 0).reason, 'fire');
  assert.equal(checkHazardHit(0, 4, -5.0, 0.25, [fireBlock], 0).reason, 'fire');
  // Immediate contact at outer flame edge (x=0.49 <= 0.25+0.25) kills; x=0.52 is safe
  assert.equal(checkHazardHit(0.49, 4, 3.0, 0.25, [fireBlock], 0).reason, 'fire');
  assert.equal(checkHazardHit(0.52, 4, 3.0, 0.25, [fireBlock], 0).killed, false);
  // Rotated 90 deg shoots along +/-X cleanly
  const fireRot90: ArenaBlock = { ...fireBlock, id: 'f90', rotationDeg: 90 };
  assert.equal(checkHazardHit(4.0, 4, 0, 0.25, [fireRot90], 0).reason, 'fire');
  assert.equal(checkHazardHit(0, 4, 7.2, 0.25, [fireBlock], 0).killed, false);
});

test('2x2x4 floating moving block is 1u thick (y: 3..4), travels 6 units, and allows passing underneath', () => {
  const size = getEffectiveBlockSize('moving_2x2', 0);
  assert.deepEqual(size, { width: 2, depth: 2, height: 4, bottomY: 3 });
  assert.equal(MOVING_BLOCK_SPEC.travelDistance, 6);

  const start = getMovingBlockState(-10, 0, 0, 0);
  assert.equal(start.x, -10);
  assert.equal(start.z, 0);
  assert.equal(start.forward, true);

  const end = getMovingBlockState(-10, 0, 0, MOVING_BLOCK_SPEC.oneWaySec);
  assert.ok(Math.abs(end.x - -4) < 1e-6);
  assert.equal(end.z, 0);

  const returned = getMovingBlockState(-10, 0, 0, MOVING_BLOCK_SPEC.oneWaySec * 2);
  assert.ok(Math.abs(returned.x - -10) < 1e-6);

  // Facing +90 deg moves along +Z by 6 units
  const southEnd = getMovingBlockState(0, -5, 90, MOVING_BLOCK_SPEC.oneWaySec);
  assert.equal(southEnd.x, 0);
  assert.ok(Math.abs(southEnd.z - 1) < 1e-6);

  // Floating block cannot be placed if its 6-unit path exits arena walls
  assert.equal(canPlaceBlock(20, 0, 2, 2, ARENA_BLOCKS, 'moving_2x2', 0), false);
  assert.equal(canPlaceBlock(15, 0, 2, 2, ARENA_BLOCKS, 'moving_2x2', 0), true);

  // Character at y=0 (height 1u) walks cleanly underneath floating block (bottomY = 3)
  const floatingBlock: ArenaBlock = {
    id: 'm1',
    kind: 'moving_2x2',
    x: 0,
    z: 0,
    width: 2,
    depth: 2,
    height: 4,
    bottomY: 3,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const underRes = resolveBlockCollisions(0, 0, 0.25, [floatingBlock], 0, 1.0);
  assert.equal(underRes.collidedBlockId, null);
});

test('dashing from one block at y=4 across a gap onto another block clears height-4 blocks cleanly', () => {
  const bridgeBlock: ArenaBlock = {
    id: 'b2',
    kind: 'flat_4x4',
    x: -15,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const blocks = [...ARENA_BLOCKS, bridgeBlock];
  // Start at -20.5 (on left block -24..-20) at y=4, dash +X 5 units -> lands at -15.5 on bridgeBlock (-17..-13)
  const dash = computeDashEndPosition(-20.5, 0, 1, 0, 5, 4, blocks);
  assert.ok(Math.abs(dash.endX - -15.5) < 1e-6);
  assert.equal(getSupportHeightAt(dash.endX, dash.endZ, 4, 0.25, blocks).height, 4);
});

test('0.5x4x2 aerial wall sits at y=4..6, rotates 90 deg, allows flat blocks/air below, forbids traps below, and blocks at y=4 while passing below at y=0', () => {
  const wallSize = getEffectiveBlockSize('wall_air', 0);
  assert.deepEqual(wallSize, { width: 0.5, depth: 4, height: 6, bottomY: 4 });
  const wallRot = getEffectiveBlockSize('wall_air', 90);
  assert.deepEqual(wallRot, { width: 4, depth: 0.5, height: 6, bottomY: 4 });

  // Allowed in open air
  assert.equal(
    canPlaceBlock(0, 0, 0.5, 4, ARENA_BLOCKS, 'wall_air', 0, 4, 6),
    true,
  );
  // Allowed on top of a regular placed flat block, FORBIDDEN on starting blocks (-22, 0) / (+22, 0)
  const neutralFlat: ArenaBlock = {
    id: 'nf1',
    kind: 'flat_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.equal(
    canPlaceBlock(0, 0, 0.5, 4, [...ARENA_BLOCKS, neutralFlat], 'wall_air', 0, 4, 6),
    true,
  );
  assert.equal(
    canPlaceBlock(-22, 0, 0.5, 4, ARENA_BLOCKS, 'wall_air', 0, 4, 6),
    false,
  );
  // Forbidden on top of trap blocks (spike, spinner, fire, crossbow)
  const spikeBlock: ArenaBlock = {
    id: 's1',
    kind: 'spike_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.equal(
    canPlaceBlock(0, 0, 0.5, 4, [spikeBlock], 'wall_air', 0, 4, 6),
    false,
  );

  // Blocks character walking/dashing at y=4, allows passing underneath at y=0
  const wallBlock: ArenaBlock = {
    id: 'w1',
    kind: 'wall_air',
    x: 0,
    z: 0,
    width: 0.5,
    depth: 4,
    height: 6,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const hitAt4 = resolveBlockCollisions(0.1, 0, 0.25, [wallBlock], 4, 1.0);
  assert.equal(hitAt4.collidedBlockId, 'w1');
  const passAt0 = resolveBlockCollisions(0.1, 0, 0.25, [wallBlock], 0, 1.0);
  assert.equal(passAt0.collidedBlockId, null);
});

test('Kristal Sığlık + Lava sea specs, 6u barrier, and 19-item catalog including all new blocks match spec', () => {
  assert.equal(KRISTAL_SIGLIK_SPEC.deepHex, 0x0a4d78);
  assert.equal(KRISTAL_SIGLIK_SPEC.midHex, 0x0ea5d9);
  assert.equal(LAVA_SEA_SPEC.midHex, 0xdc2626);
  assert.equal(LAVA_SEA_SPEC.crestHex, 0xfde047);
  assert.equal(BARRIER_SPEC.heightUnits, 6);
  assert.equal(CAMERA_SPEC.defaultDistance, 24);
  assert.equal(BUILDABLE_CATALOG.length, 19);
  assert.equal(BUILD_RULES_SPEC.turretMinDistFromBase, 7);
  assert.equal(BUILD_RULES_SPEC.maxCorpses, 10);
});

test('ledge slip slides character gradually outward instead of snapping instantaneously', () => {
  // Center is at -19.95 (0.05 off left block's -20 edge)
  const step1 = computeLedgeSlipStep(-19.95, 4.0, 0, 0, 0.02, 0.25, ARENA_BLOCKS);
  assert.equal(step1.handled, true);
  // Slips outward gradually, does NOT snap all the way to -19.75 in one 20ms frame
  assert.ok(step1.x > -19.95 && step1.x < -19.75);
  assert.ok(step1.y < 4.0 && step1.y >= 3.6);
});

test('1x1x4 crossbow fires every 2s at 8 u/s, blocks characters from clipping inside, and barrier/walls stop arrows and fire', () => {
  assert.deepEqual(getEffectiveBlockSize('crossbow_1x1', 0), {
    width: 1,
    depth: 1,
    height: 4,
    bottomY: 0,
  });
  assert.equal(CROSSBOW_SPEC.firePeriodSec, 2);
  assert.equal(CROSSBOW_SPEC.arrowSpeed, 8);
  assert.equal(CROSSBOW_SPEC.turretTopY, 4.75);

  const bowBlock: ArenaBlock = {
    id: 'cb1',
    kind: 'crossbow_1x1',
    x: 0,
    z: 0,
    width: 1,
    depth: 1,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Character walking at y=4 cannot enter crossbow footprint (-0.5..+0.5)
  const bowPush = resolveBlockCollisions(0.15, 0, 0.25, [bowBlock], 4, 1.0);
  assert.equal(bowPush.collidedBlockId, 'cb1');
  assert.ok(bowPush.x >= 0.5 + 0.25 - 1e-6);

  const wallBlock: ArenaBlock = {
    id: 'w_shield',
    kind: 'wall_air',
    x: 0,
    z: 3.0,
    width: 4,
    depth: 0.5,
    height: 6,
    bottomY: 4,
    rotationDeg: 90,
    placedAtSec: 0,
  };
  // Arrow moving along +Z hits wall at z = 2.75
  const arrowHitDist = computeSegmentWallHitDistance(0, 0, 0, 1, 5, [wallBlock], CROSSBOW_SPEC.arrowY);
  assert.ok(arrowHitDist !== null && arrowHitDist > 2.5 && arrowHitDist < 2.9);

  // Arena barrier at x=24 blocks arrows cleanly
  const barrierArrow = computeBarrierHitDistance(23.2, 0, 1, 0, 2.0);
  assert.ok(barrierArrow !== null);
  assert.equal(barrierArrow.edge, 'right');
  assert.ok(Math.abs(barrierArrow.dist - 0.8) < 1e-6);

  // Fire block near x=22 has its +X beam clipped at the x=24 arena barrier
  const fireNearBarrier: ArenaBlock = {
    id: 'f_edge',
    kind: 'fire_1x1',
    x: 22,
    z: 0,
    width: 1,
    depth: 1,
    height: 4,
    bottomY: 0,
    rotationDeg: 90, // +yaw=0 rotated 90 deg -> forward along +X
    placedAtSec: 0,
  };
  const edgeClipped = getClippedFireBeamLengths(
    fireNearBarrier,
    getFireYawRad(0, 90),
    [fireNearBarrier],
  );
  assert.ok(edgeClipped.backwardLen <= 1.5 + 1e-6);
  assert.equal(edgeClipped.forwardLen, 6);

  // Fire block at (0,0) shooting +/-Z with wall at z=3 -> forward beam is clipped before z=3, player at z=4.5 is SAFE!
  const fireBlock: ArenaBlock = {
    id: 'f_blocked',
    kind: 'fire_1x1',
    x: 0,
    z: 0,
    width: 1,
    depth: 1,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const clipped = getClippedFireBeamLengths(fireBlock, 0, [fireBlock, wallBlock]);
  assert.ok(clipped.forwardLen < 2.5);
  assert.equal(clipped.backwardLen, 6);
  assert.equal(checkHazardHit(0, 4, 4.5, 0.25, [fireBlock, wallBlock], 0).killed, false);
  assert.equal(checkHazardHit(0, 4, -4.5, 0.25, [fireBlock, wallBlock], 0).reason, 'fire');
});

test('sticky_4x4 halves speed and blocks sprint while dash still works; ice_4x4 glides smoothly', () => {
  assert.equal(getMoveSpeed(false, 'sticky_4x4'), 2);
  assert.equal(getMoveSpeed(true, 'sticky_4x4'), 2);

  const stickyBlock: ArenaBlock = {
    id: 'stk1',
    kind: 'sticky_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Dash 5 units from sticky block still clears 5 units
  const dashFromSticky = computeDashEndPosition(0, 0, 1, 0, 5, 4, [stickyBlock]);
  assert.ok(Math.abs(dashFromSticky.endX - 5) < 1e-6);

  // Ice block preserves entry speed without slowing down and glides strongly after joystick release
  const iceEntry = computeIceVelocityStep(4.0, 0, 1, 0, 4, 0.05);
  assert.ok(iceEntry.vx >= 4.0);
  const iceGlide = computeIceVelocityStep(iceEntry.vx, 0, 0, 0, 4, 0.2);
  assert.ok(iceGlide.vx > 3.5 && iceGlide.vx < iceEntry.vx);

  // Fire turret stands solidly above y=4 so characters cannot clip inside
  const fireTurret: ArenaBlock = {
    id: 'ft1',
    kind: 'fire_1x1',
    x: 0,
    z: 0,
    width: 1,
    depth: 1,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const firePush = resolveBlockCollisions(0.15, 0, 0.25, [fireTurret], 4, 1.0);
  assert.equal(firePush.collidedBlockId, 'ft1');
});

test('barbed_4x4 sits 1u high above y=4, allows passing below, and kills characters touching it', () => {
  const size = getEffectiveBlockSize('barbed_4x4', 0);
  assert.deepEqual(size, { width: 4, depth: 4, height: 5, bottomY: 4 });
  assert.equal(
    canPlaceBlock(0, 0, 4, 4, ARENA_BLOCKS, 'barbed_4x4', 0, 4, 5),
    true,
  );
  // Forbidden on starting blocks (-22, 0) and (+22, 0)
  assert.equal(
    canPlaceBlock(-22, 0, 4, 4, ARENA_BLOCKS, 'barbed_4x4', 0, 4, 5),
    false,
  );
  assert.equal(
    canPlaceBlock(22, 0, 4, 4, ARENA_BLOCKS, 'barbed_4x4', 0, 4, 5),
    false,
  );

  const barbed: ArenaBlock = {
    id: 'bw1',
    kind: 'barbed_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 5,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Barbed wire is NOT a solid wall in resolveBlockCollisions, so touching it kills reliably instead of bouncing off
  const barbedPush = resolveBlockCollisions(1.9, 0, 0.25, [barbed], 4, 1.0);
  assert.equal(barbedPush.collidedBlockId, null);
  assert.equal(checkHazardHit(2.15, 4, 0, 0.25, [barbed], 0).reason, 'barbed');
  assert.equal(checkHazardHit(0, 4, 0, 0.25, [barbed], 0).reason, 'barbed');
  assert.equal(checkHazardHit(0, 0, 0, 0.25, [barbed], 0).killed, false);
});

test('fan_wall uses 2u-wide aerial wall structure, blocks arrows/fire, and pushes characters forward', () => {
  assert.equal(FAN_SPEC.widthUnits, 2);
  const fanSize = getEffectiveBlockSize('fan_wall', 0);
  assert.deepEqual(fanSize, { width: 0.5, depth: 2, height: 6, bottomY: 4 });

  const fan: ArenaBlock = {
    id: 'fan1',
    kind: 'fan_wall',
    x: 0,
    z: 0,
    width: 0.5,
    depth: 2,
    height: 6,
    bottomY: 4,
    rotationDeg: 0, // blows +X
    placedAtSec: 0,
  };
  assert.ok(getClippedFanWindLength(fan, [fan]) === FAN_SPEC.rangeUnits);
  const wind = computeFanWindVelocity(2.5, 4, 0.5, 0.25, [fan]);
  assert.ok(wind.vx > 3.5);
  assert.equal(wind.vz, 0);

  // Behind the fan (-X) there is no push
  const behind = computeFanWindVelocity(-2.0, 4, 0, 0.25, [fan]);
  assert.equal(behind.vx, 0);

  // Wall in front blocks fan wind stream and arrows
  const blocker: ArenaBlock = {
    id: 'w_block',
    kind: 'wall_air',
    x: 2.0,
    z: 0,
    width: 0.5,
    depth: 4,
    height: 6,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.ok(getClippedFanWindLength(fan, [fan, blocker]) < 1.6);
  assert.equal(computeFanWindVelocity(3.5, 4, 0, 0.25, [fan, blocker]).vx, 0);
  assert.ok(
    computeSegmentWallHitDistance(-2, 0, 1, 0, 4, [fan], CROSSBOW_SPEC.arrowY) !== null,
  );
});

test('16x16x24 bot_16x24 only places on empty non-trap decks, patrols at half speed, chases/pushes within 4u, and never falls off block edges', () => {
  const botSize = getEffectiveBlockSize('bot_16x24', 0);
  assert.deepEqual(botSize, { width: 0.5, depth: 0.5, height: 4.75, bottomY: 4 });
  assert.equal(BOT_SPEC.speed, MOVEMENT_SPEC.baseSpeed * 0.5);

  const neutralBlock: ArenaBlock = {
    id: 'flat_mid',
    kind: 'flat_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Allowed on empty non-base block (0, 0), FORBIDDEN on starting base (-22, 0) and in open water
  assert.equal(
    canPlaceBlock(0, 0, 0.5, 0.5, [...ARENA_BLOCKS, neutralBlock], 'bot_16x24', 0, 4, 4.75),
    true,
  );
  assert.equal(
    canPlaceBlock(-22, 0, 0.5, 0.5, ARENA_BLOCKS, 'bot_16x24', 0, 4, 4.75),
    false,
  );
  assert.equal(
    canPlaceBlock(0, 0, 0.5, 0.5, ARENA_BLOCKS, 'bot_16x24', 0, 4, 4.75),
    false,
  );
  // Forbidden on trap blocks (spike_4x4)
  const spike: ArenaBlock = {
    id: 'sp_trap',
    kind: 'spike_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.equal(
    canPlaceBlock(0, 0, 0.5, 0.5, [spike], 'bot_16x24', 0, 4, 4.75),
    false,
  );

  // Allowed on moving_2x2 and flat_2x6 open non-trap decks
  const movingDeck: ArenaBlock = {
    id: 'mv_deck',
    kind: 'moving_2x2',
    x: 0,
    z: 0,
    width: 2,
    depth: 2,
    height: 4,
    bottomY: 3,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.equal(
    canPlaceBlock(0, 0, 0.5, 0.5, [movingDeck], 'bot_16x24', 0, 4, 4.75),
    true,
  );

  // Bot's own ArenaBlock in allBlocks must NOT freeze/occlude its movement!
  const botSelfBlock: ArenaBlock = {
    id: 'bot1',
    kind: 'bot_16x24',
    x: -22,
    z: 0,
    width: 0.5,
    depth: 0.5,
    height: 4.75,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const blocksWithSelf = [...ARENA_BLOCKS, botSelfBlock];
  const chaseBot: BotAgentState = {
    id: 'bot1',
    x: -22,
    y: 4,
    z: 0,
    dirX: 1,
    dirZ: 0,
    spawnX: -22,
    spawnY: 4,
    spawnZ: 0,
  };
  // Chase player 2.5 units away (even with botSelfBlock in blocks)
  stepBotAI(chaseBot, -19.5, 4, 0, blocksWithSelf, 0.2);
  assert.ok(chaseBot.x > -22);
  // When player leaves 4u range (e.g. moves to x = -10), bot returns back toward spawnX = -22!
  const beforeReturnX = chaseBot.x;
  for (let i = 0; i < 15; i++) {
    stepBotAI(chaseBot, -10, 4, 0, blocksWithSelf, 0.05);
  }
  assert.ok(chaseBot.x < beforeReturnX);

  // Simulate bot on left block (-24..-20, -2..+2) chasing player far outside block — edge protection prevents falling off!
  const bot: BotAgentState = {
    id: 'bot_edge',
    x: -20.5,
    y: 4,
    z: 0,
    dirX: 1,
    dirZ: 0,
    spawnX: -22,
    spawnY: 4,
    spawnZ: 0,
  };
  for (let i = 0; i < 60; i++) {
    stepBotAI(bot, -17.5, 4, 0, ARENA_BLOCKS, 0.05);
  }
  assert.ok(bot.x <= -20 - BOT_SPEC.radiusUnits * 0.92 + 1e-4);
  assert.ok(bot.x >= -24 + BOT_SPEC.radiusUnits * 0.92 - 1e-4);
  assert.ok(Math.abs(bot.z) <= 2 - BOT_SPEC.radiusUnits * 0.92 + 1e-4);

  // When player is right next to bot (within bump range), bot emits strong push vector
  const closeBot: BotAgentState = {
    id: 'bot2',
    x: -22,
    y: 4,
    z: 0,
    dirX: 1,
    dirZ: 0,
    spawnX: -22,
    spawnY: 4,
    spawnZ: 0,
  };
  const pushStep = stepBotAI(closeBot, -21.55, 4, 0, ARENA_BLOCKS, 0.016);
  assert.ok(pushStep.pushVx > 3);
  assert.equal(pushStep.pushTarget, 'player');

  // Bot on enemy side also detects & pushes enemy character when closer
  const enemyBot: BotAgentState = {
    id: 'bot_e',
    x: 21,
    y: 4,
    z: 0,
    dirX: 1,
    dirZ: 0,
    spawnX: 21,
    spawnY: 4,
    spawnZ: 0,
  };
  const enemyStep = stepBotAI(enemyBot, -22, 4, 0, ARENA_BLOCKS, 0.05, {
    x: 21.4,
    y: 4,
    z: 0,
  });
  assert.equal(enemyStep.pushTarget, 'enemy');
  assert.ok(enemyStep.pushVx > 3);
});

test('fire, crossbow, and fan require >=7u edge clearance from base blocks; water floor death; bomb_4x6 rules', () => {
  // base_left spans x: -24..-20, z: -2..+2. A 1x1 turret at x=-13.5 spans -14..-13 -> edge dist = 6u (< 7u -> rejected)
  assert.equal(getMinEdgeDistanceToBaseBlocks(-13.5, 0, 1, 1), 6);
  assert.equal(canPlaceBlock(-13.5, 0, 1, 1, ARENA_BLOCKS, 'fire_1x1', 0, 0, 4), false);
  assert.equal(canPlaceBlock(-13.5, 0, 1, 1, ARENA_BLOCKS, 'crossbow_1x1', 0, 0, 4), false);
  assert.equal(canPlaceBlock(-13.5, 0, 0.5, 2, ARENA_BLOCKS, 'fan_wall', 0, 4, 6), false);

  // At x=-12.5, 1x1 spans -13..-12 -> edge dist = 7u (>= 7u -> allowed)
  assert.equal(getMinEdgeDistanceToBaseBlocks(-12.5, 0, 1, 1), 7);
  assert.equal(canPlaceBlock(-12.5, 0, 1, 1, ARENA_BLOCKS, 'fire_1x1', 0, 0, 4), true);
  assert.equal(canPlaceBlock(-12.5, 0, 1, 1, ARENA_BLOCKS, 'crossbow_1x1', 0, 0, 4), true);
  assert.equal(canPlaceBlock(-12.25, 0, 0.5, 2, ARENA_BLOCKS, 'fan_wall', 0, 4, 6), true);

  // Also works perpendicular in Z: fan at (-22, 10) has Z span 9..11, distance from base Z=2 is 7u -> allowed
  assert.equal(canPlaceBlock(-22, 10, 0.5, 2, ARENA_BLOCKS, 'fan_wall', 0, 4, 6), true);

  // Water/lava surface is y=1, character dies only when touching arena floor y <= 0
  assert.equal(isWaterFloorDeath(4), false);
  assert.equal(isWaterFloorDeath(1), false);
  assert.equal(isWaterFloorDeath(0.05), false);
  assert.equal(isWaterFloorDeath(0), true);
  assert.equal(isWaterFloorDeath(-0.02), true);

  // 32x32x32px (1x1x1u) round fuse bomb sits 4 units off the ground (bottomY=4, height=5)
  assert.deepEqual(getEffectiveBlockSize('bomb_4x6', 0), {
    width: 1,
    depth: 1,
    height: 5,
    bottomY: 4,
  });
  assert.equal(canPlaceBlock(0, 0, 1, 1, ARENA_BLOCKS, 'bomb_4x6', 0, 4, 5), true);
  assert.equal(canPlaceBlock(-22, 0, 1, 1, ARENA_BLOCKS, 'bomb_4x6', 0, 4, 5), false);
  assert.equal(canPlaceBlock(22, 0, 1, 1, ARENA_BLOCKS, 'bomb_4x6', 0, 4, 5), false);

  // Blast destroys ONLY within 4x4x6 around bomb center, never destroying base blocks or distant blocks
  assert.equal(BOMB_BLAST_SPEC.widthUnits, 4);
  assert.equal(BOMB_BLAST_SPEC.depthUnits, 4);
  assert.equal(BOMB_BLAST_SPEC.heightUnits, 6);
  const nearBlock: ArenaBlock = {
    id: 'near1',
    kind: 'flat_4x4',
    x: 2,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const farBlock: ArenaBlock = {
    id: 'far1',
    kind: 'flat_4x4',
    x: 8,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.equal(doesBoxIntersectBombBlast(nearBlock, 0, 0), true);
  assert.equal(doesBoxIntersectBombBlast(farBlock, 0, 0), false);
  assert.equal(doesBoxIntersectBombBlast(ARENA_BLOCKS[0], -18.5, 0), false);
  assert.equal(isPointInsideBombBlast(1.5, 4, 1.5, 0, 0, 0.25, 1), true);
  assert.equal(isPointInsideBombBlast(6.0, 4, 0, 0, 0, 0.25, 1), false);

  // Corpse covered by a placed block is detected for removal
  assert.equal(doesCorpseOverlapBlock(0.5, 0.5, 0, 0, 4, 4), true);
  assert.equal(doesCorpseOverlapBlock(5.0, 0, 0, 0, 4, 4), false);
});

test('launcher_4x4 launches every 5s up to 8u, clears y=6 walls, and pops pad +0.5u only during launch', () => {
  assert.deepEqual(getEffectiveBlockSize('launcher_4x4', 0), {
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
  });
  assert.equal(LAUNCHER_SPEC.periodSec, 5);
  assert.equal(LAUNCHER_SPEC.distance, 8);
  assert.equal(LAUNCHER_SPEC.popHeight, 0.5);

  const shot = computeLauncherShotVelocity(90); // +Z
  assert.ok(Math.abs(shot.vx) < 1e-6);
  assert.ok(shot.vz > 9);
  const flightT = (2 * shot.vy) / LAUNCHER_SPEC.gravity;
  assert.ok(Math.abs(shot.vz * flightT - 8) < 1e-4);
  // Peak height clears wall_air (height=6)
  const peakY = 4 + (shot.vy * shot.vy) / (2 * LAUNCHER_SPEC.gravity);
  assert.ok(peakY > 6.8 && peakY < 7.2);
  // Ramp sits at 0 offset when idle and pops +0.5u briefly when launching
  assert.equal(getLauncherPadPopOffset(0), 0);
  assert.equal(getLauncherPadPopOffset(LAUNCHER_SPEC.popDurationSec), 0);
  assert.ok(Math.abs(getLauncherPadPopOffset(LAUNCHER_SPEC.popDurationSec / 2) - 0.5) < 1e-6);
});

test('fragile_4x4 is 1u thick above 3u (y: 3..4), supports walking at y=4, allows passing below, and breaks at 2.0s', () => {
  assert.deepEqual(getEffectiveBlockSize('fragile_4x4', 0), {
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 3,
  });
  assert.equal(FRAGILE_SPEC.crackIntervalSec, 0.5);
  assert.equal(FRAGILE_SPEC.breakSec, 2);

  assert.equal(getFragileCrackStage(0.2), 0);
  assert.equal(getFragileCrackStage(0.5), 1);
  assert.equal(getFragileCrackStage(1.0), 2);
  assert.equal(getFragileCrackStage(1.5), 3);
  assert.equal(getFragileCrackStage(2.0), 4);

  const fragile: ArenaBlock = {
    id: 'fr1',
    kind: 'fragile_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 3,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Character at y=4.0 smoothly walks onto fragile_4x4 without bumping side walls
  assert.equal(resolveBlockCollisions(-1.95, 0, 0.25, [fragile], 4.0, 1.0).collidedBlockId, null);
  assert.equal(getSupportHeightAt(0, 0, 4.0, 0.25, [fragile]).height, 4);
  // Character at y=0 walks cleanly underneath; side wall blocks at y=3.2
  assert.equal(resolveBlockCollisions(0, 0, 0.25, [fragile], 0, 1.0).collidedBlockId, null);
  assert.equal(resolveBlockCollisions(-1.95, 0, 0.25, [fragile], 3.2, 1.0).collidedBlockId, 'fr1');
});

test('teleporter_1x1 (thin 0.05u layer) and mine_1x1 place ONLY on solid non-trap decks; blackhole_1x1 has reduced pull and >=7u base clearance', () => {
  const deckBlock: ArenaBlock = {
    id: 'deck1',
    kind: 'flat_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const spikeDeck: ArenaBlock = {
    id: 'trap1',
    kind: 'spike_4x4',
    x: 6,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };

  assert.deepEqual(getEffectiveBlockSize('teleporter_1x1', 0), {
    width: 1,
    depth: 1,
    height: 4.05,
    bottomY: 4,
  });
  assert.equal(TELEPORTER_SPEC.pairColors.length >= 4, true);
  assert.equal(MINE_SPEC.armDelaySec, 0.5);
  assert.equal(
    canPlaceBlock(0, 0, 1, 1, [...ARENA_BLOCKS, deckBlock, spikeDeck], 'teleporter_1x1', 0, 4, 4.05),
    true,
  );
  assert.equal(
    canPlaceBlock(0, 0, 1, 1, [...ARENA_BLOCKS, deckBlock, spikeDeck], 'mine_1x1', 0, 4, 4.22),
    true,
  );
  // Forbidden over open water, on starting blocks (-22, 0), and on traps (6, 0)
  assert.equal(canPlaceBlock(-10, 0, 1, 1, [...ARENA_BLOCKS, deckBlock], 'teleporter_1x1', 0, 4, 4.05), false);
  assert.equal(canPlaceBlock(-22, 0, 1, 1, ARENA_BLOCKS, 'mine_1x1', 0, 4, 4.22), false);
  assert.equal(canPlaceBlock(6, 0, 1, 1, [spikeDeck], 'mine_1x1', 0, 4, 4.22), false);
  assert.equal(canPlaceBlock(6, 0, 1, 1, [spikeDeck], 'teleporter_1x1', 0, 4, 4.05), false);

  // Black hole: 1x1x1 at y=4..5, must stay >=7u from base blocks, and pulls gently within 6u
  assert.deepEqual(getEffectiveBlockSize('blackhole_1x1', 0), {
    width: 1,
    depth: 1,
    height: 5,
    bottomY: 4,
  });
  assert.equal(BLACKHOLE_SPEC.pullRadius, 6);
  assert.ok(BLACKHOLE_SPEC.maxPullSpeed < MOVEMENT_SPEC.baseSpeed);
  assert.equal(canPlaceBlock(-13.5, 0, 1, 1, ARENA_BLOCKS, 'blackhole_1x1', 0, 4, 5), false);
  assert.equal(canPlaceBlock(-12.5, 0, 1, 1, ARENA_BLOCKS, 'blackhole_1x1', 0, 4, 5), true);

  const bh: ArenaBlock = {
    id: 'bh1',
    kind: 'blackhole_1x1',
    x: 0,
    z: 0,
    width: 1,
    depth: 1,
    height: 5,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const nearPull = computeBlackHolePullVelocity(1.5, 4, 0, [bh]);
  const farPull = computeBlackHolePullVelocity(4.5, 4, 0, [bh]);
  const outPull = computeBlackHolePullVelocity(6.5, 4, 0, [bh]);
  assert.equal(nearPull.inPullField, true);
  assert.ok(nearPull.vx < -farPull.vx && Math.abs(nearPull.vx) > Math.abs(farPull.vx));
  assert.equal(outPull.inPullField, false);
  assert.equal(outPull.vx, 0);

  // Touching the black hole CORE kills, while touching outer accretion rings (dist >= 0.65) does NOT kill
  assert.equal(isTouchingBlackHoleCore(0.5, 4, 0, 0.25, bh), true);
  assert.equal(checkHazardHit(0.5, 4, 0, 0.25, [bh], 1).reason, 'blackhole');
  assert.equal(isTouchingBlackHoleCore(0.7, 4, 0, 0.25, bh), false);
  assert.equal(checkHazardHit(0.7, 4, 0, 0.25, [bh], 1).killed, false);
});

test('moving_2x2 forbids placement within 1u of solids, forbids placing solids within 1u of anchor, and bounces off obstacles', () => {
  const flatMid: ArenaBlock = {
    id: 'fm1',
    kind: 'flat_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Moving 2x2 centered at (2.5, 0) overlaps, at (3.5, 0) has 0.5u gap < 1u -> forbidden; at (4.0, 0) has 1.0u gap -> allowed
  assert.equal(
    canPlaceBlock(3.5, 0, 2, 2, [...ARENA_BLOCKS, flatMid], 'moving_2x2', 0, 3, 4),
    false,
  );
  assert.equal(
    canPlaceBlock(4.0, 0, 2, 2, [...ARENA_BLOCKS, flatMid], 'moving_2x2', 0, 3, 4),
    true,
  );

  // Placing a solid block within 1u of an existing moving_2x2 anchor (x=-6, z=0, span -7..-5) is forbidden
  const anchoredMoving: ArenaBlock = {
    id: 'mv_anc',
    kind: 'moving_2x2',
    x: -3,
    z: 0,
    anchorX: -6,
    anchorZ: 0,
    width: 2,
    depth: 2,
    height: 4,
    bottomY: 3,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // Flat 4x4 centered at (-9.5, 0) spans -11.5..-7.5 -> 0.5u gap from anchor (-7) -> forbidden; (-10, 0) -> 1.0u gap -> allowed
  assert.equal(
    canPlaceBlock(-9.5, 0, 4, 4, [...ARENA_BLOCKS, anchoredMoving], 'flat_4x4', 0, 0, 4),
    false,
  );
  assert.equal(
    canPlaceBlock(-10, 0, 4, 4, [...ARENA_BLOCKS, anchoredMoving], 'flat_4x4', 0, 0, 4),
    true,
  );

  // Dynamic stepping bounces off an obstacle placed in its 6u travel path instead of clipping through
  const mvBlock: ArenaBlock = {
    id: 'mv1',
    kind: 'moving_2x2',
    x: -4,
    z: 0,
    anchorX: -4,
    anchorZ: 0,
    width: 2,
    depth: 2,
    height: 4,
    bottomY: 3,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const obstacle: ArenaBlock = {
    id: 'obs1',
    kind: 'flat_4x4',
    x: 1,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  let state = { distanceTraveled: 0, forward: true };
  let bounced = false;
  for (let i = 0; i < 25; i++) {
    const step = stepMovingBlockDynamic(mvBlock, -4, 0, state, [mvBlock, obstacle], 0.05);
    mvBlock.x = step.x;
    mvBlock.z = step.z;
    state = { distanceTraveled: step.distanceTraveled, forward: step.forward };
    if (step.bounced) bounced = true;
    // Must never overlap obstacle left edge (x = -1 -> moving center must stay <= -2)
    assert.ok(mvBlock.x <= -2 + 1e-4, `Moving block clipped obstacle at x=${mvBlock.x}`);
  }
  assert.equal(bounced, true);
  assert.equal(state.forward, false);
});

test('shouldBlocksRun freezes all block hazards/movement during placement and draft phases while keeping test & move active', () => {
  assert.equal(shouldBlocksRun('solo', 'draft', null, false, false), false);
  assert.equal(shouldBlocksRun('solo', 'placement', null, false, false), false);
  assert.equal(shouldBlocksRun('solo', 'move', null, false, false), true);
  assert.equal(shouldBlocksRun('solo', 'gameover', null, false, false), false);

  assert.equal(shouldBlocksRun('watch', 'draft', null, false, false), false);
  assert.equal(shouldBlocksRun('watch', 'placement', null, false, false), false);
  assert.equal(shouldBlocksRun('watch', 'move', null, false, false), true);
  assert.equal(shouldBlocksRun('watch', 'gameover', null, false, false), false);

  assert.equal(shouldBlocksRun('multi', null, 'lobby', false, false), false);
  assert.equal(shouldBlocksRun('multi', null, 'draft', false, false), false);
  assert.equal(shouldBlocksRun('multi', null, 'placement', false, false), false);
  assert.equal(shouldBlocksRun('multi', null, 'move', false, false), true);
  assert.equal(shouldBlocksRun('multi', null, 'gameover', false, false), false);

  assert.equal(shouldBlocksRun('test', null, null, false, false), true);
  assert.equal(shouldBlocksRun('test', null, null, true, false), false);
  assert.equal(shouldBlocksRun('solo', 'move', null, false, true), false);
});

test('ARENA_MAX_BLOCKS is 30 and shouldClearArenaForBlockLimit triggers when total blocks reach 30', () => {
  assert.equal(ARENA_MAX_BLOCKS, 30);
  const blocks29: ArenaBlock[] = [...ARENA_BLOCKS];
  for (let i = 0; i < 27; i++) {
    blocks29.push({
      id: `p_${i}`,
      kind: 'flat_4x4',
      x: 0,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    });
  }
  assert.equal(blocks29.length, 29);
  assert.equal(shouldClearArenaForBlockLimit(blocks29), false);

  const blocks30 = [...blocks29, { ...blocks29[2], id: 'p_27' }];
  assert.equal(blocks30.length, 30);
  assert.equal(shouldClearArenaForBlockLimit(blocks30), true);
});

test('moving_2x2 passes under wall_air/fan_wall without bouncing while carried characters still collide with aerial walls', () => {
  const movingBlock: ArenaBlock = {
    id: 'mv_1',
    kind: 'moving_2x2',
    x: 0,
    z: 0,
    width: 2,
    depth: 2,
    height: 4,
    bottomY: 3,
    rotationDeg: 0, // moves along +X
    placedAtSec: 0,
    anchorX: 0,
    anchorZ: 0,
  };

  const wallAir: ArenaBlock = {
    id: 'wall_1',
    kind: 'wall_air',
    x: 2.0,
    z: 0,
    width: 0.5,
    depth: 4,
    height: 6,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };

  const fanWall: ArenaBlock = {
    id: 'fan_1',
    kind: 'fan_wall',
    x: 2.5,
    z: 0,
    width: 0.5,
    depth: 2,
    height: 6,
    bottomY: 4,
    rotationDeg: 180,
    placedAtSec: 0,
  };

  // 1. doesMovingBlockOverlapObstacle ignores aerial walls (y:4..6) since moving_2x2 is at y:3..4
  assert.equal(
    doesMovingBlockOverlapObstacle(1.8, 0, movingBlock, [movingBlock, wallAir, fanWall]),
    false,
  );

  // 2. stepMovingBlockDynamic continues forward smoothly underneath wall_air and fan_wall
  const stepRes = stepMovingBlockDynamic(
    movingBlock,
    0,
    0,
    { distanceTraveled: 0.7, forward: true },
    [movingBlock, wallAir, fanWall],
    0.15,
  );
  assert.equal(stepRes.bounced, false);
  assert.equal(stepRes.forward, true);

  // 3. A character standing on moving_2x2 (y: 4.0) stepping forward cannot pass through wall_air
  const riderStep = stepPlayerPosition(
    1.2,
    0,
    1.0, // attempting to move +1.0 in X to 2.2 through wall at x=2.0
    0,
    PLAYER_SPEC.radiusUnits,
    4.0, // feet at y=4.0
    [movingBlock, wallAir],
  );
  assert.ok(riderStep.x < 2.0 - PLAYER_SPEC.radiusUnits + 0.05);
  assert.equal(riderStep.collidedBlockId, 'wall_1');
});

test('all aerial obstacles can be placed above moving_2x2 and moving_2x2 can be placed underneath them', () => {
  const movingBlock: ArenaBlock = {
    id: 'mv_top',
    kind: 'moving_2x2',
    x: 0,
    z: 0,
    width: 2,
    depth: 2,
    height: 4,
    bottomY: 3,
    rotationDeg: 0,
    placedAtSec: 0,
    anchorX: 0,
    anchorZ: 0,
  };
  const blocksWithMoving = [...ARENA_BLOCKS, movingBlock];

  assert.equal(canPlaceBlock(0, 0, 0.5, 4, blocksWithMoving, 'wall_air', 0, 4, 6), true);
  assert.equal(canPlaceBlock(0, 0, 0.5, 2, blocksWithMoving, 'fan_wall', 0, 4, 6), true);
  assert.equal(canPlaceBlock(0, 0, 4, 4, blocksWithMoving, 'barbed_4x4', 0, 4, 5), true);
  assert.equal(canPlaceBlock(0, 0, 1, 1, blocksWithMoving, 'blackhole_1x1', 0, 4, 5), true);
  assert.equal(canPlaceBlock(0, 0, 0.5, 0.5, blocksWithMoving, 'bot_16x24', 0, 4, 4.75), true);
  assert.equal(canPlaceBlock(0, 0, 1, 1, blocksWithMoving, 'bomb_4x6', 0, 4, 5), true);

  // Reverse order: placing moving_2x2 underneath an existing aerial obstacle is also valid
  const wallAir: ArenaBlock = {
    id: 'air_w',
    kind: 'wall_air',
    x: 0,
    z: 0,
    width: 0.5,
    depth: 4,
    height: 6,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const barbedAir: ArenaBlock = {
    id: 'air_b',
    kind: 'barbed_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 5,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.equal(canPlaceBlock(0, 0, 2, 2, [...ARENA_BLOCKS, wallAir], 'moving_2x2', 0, 3, 4), true);
  assert.equal(canPlaceBlock(0, 0, 2, 2, [...ARENA_BLOCKS, barbedAir], 'moving_2x2', 0, 3, 4), true);
});

test('isGroundedForDash forbids mid-air dashing, swept hazard hit catches dash tunneling through fire, and guard bots push multiple AI targets', () => {
  // 1) Grounded check for dash
  assert.equal(isGroundedForDash(-22, 4.0, 0, PLAYER_SPEC.radiusUnits, ARENA_BLOCKS, 0), true);
  assert.equal(isGroundedForDash(-22, 6.2, 0, PLAYER_SPEC.radiusUnits, ARENA_BLOCKS, 0), false);
  assert.equal(isGroundedForDash(-22, 3.6, 0, PLAYER_SPEC.radiusUnits, ARENA_BLOCKS, -2), false);
  assert.equal(isGroundedForDash(-22, 4.0, 0, PLAYER_SPEC.radiusUnits, ARENA_BLOCKS, 5.0), false);
  assert.equal(isGroundedForDash(0, 4.0, 0, PLAYER_SPEC.radiusUnits, ARENA_BLOCKS, 0), false);
  assert.equal(isGroundedForDash(-19.9, 4.0, 0, PLAYER_SPEC.radiusUnits, ARENA_BLOCKS, 0), false);

  // 2) Guard bot stepBotAIAgents chases and pushes multiple AI actors (e.g. left_0 and right_0)
  const deck: ArenaBlock = {
    id: 'guard_deck',
    kind: 'flat_4x4',
    x: 0,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const guardBot: BotAgentState = {
    id: 'g_multi',
    x: 0,
    y: 4,
    z: 0,
    dirX: 1,
    dirZ: 0,
    spawnX: 0,
    spawnY: 4,
    spawnZ: 0,
  };
  const multiTargets = [
    { id: 'left_0', x: -0.4, y: 4, z: 0 },
    { id: 'right_0', x: 0.45, y: 4, z: 0 },
    { id: 'air_bot', x: 0.1, y: 6.8, z: 0 },
  ];
  const botRes = stepBotAIAgents(guardBot, multiTargets, [...ARENA_BLOCKS, deck], 0.05);
  assert.equal(botRes.pushes.length, 2);
  assert.ok(botRes.pushes.some((p) => p.id === 'left_0' && p.pushVx < -3));
  assert.ok(botRes.pushes.some((p) => p.id === 'right_0' && p.pushVx > 3));
  assert.equal(botRes.pushes.some((p) => p.id === 'air_bot'), false);

  // 3) Swept hazard hit detects dashing across a thin 0.5u fire_1x1 beam even if both endpoints are outside the flame
  const fireBeam: ArenaBlock = {
    id: 'fire_sweep',
    kind: 'fire_1x1',
    x: 0,
    z: 0,
    width: 1,
    depth: 1,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  // At t=0 fire points along +/-Z. Dash from (-1.5, 4, 3) to (+1.5, 4, 3) crosses x=0 beam mid-flight!
  assert.equal(checkHazardHit(-1.5, 4, 3, PLAYER_SPEC.radiusUnits, [fireBeam], 0).killed, false);
  assert.equal(checkHazardHit(1.5, 4, 3, PLAYER_SPEC.radiusUnits, [fireBeam], 0).killed, false);
  const swept = checkSweptHazardHit(-1.5, 4, 3, 1.5, 4, 3, PLAYER_SPEC.radiusUnits, [fireBeam], 0, true);
  assert.equal(swept.killed, true);
  assert.equal(swept.reason, 'fire');

  // 4) mirrorSpinX rotates clockwise in mirrored X space cleanly (at t=1.25s, 45 deg diagonal!)
  const mirroredFire: ArenaBlock = {
    ...fireBeam,
    id: 'fire_mirrored',
    mirrorSpinX: true,
  };
  // At t=1.25s (1/8 of 10s), unmirrored fire yaw is -PI/4 -> dir (-0.707, +0.707) -> hits (-2, 4, +2)
  assert.equal(checkHazardHit(-2, 4, 2, PLAYER_SPEC.radiusUnits, [fireBeam], 1.25).reason, 'fire');
  // Mirrored across X (mirrorSpinX: true) hits (+2, 4, +2) and NOT (-2, 4, +2)!
  assert.equal(checkHazardHit(2, 4, 2, PLAYER_SPEC.radiusUnits, [mirroredFire], 1.25).reason, 'fire');
  assert.equal(checkHazardHit(-2, 4, 2, PLAYER_SPEC.radiusUnits, [mirroredFire], 1.25).killed, false);
});




