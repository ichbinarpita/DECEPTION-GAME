import {
  FACILITY_GRAPH,
  ROOM_MISSIONS,
  areRoomsAdjacent,
  findShortestPath,
  type ClientMatchSnapshot,
  type ClueCard,
  type RoomId,
} from '@deception/shared';
import type { MatchEngine, SeededRng } from '@deception/server';

export type BotPersona =
  | 'LogicalCrew'
  | 'NoisyCrew'
  | 'StealthSab'
  | 'AggroSab'
  | 'WhistleblowerBot';

export interface BotContext {
  playerId: string;
  persona: BotPersona;
  rng: SeededRng;
  actionCounter: number;
  framedTargetId: string | null;
  sabotagedBlackoutR1: boolean;
  sabotagedLockR1: boolean;
  nextActionAtMs: number;
  lastTaskRound: number;
}

function nextId(ctx: BotContext, prefix: string): string {
  ctx.actionCounter += 1;
  return `${ctx.playerId}_${prefix}_${ctx.actionCounter}`;
}

function roomForMission(missionId: string): RoomId {
  for (const [room, list] of Object.entries(ROOM_MISSIONS)) {
    if (list.includes(missionId)) return room as RoomId;
  }
  return 'HUB';
}

function extractDoorId(headline: string): string | null {
  const m = headline.match(/\b(D[1-8])\s+Sensor:/);
  return m ? m[1]! : null;
}

function parseClockToSec(token: string): number | null {
  const m = token.trim().match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function timeWindowsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const parseRange = (s: string): [number, number] | null => {
    if (s.includes('-')) {
      const [lo, hi] = s.split('-');
      const loSec = lo ? parseClockToSec(lo) : null;
      const hiSec = hi ? parseClockToSec(hi) : null;
      if (loSec !== null && hiSec !== null) return [loSec, hiSec];
      return null;
    }
    const exact = parseClockToSec(s);
    return exact !== null ? [exact, exact] : null;
  };
  const ra = parseRange(a);
  const rb = parseRange(b);
  if (!ra || !rb) return false;
  // Require at least one exact timestamp inside the other's narrow window (avoid wide overlaps)
  const aIsExact = ra[0] === ra[1];
  const bIsExact = rb[0] === rb[1];
  if (aIsExact && !bIsExact) return ra[0] >= rb[0] && ra[0] <= rb[1];
  if (bIsExact && !aIsExact) return rb[0] >= ra[0] && rb[0] <= ra[1];
  return false;
}

function isSabotageCrewClueMatch(
  a: ClueCard,
  b: ClueCard
): boolean {
  if (a.clueId === b.clueId) return false;
  if (a.round !== b.round) return false;
  if (!a.fields.timeWindow || !b.fields.timeWindow) return false;
  if (a.fields.timeWindow === 'REDACTED' || b.fields.timeWindow === 'REDACTED') return false;
  if (!timeWindowsMatch(a.fields.timeWindow, b.fields.timeWindow)) return false;
  if (!a.fields.room || !b.fields.room) return false;
  if (a.fields.room === 'REDACTED' || b.fields.room === 'REDACTED') return false;
  if (a.fields.room !== b.fields.room) return false;
  if (!a.fields.actor || !b.fields.actor) return false;
  if (a.fields.actor === 'REDACTED' || b.fields.actor === 'REDACTED') return false;
  if (a.fields.actor === b.fields.actor) return false;

  // Match exact door sensor + timestamp to avoid coincidental same-second entries
  const doorA = extractDoorId(a.headline);
  const doorB = extractDoorId(b.headline);
  if (doorA && doorB && doorA !== doorB) return false;
  return true;
}

function buildSuspicionMap(
  snap: ClientMatchSnapshot,
  ctx: BotContext
): Map<string, number> {
  const scores = new Map<string, number>();
  const activeOthers = snap.publicPlayers.filter(
    (p) => !p.isContained && p.playerId !== snap.myState.playerId
  );
  for (const p of activeOthers) {
    scores.set(p.playerId, 0);
  }

  const bump = (pid: string | undefined, delta: number) => {
    if (!pid || pid === 'REDACTED' || pid === 'CONTAINMENT_PING') return;
    if (!scores.has(pid)) return;
    scores.set(pid, (scores.get(pid) ?? 0) + delta);
  };

  // Own reliable anchors (strictly from player's zero-leak snapshot!)
  const myAnchors = snap.myState.privateClues.filter(
    (c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE'
  );

  for (const pinned of snap.pinnedClues) {
    const sharer = pinned.provenance.sharedBy;

    // Exposed forgery via Analyst audit is definitive proof against sharer
    if (pinned.provenance.auditedStatus === 'EXPOSED_FORGERY') {
      bump(sharer, 18);
      if (pinned.fields.actor && pinned.fields.actor !== 'REDACTED') {
        bump(pinned.fields.actor, -5);
      }
      continue;
    }

    // Confirmed true via Analyst audit reduces suspicion on sharer
    if (pinned.provenance.auditedStatus === 'CONFIRMED_TRUE') {
      bump(sharer, -3);
      continue;
    }

    if (ctx.persona === 'LogicalCrew') {
      // Check mathematical contradictions against own VERIFIED/PRIVATE anchors
      for (const anchor of myAnchors) {
        if (isSabotageCrewClueMatch(anchor, pinned)) {
          bump(sharer, 10);
          if (pinned.fields.actor && pinned.fields.actor !== 'REDACTED') {
            bump(pinned.fields.actor, -2.5);
          }
        }
      }
      // Also check pinned-vs-pinned contradictions
      for (const other of snap.pinnedClues) {
        if (
          (other.visibleType === 'VERIFIED' || other.visibleType === 'PRIVATE') &&
          other.provenance.sharedBy !== sharer &&
          isSabotageCrewClueMatch(other, pinned)
        ) {
          bump(sharer, 3.5);
        }
      }
      // Sharers whose clues are repeatedly flagged CONTRADICTS accumulate high suspicion
      bump(sharer, pinned.reactions.CONTRADICTS.length * 4.5);
      // Contextual alarm clue nudges mildly
      if (pinned.headline.toLowerCase().includes('alarm') && pinned.fields.actor) {
        bump(pinned.fields.actor, 1.0);
      }
      bump(pinned.fields.actor, pinned.reactions.DOUBT.length * 0.35);
    } else if (ctx.persona === 'NoisyCrew') {
      // NoisyCrew is impulsive in R1, but in R2-R3 checks contradictions & follows consensus
      if (snap.round >= 2) {
        for (const anchor of myAnchors) {
          if (isSabotageCrewClueMatch(anchor, pinned)) {
            bump(sharer, 12.0);
          }
        }
        if (pinned.reactions.CONTRADICTS.length > 0) {
          bump(sharer, pinned.reactions.CONTRADICTS.length * 14.0);
        }
      }
      if (pinned.fields.actor && pinned.fields.actor !== 'REDACTED' && pinned.reactions.CONTRADICTS.length === 0) {
        const lower = pinned.headline.toLowerCase();
        const isAlarmLinked = lower.includes('alarm') || lower.includes('power dip');
        const weight = isAlarmLinked ? 1.8 : 0.4;
        bump(pinned.fields.actor, weight);
      }
      bump(pinned.fields.actor, pinned.reactions.DOUBT.length * 0.4);
      bump(pinned.fields.actor, -pinned.reactions.VOUCH.length * 0.25);
    } else if (ctx.persona === 'WhistleblowerBot') {
      for (const anchor of myAnchors) {
        if (isSabotageCrewClueMatch(anchor, pinned)) {
          bump(sharer, 10);
        }
      }
      bump(sharer, pinned.reactions.CONTRADICTS.length * 5);
    }
  }

  return scores;
}

export function runBotMissionStep(
  engine: MatchEngine,
  ctx: BotContext,
  snap: ClientMatchSnapshot,
  nowMs: number
): void {
  if (nowMs < ctx.nextActionAtMs) return;

  // Contained players run 1 Diagnostic Ping per Mission phase
  if (snap.myState.isContained) {
    if (snap.myState.diagnosticPingAvailable) {
      const targetRoom = ctx.rng.pick(FACILITY_GRAPH.nodes);
      engine.diagnosticPing(ctx.playerId, targetRoom, nextId(ctx, 'ping'));
    }
    ctx.nextActionAtMs = nowMs + 15_000;
    return;
  }

  if (snap.myState.transitTargetRoom !== null) {
    ctx.nextActionAtMs = (snap.myState.transitEndsAtMs ?? nowMs + 1_000) + 200;
    return;
  }

  // Saboteur personas trigger truth-warping sabotages
  if (snap.myState.team === 'SABOTEUR' && snap.myState.disruptionEnergy !== undefined) {
    if (ctx.persona === 'StealthSab') {
      if (!ctx.sabotagedBlackoutR1 && snap.round === 1 && snap.myState.disruptionEnergy >= 35) {
        const res = engine.triggerSabotage(
          ctx.playerId,
          'SENSOR_BLACKOUT',
          snap.myState.currentRoom,
          nextId(ctx, 'sab_blackout')
        );
        if (res.ok) ctx.sabotagedBlackoutR1 = true;
      } else if (snap.round >= 2 && snap.myState.disruptionEnergy >= 40) {
        const targetRoom = ctx.rng.pick(['POWER', 'CONTROL', 'LAB'] as const);
        engine.triggerSabotage(
          ctx.playerId,
          'TIMESTAMP_DRIFT',
          targetRoom,
          nextId(ctx, 'sab_drift')
        );
      }
    } else if (ctx.persona === 'AggroSab') {
      if (!ctx.sabotagedLockR1 && snap.myState.disruptionEnergy >= 30) {
        const res = engine.triggerSabotage(
          ctx.playerId,
          'BULKHEAD_LOCK',
          snap.myState.currentRoom,
          nextId(ctx, 'sab_lock')
        );
        if (res.ok) ctx.sabotagedLockR1 = true;
      } else if (snap.round >= 2 && snap.myState.disruptionEnergy >= 35) {
        engine.triggerSabotage(
          ctx.playerId,
          'SENSOR_BLACKOUT',
          snap.myState.currentRoom,
          nextId(ctx, 'sab_blackout_agg')
        );
      }
    }

    // Fake task timing + roam to generate realistic telemetry
    if (ctx.rng.next() < 0.45) {
      const fakeMission = ROOM_MISSIONS[snap.myState.currentRoom][0]!;
      engine.submitTask(
        ctx.playerId,
        fakeMission,
        'fake_hash',
        ctx.rng.int(4_000, 9_500),
        nextId(ctx, 'fake_task')
      );
      ctx.nextActionAtMs = nowMs + ctx.rng.int(12_000, 22_000);
      return;
    }

    const neighbors = FACILITY_GRAPH.nodes.filter((r) =>
      areRoomsAdjacent(snap.myState.currentRoom, r)
    );
    if (neighbors.length > 0) {
      engine.move(ctx.playerId, ctx.rng.pick(neighbors), nextId(ctx, 'mv'));
    }
    ctx.nextActionAtMs = nowMs + ctx.rng.int(10_000, 18_000);
    return;
  }

  // Crew / Neutral mission behavior
  const isDriftActive = snap.activeSabotages.some((s) => s.kind === 'TIMESTAMP_DRIFT');
  if (snap.myState.role === 'ENGINEER' && isDriftActive) {
    if (snap.myState.currentRoom === 'CONTROL') {
      engine.submitTask(
        ctx.playerId,
        'CONTROL_CLOCK_CALIBRATION',
        'cal_hash',
        ctx.rng.int(2_500, 4_500),
        nextId(ctx, 'cal')
      );
      ctx.nextActionAtMs = nowMs + 14_000;
      return;
    }
    const path = findShortestPath(snap.myState.currentRoom, 'CONTROL');
    if (path[0]) {
      engine.move(ctx.playerId, path[0], nextId(ctx, 'mv_ctrl'));
      ctx.nextActionAtMs = nowMs + 5_000;
      return;
    }
  }

  // Pick a mission (realistic Crew pacing disrupted by active sabotages)
  const blackoutPenalty = snap.activeSabotages.some((s) => s.kind === 'SENSOR_BLACKOUT')
    ? 0.72
    : 1.0;
  const canDoTaskThisRound = ctx.lastTaskRound !== snap.round;
  const doTaskProb = (ctx.persona === 'LogicalCrew' ? 0.42 : 0.30) * blackoutPenalty;
  if (canDoTaskThisRound && ctx.rng.next() < doTaskProb) {
    const assignedMission = snap.myState.assignedMissionIds[snap.round - 1];
    const missionId = assignedMission ?? ctx.rng.pick(ROOM_MISSIONS[snap.myState.currentRoom]);
    const targetRoom = roomForMission(missionId);
    if (snap.myState.currentRoom === targetRoom) {
      const res = engine.submitTask(
        ctx.playerId,
        missionId,
        `sol_${missionId}`,
        ctx.rng.int(6_000, 14_000),
        nextId(ctx, 'task')
      );
      if (res.ok) {
        ctx.lastTaskRound = snap.round;
        ctx.nextActionAtMs = nowMs + ctx.rng.int(18_000, 30_000);
        return;
      }
    }
  }

  // Move along shortest path toward this round's assigned mission room or roam to generate telemetry
  const assignedTarget = snap.myState.assignedMissionIds[snap.round - 1];
  const desiredRoom =
    canDoTaskThisRound && assignedTarget
      ? roomForMission(assignedTarget)
      : ctx.rng.pick(FACILITY_GRAPH.nodes);
  const path = findShortestPath(snap.myState.currentRoom, desiredRoom);
  const nextRoom =
    path[0] ??
    ctx.rng.pick(
      FACILITY_GRAPH.nodes.filter((r) => areRoomsAdjacent(snap.myState.currentRoom, r))
    );
  engine.move(ctx.playerId, nextRoom, nextId(ctx, 'mv'));
  ctx.nextActionAtMs = nowMs + ctx.rng.int(14_000, 24_000);
}

export function runBotDiscussionStep(
  engine: MatchEngine,
  ctx: BotContext,
  snap: ClientMatchSnapshot
): void {
  if (snap.myState.isContained) return;

  const alreadyPinned = new Set(snap.pinnedClues.map((c) => c.clueId));
  const ownUnpinned = snap.myState.privateClues.filter((c) => !alreadyPinned.has(c.clueId));
  const activeOthers = snap.publicPlayers.filter(
    (p) => !p.isContained && p.playerId !== snap.myState.playerId
  );

  if (ctx.persona === 'StealthSab' || ctx.persona === 'AggroSab') {
    // AggroSab sends Proximity Whisper to build false trust
    if (
      ctx.persona === 'AggroSab' &&
      snap.myState.whisperTargetsAvailable.length > 0
    ) {
      const target = ctx.rng.pick(snap.myState.whisperTargetsAvailable);
      engine.sendWhisper(
        ctx.playerId,
        target,
        'Trust me, I saw someone else near the alarm.',
        nextId(ctx, 'whisper')
      );
    }

    // Spend Forge Charge in Round 2+ to frame an active Crew member.
    // In 4p Compact mode (no teammate cover), StealthSab plays more conservatively
    // so it doesn't hand Crew a solo-contradiction giveaway every single match.
    const isSoloLobby = snap.publicPlayers.length <= 5;
    const forgeChance =
      isSoloLobby && ctx.persona === 'StealthSab' ? 0.15 : 1.0;
    if (
      snap.myState.forgeCharges > 0 &&
      ownUnpinned.length > 0 &&
      activeOthers.length > 0 &&
      ctx.rng.next() < forgeChance
    ) {
      const clueToForge =
        ownUnpinned.find((c) => c.fields.actor && c.fields.actor !== 'REDACTED') ??
        ownUnpinned[0]!;
      const frameTarget = ctx.rng.pick(activeOthers).playerId;
      ctx.framedTargetId = frameTarget;
      const forged = engine.forgeClue(
        ctx.playerId,
        clueToForge.clueId,
        'actor',
        frameTarget,
        nextId(ctx, 'forge')
      );
      if (forged.ok) {
        engine.shareClue(ctx.playerId, clueToForge.clueId, nextId(ctx, 'share_forged'));
        return;
      }
    }

    // Otherwise share an incomplete/contextual clue (possibly redacted) to stir confusion
    const decoy =
      ownUnpinned.find(
        (c) => c.visibleType === 'CONTEXTUAL' || c.visibleType === 'INCOMPLETE'
      ) ?? ownUnpinned[0];
    if (decoy) {
      const redact = ctx.rng.next() < 0.35 ? ('timeWindow' as const) : undefined;
      engine.shareClue(ctx.playerId, decoy.clueId, nextId(ctx, 'share_decoy'), redact);
    }

    // Push doubt on a random non-self target
    if (snap.pinnedClues.length > 0 && ctx.rng.next() < 0.65) {
      const card = ctx.rng.pick(snap.pinnedClues);
      engine.reactToClue(ctx.playerId, card.clueId, 'DOUBT', nextId(ctx, 'sab_react'));
    }
    return;
  }

  // WhistleblowerBot stays low-profile, exposes forged clues via CONTRADICTS, and survives
  if (ctx.persona === 'WhistleblowerBot') {
    if (ownUnpinned.length > 0 && ctx.rng.next() < 0.6) {
      const card =
        ownUnpinned.find((c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE') ??
        ownUnpinned[0]!;
      engine.shareClue(ctx.playerId, card.clueId, nextId(ctx, 'wb_share'));
    }
    const myAnchors = snap.myState.privateClues.filter(
      (c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE'
    );
    for (const pinned of snap.pinnedClues) {
      if (pinned.provenance.sharedBy === ctx.playerId) continue;
      if (pinned.provenance.sharedBy === 'CONTAINMENT_PING') continue;
      const contradictsAnchor =
        pinned.provenance.auditedStatus === 'EXPOSED_FORGERY' ||
        myAnchors.some((a) => isSabotageCrewClueMatch(a, pinned));
      if (contradictsAnchor) {
        engine.reactToClue(ctx.playerId, pinned.clueId, 'CONTRADICTS', nextId(ctx, 'wb_expose'));
      }
    }
    return;
  }

  // Crew personas
  if (ctx.persona === 'LogicalCrew') {
    const preferred =
      ownUnpinned.find((c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE') ??
      ownUnpinned[0];
    if (preferred) {
      engine.shareClue(ctx.playerId, preferred.clueId, nextId(ctx, 'share_verified'));
    }

    // Cross-reference pinned clues and mark CONTRADICTS / VOUCH
    const myAnchors = snap.myState.privateClues.filter(
      (c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE'
    );
    for (const pinned of snap.pinnedClues) {
      if (pinned.provenance.sharedBy === ctx.playerId) continue;
      const contradicts = myAnchors.some((a) => isSabotageCrewClueMatch(a, pinned));
      if (contradicts) {
        engine.reactToClue(ctx.playerId, pinned.clueId, 'CONTRADICTS', nextId(ctx, 'contra'));
      } else if (pinned.visibleType === 'VERIFIED' && ctx.rng.next() < 0.35) {
        engine.reactToClue(ctx.playerId, pinned.clueId, 'VOUCH', nextId(ctx, 'vouch'));
      }
    }

      // Analyst audits a suspicious pinned clue (prioritize clues already flagged CONTRADICTS, else R2+ cards)
    if (snap.myState.role === 'ANALYST' && snap.pinnedClues.length > 0 && snap.round >= 2) {
      const targetClue =
        snap.pinnedClues.find(
          (c) =>
            !c.provenance.auditedStatus &&
            c.reactions.CONTRADICTS.length > 0 &&
            c.provenance.sharedBy !== ctx.playerId
        ) ??
        snap.pinnedClues.find(
          (c) =>
            c.round >= 2 &&
            !c.provenance.auditedStatus &&
            c.provenance.sharedBy !== undefined &&
            c.provenance.sharedBy !== 'CONTAINMENT_PING' &&
            c.provenance.sharedBy !== ctx.playerId
        );
      if (targetClue) {
        engine.analystAudit(ctx.playerId, targetClue.clueId, nextId(ctx, 'audit'));
      }
    }
  } else {
    // NoisyCrew pins Incomplete / Contextual clues quickly and reacts emotionally
    const noisyPick =
      ownUnpinned.find(
        (c) => c.visibleType === 'INCOMPLETE' || c.visibleType === 'CONTEXTUAL'
      ) ?? ownUnpinned[0];
    if (noisyPick) {
      engine.shareClue(ctx.playerId, noisyPick.clueId, nextId(ctx, 'share_noisy'));
    }
    if (snap.pinnedClues.length > 0) {
      const myAnchors = snap.myState.privateClues.filter(
        (c) => c.visibleType === 'VERIFIED' || c.visibleType === 'PRIVATE'
      );
      if (snap.round >= 2) {
        for (const pinned of snap.pinnedClues) {
          if (pinned.provenance.sharedBy === ctx.playerId) continue;
          if (myAnchors.some((a) => isSabotageCrewClueMatch(a, pinned))) {
            engine.reactToClue(ctx.playerId, pinned.clueId, 'CONTRADICTS', nextId(ctx, 'noisy_contra'));
          }
        }
      }
      const card = ctx.rng.pick(snap.pinnedClues);
      const react = ctx.rng.next() < 0.55 ? 'DOUBT' : 'VOUCH';
      engine.reactToClue(ctx.playerId, card.clueId, react, nextId(ctx, 'noisy_react'));
    }
  }
}

export function runBotVotingStep(
  engine: MatchEngine,
  ctx: BotContext,
  snap: ClientMatchSnapshot
): void {
  if (snap.myState.isContained) return;

  const activeOthers = snap.publicPlayers.filter(
    (p) => !p.isContained && p.playerId !== snap.myState.playerId
  );
  if (activeOthers.length === 0) {
    engine.castVote(ctx.playerId, 'SKIP', nextId(ctx, 'vote_skip'));
    return;
  }

  // Medic strategically shields a high-trust target (or self) when active
  if (snap.myState.role === 'MEDIC' && snap.round >= 2 && ctx.rng.next() < 0.65) {
    const shieldTarget =
      ctx.rng.next() < 0.5 ? snap.myState.playerId : ctx.rng.pick(activeOthers).playerId;
    engine.setMedicShield(ctx.playerId, shieldTarget, nextId(ctx, 'shield'));
  }

  if (ctx.persona === 'StealthSab' || ctx.persona === 'AggroSab') {
    const target =
      ctx.framedTargetId && activeOthers.some((p) => p.playerId === ctx.framedTargetId)
        ? ctx.framedTargetId
        : ctx.rng.pick(activeOthers).playerId;
    if (snap.round === 1 && ctx.persona === 'StealthSab' && ctx.rng.next() < 0.45) {
      engine.castVote(ctx.playerId, 'SKIP', nextId(ctx, 'sab_skip'));
    } else {
      engine.castVote(ctx.playerId, target, nextId(ctx, 'sab_vote'));
    }
    return;
  }

  const suspicion = buildSuspicionMap(snap, ctx);
  let bestTarget: string | null = null;
  let bestScore = -Infinity;
  for (const [pid, score] of suspicion.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestTarget = pid;
    }
  }

  if (ctx.persona === 'WhistleblowerBot') {
    // Vote cautiously to survive; side against provably contradicted sharers in late rounds
    if (snap.round <= 2 && bestScore < 6) {
      engine.castVote(ctx.playerId, 'SKIP', nextId(ctx, 'wb_skip'));
      return;
    }
    const target =
      bestTarget && bestScore >= 4 ? bestTarget : 'SKIP';
    engine.castVote(ctx.playerId, target, nextId(ctx, 'wb_vote'));
    return;
  }

  if (ctx.persona === 'LogicalCrew') {
    // Round 1: require strong evidence (>= 3.0) to vote out; else cautious SKIP
    if (snap.round === 1 && bestScore < 3.0) {
      engine.castVote(ctx.playerId, 'SKIP', nextId(ctx, 'log_skip_r1'));
      return;
    }
    // Round 2: moderate threshold
    if (snap.round === 2 && bestScore < 2.2 && ctx.rng.next() < 0.35) {
      engine.castVote(ctx.playerId, 'SKIP', nextId(ctx, 'log_skip_r2'));
      return;
    }
    // Round 3: decisive vote on top suspect (or tie-breaker toward non-verified sharers)
    if (snap.round === 3 && bestTarget && bestScore > 0) {
      engine.castVote(ctx.playerId, bestTarget, nextId(ctx, 'log_vote_r3'));
      return;
    }
    const target = bestTarget ?? ctx.rng.pick(activeOthers).playerId;
    engine.castVote(ctx.playerId, target, nextId(ctx, 'log_vote'));
  } else {
    // NoisyCrew mostly skips Round 1 unless strongly pushed by consensus or verified contradictions
    if (snap.round === 1 && ctx.rng.next() < 0.72) {
      engine.castVote(ctx.playerId, 'SKIP', nextId(ctx, 'noisy_skip'));
      return;
    }
    const target =
      bestTarget && bestScore > 0
        ? bestTarget
        : ctx.rng.pick(activeOthers).playerId;
    engine.castVote(ctx.playerId, target, nextId(ctx, 'noisy_vote'));
  }
}
