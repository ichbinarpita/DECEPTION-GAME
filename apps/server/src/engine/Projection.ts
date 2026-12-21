import type {
  ClientMatchSnapshot,
  ClueCard,
  RoleId,
  ServerClueRecord,
  TruthTimelinePayload,
} from '@deception/shared';
import { calculateArchetypeAwards } from './AwardsEngine.js';
import type { ServerMatchState } from './types.js';

/**
 * Explicit allow-list serializer for ServerClueRecord -> ClueCard.
 * Guarantees server-only fields (`sourceEventId`, `trueType`, `forgedBy`,
 * `originalFields`) and literal `ALTERED` badges never cross the boundary.
 */
export function sanitizeClueCard(record: ServerClueRecord): ClueCard {
  let visibleType: ClueCard['visibleType'] = record.visibleType;
  if ((visibleType as string) === 'ALTERED') {
    // Safety net: never leak 'ALTERED' under any circumstance.
    visibleType = 'UNVERIFIED';
  }

  const fields: ClueCard['fields'] = {};
  if (record.fields.actor !== undefined) {
    fields.actor = record.fields.actor;
  }
  if (record.fields.room !== undefined) {
    fields.room = record.fields.room;
  }
  if (record.fields.timeWindow !== undefined) {
    fields.timeWindow = record.fields.timeWindow;
  }

  const provenance: ClueCard['provenance'] = {
    ownerId: record.provenance.ownerId,
    isRedactedByPlayer: record.provenance.isRedactedByPlayer,
  };
  if (record.provenance.sharedBy !== undefined) {
    provenance.sharedBy = record.provenance.sharedBy;
  }
  if (record.provenance.auditedStatus !== undefined) {
    provenance.auditedStatus = record.provenance.auditedStatus;
  }

  return {
    clueId: record.clueId,
    round: record.round,
    visibleType,
    headline: record.headline,
    fields,
    provenance,
    reactions: {
      VOUCH: [...record.reactions.VOUCH],
      DOUBT: [...record.reactions.DOUBT],
      CONTRADICTS: [...record.reactions.CONTRADICTS],
    },
  };
}

/**
 * Strict Zero-Leak Projection Function (Directive #4).
 * Every outbound socket snapshot MUST pass through this function.
 * Never leaks another player's RoleId, Team, Disruption Energy, or any
 * server-only clue audit fields prior to phase === 'ENDED'.
 */
export function projectForPlayer(
  state: ServerMatchState,
  playerId: string
): ClientMatchSnapshot {
  const viewer = state.players.get(playerId);
  if (!viewer) {
    throw new Error(`Cannot project snapshot for unknown playerId: ${playerId}`);
  }

  const lockedRooms = new Set<string>();
  for (const sab of state.activeSabotages) {
    if (sab.kind === 'BULKHEAD_LOCK' && sab.targetRoom && sab.endsAtMs > state.nowMs) {
      lockedRooms.add(sab.targetRoom);
    }
  }

  const activeSabotages: ClientMatchSnapshot['activeSabotages'] = state.activeSabotages
    .filter((sab) => sab.endsAtMs > state.nowMs)
    .map((sab) => {
      const entry: ClientMatchSnapshot['activeSabotages'][number] = {
        kind: sab.kind,
        endsAtMs: sab.endsAtMs,
      };
      if (sab.targetRoom !== undefined) {
        entry.targetRoom = sab.targetRoom;
      }
      return entry;
    });

  const privateClueIds = state.privateClueIdsByPlayer.get(playerId) ?? [];
  const privateClues: ClueCard[] = [];
  for (const cid of privateClueIds) {
    const rec = state.serverClues.get(cid);
    if (rec) {
      privateClues.push(sanitizeClueCard(rec));
    }
  }

  const pinnedClues: ClueCard[] = [];
  for (const cid of state.pinnedClueIds) {
    const rec = state.serverClues.get(cid);
    if (rec) {
      pinnedClues.push(sanitizeClueCard(rec));
    }
  }

  const publicPlayers: ClientMatchSnapshot['publicPlayers'] = state.playerOrder.map((pid) => {
    const p = state.players.get(pid)!;
    const entry: ClientMatchSnapshot['publicPlayers'][number] = {
      playerId: p.playerId,
      displayName: p.displayName,
      isConnected: p.isConnected,
      isContained: p.isContained,
      avatarId: p.avatarId,
      avatarColor: p.avatarColor,
      headgear: p.headgear,
      visorTint: p.visorTint,
      pet: p.pet,
    };

    const showRoom =
      p.playerId === viewer.playerId ||
      p.currentRoom === viewer.currentRoom ||
      state.preset === 'GLASS_HOUSE' ||
      lockedRooms.has(p.currentRoom) ||
      state.phase === 'ENDED';

    if (showRoom) {
      entry.visibleRoom = p.currentRoom;
    }

    return entry;
  });

  const myState: ClientMatchSnapshot['myState'] = {
    playerId: viewer.playerId,
    role: viewer.role,
    team: viewer.team,
    currentRoom: viewer.currentRoom,
    transitTargetRoom: viewer.transitTargetRoom,
    transitEndsAtMs: viewer.transitEndsAtMs,
    isContained: viewer.isContained,
    diagnosticPingAvailable: viewer.isContained && viewer.diagnosticPingAvailable,
    emergencyMeetingUsed: viewer.emergencyMeetingUsed,
    ventCooldownEndsAtMs: viewer.ventCooldownEndsAtMs,
    forgeCharges: viewer.forgeCharges,
    whisperTargetsAvailable: viewer.whisperUsedThisRound
      ? []
      : [...viewer.whisperTargetsAvailable],
    privateClues,
    assignedMissionIds: [...viewer.assignedMissionIds],
    completedMissionIds: [...viewer.completedMissionIds],
  };

  if (viewer.team === 'SABOTEUR') {
    myState.disruptionEnergy = Math.floor(state.disruptionEnergy);
  }

  return {
    matchId: state.matchId,
    seq: state.seq,
    round: state.round,
    maxRounds: state.maxRounds,
    phase: state.phase,
    phaseEndsAtMs: state.phaseEndsAtMs,
    preset: state.preset,
    mapId: state.mapId,
    facilityProgress: Math.round(state.facilityProgress),
    activeSabotages,
    myState,
    publicPlayers,
    pinnedClues,
    clueLinks: state.clueLinks.map((l) => ({ ...l })),
    wildcardsEnabled: state.wildcardsEnabled,
    customRules: { ...state.customRules },
    lastVoteResolution: state.lastVoteResolution
      ? {
          round: state.lastVoteResolution.round,
          tallies: { ...state.lastVoteResolution.tallies },
          topTargetId: state.lastVoteResolution.topTargetId,
          containedPlayerId: state.lastVoteResolution.containedPlayerId,
          outcome: state.lastVoteResolution.outcome,
          alertMessage: state.lastVoteResolution.alertMessage,
        }
      : null,
  };
}

/**
 * Post-match Ground Truth Reveal builder.
 * Strictly throws if called before phase === 'ENDED'.
 */
export function buildTruthTimeline(state: ServerMatchState): TruthTimelinePayload {
  if (state.phase !== 'ENDED') {
    throw new Error(
      `Security violation: Ground Truth Timeline requested during phase ${state.phase}`
    );
  }

  const roles: Record<string, RoleId> = {};
  for (const pid of state.playerOrder) {
    const p = state.players.get(pid)!;
    roles[pid] = p.role;
  }

  const forgeriesExposed: TruthTimelinePayload['forgeriesExposed'] = [];
  for (const rec of state.serverClues.values()) {
    if (rec.trueType === 'ALTERED' && rec.forgedBy) {
      let fakeValue = '';
      let actualValue = '';
      if (rec.originalFields?.actor !== undefined && rec.fields.actor !== rec.originalFields.actor) {
        actualValue = String(rec.originalFields.actor);
        fakeValue = String(rec.fields.actor ?? 'UNKNOWN');
      } else if (
        rec.originalFields?.room !== undefined &&
        rec.fields.room !== rec.originalFields.room
      ) {
        actualValue = String(rec.originalFields.room);
        fakeValue = String(rec.fields.room ?? 'UNKNOWN');
      } else {
        actualValue = JSON.stringify(rec.originalFields ?? {});
        fakeValue = JSON.stringify(rec.fields);
      }
      forgeriesExposed.push({
        clueId: rec.clueId,
        forgedBy: rec.forgedBy,
        fakeValue,
        actualValue,
      });
    }
  }

  return {
    winningTeam: state.winningTeam ?? 'SABOTEUR',
    winReason: state.winReason ?? 'TIMER_EXPIRED',
    roles,
    groundTruthLog: state.groundTruthLog.map((e) => ({
      ...e,
      meta: { ...e.meta },
    })),
    forgeriesExposed,
    awards: calculateArchetypeAwards(state),
  };
}
