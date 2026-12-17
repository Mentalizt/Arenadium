import {
  ARENA_BLOCKS,
  type ArenaBlock,
  BOT_SPEC,
  BUILDABLE_CATALOG,
  type BuildableBlockKind,
  type BotAgentState,
  type BotTargetInput,
  CROSSBOW_SPEC,
  ENEMY_SPEC,
  FRAGILE_SPEC,
  LAUNCHER_SPEC,
  MINE_SPEC,
  MOVEMENT_SPEC,
  type MovingBlockDynamicState,
  PLAYER_SPEC,
  TELEPORTER_SPEC,
  canPlaceBlock,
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
  distancePointToSegment2D,
  doesBoxIntersectBombBlast,
  getDirectionFromRotationDeg,
  getEffectiveBlockSize,
  getMoveSpeed,
  getSupportHeightAt,
  isGroundedForDash,
  isWaterFloorDeath,
  resolveBlockCollisions,
  shouldClearArenaForBlockLimit,
  stepBotAIAgents,
  stepMovingBlockDynamic,
  stepPlayerPosition,
} from './arenaPhysics.ts';
import {
  RL_DRAFT_ROLES,
  RL_DRAFT_STATES,
  type RlDeathStats,
  type RlDraftRole,
  type RlDraftState,
  type RlMoveState,
  type RlPlatformTactic,
  type RlPolicy,
  type RlTrainingState,
  type RlTrapTactic,
  clampFinite,
  cloneRlPolicy,
  sanitizeRlPolicy,
  selectPlatformTacticFromPolicy,
  selectTrapTacticFromPolicy,
  softmaxPairProb,
} from './rlPolicy.ts';
import {
  type AiMoveDecision,
  type DraftCardState,
  GOAL_CUBE_SPEC,
  SOLO_MATCH_SPEC,
  classifyDraftStateForTeam,
  computeAiMoveStepForTeam,
  didTouchGoalCube,
  generateDraftPool,
  getEastwardBridgeProgress,
  getWestwardBridgeProgress,
  pickAiDraftCardForTeam,
  planAiBlockPlacementForTeam,
} from './soloMatch.ts';

export const TRAINING_ROUND_DURATION_SEC = 10;
export const TRAINING_SQUAD_SIZE = 10;

export interface RlDraftTraceItem {
  state: RlDraftState;
  role: RlDraftRole;
  kind: BuildableBlockKind;
}

export interface RlPlacementTraceItem {
  kind: BuildableBlockKind;
  category: 'platform' | 'trap';
  tactic: RlPlatformTactic | RlTrapTactic;
}

export interface RlAgentEpisodeReport {
  team: 'champion' | 'challenger';
  agentIndex: number;
  maxProgress: number;
  deaths: number;
  dashes: number;
  goalReached: boolean;
  fastestGoalSec: number;
  agentReturn: number;
  moveTrace: Record<string, number>;
  policy: RlPolicy;
}

export interface RlEpisodeResult {
  winner: 'champion' | 'challenger' | 'draw';
  roundsPlayed: number;
  durationSec: number;
  championPickedKinds: BuildableBlockKind[];
  challengerPickedKinds: BuildableBlockKind[];
  championDraftTrace: RlDraftTraceItem[];
  challengerDraftTrace: RlDraftTraceItem[];
  championPlacementTrace: RlPlacementTraceItem[];
  challengerPlacementTrace: RlPlacementTraceItem[];
  championDeaths: Array<keyof RlDeathStats>;
  challengerDeaths: Array<keyof RlDeathStats>;
  championAvgProgress: number;
  challengerAvgProgress: number;
  championMaxProgress: number;
  challengerMaxProgress: number;
  championReturn: number;
  challengerReturn: number;
  agentReports: RlAgentEpisodeReport[];
  bestAgent: RlAgentEpisodeReport;
}

/**
 * Generates diverse per-bot policy variations inside a 10-bot squad:
 * Agent 0 runs pure policy; Agents 1..9 explore distinct tactical tradeoffs
 * (gap dashing, ice braking, hazard timing, sprinting) so Actor-Critic assigns
 * credit directly to the individual decisions that outperform squadmates.
 */
export function createSquadAgentPolicy(
  base: RlPolicy,
  agentIndex: number,
  squadSize: number = TRAINING_SQUAD_SIZE,
): RlPolicy {
  if (agentIndex <= 0 || squadSize <= 1) return base;
  const out = cloneRlPolicy(base);
  const spread = 0.22 + 0.35 * clampFinite(base.epsilon, 0, 1, 0.5);
  const phase = (agentIndex / Math.max(1, squadSize - 1)) * Math.PI * 2;

  const dashShift = Math.sin(phase) * spread;
  const iceShift = Math.cos(phase) * spread;
  const waitShift = Math.sin(phase * 2 + 0.6) * spread;
  const sprintShift = Math.cos(phase * 2 - 0.5) * spread;

  out.moveLogits.gap_edge.dash_across = clampFinite(
    out.moveLogits.gap_edge.dash_across + dashShift,
    -3.0,
    3.0,
    0,
  );
  out.moveLogits.ice_surface.control_brake = clampFinite(
    out.moveLogits.ice_surface.control_brake + iceShift,
    -3.0,
    3.0,
    0,
  );
  out.moveLogits.timed_hazard.wait_window = clampFinite(
    out.moveLogits.timed_hazard.wait_window + waitShift,
    -3.0,
    3.0,
    0,
  );
  out.moveLogits.open_bridge.sprint = clampFinite(
    out.moveLogits.open_bridge.sprint + sprintShift,
    -3.0,
    3.0,
    0,
  );

  const epsOffset = agentIndex <= 2 ? -0.1 : agentIndex >= 7 ? 0.08 : 0;
  out.epsilon = Number(
    clampFinite(base.epsilon + epsOffset, 0.0, 1.0, base.epsilon).toFixed(3),
  );
  return out;
}

interface SimBotActor {
  team: 'left' | 'right';
  index: number;
  x: number;
  y: number;
  z: number;
  spawnZ: number;
  vx: number;
  vy: number;
  vz: number;
  lastMoveVx: number;
  lastMoveVz: number;
  wasOnIce: boolean;
  launchVx: number;
  launchVz: number;
  launchGravity: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirZ: number;
  dashStartX: number;
  dashStartZ: number;
  dashTargetX: number;
  dashTargetZ: number;
  preX: number;
  preY: number;
  preZ: number;
  preSupportBlockId: string | null;
  wasDashing: boolean;
  portalCooldown: number;
  deathsThisRound: number;
  respawnTimer: number;
  stuckTimer: number;
  lastProgressX: number;
  maxProgress: number;
  dashCount: number;
  aiTimer: number;
  lastDecision: AiMoveDecision | null;
}

function createSimActor(
  team: 'left' | 'right',
  index: number,
  total: number,
): SimBotActor {
  const spawn = team === 'left' ? PLAYER_SPEC : ENEMY_SPEC;
  const spawnZ =
    total > 1 ? -1.35 + (index / (total - 1)) * 2.7 : spawn.spawnZ;
  return {
    team,
    index,
    x: spawn.spawnX,
    y: spawn.spawnY,
    z: spawnZ,
    spawnZ,
    vx: 0,
    vy: 0,
    vz: 0,
    lastMoveVx: 0,
    lastMoveVz: 0,
    wasOnIce: false,
    launchVx: 0,
    launchVz: 0,
    launchGravity: 26,
    dashTimer: 0,
    dashCooldown: 0,
    dashDirX: team === 'left' ? 1 : -1,
    dashDirZ: 0,
    dashStartX: spawn.spawnX,
    dashStartZ: spawnZ,
    dashTargetX: spawn.spawnX,
    dashTargetZ: spawnZ,
    preX: spawn.spawnX,
    preY: spawn.spawnY,
    preZ: spawnZ,
    preSupportBlockId: null,
    wasDashing: false,
    portalCooldown: 0,
    deathsThisRound: 0,
    respawnTimer: 0,
    stuckTimer: 0,
    lastProgressX: spawn.spawnX,
    maxProgress: 0,
    dashCount: 0,
    aiTimer: 0,
    lastDecision: null,
  };
}

function resetSimActor(actor: SimBotActor, respawnDelay: number): void {
  const spawn = actor.team === 'left' ? PLAYER_SPEC : ENEMY_SPEC;
  actor.x = spawn.spawnX;
  actor.y = spawn.spawnY;
  actor.z = actor.spawnZ;
  actor.vx = 0;
  actor.vy = 0;
  actor.vz = 0;
  actor.lastMoveVx = 0;
  actor.lastMoveVz = 0;
  actor.wasOnIce = false;
  actor.launchVx = 0;
  actor.launchVz = 0;
  actor.launchGravity = 26;
  actor.dashTimer = 0;
  actor.dashCooldown = 0;
  actor.dashStartX = spawn.spawnX;
  actor.dashStartZ = actor.spawnZ;
  actor.dashTargetX = spawn.spawnX;
  actor.dashTargetZ = actor.spawnZ;
  actor.preX = spawn.spawnX;
  actor.preY = spawn.spawnY;
  actor.preZ = actor.spawnZ;
  actor.preSupportBlockId = null;
  actor.wasDashing = false;
  actor.portalCooldown = 0;
  actor.respawnTimer = respawnDelay;
  actor.stuckTimer = 0;
  actor.lastProgressX = spawn.spawnX;
  actor.aiTimer = 0;
  actor.lastDecision = null;
}

function classifyDraftRole(
  kind: BuildableBlockKind,
  alreadyHasPlatform: boolean,
): RlDraftRole {
  if (kind === 'bomb_4x6') return 'pick_bomb';
  const entry = BUILDABLE_CATALOG.find((c) => c.kind === kind);
  if (entry?.category === 'platform') {
    return alreadyHasPlatform ? 'pick2_bridge' : 'pick1_bridge';
  }
  return alreadyHasPlatform ? 'pick2_trap' : 'pick1_utility';
}

export function runRlSelfPlayEpisode(
  championPolicy: RlPolicy,
  challengerPolicy: RlPolicy,
  rng: () => number = Math.random,
): RlEpisodeResult {
  let arenaBlocks: ArenaBlock[] = ARENA_BLOCKS.map((b) => ({ ...b }));
  const championPickedKinds: BuildableBlockKind[] = [];
  const challengerPickedKinds: BuildableBlockKind[] = [];
  const championDraftTrace: RlDraftTraceItem[] = [];
  const challengerDraftTrace: RlDraftTraceItem[] = [];
  const championPlacementTrace: RlPlacementTraceItem[] = [];
  const challengerPlacementTrace: RlPlacementTraceItem[] = [];
  const championDeaths: Array<keyof RlDeathStats> = [];
  const challengerDeaths: Array<keyof RlDeathStats> = [];

  const leftCohort = Array.from({ length: TRAINING_SQUAD_SIZE }, (_, i) =>
    createSquadAgentPolicy(championPolicy, i, TRAINING_SQUAD_SIZE),
  );
  const rightCohort = Array.from({ length: TRAINING_SQUAD_SIZE }, (_, i) =>
    createSquadAgentPolicy(challengerPolicy, i, TRAINING_SQUAD_SIZE),
  );

  const leftAccum = Array.from({ length: TRAINING_SQUAD_SIZE }, (_, i) => ({
    maxProgress: 0,
    deaths: 0,
    dashes: 0,
    goalReached: false,
    fastestGoalSec: TRAINING_ROUND_DURATION_SEC,
    moveTrace: {} as Record<string, number>,
    policy: leftCohort[i],
  }));
  const rightAccum = Array.from({ length: TRAINING_SQUAD_SIZE }, (_, i) => ({
    maxProgress: 0,
    deaths: 0,
    dashes: 0,
    goalReached: false,
    fastestGoalSec: TRAINING_ROUND_DURATION_SEC,
    moveTrace: {} as Record<string, number>,
    policy: rightCohort[i],
  }));

  const maxRounds = 4;
  const maxDeaths = 3;
  const dt = 0.05; // 20 Hz deterministic simulation tick
  let simTime = 0;
  let totalMoveDuration = 0;
  const winnerBox: { team: 'champion' | 'challenger' | 'draw' } = { team: 'draw' };
  let roundsPlayed = 0;

  for (let round = 1; round <= maxRounds; round++) {
    roundsPlayed = round;
    if (shouldClearArenaForBlockLimit(arenaBlocks)) {
      arenaBlocks = ARENA_BLOCKS.map((b) => ({ ...b }));
    }

    // 1) Draft Phase (2 picks each, alternating starter)
    const draftPool: DraftCardState[] = generateDraftPool(rng).map((entry) => ({
      entry,
      pickedBy: null,
    }));
    const leftRoundPicks: BuildableBlockKind[] = [];
    const rightRoundPicks: BuildableBlockKind[] = [];
    let actorTurn: 'player' | 'ai' = round % 2 === 1 ? 'player' : 'ai';

    for (let step = 0; step < SOLO_MATCH_SPEC.picksPerPlayer * 2; step++) {
      const isLeft = actorTurn === 'player';
      const team = isLeft ? 'left' : 'right';
      const policy = isLeft ? championPolicy : challengerPolicy;
      const pickedSoFar = isLeft ? leftRoundPicks : rightRoundPicks;
      const draftState = classifyDraftStateForTeam(team, arenaBlocks);

      const idx = pickAiDraftCardForTeam(
        team,
        draftPool,
        arenaBlocks,
        pickedSoFar,
        rng,
        policy,
      );
      if (idx < 0 || draftPool[idx]?.pickedBy !== null) break;

      const chosenKind = draftPool[idx].entry.kind;
      const alreadyPlat = pickedSoFar.some(
        (k) => BUILDABLE_CATALOG.find((c) => c.kind === k)?.category === 'platform',
      );
      const role = classifyDraftRole(chosenKind, alreadyPlat);

      draftPool[idx].pickedBy = actorTurn;
      pickedSoFar.push(chosenKind);
      if (isLeft) {
        championPickedKinds.push(chosenKind);
        championDraftTrace.push({ state: draftState, role, kind: chosenKind });
      } else {
        challengerPickedKinds.push(chosenKind);
        challengerDraftTrace.push({ state: draftState, role, kind: chosenKind });
      }
      actorTurn = isLeft ? 'ai' : 'player';
    }

    // 2) Placement Phase using learned Placement Tactics
    const placeForTeam = (
      team: 'left' | 'right',
      kinds: BuildableBlockKind[],
      policy: RlPolicy,
      traceOut: RlPlacementTraceItem[],
    ) => {
      for (const kind of kinds) {
        const entry = BUILDABLE_CATALOG.find((c) => c.kind === kind);
        if (!entry) continue;
        const isPlat = entry.category === 'platform';
        const tactic = isPlat
          ? selectPlatformTacticFromPolicy(policy, false, rng)
          : selectTrapTacticFromPolicy(policy, rng);

        const plan = planAiBlockPlacementForTeam(
          team,
          kind,
          arenaBlocks,
          rng,
          policy,
          tactic,
        );
        if (!plan) continue;
        const eff = getEffectiveBlockSize(kind, plan.rotationDeg);
        if (
          !canPlaceBlock(
            plan.x,
            plan.z,
            eff.width,
            eff.depth,
            arenaBlocks,
            kind,
            plan.rotationDeg,
            eff.bottomY,
            eff.height,
          )
        ) {
          continue;
        }

        if (kind === 'bomb_4x6') {
          arenaBlocks = arenaBlocks.filter(
            (b) =>
              b.kind === 'base_left' ||
              b.kind === 'base_right' ||
              !doesBoxIntersectBombBlast(b, plan.x, plan.z),
          );
          continue;
        }

        traceOut.push({
          kind,
          category: isPlat ? 'platform' : 'trap',
          tactic,
        });

        arenaBlocks.push({
          id: `rl_${round}_${team}_${kind}_${arenaBlocks.length}`,
          kind,
          x: plan.x,
          z: plan.z,
          width: eff.width,
          depth: eff.depth,
          height: eff.height,
          bottomY: eff.bottomY,
          rotationDeg: plan.rotationDeg,
          placedAtSec: simTime,
          anchorX: plan.x,
          anchorZ: plan.z,
        });
      }
    };

    if (round % 2 === 1) {
      placeForTeam('left', leftRoundPicks, championPolicy, championPlacementTrace);
      placeForTeam('right', rightRoundPicks, challengerPolicy, challengerPlacementTrace);
    } else {
      placeForTeam('right', rightRoundPicks, challengerPolicy, challengerPlacementTrace);
      placeForTeam('left', leftRoundPicks, championPolicy, championPlacementTrace);
    }

    // 3) 10-Second Movement & Survival Phase (10 Red vs 10 Blue bots)
    for (const b of arenaBlocks) {
      b.placedAtSec = simTime;
      if (b.kind === 'moving_2x2' || b.kind === 'bot_16x24') {
        b.x = b.anchorX ?? b.x;
        b.z = b.anchorZ ?? b.z;
      }
    }
    const roundRestorables: ArenaBlock[] = [];
    const leftActors = Array.from({ length: TRAINING_SQUAD_SIZE }, (_, i) =>
      createSimActor('left', i, TRAINING_SQUAD_SIZE),
    );
    const rightActors = Array.from({ length: TRAINING_SQUAD_SIZE }, (_, i) =>
      createSimActor('right', i, TRAINING_SQUAD_SIZE),
    );
    const allActors = [...leftActors, ...rightActors];
    const movingStates = new Map<string, MovingBlockDynamicState>();
    const fragileTimers = new Map<string, number>();
    const launcherLastShotIdx = new Map<string, number>();
    const crossbowLastShotIdx = new Map<string, number>();
    const guardBots = new Map<string, BotAgentState>();
    for (const b of arenaBlocks) {
      if (b.kind === 'bot_16x24') {
        guardBots.set(b.id, {
          id: b.id,
          x: b.x,
          y: 4,
          z: b.z,
          dirX: 1,
          dirZ: 0,
          spawnX: b.anchorX ?? b.x,
          spawnY: 4,
          spawnZ: b.anchorZ ?? b.z,
        });
      }
    }
    const arrows: Array<{
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
      dist: number;
    }> = [];
    let roundElapsed = 0;
    const roundStartTime = simTime;

    const killSimActor = (
      actor: SimBotActor,
      reason: keyof RlDeathStats,
    ) => {
      const acc =
        actor.team === 'left' ? leftAccum[actor.index] : rightAccum[actor.index];
      if (actor.team === 'left') championDeaths.push(reason);
      else challengerDeaths.push(reason);
      actor.deathsThisRound += 1;
      acc.deaths += 1;
      resetSimActor(actor, 1.0);
    };

    while (roundElapsed < TRAINING_ROUND_DURATION_SEC && winnerBox.team === 'draw') {
      roundElapsed += dt;
      simTime += dt;

      // Tick respawn timers & capture pre-step snapshots BEFORE moving platforms shift
      for (const actor of allActors) {
        if (actor.deathsThisRound >= maxDeaths) continue;
        if (actor.respawnTimer > 0) {
          actor.respawnTimer = Math.max(0, actor.respawnTimer - dt);
          continue;
        }
        actor.dashCooldown = Math.max(0, actor.dashCooldown - dt);
        actor.portalCooldown = Math.max(0, actor.portalCooldown - dt);
        actor.preX = actor.x;
        actor.preY = actor.y;
        actor.preZ = actor.z;
        actor.wasDashing = actor.dashTimer > 0;
        actor.preSupportBlockId = getSupportHeightAt(
          actor.x,
          actor.z,
          actor.y,
          PLAYER_SPEC.radiusUnits,
          arenaBlocks,
        ).blockId;
      }

      // Update placed world blocks (moving_2x2, launcher_4x4, fragile_4x4, crossbow_1x1, guard bots, mines)
      const brokenFragileIds = new Set<string>();
      const triggeredMineIds = new Set<string>();

      for (const b of arenaBlocks) {
        const elapsed = Math.max(0, simTime - b.placedAtSec);
        if (b.kind === 'moving_2x2') {
          const prevX = b.x;
          const prevZ = b.z;
          const st: MovingBlockDynamicState = movingStates.get(b.id) ?? {
            distanceTraveled: 0,
            forward: true,
          };
          const nextSt = stepMovingBlockDynamic(
            b,
            b.anchorX ?? b.x,
            b.anchorZ ?? b.z,
            st,
            arenaBlocks,
            dt,
          );
          movingStates.set(b.id, {
            distanceTraveled: nextSt.distanceTraveled,
            forward: nextSt.forward,
          });
          b.x = nextSt.x;
          b.z = nextSt.z;
          const dxB = nextSt.x - prevX;
          const dzB = nextSt.z - prevZ;
          if (dxB !== 0 || dzB !== 0) {
            for (const actor of allActors) {
              if (actor.deathsThisRound >= maxDeaths || actor.respawnTimer > 0) continue;
              if (actor.preSupportBlockId === b.id) {
                const carried = stepPlayerPosition(
                  actor.x,
                  actor.z,
                  dxB,
                  dzB,
                  PLAYER_SPEC.radiusUnits,
                  actor.y,
                  arenaBlocks,
                );
                actor.x = carried.x;
                actor.z = carried.z;
              }
            }
            for (const guardBlock of arenaBlocks) {
              if (guardBlock.kind !== 'bot_16x24') continue;
              const gb = guardBots.get(guardBlock.id);
              if (!gb) continue;
              if (
                Math.abs(gb.y - b.height) < 0.25 &&
                Math.abs(gb.x - prevX) <= b.width / 2 + 0.08 &&
                Math.abs(gb.z - prevZ) <= b.depth / 2 + 0.08
              ) {
                gb.x += dxB;
                gb.z += dzB;
                gb.spawnX += dxB;
                gb.spawnZ += dzB;
                guardBlock.x = gb.x;
                guardBlock.z = gb.z;
              }
            }
          }
        } else if (b.kind === 'launcher_4x4') {
          const launchIdx = Math.floor(elapsed / LAUNCHER_SPEC.periodSec);
          const prevIdx = launcherLastShotIdx.get(b.id) ?? 0;
          if (launchIdx > prevIdx) {
            launcherLastShotIdx.set(b.id, launchIdx);
            const shot = computeLauncherShotVelocity(b.rotationDeg);
            for (const actor of allActors) {
              if (actor.deathsThisRound >= maxDeaths || actor.respawnTimer > 0) continue;
              if (actor.preSupportBlockId === b.id) {
                actor.vy = shot.vy;
                actor.launchVx = shot.vx;
                actor.launchVz = shot.vz;
                actor.launchGravity = LAUNCHER_SPEC.gravity;
                actor.y = b.height + 0.06;
                actor.dashTimer = 0;
              }
            }
          }
        } else if (b.kind === 'fragile_4x4') {
          const standing = allActors.some(
            (a) =>
              a.deathsThisRound < maxDeaths &&
              a.respawnTimer <= 0 &&
              a.preSupportBlockId === b.id,
          );
          if (standing) {
            const nextFragTime = (fragileTimers.get(b.id) ?? 0) + dt;
            fragileTimers.set(b.id, nextFragTime);
            if (nextFragTime >= FRAGILE_SPEC.breakSec) {
              brokenFragileIds.add(b.id);
            }
          }
        } else if (b.kind === 'crossbow_1x1') {
          const shotIdx =
            elapsed >= CROSSBOW_SPEC.firstShotOffsetSec
              ? Math.floor(
                  (elapsed - CROSSBOW_SPEC.firstShotOffsetSec) /
                    CROSSBOW_SPEC.firePeriodSec,
                ) + 1
              : 0;
          const prevShot = crossbowLastShotIdx.get(b.id) ?? 0;
          if (shotIdx > prevShot) {
            crossbowLastShotIdx.set(b.id, shotIdx);
            const dir = getDirectionFromRotationDeg(b.rotationDeg);
            arrows.push({
              x: b.x + dir.x * 0.52,
              y: CROSSBOW_SPEC.arrowY,
              z: b.z + dir.z * 0.52,
              dirX: dir.x,
              dirZ: dir.z,
              dist: 0,
            });
          }
        } else if (b.kind === 'mine_1x1' && elapsed >= MINE_SPEC.armDelaySec) {
          const triggered = allActors.some(
            (a) =>
              a.deathsThisRound < maxDeaths &&
              a.respawnTimer <= 0 &&
              Math.abs(a.y - 4.0) <= 0.85 &&
              Math.hypot(a.x - b.x, a.z - b.z) <= MINE_SPEC.triggerRadius,
          );
          if (triggered) {
            triggeredMineIds.add(b.id);
            for (const actor of allActors) {
              if (
                actor.deathsThisRound < maxDeaths &&
                actor.respawnTimer <= 0 &&
                Math.abs(actor.y - 4.0) <= 1.2 &&
                Math.hypot(actor.x - b.x, actor.z - b.z) <= MINE_SPEC.blastRadius
              ) {
                killSimActor(actor, 'mine');
              }
            }
          }
        }
      }

      if (brokenFragileIds.size > 0 || triggeredMineIds.size > 0) {
        arenaBlocks = arenaBlocks.filter((b) => {
          if (brokenFragileIds.has(b.id) || triggeredMineIds.has(b.id)) {
            roundRestorables.push({ ...b });
            return false;
          }
          return true;
        });
      }

      // Guard bots chase & push all alive AI actors + enforce cylinder separation
      if (guardBots.size > 0) {
        const botTargets: BotTargetInput[] = [];
        const actorById = new Map<string, SimBotActor>();
        for (const actor of allActors) {
          if (actor.deathsThisRound >= maxDeaths || actor.respawnTimer > 0) continue;
          const id = `${actor.team}_${actor.index}`;
          actorById.set(id, actor);
          botTargets.push({ id, x: actor.x, y: actor.y, z: actor.z });
        }
        const minSep = BOT_SPEC.radiusUnits + PLAYER_SPEC.radiusUnits;
        for (const b of arenaBlocks) {
          if (b.kind !== 'bot_16x24') continue;
          const gb = guardBots.get(b.id);
          if (!gb) continue;
          const botStep = stepBotAIAgents(gb, botTargets, arenaBlocks, dt);
          b.x = gb.x;
          b.z = gb.z;
          for (const push of botStep.pushes) {
            if (push.pushVx === 0 && push.pushVz === 0) continue;
            const target = actorById.get(push.id);
            if (target && target.dashTimer <= 0) {
              const pushed = stepPlayerPosition(
                target.x,
                target.z,
                push.pushVx * dt,
                push.pushVz * dt,
                PLAYER_SPEC.radiusUnits,
                target.y,
                arenaBlocks,
              );
              target.x = pushed.x;
              target.z = pushed.z;
            }
          }
          for (const target of actorById.values()) {
            if (Math.abs(target.y - gb.y) < 1.1) {
              const dxB = target.x - gb.x;
              const dzB = target.z - gb.z;
              const distB = Math.hypot(dxB, dzB);
              if (distB < minSep) {
                const nxB = distB > 1e-4 ? dxB / distB : gb.dirX;
                const nzB = distB > 1e-4 ? dzB / distB : gb.dirZ;
                const sepRes = stepPlayerPosition(
                  target.x,
                  target.z,
                  nxB * (minSep - distB),
                  nzB * (minSep - distB),
                  PLAYER_SPEC.radiusUnits,
                  target.y,
                  arenaBlocks,
                );
                target.x = sepRes.x;
                target.z = sepRes.z;
              }
            }
          }
        }
      }

      const activePortals = arenaBlocks.filter((b) => b.kind === 'teleporter_1x1');
      const hasNearbyDynamicHazardGlobal = (ax: number, az: number) =>
        arenaBlocks.some(
          (b) =>
            (b.kind === 'fire_1x1' ||
              b.kind === 'spinner_4x4' ||
              b.kind === 'spike_4x4' ||
              b.kind === 'bomb_4x6' ||
              b.kind === 'bot_16x24') &&
            Math.hypot(b.x - ax, b.z - az) < 7.5,
        );

      const stepSquadActor = (bot: SimBotActor) => {
        if (bot.deathsThisRound >= maxDeaths || bot.respawnTimer > 0) return;
        const isLeft = bot.team === 'left';
        const acc = isLeft ? leftAccum[bot.index] : rightAccum[bot.index];

        if (bot.dashTimer > 0) {
          bot.dashTimer = Math.max(0, bot.dashTimer - dt);
          const t = 1 - bot.dashTimer / MOVEMENT_SPEC.dashDuration;
          const eased = 1 - Math.pow(1 - t, 3);
          const targetX = bot.dashStartX + (bot.dashTargetX - bot.dashStartX) * Math.min(1, eased);
          const targetZ = bot.dashStartZ + (bot.dashTargetZ - bot.dashStartZ) * Math.min(1, eased);
          const dRes = stepPlayerPosition(
            bot.x,
            bot.z,
            targetX - bot.x,
            targetZ - bot.z,
            PLAYER_SPEC.radiusUnits,
            bot.y,
            arenaBlocks,
          );
          bot.x = dRes.x;
          bot.z = dRes.z;
          if (bot.dashTimer <= 0) bot.aiTimer = 0;
        } else {
          bot.aiTimer -= dt;
          const hasNearbyArrow =
            arrows.length > 0 &&
            arrows.some(
              (arr) => Math.abs(arr.x - bot.x) < 8.5 && Math.abs(arr.z - bot.z) < 2.5,
            );
          if (
            !bot.lastDecision ||
            bot.aiTimer <= 0 ||
            hasNearbyArrow ||
            (bot.aiTimer <= 0.05 && hasNearbyDynamicHazardGlobal(bot.x, bot.z)) ||
            bot.lastDecision.wantsDash
          ) {
            bot.lastDecision = computeAiMoveStepForTeam(
              bot.team,
              bot.x,
              bot.y,
              bot.z,
              bot.dashCooldown,
              arenaBlocks,
              simTime,
              arrows,
              bot.vx,
              bot.vz,
              acc.policy,
              rng,
              acc.moveTrace,
            );
            bot.aiTimer = 0.15;
          }
          const dec = bot.lastDecision;
          if (
            dec.wantsDash &&
            bot.dashCooldown <= 0 &&
            isGroundedForDash(
              bot.x,
              bot.y,
              bot.z,
              PLAYER_SPEC.radiusUnits,
              arenaBlocks,
              bot.vy,
            )
          ) {
            const dEnd = computeDashEndPosition(
              bot.x,
              bot.z,
              dec.dashDirX,
              dec.dashDirZ,
              MOVEMENT_SPEC.dashDistance,
              bot.y,
              arenaBlocks,
            );
            bot.dashStartX = bot.x;
            bot.dashStartZ = bot.z;
            bot.dashTargetX = dEnd.endX;
            bot.dashTargetZ = dEnd.endZ;
            bot.dashTimer = MOVEMENT_SPEC.dashDuration;
            bot.dashCooldown = MOVEMENT_SPEC.dashCooldown;
            bot.dashCount += 1;
            acc.dashes += 1;
            bot.vy = 0;
            bot.launchVx = 0;
            bot.launchVz = 0;
            bot.launchGravity = 26;
            const dashCarry = getMoveSpeed(true, 'ice_4x4');
            bot.vx = 0;
            bot.vz = 0;
            bot.lastMoveVx = dec.dashDirX * dashCarry;
            bot.lastMoveVz = dec.dashDirZ * dashCarry;
            bot.wasOnIce = false;
          } else {
            const supUnder = getSupportHeightAt(
              bot.x,
              bot.z,
              bot.y,
              PLAYER_SPEC.radiusUnits,
              arenaBlocks,
            );
            const surfaceKind =
              bot.y <= supUnder.height + 0.08 ? supUnder.blockKind : null;
            const eMag = Math.hypot(dec.moveX, dec.moveZ);
            let stepDx = 0;
            let stepDz = 0;

            if (surfaceKind === 'ice_4x4') {
              if (!bot.wasOnIce) {
                bot.vx = bot.lastMoveVx;
                bot.vz = bot.lastMoveVz;
              }
              const targetIceSpeed = getMoveSpeed(dec.sprint, 'ice_4x4');
              const iceStep = computeIceVelocityStep(
                bot.vx,
                bot.vz,
                eMag > 0.05 ? dec.moveX : 0,
                eMag > 0.05 ? dec.moveZ : 0,
                targetIceSpeed,
                dt,
              );
              bot.vx = iceStep.vx;
              bot.vz = iceStep.vz;
              bot.lastMoveVx = bot.vx;
              bot.lastMoveVz = bot.vz;
              bot.wasOnIce = true;
              stepDx = bot.vx * dt;
              stepDz = bot.vz * dt;
            } else {
              bot.wasOnIce = false;
              bot.vx = 0;
              bot.vz = 0;
              if (eMag > 0.05) {
                const moveSpeed = getMoveSpeed(dec.sprint, surfaceKind);
                stepDx = dec.moveX * moveSpeed * dt;
                stepDz = dec.moveZ * moveSpeed * dt;
                bot.lastMoveVx = dec.moveX * moveSpeed;
                bot.lastMoveVz = dec.moveZ * moveSpeed;
              } else {
                bot.lastMoveVx = 0;
                bot.lastMoveVz = 0;
              }
            }

            if (Math.hypot(stepDx, stepDz) > 1e-5) {
              const stepRes = stepPlayerPosition(
                bot.x,
                bot.z,
                stepDx,
                stepDz,
                PLAYER_SPEC.radiusUnits,
                bot.y,
                arenaBlocks,
              );
              bot.x = stepRes.x;
              bot.z = stepRes.z;
              if (stepRes.hitBarrier && stepRes.hitEdge && surfaceKind === 'ice_4x4') {
                if (stepRes.hitEdge === 'left' || stepRes.hitEdge === 'right') bot.vx = 0;
                if (stepRes.hitEdge === 'top' || stepRes.hitEdge === 'bottom') bot.vz = 0;
              }
            }

            // Apply fan, blackhole & launcher horizontal flight
            const fanVel = computeFanWindVelocity(
              bot.x,
              bot.y,
              bot.z,
              PLAYER_SPEC.radiusUnits,
              arenaBlocks,
            );
            const bhVel = computeBlackHolePullVelocity(bot.x, bot.y, bot.z, arenaBlocks);
            const extVx = fanVel.vx + bhVel.vx + bot.launchVx;
            const extVz = fanVel.vz + bhVel.vz + bot.launchVz;
            if (Math.hypot(extVx, extVz) > 0.01) {
              const extRes = stepPlayerPosition(
                bot.x,
                bot.z,
                extVx * dt,
                extVz * dt,
                PLAYER_SPEC.radiusUnits,
                bot.y,
                arenaBlocks,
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

        // Bidirectional Teleporter pairs [0<->1], [2<->3]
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
              Math.hypot(bot.x - src.x, bot.z - src.z) <=
              TELEPORTER_SPEC.triggerRadius
            ) {
              bot.x = dst.x;
              bot.y = 4.0;
              bot.z = dst.z;
              bot.vy = 0;
              bot.launchVx = 0;
              bot.launchVz = 0;
              bot.dashTimer = 0;
              bot.portalCooldown = TELEPORTER_SPEC.cooldownSec;
              break;
            }
          }
        }

        // Support / Gravity / Ledge Slip / Falling wall collisions
        if (bot.dashTimer > 0) {
          bot.vy = 0;
        } else {
          const sup = getSupportHeightAt(
            bot.x,
            bot.z,
            bot.y,
            PLAYER_SPEC.radiusUnits,
            arenaBlocks,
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
                  arenaBlocks,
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
                arenaBlocks,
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
      };

      for (let i = 0; i < TRAINING_SQUAD_SIZE; i++) {
        stepSquadActor(leftActors[i]);
        stepSquadActor(rightActors[i]);
      }

      // Advance arrows with swept player collision + arrow consumption
      for (let i = arrows.length - 1; i >= 0; i--) {
        const arr = arrows[i];
        const stepLen = CROSSBOW_SPEC.arrowSpeed * dt;
        const wallHit = computeSegmentWallHitDistance(
          arr.x,
          arr.z,
          arr.dirX,
          arr.dirZ,
          stepLen + 0.3,
          arenaBlocks,
          arr.y,
          0.05,
        );
        const barHit = computeBarrierHitDistance(
          arr.x,
          arr.z,
          arr.dirX,
          arr.dirZ,
          stepLen + 0.15,
        );
        let stopDist: number | null = wallHit;
        if (barHit !== null && (stopDist === null || barHit.dist < stopDist)) {
          stopDist = barHit.dist;
        }
        const travelCap = stopDist !== null ? Math.min(stepLen, stopDist) : stepLen;
        const nextX = arr.x + arr.dirX * travelCap;
        const nextZ = arr.z + arr.dirZ * travelCap;
        const hitRadius = PLAYER_SPEC.radiusUnits + CROSSBOW_SPEC.arrowRadius;

        let consumedByHit = false;
        for (const actor of allActors) {
          if (actor.deathsThisRound >= maxDeaths || actor.respawnTimer > 0) continue;
          const actorInY =
            actor.y <= arr.y + 0.25 &&
            actor.y + PLAYER_SPEC.heightUnits >= arr.y - 0.25;
          if (
            actorInY &&
            distancePointToSegment2D(actor.x, actor.z, arr.x, arr.z, nextX, nextZ) <=
              hitRadius
          ) {
            killSimActor(actor, 'crossbow');
            consumedByHit = true;
            break;
          }
        }
        if (consumedByHit || stopDist !== null || arr.dist >= 38) {
          arrows.splice(i, 1);
        } else {
          arr.x = nextX;
          arr.z = nextZ;
          arr.dist += travelCap;
        }
      }

      // Swept hazard, water floor, progress & goal check for all alive actors
      for (const actor of allActors) {
        if (actor.deathsThisRound >= maxDeaths || actor.respawnTimer > 0) continue;
        const isLeft = actor.team === 'left';
        const acc = isLeft ? leftAccum[actor.index] : rightAccum[actor.index];

        if (isWaterFloorDeath(actor.y)) {
          killSimActor(actor, 'water');
          continue;
        }

        const haz = checkSweptHazardHit(
          actor.preX,
          actor.preY,
          actor.preZ,
          actor.x,
          actor.y,
          actor.z,
          PLAYER_SPEC.radiusUnits,
          arenaBlocks,
          simTime,
          actor.wasDashing || actor.dashTimer > 0,
        );
        if (haz.killed && haz.reason) {
          killSimActor(actor, haz.reason);
          continue;
        }

        const forwardMeters = isLeft
          ? Math.max(0, actor.x - PLAYER_SPEC.spawnX)
          : Math.max(0, ENEMY_SPEC.spawnX - actor.x);
        if (forwardMeters > actor.maxProgress) actor.maxProgress = forwardMeters;
        if (forwardMeters > acc.maxProgress) acc.maxProgress = forwardMeters;

        const targetGoal = isLeft ? GOAL_CUBE_SPEC.right : GOAL_CUBE_SPEC.left;
        if (
          didTouchGoalCube(
            actor.x,
            actor.y,
            actor.z,
            PLAYER_SPEC.radiusUnits,
            PLAYER_SPEC.heightUnits,
            targetGoal,
          )
        ) {
          acc.goalReached = true;
          acc.fastestGoalSec = Math.min(acc.fastestGoalSec, roundElapsed);
          winnerBox.team = isLeft ? 'champion' : 'challenger';
          break;
        }

        if (Math.abs(actor.x - actor.lastProgressX) > 0.35) {
          actor.lastProgressX = actor.x;
          actor.stuckTimer = 0;
        } else {
          actor.stuckTimer += dt;
        }
      }

      if (winnerBox.team !== 'draw') break;

      const leftIdle = leftActors.every(
        (a) => a.deathsThisRound >= maxDeaths || a.stuckTimer >= 3.2,
      );
      const rightIdle = rightActors.every(
        (a) => a.deathsThisRound >= maxDeaths || a.stuckTimer >= 3.2,
      );
      if (leftIdle && rightIdle) break;
    }

    if (roundRestorables.length > 0) {
      arenaBlocks.push(...roundRestorables);
    }
    totalMoveDuration += simTime - roundStartTime;
    if (winnerBox.team !== 'draw') break;
  }

  const leftTrapKills = challengerDeaths.filter((d) => d !== 'water').length / TRAINING_SQUAD_SIZE;
  const rightTrapKills = championDeaths.filter((d) => d !== 'water').length / TRAINING_SQUAD_SIZE;

  const computeAgentReturn = (
    acc: (typeof leftAccum)[number],
    teamWon: boolean,
    teamLost: boolean,
    trapKillsPerBot: number,
  ): number => {
    const winBonus = acc.goalReached
      ? 3.4 + Math.max(0, 1.0 - acc.fastestGoalSec * 0.08)
      : teamWon
        ? 1.5
        : teamLost
          ? -0.35
          : -0.15;
    const progressBonus = acc.maxProgress * 0.11; // ~4.84 for full 44m crossing
    const deathPenalty = acc.deaths * 0.48;
    const trapBonus = Math.min(1.4, trapKillsPerBot * 0.35);
    return Number(
      clampFinite(
        winBonus + progressBonus + trapBonus - deathPenalty,
        -6,
        10,
        0,
      ).toFixed(3),
    );
  };

  const finalWinner = winnerBox.team;
  const agentReports: RlAgentEpisodeReport[] = [];
  for (let i = 0; i < TRAINING_SQUAD_SIZE; i++) {
    const lAcc = leftAccum[i];
    agentReports.push({
      team: 'champion',
      agentIndex: i,
      maxProgress: Number(lAcc.maxProgress.toFixed(2)),
      deaths: lAcc.deaths,
      dashes: lAcc.dashes,
      goalReached: lAcc.goalReached,
      fastestGoalSec: lAcc.fastestGoalSec,
      agentReturn: computeAgentReturn(
        lAcc,
        finalWinner === 'champion',
        finalWinner === 'challenger',
        leftTrapKills,
      ),
      moveTrace: lAcc.moveTrace,
      policy: lAcc.policy,
    });

    const rAcc = rightAccum[i];
    agentReports.push({
      team: 'challenger',
      agentIndex: i,
      maxProgress: Number(rAcc.maxProgress.toFixed(2)),
      deaths: rAcc.deaths,
      dashes: rAcc.dashes,
      goalReached: rAcc.goalReached,
      fastestGoalSec: rAcc.fastestGoalSec,
      agentReturn: computeAgentReturn(
        rAcc,
        finalWinner === 'challenger',
        finalWinner === 'champion',
        rightTrapKills,
      ),
      moveTrace: rAcc.moveTrace,
      policy: rAcc.policy,
    });
  }

  const bestAgent = agentReports.reduce((best, cur) =>
    cur.agentReturn > best.agentReturn ? cur : best,
  );

  const champReports = agentReports.filter((a) => a.team === 'champion');
  const chalReports = agentReports.filter((a) => a.team === 'challenger');
  const avg = (nums: number[]) =>
    nums.reduce((s, n) => s + n, 0) / Math.max(1, nums.length);

  return {
    winner: finalWinner,
    roundsPlayed,
    durationSec: Number(Math.max(0.5, totalMoveDuration).toFixed(2)),
    championPickedKinds,
    challengerPickedKinds,
    championDraftTrace,
    challengerDraftTrace,
    championPlacementTrace,
    challengerPlacementTrace,
    championDeaths,
    challengerDeaths,
    championAvgProgress: Number(avg(champReports.map((a) => a.maxProgress)).toFixed(2)),
    challengerAvgProgress: Number(avg(chalReports.map((a) => a.maxProgress)).toFixed(2)),
    championMaxProgress: Math.max(...champReports.map((a) => a.maxProgress)),
    challengerMaxProgress: Math.max(...chalReports.map((a) => a.maxProgress)),
    championReturn: Number(avg(champReports.map((a) => a.agentReturn)).toFixed(3)),
    challengerReturn: Number(avg(chalReports.map((a) => a.agentReturn)).toFixed(3)),
    agentReports,
    bestAgent,
  };
}

export function mutateRlPolicy(
  base: RlPolicy,
  rng: () => number = Math.random,
  scale: number = 1.0,
): RlPolicy {
  const next = cloneRlPolicy(base);
  const jitter = (mag: number) => (rng() * 2 - 1) * mag * scale;

  for (const role of RL_DRAFT_ROLES) {
    next.draftRoleLogits[role] = clampFinite(
      next.draftRoleLogits[role] + jitter(0.18),
      -2.5,
      2.5,
      0,
    );
  }
  for (const key of Object.keys(next.placementTactics) as Array<
    keyof RlPolicy['placementTactics']
  >) {
    next.placementTactics[key] = clampFinite(
      next.placementTactics[key] + jitter(0.16),
      -2.5,
      2.5,
      0,
    );
  }

  for (const moveState of Object.keys(next.moveLogits) as Array<RlMoveState>) {
    const pair = next.moveLogits[moveState] as Record<string, number>;
    for (const act of Object.keys(pair)) {
      pair[act] = clampFinite(pair[act] + jitter(0.18), -3.0, 3.0, 0);
    }
  }

  next.epsilon = Number(
    clampFinite(Math.max(0.05, Math.min(1.0, base.epsilon + 0.03)), 0, 1, base.epsilon).toFixed(3),
  );
  return sanitizeRlPolicy(next, base);
}

function blendRlPolicies(a: RlPolicy, b: RlPolicy, alpha: number): RlPolicy {
  const out = cloneRlPolicy(a);
  const lerp = (x: number, y: number) => x * (1 - alpha) + y * alpha;

  for (const st of RL_DRAFT_STATES) {
    const rowA = a.draftValues[st] ?? {};
    const rowB = b.draftValues[st] ?? {};
    const keys = new Set([...Object.keys(rowA), ...Object.keys(rowB)]);
    if (keys.size > 0) {
      const merged: Partial<Record<BuildableBlockKind, number>> = {};
      for (const k of keys) {
        const bk = k as BuildableBlockKind;
        merged[bk] = lerp(rowA[bk] ?? 0, rowB[bk] ?? (rowA[bk] ?? 0));
      }
      out.draftValues[st] = merged;
    }
  }

  for (const role of RL_DRAFT_ROLES) {
    out.draftRoleLogits[role] = lerp(a.draftRoleLogits[role], b.draftRoleLogits[role]);
  }
  for (const key of Object.keys(out.placementTactics) as Array<
    keyof RlPolicy['placementTactics']
  >) {
    out.placementTactics[key] = lerp(a.placementTactics[key], b.placementTactics[key]);
  }
  for (const st of Object.keys(out.moveLogits) as Array<RlMoveState>) {
    const pairOut = out.moveLogits[st] as Record<string, number>;
    const pairA = a.moveLogits[st] as Record<string, number>;
    const pairB = b.moveLogits[st] as Record<string, number>;
    for (const act of Object.keys(pairOut)) {
      pairOut[act] = lerp(pairA[act] ?? 0, pairB[act] ?? (pairA[act] ?? 0));
    }
  }
  return sanitizeRlPolicy(out, a);
}

/**
 * Core Advantage Actor-Critic (A2C) + League Self-Play update step:
 * 1) Regularizes logits slightly (L2 decay) so no weight ever slams into a flat ceiling.
 * 2) Uses each agent's own individual return minus squad baseline (A = R_i - V)
 *    to reinforce only the exact movement & tactical actions that agent executed.
 * 3) Updates Draft State-Action Q-values with baseline-centered TD error (never +5 saturation).
 * 4) Updates Placement Tactics from actual bridge efficiency & trap kill rate.
 * 5) Distills from the #1 best bot & promotes Challenger / Hall-of-Fame snapshots.
 */
export function trainRlStep(
  prev: RlTrainingState,
  rng: () => number = Math.random,
  precomputedEpisode?: RlEpisodeResult,
): RlTrainingState {
  const champ = sanitizeRlPolicy(prev.champion);
  const chal = sanitizeRlPolicy(prev.challenger);

  // Rotate league opponent every 5th match if Hall of Fame snapshots exist
  const useHofOpponent =
    !precomputedEpisode && prev.hallOfFame.length > 0 && prev.totalMatches % 5 === 4;
  const opponentPolicy = useHofOpponent
    ? sanitizeRlPolicy(
        prev.hallOfFame[prev.totalMatches % prev.hallOfFame.length],
        chal,
      )
    : chal;

  const ep =
    precomputedEpisode ?? runRlSelfPlayEpisode(champ, opponentPolicy, rng);

  // Accumulate death & card outcome statistics
  const nextDeathStats: RlDeathStats = { ...prev.deathStats };
  for (const d of ep.championDeaths) nextDeathStats[d] += 1;
  for (const d of ep.challengerDeaths) nextDeathStats[d] += 1;

  const nextCardStats = { ...prev.cardStats };
  const recordCard = (kind: BuildableBlockKind, won: boolean) => {
    const cur = nextCardStats[kind] ?? { picks: 0, wins: 0 };
    nextCardStats[kind] = {
      picks: cur.picks + 1,
      wins: cur.wins + (won ? 1 : 0),
    };
  };
  for (const k of ep.championPickedKinds) recordCard(k, ep.winner === 'champion');
  for (const k of ep.challengerPickedKinds) recordCard(k, ep.winner === 'challenger');

  // --- Actor-Critic Policy Update ---
  const updated = cloneRlPolicy(champ);
  let policyUpdates = 0;

  // Gentle L2 weight decay keeps relative preferences sharp & prevents saturation
  for (const st of RL_DRAFT_STATES) {
    const row = updated.draftValues[st];
    if (!row) continue;
    for (const k of Object.keys(row) as BuildableBlockKind[]) {
      row[k] = Number(((row[k] ?? 0) * 0.992).toFixed(4));
    }
  }
  for (const role of RL_DRAFT_ROLES) {
    updated.draftRoleLogits[role] = Number(
      (updated.draftRoleLogits[role] * 0.994).toFixed(4),
    );
  }
  for (const key of Object.keys(updated.placementTactics) as Array<
    keyof RlPolicy['placementTactics']
  >) {
    updated.placementTactics[key] = Number(
      (updated.placementTactics[key] * 0.994).toFixed(4),
    );
  }
  for (const st of Object.keys(updated.moveLogits) as Array<RlMoveState>) {
    const pair = updated.moveLogits[st] as Record<string, number>;
    for (const act of Object.keys(pair)) {
      pair[act] = Number(((pair[act] ?? 0) * 0.994).toFixed(4));
    }
  }

  // 1) Per-Agent Movement Actor-Critic (baseline-centered squad advantage!)
  const allReturns = ep.agentReports.map((a) => a.agentReturn);
  const episodeBaseline =
    allReturns.reduce((s, r) => s + r, 0) / Math.max(1, allReturns.length);
  const prevCriticMove = updated.stateCriticValues['move_global'] ?? prev.avgBaselineReturn;
  const moveBaseline = prevCriticMove * 0.65 + episodeBaseline * 0.35;
  updated.stateCriticValues['move_global'] = Number(
    clampFinite(prevCriticMove + 0.12 * (episodeBaseline - prevCriticMove), -4, 4, 0).toFixed(4),
  );

  for (const agent of ep.agentReports) {
    const adv = clampFinite(agent.agentReturn - moveBaseline, -2.5, 2.5, 0);
    const totalVisited = Object.values(agent.moveTrace).reduce((s, c) => s + c, 0);
    if (totalVisited === 0) continue;

    for (const [traceKey, count] of Object.entries(agent.moveTrace)) {
      const sep = traceKey.indexOf(':');
      if (sep <= 0) continue;
      const moveState = traceKey.slice(0, sep) as RlMoveState;
      const action = traceKey.slice(sep + 1);
      const pair = updated.moveLogits[moveState] as Record<string, number> | undefined;
      if (!pair || !(action in pair)) continue;

      const weight = Math.min(1.0, count / Math.max(2, totalVisited * 0.35));
      const stepDelta = 0.085 * adv * weight;
      pair[action] = clampFinite((pair[action] ?? 0) + stepDelta, -3.0, 3.0, 0);
      // Contrast slightly against the alternative action so policy probabilities stay crisp
      for (const otherAct of Object.keys(pair)) {
        if (otherAct !== action) {
          pair[otherAct] = clampFinite(
            (pair[otherAct] ?? 0) - stepDelta * 0.35,
            -3.0,
            3.0,
            0,
          );
        }
      }
      policyUpdates += 1;
    }
  }

  // 2) Draft Contextual Advantage Q-Updates (never saturating)
  const applyDraftUpdates = (
    trace: RlDraftTraceItem[],
    sideReturn: number,
    lr: number,
  ) => {
    for (const item of trace) {
      const criticKey = `draft_${item.state}`;
      const vState = updated.stateCriticValues[criticKey] ?? 0;
      const advantage = clampFinite(sideReturn - vState, -2.5, 2.5, 0);

      updated.stateCriticValues[criticKey] = Number(
        clampFinite(vState + 0.14 * (sideReturn - vState), -4, 4, 0).toFixed(4),
      );

      if (!updated.draftValues[item.state]) updated.draftValues[item.state] = {};
      const row = updated.draftValues[item.state]!;
      const curQ = row[item.kind] ?? 0;
      row[item.kind] = Number(
        clampFinite(curQ + lr * advantage, -3.5, 3.5, 0).toFixed(4),
      );

      updated.draftRoleLogits[item.role] = Number(
        clampFinite(
          updated.draftRoleLogits[item.role] + lr * 0.65 * advantage,
          -2.5,
          2.5,
          0,
        ).toFixed(4),
      );
      policyUpdates += 1;
    }
  };
  applyDraftUpdates(ep.championDraftTrace, ep.championReturn, 0.16);
  applyDraftUpdates(ep.challengerDraftTrace, ep.challengerReturn, 0.14);

  // 3) Spatial Placement Tactic Credit Assignment
  const applyPlacementUpdates = (
    trace: RlPlacementTraceItem[],
    ownReturn: number,
    ownProgress: number,
    ownWaterDeaths: number,
    oppTrapKills: number,
  ) => {
    const platAdvantage = clampFinite(ownReturn - moveBaseline, -2.0, 2.0, 0);
    const trapEffectiveness = clampFinite(
      (oppTrapKills / TRAINING_SQUAD_SIZE) * 0.85 - 0.15,
      -0.8,
      2.0,
      0,
    );
    const safeBonus = ownWaterDeaths <= 1 && ownProgress >= 12 ? 0.18 : 0;

    for (const item of trace) {
      if (item.category === 'platform') {
        const key = item.tactic as RlPlatformTactic;
        const delta =
          key === 'safe_close'
            ? 0.08 * (platAdvantage + safeBonus)
            : 0.11 * platAdvantage;
        updated.placementTactics[key] = clampFinite(
          updated.placementTactics[key] + delta,
          -2.5,
          2.5,
          0,
        );
      } else {
        const key = item.tactic as RlTrapTactic;
        updated.placementTactics[key] = clampFinite(
          updated.placementTactics[key] + 0.12 * trapEffectiveness,
          -2.5,
          2.5,
          0,
        );
      }
      policyUpdates += 1;
    }
  };

  const champWaterCount = ep.championDeaths.filter((d) => d === 'water').length;
  const chalWaterCount = ep.challengerDeaths.filter((d) => d === 'water').length;
  const champTrapKills = ep.challengerDeaths.filter((d) => d !== 'water').length;
  const chalTrapKills = ep.championDeaths.filter((d) => d !== 'water').length;

  applyPlacementUpdates(
    ep.championPlacementTrace,
    ep.championReturn,
    ep.championMaxProgress,
    champWaterCount,
    champTrapKills,
  );
  applyPlacementUpdates(
    ep.challengerPlacementTrace,
    ep.challengerReturn,
    ep.challengerMaxProgress,
    chalWaterCount,
    chalTrapKills,
  );

  // 4) Smooth Epsilon Decay: 1.00 -> 0.05 floor (95% learned policy)
  updated.epsilon = Number(Math.max(0.05, champ.epsilon * 0.96).toFixed(3));

  // 5) Best-Bot Distillation & League Challenger Promotion
  const promotedChallenger =
    ep.winner === 'challenger' ||
    (ep.winner === 'draw' && ep.challengerReturn > ep.championReturn + 0.12);

  let nextChampPolicy = updated;
  if (ep.bestAgent.maxProgress > 6 || ep.winner !== 'draw') {
    const eliteBlend =
      ep.bestAgent.goalReached ? 0.28 : ep.bestAgent.maxProgress > ep.championAvgProgress ? 0.18 : 0.1;
    nextChampPolicy = blendRlPolicies(nextChampPolicy, ep.bestAgent.policy, eliteBlend);
  }
  if (promotedChallenger && !useHofOpponent) {
    nextChampPolicy = blendRlPolicies(nextChampPolicy, chal, 0.25);
  }
  nextChampPolicy = sanitizeRlPolicy(nextChampPolicy, updated);
  nextChampPolicy.epsilon = updated.epsilon;

  const nextGeneration = promotedChallenger ? prev.generation + 1 : prev.generation;
  const totalMatches = prev.totalMatches + 1;

  // Save Hall-of-Fame snapshot every 12 matches or on strong promotions
  let nextHallOfFame = [...prev.hallOfFame];
  if (
    (promotedChallenger || totalMatches % 12 === 0) &&
    ep.bestAgent.maxProgress >= 14
  ) {
    const snap = cloneRlPolicy(nextChampPolicy);
    snap.epsilon = 0.05;
    nextHallOfFame = [...nextHallOfFame.slice(-3), snap];
  }

  const refreshChallenger = promotedChallenger || totalMatches % 3 === 0 || useHofOpponent;
  const nextChallenger = refreshChallenger
    ? mutateRlPolicy(nextChampPolicy, rng, 1.0)
    : sanitizeRlPolicy(
        {
          ...chal,
          draftValues: nextChampPolicy.draftValues,
          stateCriticValues: nextChampPolicy.stateCriticValues,
          epsilon: Math.min(1.0, nextChampPolicy.epsilon + 0.03),
        },
        chal,
      );
  nextChallenger.epsilon = Number(
    Math.min(1.0, nextChampPolicy.epsilon + 0.03).toFixed(3),
  );

  const prevDecisive = prev.championWins + prev.challengerWins;
  const isDecisive = ep.winner !== 'draw';
  const nextAvgDur = isDecisive
    ? (prev.avgWinDurationSec * prevDecisive + ep.durationSec) / (prevDecisive + 1)
    : prev.avgWinDurationSec;

  const epAvgProgress = (ep.championAvgProgress + ep.challengerAvgProgress) * 0.5;
  const nextAvgProgress =
    (prev.avgProgressMeters * prev.totalMatches + epAvgProgress) / totalMatches;
  const nextAvgReturn =
    (prev.avgBaselineReturn * prev.totalMatches + episodeBaseline) / totalMatches;

  const recentHistory = [
    ...prev.recentHistory,
    {
      generation: nextGeneration,
      winner: ep.winner,
      durationSec: ep.durationSec,
      promotedChallenger,
      championReturn: ep.championReturn,
      challengerReturn: ep.challengerReturn,
      avgProgressMeters: Number(epAvgProgress.toFixed(2)),
    },
  ].slice(-16);

  return {
    version: 3,
    generation: nextGeneration,
    totalMatches,
    championWins: prev.championWins + (ep.winner === 'champion' ? 1 : 0),
    challengerWins: prev.challengerWins + (ep.winner === 'challenger' ? 1 : 0),
    draws: prev.draws + (ep.winner === 'draw' ? 1 : 0),
    avgWinDurationSec: Number(nextAvgDur.toFixed(2)),
    avgProgressMeters: Number(nextAvgProgress.toFixed(2)),
    avgBaselineReturn: Number(nextAvgReturn.toFixed(3)),
    lastMatchReturn: Number(Math.max(ep.championReturn, ep.challengerReturn).toFixed(3)),
    totalPolicyUpdates: prev.totalPolicyUpdates + policyUpdates,
    champion: nextChampPolicy,
    challenger: nextChallenger,
    hallOfFame: nextHallOfFame,
    deathStats: nextDeathStats,
    cardStats: nextCardStats,
    recentHistory,
    updatedAtIso: new Date().toISOString(),
  };
}

export interface LiveTrainingOutcomeInput {
  winner: 'champion' | 'challenger' | 'draw';
  durationSec: number;
  championPickedKinds: BuildableBlockKind[];
  challengerPickedKinds: BuildableBlockKind[];
  championDeathsCount: number;
  challengerDeathsCount: number;
  arenaBlocks: readonly ArenaBlock[];
  agentTraces?: ReadonlyArray<{
    team: 'left' | 'right';
    index: number;
    maxProgress: number;
    deaths: number;
    goalReached: boolean;
    moveTrace: Record<string, number>;
  }>;
}

export function recordLiveTrainingOutcome(
  prev: RlTrainingState,
  input: LiveTrainingOutcomeInput,
  rng: () => number = Math.random,
): RlTrainingState {
  const leftState = classifyDraftStateForTeam('left', input.arenaBlocks);
  const rightState = classifyDraftStateForTeam('right', input.arenaBlocks);

  const champBridge = Math.max(0, getEastwardBridgeProgress(input.arenaBlocks) - PLAYER_SPEC.spawnX);
  const chalBridge = Math.max(0, ENEMY_SPEC.spawnX - getWestwardBridgeProgress(input.arenaBlocks));

  const championReturn = Number(
    clampFinite(
      champBridge * 0.1 -
        (input.championDeathsCount / TRAINING_SQUAD_SIZE) * 0.45 +
        (input.winner === 'champion' ? 2.4 : input.winner === 'challenger' ? -0.35 : -0.1),
      -6,
      10,
      0,
    ).toFixed(3),
  );
  const challengerReturn = Number(
    clampFinite(
      chalBridge * 0.1 -
        (input.challengerDeathsCount / TRAINING_SQUAD_SIZE) * 0.45 +
        (input.winner === 'challenger' ? 2.4 : input.winner === 'champion' ? -0.35 : -0.1),
      -6,
      10,
      0,
    ).toFixed(3),
  );

  const buildDraftTrace = (
    kinds: BuildableBlockKind[],
    st: RlDraftState,
  ): RlDraftTraceItem[] => {
    let hasPlat = false;
    return kinds.map((kind) => {
      const role = classifyDraftRole(kind, hasPlat);
      if (BUILDABLE_CATALOG.find((c) => c.kind === kind)?.category === 'platform') {
        hasPlat = true;
      }
      return { state: st, role, kind };
    });
  };

  const agentReports: RlAgentEpisodeReport[] =
    input.agentTraces && input.agentTraces.length > 0
      ? input.agentTraces.map((tr) => {
          const teamWon =
            (tr.team === 'left' && input.winner === 'champion') ||
            (tr.team === 'right' && input.winner === 'challenger');
          const teamLost =
            (tr.team === 'left' && input.winner === 'challenger') ||
            (tr.team === 'right' && input.winner === 'champion');
          const ret = Number(
            clampFinite(
              (tr.goalReached ? 3.4 : teamWon ? 1.5 : teamLost ? -0.35 : -0.1) +
                tr.maxProgress * 0.11 -
                tr.deaths * 0.48,
              -6,
              10,
              0,
            ).toFixed(3),
          );
          const base = tr.team === 'left' ? prev.champion : prev.challenger;
          return {
            team: tr.team === 'left' ? 'champion' : 'challenger',
            agentIndex: tr.index,
            maxProgress: Number(tr.maxProgress.toFixed(2)),
            deaths: tr.deaths,
            dashes: tr.moveTrace['gap_edge:dash_across'] ?? 0,
            goalReached: tr.goalReached,
            fastestGoalSec: input.durationSec,
            agentReturn: ret,
            moveTrace: { ...tr.moveTrace },
            policy: createSquadAgentPolicy(base, tr.index, TRAINING_SQUAD_SIZE),
          };
        })
      : [
          {
            team: input.winner === 'challenger' ? 'challenger' : 'champion',
            agentIndex: 0,
            maxProgress: Math.max(champBridge, chalBridge),
            deaths:
              input.winner === 'challenger'
                ? input.challengerDeathsCount
                : input.championDeathsCount,
            dashes: 1,
            goalReached: input.winner !== 'draw',
            fastestGoalSec: input.durationSec,
            agentReturn: Math.max(championReturn, challengerReturn),
            moveTrace: { 'open_bridge:sprint': 2, 'gap_edge:dash_across': 1 },
            policy:
              input.winner === 'challenger' ? prev.challenger : prev.champion,
          },
        ];

  const bestAgent = agentReports.reduce((best, cur) =>
    cur.agentReturn > best.agentReturn ? cur : best,
  );

  const liveEp: RlEpisodeResult = {
    winner: input.winner,
    roundsPlayed: 1,
    durationSec: Number(Math.max(0.5, input.durationSec).toFixed(2)),
    championPickedKinds: [...input.championPickedKinds],
    challengerPickedKinds: [...input.challengerPickedKinds],
    championDraftTrace: buildDraftTrace(input.championPickedKinds, leftState),
    challengerDraftTrace: buildDraftTrace(input.challengerPickedKinds, rightState),
    championPlacementTrace: [],
    challengerPlacementTrace: [],
    championDeaths: Array.from(
      { length: Math.max(0, input.championDeathsCount) },
      () => 'water' as const,
    ),
    challengerDeaths: Array.from(
      { length: Math.max(0, input.challengerDeathsCount) },
      () => 'water' as const,
    ),
    championAvgProgress: Number(champBridge.toFixed(2)),
    challengerAvgProgress: Number(chalBridge.toFixed(2)),
    championMaxProgress: Number(champBridge.toFixed(2)),
    challengerMaxProgress: Number(chalBridge.toFixed(2)),
    championReturn,
    challengerReturn,
    agentReports,
    bestAgent,
  };

  return trainRlStep(prev, rng, liveEp);
}

export function runRlTrainingBatch(
  state: RlTrainingState,
  episodes: number,
  rng: () => number = Math.random,
): RlTrainingState {
  let cur = state;
  const count = Math.max(1, Math.min(200, Math.round(episodes)));
  for (let i = 0; i < count; i++) {
    cur = trainRlStep(cur, rng);
  }
  return cur;
}

export interface RlProgressSummary {
  explorationPct: number;
  knowledgePct: number;
  activeSkillsCount: number;
  gapDashPct: number;
  iceControlPct: number;
  hazardWaitPct: number;
  sprintPct: number;
  dashBridgePct: number;
  frontlineTrapPct: number;
  waterDeathPct: number;
  trapDeathPct: number;
  totalDeaths: number;
  avgProgressPct: number;
  topCards: Array<{
    kind: BuildableBlockKind;
    name: string;
    advantage: number;
    winRatePct: number | null;
  }>;
  insights: string[];
}

export function summarizeRlProgress(state: RlTrainingState): RlProgressSummary {
  const p = state.champion;
  const explorationPct = Math.round(clampFinite(p.epsilon, 0, 1, 1) * 100);
  const knowledgePct = Math.max(0, 100 - explorationPct);

  const gapDashPct = Math.round(
    softmaxPairProb(p.moveLogits.gap_edge.dash_across, p.moveLogits.gap_edge.cautious_hold, 0.85) * 100,
  );
  const iceControlPct = Math.round(
    softmaxPairProb(p.moveLogits.ice_surface.control_brake, p.moveLogits.ice_surface.fast_slide, 0.85) * 100,
  );
  const hazardWaitPct = Math.round(
    softmaxPairProb(p.moveLogits.timed_hazard.wait_window, p.moveLogits.timed_hazard.rush_through, 0.85) * 100,
  );
  const sprintPct = Math.round(
    softmaxPairProb(p.moveLogits.open_bridge.sprint, p.moveLogits.open_bridge.steady_walk, 0.85) * 100,
  );
  const dashBridgePct = Math.round(
    softmaxPairProb(p.placementTactics.dash_gap, p.placementTactics.safe_close, 0.85) * 100,
  );
  const frontlineTrapPct = Math.round(
    softmaxPairProb(p.placementTactics.enemy_tip, p.placementTactics.center_choke, 0.85) * 100,
  );

  // Aggregate contextual draft advantages across states per card
  const cardScores = BUILDABLE_CATALOG.map((entry) => {
    let sum = 0;
    let count = 0;
    for (const st of RL_DRAFT_STATES) {
      const val = p.draftValues[st]?.[entry.kind];
      if (typeof val === 'number') {
        sum += val;
        count += 1;
      }
    }
    const avgAdv = count > 0 ? sum / count : 0;
    const cs = state.cardStats[entry.kind];
    const winRatePct =
      cs && cs.picks >= 2 ? Math.round((cs.wins / cs.picks) * 100) : null;
    return {
      kind: entry.kind,
      name: entry.name,
      advantage: Number(avgAdv.toFixed(2)),
      winRatePct,
    };
  });
  const topCards = [...cardScores]
    .sort((a, b) => b.advantage - a.advantage)
    .slice(0, 3);

  const ds = state.deathStats;
  const totalDeaths =
    ds.water +
    ds.spike +
    ds.spinner +
    ds.barbed +
    ds.fire +
    ds.crossbow +
    ds.mine +
    ds.bomb +
    ds.blackhole;
  const waterDeathPct =
    totalDeaths > 0 ? Math.round((ds.water / totalDeaths) * 100) : 0;
  const trapDeathPct = totalDeaths > 0 ? 100 - waterDeathPct : 0;
  const avgProgressPct = Math.min(100, Math.round((state.avgProgressMeters / 44) * 100));

  let activeSkillsCount = 0;
  for (const st of RL_DRAFT_STATES) {
    activeSkillsCount += Object.keys(p.draftValues[st] ?? {}).length;
  }
  activeSkillsCount += Object.keys(p.moveLogits).length * 2;

  const insights: string[] = [];
  if (state.totalMatches === 0) {
    insights.push('Actor-Critic RL starts with zero knowledge (ε=100%). Early matches explore all tactics.');
  } else {
    insights.push(
      `Knowledge ${knowledgePct}% · Avg progress ${state.avgProgressMeters.toFixed(1)}m (${avgProgressPct}%) · League Pool ${state.hallOfFame.length}/4.`,
    );
    const bestSkill = [
      { label: `Gap Dash (${gapDashPct}%)`, delta: gapDashPct - 50 },
      { label: `Ice Control (${iceControlPct}%)`, delta: iceControlPct - 50 },
      { label: `Hazard Timing (${hazardWaitPct}%)`, delta: hazardWaitPct - 50 },
      { label: `Frontline Traps (${frontlineTrapPct}%)`, delta: frontlineTrapPct - 50 },
    ].sort((a, b) => b.delta - a.delta)[0];

    if (bestSkill && bestSkill.delta >= 4) {
      insights.push(`Leading tactic: ${bestSkill.label} (advantage-based A2C).`);
    } else if (topCards[0] && Math.abs(topCards[0].advantage) >= 0.04) {
      insights.push(
        `Top card: ${topCards[0].name} (${topCards[0].advantage >= 0 ? '+' : ''}${topCards[0].advantage.toFixed(2)}).`,
      );
    }
  }

  return {
    explorationPct,
    knowledgePct,
    activeSkillsCount,
    gapDashPct,
    iceControlPct,
    hazardWaitPct,
    sprintPct,
    dashBridgePct,
    frontlineTrapPct,
    waterDeathPct,
    trapDeathPct,
    totalDeaths,
    avgProgressPct,
    topCards,
    insights,
  };
}
