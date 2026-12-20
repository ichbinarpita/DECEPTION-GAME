import { afterEach, describe, expect, it } from 'vitest';
import {
  createDeceptionServer,
  type DeceptionServerHandle,
} from '../gateway/socketServer.js';
import type { InMemoryEventStore } from '../db/EventStore.js';
import { generateDailyCase } from '../daily/DailyCaseService.js';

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

describe('DECEPTION Sprint 4 — Daily Case, Rematch, Profile & Moderation', () => {
  let server: DeceptionServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('generates deterministic zero-leak Daily 60-Second Case and tracks streaks', async () => {
    server = await createDeceptionServer({ tickIntervalMs: 200 });
    const port = await server.listen(0, '127.0.0.1');
    const baseUrl = `http://127.0.0.1:${port}`;

    const date = '2026-12-20';
    const resA = await fetch(`${baseUrl}/api/daily-case?date=${date}`);
    const caseA = (await resA.json()) as {
      caseDate: string;
      suspects: Array<{ id: string; name: string }>;
      logs: Array<{ clueId: string; visibleType: string }>;
    };
    const resB = await fetch(`${baseUrl}/api/daily-case?date=${date}`);
    const caseB = await resB.json();
    expect(caseA).toEqual(caseB);
    expect(caseA.suspects).toHaveLength(4);
    expect(caseA.logs).toHaveLength(4);

    // Zero-leak: public Daily Case NEVER exposes trueType, forgedBy, or ALTERED
    const json = JSON.stringify(caseA);
    expect(json).not.toContain('"trueType"');
    expect(json).not.toContain('"forgedBy"');
    expect(json).not.toContain('"ALTERED"');
    expect(json).not.toContain('"saboteurId"');

    // Sign in as Guest to track streak
    const guest = await postJson<{ token: string }>(`${baseUrl}/auth/guest`, {
      displayName: 'Detective1',
    });
    const { solution } = generateDailyCase(date);

    // Timed-out submission fails gracefully
    const timedOut = await postJson<{ correct: boolean; timedOut: boolean }>(
      `${baseUrl}/api/daily-case/submit`,
      { caseDate: date, selectedSuspectId: solution.saboteurId, elapsedSec: 75 },
      guest.data.token
    );
    expect(timedOut.data.correct).toBe(false);
    expect(timedOut.data.timedOut).toBe(true);

    // Correct submission increments streak and solve rate
    const solved = await postJson<{
      correct: boolean;
      streak: number;
      explanation: string;
      stats: { completionCount: number; solveRate: number };
    }>(
      `${baseUrl}/api/daily-case/submit`,
      { caseDate: date, selectedSuspectId: solution.saboteurId, elapsedSec: 18 },
      guest.data.token
    );
    expect(solved.data.correct).toBe(true);
    expect(solved.data.streak).toBe(1);
    expect(solved.data.explanation.length).toBeGreaterThan(20);
    expect(solved.data.stats.completionCount).toBe(2);
    expect(solved.data.stats.solveRate).toBe(50);
  });

  it('supports host-only 1-Tap Rematch, Profile summary, and Moderation Reports', async () => {
    server = await createDeceptionServer({ tickIntervalMs: 200 });
    const port = await server.listen(0, '127.0.0.1');
    const baseUrl = `http://127.0.0.1:${port}`;

    const users: Array<{ id: string; token: string }> = [];
    for (let i = 1; i <= 4; i++) {
      const g = await postJson<{ user: { id: string }; token: string }>(
        `${baseUrl}/auth/guest`,
        { displayName: `Player${i}` }
      );
      users.push({ id: g.data.user.id, token: g.data.token });
    }

    const create = await postJson<{ room: { roomCode: string } }>(
      `${baseUrl}/rooms`,
      { preset: 'STANDARD' },
      users[0]!.token
    );
    const roomCode = create.data.room.roomCode;

    for (let i = 1; i < 4; i++) {
      await postJson(`${baseUrl}/rooms/${roomCode}/join`, {}, users[i]!.token);
      await postJson(`${baseUrl}/rooms/${roomCode}/ready`, { isReady: true }, users[i]!.token);
    }

    // Start match and finish it via ending state so rematch can trigger
    const { room } = await server.roomService.startMatch(roomCode, users[0]!.id, {
      seed: 99,
      forcedRoles: {
        [users[0]!.id]: 'SABOTEUR',
        [users[1]!.id]: 'ENGINEER',
        [users[2]!.id]: 'INVESTIGATOR',
        [users[3]!.id]: 'SECURITY',
      },
    });
    const raw = room.engine!.__unsafeGetStateForTesting();
    raw.phase = 'ENDED';
    raw.winningTeam = 'CREW';
    raw.winReason = 'ALL_SABOTEURS_CONTAINED';
    raw.endedAtMs = Date.now();
    room.status = 'ENDED';
    await server.roomService.syncPersistence(room);

    // Non-host cannot rematch
    const forbidden = await postJson<{ error: string }>(
      `${baseUrl}/rooms/${roomCode}/rematch`,
      {},
      users[1]!.token
    );
    expect(forbidden.status).toBe(403);
    expect(forbidden.data.error).toBe('FORBIDDEN');

    // Host triggers 1-Tap Rematch -> resets to LOBBY keeping all 4 players intact & ready
    const rematch = await postJson<{
      room: { status: string; matchId: string | null; players: Array<{ isReady: boolean }> };
    }>(`${baseUrl}/rooms/${roomCode}/rematch`, {}, users[0]!.token);
    expect(rematch.status).toBe(200);
    expect(rematch.data.room.status).toBe('LOBBY');
    expect(rematch.data.room.matchId).toBeNull();
    expect(rematch.data.room.players).toHaveLength(4);
    expect(rematch.data.room.players.every((p) => p.isReady)).toBe(true);

    // Profile endpoint reflects completed match & win stats
    const profileRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${users[1]!.token}` },
    });
    const profile = (await profileRes.json()) as {
      matchesPlayed: number;
      wins: number;
      roleStats: Record<string, { played: number; wins: number }>;
    };
    expect(profile.matchesPlayed).toBe(1);
    expect(profile.wins).toBe(1);
    expect(profile.roleStats.ENGINEER?.wins).toBe(1);

    // Moderation report persists to EventStore
    const reportRes = await postJson<{ reportId: string; status: string }>(
      `${baseUrl}/api/moderation/report`,
      {
        reportedUserId: users[2]!.id,
        category: 'HARASSMENT',
        chatExcerpt: 'rude message',
      },
      users[1]!.token
    );
    expect(reportRes.status).toBe(201);
    expect(reportRes.data.status).toBe('open');
    const storedReports = await (server.eventStore as InMemoryEventStore).getModerationReports();
    expect(storedReports).toHaveLength(1);
    expect(storedReports[0]?.reportedUserId).toBe(users[2]!.id);
  });
});
