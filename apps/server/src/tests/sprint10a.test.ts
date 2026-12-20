import { afterEach, describe, expect, it } from 'vitest';
import { ROOM_LAYOUTS_3D, VENT_LOCATIONS_3D, type PublicLobbySnapshot } from '@deception/shared';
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

function makeMissionEngine(mapId: 'LAST_FACILITY' | 'CRYO_STATION_ZERO' = 'CRYO_STATION_ZERO') {
  const engine = new MatchEngine({
    matchId: 'm_10a',
    mapId,
    seed: 101,
    startTimeMs: 1_000,
    players: [
      { playerId: 'p1', displayName: 'Alice' },
      { playerId: 'p2', displayName: 'Bob' },
      { playerId: 'p3', displayName: 'Cara' },
      { playerId: 'p4', displayName: 'Devon' },
    ],
    forcedRoles: {
      p1: 'SABOTEUR',
      p2: 'INVESTIGATOR',
      p3: 'ENGINEER',
      p4: 'SECURITY',
    },
  });
  engine.startMatch();
  // Advance past BRIEFING into MISSION
  engine.advanceTime(12_500);
  expect(engine.getPhase()).toBe('MISSION');
  return engine;
}

describe('DECEPTION Sprint 10A — Map 2, Emergency Meeting, Vents, Data Shards & CCTV', () => {
  let server: DeceptionServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('supports host-only map selection for CRYO_STATION_ZERO via REST', async () => {
    server = await createDeceptionServer();
    const port = await server.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${port}`;

    const g1 = await postJson<{ token: string; user: { id: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Host' }
    );
    const g2 = await postJson<{ token: string; user: { id: string } }>(
      `${base}/auth/guest`,
      { displayName: 'Guest' }
    );
    const created = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms`,
      { preset: 'STANDARD' },
      g1.data.token
    );
    const code = created.data.room.roomCode;
    await postJson(`${base}/rooms/${code}/join`, {}, g2.data.token);

    // Non-host denied
    const denied = await postJson(
      `${base}/rooms/${code}/map`,
      { mapId: 'CRYO_STATION_ZERO' },
      g2.data.token
    );
    expect(denied.status).toBe(403);

    // Host sets CRYO_STATION_ZERO
    const updated = await postJson<{ room: PublicLobbySnapshot }>(
      `${base}/rooms/${code}/map`,
      { mapId: 'CRYO_STATION_ZERO' },
      g1.data.token
    );
    expect(updated.status).toBe(200);
    expect(updated.data.room.mapId).toBe('CRYO_STATION_ZERO');
  });

  it('enforces 1-use-per-player Emergency Meeting transition into DISCUSSION', () => {
    const engine = makeMissionEngine('CRYO_STATION_ZERO');
    const snap = engine.getSnapshotForPlayer('p2');
    expect(snap.mapId).toBe('CRYO_STATION_ZERO');
    expect(snap.myState.emergencyMeetingUsed).toBe(false);

    const call1 = engine.callEmergencyMeeting('p2', 'em_1');
    expect(call1.ok).toBe(true);
    expect(engine.getPhase()).toBe('DISCUSSION');
    expect(engine.getSnapshotForPlayer('p2').myState.emergencyMeetingUsed).toBe(true);

    // Advance phase-by-phase into Round 2 MISSION and verify p2 cannot press Emergency a second time
    engine.advanceTime(90_100); // DISCUSSION -> VOTING
    expect(engine.getPhase()).toBe('VOTING');
    engine.advanceTime(25_100); // VOTING -> RESOLUTION
    expect(engine.getPhase()).toBe('RESOLUTION');
    engine.advanceTime(10_100); // RESOLUTION -> Round 2 MISSION
    expect(engine.getPhase()).toBe('MISSION');
    const call2 = engine.callEmergencyMeeting('p2', 'em_2');
    expect(call2.ok).toBe(false);
    expect(call2.errorCode).toBe('MEETING_USED');
  });

  it('enforces Saboteur-only Vent authorization, spawns thermal Data Shard, and alerts nearby players', () => {
    const engine = makeMissionEngine();
    const raw = engine.__unsafeGetStateForTesting();
    const powerVent = VENT_LOCATIONS_3D.find((v) => v.roomId === 'POWER')!;

    // Place Saboteur p1 and Crew p2 on/near POWER vent, p3 far away in CONTROL
    const p1 = raw.players.get('p1')!;
    const p2 = raw.players.get('p2')!;
    const p3 = raw.players.get('p3')!;
    p1.currentRoom = 'POWER';
    p1.posX = powerVent.x;
    p1.posZ = powerVent.z;
    p2.currentRoom = 'POWER';
    p2.posX = powerVent.x - 2.0;
    p2.posZ = powerVent.z;
    p3.currentRoom = 'CONTROL';
    p3.posX = ROOM_LAYOUTS_3D.CONTROL.center.x;
    p3.posZ = ROOM_LAYOUTS_3D.CONTROL.center.z;

    // Crew CANNOT vent
    const crewVent = engine.useVent('p2', 'LAB', 'v_crew');
    expect(crewVent.ok).toBe(false);
    expect(crewVent.errorCode).toBe('FORBIDDEN');

    // Saboteur vents POWER -> LAB
    const sabVent = engine.useVent('p1', 'LAB', 'v_sab');
    expect(sabVent.ok).toBe(true);
    expect(p1.currentRoom).toBe('LAB');
    expect(sabVent.nearbyPlayerIds).toContain('p2');
    expect(sabVent.nearbyPlayerIds).not.toContain('p3');

    // Ground Truth logs thermal forensic event
    const ventGt = raw.groundTruthLog.find((e) => e.type === 'VENT_USED');
    expect(ventGt?.meta.forensicType).toBe('THERMAL_SPIKE');

    // Cooldown rejects immediate second vent
    const tooSoon = engine.useVent('p1', 'SECURITY', 'v_sab2');
    expect(tooSoon.ok).toBe(false);
    expect(tooSoon.errorCode).toBe('VENT_COOLDOWN');

    // Thermal Data Shard spawned in POWER; Crew p2 scans it for a zero-leak clue
    const shards = engine.getShards();
    expect(shards.length).toBeGreaterThanOrEqual(1);
    const scanRes = engine.scanShard('p2', shards[0]!.shardId, 'sc_1');
    expect(scanRes.ok).toBe(true);
    expect(scanRes.clue).toBeDefined();
    expect(scanRes.clue!.visibleType).toBe('CONTEXTUAL');

    const serialized = JSON.stringify(scanRes.clue);
    expect(serialized).not.toContain('ALTERED');
    expect(serialized).not.toContain('forgedBy');
    expect(serialized).not.toContain('p1');
    expect(serialized).not.toContain('Alice');
    expect(engine.getShards().length).toBe(shards.length - 1);
  });

  it('spawns a Data Shard on sabotage and enables zero-leak CCTV room visibility', () => {
    const engine = makeMissionEngine();
    const raw = engine.__unsafeGetStateForTesting();

    // Place p4 (viewer) in SECURITY, p1 (Saboteur) in POWER, p3 in LAB
    raw.players.get('p4')!.currentRoom = 'SECURITY';
    raw.players.get('p4')!.posX = ROOM_LAYOUTS_3D.SECURITY.center.x;
    raw.players.get('p4')!.posZ = ROOM_LAYOUTS_3D.SECURITY.center.z;

    raw.players.get('p1')!.currentRoom = 'POWER';
    raw.players.get('p1')!.posX = ROOM_LAYOUTS_3D.POWER.center.x;
    raw.players.get('p1')!.posZ = ROOM_LAYOUTS_3D.POWER.center.z;

    raw.players.get('p3')!.currentRoom = 'LAB';
    raw.players.get('p3')!.posX = ROOM_LAYOUTS_3D.LAB.center.x;
    raw.players.get('p3')!.posZ = ROOM_LAYOUTS_3D.LAB.center.z;

    // Before CCTV, p4 cannot see p1 (POWER) or p3 (LAB)
    const beforeIds = engine.getVisiblePositionsForPlayer('p4').map((p) => p.playerId);
    expect(beforeIds).not.toContain('p1');
    expect(beforeIds).not.toContain('p3');

    // Watch POWER cam -> sees p1, still does NOT see p3, still zero hidden roles
    const cctv = engine.setCctvWatching('p4', true, 'POWER');
    expect(cctv.ok).toBe(true);
    expect(cctv.activeCams).toContain('POWER');

    const watched = engine.getVisiblePositionsForPlayer('p4');
    const watchedIds = watched.map((p) => p.playerId);
    expect(watchedIds).toContain('p1');
    expect(watchedIds).not.toContain('p3');
    expect(JSON.stringify(watched)).not.toContain('SABOTEUR');

    // Trigger sabotage spawns a Data Shard in POWER
    const sab = engine.triggerSabotage('p1', 'BULKHEAD_LOCK', 'POWER', 'sab_10a');
    expect(sab.ok).toBe(true);
    expect(engine.getShards().some((s) => s.roomId === 'POWER' && s.kind === 'SABOTAGE')).toBe(true);
  });
});
