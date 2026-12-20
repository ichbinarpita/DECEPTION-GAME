import { describe, expect, it } from 'vitest';
import {
  ActionMoveSchema,
  ActionTaskSubmitSchema,
  ClueForgeSchema,
  ClueShareSchema,
  FACILITY_GRAPH,
  VoteCastSchema,
  areRoomsAdjacent,
  type RoomId,
} from '@deception/shared';
import {
  MatchEngine,
  calculateArchetypeAwards,
  projectForPlayer,
} from '../engine/index.js';

function makePlayers(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    playerId: `p${i + 1}`,
    displayName: `Player${i + 1}`,
  }));
}

function advanceToPhase(engine: MatchEngine, targetPhase: string) {
  let guard = 0;
  while (engine.getPhase() !== targetPhase && engine.getPhase() !== 'ENDED' && guard < 200) {
    engine.advanceTime(5_000);
    guard += 1;
  }
  expect(engine.getPhase()).toBe(targetPhase);
}

/**
 * Recursively asserts that zero forbidden server-only keys or values appear
 * anywhere in a serialized ClientMatchSnapshot.
 */
function assertNoLeakInObject(obj: unknown, path = '$'): void {
  if (obj === null || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertNoLeakInObject(item, `${path}[${idx}]`));
    return;
  }
  const forbiddenKeys = new Set([
    'trueType',
    'forgedBy',
    'originalFields',
    'sourceEventId',
    'groundTruthLog',
    'serverClues',
  ]);
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    expect(forbiddenKeys.has(key), `Forbidden key "${key}" leaked at ${path}`).toBe(false);
    if (key === 'visibleType') {
      expect(value, `Literal ALTERED leaked at ${path}.${key}`).not.toBe('ALTERED');
    }
    if (value === 'ALTERED') {
      throw new Error(`Literal string "ALTERED" leaked at ${path}.${key}`);
    }
    assertNoLeakInObject(value, `${path}.${key}`);
  }
}

describe('DECEPTION Sprint 1 — Zero-Leak Projection & Authoritative Rules', () => {
  it('enforces strict transit physics (rejects non-adjacent & mid-transit moves, completes at 3.5s)', () => {
    const engine = new MatchEngine({
      matchId: 'm_transit',
      players: makePlayers(5),
      seed: 42,
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'ENGINEER',
        p3: 'INVESTIGATOR',
        p4: 'SECURITY',
        p5: 'MEDIC',
      },
    });
    engine.startMatch();
    advanceToPhase(engine, 'MISSION');

    // Move p1 to CONTROL (adjacent to HUB if in HUB, else pick an actual adjacent & non-adjacent)
    const startRoom = engine.getSnapshotForPlayer('p1').myState.currentRoom;
    const nonAdjacent = FACILITY_GRAPH.nodes.find(
      (n) => n !== startRoom && !areRoomsAdjacent(startRoom, n)
    );
    const adjacent = FACILITY_GRAPH.nodes.find(
      (n) => n !== startRoom && areRoomsAdjacent(startRoom, n)
    )!;

    if (nonAdjacent) {
      const badMove = engine.move('p1', nonAdjacent, 'act_bad_move');
      expect(badMove.ok).toBe(false);
      expect(badMove.errorCode).toBe('NOT_ADJACENT');
    }

    const okMove = engine.move('p1', adjacent, 'act_ok_move');
    expect(okMove.ok).toBe(true);

    // Mid-transit rejection at +1,000ms (< 3,500ms)
    engine.advanceTime(1_000);
    const midSnap = engine.getSnapshotForPlayer('p1');
    expect(midSnap.myState.currentRoom).toBe(startRoom);
    expect(midSnap.myState.transitTargetRoom).toBe(adjacent);

    const midMove = engine.move('p1', startRoom, 'act_mid_move');
    expect(midMove.ok).toBe(false);
    expect(midMove.errorCode).toBe('IN_TRANSIT');

    // Complete transit after remaining 2,500ms (total 3,500ms)
    engine.advanceTime(FACILITY_GRAPH.transitDurationMs - 1_000);
    const doneSnap = engine.getSnapshotForPlayer('p1');
    expect(doneSnap.myState.currentRoom).toBe(adjacent);
    expect(doneSnap.myState.transitTargetRoom).toBeNull();

    // GroundTruth TRANSIT event recorded with exact doorId
    const gt = engine.__unsafeGetStateForTesting().groundTruthLog;
    const transitEv = gt.find((e) => e.type === 'TRANSIT' && e.actorId === 'p1');
    expect(transitEv).toBeDefined();
    expect(transitEv?.roomId).toBe(adjacent);
    expect(transitEv?.doorId).toBeDefined();
  });

  it('rejects too-fast mission submissions (anti-cheat) and enforces idempotent clientActionId', () => {
    const engine = new MatchEngine({
      matchId: 'm_anticheat',
      players: makePlayers(4),
      seed: 7,
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'ENGINEER',
        p3: 'INVESTIGATOR',
        p4: 'SECURITY',
      },
    });
    engine.startMatch();
    advanceToPhase(engine, 'MISSION');

    const tooFast = engine.submitTask('p3', 'HUB_RELAY_SYNC', 'hash_abc', 200, 'task_fast_1');
    expect(tooFast.ok).toBe(false);
    expect(tooFast.errorCode).toBe('TOO_FAST');

    const valid = engine.submitTask('p3', 'HUB_RELAY_SYNC', 'hash_abc', 4_500, 'task_ok_1');
    expect(valid.ok).toBe(true);
    const progressAfterFirst = engine.getSnapshotForPlayer('p3').facilityProgress;
    expect(progressAfterFirst).toBeGreaterThan(0);

    // Retry with same clientActionId MUST be idempotent (duplicate: true, no double progress)
    const retry = engine.submitTask('p3', 'HUB_RELAY_SYNC', 'hash_abc', 4_500, 'task_ok_1');
    expect(retry.ok).toBe(true);
    expect(retry.duplicate).toBe(true);
    expect(engine.getSnapshotForPlayer('p3').facilityProgress).toBe(progressAfterFirst);
  });

  it('resolves tied votes with NO CONTAINMENT (tie-skip rule)', () => {
    const engine = new MatchEngine({
      matchId: 'm_tie',
      players: makePlayers(4),
      seed: 101,
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'ENGINEER',
        p3: 'INVESTIGATOR',
        p4: 'SECURITY',
      },
    });
    engine.startMatch();
    advanceToPhase(engine, 'VOTING');

    // 2 votes on p1, 2 votes on p2 -> TIE -> NO CONTAINMENT
    engine.castVote('p1', 'p2', 'v1');
    engine.castVote('p2', 'p1', 'v2');
    engine.castVote('p3', 'p1', 'v3');
    engine.castVote('p4', 'p2', 'v4');

    expect(engine.getPhase()).toBe('RESOLUTION');
    const metrics = engine.getSimulationMetrics();
    expect(metrics.voteResolutions[0]?.outcome).toBe('TIE_SKIP');
    expect(metrics.voteResolutions[0]?.containedPlayerId).toBeNull();
    expect(engine.getSnapshotForPlayer('p1').myState.isContained).toBe(false);
    expect(engine.getSnapshotForPlayer('p2').myState.isContained).toBe(false);
  });

  it('applies Medic Shield override, blocks containment, consumes shield, and emits alert', () => {
    const engine = new MatchEngine({
      matchId: 'm_medic',
      players: makePlayers(5),
      seed: 202,
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'ENGINEER',
        p3: 'INVESTIGATOR',
        p4: 'SECURITY',
        p5: 'MEDIC',
      },
    });
    engine.startMatch();
    advanceToPhase(engine, 'VOTING');

    // Medic shields p2
    const shieldRes = engine.setMedicShield('p5', 'p2', 'shield_1');
    expect(shieldRes.ok).toBe(true);

    // Majority votes p2 (4 vs 1)
    engine.castVote('p1', 'p2', 'mv1');
    engine.castVote('p3', 'p2', 'mv2');
    engine.castVote('p4', 'p2', 'mv3');
    engine.castVote('p5', 'p2', 'mv4');
    const lastRes = engine.castVote('p2', 'p1', 'mv5');

    const overrideAlert = lastRes.events.find(
      (e) => e.type === 'PUBLIC_ALERT' && e.message === 'Containment Override Detected.'
    );
    expect(overrideAlert).toBeDefined();
    expect(engine.getSnapshotForPlayer('p2').myState.isContained).toBe(false);
    expect(engine.getSimulationMetrics().voteResolutions[0]?.outcome).toBe(
      'MEDIC_SHIELD_OVERRIDE'
    );

    // Shield cannot be reused
    advanceToPhase(engine, 'MISSION');
    advanceToPhase(engine, 'VOTING');
    const reuseRes = engine.setMedicShield('p5', 'p3', 'shield_2');
    expect(reuseRes.ok).toBe(false);
    expect(reuseRes.errorCode).toBe('SHIELD_USED');
  });

  it('prevents zero-leak violations: no ALTERED, no hidden roles, no disruptionEnergy, no Ground Truth before ENDED', () => {
    const engine = new MatchEngine({
      matchId: 'm_zeroleak',
      players: makePlayers(6),
      seed: 303,
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'SABOTEUR',
        p3: 'ENGINEER',
        p4: 'INVESTIGATOR',
        p5: 'SECURITY',
        p6: 'MEDIC',
      },
    });
    engine.startMatch();

    // Round 1: Mission + trigger Sensor Blackout + Evidence + Discussion + Voting (SKIP)
    advanceToPhase(engine, 'MISSION');
    const sabRes = engine.triggerSabotage('p1', 'SENSOR_BLACKOUT', 'POWER', 'sab_r1');
    expect(sabRes.ok).toBe(true);
    engine.advanceTime(2_000);
    advanceToPhase(engine, 'DISCUSSION');

    // Round 1 skip everyone so Round 2 starts (unlocking Forge Charges)
    advanceToPhase(engine, 'VOTING');
    for (const pid of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) {
      engine.castVote(pid, 'SKIP', `skip_r1_${pid}`);
    }

    // Round 2: Mission -> move -> Evidence -> Discussion (Saboteur forges & shares!)
    advanceToPhase(engine, 'MISSION');
    const adjRoom = FACILITY_GRAPH.nodes.find((n) =>
      areRoomsAdjacent(engine.getSnapshotForPlayer('p3').myState.currentRoom, n)
    )!;
    engine.move('p3', adjRoom, 'mv_p3_r2');
    engine.advanceTime(4_000);

    // Also test TIMESTAMP_DRIFT Solvability Invariant
    engine.__unsafeGetStateForTesting().disruptionEnergy = 100;
    const driftRes = engine.triggerSabotage('p2', 'TIMESTAMP_DRIFT', 'POWER', 'drift_r2');
    expect(driftRes.ok).toBe(true);

    advanceToPhase(engine, 'DISCUSSION');

    const p1SnapBeforeForge = engine.getSnapshotForPlayer('p1');
    expect(p1SnapBeforeForge.myState.forgeCharges).toBeGreaterThanOrEqual(1);
    const clueToForge = p1SnapBeforeForge.myState.privateClues[0]!;
    const forgeRes = engine.forgeClue('p1', clueToForge.clueId, 'actor', 'p3', 'forge_1');
    expect(forgeRes.ok).toBe(true);
    const shareRes = engine.shareClue('p1', clueToForge.clueId, 'share_1');
    expect(shareRes.ok).toBe(true);

    // Solvability Invariant MUST hold for BOTH the forgery and the Timestamp Drift!
    const solvability = engine.getSolvabilityReport();
    expect(solvability.solvable).toBe(true);
    expect(solvability.alteredCount).toBe(1);
    expect(solvability.coveredCount).toBe(1);
    expect(solvability.driftCount).toBe(1);
    expect(solvability.driftsCovered).toBe(1);

    // Build Truth Timeline prior to ENDED MUST throw!
    expect(() => engine.getTruthTimeline()).toThrow();

    // Check EVERY player's serialized JSON snapshot for zero leaks!
    const rawState = engine.__unsafeGetStateForTesting();
    for (const pid of rawState.playerOrder) {
      const snap = projectForPlayer(rawState, pid);
      const serialized = JSON.stringify(snap);
      const parsed = JSON.parse(serialized) as typeof snap;

      // Deep recursive forbidden key & "ALTERED" value check
      assertNoLeakInObject(parsed);

      // No publicPlayer entry may contain role, team, or disruptionEnergy
      for (const pub of parsed.publicPlayers) {
        expect('role' in pub).toBe(false);
        expect('team' in pub).toBe(false);
        expect('disruptionEnergy' in pub).toBe(false);
      }

      // Crew victims MUST NOT receive disruptionEnergy or Saboteur role string
      if (rawState.players.get(pid)!.team !== 'SABOTEUR') {
        expect(parsed.myState.disruptionEnergy).toBeUndefined();
        expect(serialized).not.toContain('"SABOTEUR"');
        expect(serialized).not.toContain('"forgedBy"');
        expect(serialized).not.toContain('"trueType"');
        expect(serialized).not.toContain('"originalFields"');
        expect(serialized).not.toContain('"sourceEventId"');
      } else {
        expect(typeof parsed.myState.disruptionEnergy).toBe('number');
      }
    }

    // Also verify all 5 ClueType projections exist inside serverClues
    const seenTypes = new Set(
      [...rawState.serverClues.values()].map((c) => c.trueType)
    );
    expect(seenTypes.has('ALTERED')).toBe(true);
    expect(seenTypes.has('PRIVATE')).toBe(true);
    expect(seenTypes.has('INCOMPLETE')).toBe(true);
    expect(seenTypes.has('VERIFIED') || seenTypes.has('CONTEXTUAL')).toBe(true);
  });

  it('supports Containment Diagnostic Ping and blocks Contained players from voting', () => {
    const engine = new MatchEngine({
      matchId: 'm_containment',
      players: makePlayers(4),
      seed: 404,
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'ENGINEER',
        p3: 'INVESTIGATOR',
        p4: 'SECURITY',
      },
    });
    engine.startMatch();
    advanceToPhase(engine, 'VOTING');

    // Contain p2 (Crew)
    engine.castVote('p1', 'p2', 'cv1');
    engine.castVote('p3', 'p2', 'cv2');
    engine.castVote('p4', 'p2', 'cv3');
    engine.castVote('p2', 'p1', 'cv4');
    expect(engine.getSnapshotForPlayer('p2').myState.isContained).toBe(true);

    // Round 2 Mission: p2 drops anonymous Diagnostic Ping onto Pinboard
    advanceToPhase(engine, 'MISSION');
    expect(engine.getSnapshotForPlayer('p2').myState.diagnosticPingAvailable).toBe(true);
    const pingRes = engine.diagnosticPing('p2', 'POWER' as RoomId, 'ping_1');
    expect(pingRes.ok).toBe(true);

    const pinnedAfterPing = engine.getSnapshotForPlayer('p3').pinnedClues;
    const pingCard = pinnedAfterPing.find((c) => c.provenance.ownerId === 'CONTAINMENT_PING');
    expect(pingCard).toBeDefined();
    expect(pingCard?.visibleType).toBe('INCOMPLETE');

    // Cannot vote while contained
    advanceToPhase(engine, 'VOTING');
    const badVote = engine.castVote('p2', 'p1', 'contained_vote');
    expect(badVote.ok).toBe(false);
    expect(badVote.errorCode).toBe('CONTAINED');
  });

  it('computes Archetype Awards and exposes Truth Timeline ONLY when phase === ENDED', () => {
    const engine = new MatchEngine({
      matchId: 'm_awards',
      players: makePlayers(5),
      seed: 505,
      forcedRoles: {
        p1: 'SABOTEUR',
        p2: 'ENGINEER',
        p3: 'INVESTIGATOR',
        p4: 'SECURITY',
        p5: 'MEDIC',
      },
    });
    engine.startMatch();
    advanceToPhase(engine, 'VOTING');

    // Everyone votes out the Saboteur -> CREW win!
    engine.castVote('p2', 'p1', 'av2');
    engine.castVote('p3', 'p1', 'av3');
    engine.castVote('p4', 'p1', 'av4');
    engine.castVote('p5', 'p1', 'av5');
    engine.castVote('p1', 'p2', 'av1');
    advanceToPhase(engine, 'ENDED');

    const timeline = engine.getTruthTimeline();
    expect(timeline.winningTeam).toBe('CREW');
    expect(timeline.winReason).toBe('ALL_SABOTEURS_CONTAINED');
    expect(timeline.roles['p1']).toBe('SABOTEUR');
    expect(Array.isArray(timeline.groundTruthLog)).toBe(true);
    expect(Array.isArray(calculateArchetypeAwards(engine.__unsafeGetStateForTesting()))).toBe(
      true
    );
  });

  it('validates Socket.IO payloads strictly through Zod schemas in packages/shared', () => {
    expect(
      ActionMoveSchema.safeParse({ clientActionId: 'abc', targetRoom: 'POWER' }).success
    ).toBe(true);
    expect(
      ActionMoveSchema.safeParse({ clientActionId: 'abc', targetRoom: 'AIRLOCK' }).success
    ).toBe(false);
    expect(
      ActionTaskSubmitSchema.safeParse({
        clientActionId: 't1',
        missionId: 'HUB_RELAY_SYNC',
        solutionHash: 'xyz',
        elapsedMs: 2500,
      }).success
    ).toBe(true);
    expect(
      ClueForgeSchema.safeParse({
        clientActionId: 'f1',
        clueId: 'clue_1',
        field: 'actor',
        fakeValue: 'p2',
      }).success
    ).toBe(true);
    expect(
      ClueShareSchema.safeParse({
        clientActionId: 's1',
        clueId: 'clue_1',
        redactField: 'room',
      }).success
    ).toBe(true);
    expect(
      VoteCastSchema.safeParse({ clientActionId: 'v1', targetPlayerId: 'SKIP' }).success
    ).toBe(true);
    expect(
      VoteCastSchema.safeParse({ clientActionId: 'v1', targetPlayerId: '' }).success
    ).toBe(false);
  });
});
