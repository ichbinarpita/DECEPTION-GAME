import { describe, expect, it } from 'vitest';
import {
  AEGIS_ROOM_LAYOUTS_3D,
  getCorridorWaypoints3D,
  getMapLayout3D,
  getMapTopology,
  isPositionWalkable3D,
} from '@deception/shared';
import { LiveBotManager } from '../bots/LiveBotManager.js';
import { MatchEngine } from '../engine/index.js';

function makeAegisEngine(seed = 2026) {
  const engine = new MatchEngine({
    matchId: `mega_${seed}`,
    seed,
    mapId: 'AEGIS_ORBITAL_STATION',
    preset: 'STANDARD',
    players: [
      { playerId: 'p1', displayName: 'Alpha' },
      { playerId: 'p2', displayName: 'Bravo' },
      { playerId: 'p3', displayName: 'Charlie' },
      { playerId: 'p4', displayName: 'Delta' },
    ],
    forcedRoles: {
      p1: 'INVESTIGATOR',
      p2: 'ENGINEER',
      p3: 'SECURITY',
      p4: 'SABOTEUR',
    },
    startTimeMs: 0,
  });
  engine.startMatch();
  while (engine.getPhase() !== 'MISSION') {
    engine.advanceTime(2_000);
  }
  return engine;
}

describe('Sprint 11B — 10-Room / 14-Door AEGIS_ORBITAL_STATION Mega-Map', () => {
  it('keeps LAST_FACILITY at 6 rooms / 8 doors while AEGIS_ORBITAL_STATION exposes 10 rooms / 14 doors / 14 terminals / 4 vents / 5 CCTV', () => {
    const standardTopo = getMapTopology('LAST_FACILITY');
    expect(standardTopo.nodes).toHaveLength(6);
    expect(standardTopo.edges).toHaveLength(8);
    expect(getMapLayout3D('LAST_FACILITY').cctvRooms).toHaveLength(3);
    expect(getMapLayout3D('LAST_FACILITY').vents).toHaveLength(3);

    const aegisTopo = getMapTopology('AEGIS_ORBITAL_STATION');
    expect(aegisTopo.nodes).toHaveLength(10);
    expect(aegisTopo.edges).toHaveLength(14);
    expect(aegisTopo.allMissionIds).toHaveLength(14);

    const aegisLayout = getMapLayout3D('AEGIS_ORBITAL_STATION');
    expect(Object.keys(aegisLayout.rooms)).toHaveLength(10);
    expect(aegisLayout.corridors).toHaveLength(14);
    expect(aegisLayout.terminals).toHaveLength(14);
    expect(aegisLayout.vents.map((v) => v.roomId).sort()).toEqual([
      'CARGO',
      'COMMS',
      'LAB',
      'POWER',
    ]);
    expect(aegisLayout.cctvRooms).toEqual([
      'HUB',
      'POWER',
      'LAB',
      'CARGO',
      'OBSERVATION',
    ]);

    // Verify multi-hop BFS waypoints connect distant wings cleanly inside walkable bounds
    const wps = getCorridorWaypoints3D('QUARTERS', 'OBSERVATION', 'AEGIS_ORBITAL_STATION');
    expect(wps.length).toBeGreaterThanOrEqual(4);
    for (const wp of wps) {
      expect(
        isPositionWalkable3D(wp.x, wp.z, new Set(), 0.2, 'AEGIS_ORBITAL_STATION')
      ).toBe(true);
    }
  });

  it('logs TRANSIT GroundTruthEvents across D11 (OBSERVATION) and D13 (CARGO) and blocks movement when BULKHEAD_LOCKed', () => {
    const engine = makeAegisEngine(4242);
    const raw = engine.__unsafeGetStateForTesting();
    raw.disruptionEnergy = 100;
    const p1 = raw.players.get('p1')!;
    const p2 = raw.players.get('p2')!;

    // Walk p1 smoothly from SECURITY west through D11 into OBSERVATION
    p1.currentRoom = 'SECURITY';
    p1.posX = 12.2;
    p1.posZ = -24.5;
    let now = engine.getNowMs();
    p1.lastPosUpdateMs = now;
    for (let x = 11.4; x >= 6.8; x -= 0.7) {
      now += 150;
      engine.tick(now);
      engine.movePosition3D('p1', x, -24.5, -Math.PI / 2, true, now);
    }
    expect(p1.currentRoom).toBe('OBSERVATION');
    const obsTransit = raw.groundTruthLog.find(
      (ev) => ev.type === 'TRANSIT' && ev.actorId === 'p1' && ev.roomId === 'OBSERVATION'
    );
    expect(obsTransit?.doorId).toBe('D11');

    // Lock CARGO via Saboteur BULKHEAD_LOCK and confirm D13 blocks p2
    const lockRes = engine.triggerSabotage('p4', 'BULKHEAD_LOCK', 'CARGO', 'lock_cargo_1');
    expect(lockRes.ok).toBe(true);

    p2.currentRoom = 'POWER';
    p2.posX = 28.0;
    p2.posZ = 10.6;
    p2.lastPosUpdateMs = now;
    let blockedZ = p2.posZ;
    for (let i = 0; i < 6; i++) {
      now += 150;
      engine.tick(now);
      const res = engine.movePosition3D('p2', 28.0, blockedZ - 0.8, 0, true, now);
      blockedZ = res.z;
    }
    expect(p2.currentRoom).toBe('POWER');
    expect(blockedZ).toBeGreaterThanOrEqual(10.0);

    // Clear lock and walk straight through D13 north into CARGO
    raw.activeSabotages = [];
    for (let z = blockedZ - 0.7; z >= 4.2; z -= 0.7) {
      now += 150;
      engine.tick(now);
      engine.movePosition3D('p2', 28.0, z, 0, true, now);
    }
    expect(p2.currentRoom).toBe('CARGO');
    const cargoTransit = raw.groundTruthLog.find(
      (ev) => ev.type === 'TRANSIT' && ev.actorId === 'p2' && ev.roomId === 'CARGO'
    );
    expect(cargoTransit?.doorId).toBe('D13');
    expect(AEGIS_ROOM_LAYOUTS_3D.CARGO.bounds.maxX).toBe(34);
  });

  it('drives live AI bots across the 10-room map with zero data leaks in snapshots', () => {
    const engine = makeAegisEngine(7777);
    const botMgr = new LiveBotManager();
    botMgr.initMatch('mega_7777', engine, ['p2', 'p3', 'p4'], 'SHARP', 7777);

    // Simulate 18 seconds of live 3D bot movement & actions during MISSION
    for (let t = 0; t < 18; t++) {
      engine.advanceTime(1_000);
      botMgr.stepMatch('mega_7777', engine, 'SHARP', engine.getNowMs());
    }

    // Advance into EVIDENCE & check zero-leak clues exist cleanly
    while (engine.getPhase() === 'MISSION') {
      engine.advanceTime(5_000);
      botMgr.stepMatch('mega_7777', engine, 'SHARP', engine.getNowMs());
    }
    const p1Snap = engine.getSnapshotForPlayer('p1');
    expect(p1Snap.mapId).toBe('AEGIS_ORBITAL_STATION');
    const serialized = JSON.stringify(p1Snap);
    expect(serialized).not.toContain('"trueType"');
    expect(serialized).not.toContain('"forgedBy"');
    expect(serialized).not.toContain('"SABOTEUR"');

    // Verify bots stay strictly inside walkable 10-room bounds
    const raw = engine.__unsafeGetStateForTesting();
    for (const botId of ['p2', 'p3', 'p4']) {
      const botPlayer = raw.players.get(botId)!;
      expect(
        isPositionWalkable3D(
          botPlayer.posX,
          botPlayer.posZ,
          new Set(),
          0.1,
          'AEGIS_ORBITAL_STATION'
        )
      ).toBe(true);
    }
  });
});
