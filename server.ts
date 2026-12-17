import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { type BlockRotationDeg } from './src/game/arenaPhysics.ts';
import {
  type RlTrainingState,
  createInitialRlTrainingState,
  sanitizeRlTrainingState,
} from './src/game/rlPolicy.ts';
import { summarizeRlProgress } from './src/game/rlTrainer.ts';
import { type TeamMode } from './src/game/soloMatch.ts';
import {
  type MultiRoomState,
  addRoomChatMessage,
  commitMultiDraftPick,
  createMultiRoom,
  generateRoomCode,
  handleMultiWorldBlockDestroyed,
  joinMultiRoom,
  leaveMultiRoom,
  placeMultiBlock,
  processPendingBombs,
  recordMultiDeath,
  reportMultiGoalTouch,
  returnMultiRoomToLobby,
  setRoomTeamMode,
  skipMultiMove,
  skipMultiPlacement,
  startMultiMatch,
  switchPlayerTeam,
  tickMultiRoomOneSecond,
  toPublicMultiRoomView,
  updateRoomConfig,
} from './src/server/multiRooms.ts';

interface ClientSocketMeta {
  clientId: string;
  roomCode: string | null;
}

const PORT = Number(process.env.PORT) || 3000;
const rooms = new Map<string, MultiRoomState>();
const socketMeta = new WeakMap<WebSocket, ClientSocketMeta>();
const roomSockets = new Map<string, Set<WebSocket>>();

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomState(room: MultiRoomState): void {
  const subs = roomSockets.get(room.code);
  if (!subs) return;
  const serialized = JSON.stringify({
    type: 'room_state',
    room: toPublicMultiRoomView(room),
  });
  for (const client of subs) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function broadcastRoomEvent(
  roomCode: string,
  payload: unknown,
  excludeWs?: WebSocket,
): void {
  const subs = roomSockets.get(roomCode);
  if (!subs) return;
  const serialized = JSON.stringify(payload);
  for (const client of subs) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function attachSocketToRoom(ws: WebSocket, code: string): void {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  if (meta.roomCode && meta.roomCode !== code) {
    detachSocketFromRoom(ws);
  }
  meta.roomCode = code;
  let set = roomSockets.get(code);
  if (!set) {
    set = new Set();
    roomSockets.set(code, set);
  }
  set.add(ws);
}

function detachSocketFromRoom(ws: WebSocket): void {
  const meta = socketMeta.get(ws);
  if (!meta || !meta.roomCode) return;
  const code = meta.roomCode;
  meta.roomCode = null;
  const set = roomSockets.get(code);
  if (set) {
    set.delete(ws);
    if (set.size === 0) roomSockets.delete(code);
  }
  const room = rooms.get(code);
  if (room) {
    const { shouldDeleteRoom } = leaveMultiRoom(room, meta.clientId);
    if (shouldDeleteRoom) {
      rooms.delete(code);
      roomSockets.delete(code);
    } else {
      broadcastRoomState(room);
    }
  }
}

function createUniqueRoomCode(): string {
  for (let i = 0; i < 32; i++) {
    const code = generateRoomCode();
    if (!rooms.has(code)) return code;
  }
  return `${generateRoomCode()}${Math.floor(Math.random() * 9)}`;
}

const RL_BRAIN_FILE = path.resolve(process.cwd(), 'data', 'rl-brain.json');

function readRlBrainFromDisk(): RlTrainingState {
  try {
    if (fs.existsSync(RL_BRAIN_FILE)) {
      const raw = fs.readFileSync(RL_BRAIN_FILE, 'utf8');
      return sanitizeRlTrainingState(JSON.parse(raw));
    }
  } catch {
    // Fallback to zero-knowledge initial RL state if unreadable
  }
  return createInitialRlTrainingState();
}

function writeRlBrainToDisk(state: RlTrainingState): void {
  const safe = sanitizeRlTrainingState(state);
  const summary = summarizeRlProgress(safe);
  fs.mkdirSync(path.dirname(RL_BRAIN_FILE), { recursive: true });
  fs.writeFileSync(
    RL_BRAIN_FILE,
    JSON.stringify({ ...safe, summary }, null, 2),
    'utf8',
  );
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '128kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rl-brain', (_req, res) => {
    const state = readRlBrainFromDisk();
    res.json({ ok: true, state });
  });

  app.post('/api/rl-brain', (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ ok: false, error: 'Invalid payload' });
      return;
    }
    const bodyRecord = req.body as Record<string, unknown>;
    const rawState =
      bodyRecord.state && typeof bodyRecord.state === 'object' && !Array.isArray(bodyRecord.state)
        ? bodyRecord.state
        : bodyRecord;
    const nextState = sanitizeRlTrainingState(rawState);
    try {
      writeRlBrainToDisk(nextState);
      res.json({ ok: true, state: nextState });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to save RL brain' });
    }
  });

  app.post('/api/rl-brain/reset', (_req, res) => {
    const fresh = createInitialRlTrainingState();
    try {
      writeRlBrainToDisk(fresh);
      res.json({ ok: true, state: fresh });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to reset RL brain' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 32 * 1024,
  });

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID();
    socketMeta.set(ws, { clientId, roomCode: null });
    sendJson(ws, { type: 'welcome', clientId });

    ws.on('message', (raw) => {
      const meta = socketMeta.get(ws);
      if (!meta) return;

      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(raw.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return;
        }
        msg = parsed as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', error: 'Invalid message format.' });
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'create_room') {
        detachSocketFromRoom(ws);
        const code = createUniqueRoomCode();
        const room = createMultiRoom(meta.clientId, String(msg.name ?? ''), code);
        rooms.set(code, room);
        attachSocketToRoom(ws, code);
        sendJson(ws, { type: 'joined', clientId: meta.clientId, room: toPublicMultiRoomView(room) });
        return;
      }

      if (type === 'join_room') {
        const rawCode = String(msg.code ?? '')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 8);
        const room = rooms.get(rawCode);
        if (!room) {
          sendJson(ws, { type: 'error', error: 'Room not found.' });
          return;
        }
        const res = joinMultiRoom(room, meta.clientId, String(msg.name ?? ''));
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error ?? 'Could not join room.' });
          return;
        }
        attachSocketToRoom(ws, room.code);
        sendJson(ws, { type: 'joined', clientId: meta.clientId, room: toPublicMultiRoomView(room) });
        broadcastRoomState(room);
        return;
      }

      if (type === 'leave_room') {
        detachSocketFromRoom(ws);
        sendJson(ws, { type: 'left' });
        return;
      }

      if (!meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;

      if (type === 'chat_send') {
        const res = addRoomChatMessage(room, meta.clientId, msg.text);
        if (!res.ok && res.error) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'switch_team') {
        const t = msg.team === 'right' ? 'right' : 'left';
        const res = switchPlayerTeam(room, meta.clientId, t);
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'set_team_mode') {
        const mode: TeamMode = msg.teamMode === '2v2' ? '2v2' : '1v1';
        const res = setRoomTeamMode(room, meta.clientId, mode);
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'update_config') {
        const settingsObj =
          msg.settings && typeof msg.settings === 'object'
            ? (msg.settings as Record<string, unknown>)
            : undefined;
        const seaMode =
          msg.seaMode === 'lava' ? 'lava' : msg.seaMode === 'water' ? 'water' : undefined;
        const res = updateRoomConfig(room, meta.clientId, settingsObj, seaMode);
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'start_match') {
        const res = startMultiMatch(room, meta.clientId);
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'return_lobby') {
        const res = returnMultiRoomToLobby(room, meta.clientId);
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'draft_pick') {
        const idx = Number(msg.cardIndex);
        const res = commitMultiDraftPick(room, meta.clientId, idx, false);
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'place_block') {
        const slotIndex = Number(msg.slotIndex);
        const x = Number(msg.x);
        const z = Number(msg.z);
        const rawRot = Number(msg.rotationDeg);
        const rotationDeg: BlockRotationDeg =
          rawRot === 90 || rawRot === 180 || rawRot === 270 ? rawRot : 0;
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        const res = placeMultiBlock(room, meta.clientId, slotIndex, x, z, rotationDeg);
        if (!res.ok) {
          sendJson(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'skip_placement') {
        const res = skipMultiPlacement(room, meta.clientId);
        if (res.ok) broadcastRoomState(room);
        return;
      }

      if (type === 'skip_move') {
        const res = skipMultiMove(room, meta.clientId);
        if (res.ok) broadcastRoomState(room);
        return;
      }

      if (type === 'pose') {
        const player = room.players.find((p) => p.clientId === meta.clientId);
        if (!player) return;
        const x = Number(msg.x);
        const y = Number(msg.y);
        const z = Number(msg.z);
        const facingAngle = Number(msg.facingAngle);
        if (
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          !Number.isFinite(z) ||
          !Number.isFinite(facingAngle)
        ) {
          return;
        }
        const clampedPose = {
          x: Math.max(-24, Math.min(24, x)),
          y: Math.max(-1, Math.min(12, y)),
          z: Math.max(-14, Math.min(14, z)),
          facingAngle,
          sprint: Boolean(msg.sprint),
          dashActive: Boolean(msg.dashActive),
        };
        room.poses[player.slotId] = clampedPose;
        broadcastRoomEvent(
          room.code,
          {
            type: 'player_pose',
            slotId: player.slotId,
            ...clampedPose,
          },
          ws,
        );
        return;
      }

      if (type === 'report_death') {
        const res = recordMultiDeath(room, meta.clientId);
        if (res.ok) {
          broadcastRoomState(room);
        }
        return;
      }

      if (type === 'report_goal') {
        const res = reportMultiGoalTouch(room, meta.clientId);
        if (res.ok) {
          broadcastRoomState(room);
        }
        return;
      }

      if (type === 'report_block_event') {
        const blockId = String(msg.blockId ?? '');
        const cause = msg.cause === 'mine_step' ? 'mine_step' : msg.cause === 'fragile_break' ? 'fragile_break' : null;
        if (!blockId || !cause) return;
        if (handleMultiWorldBlockDestroyed(room, blockId, cause)) {
          broadcastRoomState(room);
        }
      }
    });

    ws.on('close', () => {
      detachSocketFromRoom(ws);
    });
  });

  // 1-second authoritative phase countdowns & room idle cleanup
  setInterval(() => {
    const nowMs = Date.now();
    for (const [code, room] of rooms.entries()) {
      const anyConnected = room.players.some((p) => p.connected);
      if (!anyConnected || nowMs - room.lastActivityMs > 45 * 60 * 1000) {
        rooms.delete(code);
        roomSockets.delete(code);
        continue;
      }
      if (tickMultiRoomOneSecond(room)) {
        broadcastRoomState(room);
      }
    }
  }, 1000);

  // 100ms authoritative bomb fuse explosions
  setInterval(() => {
    const nowMs = Date.now();
    for (const room of rooms.values()) {
      if (room.pendingBombs.length === 0) continue;
      const blasted = processPendingBombs(room, nowMs);
      if (blasted.length > 0) {
        broadcastRoomEvent(room.code, { type: 'bomb_detonated', blasts: blasted });
        broadcastRoomState(room);
      }
    }
  }, 100);

  server.listen(PORT, '0.0.0.0', () => {
    // Server listening on PORT 3000
    if (!fs.existsSync(path.resolve(process.cwd(), 'src'))) {
      console.warn('Warning: src directory missing');
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
