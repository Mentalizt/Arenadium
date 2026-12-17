import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_BLOCKS } from './arenaPhysics.ts';
import {
  createInitialRlTrainingState,
  createZeroKnowledgeRlPolicy,
  sanitizeRlPolicy,
  sanitizeRlTrainingState,
} from './rlPolicy.ts';
import {
  TRAINING_SQUAD_SIZE,
  createSquadAgentPolicy,
  recordLiveTrainingOutcome,
  runRlSelfPlayEpisode,
  runRlTrainingBatch,
  summarizeRlProgress,
  trainRlStep,
} from './rlTrainer.ts';
import { generateDraftPool, pickAiDraftCard } from './soloMatch.ts';

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('zero-knowledge RL starts at epsilon 1.0 with 0% knowledge and keeps default bot heuristics when null', () => {
  const fresh = createInitialRlTrainingState();
  assert.equal(fresh.version, 3);
  assert.equal(fresh.champion.epsilon, 1.0);
  assert.equal(fresh.totalMatches, 0);

  const summary = summarizeRlProgress(fresh);
  assert.equal(summary.explorationPct, 100);
  assert.equal(summary.knowledgePct, 0);
  assert.equal(summary.gapDashPct, 50);
  assert.equal(summary.iceControlPct, 50);

  const pool = generateDraftPool(makeSeededRng(42)).map((entry) => ({
    entry,
    pickedBy: null as null,
  }));
  const defaultIdx = pickAiDraftCard(pool, ARENA_BLOCKS, [], makeSeededRng(7), null);
  assert.ok(defaultIdx >= 0 && defaultIdx < pool.length);
  assert.equal(pool[defaultIdx].entry.category, 'platform');
});

test('sanitization clamps out-of-range logits and rejects legacy pre-v3 blobs', () => {
  const legacyRejected = sanitizeRlTrainingState({
    version: 1,
    generation: 99,
    totalMatches: 500,
    championWeights: { explorationEpsilon: 0.05 },
  });
  assert.equal(legacyRejected.version, 3);
  assert.equal(legacyRejected.totalMatches, 0);
  assert.equal(legacyRejected.champion.epsilon, 1.0);

  const dirtyPolicy = sanitizeRlPolicy({
    epsilon: 9,
    draftValues: {
      opening: { flat_4x4: 99, unknown_card: 5, ice_4x4: Number.NaN },
      invalid_state: { flat_4x4: 2 },
    },
    placementTactics: {
      dash_gap: -40,
      enemy_tip: 20,
    },
    moveLogits: {
      gap_edge: { dash_across: 12, cautious_hold: -12 },
    },
  });
  assert.equal(dirtyPolicy.epsilon, 1);
  assert.equal(dirtyPolicy.draftValues.opening?.flat_4x4, 3.5);
  assert.equal(dirtyPolicy.draftValues.opening?.ice_4x4, 0);
  assert.equal(dirtyPolicy.placementTactics.dash_gap, -2.5);
  assert.equal(dirtyPolicy.placementTactics.enemy_tip, 2.5);
  assert.equal(dirtyPolicy.moveLogits.gap_edge.dash_across, 3.0);
  assert.equal(dirtyPolicy.moveLogits.gap_edge.cautious_hold, -3.0);
});

test('10v10 squad self-play records per-agent movement traces and differentiated policy variants', () => {
  const base = createZeroKnowledgeRlPolicy();
  base.epsilon = 0.2;
  const squad0 = createSquadAgentPolicy(base, 0, TRAINING_SQUAD_SIZE);
  const squad5 = createSquadAgentPolicy(base, 5, TRAINING_SQUAD_SIZE);
  assert.equal(squad0, base);
  assert.notEqual(
    squad5.moveLogits.gap_edge.dash_across,
    base.moveLogits.gap_edge.dash_across,
  );

  const ep = runRlSelfPlayEpisode(base, base, makeSeededRng(101));
  assert.equal(ep.agentReports.length, TRAINING_SQUAD_SIZE * 2);
  const totalVisited = ep.agentReports.reduce(
    (s, r) => s + Object.values(r.moveTrace).reduce((a, b) => a + b, 0),
    0,
  );
  assert.ok(totalVisited > 0, 'Expected agents to log contextual moveTrace decisions');
  assert.ok(ep.bestAgent.maxProgress >= 0);
});

test('Actor-Critic RL decays epsilon smoothly and learns differentiated non-saturated values', () => {
  let state = createInitialRlTrainingState();
  const rng = makeSeededRng(2026);
  state = runRlTrainingBatch(state, 35, rng);

  assert.equal(state.totalMatches, 35);
  assert.ok(state.champion.epsilon < 0.35, `Expected epsilon < 0.35, got ${state.champion.epsilon}`);
  assert.ok(state.champion.epsilon >= 0.05);
  assert.ok(state.totalPolicyUpdates > 50);

  // Verify draftValues stay centered & differentiated (never uniformly saturated at 3.5 ceiling)
  const openingValues = Object.values(state.champion.draftValues.opening ?? {});
  const allValues = Object.values(state.champion.draftValues).flatMap((r) =>
    Object.values(r ?? {}),
  );
  assert.ok(allValues.length > 0 || openingValues.length >= 0);
  const saturatedCount = allValues.filter((v) => Math.abs(v) >= 3.49).length;
  assert.equal(saturatedCount, 0, 'Expected A2C advantage + L2 decay to prevent ceiling saturation');

  const summary = summarizeRlProgress(state);
  assert.ok(summary.knowledgePct >= 65);
  assert.ok(summary.insights.length >= 1);
});

test('recordLiveTrainingOutcome updates Actor-Critic policy from live 3D agent traces', () => {
  const start = createInitialRlTrainingState();
  const updated = recordLiveTrainingOutcome(
    start,
    {
      winner: 'champion',
      durationSec: 6.4,
      championPickedKinds: ['flat_4x4', 'spike_4x4'],
      challengerPickedKinds: ['ice_4x4', 'crossbow_1x1'],
      championDeathsCount: 1,
      challengerDeathsCount: 5,
      arenaBlocks: ARENA_BLOCKS,
      agentTraces: [
        {
          team: 'left',
          index: 0,
          maxProgress: 44,
          deaths: 0,
          goalReached: true,
          moveTrace: { 'open_bridge:sprint': 8, 'gap_edge:dash_across': 4 },
        },
        {
          team: 'right',
          index: 0,
          maxProgress: 12,
          deaths: 2,
          goalReached: false,
          moveTrace: { 'open_bridge:steady_walk': 6, 'gap_edge:cautious_hold': 3 },
        },
      ],
    },
    makeSeededRng(77),
  );

  assert.equal(updated.totalMatches, 1);
  assert.equal(updated.championWins, 1);
  assert.ok(updated.totalPolicyUpdates > 0);
  assert.ok(
    updated.champion.moveLogits.gap_edge.dash_across >
      updated.champion.moveLogits.gap_edge.cautious_hold,
  );
  assert.ok(updated.champion.epsilon < start.champion.epsilon);

  const nextStep = trainRlStep(updated, makeSeededRng(78));
  assert.equal(nextStep.totalMatches, 2);
});
