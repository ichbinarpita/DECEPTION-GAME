import {
  DEFAULT_BALANCE_CONFIG,
  EvidenceEngine,
  SeededRng,
  sanitizeClueCard,
  type ServerMatchState,
} from '../engine/index.js';
import { AVATAR_COLORS, AVATAR_IDS, DEFAULT_CUSTOM_RULES, type ClueCard, type RoleId, type RoomId } from '@deception/shared';

export interface DailyCaseSuspect {
  id: string;
  name: string;
}

export interface PublicDailyCase {
  caseDate: string;
  title: string;
  briefing: string;
  timeLimitSec: number;
  suspects: DailyCaseSuspect[];
  logs: ClueCard[];
}

export interface DailyCaseSolution {
  caseDate: string;
  saboteurId: string;
  saboteurName: string;
  contradictionLogIds: [string, string];
  explanation: string;
}

function dateToSeed(caseDate: string): number {
  let h = 2166136261;
  for (let i = 0; i < caseDate.length; i++) {
    h ^= caseDate.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Deterministically generates a Daily 60-Second Solo Deduction Case using
 * the exact same EvidenceEngine & sanitizeClueCard pipeline used in live matches.
 * Output contains 4 facility logs (with 1 subtle forgery) and ZERO leaked server fields.
 */
export function generateDailyCase(caseDate = getTodayUtcDate()): {
  publicCase: PublicDailyCase;
  solution: DailyCaseSolution;
} {
  const rng = new SeededRng(dateToSeed(caseDate));
  const namesPool = ['Arjun', 'Meera', 'Kabir', 'Zara', 'Dev', 'Nia', 'Rohan', 'Sana'];
  const pickedNames = rng.shuffle(namesPool).slice(0, 4);
  const suspects: DailyCaseSuspect[] = pickedNames.map((name, idx) => ({
    id: `solo_${idx + 1}`,
    name,
  }));

  const sabIdx = rng.int(0, 3);
  const innocentPool = suspects.filter((_, i) => i !== sabIdx);
  const framed = rng.pick(innocentPool);
  const anchorVictim = innocentPool.find((s) => s.id !== framed.id) ?? innocentPool[0]!;
  const thirdInnocent =
    innocentPool.find((s) => s.id !== framed.id && s.id !== anchorVictim.id) ??
    innocentPool[0]!;
  const saboteur = suspects[sabIdx]!;

  const rooms: RoomId[] = rng.shuffle([
    'POWER',
    'CONTROL',
    'SECURITY',
    'LAB',
    'MEDICAL',
  ]);
  const targetRoom = rooms[0]!;
  const sideRoomA = rooms[1]!;
  const sideRoomB = rooms[2]!;
  const doorId = targetRoom === 'POWER' ? 'D2' : targetRoom === 'CONTROL' ? 'D1' : 'D4';

  const startMs = 0;
  const players = new Map(
    suspects.map((s, idx) => [
      s.id,
      {
        playerId: s.id,
        displayName: s.name,
        avatarId: AVATAR_IDS[idx % AVATAR_IDS.length]!,
        avatarColor: AVATAR_COLORS[idx % AVATAR_COLORS.length]!,
        headgear: 'NONE' as const,
        visorTint: 'CYAN' as const,
        pet: 'NONE' as const,
        role: (s.id === saboteur.id ? 'SABOTEUR' : 'INVESTIGATOR') as RoleId,
        team: (s.id === saboteur.id ? 'SABOTEUR' : 'CREW') as 'SABOTEUR' | 'CREW',
        isConnected: true,
        isContained: false,
        currentRoom: targetRoom,
        transitTargetRoom: null,
        transitEndsAtMs: null,
        diagnosticPingAvailable: false,
        emergencyMeetingUsed: false,
        ventCooldownEndsAtMs: 0,
        forgeCharges: 1,
        assignedMissionIds: [],
        completedMissionIds: [],
        whisperUsedThisRound: false,
        whisperTargetsAvailable: [],
        medicShieldUsed: false,
        analystAuditUsed: false,
        securityChosenDoor: doorId,
        exposedForgeriesCount: 0,
        posX: 0,
        posZ: 0,
        yaw: 0,
        moving: false,
        lastPosUpdateMs: startMs,
      },
    ])
  );

  const syntheticState: ServerMatchState = {
    matchId: `daily_${caseDate}`,
    seq: 1,
    seed: dateToSeed(caseDate),
    preset: 'STANDARD',
    mapId: 'LAST_FACILITY',
    wildcardsEnabled: false,
    customRules: { ...DEFAULT_CUSTOM_RULES },
    round: 2,
    maxRounds: 3,
    phase: 'DISCUSSION',
    startedAtMs: startMs,
    nowMs: 120_000,
    phaseEndsAtMs: 180_000,
    facilityProgress: 50,
    missionsCompletedTotal: 3,
    missionsTargetTotal: 6,
    disruptionEnergy: 40,
    players,
    playerOrder: suspects.map((s) => s.id),
    activeSabotages: [],
    activeShards: [],
    activeCctvByPlayer: new Map(),
    timestampDriftOffsetsMs: {},
    groundTruthLog: [
      {
        seq: 1,
        eventId: 'dc_gt_1',
        round: 2,
        timestampMs: 42_000,
        type: 'TRANSIT',
        actorId: anchorVictim.id,
        roomId: targetRoom,
        doorId,
        meta: {},
      },
      {
        seq: 2,
        eventId: 'dc_gt_2',
        round: 2,
        timestampMs: 42_000,
        type: 'TRANSIT',
        actorId: framed.id,
        roomId: sideRoomA,
        doorId: 'D5',
        meta: {},
      },
      {
        seq: 3,
        eventId: 'dc_gt_3',
        round: 2,
        timestampMs: 55_000,
        type: 'TRANSIT',
        actorId: thirdInnocent.id,
        roomId: sideRoomB,
        doorId: 'D7',
        meta: {},
      },
      {
        seq: 4,
        eventId: 'dc_gt_4',
        round: 2,
        timestampMs: 58_000,
        type: 'SABOTAGE',
        actorId: saboteur.id,
        roomId: targetRoom,
        meta: { kind: 'SENSOR_BLACKOUT' },
      },
    ],
    serverClues: new Map(),
    privateClueIdsByPlayer: new Map(suspects.map((s) => [s.id, []])),
    pinnedClueIds: [],
    clueLinks: [],
    scapegoatContainedWinnerId: null,
    votesByRound: new Map(),
    lastVoteResolution: null,
    voteResolutions: [],
    medicShieldTargetThisRound: null,
    coLocationMs: new Map(),
    processedActionIds: new Set(),
    processedActionQueue: [],
    chatLog: [],
    whisperLog: [],
    solvabilityStats: {
      totalForgeries: 0,
      totalDrifts: 0,
      anchorsEnsured: 0,
      violations: 0,
    },
    winningTeam: null,
    winReason: null,
    endedAtMs: null,
  };

  const evidenceEngine = new EvidenceEngine(rng, DEFAULT_BALANCE_CONFIG);

  // Build 4 deterministic facility logs:
  // 1) Saboteur's forged report framing `framed` at `targetRoom` @ 00:42
  const forgedRecord = {
    clueId: `dc_log_1`,
    round: 2,
    sourceEventId: 'dc_gt_1',
    trueType: 'VERIFIED' as const,
    visibleType: 'VERIFIED' as const,
    headline: `${doorId} Sensor: ${anchorVictim.name} entered ${targetRoom} at 00:42.`,
    fields: { actor: anchorVictim.id, room: targetRoom, timeWindow: '00:42' },
    provenance: { ownerId: saboteur.id, sharedBy: saboteur.id, isRedactedByPlayer: false },
    reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
  };
  syntheticState.serverClues.set(forgedRecord.clueId, forgedRecord);
  syntheticState.privateClueIdsByPlayer.set(saboteur.id, [forgedRecord.clueId]);
  evidenceEngine.forgeClue(syntheticState, saboteur.id, forgedRecord.clueId, 'actor', framed.id);

  // 2) Verified anchor proving `framed` was actually in `sideRoomA` at 00:42
  const anchorRecord = {
    clueId: `dc_log_2`,
    round: 2,
    sourceEventId: 'dc_gt_2',
    trueType: 'VERIFIED' as const,
    visibleType: 'VERIFIED' as const,
    headline: `D5 Sensor: ${framed.name} entered ${sideRoomA} at 00:42.`,
    fields: { actor: framed.id, room: sideRoomA, timeWindow: '00:42' },
    provenance: {
      ownerId: anchorVictim.id,
      sharedBy: anchorVictim.id,
      isRedactedByPlayer: false,
    },
    reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
  };

  // 3) Routine truthful observation for third innocent
  const routineRecord = {
    clueId: `dc_log_3`,
    round: 2,
    sourceEventId: 'dc_gt_3',
    trueType: 'INCOMPLETE' as const,
    visibleType: 'INCOMPLETE' as const,
    headline: `D7 Sensor: ${thirdInnocent.name} entered ${sideRoomB} (00:35-01:15).`,
    fields: { actor: thirdInnocent.id, room: sideRoomB, timeWindow: '00:35-01:15' },
    provenance: {
      ownerId: thirdInnocent.id,
      sharedBy: thirdInnocent.id,
      isRedactedByPlayer: false,
    },
    reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
  };

  // 4) Contextual alarm clue pointing near `targetRoom`
  const alarmRecord = {
    clueId: `dc_log_4`,
    round: 2,
    sourceEventId: 'dc_gt_4',
    trueType: 'CONTEXTUAL' as const,
    visibleType: 'CONTEXTUAL' as const,
    headline: `[AUTO LOG] Power dip hit ${targetRoom} shortly after 00:42. Only 1 report contradicts verified sensor data.`,
    fields: { room: targetRoom, timeWindow: '00:58' },
    provenance: {
      ownerId: framed.id,
      sharedBy: framed.id,
      isRedactedByPlayer: false,
    },
    reactions: { VOUCH: [], DOUBT: [], CONTRADICTS: [] },
  };

  const orderedSanitized = rng
    .shuffle([forgedRecord, anchorRecord, routineRecord, alarmRecord])
    .map((rec) => sanitizeClueCard(rec));

  return {
    publicCase: {
      caseDate,
      title: `Facility Breach #${caseDate.replace(/-/g, '')}`,
      briefing:
        'A Saboteur forged 1 of the 4 pinned reports below. Cross-reference timestamps and rooms to catch who submitted the altered card before the 60s timer expires.',
      timeLimitSec: 60,
      suspects,
      logs: orderedSanitized,
    },
    solution: {
      caseDate,
      saboteurId: saboteur.id,
      saboteurName: saboteur.name,
      contradictionLogIds: [forgedRecord.clueId, anchorRecord.clueId],
      explanation: `${saboteur.name} submitted the forged ${doorId} report claiming ${framed.name} entered ${targetRoom} at 00:42. The verified D5 log proves ${framed.name} was actually in ${sideRoomA} at the exact same second (00:42).`,
    },
  };
}
