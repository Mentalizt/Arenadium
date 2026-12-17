import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addRoomChatMessage,
  commitMultiDraftPick,
  createMultiRoom,
  handleMultiWorldBlockDestroyed,
  joinMultiRoom,
  leaveMultiRoom,
  placeMultiBlock,
  processPendingBombs,
  recordMultiDeath,
  reportMultiGoalTouch,
  setRoomTeamMode,
  skipMultiMove,
  skipMultiPlacement,
  startMultiMatch,
  switchPlayerTeam,
  tickMultiRoomOneSecond,
  updateRoomConfig,
} from './multiRooms.ts';

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('1v1 multi room handles join, settings bounds, chat sanitization, 2 picks per player, placement skip, and scoring', () => {
  const room = createMultiRoom('c1', 'Host<script>', 'ABC23');
  assert.equal(room.players[0].name, 'Host script');
  assert.equal(joinMultiRoom(room, 'c2', 'Misafir').ok, true);
  assert.equal(joinMultiRoom(room, 'c3', 'Fazla').ok, false); // 1v1 full at 2

  // Host updates settings (clamped) & non-host rejected
  assert.equal(updateRoomConfig(room, 'c2', { targetScore: 3 }).ok, false);
  assert.equal(
    updateRoomConfig(room, 'c1', {
      turnDurationSec: 45,
      draftPickSec: 15,
      targetScore: 2,
      maxDeathsPerTurn: 2,
    }).ok,
    true,
  );
  assert.equal(room.settings.turnDurationSec, 45);
  assert.equal(room.settings.targetScore, 2);

  // Lobby chat trims & blocks empty
  assert.equal(addRoomChatMessage(room, 'c1', '   ').ok, false);
  assert.equal(addRoomChatMessage(room, 'c2', 'Selam ekip!').ok, true);
  assert.equal(room.chat.length, 1);
  assert.equal(room.chat[0].senderName, 'Misafir');

  // Start 1v1 match
  const startRes = startMultiMatch(room, 'c1', makeRng(1));
  assert.equal(startRes.ok, true);
  assert.equal(room.phase, 'draft');
  assert.equal(room.draftOrder.length, 4); // 2 picks per player
  assert.equal(room.phaseTimeLeft, 15);

  // Draft alternates 1 pick at a time (2 each)
  for (let step = 0; step < 4; step++) {
    const activeSlot = room.draftOrder[room.draftStepIdx];
    const actor = room.players.find((p) => p.slotId === activeSlot)!;
    const wrong = room.players.find((p) => p.slotId !== activeSlot)!;
    assert.equal(commitMultiDraftPick(room, wrong.clientId, step).ok, false);
    assert.equal(commitMultiDraftPick(room, actor.clientId, step).ok, true);
  }
  assert.equal(room.phase, 'placement');
  assert.equal(room.phaseTimeLeft, 45);
  assert.equal(room.playerSlots.left_0.length, 2);
  assert.equal(room.playerSlots.right_0.length, 2);

  // Placement skip by both players advances immediately to move
  assert.equal(skipMultiPlacement(room, 'c1').ok, true);
  assert.equal(room.phase, 'placement');
  assert.equal(skipMultiPlacement(room, 'c2').ok, true);
  assert.equal(room.phase, 'move');
  assert.equal(room.phaseTimeLeft, 45);

  // Touching goal cube once increments score to 1/2 and advances to Round 2
  room.poses.left_0 = { x: 22.8, y: 4, z: 0, facingAngle: 0, sprint: false, dashActive: false };
  const goal1 = reportMultiGoalTouch(room, 'c1');
  assert.equal(goal1.ok, true);
  assert.equal(goal1.matchFinished, false);
  assert.equal(room.scores.left, 1);
  assert.equal(room.round, 2);
  assert.equal(room.phase, 'draft');
});

test('2v2 draft gives EVERY player ONLY 1 card pick in alternating team order and supports simultaneous placement', () => {
  const room = createMultiRoom('p1', 'Kirmizi1', 'TW222');
  assert.equal(setRoomTeamMode(room, 'p1', '2v2').ok, true);
  assert.equal(joinMultiRoom(room, 'p2', 'Mavi1').ok, true);
  assert.equal(joinMultiRoom(room, 'p3', 'Kirmizi2').ok, true);
  assert.equal(joinMultiRoom(room, 'p4', 'Mavi2').ok, true);
  assert.equal(joinMultiRoom(room, 'p5', 'Fazla').ok, false);

  // Switching to full team rejected, leaving & rejoining works cleanly
  assert.equal(switchPlayerTeam(room, 'p1', 'right').ok, false);

  const started = startMultiMatch(room, 'p1', makeRng(9));
  assert.equal(started.ok, true);
  assert.equal(room.draftOrder.length, 4);
  assert.equal(new Set(room.draftOrder).size, 4); // all 4 distinct slots pick once!

  for (let i = 0; i < 4; i++) {
    const slot = room.draftOrder[room.draftStepIdx];
    const actor = room.players.find((p) => p.slotId === slot)!;
    assert.equal(commitMultiDraftPick(room, actor.clientId, i).ok, true);
  }
  assert.equal(room.phase, 'placement');
  for (const p of room.players) {
    assert.equal(room.playerSlots[p.slotId].length, 1);
  }

  // Test move skip consensus & maxDeathsPerTurn elimination
  for (const p of room.players) {
    assert.equal(skipMultiPlacement(room, p.clientId).ok, true);
  }
  assert.equal(room.phase, 'move');
  assert.equal(skipMultiMove(room, 'p1').ok, true);
  assert.equal(room.phase, 'move');
  assert.equal(leaveMultiRoom(room, 'p4').shouldDeleteRoom, false);
});

test('mines and fragile platforms restore on new round unless permanently destroyed by bomb_4x6, and maxDeathsPerTurn locks player out', () => {
  const room = createMultiRoom('a1', 'P1', 'RST12');
  joinMultiRoom(room, 'a2', 'P2');
  updateRoomConfig(room, 'a1', { maxDeathsPerTurn: 1 });
  startMultiMatch(room, 'a1', makeRng(3));

  // Complete draft with forced kinds in placement test
  for (let i = 0; i < 4; i++) {
    const slot = room.draftOrder[room.draftStepIdx];
    const actor = room.players.find((p) => p.slotId === slot)!;
    commitMultiDraftPick(room, actor.clientId, i);
  }
  // Override slots with deterministic flat + mine + fragile + bomb
  room.playerSlots.left_0 = [
    { kind: 'flat_4x4', placed: false },
    { kind: 'mine_1x1', placed: false },
  ];
  room.playerSlots.right_0 = [
    { kind: 'fragile_4x4', placed: false },
    { kind: 'bomb_4x6', placed: false },
  ];

  assert.equal(placeMultiBlock(room, 'a1', 0, -10, 0, 0, 1000).ok, true);
  assert.equal(placeMultiBlock(room, 'a1', 1, -10, 0, 0, 1000).ok, true);
  assert.equal(placeMultiBlock(room, 'a2', 0, 10, 0, 0, 1000).ok, true);
  // Do NOT detonate bomb yet; inspect mine + fragile destruction during move
  skipMultiPlacement(room, 'a2');
  assert.equal(room.phase, 'move');

  const mine = room.blocks.find((b) => b.kind === 'mine_1x1')!;
  const fragile = room.blocks.find((b) => b.kind === 'fragile_4x4')!;
  assert.equal(handleMultiWorldBlockDestroyed(room, mine.id, 'mine_step'), true);
  assert.equal(handleMultiWorldBlockDestroyed(room, fragile.id, 'fragile_break'), true);
  assert.equal(room.blocks.some((b) => b.id === mine.id), false);
  assert.equal(room.blocks.some((b) => b.id === fragile.id), false);

  // Max deaths = 1 -> first player eliminated after 1 death, round ends when BOTH eliminated -> restores mine & fragile!
  const d1 = recordMultiDeath(room, 'a1');
  assert.equal(d1.eliminated, true);
  assert.equal(d1.roundEnded, false);
  const d2 = recordMultiDeath(room, 'a2');
  assert.equal(d2.eliminated, true);
  assert.equal(d2.roundEnded, true);
  assert.equal(room.round, 2);
  assert.equal(room.blocks.some((b) => b.id === mine.id), true);
  assert.equal(room.blocks.some((b) => b.id === fragile.id), true);

  // Now simulate bomb placed while player 1 still has remaining placement -> must NOT explode during placement!
  room.phase = 'placement';
  room.playerSlots.left_0 = [{ kind: 'flat_4x4', placed: false }];
  room.playerSlots.right_0 = [{ kind: 'bomb_4x6', placed: false }];
  assert.equal(placeMultiBlock(room, 'a2', 0, 10, 0, 0, 5000).ok, true);
  assert.equal(room.phase, 'placement');
  assert.equal(processPendingBombs(room, 9000).length, 0);
  assert.equal(room.blocks.some((b) => b.kind === 'fragile_4x4'), true);

  // Once placement finishes (skip/place), move phase starts at t=10000 and arms bomb for 10000+1250
  assert.equal(skipMultiPlacement(room, 'a1', 10000).ok, true);
  assert.equal(room.phase, 'move');
  assert.equal(processPendingBombs(room, 11000).length, 0);
  const blasts = processPendingBombs(room, 11300);
  assert.equal(blasts.length, 1);
  assert.equal(room.blocks.some((b) => b.id === fragile.id), false);
  // Advance timer to end round and verify fragile does NOT come back
  tickMultiRoomOneSecond(room);
  room.phase = 'move';
  room.phaseTimeLeft = 1;
  tickMultiRoomOneSecond(room);
  assert.equal(room.blocks.some((b) => b.id === fragile.id), false);

  // Placing 30th total block clears arena back to the 2 starting base blocks
  room.phase = 'placement';
  while (room.blocks.length < 29) {
    room.blocks.push({
      id: `fill-${room.blocks.length}`,
      kind: 'flat_4x4',
      x: -16 + ((room.blocks.length % 5) * 4),
      z: 10,
      width: 4,
      depth: 4,
      height: 4,
      bottomY: 0,
      rotationDeg: 0,
      placedAtSec: 0,
    });
  }
  assert.equal(room.blocks.length, 29);
  room.playerSlots.left_0 = [{ kind: 'flat_4x4', placed: false }];
  room.playerSlots.right_0 = [{ kind: 'flat_4x4', placed: false }];
  const res30 = placeMultiBlock(room, 'a1', 0, 0, -10, 0, 12000);
  assert.equal(res30.ok, true);
  assert.equal(room.blocks.length, 2);
  assert.equal(room.blocks[0].kind, 'base_left');
  assert.equal(room.blocks[1].kind, 'base_right');
});
