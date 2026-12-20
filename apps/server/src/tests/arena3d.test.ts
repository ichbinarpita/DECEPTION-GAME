import { describe, expect, it } from 'vitest';
import {
  ARENA_PHYSICS,
  ROOM_LAYOUTS_3D,
  isPositionWalkable3D,
} from '@deception/shared';
import { MatchEngine } from '../engine/index.js';

function makeEngine() {
  const engine = new MatchEngine({
    matchId: 'm_arena3d',
    players: [
      { playerId: 'p1', displayName: 'Agent1' },
      { playerId: 'p2', displayName: 'Agent2' },
      { playerId: 'p3', displayName: 'Agent3' },
      { playerId: 'p4', displayName: 'Agent4' },
    ],
    seed: 707,
    forcedRoles: {
      p1: 'SABOTEUR',
      p2: 'ENGINEER',
      p3: 'INVESTIGATOR',
      p4: 'SECURITY',
    },
  });
  engine.startMatch();
  while (engine.getPhase() !== 'MISSION') {
    engine.advanceTime(2_000);
  }
  return engine;
}

describe('DECEPTION Sprint 7 — 3D Walkable Facility Authoritative Physics & Vision', () => {
  it('clamps speed hacks and blocks walking out of bounds through walls', () => {
    const engine = makeEngine();
    const raw = engine.__unsafeGetStateForTesting();
    const p2 = raw.players.get('p2')!;
    p2.currentRoom = 'HUB';
    p2.posX = 0;
    p2.posZ = 0;
    p2.lastPosUpdateMs = engine.getNowMs();

    // Speed-hack attempt: teleport +25 units in 100ms
    const t1 = engine.getNowMs() + 100;
    const hackRes = engine.movePosition3D('p2', 25, 0, 0, true, t1);
    expect(hackRes.accepted).toBe(true);
    const maxAllowed = ARENA_PHYSICS.maxSpeedUnitsPerSec * 0.1 * 1.15;
    expect(Math.hypot(hackRes.x, hackRes.z)).toBeLessThanOrEqual(maxAllowed + 0.01);

    // Wall collision: far outside HUB/any corridor is unwalkable
    expect(isPositionWalkable3D(30, 30)).toBe(false);
    p2.posX = 5.4;
    p2.posZ = 0;
    p2.lastPosUpdateMs = t1;
    const wallRes = engine.movePosition3D('p2', 8.0, 0, 0, true, t1 + 500);
    expect(isPositionWalkable3D(wallRes.x, wallRes.z)).toBe(true);
    expect(wallRes.x).toBeLessThanOrEqual(6);
  });

  it('automatically logs GroundTruthEvent TRANSIT with doorId when walking through D5 into MEDICAL', () => {
    const engine = makeEngine();
    const raw = engine.__unsafeGetStateForTesting();
    const p2 = raw.players.get('p2')!;
    p2.currentRoom = 'HUB';
    p2.posX = 0;
    p2.posZ = 5.0;
    p2.lastPosUpdateMs = engine.getNowMs();

    // Walk step-by-step down corridor D5 from z=5 to z=12 (inside MEDICAL)
    let now = engine.getNowMs();
    for (let z = 6; z <= 12.5; z += 0.6) {
      now += 150;
      engine.tick(now);
      engine.movePosition3D('p2', 0, z, 0, true, now);
    }

    expect(p2.currentRoom).toBe('MEDICAL');
    const ev = raw.groundTruthLog.find(
      (e) => e.type === 'TRANSIT' && e.actorId === 'p2' && e.roomId === 'MEDICAL'
    );
    expect(ev).toBeDefined();
    expect(ev?.doorId).toBe('D5');
    expect(ev?.meta.source).toBe('3D_WALK');
  });

  it('blocks crossing D5 laser barrier when MEDICAL is sealed by BULKHEAD_LOCK', () => {
    const engine = makeEngine();
    const raw = engine.__unsafeGetStateForTesting();
    raw.disruptionEnergy = 100;
    const sab = engine.triggerSabotage('p1', 'BULKHEAD_LOCK', 'MEDICAL', 'lock_med_1');
    expect(sab.ok).toBe(true);

    const p2 = raw.players.get('p2')!;
    p2.currentRoom = 'HUB';
    p2.posX = 0;
    p2.posZ = 6.2;
    p2.lastPosUpdateMs = engine.getNowMs();

    // Attempt to walk through D5 trigger (z = 7.4..9.6)
    let now = engine.getNowMs();
    for (let z = 6.8; z <= 11.5; z += 0.5) {
      now += 150;
      engine.tick(now);
      engine.movePosition3D('p2', 0, z, 0, true, now);
    }

    expect(p2.currentRoom).toBe('HUB');
    expect(p2.posZ).toBeLessThan(7.4);
  });

  it('culls out-of-range players strictly during SENSOR_BLACKOUT with zero leaked roles', () => {
    const engine = makeEngine();
    const raw = engine.__unsafeGetStateForTesting();
    const p2 = raw.players.get('p2')!;
    const p1 = raw.players.get('p1')!;
    p2.posX = 0;
    p2.posZ = 0;
    // Place p1 11 units away (inside normal 15.5, outside blackout 7.0)
    p1.posX = 0;
    p1.posZ = 11;

    const normalVisible = engine.getVisiblePositionsForPlayer('p2');
    expect(normalVisible.some((v) => v.playerId === 'p1')).toBe(true);
    for (const v of normalVisible) {
      expect('role' in v).toBe(false);
      expect('team' in v).toBe(false);
    }

    // Trigger SENSOR_BLACKOUT -> shrinks vision to 7.0 -> p1 at distance 11 MUST disappear!
    raw.disruptionEnergy = 100;
    const sab = engine.triggerSabotage('p1', 'SENSOR_BLACKOUT', 'HUB', 'bo_vis_1');
    expect(sab.ok).toBe(true);

    const blackoutVisible = engine.getVisiblePositionsForPlayer('p2');
    expect(blackoutVisible.some((v) => v.playerId === 'p2')).toBe(true);
    expect(blackoutVisible.some((v) => v.playerId === 'p1')).toBe(false);

    // Ensure ROOM_LAYOUTS_3D exported cleanly for client sharing
    expect(ROOM_LAYOUTS_3D.HUB.center).toEqual({ x: 0, z: 0 });
  });
});
