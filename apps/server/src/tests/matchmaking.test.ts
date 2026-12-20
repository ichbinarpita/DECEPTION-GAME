import { afterEach, describe, expect, it } from 'vitest';
import type { PublicLobbySnapshot } from '@deception/shared';
import {
  createDeceptionServer,
  type DeceptionServerHandle,
} from '../gateway/socketServer.js';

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

describe('DECEPTION Sprint 9 — Quick-Play Matchmaking, Public Lobbies & Auto-Fill Bots', () => {
  let server: DeceptionServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('matches players into the same PUBLIC lobby, lists it, enforces host-only visibility, and auto-backfills AI bots on countdown expiry', async () => {
    server = await createDeceptionServer({ tickIntervalMs: 40 });
    const port = await server.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${port}`;

    // Login two guests
    const g1 = await postJson<{ token: string; user: { id: string; displayName: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Nova' }
    );
    const g2 = await postJson<{ token: string; user: { id: string; displayName: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Orion' }
    );
    expect(g1.status).toBe(201);
    expect(g2.status).toBe(201);

    // Player 1 calls Quick Play -> creates a new PUBLIC room with countdown
    const qp1 = await postJson<{
      room: PublicLobbySnapshot;
      created: boolean;
      reconnectToken: string;
    }>(
      `${base}/api/matchmaking/quick-play`,
      { targetPlayers: 4, botDifficulty: 'SHARP', autoFillBots: true },
      g1.data.token
    );
    expect(qp1.status).toBe(201);
    expect(qp1.data.created).toBe(true);
    expect(qp1.data.room.visibility).toBe('PUBLIC');
    expect(qp1.data.room.autoFillBots).toBe(true);
    expect(qp1.data.room.targetPlayers).toBe(4);
    expect(qp1.data.room.matchmakingCountdownSec).not.toBeNull();
    expect(qp1.data.room.matchmakingCountdownSec!).toBeGreaterThan(0);

    const code = qp1.data.room.roomCode;

    // Public lobby browser lists it
    const pubListRes = await fetch(`${base}/api/rooms/public`);
    expect(pubListRes.status).toBe(200);
    const pubList = (await pubListRes.json()) as { rooms: PublicLobbySnapshot[] };
    expect(pubList.rooms.some((r) => r.roomCode === code)).toBe(true);

    // Player 2 calls Quick Play with matching targetPlayers -> joins the SAME room
    const qp2 = await postJson<{
      room: PublicLobbySnapshot;
      created: boolean;
      reconnectToken: string;
    }>(
      `${base}/api/matchmaking/quick-play`,
      { targetPlayers: 4, botDifficulty: 'SHARP', autoFillBots: true },
      g2.data.token
    );
    expect(qp2.status).toBe(200);
    expect(qp2.data.created).toBe(false);
    expect(qp2.data.room.roomCode).toBe(code);
    expect(qp2.data.room.players.length).toBe(2);

    // Non-host cannot toggle visibility (403)
    const denied = await postJson<{ error: string }>(
      `${base}/rooms/${code}/visibility`,
      { visibility: 'PRIVATE' },
      g2.data.token
    );
    expect(denied.status).toBe(403);

    // Host toggles PRIVATE -> disappears from public list & clears countdown
    const toPriv = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/visibility`,
      { visibility: 'PRIVATE' },
      g1.data.token
    );
    expect(toPriv.status).toBe(200);
    expect(toPriv.data.room.visibility).toBe('PRIVATE');
    expect(toPriv.data.room.matchmakingCountdownSec).toBeNull();

    const privList = (await (await fetch(`${base}/api/rooms/public`)).json()) as {
      rooms: PublicLobbySnapshot[];
    };
    expect(privList.rooms.some((r) => r.roomCode === code)).toBe(false);

    // Host switches back to PUBLIC with autoFillBots = true
    const toPub = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/visibility`,
      { visibility: 'PUBLIC', autoFillBots: true, targetPlayers: 4 },
      g1.data.token
    );
    expect(toPub.status).toBe(200);
    expect(toPub.data.room.visibility).toBe('PUBLIC');
    expect(toPub.data.room.matchmakingCountdownSec).not.toBeNull();

    // Fast-forward countdown to verify auto-bot backfill + match start via real ticker
    const roomRecord = server.roomService.getRoomByCode(code)!;
    roomRecord.matchmakingEndsAtMs = Date.now() + 90;

    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 2500;
      const timer = setInterval(() => {
        if (roomRecord.status === 'IN_MATCH') {
          clearInterval(timer);
          resolve();
        } else if (Date.now() > deadline) {
          clearInterval(timer);
          reject(new Error(`Room did not auto-start in time (status=${roomRecord.status})`));
        }
      }, 30);
    });

    expect(roomRecord.memberOrder.length).toBe(4);
    const botCount = roomRecord.memberOrder.filter(
      (uid) => roomRecord.members.get(uid)?.isBot
    ).length;
    expect(botCount).toBe(2);
    expect(roomRecord.engine).not.toBeNull();

    // Zero-leak check: player 1 snapshot never exposes hidden roles of others or ALTERED
    const snap = roomRecord.engine!.getSnapshotForPlayer(g1.data.user.id);
    const serialized = JSON.stringify(snap);
    expect(serialized).not.toContain('"ALTERED"');
    expect(serialized).not.toContain('"forgedBy"');
    expect(serialized).not.toContain('"trueType"');
  });
});
