import { afterEach, describe, expect, it } from 'vitest';
import type { PublicLobbySnapshot } from '@deception/shared';
import { MatchEngine, getRoleAllocation } from '../engine/index.js';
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

describe('DECEPTION Sprint 10B — Wildcards, Cosmetics, Red String Links, XP & Leaderboard', () => {
  let server: DeceptionServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('allocates wildcard roles and enforces Technician-only private door logs', () => {
    const alloc = getRoleAllocation(4, true);
    expect(alloc.roles).toContain('TECHNICIAN');
    expect(alloc.roles).toContain('SCAPEGOAT');

    const engine = new MatchEngine({
      matchId: 'm_10b_tech',
      wildcardsEnabled: true,
      seed: 42,
      startTimeMs: 0,
      players: [
        { playerId: 'p1', displayName: 'Sab' },
        { playerId: 'p2', displayName: 'Tech' },
        { playerId: 'p3', displayName: 'Inv' },
        { playerId: 'p4', displayName: 'Goat' },
      ],
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'TECHNICIAN',
        p3: 'INVESTIGATOR',
        p4: 'SCAPEGOAT',
      },
    });
    engine.startMatch();
    engine.advanceTime(12_500);
    expect(engine.getPhase()).toBe('MISSION');

    // Record real door crossings
    const raw = engine.__unsafeGetStateForTesting();
    raw.players.get('p1')!.currentRoom = 'HUB';
    expect(engine.move('p1', 'POWER', 'mv_1').ok).toBe(true);
    engine.advanceTime(4_000);

    // Non-Technician rejected
    const denied = engine.getTechDoorLogs('p1', 'tl_deny');
    expect(denied.ok).toBe(false);
    expect(denied.errorCode).toBe('FORBIDDEN');

    // Technician gets real door log without leaking hidden roles
    const techLogs = engine.getTechDoorLogs('p2', 'tl_ok');
    expect(techLogs.ok).toBe(true);
    expect(techLogs.logs!.length).toBeGreaterThanOrEqual(1);
    expect(techLogs.logs![0]!.doorId).toBe('D2');
    expect(JSON.stringify(techLogs.logs)).not.toContain('SABOTEUR');
  });

  it('triggers Scapegoat solo win when voted into Containment', () => {
    const engine = new MatchEngine({
      matchId: 'm_10b_goat',
      wildcardsEnabled: true,
      seed: 55,
      startTimeMs: 0,
      players: [
        { playerId: 'p1', displayName: 'Sab' },
        { playerId: 'p2', displayName: 'Tech' },
        { playerId: 'p3', displayName: 'Inv' },
        { playerId: 'p4', displayName: 'Goat' },
      ],
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'TECHNICIAN',
        p3: 'INVESTIGATOR',
        p4: 'SCAPEGOAT',
      },
    });
    engine.startMatch();
    engine.advanceTime(12_500); // MISSION
    engine.callEmergencyMeeting('p2', 'em_goat'); // DISCUSSION
    engine.advanceTime(90_100); // VOTING
    expect(engine.getPhase()).toBe('VOTING');

    expect(engine.castVote('p1', 'p4', 'v1').ok).toBe(true);
    expect(engine.castVote('p2', 'p4', 'v2').ok).toBe(true);
    expect(engine.castVote('p3', 'p4', 'v3').ok).toBe(true);
    expect(engine.castVote('p4', 'SKIP', 'v4').ok).toBe(true);
    expect(engine.getPhase()).toBe('RESOLUTION');

    engine.advanceTime(10_100);
    expect(engine.getPhase()).toBe('ENDED');
    const timeline = engine.getTruthTimeline();
    expect(timeline.winningTeam).toBe('NEUTRAL');
    expect(timeline.winReason).toBe('SCAPEGOAT_CONTAINED');
  });

  it('supports Red String pinboard clue links and Whistleblower solo win on 2 forged links', () => {
    const engine = new MatchEngine({
      matchId: 'm_10b_wb',
      wildcardsEnabled: true,
      seed: 77,
      startTimeMs: 0,
      players: [
        { playerId: 'p1', displayName: 'Sab' },
        { playerId: 'p2', displayName: 'WB' },
        { playerId: 'p3', displayName: 'Inv' },
        { playerId: 'p4', displayName: 'Eng' },
      ],
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'WHISTLEBLOWER',
        p3: 'INVESTIGATOR',
        p4: 'ENGINEER',
      },
    });
    engine.startMatch();
    engine.advanceTime(12_500);
    engine.callEmergencyMeeting('p2', 'em_wb'); // DISCUSSION
    expect(engine.getPhase()).toBe('DISCUSSION');

    const raw = engine.__unsafeGetStateForTesting();
    for (const [id, isAlt] of [
      ['c1', true],
      ['c2', false],
      ['c3', true],
    ] as const) {
      raw.serverClues.set(id, {
        clueId: id,
        round: 1,
        sourceEventId: `ev_${id}`,
        trueType: isAlt ? 'ALTERED' : 'VERIFIED',
        visibleType: isAlt ? 'INCOMPLETE' : 'VERIFIED',
        headline: `Test clue ${id}`,
        fields: { room: 'POWER' },
        provenance: { ownerId: 'p1', sharedBy: 'p1', isRedactedByPlayer: false },
        reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
      });
      raw.pinnedClueIds.push(id);
    }

    const selfLink = engine.linkClues('p2', 'c1', 'c1', 'CONTRADICTS', 'lnk_bad');
    expect(selfLink.ok).toBe(false);

    const l1 = engine.linkClues('p2', 'c1', 'c2', 'CONTRADICTS', 'lnk_1');
    expect(l1.ok).toBe(true);
    const l2 = engine.linkClues('p2', 'c3', 'c2', 'CONTRADICTS', 'lnk_2');
    expect(l2.ok).toBe(true);
    expect(engine.getClueLinks().length).toBe(2);
    expect(raw.players.get('p2')!.exposedForgeriesCount).toBe(2);

    engine.advanceTime(90_100); // VOTING
    engine.advanceTime(25_100); // RESOLUTION
    engine.advanceTime(10_100); // END check
    expect(engine.getPhase()).toBe('ENDED');
    const timeline = engine.getTruthTimeline();
    expect(timeline.winningTeam).toBe('NEUTRAL');
    expect(timeline.winReason).toBe('WHISTLEBLOWER_EXPOSED_FORGERIES');
  });

  it('persists cosmetic unlocks, host-only wildcard toggle, XP ranks, and global leaderboard', async () => {
    server = await createDeceptionServer();
    const port = await server.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${port}`;

    const g1 = await postJson<{ token: string; user: { id: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Vega' }
    );
    const g2 = await postJson<{ token: string; user: { id: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Nova' }
    );
    const roomRes = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms`,
      { preset: 'STANDARD' },
      g1.data.token
    );
    const code = roomRes.data.room.roomCode;
    await postJson(`${base}/rooms/${code}/join`, {}, g2.data.token);

    // Non-host denied toggling wildcards
    const denied = await postJson(
      `${base}/rooms/${code}/wildcards`,
      { enabled: true },
      g2.data.token
    );
    expect(denied.status).toBe(403);

    // Host toggles wildcards ON
    const toggled = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/wildcards`,
      { enabled: true },
      g1.data.token
    );
    expect(toggled.status).toBe(200);
    expect(toggled.data.room.wildcardsEnabled).toBe(true);

    // Rookie cannot equip locked CROWN (falls back safely to NONE)
    const lockedTry = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/avatar`,
      {
        avatarId: 'VISOR',
        avatarColor: '#22D3EE',
        headgear: 'CROWN',
        visorTint: 'PRISM',
      },
      g1.data.token
    );
    expect(lockedTry.status).toBe(200);
    const p1Lobby = lockedTry.data.room.players.find((p) => p.userId === g1.data.user.id)!;
    expect(p1Lobby.headgear).toBe('NONE');
    expect(p1Lobby.visorTint).toBe('CYAN');

    // Award XP + medal -> unlocks higher cosmetics & ranks on leaderboard
    await server.eventStore.awardXp(g1.data.user.id, 1650, 'Zero-Error Sleuth');
    await server.eventStore.awardXp(g2.data.user.id, 250, 'Shard Hunter');

    const unlockedTry = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/avatar`,
      {
        avatarId: 'NOVA',
        avatarColor: '#FACC15',
        headgear: 'CROWN',
        visorTint: 'PRISM',
      },
      g1.data.token
    );
    const p1Unlocked = unlockedTry.data.room.players.find((p) => p.userId === g1.data.user.id)!;
    expect(p1Unlocked.headgear).toBe('CROWN');
    expect(p1Unlocked.visorTint).toBe('PRISM');

    // Leaderboard ordered by XP descending
    const lbRes = await fetch(`${base}/api/leaderboard`);
    expect(lbRes.status).toBe(200);
    const lb = (await lbRes.json()) as {
      leaderboard: Array<{ displayName: string; rankTitle: string; xp: number }>;
    };
    expect(lb.leaderboard[0]!.displayName).toBe('Vega');
    expect(lb.leaderboard[0]!.rankTitle).toBe('Shadow Architect');
    expect(lb.leaderboard[0]!.xp).toBe(1650);
    expect(lb.leaderboard[1]!.displayName).toBe('Nova');
    expect(lb.leaderboard[1]!.rankTitle).toBe('Operative');
  });
});
