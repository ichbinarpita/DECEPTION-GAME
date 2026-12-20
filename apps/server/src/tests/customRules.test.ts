import { afterEach, describe, expect, it } from 'vitest';
import {
  ROOM_LAYOUTS_3D,
  type PublicLobbySnapshot,
} from '@deception/shared';
import { MatchEngine } from '../engine/index.js';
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

describe('Settings Hub Support — Custom Match Rules & 3D Companion Pets', () => {
  let server: DeceptionServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('enforces host-only POST /rooms/:code/rules validation and persists companion pet', async () => {
    server = await createDeceptionServer();
    const port = await server.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${port}`;

    const host = await postJson<{ token: string; user: { id: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Host' }
    );
    const guest = await postJson<{ token: string; user: { id: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Guest' }
    );

    const created = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms`,
      { preset: 'STANDARD' },
      host.data.token
    );
    const code = created.data.room.roomCode;
    await postJson(`${base}/rooms/${code}/join`, {}, guest.data.token);

    // Non-host rejected with 403
    const denied = await postJson(
      `${base}/rooms/${code}/rules`,
      {
        walkSpeedMultiplier: 1.4,
        missionDurationSec: 90,
        discussionDurationSec: 60,
        votingDurationSec: 20,
        visionScale: 1.2,
        forgeChargesPerSaboteur: 2,
      },
      guest.data.token
    );
    expect(denied.status).toBe(403);

    // Out-of-bounds value rejected with 400
    const badRange = await postJson(
      `${base}/rooms/${code}/rules`,
      {
        walkSpeedMultiplier: 9.9,
        missionDurationSec: 90,
        discussionDurationSec: 60,
        votingDurationSec: 20,
        visionScale: 1.2,
        forgeChargesPerSaboteur: 2,
      },
      host.data.token
    );
    expect(badRange.status).toBe(400);

    // Valid host update succeeds
    const ok = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/rules`,
      {
        walkSpeedMultiplier: 1.5,
        missionDurationSec: 75,
        discussionDurationSec: 50,
        votingDurationSec: 18,
        visionScale: 0.8,
        forgeChargesPerSaboteur: 3,
      },
      host.data.token
    );
    expect(ok.status).toBe(200);
    expect(ok.data.room.customRules.walkSpeedMultiplier).toBe(1.5);
    expect(ok.data.room.customRules.forgeChargesPerSaboteur).toBe(3);

    // Companion pet persists via POST /rooms/:code/avatar
    const petRes = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/avatar`,
      {
        avatarId: 'VISOR',
        avatarColor: '#22D3EE',
        pet: 'HOLO_CAT',
      },
      host.data.token
    );
    expect(petRes.status).toBe(200);
    const p = petRes.data.room.players.find((pl) => pl.userId === host.data.user.id)!;
    expect(p.pet).toBe('HOLO_CAT');
  });

  it('applies custom speed, timers, vision scale & forge charges inside MatchEngine', () => {
    const engine = new MatchEngine({
      matchId: 'm_custom_rules',
      seed: 99,
      startTimeMs: 0,
      players: [
        { playerId: 'p1', displayName: 'Sab', pet: 'ORB_DRONE' },
        { playerId: 'p2', displayName: 'Inv', pet: 'SCOUT_BOT' },
        { playerId: 'p3', displayName: 'Eng', pet: 'HEX_CUBE' },
        { playerId: 'p4', displayName: 'Sec', pet: 'NONE' },
      ],
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'INVESTIGATOR',
        p3: 'ENGINEER',
        p4: 'SECURITY',
      },
      customRules: {
        walkSpeedMultiplier: 1.6,
        missionDurationSec: 60,
        discussionDurationSec: 45,
        votingDurationSec: 15,
        visionScale: 0.75,
        forgeChargesPerSaboteur: 3,
      },
    });
    engine.startMatch();
    engine.advanceTime(12_100); // enter Round 1 MISSION
    expect(engine.getPhase()).toBe('MISSION');

    // Mission timer applied (60s)
    const snap = engine.getSnapshotForPlayer('p1');
    expect(snap.phaseEndsAtMs - engine.getNowMs()).toBeLessThanOrEqual(60_000);
    expect(snap.phaseEndsAtMs - engine.getNowMs()).toBeGreaterThan(59_000);
    expect(snap.publicPlayers.find((p) => p.playerId === 'p1')?.pet).toBe('ORB_DRONE');

    // Vision scale applied: 15.5 * 0.75 = 11.625 -> player 13 units away is culled
    const raw = engine.__unsafeGetStateForTesting();
    raw.players.get('p1')!.posX = ROOM_LAYOUTS_3D.HUB.center.x;
    raw.players.get('p1')!.posZ = ROOM_LAYOUTS_3D.HUB.center.z;
    raw.players.get('p2')!.posX = 13.0;
    raw.players.get('p2')!.posZ = 0;
    const vis = engine.getVisiblePositionsForPlayer('p1').map((p) => p.playerId);
    expect(vis).not.toContain('p2');

    // Speed multiplier allows larger single-step movement than default
    const moveRes = engine.movePosition3D('p1', 4.5, 0, 0, true, engine.getNowMs() + 400);
    expect(moveRes.x).toBeGreaterThan(3.0);

    // Round 2 grants 3 forge charges per Saboteur
    engine.callEmergencyMeeting('p2', 'em_r1');
    engine.advanceTime(45_100); // DISCUSSION (45s) -> VOTING
    expect(engine.getPhase()).toBe('VOTING');
    engine.advanceTime(15_100); // VOTING (15s) -> RESOLUTION
    expect(engine.getPhase()).toBe('RESOLUTION');
    engine.advanceTime(10_100); // RESOLUTION -> Round 2 MISSION
    expect(engine.getRound()).toBe(2);
    expect(engine.getSnapshotForPlayer('p1').myState.forgeCharges).toBe(3);
  });
});
