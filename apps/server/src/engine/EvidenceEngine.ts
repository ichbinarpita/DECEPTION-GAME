import type {
  ClueCard,
  GroundTruthEvent,
  RoomId,
  ServerClueRecord,
} from '@deception/shared';
import type { SeededRng } from './rng.js';
import type { BalanceConfig, ServerMatchState } from './types.js';

function formatClock(msFromStart: number): string {
  const totalSec = Math.max(0, Math.floor(msFromStart / 1000));
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/**
 * Pure EvidenceEngine implementing all 5 Clue Projections:
 *  - VERIFIED
 *  - INCOMPLETE
 *  - CONTEXTUAL
 *  - ALTERED (via Saboteur Forge)
 *  - PRIVATE (Role telemetry & Solvability anchors)
 *
 * Enforces the mandatory SOLVABILITY INVARIANT:
 * Whenever a Saboteur forges a clue (trueType === 'ALTERED') or triggers
 * TIMESTAMP_DRIFT, at least one active Crew member already holds—or immediately
 * receives—a VERIFIED or PRIVATE anchor clue that logically contradicts the lie.
 */
export class EvidenceEngine {
  private clueCounter = 0;

  constructor(
    private readonly rng: SeededRng,
    private readonly config: BalanceConfig
  ) {}

  private nextClueId(): string {
    this.clueCounter += 1;
    return `clue_${this.clueCounter}`;
  }

  private getDisplayName(state: ServerMatchState, playerId: string): string {
    return state.players.get(playerId)?.displayName ?? playerId;
  }

  private getClockOffsetMs(state: ServerMatchState, roomId?: RoomId): number {
    if (!roomId) return 0;
    return state.timestampDriftOffsetsMs[roomId] ?? 0;
  }

  private isBlackoutActiveAt(state: ServerMatchState, timestampMs: number): boolean {
    return state.activeSabotages.some(
      (sab) =>
        sab.kind === 'SENSOR_BLACKOUT' &&
        sab.startedAtMs <= timestampMs &&
        sab.endsAtMs >= timestampMs
    );
  }

  private addClueToPlayer(
    state: ServerMatchState,
    playerId: string,
    record: ServerClueRecord
  ): ServerClueRecord {
    state.serverClues.set(record.clueId, record);
    const list = state.privateClueIdsByPlayer.get(playerId) ?? [];
    list.push(record.clueId);
    state.privateClueIdsByPlayer.set(playerId, list);
    return record;
  }

  private buildVerifiedFromEvent(
    state: ServerMatchState,
    event: GroundTruthEvent,
    ownerId: string,
    forcePrivate = false
  ): ServerClueRecord {
    const offsetMs = this.getClockOffsetMs(state, event.roomId);
    const relativeMs = event.timestampMs - state.startedAtMs + offsetMs;
    const clock = formatClock(relativeMs);
    const actorName = this.getDisplayName(state, event.actorId);
    const doorPrefix = event.doorId ? `${event.doorId} Sensor: ` : 'Facility Log: ';
    const roomLabel = event.roomId ?? 'HUB';
    const driftTag = offsetMs > 0 ? ' [CLOCK UNCALIBRATED]' : '';

    const trueType = forcePrivate ? 'PRIVATE' : 'VERIFIED';
    const headline = forcePrivate
      ? `[ANCHOR] ${doorPrefix}${actorName} confirmed in ${roomLabel} at ${clock}.`
      : `${doorPrefix}${actorName} entered ${roomLabel} at ${clock}.${driftTag}`;

    return {
      clueId: this.nextClueId(),
      round: state.round,
      sourceEventId: event.eventId,
      trueType,
      visibleType: trueType,
      headline,
      fields: {
        actor: event.actorId,
        room: roomLabel,
        timeWindow: clock,
      },
      provenance: {
        ownerId,
        isRedactedByPlayer: false,
      },
      reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
    };
  }

  private buildIncompleteFromEvent(
    state: ServerMatchState,
    event: GroundTruthEvent,
    ownerId: string,
    forcedStrip?: 'actor' | 'room' | 'timeWindow'
  ): ServerClueRecord {
    const strip = forcedStrip ?? this.rng.pick(['actor', 'room', 'timeWindow'] as const);
    const offsetMs = this.getClockOffsetMs(state, event.roomId);
    const relativeMs = Math.max(0, event.timestampMs - state.startedAtMs + offsetMs);
    const startBand = formatClock(Math.max(0, relativeMs - 20_000));
    const endBand = formatClock(relativeMs + 20_000);
    const clock = formatClock(relativeMs);
    const doorPrefix = event.doorId ? `${event.doorId} Sensor: ` : 'Sensor Log: ';
    const roomLabel = event.roomId ?? 'HUB';
    const actorName = this.getDisplayName(state, event.actorId);

    const fields: ServerClueRecord['fields'] = {
      actor: event.actorId,
      room: roomLabel,
      timeWindow: clock,
    };

    let headline: string;
    if (strip === 'actor') {
      delete fields.actor;
      headline = `${doorPrefix}[UNKNOWN] entered ${roomLabel} (${startBand}-${endBand}).`;
    } else if (strip === 'room') {
      delete fields.room;
      headline = `${doorPrefix}${actorName} triggered movement at ${clock} (room unreadable).`;
    } else {
      fields.timeWindow = `${startBand}-${endBand}`;
      headline = `${doorPrefix}${actorName} entered ${roomLabel} (${startBand}-${endBand}).`;
    }

    return {
      clueId: this.nextClueId(),
      round: state.round,
      sourceEventId: event.eventId,
      trueType: 'INCOMPLETE',
      visibleType: 'INCOMPLETE',
      headline,
      fields,
      provenance: {
        ownerId,
        isRedactedByPlayer: false,
      },
      reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
    };
  }

  private buildContextualFromEvent(
    state: ServerMatchState,
    event: GroundTruthEvent,
    ownerId: string,
    adjacentEvent?: GroundTruthEvent
  ): ServerClueRecord {
    const relativeMs = Math.max(0, event.timestampMs - state.startedAtMs);
    const clock = formatClock(relativeMs);
    const actorName = this.getDisplayName(state, event.actorId);
    const roomLabel = event.roomId ?? 'HUB';

    let headline = `${actorName} was observed in ${roomLabel} near ${clock}`;
    if (adjacentEvent && adjacentEvent.type === 'SABOTAGE') {
      const deltaSec = Math.max(
        1,
        Math.round(Math.abs(event.timestampMs - adjacentEvent.timestampMs) / 1000)
      );
      headline = `${actorName} was alone in ${roomLabel} ${deltaSec}s after alarm at ${clock}.`;
    } else {
      headline = `${actorName} crossed ${roomLabel} shortly before a power dip at ${clock}.`;
    }

    return {
      clueId: this.nextClueId(),
      round: state.round,
      sourceEventId: event.eventId,
      trueType: 'CONTEXTUAL',
      visibleType: 'CONTEXTUAL',
      headline,
      fields: {
        actor: event.actorId,
        room: roomLabel,
        timeWindow: clock,
      },
      provenance: {
        ownerId,
        isRedactedByPlayer: false,
      },
      reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
    };
  }

  private buildPrivateRoleClue(
    state: ServerMatchState,
    playerId: string,
    roundEvents: GroundTruthEvent[]
  ): ServerClueRecord | null {
    const player = state.players.get(playerId);
    if (!player || player.isContained) return null;

    if (player.role === 'SECURITY') {
      const transitEvents = roundEvents.filter((e) => e.type === 'TRANSIT' && e.doorId);
      const chosenDoor =
        player.securityChosenDoor ??
        (transitEvents.length > 0 ? this.rng.pick(transitEvents).doorId! : 'D2');
      const doorTransits = transitEvents.filter((e) => e.doorId === chosenDoor);
      const sourceEvent = doorTransits[0] ?? transitEvents[0];
      const sourceId = sourceEvent?.eventId ?? `sec_feed_r${state.round}_${playerId}`;
      const room = sourceEvent?.roomId ?? 'HUB';
      return {
        clueId: this.nextClueId(),
        round: state.round,
        sourceEventId: sourceId,
        trueType: 'PRIVATE',
        visibleType: 'PRIVATE',
        headline: `[SEC FEED] Door ${chosenDoor} logged ${doorTransits.length} total entries this round.`,
        fields: {
          room,
          timeWindow: formatClock(state.nowMs - state.startedAtMs),
        },
        provenance: {
          ownerId: playerId,
          isRedactedByPlayer: false,
        },
        reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
      };
    }

    if (player.role === 'MEDIC') {
      const transitEvents = roundEvents.filter((e) => e.type === 'TRANSIT');
      const sabEvents = roundEvents.filter((e) => e.type === 'SABOTAGE');
      const target =
        sabEvents.length > 0
          ? transitEvents.find(
              (e) => Math.abs(e.timestampMs - sabEvents[0]!.timestampMs) <= 8_000
            )
          : transitEvents[0];
      if (!target) return null;
      const targetName = this.getDisplayName(state, target.actorId);
      return {
        clueId: this.nextClueId(),
        round: state.round,
        sourceEventId: target.eventId,
        trueType: 'PRIVATE',
        visibleType: 'PRIVATE',
        headline: `[MEDIC VITALS] ${targetName} was in transit near ${target.roomId ?? 'HUB'} during alarm window.`,
        fields: {
          actor: target.actorId,
          room: target.roomId ?? 'HUB',
          timeWindow: formatClock(target.timestampMs - state.startedAtMs),
        },
        provenance: {
          ownerId: playerId,
          isRedactedByPlayer: false,
        },
        reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
      };
    }

    if (player.role === 'INVESTIGATOR') {
      const transitOnly = roundEvents.filter((e) => e.type === 'TRANSIT');
      const target =
        transitOnly.length > 0
          ? this.rng.pick(transitOnly)
          : roundEvents[0];
      if (!target) return null;
      return this.buildVerifiedFromEvent(state, target, playerId, true);
    }

    if (player.role === 'ENGINEER') {
      const driftedRooms = Object.keys(state.timestampDriftOffsetsMs) as RoomId[];
      if (driftedRooms.length > 0) {
        const driftedRoom = driftedRooms[0]!;
        return {
          clueId: this.nextClueId(),
          round: state.round,
          sourceEventId: `drift_${driftedRoom}_r${state.round}`,
          trueType: 'PRIVATE',
          visibleType: 'PRIVATE',
          headline: `[CLOCK CHECK] ${driftedRoom} telemetry clock is shifted +30s ahead.`,
          fields: {
            room: driftedRoom,
            timeWindow: formatClock(state.nowMs - state.startedAtMs),
          },
          provenance: {
            ownerId: playerId,
            isRedactedByPlayer: false,
          },
          reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
        };
      }
    }

    return null;
  }

  /**
   * Generates 2-3 Clue Cards per active player during the EVIDENCE phase.
   * Ensures every active Timestamp Drift has a Crew anchor clue.
   */
  generateRoundEvidence(state: ServerMatchState): ServerClueRecord[] {
    const issued: ServerClueRecord[] = [];
    const roundEvents = state.groundTruthLog.filter(
      (e) =>
        e.round === state.round &&
        (e.type === 'TRANSIT' || e.type === 'TASK_COMPLETE' || e.type === 'SABOTAGE')
    );

    const movementEvents = roundEvents.filter((e) => e.type === 'TRANSIT');
    const sabotageEvents = roundEvents.filter((e) => e.type === 'SABOTAGE');
    // Door/corridor telemetry drives clues; sabotage events provide contextual alarm timing only
    // so Round 1 never directly hands out "Saboteur triggered sabotage" cards.
    const candidateEvents =
      movementEvents.length > 0 ? movementEvents : roundEvents;

    // Fallback synthetic baseline event if nobody moved in round (rare unit test case)
    if (candidateEvents.length === 0) {
      const firstId = state.playerOrder[0];
      if (!firstId) return issued;
      const firstRoom = state.players.get(firstId)!.currentRoom;
      candidateEvents.push({
        seq: state.seq,
        eventId: `baseline_r${state.round}`,
        round: state.round,
        timestampMs: state.nowMs,
        type: 'TRANSIT',
        actorId: firstId,
        roomId: firstRoom,
        doorId: 'D1',
        meta: { synthetic: true },
      });
    }

    const verifiedRatio =
      state.round === 1
        ? this.config.round1VerifiedRatio
        : this.config.lateRoundVerifiedRatio;

    for (const pid of state.playerOrder) {
      const player = state.players.get(pid)!;
      if (player.isContained) continue;

      const cardCount = player.role === 'INVESTIGATOR' ? 3 : 2;
      const usedEventIds = new Set<string>();

      for (let i = 0; i < cardCount; i++) {
        // Prioritize sabotage-adjacent evidence for Crew in round 2+
        let eventPool = candidateEvents.filter((e) => !usedEventIds.has(e.eventId));
        if (eventPool.length === 0) eventPool = candidateEvents;

        let chosenEvent: GroundTruthEvent;
        if (
          i === 0 &&
          player.team === 'CREW' &&
          sabotageEvents.length > 0 &&
          this.rng.next() < (state.round === 1 ? 0.30 : 0.45)
        ) {
          // Pick a movement event closest in time to the sabotage (could be Saboteur or innocent Crew!)
          const sabTs = sabotageEvents[0]!.timestampMs;
          const sortedByTime = [...candidateEvents].sort(
            (a, b) => Math.abs(a.timestampMs - sabTs) - Math.abs(b.timestampMs - sabTs)
          );
          const nearPool = sortedByTime.slice(0, Math.max(1, Math.min(2, sortedByTime.length)));
          chosenEvent = this.rng.pick(nearPool);
        } else {
          chosenEvent = this.rng.pick(eventPool);
        }
        usedEventIds.add(chosenEvent.eventId);

        const blackout = this.isBlackoutActiveAt(state, chosenEvent.timestampMs);
        let clue: ServerClueRecord;

        if (state.preset === 'PARANOIA') {
          // Zero VERIFIED clues in PARANOIA mode
          clue =
            this.rng.next() < 0.55
              ? this.buildIncompleteFromEvent(state, chosenEvent, pid)
              : this.buildContextualFromEvent(
                  state,
                  chosenEvent,
                  pid,
                  sabotageEvents[0]
                );
        } else if (blackout) {
          // Sensor Blackout degrades newly generated VERIFIED door logs to INCOMPLETE
          clue = this.buildIncompleteFromEvent(state, chosenEvent, pid);
        } else {
          const roll = this.rng.next();
          if (roll < verifiedRatio) {
            clue = this.buildVerifiedFromEvent(state, chosenEvent, pid, false);
          } else if (roll < verifiedRatio + (1 - verifiedRatio) * 0.6) {
            clue = this.buildIncompleteFromEvent(state, chosenEvent, pid);
          } else {
            clue = this.buildContextualFromEvent(
              state,
              chosenEvent,
              pid,
              sabotageEvents[0]
            );
          }
        }

        this.addClueToPlayer(state, pid, clue);
        issued.push(clue);
      }

      // Role-specific PRIVATE telemetry card
      const privateCard = this.buildPrivateRoleClue(state, pid, roundEvents);
      if (privateCard) {
        this.addClueToPlayer(state, pid, privateCard);
        issued.push(privateCard);
      }
    }

    // Solvability Invariant check for any active TIMESTAMP_DRIFT
    for (const [room, offset] of Object.entries(state.timestampDriftOffsetsMs)) {
      if (offset && offset !== 0) {
        const anchor = this.ensureTimestampDriftAnchor(state, room as RoomId);
        if (anchor) issued.push(anchor);
      }
    }

    return issued;
  }

  /**
   * Contained player Diagnostic Ping drops an anonymous INCOMPLETE clue
   * directly onto the shared Evidence Pinboard.
   */
  createDiagnosticPingClue(
    state: ServerMatchState,
    pingerId: string,
    targetRoom: RoomId,
    sourceEventId: string
  ): ServerClueRecord {
    const occupants = state.playerOrder.filter((pid) => {
      const p = state.players.get(pid)!;
      return !p.isContained && p.currentRoom === targetRoom;
    });
    const clock = formatClock(state.nowMs - state.startedAtMs);
    const clue: ServerClueRecord = {
      clueId: this.nextClueId(),
      round: state.round,
      sourceEventId,
      trueType: 'INCOMPLETE',
      visibleType: 'INCOMPLETE',
      headline: `[DIAGNOSTIC PING] ${occupants.length} thermal signature(s) detected in ${targetRoom} around ${clock}.`,
      fields: {
        room: targetRoom,
        timeWindow: clock,
      },
      provenance: {
        ownerId: 'CONTAINMENT_PING',
        sharedBy: 'CONTAINMENT_PING',
        isRedactedByPlayer: false,
      },
      reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
    };
    state.serverClues.set(clue.clueId, clue);
    state.pinnedClueIds.push(clue.clueId);
    // Reference pingerId only in sourceEvent meta (never exposed in ClueCard)
    void pingerId;
    return clue;
  }

  /**
   * Saboteur Forge: mutates actor or room field on a held Clue Card.
   * Sets trueType = 'ALTERED', records forgedBy & originalFields, preserves
   * visibleType so victims receive zero badge leak, and immediately enforces
   * the Solvability Invariant!
   */
  forgeClue(
    state: ServerMatchState,
    saboteurId: string,
    clueId: string,
    field: 'actor' | 'room',
    fakeValue: string
  ): { forged: ServerClueRecord; anchorClue: ServerClueRecord | null } {
    const record = state.serverClues.get(clueId);
    if (!record) {
      throw new Error(`Clue ${clueId} not found`);
    }

    if (!record.originalFields) {
      record.originalFields = { ...record.fields };
    }

    const oldActor = record.fields.actor;
    const oldRoom = record.fields.room;

    if (field === 'actor') {
      record.fields.actor = fakeValue;
      const oldName = oldActor ? this.getDisplayName(state, oldActor) : '[UNKNOWN]';
      const fakeName = this.getDisplayName(state, fakeValue);
      if (record.headline.includes(oldName)) {
        record.headline = record.headline.replace(oldName, fakeName);
      } else {
        record.headline = `${record.headline} (Subject: ${fakeName})`;
      }
    } else {
      record.fields.room = fakeValue as RoomId;
      if (oldRoom && record.headline.includes(oldRoom)) {
        record.headline = record.headline.replace(oldRoom, fakeValue);
      } else {
        record.headline = `${record.headline} (Room: ${fakeValue})`;
      }
    }

    // Mutate server audit state; keep visibleType unchanged so victims see no badge leak.
    record.trueType = 'ALTERED';
    if ((record.visibleType as string) === 'ALTERED') {
      record.visibleType = 'VERIFIED';
    }
    record.forgedBy = saboteurId;

    state.solvabilityStats.totalForgeries += 1;
    const anchorClue = this.ensureForgeryAnchor(state, record);

    return { forged: record, anchorClue };
  }

  /**
   * Player redaction before pinning a Clue Card.
   */
  redactFieldOnClue(
    record: ServerClueRecord,
    field: 'actor' | 'room' | 'timeWindow'
  ): void {
    record.fields[field] = 'REDACTED';
    record.provenance.isRedactedByPlayer = true;
    record.headline = `${record.headline} [${field.toUpperCase()} REDACTED]`;
  }

  /**
   * Analyst audit reveals whether a pinned Clue Card was Altered.
   */
  auditClue(record: ServerClueRecord): 'CONFIRMED_TRUE' | 'EXPOSED_FORGERY' {
    const status =
      record.trueType === 'ALTERED' ? 'EXPOSED_FORGERY' : 'CONFIRMED_TRUE';
    record.provenance.auditedStatus = status;
    return status;
  }

  /**
   * Mandatory Solvability Invariant for forged Clue Cards:
   * Guarantees at least one active Crew member holds a VERIFIED or PRIVATE
   * anchor clue tied to the same sourceEventId that contradicts the forgery.
   */
  ensureForgeryAnchor(
    state: ServerMatchState,
    forgedRecord: ServerClueRecord
  ): ServerClueRecord | null {
    const activeCrew = state.playerOrder.filter((pid) => {
      const p = state.players.get(pid)!;
      return p.team === 'CREW' && !p.isContained;
    });
    if (activeCrew.length === 0) {
      state.solvabilityStats.violations += 1;
      return null;
    }

    // Check if an active Crew member already holds a contradicting anchor
    const existingAnchor = activeCrew.some((pid) => {
      const cids = state.privateClueIdsByPlayer.get(pid) ?? [];
      return cids.some((cid) => {
        const c = state.serverClues.get(cid);
        if (!c || c.clueId === forgedRecord.clueId) return false;
        const isTrustworthy = c.trueType === 'VERIFIED' || c.trueType === 'PRIVATE';
        return isTrustworthy && c.sourceEventId === forgedRecord.sourceEventId;
      });
    });

    if (existingAnchor) {
      state.solvabilityStats.anchorsEnsured += 1;
      return null;
    }

    // Prefer Investigator / Analyst / Security / Engineer
    const recipientId =
      activeCrew.find((pid) => state.players.get(pid)!.role === 'INVESTIGATOR') ??
      activeCrew.find((pid) => state.players.get(pid)!.role === 'ANALYST') ??
      activeCrew.find((pid) => state.players.get(pid)!.role === 'SECURITY') ??
      activeCrew[0]!;

    const sourceEvent = state.groundTruthLog.find(
      (e) => e.eventId === forgedRecord.sourceEventId
    );
    const usePrivate = state.preset === 'PARANOIA';
    let anchor: ServerClueRecord;

    if (sourceEvent) {
      anchor = this.buildVerifiedFromEvent(state, sourceEvent, recipientId, usePrivate);
    } else {
      const actualActor = forgedRecord.originalFields?.actor;
      const actualRoom = forgedRecord.originalFields?.room;
      const actorLabel =
        actualActor && actualActor !== 'REDACTED'
          ? this.getDisplayName(state, actualActor)
          : 'verified subject';
      const roomLabel = actualRoom && actualRoom !== 'REDACTED' ? actualRoom : 'HUB';
      const anchorType = usePrivate ? 'PRIVATE' : 'VERIFIED';
      const fields: ClueCard['fields'] = {
        timeWindow:
          forgedRecord.originalFields?.timeWindow ??
          forgedRecord.fields.timeWindow ??
          formatClock(state.nowMs - state.startedAtMs),
      };
      if (actualActor !== undefined) fields.actor = actualActor;
      if (actualRoom !== undefined) fields.room = actualRoom;
      anchor = {
        clueId: this.nextClueId(),
        round: state.round,
        sourceEventId: forgedRecord.sourceEventId,
        trueType: anchorType,
        visibleType: anchorType,
        headline: `[ANCHOR] Original record confirms ${actorLabel} in ${roomLabel}.`,
        fields,
        provenance: {
          ownerId: recipientId,
          isRedactedByPlayer: false,
        },
        reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
      };
    }

    this.addClueToPlayer(state, recipientId, anchor);
    state.solvabilityStats.anchorsEnsured += 1;
    return anchor;
  }

  /**
   * Mandatory Solvability Invariant for TIMESTAMP_DRIFT sabotage.
   */
  ensureTimestampDriftAnchor(
    state: ServerMatchState,
    driftedRoom: RoomId
  ): ServerClueRecord | null {
    const activeCrew = state.playerOrder.filter((pid) => {
      const p = state.players.get(pid)!;
      return p.team === 'CREW' && !p.isContained;
    });
    if (activeCrew.length === 0) {
      state.solvabilityStats.violations += 1;
      return null;
    }

    const driftEventId = `drift_${driftedRoom}_r${state.round}`;
    const alreadyExists = activeCrew.some((pid) => {
      const cids = state.privateClueIdsByPlayer.get(pid) ?? [];
      return cids.some((cid) => {
        const c = state.serverClues.get(cid);
        return (
          c &&
          (c.trueType === 'PRIVATE' || c.trueType === 'VERIFIED') &&
          c.sourceEventId === driftEventId
        );
      });
    });

    if (alreadyExists) {
      state.solvabilityStats.anchorsEnsured += 1;
      return null;
    }

    const recipientId =
      activeCrew.find((pid) => state.players.get(pid)!.role === 'ENGINEER') ??
      activeCrew.find((pid) => state.players.get(pid)!.role === 'INVESTIGATOR') ??
      activeCrew[0]!;

    const anchor: ServerClueRecord = {
      clueId: this.nextClueId(),
      round: state.round,
      sourceEventId: driftEventId,
      trueType: 'PRIVATE',
      visibleType: 'PRIVATE',
      headline: `[CLOCK DRIFT] ${driftedRoom} sensor clock is skewed +30s; calibrate in CONTROL.`,
      fields: {
        room: driftedRoom,
        timeWindow: formatClock(state.nowMs - state.startedAtMs),
      },
      provenance: {
        ownerId: recipientId,
        isRedactedByPlayer: false,
      },
      reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
    };

    this.addClueToPlayer(state, recipientId, anchor);
    state.solvabilityStats.anchorsEnsured += 1;
    return anchor;
  }

  /**
   * Verifies every ALTERED clue in the match has a contradicting VERIFIED or
   * PRIVATE anchor clue held by a Crew member.
   */
  verifySolvabilityInvariant(state: ServerMatchState): {
    solvable: boolean;
    alteredCount: number;
    coveredCount: number;
    driftCount: number;
    driftsCovered: number;
  } {
    const crewIds = new Set(
      state.playerOrder.filter((pid) => state.players.get(pid)!.team === 'CREW')
    );

    const anchorSourceIds = new Set<string>();
    for (const cid of state.serverClues.keys()) {
      const c = state.serverClues.get(cid)!;
      if (
        crewIds.has(c.provenance.ownerId) &&
        (c.trueType === 'VERIFIED' || c.trueType === 'PRIVATE')
      ) {
        anchorSourceIds.add(c.sourceEventId);
      }
    }

    let alteredCount = 0;
    let coveredCount = 0;
    for (const c of state.serverClues.values()) {
      if (c.trueType === 'ALTERED') {
        alteredCount += 1;
        if (anchorSourceIds.has(c.sourceEventId)) {
          coveredCount += 1;
        }
      }
    }

    const driftEvents = state.groundTruthLog.filter(
      (e) => e.type === 'SABOTAGE' && e.meta.kind === 'TIMESTAMP_DRIFT'
    );
    let driftsCovered = 0;
    for (const de of driftEvents) {
      const key = `drift_${de.roomId ?? 'HUB'}_r${de.round}`;
      if (anchorSourceIds.has(key)) {
        driftsCovered += 1;
      }
    }

    return {
      solvable: coveredCount === alteredCount && driftsCovered === driftEvents.length,
      alteredCount,
      coveredCount,
      driftCount: driftEvents.length,
      driftsCovered,
    };
  }
}
