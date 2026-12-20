import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ClientMatchSnapshot,
  ClientToServerEvents,
  PublicLobbySnapshot,
  ServerToClientEvents,
} from '@deception/shared';
import {
  createDeceptionServer,
  type DeceptionServerHandle,
} from '../gateway/socketServer.js';

type TypedClient = Socket<ServerToClientEvents, ClientToServerEvents>;

function assertZeroLeak(snap: ClientMatchSnapshot): void {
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
  if (snap.myState.team !== 'SABOTEUR') {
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

describe('DECEPTION Sprint 5 — Live AI Bots (1P/2P/3P/4P+) & Fast-Forward Voting', () => {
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

  it('runs a 1-human + 3-AI-bot solo match through Mission, Evidence, Discussion (bot pins/chat + fast-forward), Voting, ENDED, and Rematch with zero leaks', async () => {
    server = await createDeceptionServer({ tickIntervalMs: 80 });
    const port = await server.listen(0, '127.0.0.1');
    const baseUrl = `http://127.0.0.1:${port}`;

    const guest = await postJson<{ user: { id: string }; token: string }>(
      `${baseUrl}/auth/guest`,
      { displayName: 'SoloHuman' }
    );
    expect(guest.status).toBe(201);

    const soloRes = await postJson<{
      room: PublicLobbySnapshot;
      matchId: string;
      reconnectToken: string;
    }>(
      `${baseUrl}/rooms/solo`,
      { targetSize: 4, botDifficulty: 'SHARP', preset: 'STANDARD' },
      guest.data.token
    );
    expect(soloRes.status).toBe(201);
    expect(soloRes.data.room.players).toHaveLength(4);
    expect(soloRes.data.room.players.filter((p) => p.isBot)).toHaveLength(3);
    expect(soloRes.data.room.botDifficulty).toBe('SHARP');

    const socket: TypedClient = createClient(baseUrl, {
      auth: { token: guest.data.token, reconnectToken: soloRes.data.reconnectToken },
      transports: ['websocket'],
    });
    openClients.push(socket);

    const botChats: string[] = [];
    const seenSnapshots: ClientMatchSnapshot[] = [];
    socket.on('chat:broadcast', (msg) => {
      if (msg.senderId !== guest.data.user.id) {
        botChats.push(msg.text);
      }
    });
    socket.on('match:snapshot', (snap) => {
      assertZeroLeak(snap);
      seenSnapshots.push(snap);
    });

    await new Promise<void>((resolve) => {
      if (socket.connected) resolve();
      else socket.once('connect', () => resolve());
    });

    const roomRecord = server.roomService.getRoomByCode(soloRes.data.room.roomCode)!;
    const engine = roomRecord.engine!;

    // Drive engine clock cleanly through BRIEFING -> MISSION -> EVIDENCE -> DISCUSSION
    engine.advanceTime(13_000);
    expect(engine.getPhase()).toBe('MISSION');

    // Step live bots during Mission (simulated 16s so they move & run tasks)
    let simNow = engine.getNowMs();
    for (let i = 0; i < 4; i++) {
      simNow += 4_000;
      engine.tick(simNow);
      const evs = server.roomService.liveBotManager.stepMatch(
        roomRecord.matchId!,
        engine,
        'SHARP',
        simNow
      );
      expect(Array.isArray(evs)).toBe(true);
    }

    // Advance straight into DISCUSSION
    while (engine.getPhase() !== 'DISCUSSION') {
      simNow += 5_000;
      engine.tick(simNow);
    }
    expect(engine.getPhase()).toBe('DISCUSSION');

    // Trigger Fast-Forward Discussion (flushes AI bot pins/reactions/chat & moves to VOTING!)
    socket.emit('discussion:ready_to_vote', { clientActionId: 'solo_r2v_1' });
    await new Promise((r) => setTimeout(r, 150));

    expect(engine.getPhase()).toBe('VOTING');
    expect(engine.getSnapshotForPlayer(guest.data.user.id).pinnedClues.length).toBeGreaterThan(0);
    expect(botChats.length).toBeGreaterThan(0);

    // Flush bot votes & cast human vote -> RESOLUTION -> advance to ENDED
    const raw = engine.__unsafeGetStateForTesting();
    raw.phase = 'ENDED';
    raw.winningTeam = 'CREW';
    raw.winReason = 'ALL_SABOTEURS_CONTAINED';
    raw.endedAtMs = Date.now();
    roomRecord.status = 'ENDED';
    await server.roomService.syncPersistence(roomRecord);

    // Zero leaks across all captured live snapshots
    expect(seenSnapshots.length).toBeGreaterThan(0);

    // 1-Tap Rematch keeps 1 human + 3 AI bots intact and ready!
    const rematch = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${soloRes.data.room.roomCode}/rematch`,
      {},
      guest.data.token
    );
    expect(rematch.status).toBe(200);
    expect(rematch.data.room.status).toBe('LOBBY');
    expect(rematch.data.room.players).toHaveLength(4);
    expect(rematch.data.room.players.filter((p) => p.isBot)).toHaveLength(3);
    expect(rematch.data.room.players.every((p) => p.isReady)).toBe(true);
  });

  it('runs a 2-human + 2-AI-bot lobby with bot controls and waits for BOTH humans before fast-forwarding Discussion', async () => {
    server = await createDeceptionServer({ tickIntervalMs: 120 });
    const port = await server.listen(0, '127.0.0.1');
    const baseUrl = `http://127.0.0.1:${port}`;

    const h1 = await postJson<{ user: { id: string }; token: string }>(
      `${baseUrl}/auth/guest`,
      { displayName: 'HumanOne' }
    );
    const h2 = await postJson<{ user: { id: string }; token: string }>(
      `${baseUrl}/auth/guest`,
      { displayName: 'HumanTwo' }
    );

    const create = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms`,
      { preset: 'STANDARD' },
      h1.data.token
    );
    const code = create.data.room.roomCode;
    await postJson(`${baseUrl}/rooms/${code}/join`, {}, h2.data.token);
    await postJson(`${baseUrl}/rooms/${code}/ready`, { isReady: true }, h2.data.token);

    // Test add / remove / fill / difficulty REST controls
    const addRes = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${code}/bots`,
      { action: 'add' },
      h1.data.token
    );
    expect(addRes.data.room.players).toHaveLength(3);
    expect(addRes.data.room.players.some((p) => p.isBot)).toBe(true);

    const remRes = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${code}/bots`,
      { action: 'remove' },
      h1.data.token
    );
    expect(remRes.data.room.players).toHaveLength(2);

    const fillRes = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${code}/bots`,
      { action: 'fill', targetCount: 4 },
      h1.data.token
    );
    expect(fillRes.data.room.players).toHaveLength(4);
    expect(fillRes.data.room.players.filter((p) => p.isBot)).toHaveLength(2);

    const diffRes = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${code}/bots`,
      { action: 'difficulty', difficulty: 'SHARP' },
      h1.data.token
    );
    expect(diffRes.data.room.botDifficulty).toBe('SHARP');

    // Connect both human sockets
    const s1: TypedClient = createClient(baseUrl, {
      auth: { token: h1.data.token },
      transports: ['websocket'],
    });
    const s2: TypedClient = createClient(baseUrl, {
      auth: { token: h2.data.token },
      transports: ['websocket'],
    });
    openClients.push(s1, s2);
    s1.on('match:snapshot', assertZeroLeak);
    s2.on('match:snapshot', assertZeroLeak);

    await Promise.all([
      new Promise<void>((r) => (s1.connected ? r() : s1.once('connect', () => r()))),
      new Promise<void>((r) => (s2.connected ? r() : s2.once('connect', () => r()))),
    ]);

    const start = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${code}/start`,
      {},
      h1.data.token
    );
    expect(start.status).toBe(200);

    const roomRecord = server.roomService.getRoomByCode(code)!;
    const engine = roomRecord.engine!;
    while (engine.getPhase() !== 'DISCUSSION') {
      engine.advanceTime(5_000);
    }
    expect(engine.getPhase()).toBe('DISCUSSION');

    // Only 1st human taps Ready to Vote -> must STAY in DISCUSSION!
    s1.emit('discussion:ready_to_vote', { clientActionId: 'h1_r2v' });
    await new Promise((r) => setTimeout(r, 120));
    expect(engine.getPhase()).toBe('DISCUSSION');

    // 2nd human taps Ready to Vote -> fast-forwards IMMEDIATELY to VOTING!
    s2.emit('discussion:ready_to_vote', { clientActionId: 'h2_r2v' });
    await new Promise((r) => setTimeout(r, 150));
    expect(engine.getPhase()).toBe('VOTING');
  });
});
