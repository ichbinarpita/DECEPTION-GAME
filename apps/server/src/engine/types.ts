import type {
  AvatarId,
  ChaosPreset,
  ClueLink,
  ClueReaction,
  CompanionPetId,
  CosmeticHeadgearId,
  CustomMatchRules,
  DataShard3D,
  GroundTruthEvent,
  MapId,
  Phase,
  RoleId,
  RoomId,
  SabotageKind,
  ServerClueRecord,
  Team,
  VisorTintId,
} from '@deception/shared';

export interface PlayerLobbyInput {
  playerId: string;
  displayName: string;
  avatarId?: AvatarId;
  avatarColor?: string;
  headgear?: CosmeticHeadgearId;
  visorTint?: VisorTintId;
  pet?: CompanionPetId;
}

export interface ServerPlayerState {
  playerId: string;
  displayName: string;
  avatarId: AvatarId;
  avatarColor: string;
  headgear: CosmeticHeadgearId;
  visorTint: VisorTintId;
  pet: CompanionPetId;
  role: RoleId;
  team: Team;
  isConnected: boolean;
  isContained: boolean;
  currentRoom: RoomId;
  transitTargetRoom: RoomId | null;
  transitEndsAtMs: number | null;
  diagnosticPingAvailable: boolean;
  emergencyMeetingUsed: boolean;
  ventCooldownEndsAtMs: number;
  forgeCharges: number;
  assignedMissionIds: string[];
  completedMissionIds: string[];
  whisperUsedThisRound: boolean;
  whisperTargetsAvailable: string[];
  medicShieldUsed: boolean;
  analystAuditUsed: boolean;
  securityChosenDoor: string | null;
  exposedForgeriesCount: number; // Tracks Whistleblower objective
  posX: number;
  posZ: number;
  yaw: number;
  moving: boolean;
  lastPosUpdateMs: number;
}

export interface ActiveSabotage {
  kind: SabotageKind;
  targetRoom?: RoomId;
  triggeredBy: string;
  startedAtMs: number;
  endsAtMs: number;
}

export interface VoteResolutionSummary {
  round: number;
  tallies: Record<string, number>;
  topTargetId: string | 'SKIP' | null;
  containedPlayerId: string | null;
  outcome: 'CONTAINED' | 'TIE_SKIP' | 'SKIP_PLURALITY' | 'MEDIC_SHIELD_OVERRIDE';
  alertMessage?: string;
}

export interface SolvabilityStats {
  totalForgeries: number;
  totalDrifts: number;
  anchorsEnsured: number;
  violations: number;
}

export interface PhaseDurationsConfig {
  briefingMs: number;
  missionMs: number;
  evidenceMs: number;
  discussionMs: number;
  votingMs: number;
  resolutionMs: number;
}

export interface BalanceConfig {
  minHumanTaskTimeMs: number;
  sabotageCosts: Record<SabotageKind, number>;
  sabotageDurationsMs: Record<SabotageKind, number>;
  initialDisruptionEnergy: number;
  maxDisruptionEnergy: number;
  disruptionEnergyRegenPerSec: number;
  maxForgeCharges: number;
  forgeUnlockRound: number;
  /** Target missions required by team size (overrides default if supplied). */
  missionTargetOverride?: number;
  /** Probability [0,1] that a Crew clue generated in Round 1 is VERIFIED vs INCOMPLETE/CONTEXTUAL. */
  round1VerifiedRatio: number;
  /** Probability [0,1] that a Crew clue generated in Round 2+ is VERIFIED. */
  lateRoundVerifiedRatio: number;
  phaseDurations: PhaseDurationsConfig;
}

export const DEFAULT_PHASE_DURATIONS: PhaseDurationsConfig = {
  briefingMs: 12_000,
  missionMs: 120_000,
  evidenceMs: 15_000,
  discussionMs: 90_000,
  votingMs: 25_000,
  resolutionMs: 10_000,
};

export const SPEED_RUN_PHASE_DURATIONS: PhaseDurationsConfig = {
  briefingMs: 8_000,
  missionMs: 45_000,
  evidenceMs: 10_000,
  discussionMs: 35_000,
  votingMs: 15_000,
  resolutionMs: 6_000,
};

export const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  minHumanTaskTimeMs: 1_500,
  sabotageCosts: {
    SENSOR_BLACKOUT: 35,
    TIMESTAMP_DRIFT: 40,
    BULKHEAD_LOCK: 30,
  },
  sabotageDurationsMs: {
    SENSOR_BLACKOUT: 25_000,
    TIMESTAMP_DRIFT: 180_000, // Full round until calibrated in Control
    BULKHEAD_LOCK: 20_000,
  },
  initialDisruptionEnergy: 55,
  maxDisruptionEnergy: 100,
  disruptionEnergyRegenPerSec: 1.0,
  maxForgeCharges: 2,
  forgeUnlockRound: 2,
  round1VerifiedRatio: 0.44,
  lateRoundVerifiedRatio: 0.78,
  phaseDurations: DEFAULT_PHASE_DURATIONS,
};

export interface ServerMatchState {
  matchId: string;
  seq: number;
  seed: number;
  preset: ChaosPreset;
  mapId: MapId;
  wildcardsEnabled: boolean;
  customRules: CustomMatchRules;
  round: number;
  maxRounds: number;
  phase: Phase;
  startedAtMs: number;
  nowMs: number;
  phaseEndsAtMs: number;
  facilityProgress: number;
  missionsCompletedTotal: number;
  missionsTargetTotal: number;
  disruptionEnergy: number;
  players: Map<string, ServerPlayerState>;
  playerOrder: string[];
  activeSabotages: ActiveSabotage[];
  activeShards: DataShard3D[];
  activeCctvByPlayer: Map<string, RoomId>;
  timestampDriftOffsetsMs: Partial<Record<RoomId, number>>;
  groundTruthLog: GroundTruthEvent[];
  serverClues: Map<string, ServerClueRecord>;
  privateClueIdsByPlayer: Map<string, string[]>;
  pinnedClueIds: string[];
  clueLinks: ClueLink[];
  scapegoatContainedWinnerId: string | null;
  votesByRound: Map<number, Map<string, string | 'SKIP'>>;
  lastVoteResolution: VoteResolutionSummary | null;
  voteResolutions: VoteResolutionSummary[];
  medicShieldTargetThisRound: string | null;
  coLocationMs: Map<string, number>; // key: sorted "idA|idB"
  processedActionIds: Set<string>;
  processedActionQueue: string[];
  chatLog: Array<{ round: number; senderId: string; text: string; sentAtMs: number }>;
  whisperLog: Array<{
    round: number;
    fromPlayerId: string;
    toPlayerId: string;
    text: string;
    sentAtMs: number;
  }>;
  solvabilityStats: SolvabilityStats;
  winningTeam: Team | null;
  winReason: string | null;
  endedAtMs: number | null;
}

export interface EngineDomainEvent {
  type:
    | 'PHASE_CHANGED'
    | 'TRANSIT_STARTED'
    | 'TRANSIT_COMPLETED'
    | 'TASK_COMPLETED'
    | 'SABOTAGE_TRIGGERED'
    | 'CLOCK_CALIBRATED'
    | 'DIAGNOSTIC_PING'
    | 'EMERGENCY_MEETING_CALLED'
    | 'VENT_USED'
    | 'SHARD_SPAWNED'
    | 'SHARD_SCANNED'
    | 'CLUE_ISSUED'
    | 'CLUE_SHARED'
    | 'CLUE_FORGED'
    | 'CLUE_REACTED'
    | 'CLUE_AUDITED'
    | 'CLUE_LINKED'
    | 'MEDIC_SHIELD_SET'
    | 'PUBLIC_ALERT'
    | 'VOTE_CAST'
    | 'VOTE_RESOLVED'
    | 'PLAYER_CONTAINED'
    | 'CHAT_MESSAGE'
    | 'WHISPER_SENT'
    | 'MATCH_ENDED';
  seq: number;
  round: number;
  timestampMs: number;
  message?: string;
  data?: Record<string, unknown>;
}

export interface EngineCommandResult {
  ok: boolean;
  duplicate?: boolean;
  errorCode?: string;
  errorMessage?: string;
  events: EngineDomainEvent[];
}

export interface RoleAllocation {
  roles: RoleId[];
  missionsTarget: number;
}

export function getRoleAllocation(
  playerCount: number,
  wildcardsEnabled = false
): RoleAllocation {
  if (playerCount < 4 || playerCount > 8) {
    throw new Error(`DECEPTION requires 4-8 players (received ${playerCount})`);
  }
  switch (playerCount) {
    case 4:
      return {
        roles: wildcardsEnabled
          ? ['SABOTEUR', 'TECHNICIAN', 'INVESTIGATOR', 'SCAPEGOAT']
          : ['SABOTEUR', 'ENGINEER', 'INVESTIGATOR', 'SECURITY'],
        missionsTarget: 7,
      };
    case 5:
      return {
        roles: wildcardsEnabled
          ? ['SABOTEUR', 'TECHNICIAN', 'INVESTIGATOR', 'WHISTLEBLOWER', 'MEDIC']
          : ['SABOTEUR', 'ENGINEER', 'INVESTIGATOR', 'SECURITY', 'MEDIC'],
        missionsTarget: 7,
      };
    case 6:
      return {
        roles: wildcardsEnabled
          ? ['SABOTEUR', 'SABOTEUR', 'TECHNICIAN', 'INVESTIGATOR', 'WHISTLEBLOWER', 'SCAPEGOAT']
          : ['SABOTEUR', 'SABOTEUR', 'ENGINEER', 'INVESTIGATOR', 'SECURITY', 'MEDIC'],
        missionsTarget: 9,
      };
    case 7:
      return {
        roles: wildcardsEnabled
          ? ['SABOTEUR', 'SABOTEUR', 'TECHNICIAN', 'INVESTIGATOR', 'WHISTLEBLOWER', 'MEDIC', 'ANALYST']
          : [
              'SABOTEUR',
              'SABOTEUR',
              'ENGINEER',
              'INVESTIGATOR',
              'SECURITY',
              'MEDIC',
              'ANALYST',
            ],
        missionsTarget: 10,
      };
    case 8:
    default:
      return {
        roles: wildcardsEnabled
          ? [
              'SABOTEUR',
              'SABOTEUR',
              'WHISTLEBLOWER',
              'SCAPEGOAT',
              'TECHNICIAN',
              'INVESTIGATOR',
              'MEDIC',
              'ANALYST',
            ]
          : [
              'SABOTEUR',
              'SABOTEUR',
              'WHISTLEBLOWER',
              'ENGINEER',
              'INVESTIGATOR',
              'SECURITY',
              'MEDIC',
              'ANALYST',
            ],
        missionsTarget: 11,
      };
  }
}

export type ClueReactionType = ClueReaction;
