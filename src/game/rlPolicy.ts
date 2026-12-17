import { BUILDABLE_CATALOG, type BuildableBlockKind } from './arenaPhysics.ts';

export type RlDraftState =
  | 'opening'
  | 'mid_race'
  | 'goal_push'
  | 'blocked_lane'
  | 'under_trap_pressure';

export type RlDraftRole =
  | 'pick1_bridge'
  | 'pick1_utility'
  | 'pick2_trap'
  | 'pick2_bridge'
  | 'pick_bomb';

export type RlPlatformTactic = 'dash_gap' | 'safe_close' | 'flank_lateral';
export type RlTrapTactic = 'enemy_tip' | 'center_choke' | 'goal_defense';

export type RlMoveState =
  | 'open_bridge'
  | 'gap_edge'
  | 'ice_surface'
  | 'timed_hazard'
  | 'moving_deck'
  | 'threat_dodge';

export interface RlMoveActionsMap {
  open_bridge: 'sprint' | 'steady_walk';
  gap_edge: 'dash_across' | 'cautious_hold';
  ice_surface: 'control_brake' | 'fast_slide';
  timed_hazard: 'wait_window' | 'rush_through';
  moving_deck: 'center_ride_dash' | 'early_jump';
  threat_dodge: 'dash_evade' | 'sidestep_evade';
}

export interface RlDeathStats {
  water: number;
  spike: number;
  spinner: number;
  barbed: number;
  fire: number;
  crossbow: number;
  mine: number;
  bomb: number;
  blackhole: number;
}

export interface RlCardOutcomeStat {
  picks: number;
  wins: number;
}

export interface RlPolicy {
  epsilon: number; // 1.0 (tabula rasa random) -> 0.05 (95% learned policy)
  draftValues: Partial<Record<RlDraftState, Partial<Record<BuildableBlockKind, number>>>>;
  draftRoleLogits: Record<RlDraftRole, number>;
  placementTactics: {
    dash_gap: number;
    safe_close: number;
    flank_lateral: number;
    enemy_tip: number;
    center_choke: number;
    goal_defense: number;
  };
  moveLogits: {
    open_bridge: { sprint: number; steady_walk: number };
    gap_edge: { dash_across: number; cautious_hold: number };
    ice_surface: { control_brake: number; fast_slide: number };
    timed_hazard: { wait_window: number; rush_through: number };
    moving_deck: { center_ride_dash: number; early_jump: number };
    threat_dodge: { dash_evade: number; sidestep_evade: number };
  };
  stateCriticValues: Record<string, number>;
}

export interface RlTrainingHistoryEntry {
  generation: number;
  winner: 'champion' | 'challenger' | 'draw';
  durationSec: number;
  promotedChallenger: boolean;
  championReturn: number;
  challengerReturn: number;
  avgProgressMeters: number;
}

export interface RlTrainingState {
  version: number;
  generation: number;
  totalMatches: number;
  championWins: number;
  challengerWins: number;
  draws: number;
  avgWinDurationSec: number;
  avgProgressMeters: number;
  avgBaselineReturn: number;
  lastMatchReturn: number;
  totalPolicyUpdates: number;
  champion: RlPolicy;
  challenger: RlPolicy;
  hallOfFame: RlPolicy[];
  deathStats: RlDeathStats;
  cardStats: Partial<Record<BuildableBlockKind, RlCardOutcomeStat>>;
  recentHistory: RlTrainingHistoryEntry[];
  updatedAtIso: string;
}

export const RL_DRAFT_STATES: readonly RlDraftState[] = [
  'opening',
  'mid_race',
  'goal_push',
  'blocked_lane',
  'under_trap_pressure',
];

export const RL_DRAFT_ROLES: readonly RlDraftRole[] = [
  'pick1_bridge',
  'pick1_utility',
  'pick2_trap',
  'pick2_bridge',
  'pick_bomb',
];

export function clampFinite(
  val: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function createZeroKnowledgeRlPolicy(): RlPolicy {
  return {
    epsilon: 1.0,
    draftValues: {},
    draftRoleLogits: {
      pick1_bridge: 0,
      pick1_utility: 0,
      pick2_trap: 0,
      pick2_bridge: 0,
      pick_bomb: 0,
    },
    placementTactics: {
      dash_gap: 0,
      safe_close: 0,
      flank_lateral: 0,
      enemy_tip: 0,
      center_choke: 0,
      goal_defense: 0,
    },
    moveLogits: {
      open_bridge: { sprint: 0, steady_walk: 0 },
      gap_edge: { dash_across: 0, cautious_hold: 0 },
      ice_surface: { control_brake: 0, fast_slide: 0 },
      timed_hazard: { wait_window: 0, rush_through: 0 },
      moving_deck: { center_ride_dash: 0, early_jump: 0 },
      threat_dodge: { dash_evade: 0, sidestep_evade: 0 },
    },
    stateCriticValues: {},
  };
}

export function cloneRlPolicy(src: RlPolicy): RlPolicy {
  const draftValues: RlPolicy['draftValues'] = {};
  for (const state of RL_DRAFT_STATES) {
    const row = src.draftValues[state];
    if (row) draftValues[state] = { ...row };
  }
  return {
    epsilon: src.epsilon,
    draftValues,
    draftRoleLogits: { ...src.draftRoleLogits },
    placementTactics: { ...src.placementTactics },
    moveLogits: {
      open_bridge: { ...src.moveLogits.open_bridge },
      gap_edge: { ...src.moveLogits.gap_edge },
      ice_surface: { ...src.moveLogits.ice_surface },
      timed_hazard: { ...src.moveLogits.timed_hazard },
      moving_deck: { ...src.moveLogits.moving_deck },
      threat_dodge: { ...src.moveLogits.threat_dodge },
    },
    stateCriticValues: { ...src.stateCriticValues },
  };
}

const VALID_KINDS = new Set<string>(BUILDABLE_CATALOG.map((c) => c.kind));

export function sanitizeRlPolicy(
  raw: unknown,
  fallback?: RlPolicy,
): RlPolicy {
  const fb = fallback ?? createZeroKnowledgeRlPolicy();
  if (!raw || typeof raw !== 'object') return cloneRlPolicy(fb);
  const obj = raw as Record<string, unknown>;

  const draftValues: RlPolicy['draftValues'] = {};
  const rawDraft =
    obj.draftValues && typeof obj.draftValues === 'object'
      ? (obj.draftValues as Record<string, unknown>)
      : {};
  for (const st of RL_DRAFT_STATES) {
    const rawRow = rawDraft[st];
    if (rawRow && typeof rawRow === 'object') {
      const cleanRow: Partial<Record<BuildableBlockKind, number>> = {};
      for (const [k, v] of Object.entries(rawRow as Record<string, unknown>)) {
        if (!VALID_KINDS.has(k)) continue;
        cleanRow[k as BuildableBlockKind] = Number(
          clampFinite(v, -3.5, 3.5, 0).toFixed(4),
        );
      }
      if (Object.keys(cleanRow).length > 0) {
        draftValues[st] = cleanRow;
      }
    }
  }

  const rawRoles =
    obj.draftRoleLogits && typeof obj.draftRoleLogits === 'object'
      ? (obj.draftRoleLogits as Record<string, unknown>)
      : {};
  const draftRoleLogits: Record<RlDraftRole, number> = {
    pick1_bridge: Number(
      clampFinite(rawRoles.pick1_bridge, -2.5, 2.5, fb.draftRoleLogits.pick1_bridge).toFixed(4),
    ),
    pick1_utility: Number(
      clampFinite(rawRoles.pick1_utility, -2.5, 2.5, fb.draftRoleLogits.pick1_utility).toFixed(4),
    ),
    pick2_trap: Number(
      clampFinite(rawRoles.pick2_trap, -2.5, 2.5, fb.draftRoleLogits.pick2_trap).toFixed(4),
    ),
    pick2_bridge: Number(
      clampFinite(rawRoles.pick2_bridge, -2.5, 2.5, fb.draftRoleLogits.pick2_bridge).toFixed(4),
    ),
    pick_bomb: Number(
      clampFinite(rawRoles.pick_bomb, -2.5, 2.5, fb.draftRoleLogits.pick_bomb).toFixed(4),
    ),
  };

  const rawPlace =
    obj.placementTactics && typeof obj.placementTactics === 'object'
      ? (obj.placementTactics as Record<string, unknown>)
      : {};
  const placementTactics: RlPolicy['placementTactics'] = {
    dash_gap: Number(
      clampFinite(rawPlace.dash_gap, -2.5, 2.5, fb.placementTactics.dash_gap).toFixed(4),
    ),
    safe_close: Number(
      clampFinite(rawPlace.safe_close, -2.5, 2.5, fb.placementTactics.safe_close).toFixed(4),
    ),
    flank_lateral: Number(
      clampFinite(rawPlace.flank_lateral, -2.5, 2.5, fb.placementTactics.flank_lateral).toFixed(4),
    ),
    enemy_tip: Number(
      clampFinite(rawPlace.enemy_tip, -2.5, 2.5, fb.placementTactics.enemy_tip).toFixed(4),
    ),
    center_choke: Number(
      clampFinite(rawPlace.center_choke, -2.5, 2.5, fb.placementTactics.center_choke).toFixed(4),
    ),
    goal_defense: Number(
      clampFinite(rawPlace.goal_defense, -2.5, 2.5, fb.placementTactics.goal_defense).toFixed(4),
    ),
  };

  const rawMove =
    obj.moveLogits && typeof obj.moveLogits === 'object'
      ? (obj.moveLogits as Record<string, unknown>)
      : {};
  const sanitizePair = <A extends string, B extends string>(
    key: keyof RlPolicy['moveLogits'],
    a: A,
    b: B,
  ): Record<A | B, number> => {
    const src =
      rawMove[key] && typeof rawMove[key] === 'object'
        ? (rawMove[key] as Record<string, unknown>)
        : {};
    const fbPair = fb.moveLogits[key] as Record<string, number>;
    return {
      [a]: Number(clampFinite(src[a], -3.0, 3.0, fbPair[a] ?? 0).toFixed(4)),
      [b]: Number(clampFinite(src[b], -3.0, 3.0, fbPair[b] ?? 0).toFixed(4)),
    } as Record<A | B, number>;
  };

  const rawCritic =
    obj.stateCriticValues && typeof obj.stateCriticValues === 'object'
      ? (obj.stateCriticValues as Record<string, unknown>)
      : {};
  const stateCriticValues: Record<string, number> = {};
  let cCount = 0;
  for (const [k, v] of Object.entries(rawCritic)) {
    if (cCount >= 40) break;
    if (typeof k !== 'string' || k.length === 0 || k.length > 48) continue;
    if (!/^[a-z0-9_:.-]+$/i.test(k)) continue;
    stateCriticValues[k] = Number(clampFinite(v, -4.0, 4.0, 0).toFixed(4));
    cCount += 1;
  }

  return {
    epsilon: Number(clampFinite(obj.epsilon, 0.0, 1.0, fb.epsilon).toFixed(3)),
    draftValues,
    draftRoleLogits,
    placementTactics,
    moveLogits: {
      open_bridge: sanitizePair('open_bridge', 'sprint', 'steady_walk'),
      gap_edge: sanitizePair('gap_edge', 'dash_across', 'cautious_hold'),
      ice_surface: sanitizePair('ice_surface', 'control_brake', 'fast_slide'),
      timed_hazard: sanitizePair('timed_hazard', 'wait_window', 'rush_through'),
      moving_deck: sanitizePair('moving_deck', 'center_ride_dash', 'early_jump'),
      threat_dodge: sanitizePair('threat_dodge', 'dash_evade', 'sidestep_evade'),
    },
    stateCriticValues,
  };
}

export function createInitialRlTrainingState(): RlTrainingState {
  return {
    version: 3,
    generation: 1,
    totalMatches: 0,
    championWins: 0,
    challengerWins: 0,
    draws: 0,
    avgWinDurationSec: 0,
    avgProgressMeters: 0,
    avgBaselineReturn: 0,
    lastMatchReturn: 0,
    totalPolicyUpdates: 0,
    champion: createZeroKnowledgeRlPolicy(),
    challenger: createZeroKnowledgeRlPolicy(),
    hallOfFame: [],
    deathStats: {
      water: 0,
      spike: 0,
      spinner: 0,
      barbed: 0,
      fire: 0,
      crossbow: 0,
      mine: 0,
      bomb: 0,
      blackhole: 0,
    },
    cardStats: {},
    recentHistory: [],
    updatedAtIso: new Date().toISOString(),
  };
}

export function sanitizeRlTrainingState(raw: unknown): RlTrainingState {
  const def = createInitialRlTrainingState();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  const ver = Math.round(clampFinite(obj.version, 1, 100, 1));
  if (ver < 3) return def;

  const rawDeaths =
    obj.deathStats && typeof obj.deathStats === 'object'
      ? (obj.deathStats as Record<string, unknown>)
      : {};
  const deathStats: RlDeathStats = {
    water: Math.round(clampFinite(rawDeaths.water, 0, 5_000_000, 0)),
    spike: Math.round(clampFinite(rawDeaths.spike, 0, 5_000_000, 0)),
    spinner: Math.round(clampFinite(rawDeaths.spinner, 0, 5_000_000, 0)),
    barbed: Math.round(clampFinite(rawDeaths.barbed, 0, 5_000_000, 0)),
    fire: Math.round(clampFinite(rawDeaths.fire, 0, 5_000_000, 0)),
    crossbow: Math.round(clampFinite(rawDeaths.crossbow, 0, 5_000_000, 0)),
    mine: Math.round(clampFinite(rawDeaths.mine, 0, 5_000_000, 0)),
    bomb: Math.round(clampFinite(rawDeaths.bomb, 0, 5_000_000, 0)),
    blackhole: Math.round(clampFinite(rawDeaths.blackhole, 0, 5_000_000, 0)),
  };

  const rawCards =
    obj.cardStats && typeof obj.cardStats === 'object'
      ? (obj.cardStats as Record<string, unknown>)
      : {};
  const cardStats: Partial<Record<BuildableBlockKind, RlCardOutcomeStat>> = {};
  for (const entry of BUILDABLE_CATALOG) {
    const cs = rawCards[entry.kind];
    if (cs && typeof cs === 'object') {
      const cObj = cs as Record<string, unknown>;
      cardStats[entry.kind] = {
        picks: Math.round(clampFinite(cObj.picks, 0, 5_000_000, 0)),
        wins: Math.round(clampFinite(cObj.wins, 0, 5_000_000, 0)),
      };
    }
  }

  const hallOfFame: RlPolicy[] = [];
  if (Array.isArray(obj.hallOfFame)) {
    for (const snap of obj.hallOfFame.slice(0, 4)) {
      hallOfFame.push(sanitizeRlPolicy(snap));
    }
  }

  const recentHistory: RlTrainingHistoryEntry[] = [];
  if (Array.isArray(obj.recentHistory)) {
    for (const item of obj.recentHistory.slice(-16)) {
      if (!item || typeof item !== 'object') continue;
      const it = item as Record<string, unknown>;
      const winner =
        it.winner === 'champion' || it.winner === 'challenger' || it.winner === 'draw'
          ? it.winner
          : 'draw';
      recentHistory.push({
        generation: Math.round(clampFinite(it.generation, 1, 1_000_000, 1)),
        winner,
        durationSec: Number(clampFinite(it.durationSec, 0, 600, 10).toFixed(2)),
        promotedChallenger: Boolean(it.promotedChallenger),
        championReturn: Number(clampFinite(it.championReturn, -20, 20, 0).toFixed(3)),
        challengerReturn: Number(clampFinite(it.challengerReturn, -20, 20, 0).toFixed(3)),
        avgProgressMeters: Number(clampFinite(it.avgProgressMeters, 0, 60, 0).toFixed(2)),
      });
    }
  }

  return {
    version: 3,
    generation: Math.round(clampFinite(obj.generation, 1, 1_000_000, 1)),
    totalMatches: Math.round(clampFinite(obj.totalMatches, 0, 5_000_000, 0)),
    championWins: Math.round(clampFinite(obj.championWins, 0, 5_000_000, 0)),
    challengerWins: Math.round(clampFinite(obj.challengerWins, 0, 5_000_000, 0)),
    draws: Math.round(clampFinite(obj.draws, 0, 5_000_000, 0)),
    avgWinDurationSec: Number(clampFinite(obj.avgWinDurationSec, 0, 600, 0).toFixed(2)),
    avgProgressMeters: Number(clampFinite(obj.avgProgressMeters, 0, 60, 0).toFixed(2)),
    avgBaselineReturn: Number(clampFinite(obj.avgBaselineReturn, -20, 20, 0).toFixed(3)),
    lastMatchReturn: Number(clampFinite(obj.lastMatchReturn, -20, 20, 0).toFixed(3)),
    totalPolicyUpdates: Math.round(clampFinite(obj.totalPolicyUpdates, 0, 50_000_000, 0)),
    champion: sanitizeRlPolicy(obj.champion),
    challenger: sanitizeRlPolicy(obj.challenger),
    hallOfFame,
    deathStats,
    cardStats,
    recentHistory,
    updatedAtIso:
      typeof obj.updatedAtIso === 'string' && obj.updatedAtIso.length > 0
        ? obj.updatedAtIso
        : def.updatedAtIso,
  };
}

export function softmaxPairProb(logitA: number, logitB: number, temp: number = 1.0): number {
  const scale = 1 / Math.max(0.15, temp);
  const diff = clampFinite((logitA - logitB) * scale, -12, 12, 0);
  return 1 / (1 + Math.exp(-diff));
}

export function selectMoveActionFromPolicy<K extends RlMoveState>(
  policy: RlPolicy,
  state: K,
  actionA: keyof RlPolicy['moveLogits'][K] & string,
  actionB: keyof RlPolicy['moveLogits'][K] & string,
  rng: () => number,
  traceCounts?: Record<string, number>,
): keyof RlPolicy['moveLogits'][K] & string {
  const pair = policy.moveLogits[state] as Record<string, number>;
  const logitA = pair[actionA] ?? 0;
  const logitB = pair[actionB] ?? 0;
  const eps = clampFinite(policy.epsilon, 0, 1, 0);

  let chosen: string;
  if (eps > 0.01 && rng() < eps) {
    // Exploration: uniform random sample between tactical actions
    chosen = rng() < 0.5 ? actionA : actionB;
  } else if (eps <= 0.01) {
    // Pure learned exploitation when deployed in Solo/Watch matches
    chosen = logitA >= logitB ? actionA : actionB;
  } else {
    // Softmax stochastic actor policy during RL self-play training
    const pA = softmaxPairProb(logitA, logitB, 0.75);
    chosen = rng() < pA ? actionA : actionB;
  }

  if (traceCounts) {
    const key = `${state}:${chosen}`;
    traceCounts[key] = (traceCounts[key] ?? 0) + 1;
  }
  return chosen as keyof RlPolicy['moveLogits'][K] & string;
}

export function selectPlatformTacticFromPolicy(
  policy: RlPolicy,
  hasObstacleAhead: boolean,
  rng: () => number,
): RlPlatformTactic {
  const eps = clampFinite(policy.epsilon, 0, 1, 0);
  if (eps > 0.01 && rng() < eps) {
    const pool: RlPlatformTactic[] = hasObstacleAhead
      ? ['flank_lateral', 'dash_gap', 'safe_close']
      : ['dash_gap', 'safe_close', 'flank_lateral'];
    return pool[Math.floor(rng() * pool.length)];
  }
  const t = policy.placementTactics;
  const flankScore = t.flank_lateral + (hasObstacleAhead ? 0.9 : -0.4);
  if (flankScore >= t.dash_gap && flankScore >= t.safe_close && hasObstacleAhead) {
    return 'flank_lateral';
  }
  return t.dash_gap >= t.safe_close ? 'dash_gap' : 'safe_close';
}

export function selectTrapTacticFromPolicy(
  policy: RlPolicy,
  rng: () => number,
): RlTrapTactic {
  const eps = clampFinite(policy.epsilon, 0, 1, 0);
  if (eps > 0.01 && rng() < eps) {
    const pool: RlTrapTactic[] = ['enemy_tip', 'center_choke', 'goal_defense'];
    return pool[Math.floor(rng() * pool.length)];
  }
  const t = policy.placementTactics;
  if (t.enemy_tip >= t.center_choke && t.enemy_tip >= t.goal_defense) return 'enemy_tip';
  if (t.center_choke >= t.goal_defense) return 'center_choke';
  return 'goal_defense';
}
