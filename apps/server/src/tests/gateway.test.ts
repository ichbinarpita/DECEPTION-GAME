import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ClientMatchSnapshot,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@deception/shared';
import {
  createDeceptionServer,
  type DeceptionServerHandle,
} from '../gateway/socketServer.js';
import type { InMemoryEventStore } from '../db/EventStore.js';

type TypedClient = Socket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<T>(
  socket: TypedClient,
  event: keyof ServerToClientEvents,
  timeoutMs = 5_000
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for socket event "${String(event)}"`)),
      timeoutMs
    );
    (socket as unknown as Socket).once(event as string, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function assertZeroLeakSnapshot(snap: ClientMatchSnapshot, isSaboteur: boolean): void {
  const json = JSON.stringify(snap);
  expect(json).not.toContain('"trueType"');
  expect(json).not.toContain('"forgedBy"');
  expect(json).not.toContain('"originalFields"');
  expect(json).not.toContain('"sourceEventId"');
  expect(json).not.toContain('"ALTERED"');
  for (const pub of snap.publicPlayers) {
    expect('role' in pub).toBe(false);
    expect('team' in pub).toBe(false);
    expect('disruptionEnergy' in pub).toBe(false);
  }
  if (!isSaboteur) {
    expect(snap.myState.disruptionEnergy).toBeUndefined();
    expect(json).not.toContain('"SABOTEUR"');
  }
}

async function postJson<T>(
  url: string,
  body: unknown,
  token?: string
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

describe('DECEPTION Sprint 2 — Express + Socket.IO Gateway Integration', () => {
  let server: DeceptionServerHandle | null = null;
  const openClients: TypedClient[] = [];

  afterEach(async () => {
    for (const c of openClients) {
      if (c.connected) c.disconnect();
    }
    openClients.length = 0;
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('handles Guest JWT auth, 6-char room join, zero-leak snapshots, Zod validation, idempotency, rate limit, and reconnect recovery', async () => {
    server = await createDeceptionServer({
      tickIntervalMs: 80,
      socketRateCapacity: 6,
      socketRateRefillPerSec: 2,
    });
    const port = await server.listen(0);
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Health check confirms in-memory fallback DB mode
    const healthRes = await fetch(`${baseUrl}/health`);
    const health = (await healthRes.json()) as { ok: boolean; dbMode: string };
    expect(health.ok).toBe(true);
    expect(health.dbMode).toBe('memory');

    // 2. Zod rejects malformed guest login
    const badGuest = await postJson<{ error: string }>(`${baseUrl}/auth/guest`, {
      displayName: 'A',
    });
    expect(badGuest.status).toBe(400);
    expect(badGuest.data.error).toBe('VALIDATION_ERROR');

    // 3. Issue 4 Guest JWTs
    const players: Array<{
      userId: string;
      displayName: string;
      token: string;
      reconnectToken?: string;
    }> = [];
    for (let i = 1; i <= 4; i++) {
      const { status, data } = await postJson<{
        user: { id: string; displayName: string };
        token: string;
      }>(`${baseUrl}/auth/guest`, { displayName: `Agent${i}` });
      expect(status).toBe(201);
      players.push({
        userId: data.user.id,
        displayName: data.user.displayName,
        token: data.token,
      });
    }

    // 4. Host creates private room with 6-character code & updates Chaos Preset
    const createRes = await postJson<{
      room: { roomCode: string; preset: string };
      reconnectToken: string;
    }>(`${baseUrl}/rooms`, { preset: 'STANDARD' }, players[0]!.token);
    expect(createRes.status).toBe(201);
    const roomCode = createRes.data.room.roomCode;
    expect(roomCode).toMatch(/^[A-Z2-9]{6}$/);
    players[0]!.reconnectToken = createRes.data.reconnectToken;

    const presetRes = await postJson<{ room: { preset: string } }>(
      `${baseUrl}/rooms/${roomCode}/preset`,
      { preset: 'GLASS_HOUSE' },
      players[0]!.token
    );
    expect(presetRes.status).toBe(200);
    expect(presetRes.data.room.preset).toBe('GLASS_HOUSE');

    // 5. Players 2..4 join by 6-char code and mark ready
    for (let i = 1; i < 4; i++) {
      const joinRes = await postJson<{
        room: { players: Array<{ userId: string }> };
        reconnectToken: string;
      }>(`${baseUrl}/rooms/${roomCode}/join`, {}, players[i]!.token);
      expect(joinRes.status).toBe(200);
      players[i]!.reconnectToken = joinRes.data.reconnectToken;

      const readyRes = await postJson<{ room: { players: Array<{ isReady: boolean }> } }>(
        `${baseUrl}/rooms/${roomCode}/ready`,
        { isReady: true },
        players[i]!.token
      );
      expect(readyRes.status).toBe(200);
    }

    // 6. Connect all 4 real Socket.IO clients
    const clients: TypedClient[] = players.map((p) => {
      const socket: TypedClient = createClient(baseUrl, {
        auth: { token: p.token },
        transports: ['websocket'],
      });
      openClients.push(socket);
      return socket;
    });
    await Promise.all(
      clients.map(
        (c) =>
          new Promise<void>((resolve) => {
            if (c.connected) resolve();
            else c.once('connect', () => resolve());
          })
      )
    );

    // 7. Prepare snapshot listeners & start match with fast BRIEFING for integration test
    const snapshotPromises = clients.map((c) =>
      waitForEvent<ClientMatchSnapshot>(c, 'match:snapshot')
    );

    const roomRecord = server.roomService.getRoomByCode(roomCode)!;
    await server.roomService.startMatch(roomCode, players[0]!.userId, {
      seed: 777,
      config: {
        phaseDurations: {
          briefingMs: 120,
          missionMs: 30_000,
          evidenceMs: 500,
          discussionMs: 10_000,
          votingMs: 5_000,
          resolutionMs: 500,
        },
      },
    });

    const initialSnapshots = await Promise.all(snapshotPromises);
    expect(initialSnapshots).toHaveLength(4);

    // Assert zero data leaks across ALL 4 live client sockets
    let crewIdx = -1;
    for (let i = 0; i < initialSnapshots.length; i++) {
      const snap = initialSnapshots[i]!;
      const isSab = snap.myState.team === 'SABOTEUR';
      assertZeroLeakSnapshot(snap, isSab);
      expect(snap.preset).toBe('GLASS_HOUSE');
      if (!isSab && crewIdx === -1) crewIdx = i;
    }
    expect(crewIdx).toBeGreaterThanOrEqual(0);

    // Wait for BRIEFING -> MISSION auto-transition from authoritative timer loop
    await new Promise((r) => setTimeout(r, 400));
    expect(roomRecord.engine!.getPhase()).toBe('MISSION');

    // 8. Zod rejects malformed Socket.IO payload cleanly
    const crewSocket = clients[crewIdx]!;
    const badMoveErr = waitForEvent<{ code: string }>(crewSocket, 'match:error');
    (crewSocket as unknown as Socket).emit('action:move', {
      clientActionId: 'bad_zod_1',
      targetRoom: 'AIRLOCK',
    });
    const errPayload = await badMoveErr;
    expect(errPayload.code).toBe('VALIDATION_ERROR');

    // 9. Duplicate-action idempotency (same clientActionId submitted twice!)
    const snapAfterFirst = waitForEvent<ClientMatchSnapshot>(crewSocket, 'match:snapshot');
    crewSocket.emit('action:task_submit', {
      clientActionId: 'idem_task_uuid_1',
      missionId: 'HUB_RELAY_SYNC',
      solutionHash: 'hash_valid',
      elapsedMs: 4_000,
    });
    const firstDoneSnap = await snapAfterFirst;
    const progressOnce = firstDoneSnap.facilityProgress;
    expect(progressOnce).toBeGreaterThan(0);

    // Re-send exact same actionId (simulating flaky mobile retry)
    crewSocket.emit('action:task_submit', {
      clientActionId: 'idem_task_uuid_1',
      missionId: 'HUB_RELAY_SYNC',
      solutionHash: 'hash_valid',
      elapsedMs: 4_000,
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(roomRecord.engine!.getSnapshotForPlayer(players[crewIdx]!.userId).facilityProgress).toBe(
      progressOnce
    );

    // EventStore (in-memory fallback) recorded the GroundTruth TASK_COMPLETE event
    const memStore = server.eventStore as InMemoryEventStore;
    const persistedGt = await memStore.getGroundTruthLog(roomRecord.matchId!);
    expect(persistedGt.some((e) => e.type === 'TASK_COMPLETE')).toBe(true);

    // 10. Disconnect & Reconnect Recovery via reconnectToken!
    crewSocket.disconnect();
    await new Promise((r) => setTimeout(r, 120));
    expect(roomRecord.members.get(players[crewIdx]!.userId)?.isConnected).toBe(false);

    const reconnectedSocket: TypedClient = createClient(baseUrl, {
      auth: { reconnectToken: players[crewIdx]!.reconnectToken },
      transports: ['websocket'],
    });
    openClients.push(reconnectedSocket);

    const hydratedSnapPromise = waitForEvent<ClientMatchSnapshot>(
      reconnectedSocket,
      'match:snapshot'
    );
    const hydratedSnap = await hydratedSnapPromise;
    expect(hydratedSnap.matchId).toBe(roomRecord.matchId);
    expect(hydratedSnap.myState.playerId).toBe(players[crewIdx]!.userId);
    expect(hydratedSnap.facilityProgress).toBe(progressOnce);
    assertZeroLeakSnapshot(hydratedSnap, false);
    expect(roomRecord.members.get(players[crewIdx]!.userId)?.isConnected).toBe(true);

    // 11. Token bucket rate limit fires on spam bursts
    const rateErrPromise = new Promise<{ code: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for RATE_LIMITED')), 5_000);
      const handler = (err: { code: string }) => {
        if (err.code === 'RATE_LIMITED') {
          clearTimeout(timer);
          reconnectedSocket.off('match:error', handler);
          resolve(err);
        }
      };
      reconnectedSocket.on('match:error', handler);
    });
    for (let s = 0; s < 12; s++) {
      reconnectedSocket.emit('chat:message', {
        clientActionId: `spam_${s}`,
        text: 'ping',
      });
    }
    const rateErr = await rateErrPromise;
    expect(rateErr.code).toBe('RATE_LIMITED');
  });
});
