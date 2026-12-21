export type RoomId =
  | 'HUB'
  | 'CONTROL'
  | 'POWER'
  | 'SECURITY'
  | 'LAB'
  | 'MEDICAL'
  | 'CARGO'
  | 'OBSERVATION'
  | 'COMMS'
  | 'QUARTERS';

export type MapId = 'LAST_FACILITY' | 'CRYO_STATION_ZERO' | 'AEGIS_ORBITAL_STATION';

export type Phase =
  | 'LOBBY'
  | 'BRIEFING'
  | 'MISSION'
  | 'EVIDENCE'
  | 'DISCUSSION'
  | 'VOTING'
  | 'RESOLUTION'
  | 'ENDED';

export type ClueType = 'VERIFIED' | 'INCOMPLETE' | 'CONTEXTUAL' | 'ALTERED' | 'PRIVATE';

export type Team = 'CREW' | 'SABOTEUR' | 'NEUTRAL';

export type RoleId =
  | 'INVESTIGATOR'
  | 'ENGINEER'
  | 'SECURITY'
  | 'MEDIC'
  | 'ANALYST'
  | 'TECHNICIAN'
  | 'SABOTEUR'
  | 'WHISTLEBLOWER'
  | 'SCAPEGOAT';

export type ChaosPreset =
  | 'STANDARD'
  | 'PARANOIA'
  | 'SPEED_RUN'
  | 'DOUBLE_AGENT'
  | 'GLASS_HOUSE';

export type SabotageKind = 'SENSOR_BLACKOUT' | 'TIMESTAMP_DRIFT' | 'BULKHEAD_LOCK';

export type ClueReaction = 'VOUCH' | 'DOUBT' | 'CONTRADICTS';

export const AVATAR_IDS = [
  'VISOR',
  'RADAR',
  'PRISM',
  'SHIELD',
  'CIRCUIT',
  'GHOST',
  'NOVA',
  'VEX',
] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

export const AVATAR_COLORS = [
  '#22D3EE', // Cyan
  '#F43F5E', // Crimson
  '#F59E0B', // Amber
  '#10B981', // Emerald
  '#A78BFA', // Violet
  '#38BDF8', // Sky
  '#FB7185', // Rose
  '#FACC15', // Gold
] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const EMOTE_KINDS = [
  'SUS',
  'ALIBI',
  'LIAR',
  'THINK',
  'NICE',
  'WAVE',
  'FOLLOW',
  'ALERT',
  'CHEER',
] as const;
export type EmoteKind = (typeof EMOTE_KINDS)[number];

export const COMPANION_PET_IDS = [
  'NONE',
  'ORB_DRONE',
  'SCOUT_BOT',
  'HEX_CUBE',
  'HOLO_CAT',
] as const;
export type CompanionPetId = (typeof COMPANION_PET_IDS)[number];

export interface CustomMatchRules {
  walkSpeedMultiplier: number; // 0.8 - 1.6
  missionDurationSec: number; // 60 - 150
  discussionDurationSec: number; // 45 - 120
  votingDurationSec: number; // 15 - 45
  visionScale: number; // 0.75 - 1.35
  forgeChargesPerSaboteur: number; // 1 - 3
}

export const DEFAULT_CUSTOM_RULES: CustomMatchRules = {
  walkSpeedMultiplier: 1.0,
  missionDurationSec: 120,
  discussionDurationSec: 90,
  votingDurationSec: 25,
  visionScale: 1.0,
  forgeChargesPerSaboteur: 1,
};

export const DIALOGUE_MOODS = ['CALM', 'ACCUSE', 'DEFEND', 'SHOCKED', 'SMUG'] as const;
export type DialogueMood = (typeof DIALOGUE_MOODS)[number];

export const MAX_VOICE_CLIP_BASE64_LEN = 160 * 1024;

export const COSMETIC_HEADGEAR_IDS = [
  'NONE',
  'FEDORA',
  'HEADSET',
  'CROWN',
  'HORNS',
  'HOLO_CAPE',
] as const;
export type CosmeticHeadgearId = (typeof COSMETIC_HEADGEAR_IDS)[number];

export const VISOR_TINT_IDS = ['CYAN', 'AMBER', 'CRIMSON', 'PRISM'] as const;
export type VisorTintId = (typeof VISOR_TINT_IDS)[number];

export const VISOR_TINT_COLORS: Record<VisorTintId, string> = {
  CYAN: '#22D3EE',
  AMBER: '#F59E0B',
  CRIMSON: '#F43F5E',
  PRISM: '#E879F9',
};

export interface ClueLink {
  linkId: string;
  clueAId: string;
  clueBId: string;
  label: 'CONTRADICTS' | 'CORROBORATES';
  createdBy: string;
  createdAtMs: number;
}

export interface TechDoorLogEntry {
  doorId: string;
  roomId: RoomId;
  timeWindow: string;
  actorName: string;
}

export const RANK_TITLES = [
  { minXp: 0, level: 1, title: 'Rookie' },
  { minXp: 200, level: 2, title: 'Operative' },
  { minXp: 500, level: 3, title: 'Investigator' },
  { minXp: 950, level: 4, title: 'Cipher' },
  { minXp: 1600, level: 5, title: 'Shadow Architect' },
] as const;

export function getRankForXp(xp: number): { level: number; title: string; nextXp: number | null } {
  let current: (typeof RANK_TITLES)[number] = RANK_TITLES[0];
  let nextXp: number | null = null;
  for (let i = 0; i < RANK_TITLES.length; i++) {
    const r = RANK_TITLES[i]!;
    if (xp >= r.minXp) {
      current = r;
      nextXp = RANK_TITLES[i + 1]?.minXp ?? null;
    }
  }
  return { level: current.level, title: current.title, nextXp };
}

export function getUnlockedCosmetics(xp: number, dailyStreak: number): {
  headgear: CosmeticHeadgearId[];
  visorTints: VisorTintId[];
} {
  const headgear: CosmeticHeadgearId[] = ['NONE', 'FEDORA'];
  if (xp >= 150) headgear.push('HEADSET');
  if (xp >= 450 || dailyStreak >= 2) headgear.push('HORNS');
  if (xp >= 850 || dailyStreak >= 4) headgear.push('HOLO_CAPE');
  if (xp >= 1400 || dailyStreak >= 7) headgear.push('CROWN');

  const visorTints: VisorTintId[] = ['CYAN', 'AMBER'];
  if (xp >= 300 || dailyStreak >= 2) visorTints.push('CRIMSON');
  if (xp >= 900 || dailyStreak >= 5) visorTints.push('PRISM');
  return { headgear, visorTints };
}

export type GroundTruthEventType =
  | 'TRANSIT'
  | 'TASK_COMPLETE'
  | 'SABOTAGE'
  | 'WHISPER'
  | 'CLUE_FORGED'
  | 'VOTE_CAST'
  | 'CONTAINED'
  | 'DIAGNOSTIC_PING'
  | 'VENT_USED'
  | 'EMERGENCY_MEETING'
  | 'SHARD_SCANNED';

// 1. Immutable Ground Truth (Stored on server/Postgres; NEVER sent until phase === 'ENDED')
export interface GroundTruthEvent {
  seq: number;
  eventId: string;
  round: number;
  timestampMs: number;
  type: GroundTruthEventType;
  actorId: string;
  roomId?: RoomId;
  doorId?: string;
  meta: Record<string, unknown>;
}

// 2. Client-Safe Clue Card (Victims NEVER see trueType === 'ALTERED')
export interface ClueCard {
  clueId: string;
  round: number;
  visibleType: Exclude<ClueType, 'ALTERED'> | 'UNVERIFIED';
  headline: string;
  fields: {
    actor?: string | 'REDACTED';
    room?: RoomId | 'REDACTED';
    timeWindow?: string | 'REDACTED';
  };
  provenance: {
    ownerId: string;
    sharedBy?: string;
    isRedactedByPlayer: boolean;
    auditedStatus?: 'CONFIRMED_TRUE' | 'EXPOSED_FORGERY'; // Set only if Analyst audits
  };
  reactions: Record<ClueReaction, string[]>;
}

// 3. Server-Only Extension (Stripped by projectForPlayer before serialization)
export interface ServerClueRecord extends ClueCard {
  sourceEventId: string;
  trueType: ClueType;
  forgedBy?: string;
  originalFields?: ClueCard['fields'];
}

// 4. Zero-Leak Client Snapshot (Single hydration payload for ticks & reconnects)
export interface ClientMatchSnapshot {
  matchId: string;
  seq: number;
  round: number;
  maxRounds: number;
  phase: Phase;
  phaseEndsAtMs: number;
  preset: ChaosPreset;
  mapId: MapId;
  facilityProgress: number; // 0 to 100
  activeSabotages: Array<{ kind: SabotageKind; targetRoom?: RoomId; endsAtMs: number }>;
  myState: {
    playerId: string;
    role: RoleId;
    team: Team;
    currentRoom: RoomId;
    transitTargetRoom: RoomId | null;
    transitEndsAtMs: number | null;
    isContained: boolean;
    diagnosticPingAvailable: boolean;
    emergencyMeetingUsed: boolean;
    ventCooldownEndsAtMs: number;
    forgeCharges: number;
    disruptionEnergy?: number; // Populated only for SABOTEUR team
    whisperTargetsAvailable: string[]; // Players met in-room >= 4s this round
    privateClues: ClueCard[];
    assignedMissionIds: string[];
    completedMissionIds: string[];
  };
  publicPlayers: Array<{
    playerId: string;
    displayName: string;
    isConnected: boolean;
    isContained: boolean;
    avatarId?: AvatarId;
    avatarColor?: string;
    headgear?: CosmeticHeadgearId;
    visorTint?: VisorTintId;
    pet?: CompanionPetId;
    visibleRoom?: RoomId; // Only populated if same room, Glass House, or Lockdown
  }>;
  pinnedClues: ClueCard[];
  clueLinks: ClueLink[];
  wildcardsEnabled: boolean;
  customRules: CustomMatchRules;
  lastVoteResolution?: {
    round: number;
    tallies: Record<string, number>;
    topTargetId: string | 'SKIP' | null;
    containedPlayerId: string | null;
    outcome: 'CONTAINED' | 'TIE_SKIP' | 'SKIP_PLURALITY' | 'MEDIC_SHIELD_OVERRIDE';
    alertMessage?: string;
  } | null;
}

export interface TruthTimelinePayload {
  winningTeam: Team;
  winReason: string;
  roles: Record<string, RoleId>;
  groundTruthLog: GroundTruthEvent[];
  forgeriesExposed: Array<{
    clueId: string;
    forgedBy: string;
    fakeValue: string;
    actualValue: string;
  }>;
  awards: Array<{ playerId: string; title: string; reason: string }>;
}

export const ROLE_TO_TEAM: Record<RoleId, Team> = {
  INVESTIGATOR: 'CREW',
  ENGINEER: 'CREW',
  SECURITY: 'CREW',
  MEDIC: 'CREW',
  ANALYST: 'CREW',
  TECHNICIAN: 'CREW',
  SABOTEUR: 'SABOTEUR',
  WHISTLEBLOWER: 'NEUTRAL',
  SCAPEGOAT: 'NEUTRAL',
};
