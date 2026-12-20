import type { TruthTimelinePayload } from '@deception/shared';
import type { ServerMatchState } from './types.js';

/**
 * Calculates post-match Deduction Archetype Awards directly from the
 * immutable GroundTruthEvent log and server clue provenance records:
 *  - Gaslighter-in-Chief: 3+ votes swayed by your Altered clue
 *  - Cold Logic: voted a Saboteur using a Verified contradiction
 *  - Unwitting Accomplice: Crew who vouched for a Saboteur's clue
 *  - Ghost in the Machine: 100% assigned tasks completed, zero suspicion
 */
export function calculateArchetypeAwards(
  state: ServerMatchState
): TruthTimelinePayload['awards'] {
  const awards: TruthTimelinePayload['awards'] = [];

  // 1. Gaslighter-in-Chief (Saboteur with 3+ votes swayed by their Altered clue)
  const swayedBySaboteur = new Map<string, number>();
  for (const clueId of state.pinnedClueIds) {
    const rec = state.serverClues.get(clueId);
    if (!rec || rec.trueType !== 'ALTERED' || !rec.forgedBy) continue;
    const framedActor = rec.fields.actor;
    if (!framedActor || framedActor === 'REDACTED') continue;

    const roundVotes = state.votesByRound.get(rec.round);
    if (!roundVotes) continue;
    let votesOnFramed = 0;
    for (const [voterId, targetId] of roundVotes.entries()) {
      const voter = state.players.get(voterId);
      if (voter && voter.team === 'CREW' && targetId === framedActor) {
        votesOnFramed += 1;
      }
    }
    swayedBySaboteur.set(
      rec.forgedBy,
      (swayedBySaboteur.get(rec.forgedBy) ?? 0) + votesOnFramed
    );
  }

  let bestGaslighter: { playerId: string; count: number } | null = null;
  for (const [pid, count] of swayedBySaboteur.entries()) {
    if (count >= 3 && (!bestGaslighter || count > bestGaslighter.count)) {
      bestGaslighter = { playerId: pid, count };
    }
  }
  if (bestGaslighter) {
    awards.push({
      playerId: bestGaslighter.playerId,
      title: 'Gaslighter-in-Chief',
      reason: `${bestGaslighter.count} votes swayed by your Altered clue.`,
    });
  }

  // 2. Cold Logic (Crew who voted a Saboteur while a Verified contradiction existed)
  for (const pid of state.playerOrder) {
    const player = state.players.get(pid)!;
    if (player.team !== 'CREW') continue;

    let hitVerifiedSabVote = false;
    for (const [round, roundVotes] of state.votesByRound.entries()) {
      const targetId = roundVotes.get(pid);
      if (!targetId || targetId === 'SKIP') continue;
      const target = state.players.get(targetId);
      if (!target || target.team !== 'SABOTEUR') continue;

      const hasVerifiedClue = state.pinnedClueIds.some((cid) => {
        const c = state.serverClues.get(cid);
        if (!c || c.round > round) return false;
        const isAnchor =
          (c.trueType === 'VERIFIED' || c.trueType === 'PRIVATE') &&
          (c.provenance.ownerId === pid ||
            c.reactions.CONTRADICTS.includes(pid) ||
            c.fields.actor === targetId);
        return isAnchor;
      });
      if (hasVerifiedClue) {
        hitVerifiedSabVote = true;
        break;
      }
    }

    if (hitVerifiedSabVote) {
      awards.push({
        playerId: pid,
        title: 'Cold Logic',
        reason: 'Voted out a Saboteur backed by Verified evidence.',
      });
      break;
    }
  }

  // 3. Unwitting Accomplice (Crew who vouched for a Saboteur's clue)
  for (const pid of state.playerOrder) {
    const player = state.players.get(pid)!;
    if (player.team !== 'CREW') continue;
    const vouchedForSab = state.pinnedClueIds.some((cid) => {
      const c = state.serverClues.get(cid);
      if (!c) return false;
      const sharerId = c.provenance.sharedBy ?? c.provenance.ownerId;
      const sharer = state.players.get(sharerId);
      const isSabClue = sharer?.team === 'SABOTEUR' || c.trueType === 'ALTERED';
      return isSabClue && c.reactions.VOUCH.includes(pid);
    });
    if (vouchedForSab) {
      awards.push({
        playerId: pid,
        title: 'Unwitting Accomplice',
        reason: "Vouched for a Saboteur's clue on the Pinboard.",
      });
      break;
    }
  }

  // 4. Ghost in the Machine (100% assigned tasks completed, zero votes/doubts against)
  for (const pid of state.playerOrder) {
    const player = state.players.get(pid)!;
    if (player.team !== 'CREW') continue;
    if (player.assignedMissionIds.length === 0) continue;
    const completedAll = player.assignedMissionIds.every((mid) =>
      player.completedMissionIds.includes(mid)
    );
    if (!completedAll) continue;

    let votesAgainst = 0;
    for (const roundVotes of state.votesByRound.values()) {
      for (const targetId of roundVotes.values()) {
        if (targetId === pid) votesAgainst += 1;
      }
    }
    const doubtsAgainst = state.pinnedClueIds.some((cid) => {
      const c = state.serverClues.get(cid);
      return c && c.fields.actor === pid && c.reactions.DOUBT.length > 0;
    });

    if (votesAgainst === 0 && !doubtsAgainst) {
      awards.push({
        playerId: pid,
        title: 'Ghost in the Machine',
        reason: 'Completed 100% of assigned tasks with zero suspicion.',
      });
      break;
    }
  }

  return awards;
}
