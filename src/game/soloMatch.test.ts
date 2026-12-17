import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_BLOCKS,
  ArenaBlock,
  BUILDABLE_CATALOG,
  MOVEMENT_SPEC,
  PLAYER_SPEC,
  canPlaceBlock,
  checkHazardHit,
  computeDashEndPosition,
  computeIceVelocityStep,
  getEffectiveBlockSize,
  getMoveSpeed,
  getSupportHeightAt,
  stepPlayerPosition,
} from './arenaPhysics';
import {
  DEFAULT_MATCH_SETTINGS,
  GOAL_CUBE_SPEC,
  SOLO_MATCH_SPEC,
  clampMatchSettings,
  computeAiMoveStep,
  computeAiMoveStepForTeam,
  didTouchGoalCube,
  generateDraftPool,
  isPlatformOpenTopped,
  isWithinForward120Cone,
  pickAiDraftCard,
  pickAiDraftCardForTeam,
  planAiBlockPlacement,
  planAiBlockPlacementForTeam,
} from './soloMatch';

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('goal cubes are 1x1x1 above 4.5 units near left/right barriers and detect touch accurately', () => {
  assert.equal(GOAL_CUBE_SPEC.size, 1.0);
  assert.ok(GOAL_CUBE_SPEC.bottomY > 4.5);
  assert.ok(Math.abs(GOAL_CUBE_SPEC.left.x) + GOAL_CUBE_SPEC.size / 2 <= 24);
  assert.ok(Math.abs(GOAL_CUBE_SPEC.right.x) + GOAL_CUBE_SPEC.size / 2 <= 24);
  assert.ok(24 - (Math.abs(GOAL_CUBE_SPEC.right.x) + GOAL_CUBE_SPEC.size / 2) <= 0.5);

  // Standing on base_right (y=4) away from cube should not trigger
  assert.equal(
    didTouchGoalCube(21.5, 4, 0, PLAYER_SPEC.radiusUnits, PLAYER_SPEC.heightUnits, GOAL_CUBE_SPEC.right),
    false,
  );
  // Standing on base_right adjacent to the 1x1x1 spinning cube triggers win
  assert.equal(
    didTouchGoalCube(22.6, 4, 0, PLAYER_SPEC.radiusUnits, PLAYER_SPEC.heightUnits, GOAL_CUBE_SPEC.right),
    true,
  );
});

test('generateDraftPool always returns 6 unique blocks with at least 2 platforms', () => {
  assert.equal(SOLO_MATCH_SPEC.turnDurationSec, 30);
  assert.equal(SOLO_MATCH_SPEC.draftPickSec, 10);
  assert.equal(SOLO_MATCH_SPEC.picksPerPlayer, 2);

  for (let seed = 1; seed <= 40; seed++) {
    const pool = generateDraftPool(makeRng(seed));
    assert.equal(pool.length, 6);
    const uniqueKinds = new Set(pool.map((c) => c.kind));
    assert.equal(uniqueKinds.size, 6);
    const platformCount = pool.filter((c) => c.category === 'platform').length;
    assert.ok(platformCount >= 2, `Expected >=2 platforms on seed ${seed}, got ${platformCount}`);
  }
});

test('planAiBlockPlacement only produces valid non-overlapping placements matching all arena rules', () => {
  const rng = makeRng(42);
  let blocks: ArenaBlock[] = [...ARENA_BLOCKS];

  for (const entry of BUILDABLE_CATALOG) {
    const planned = planAiBlockPlacement(entry.kind, blocks, rng);
    assert.ok(planned !== null, `AI should find a valid spot for ${entry.kind}`);
    const eff = getEffectiveBlockSize(entry.kind, planned.rotationDeg);
    assert.equal(
      canPlaceBlock(
        planned.x,
        planned.z,
        eff.width,
        eff.depth,
        blocks,
        entry.kind,
        planned.rotationDeg,
        eff.bottomY,
        eff.height,
      ),
      true,
      `AI placement for ${entry.kind} must satisfy canPlaceBlock`,
    );

    if (entry.kind !== 'bomb_4x6') {
      blocks = [
        ...blocks,
        {
          id: `ai-${entry.kind}`,
          kind: entry.kind,
          x: planned.x,
          z: planned.z,
          width: eff.width,
          depth: eff.depth,
          height: eff.height,
          bottomY: eff.bottomY,
          rotationDeg: planned.rotationDeg,
          placedAtSec: 0,
        },
      ];
    }
  }
});

test('pickAiDraftCard selects an unclaimed card prioritizing bridges when arena is open', () => {
  const pool = generateDraftPool(makeRng(7)).map((entry, i) => ({
    entry,
    pickedBy: i === 0 ? ('player' as const) : null,
  }));
  const chosenIdx = pickAiDraftCard(pool, ARENA_BLOCKS, [], makeRng(7));
  assert.ok(chosenIdx > 0 && chosenIdx < 6);
  assert.equal(pool[chosenIdx].pickedBy, null);
});

test('pickAiDraftCard picks a placeable trap on Pick 2 once a bridge platform is secured', () => {
  const flatEntry = BUILDABLE_CATALOG.find((e) => e.kind === 'flat_4x4')!;
  const iceEntry = BUILDABLE_CATALOG.find((e) => e.kind === 'ice_4x4')!;
  const spikeEntry = BUILDABLE_CATALOG.find((e) => e.kind === 'spike_4x4')!;
  const crossbowEntry = BUILDABLE_CATALOG.find((e) => e.kind === 'crossbow_1x1')!;
  const mineEntry = BUILDABLE_CATALOG.find((e) => e.kind === 'mine_1x1')!;
  const wallEntry = BUILDABLE_CATALOG.find((e) => e.kind === 'wall_air')!;

  const pool = [flatEntry, iceEntry, spikeEntry, crossbowEntry, mineEntry, wallEntry].map(
    (entry) => ({ entry, pickedBy: null }),
  );

  // Pick 1 (no platform yet): chooses a platform first to build the bridge
  const pick1 = pickAiDraftCard(pool, ARENA_BLOCKS, [], makeRng(3));
  assert.equal(pool[pick1].entry.category, 'platform');

  // Pick 2 (already picked flat_4x4): chooses a placeable trap instead of a 2nd platform or unplaceable mine_1x1
  const pick2 = pickAiDraftCard(pool, ARENA_BLOCKS, ['flat_4x4'], makeRng(3));
  const picked2 = pool[pick2].entry;
  assert.ok(
    picked2.kind === 'spike_4x4' || picked2.kind === 'crossbow_1x1' || picked2.kind === 'wall_air',
    `Expected Pick 2 to draft a placeable trap/obstacle, got ${picked2.kind}`,
  );

  // Also ensure bot_16x24 never falls back onto AI's own base_right (x=22) on an empty arena
  assert.equal(planAiBlockPlacement('bot_16x24', ARENA_BLOCKS, makeRng(1)), null);
});

test('computeAiMoveStep advances across bridges and dashes across gaps without suiciding into water', () => {
  const bridgeBlocks: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'b1',
      kind: 'flat_4x4',
      x: 18,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    // Gap of 3 units from b1 (left edge 16) to b2 (right edge 13)
    {
      id: 'b2',
      kind: 'flat_4x4',
      x: 11,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // On base_right -> walks west onto b1
  const step1 = computeAiMoveStep(22, 4, 0, 0, bridgeBlocks, 1);
  assert.ok(step1.moveX < -0.5);
  assert.equal(step1.wantsDash, false);

  // Near left edge of b1 facing 3u gap to b2 with dash ready -> dashes across gap
  const stepEdge = computeAiMoveStep(16.25, 4, 0, 0, bridgeBlocks, 2);
  assert.equal(stepEdge.wantsDash, true);
  assert.ok(stepEdge.dashDirX < -0.5);

  // Near left edge of b1 with dash ON cooldown -> waits safely instead of walking into water
  const stepWait = computeAiMoveStep(16.25, 4, 0, 0.8, bridgeBlocks, 2);
  assert.equal(stepWait.wantsDash, false);
  assert.equal(stepWait.moveX, 0);
});

test('clampMatchSettings enforces UI bounds 10-90, 10-30, 1-5, 1-5 and defaults', () => {
  assert.deepEqual(clampMatchSettings(), DEFAULT_MATCH_SETTINGS);
  assert.deepEqual(
    clampMatchSettings({
      turnDurationSec: 120,
      draftPickSec: 2,
      targetScore: 9,
      maxDeathsPerTurn: 0,
    }),
    {
      turnDurationSec: 90,
      draftPickSec: 10,
      targetScore: 5,
      maxDeathsPerTurn: 1,
    },
  );
});

test('AI prefers trap-free platform over trapped shortcut, spaces platforms within dash reach, and places portals east->west', () => {
  const safePathAndTrapPath: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    // Trapped direct shortcut at x=16, z=0
    {
      id: 'trap_mid',
      kind: 'spike_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    // Safe detour bridge north at z=-5
    {
      id: 'safe_north',
      kind: 'flat_4x4',
      x: 17,
      z: -4.5,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  const step = computeAiMoveStep(20.5, 4, -1.5, 0, safePathAndTrapPath, 2.0);
  // AI steers toward north trap-free detour rather than straight onto spike_4x4 at z=0
  assert.ok(step.moveZ < -0.2);

  // Dash-spaced platform placement leaves positive gap within dash distance
  const spaced = planAiBlockPlacement('flat_4x4', ARENA_BLOCKS, makeRng(11));
  assert.ok(spaced !== null);
  const gapToRightBase = 20 - (spaced.x + 2);
  assert.ok(gapToRightBase >= 1.5 && gapToRightBase <= 4.0);

  // Teleporter placement: 1st near AI (east), 2nd near opponent (west)
  const eastDeck: ArenaBlock = {
    id: 'ed',
    kind: 'flat_4x4',
    x: 12,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const westDeck: ArenaBlock = {
    id: 'wd',
    kind: 'flat_4x4',
    x: -12,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const p1 = planAiBlockPlacement('teleporter_1x1', [...ARENA_BLOCKS, eastDeck, westDeck], makeRng(5));
  assert.ok(p1 !== null && p1.x > 8, `First portal should be near AI east deck, got x=${p1?.x}`);
  const placedP1: ArenaBlock = {
    id: 'tp1',
    kind: 'teleporter_1x1',
    x: p1.x,
    z: p1.z,
    width: 1,
    depth: 1,
    height: 4.05,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const p2 = planAiBlockPlacement(
    'teleporter_1x1',
    [...ARENA_BLOCKS, eastDeck, westDeck, placedP1],
    makeRng(5),
  );
  assert.ok(p2 !== null && p2.x < -8, `Second portal should be near opponent west deck, got x=${p2?.x}`);
});

test('Watch Bot-vs-Bot symmetric Left team AI drafts, bridges eastward (+X), and dashes eastward toward right goal cube', () => {
  const pool = generateDraftPool(makeRng(15)).map((entry) => ({
    entry,
    pickedBy: null,
  }));
  const leftPick = pickAiDraftCardForTeam('left', pool, ARENA_BLOCKS, [], makeRng(15));
  assert.ok(leftPick >= 0 && leftPick < 6);

  // Left team platform extends eastward from base_left (-20 edge -> spaced east)
  const leftBridgePlan = planAiBlockPlacementForTeam('left', 'flat_4x4', ARENA_BLOCKS, makeRng(11));
  assert.ok(leftBridgePlan !== null);
  const gapToLeftBase = leftBridgePlan.x - 2 - -20;
  assert.ok(gapToLeftBase >= 1.5 && gapToLeftBase <= 4.0);

  // Left team movement on mirrored bridge walks & dashes east (+X) toward right goal cube
  const leftBridges: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'lb1',
      kind: 'flat_4x4',
      x: -18,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'lb2',
      kind: 'flat_4x4',
      x: -11,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  const stepWalkEast = computeAiMoveStepForTeam('left', -22, 4, 0, 0, leftBridges, 1);
  assert.ok(stepWalkEast.moveX > 0.5);
  assert.equal(stepWalkEast.wantsDash, false);

  const stepDashEast = computeAiMoveStepForTeam('left', -16.25, 4, 0, 0, leftBridges, 2);
  assert.equal(stepDashEast.wantsDash, true);
  assert.ok(stepDashEast.dashDirX > 0.5);
});

test('Bomb prioritizes own-side dense trap clusters and obliterates them', () => {
  // Opponent placed 2 traps on AI own side: a spike at (14, 0) and a mine at (15, 0)
  const blocksWithTraps: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'platform_own',
      kind: 'flat_4x4',
      x: 14,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'trap_cluster1',
      kind: 'barbed_4x4',
      x: 14,
      z: 0,
      width: 4,
      depth: 4,
      height: 5,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'trap_cluster2',
      kind: 'mine_1x1',
      x: 15,
      z: 1,
      width: 1,
      depth: 1,
      height: 4.22,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  const bombPlan = planAiBlockPlacement('bomb_4x6', blocksWithTraps, makeRng(1));
  assert.ok(bombPlan !== null, 'AI should plan bomb placement');
  // Bomb should target the own-side trap cluster around x=14..16, z=0..1
  assert.ok(bombPlan.x >= 12 && bombPlan.x <= 16, `Bomb should target own side trap cluster, got x=${bombPlan.x}`);
  assert.ok(Math.abs(bombPlan.z) <= 3, `Bomb should be near z=0, got z=${bombPlan.z}`);
});

test('Teleporters are never placed side by side and maintain at least 14 units pair distance', () => {
  const deck1: ArenaBlock = {
    id: 'd1',
    kind: 'flat_4x4',
    x: 12,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const deck2Adjacent: ArenaBlock = {
    id: 'd2_adj',
    kind: 'flat_4x4',
    x: 16,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const deck3FarWest: ArenaBlock = {
    id: 'd3_far',
    kind: 'flat_4x4',
    x: -12,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };

  const p1 = planAiBlockPlacement('teleporter_1x1', [...ARENA_BLOCKS, deck1, deck2Adjacent, deck3FarWest], makeRng(3));
  assert.ok(p1 !== null);
  const portal1Block: ArenaBlock = {
    id: 'p1_placed',
    kind: 'teleporter_1x1',
    x: p1.x,
    z: p1.z,
    width: 1,
    depth: 1,
    height: 4.05,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };

  const p2 = planAiBlockPlacement('teleporter_1x1', [...ARENA_BLOCKS, deck1, deck2Adjacent, deck3FarWest, portal1Block], makeRng(3));
  assert.ok(p2 !== null);
  const pairDist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
  assert.ok(pairDist >= 14.0, `Portals should not be placed side by side! Distance was ${pairDist}`);
});

test('AI places lateral bypass platform when forward advance corridor is blocked by an obstacle', () => {
  // Bridge reaches x=16. Obstacle placed right in front at x=13, z=0
  const blocksWithObs: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'bridge_tip',
      kind: 'flat_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'wall_blocking',
      kind: 'wall_air',
      x: 12,
      z: 0,
      width: 0.5,
      depth: 4,
      height: 6,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  const bypassPlan = planAiBlockPlacement('flat_4x4', blocksWithObs, makeRng(7));
  assert.ok(bypassPlan !== null);
  // Bypass platform must flank laterally in Z (|z| >= 2.5) rather than bumping into wall at z=0
  assert.ok(Math.abs(bypassPlan.z) >= 2.5, `Platform should flank obstacle laterally, got z=${bypassPlan.z}`);
});

test('AI waits safely for spike trap to retract before crossing and waits for moving block to arrive', () => {
  const blocksWithSpike: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'b_start',
      kind: 'flat_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'b_spike',
      kind: 'spike_4x4',
      x: 12,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // At simTime = 2.0s: spikes are ACTIVE (cycle is 3s, active between 1.5 and 3.0s)
  // Bot standing at edge x=14.25 facing active spike trap at x=12: MUST WAIT, NOT WALK IN!
  const waitStep = computeAiMoveStep(14.25, 4, 0, 0, blocksWithSpike, 2.0);
  assert.equal(waitStep.moveX, 0, 'Bot should wait when spikes are active');
  assert.equal(waitStep.wantsDash, false);

  // Moving block test: moving block at x=5 is 7 units away (too far to jump)
  const blocksWithFarMoving: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'b_start2',
      kind: 'flat_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'b_mv_far',
      kind: 'moving_2x2',
      x: 5,
      z: 0,
      width: 2,
      depth: 2,
      height: 4,
      bottomY: 3,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  const waitMv = computeAiMoveStep(14.25, 4, 0, 0, blocksWithFarMoving, 1.0);
  // Bot should NOT dash into open water toward far moving block!
  assert.equal(waitMv.wantsDash, false);
});

test('Bomb spawns in the standard 6-card draft pool with the same probability as other cards and always finds a placement target', () => {
  assert.equal(SOLO_MATCH_SPEC.bombSpawnChance, Number((4 / 17).toFixed(4)));
  let bombPoolCount = 0;
  let crossbowPoolCount = 0;
  for (let s = 1; s <= 500; s++) {
    const pool = generateDraftPool(makeRng(s));
    assert.equal(pool.length, 6);
    if (pool.some((c) => c.kind === 'bomb_4x6')) {
      bombPoolCount++;
    }
    if (pool.some((c) => c.kind === 'crossbow_1x1')) {
      crossbowPoolCount++;
    }
  }
  // 4/17 (~23.5%) uniform non-platform spawn rate => ~118/500
  assert.ok(
    bombPoolCount >= 80 && bombPoolCount <= 160,
    `Expected ~118/500 (~23.5%) uniform bomb spawns, got ${bombPoolCount}/500`,
  );
  assert.ok(
    Math.abs(bombPoolCount - crossbowPoolCount) <= 45,
    `Expected bomb (${bombPoolCount}) and crossbow (${crossbowPoolCount}) to have matching uniform rates`,
  );

  // Even with no traps on arena, bomb placement should NEVER return null
  const enemyBridgeDeck: ArenaBlock = {
    id: 'enemy_bridge_1',
    kind: 'flat_4x4',
    x: -14,
    z: 0,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const bombNoTraps = planAiBlockPlacement('bomb_4x6', [...ARENA_BLOCKS, enemyBridgeDeck], makeRng(2));
  assert.ok(bombNoTraps !== null, 'Bomb should target enemy bridge even without traps');
});

test('AI dodges incoming crossbow arrow without falling into water', () => {
  const blocksWithDeck: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'd_center',
      kind: 'flat_4x4',
      x: 10,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  // Bot at (21.5, 4, 0) on base_right, arrow coming from left toward right at (17, 4.48, 0)
  const dodgeStep = computeAiMoveStep(
    21.5,
    4,
    0,
    0,
    blocksWithDeck,
    5.0,
    [{ x: 17, y: 4.48, z: 0, dirX: 1, dirZ: 0 }],
  );
  // Bot should sidestep or dash safely without falling off platform
  assert.ok(
    Math.abs(dodgeStep.moveZ) > 0.2 || dodgeStep.wantsDash,
    `Bot should dodge incoming arrow, got ${JSON.stringify(dodgeStep)}`,
  );
  if (dodgeStep.wantsDash) {
    // Must not dash laterally into water
    const endX = 21.5 + dodgeStep.dashDirX * 5;
    const endZ = dodgeStep.dashDirZ * 5;
    assert.ok(endX >= 19.5 && Math.abs(endZ) <= 5.5, 'Dodge dash must stay on safe deck');
  }
});

test('AI waits or dashes safely around fire breather beam and forward-only platforms', () => {
  const blocksWithFire: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'd_fire_deck',
      kind: 'flat_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'fire_trap',
      kind: 'fire_1x1',
      x: 16,
      z: -3,
      width: 1,
      depth: 1,
      height: 4.65,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // At simTime=0, fire breather pointing along +Z (right across z=0 lane at x=16)
  // Bot at (19.5, 4, 0) approaching (16, 0) should either hold or dash cleanly, never walk blindly into beam
  const step = computeAiMoveStep(19.5, 4, 0, 1.5, blocksWithFire, 0.05);
  assert.equal(step.wantsDash, false);

  // Forward-only platform check: AI bridge reaches x=14 -> new platform must be <= 14.5, never back at x=21
  const forwardDeck = planAiBlockPlacement('flat_4x4', [...ARENA_BLOCKS, blocksWithFire[2]], makeRng(3));
  assert.ok(forwardDeck !== null && forwardDeck.x < 14.5, `Platform should extend forward, got x=${forwardDeck?.x}`);
});

test('AI holds outside ticking bomb blast zone and flees if caught inside bomb blast', () => {
  const blocksWithBomb: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'd_mid',
      kind: 'flat_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'd_far',
      kind: 'flat_4x4',
      x: 10,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'active_bomb',
      kind: 'bomb_4x6',
      x: 16,
      z: 0,
      width: 1,
      depth: 1,
      height: 5,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // Bot at (20.4, 4, 0) outside bomb blast [14..18] -> must NOT dash or walk onto ticking bomb
  const holdStep = computeAiMoveStep(20.4, 4, 0, 0, blocksWithBomb, 0.4);
  assert.equal(holdStep.wantsDash, false);
  assert.equal(holdStep.moveX, 0);

  // Bot standing inside ticking bomb blast at (17.2, 4, 0) -> must flee out of blast zone!
  const fleeStep = computeAiMoveStep(17.2, 4, 0, 0, blocksWithBomb, 0.4);
  assert.ok(
    fleeStep.wantsDash || Math.hypot(fleeStep.moveX, fleeStep.moveZ) > 0.5,
    `Bot inside bomb blast should flee, got ${JSON.stringify(fleeStep)}`,
  );
});

test('Bomb placement without existing traps targets opponent advance lane and bypasses remain connected', () => {
  const bombDefault = planAiBlockPlacement('bomb_4x6', ARENA_BLOCKS, makeRng(5));
  assert.ok(bombDefault !== null);
  assert.ok(bombDefault.x <= -10 && Math.abs(bombDefault.z) <= 2, `Expected bomb along opponent advance lane, got (${bombDefault.x}, ${bombDefault.z})`);

  // Obstacle 3 units ahead of base_right: bypass platform must connect within dash reach (<= 4.2u)
  const blocksWithGate: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'obs_wall',
      kind: 'wall_air',
      x: 17,
      z: 0,
      width: 0.5,
      depth: 4,
      height: 6,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  const bypass = planAiBlockPlacement('flat_4x4', blocksWithGate, makeRng(4));
  assert.ok(bypass !== null);
  const gapX = Math.max(0, Math.abs(22 - bypass.x) - 4);
  const gapZ = Math.max(0, Math.abs(0 - bypass.z) - 4);
  assert.ok(Math.hypot(gapX, gapZ) <= 4.25, `Bypass platform must be within dash reach of base_right, got gap=${Math.hypot(gapX, gapZ)}`);
});

test('Right bot gap dash stays at deck level without colliding into destination wall or landing off-edge', () => {
  // Gap of 3.0u between base_right (x=20..24) and flat_4x4 at x=15 (maxX=17, minX=13)
  const blocksWithBridge: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'bridge_1',
      kind: 'flat_4x4',
      x: 15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // Simulate right bot walking from x=22 toward edge and dashing across 3u gap (20 -> 17)
  let ex = 22.0;
  let ey = 4.0;
  let ez = 0.0;
  let dashTimer = 0;
  let dashCooldown = 0;
  let dashStartX = 0;
  let dashStartZ = 0;
  let dashTargetX = 0;
  let dashTargetZ = 0;
  let didDash = false;
  const dt = 1 / 60;

  for (let frame = 0; frame < 180; frame++) {
    dashCooldown = Math.max(0, dashCooldown - dt);
    if (dashTimer > 0) {
      dashTimer = Math.max(0, dashTimer - dt);
      const t = 1 - dashTimer / MOVEMENT_SPEC.dashDuration;
      const eased = 1 - Math.pow(1 - t, 3);
      const desiredX = dashStartX + (dashTargetX - dashStartX) * eased;
      const desiredZ = dashStartZ + (dashTargetZ - dashStartZ) * eased;
      const res = stepPlayerPosition(ex, ez, desiredX - ex, desiredZ - ez, PLAYER_SPEC.radiusUnits, ey, blocksWithBridge);
      assert.equal(res.collidedBlockId, null, `Dash must not collide into block wall, collided with ${res.collidedBlockId}`);
      ex = res.x;
      ez = res.z;
    } else {
      const step = computeAiMoveStep(ex, ey, ez, dashCooldown, blocksWithBridge, frame * dt);
      if (step.wantsDash && dashCooldown <= 0) {
        const dEnd = computeDashEndPosition(ex, ez, step.dashDirX, step.dashDirZ, MOVEMENT_SPEC.dashDistance, ey, blocksWithBridge);
        dashStartX = ex;
        dashStartZ = ez;
        dashTargetX = dEnd.endX;
        dashTargetZ = dEnd.endZ;
        dashTimer = MOVEMENT_SPEC.dashDuration;
        dashCooldown = MOVEMENT_SPEC.dashCooldown;
        didDash = true;
      } else {
        const s = stepPlayerPosition(ex, ez, step.moveX * 6 * dt, step.moveZ * 6 * dt, PLAYER_SPEC.radiusUnits, ey, blocksWithBridge);
        ex = s.x;
        ez = s.z;
      }
      const supp = getSupportHeightAt(ex, ez, ey, PLAYER_SPEC.radiusUnits, blocksWithBridge);
      assert.ok(supp.height >= 3.9, `Right bot must never drop off platform while walking/post-dash at x=${ex.toFixed(2)}`);
      ey = supp.height;
    }
  }
  assert.ok(didDash, 'Right bot should dash across 3u water gap onto bridge_1');
  assert.ok(ex <= 17.0 && ex >= 13.0, `Right bot should land cleanly on bridge_1, landed at x=${ex.toFixed(2)}`);

  // If platform is 5.0u away (base_right minX=20, far_deck maxX=15),
  // a dash from x=20.18 lands at x=15.18 (0.18u OUTSIDE far_deck maxX=15.0, inside old radius=0.25!)
  // Center-safe landing check (0.05u) must REFUSE to dash into water overhang!
  const farBlocks: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'far_deck',
      kind: 'flat_4x4',
      x: 13.0, // maxX = 15.0
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  const overhangStep = computeAiMoveStep(20.18, 4.0, 0, 0, farBlocks, 1.0);
  assert.equal(overhangStep.wantsDash, false, 'Right bot must refuse dash that lands outside deck edge over water');
});

test('Bot brakes and stays safely on ice_4x4 instead of sliding into water while dash is on cooldown', () => {
  // base_right (x=20..24) -> ice_4x4 at x=15 (x=13..17) -> flat_4x4 at x=10 (x=8..12)
  const iceCourse: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'ice_mid',
      kind: 'ice_4x4',
      x: 15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'safe_next',
      kind: 'flat_4x4',
      x: 10,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // Bot arrives on ice_mid at x=16.5 sliding fast leftward at -6.5 u/s with dashCooldown=2.0s (cannot dash yet!)
  let bx = 16.5;
  let bz = 0;
  let vx = -6.5;
  let vz = 0;
  const dt = 1 / 60;

  for (let frame = 0; frame < 90; frame++) {
    const step = computeAiMoveStep(bx, 4.0, bz, 1.5, iceCourse, frame * dt, undefined, vx, vz);
    assert.equal(step.sprint, false, 'Bot must not sprint recklessly on ice_4x4');
    const targetSpeed = getMoveSpeed(step.sprint, 'ice_4x4');
    const mag = Math.hypot(step.moveX, step.moveZ);
    const iceVel = computeIceVelocityStep(
      vx,
      vz,
      mag > 0.05 ? step.moveX : 0,
      mag > 0.05 ? step.moveZ : 0,
      targetSpeed,
      dt,
    );
    vx = iceVel.vx;
    vz = iceVel.vz;
    const res = stepPlayerPosition(bx, bz, vx * dt, vz * dt, PLAYER_SPEC.radiusUnits, 4.0, iceCourse);
    bx = res.x;
    bz = res.z;
    const supp = getSupportHeightAt(bx, bz, 4.0, PLAYER_SPEC.radiusUnits, iceCourse);
    assert.ok(
      supp.height >= 3.9,
      `Bot slid off ice_4x4 at frame ${frame} (x=${bx.toFixed(2)}, vx=${vx.toFixed(2)})`,
    );
  }
});

test('Bot holds center on moving_2x2 and dashes with general priority: Forward -> Front-Diagonal -> Sideways', () => {
  // 1) Moving block center hold when next platform is out of dash range (moving_2x2 at x=15, next at x=7 -> gap=5u)
  const farMovingSetup: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'mv_ride',
      kind: 'moving_2x2',
      x: 15,
      z: 0,
      width: 2,
      depth: 2,
      height: 4,
      bottomY: 3,
      rotationDeg: 180,
      placedAtSec: 0,
      anchorX: 15,
      anchorZ: 0,
    },
    {
      id: 'ahead_deck',
      kind: 'flat_4x4',
      x: 7,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  // Bot standing off-center on moving_2x2 at (14.4, 0.3) should steer back toward center (15, 0), NOT walk off edge!
  const centerSteer = computeAiMoveStep(14.4, 4.0, 0.3, 0, farMovingSetup, 1.0);
  assert.equal(centerSteer.wantsDash, false);
  assert.ok(centerSteer.moveX > 0.5 && centerSteer.moveZ < -0.2, 'Should steer back toward moving_2x2 center');

  // Bot dead-center on moving_2x2 waits completely still without edge pacing
  const centerHold = computeAiMoveStep(15.0, 4.0, 0.0, 0, farMovingSetup, 1.0);
  assert.equal(centerHold.wantsDash, false);
  assert.equal(centerHold.moveX, 0);
  assert.equal(centerHold.moveZ, 0);

  // 2) Directional Dash Priority from center of moving_2x2 at (15, 0):
  // Candidates in dash reach: Forward (11, 0), Front-Diagonal (12, 4.5), Sideways (15, -5)
  const makeMultiChoiceBlocks = (
    fwdKind: ArenaBlock['kind'],
    diagKind: ArenaBlock['kind'],
    sideKind: ArenaBlock['kind'],
  ): ArenaBlock[] => [
    ...ARENA_BLOCKS,
    {
      id: 'mv_hub',
      kind: 'moving_2x2',
      x: 15,
      z: 0,
      width: 2,
      depth: 2,
      height: 4,
      bottomY: 3,
      rotationDeg: 180,
      placedAtSec: 0,
      anchorX: 15,
      anchorZ: 0,
    },
    {
      id: 'fwd_deck',
      kind: fwdKind,
      x: 11,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'diag_deck',
      kind: diagKind,
      x: 12,
      z: 4.5,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'side_deck',
      kind: sideKind,
      x: 15,
      z: -4.5,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // Case A: All trap-free -> must dash FORWARD (-X)
  const dashFwd = computeAiMoveStep(15, 4, 0, 0, makeMultiChoiceBlocks('flat_4x4', 'flat_4x4', 'flat_4x4'), 1.0);
  assert.equal(dashFwd.wantsDash, true);
  assert.ok(dashFwd.dashDirX < -0.9 && Math.abs(dashFwd.dashDirZ) < 0.2, `Expected Forward dash, got (${dashFwd.dashDirX.toFixed(2)}, ${dashFwd.dashDirZ.toFixed(2)})`);

  // Case B: Forward is trapped (spike_4x4), Front-Diagonal is trap-free -> must dash FRONT-DIAGONAL
  const dashDiag = computeAiMoveStep(15, 4, 0, 0, makeMultiChoiceBlocks('spike_4x4', 'flat_4x4', 'flat_4x4'), 1.0);
  assert.equal(dashDiag.wantsDash, true);
  assert.ok(dashDiag.dashDirX < -0.25 && dashDiag.dashDirZ > 0.4, `Expected Front-Diagonal dash, got (${dashDiag.dashDirX.toFixed(2)}, ${dashDiag.dashDirZ.toFixed(2)})`);

  // Case C: Both Forward AND Front-Diagonal are trapped, Sideways is trap-free -> must dash SIDEWAYS
  const dashSide = computeAiMoveStep(15, 4, 0, 0, makeMultiChoiceBlocks('spike_4x4', 'barbed_4x4', 'flat_4x4'), 1.0);
  assert.equal(dashSide.wantsDash, true);
  assert.ok(Math.abs(dashSide.dashDirZ) > 0.85, `Expected Sideways dash, got (${dashSide.dashDirX.toFixed(2)}, ${dashSide.dashDirZ.toFixed(2)})`);

  // Also verify symmetric Left Bot mirrors Forward (+X) cleanly
  const leftMirror = computeAiMoveStepForTeam('left', -15, 4, 0, 0, [
    ...ARENA_BLOCKS,
    {
      id: 'mv_l',
      kind: 'moving_2x2',
      x: -15,
      z: 0,
      width: 2,
      depth: 2,
      height: 4,
      bottomY: 3,
      rotationDeg: 0,
      placedAtSec: 0,
      anchorX: -15,
      anchorZ: 0,
    },
    {
      id: 'fwd_l',
      kind: 'flat_4x4',
      x: -11,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ], 1.0);
  assert.equal(leftMirror.wantsDash, true);
  assert.ok(leftMirror.dashDirX > 0.9, 'Left bot should dash +X forward off moving_2x2');
});

test('120-degree cone helpers accurately check forward 120-deg angle and open-topped platform status', () => {
  // Straight forward (-X), 45 deg, and 58 deg are inside +/- 60 deg (120 deg cone)
  assert.equal(isWithinForward120Cone(20, 0, 16, 0), true);
  assert.equal(isWithinForward120Cone(20, 0, 16, 4), true);
  assert.equal(isWithinForward120Cone(20, 0, 16, -4), true);
  assert.equal(isWithinForward120Cone(20, 0, 16, 6.2), true); // ~57 deg

  // 75 deg, 90 deg sideways, and backward (+X) are outside 120 deg cone
  assert.equal(isWithinForward120Cone(20, 0, 19, 5), false); // ~78 deg
  assert.equal(isWithinForward120Cone(20, 0, 20, 4), false); // 90 deg
  assert.equal(isWithinForward120Cone(20, 0, 22, 0), false); // backward

  const openDeck: ArenaBlock = {
    id: 'open_d',
    kind: 'flat_4x4',
    x: 16,
    z: 3,
    width: 4,
    depth: 4,
    height: 4,
    bottomY: 0,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const wallOnTop: ArenaBlock = {
    id: 'wall_top',
    kind: 'wall_air',
    x: 16,
    z: 3,
    width: 1,
    depth: 1,
    height: 6,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const mineOnTop: ArenaBlock = {
    id: 'mine_top',
    kind: 'mine_1x1',
    x: 16,
    z: 3,
    width: 1,
    depth: 1,
    height: 4.35,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  assert.equal(isPlatformOpenTopped(openDeck, [...ARENA_BLOCKS, openDeck]), true);
  assert.equal(isPlatformOpenTopped(openDeck, [...ARENA_BLOCKS, openDeck, wallOnTop]), false);
  assert.equal(isPlatformOpenTopped(openDeck, [...ARENA_BLOCKS, openDeck, mineOnTop]), false);
});

test('Bots walk onto connected 120-deg platforms and steer cleanly around traps without hitting them', () => {
  // Scenario A: Connected bridge deck in 120-deg cone with a mine_1x1 blocking the centerline at (19.0, 0)
  // Bot starts at (20.8, 4.0, 0) with dash on cooldown (must walk and steer around mine!)
  const minedWalkBlocks: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'walk_b1',
      kind: 'flat_4x4',
      x: 18,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'mid_mine',
      kind: 'mine_1x1',
      x: 19.0,
      z: 0,
      width: 1,
      depth: 1,
      height: 4.35,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  let bx = 20.8;
  let bz = 0;
  const dt = 1 / 60;
  for (let frame = 0; frame < 90; frame++) {
    const step = computeAiMoveStep(bx, 4.0, bz, 1.5, minedWalkBlocks, frame * dt);
    const speed = getMoveSpeed(step.sprint, 'flat_4x4');
    const res = stepPlayerPosition(
      bx,
      bz,
      step.moveX * speed * dt,
      step.moveZ * speed * dt,
      PLAYER_SPEC.radiusUnits,
      4.0,
      minedWalkBlocks,
    );
    bx = res.x;
    bz = res.z;
    const supp = getSupportHeightAt(bx, bz, 4.0, PLAYER_SPEC.radiusUnits, minedWalkBlocks);
    assert.ok(supp.height >= 3.9, `Bot fell into water while steering around trap at frame ${frame}`);
    const haz = checkHazardHit(bx, 4.0, bz, PLAYER_SPEC.radiusUnits, minedWalkBlocks, frame * dt);
    assert.equal(haz.killed, false, `Bot hit trap (${haz.reason}) at (${bx.toFixed(2)}, ${bz.toFixed(2)})`);
  }
  assert.ok(bx <= 18.0, `Bot should steer past mine onto walk_b1 forward half, reached x=${bx.toFixed(2)}`);

  // Scenario B: Prefer walkable 120-deg forward-diagonal platform over 90-deg sideways platform
  const coneVsSideWalk: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'side_walk_90',
      kind: 'flat_4x4',
      x: 22,
      z: -4.0, // touches base_right at 90 deg sideways
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'cone_walk_45',
      kind: 'flat_4x4',
      x: 18,
      z: 2.2, // touches base_right inside 120-deg forward cone (~35 deg)
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  const coneWalkStep = computeAiMoveStep(21.2, 4.0, 0, 1.5, coneVsSideWalk, 1.0);
  assert.ok(
    coneWalkStep.moveX < -0.5 && coneWalkStep.moveZ >= 0,
    `Bot should walk toward 120-deg cone deck rather than 90-deg sideways deck, got (${coneWalkStep.moveX.toFixed(2)}, ${coneWalkStep.moveZ.toFixed(2)})`,
  );
});

test('Bots dash onto open-topped platforms inside the 120-deg forward cone and ignore obstructed ones', () => {
  // Bot on base_right edge at (20.4, 4, 0) with dash ready:
  // - Straight deck at (16, 0) has a wall_air on top (NOT open-topped!)
  // - 45-deg front-diagonal deck at (17, 3.5) IS open-topped inside 120-deg cone -> must dash there!
  const blocksWithOpen120: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'blocked_fwd',
      kind: 'flat_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'fwd_wall_top',
      kind: 'wall_air',
      x: 16,
      z: 0,
      width: 1,
      depth: 1,
      height: 6,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'open_cone_45',
      kind: 'flat_4x4',
      x: 17,
      z: 3.5,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  const dashStep = computeAiMoveStep(20.4, 4.0, 0, 0, blocksWithOpen120, 1.0);
  assert.equal(dashStep.wantsDash, true, 'Bot should dash onto open-topped 120-deg cone platform');
  assert.ok(
    dashStep.dashDirX < -0.4 && dashStep.dashDirZ > 0.35,
    `Expected dash into 120-deg open platform, got (${dashStep.dashDirX.toFixed(2)}, ${dashStep.dashDirZ.toFixed(2)})`,
  );

  // Verify the dash trajectory lands safely on open_cone_45 with zero hazard hits
  const sim = computeDashEndPosition(
    20.4,
    0,
    dashStep.dashDirX,
    dashStep.dashDirZ,
    MOVEMENT_SPEC.dashDistance,
    4.0,
    blocksWithOpen120,
  );
  const supp = getSupportHeightAt(sim.endX, sim.endZ, 4.0, 0.05, blocksWithOpen120);
  assert.equal(supp.blockId, 'open_cone_45');

  // Also check symmetric Left Bot mirroring toward +X into 120-deg open platform
  const leftOpen120: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'l_open_cone',
      kind: 'flat_4x4',
      x: -17,
      z: -3.5,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  const leftDash = computeAiMoveStepForTeam('left', -20.4, 4.0, 0, 0, leftOpen120, 1.0);
  assert.equal(leftDash.wantsDash, true, 'Mirrored Left bot should dash into 120-deg open platform');
  assert.ok(leftDash.dashDirX > 0.4 && leftDash.dashDirZ < -0.35);
});

test('Spinner cylinder: bots route around safe outer rim without getting stuck, step forward off block, and refuse lethal dashes into rotating blades', () => {
  const spinnerCourse: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'sp_mid',
      kind: 'spinner_4x4',
      x: 16,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'fwd_exit',
      kind: 'flat_4x4',
      x: 10,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // 1) Bot approaching spinner_4x4 from base_right (x=20.5, z=0):
  // Must route toward safe outer rim (|z| >= 1.45), NOT head straight into center drum at z=0!
  const approachStep = computeAiMoveStep(20.5, 4.0, 0, 1.5, spinnerCourse, 1.0);
  assert.ok(
    Math.abs(approachStep.moveZ) > 0.35,
    `Bot should steer toward safe side rim of spinner, got moveZ=${approachStep.moveZ.toFixed(2)}`,
  );

  // 2) Bot on safe outer rim / front corner of spinner_4x4 at (14.6, 4.0, 1.58):
  // Must continue forward (-X) off the spinner onto fwd_exit without freezing or steering into the cylinder!
  const exitStep = computeAiMoveStep(14.6, 4.0, 1.58, 1.5, spinnerCourse, 1.0);
  assert.ok(
    exitStep.moveX < -0.6,
    `Bot on safe rim should advance forward off spinner, got moveX=${exitStep.moveX.toFixed(2)}`,
  );
  assert.ok(
    exitStep.moveZ >= -0.25,
    `Bot should not turn sharply inward into center cylinder, got moveZ=${exitStep.moveZ.toFixed(2)}`,
  );

  // 3) Bot at (19.5, 4.0, 0) with dash ready:
  // Dashing straight into (15, 0) would cut through the spinner cylinder sweep (< 1.88u).
  // Bot MUST REFUSE lethal dash into the spinner cylinder!
  const straightDashStep = computeAiMoveStep(19.5, 4.0, 0, 0, spinnerCourse, 1.0);
  if (straightDashStep.wantsDash) {
    const sim = computeDashEndPosition(
      19.5,
      0,
      straightDashStep.dashDirX,
      straightDashStep.dashDirZ,
      MOVEMENT_SPEC.dashDistance,
      4.0,
      spinnerCourse,
    );
    const distToSpinnerCenter = Math.hypot(sim.endX - 16, sim.endZ - 0);
    assert.ok(
      distToSpinnerCenter >= 1.88,
      `Dash must not land inside spinner sweep zone! Landed at dist=${distToSpinnerCenter.toFixed(2)}`,
    );
  } else {
    assert.equal(straightDashStep.wantsDash, false, 'Bot correctly refused lethal dash straight into spinner');
  }
});

test('Spike trap: bots refuse lethal dashes into active or top-obstructed spikes, but advance or dash when spikes are lowered and top is empty', () => {
  // Gap of 3 units between base_right (edge x=20) and spike_4x4 (edge x=17, center x=15)
  const makeSpikeSetup = (overlay?: ArenaBlock): ArenaBlock[] => [
    ...ARENA_BLOCKS,
    {
      id: 'spikes_gap',
      kind: 'spike_4x4',
      x: 15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    ...(overlay ? [overlay] : []),
  ];

  // Case A: Spikes are ACTIVE at simTime = 2.0s (active phase [1.5 .. 3.0s])
  // Bot at (20.3, 4.0, 0) with dash ready: MUST NOT dash into active spikes!
  const activeSpikeBlocks = makeSpikeSetup();
  const activeDash = computeAiMoveStep(20.3, 4.0, 0, 0, activeSpikeBlocks, 2.0);
  assert.equal(activeDash.wantsDash, false, 'Bot must not dash into active spikes');
  assert.equal(activeDash.moveX, 0, 'Bot should wait safely at edge while spikes are active');

  // Case B: Spikes are LOWERED at simTime = 0.5s (dormant phase [0 .. 1.5s]) and top is EMPTY
  // Bot at (20.3, 4.0, 0) with dash ready: MUST DASH onto spike trap!
  const loweredDash = computeAiMoveStep(20.3, 4.0, 0, 0, activeSpikeBlocks, 0.5);
  assert.equal(loweredDash.wantsDash, true, 'Bot should dash onto spike trap when spikes are lowered and top is empty');
  assert.ok(loweredDash.dashDirX < -0.8);
  const simLowered = computeDashEndPosition(
    20.3,
    0,
    loweredDash.dashDirX,
    loweredDash.dashDirZ,
    MOVEMENT_SPEC.dashDistance,
    4.0,
    activeSpikeBlocks,
  );
  const suppLowered = getSupportHeightAt(simLowered.endX, simLowered.endZ, 4.0, 0.05, activeSpikeBlocks);
  assert.equal(suppLowered.blockId, 'spikes_gap');

  // Case C: Spikes are LOWERED at simTime = 0.5s, but top is OBSTRUCTED by a mine
  const mineOverlay: ArenaBlock = {
    id: 'spike_mine',
    kind: 'mine_1x1',
    x: 15,
    z: 0,
    width: 1,
    depth: 1,
    height: 4.22,
    bottomY: 4,
    rotationDeg: 0,
    placedAtSec: 0,
  };
  const obstructedBlocks = makeSpikeSetup(mineOverlay);
  const obstructedDash = computeAiMoveStep(20.3, 4.0, 0, 0, obstructedBlocks, 0.5);
  assert.equal(obstructedDash.wantsDash, false, 'Bot must refuse dash onto spike trap when top is obstructed by mine');

  // Case D: Seamless touching bridge to spike_4x4 (base_right edge x=20, spike at x=18 edge x=20)
  const touchingSpikeBlocks: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'spikes_touching',
      kind: 'spike_4x4',
      x: 18,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  // Spikes lowered and top empty -> advance on foot without waiting
  const walkStep = computeAiMoveStep(20.8, 4.0, 0, 1.5, touchingSpikeBlocks, 0.5);
  assert.ok(walkStep.moveX < -0.5, 'Bot should advance on foot onto spike trap when spikes are lowered and top is empty');
  assert.equal(walkStep.wantsDash, false);
});

test('AI bots never dash mid-air and refuse dashing through diagonal/rotated fire_1x1 flame beams on both teams', () => {
  const bridgeCourse: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'b_r1',
      kind: 'flat_4x4',
      x: 15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'b_l1',
      kind: 'flat_4x4',
      x: -15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'mid_bomb',
      kind: 'bomb_4x6',
      x: 19.5,
      z: 0,
      width: 1,
      depth: 1,
      height: 5,
      bottomY: 4,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];

  // 1) Mid-air launcher peak (y=6.2), falling off edge (y=3.6), and past block edge (x=19.95, y=4.0): must NEVER dash!
  const midAirPeak = computeAiMoveStep(20.2, 6.2, 0, 0, bridgeCourse, 0.8);
  assert.equal(midAirPeak.wantsDash, false, 'Right bot must not dash mid-air at y=6.2');
  const midAirFall = computeAiMoveStep(20.2, 3.6, 0, 0, bridgeCourse, 0.8);
  assert.equal(midAirFall.wantsDash, false, 'Right bot must not dash while falling mid-air');
  const leftMidAir = computeAiMoveStepForTeam('left', -20.2, 6.0, 0, 0, bridgeCourse, 0.8);
  assert.equal(leftMidAir.wantsDash, false, 'Left bot must not dash mid-air at y=6.0');

  // 2) Active diagonal rotating fire_1x1 blocking dash lane across a gap (t=1.25s)
  // At t=1.25s, fire yaw is -PI/4 -> dir (-0.707, +0.707), shooting across (-X, +Z) and (+X, -Z).
  // Fire placed at (18, 4, 2) beams straight diagonally through (18, 0) & (19, 1) and across x=18!
  const fireGapBlocks: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'gap_deck_r',
      kind: 'flat_4x4',
      x: 15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'gap_deck_l',
      kind: 'flat_4x4',
      x: -15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'fire_wall_r',
      kind: 'fire_1x1',
      x: 18,
      z: 0,
      width: 1,
      depth: 1,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  // Check right team when fire beam at t=0 shoots along +/-Z across x=18 (blocking dash from x=20.2 to x=15.2)
  const rightFireDash = computeAiMoveStep(20.2, 4.0, 0, 0, fireGapBlocks, 0.0);
  if (rightFireDash.wantsDash) {
    // If it chose to dash, it must NOT dash straight through the fire beam at (18, 0)!
    assert.ok(Math.abs(rightFireDash.dashDirZ) > 0.25, 'Must not dash directly through active fire beam');
  }
  // Check left team at t=1.25s with mirrored fire at (-18, 0) beaming diagonally across (-18, 0):
  // Using a clean pedestal at (-18, -2) firing diagonally (+X, +Z) across (-16, 0) for Left bot
  const leftFireCourse: ArenaBlock[] = [
    ...ARENA_BLOCKS,
    {
      id: 'l_gap_deck',
      kind: 'flat_4x4',
      x: -15,
      z: 0,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
    {
      id: 'l_fire_diag',
      kind: 'fire_1x1',
      x: -18,
      z: -2,
      width: 1,
      depth: 1,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    },
  ];
  // At t=8.75s (7/8 of 10s), world yaw is +PI/4 -> dir (+0.707, +0.707), shooting through (-16, 0)!
  const leftFireStep = computeAiMoveStepForTeam('left', -20.2, 4.0, 0, 0, leftFireCourse, 8.75);
  assert.equal(leftFireStep.wantsDash, false, 'Left bot must refuse dash through active diagonal fire flame beam');
});








