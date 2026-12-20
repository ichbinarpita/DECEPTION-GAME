import { z } from 'zod';
import { ALL_ROOM_IDS } from './facilityGraph.js';
import {
  AVATAR_IDS,
  COMPANION_PET_IDS,
  COSMETIC_HEADGEAR_IDS,
  DIALOGUE_MOODS,
  EMOTE_KINDS,
  MAX_VOICE_CLIP_BASE64_LEN,
  VISOR_TINT_IDS,
} from './types.js';

export const RoomIdSchema = z.enum(ALL_ROOM_IDS as [typeof ALL_ROOM_IDS[number], ...(typeof ALL_ROOM_IDS[number])[]]);

export const PhaseSchema = z.enum([
  'LOBBY',
  'BRIEFING',
  'MISSION',
  'EVIDENCE',
  'DISCUSSION',
  'VOTING',
  'RESOLUTION',
  'ENDED',
]);

export const ClueTypeSchema = z.enum([
  'VERIFIED',
  'INCOMPLETE',
  'CONTEXTUAL',
  'ALTERED',
  'PRIVATE',
]);

export const TeamSchema = z.enum(['CREW', 'SABOTEUR', 'NEUTRAL']);

export const RoleIdSchema = z.enum([
  'INVESTIGATOR',
  'ENGINEER',
  'SECURITY',
  'MEDIC',
  'ANALYST',
  'TECHNICIAN',
  'SABOTEUR',
  'WHISTLEBLOWER',
  'SCAPEGOAT',
]);

export const ChaosPresetSchema = z.enum([
  'STANDARD',
  'PARANOIA',
  'SPEED_RUN',
  'DOUBLE_AGENT',
  'GLASS_HOUSE',
]);

export const MapIdSchema = z.enum([
  'LAST_FACILITY',
  'CRYO_STATION_ZERO',
  'AEGIS_ORBITAL_STATION',
]);

export const SabotageKindSchema = z.enum([
  'SENSOR_BLACKOUT',
  'TIMESTAMP_DRIFT',
  'BULKHEAD_LOCK',
]);

export const ClueReactionSchema = z.enum(['VOUCH', 'DOUBT', 'CONTRADICTS']);

const ClientActionIdSchema = z.string().min(1).max(128);
const IdSchema = z.string().min(1).max(128);

export const RoomReconnectSchema = z.object({
  reconnectToken: z.string().min(1).max(2048),
  lastAckSeq: z.number().int().min(0),
});

export const ActionMoveSchema = z.object({
  clientActionId: ClientActionIdSchema,
  targetRoom: RoomIdSchema,
});

export const ActionTaskSubmitSchema = z.object({
  clientActionId: ClientActionIdSchema,
  missionId: IdSchema,
  solutionHash: z.string().min(1).max(256),
  elapsedMs: z.number().finite().min(0).max(600_000),
});

export const ActionSabotageSchema = z.object({
  clientActionId: ClientActionIdSchema,
  kind: SabotageKindSchema,
  targetRoom: RoomIdSchema.optional(),
});

export const ActionDiagnosticPingSchema = z.object({
  clientActionId: ClientActionIdSchema,
  targetRoom: RoomIdSchema,
});

export const ActionMedicShieldSchema = z.object({
  clientActionId: ClientActionIdSchema,
  targetPlayerId: IdSchema,
});

export const ActionAnalystAuditSchema = z.object({
  clientActionId: ClientActionIdSchema,
  clueId: IdSchema,
});

export const ClueShareSchema = z.object({
  clientActionId: ClientActionIdSchema,
  clueId: IdSchema,
  redactField: z.enum(['actor', 'room', 'timeWindow']).optional(),
});

export const ClueForgeSchema = z.object({
  clientActionId: ClientActionIdSchema,
  clueId: IdSchema,
  field: z.enum(['actor', 'room']),
  fakeValue: z.string().min(1).max(128),
});

export const ClueReactSchema = z.object({
  clientActionId: ClientActionIdSchema,
  clueId: IdSchema,
  reaction: ClueReactionSchema,
});

export const DialogueMoodSchema = z.enum(DIALOGUE_MOODS);

export const ChatMessageSchema = z.object({
  clientActionId: ClientActionIdSchema,
  text: z.string().trim().min(1).max(280),
  mood: DialogueMoodSchema.optional(),
  targetPlayerId: IdSchema.optional(),
});

export const VoiceStateSchema = z.object({
  speaking: z.boolean(),
  micEnabled: z.boolean(),
});

export const VoiceClipSchema = z.object({
  audioBase64: z.string().min(16).max(MAX_VOICE_CLIP_BASE64_LEN),
  mimeType: z.string().min(3).max(64),
  durationMs: z.number().finite().min(100).max(15_000),
});

export const ChatWhisperSchema = z.object({
  clientActionId: ClientActionIdSchema,
  targetPlayerId: IdSchema,
  text: z.string().trim().min(1).max(280),
});

export const VoteCastSchema = z.object({
  clientActionId: ClientActionIdSchema,
  targetPlayerId: z.union([z.literal('SKIP'), IdSchema]),
});

export const DiscussionReadyToVoteSchema = z.object({
  clientActionId: ClientActionIdSchema,
});

export const BotDifficultySchema = z.enum(['CASUAL', 'SHARP']);
export const RoomVisibilitySchema = z.enum(['PRIVATE', 'PUBLIC']);
export const AvatarIdSchema = z.enum(AVATAR_IDS);
export const AvatarColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
export const CosmeticHeadgearSchema = z.enum(COSMETIC_HEADGEAR_IDS);
export const VisorTintSchema = z.enum(VISOR_TINT_IDS);
export const CompanionPetSchema = z.enum(COMPANION_PET_IDS);
export const EmoteKindSchema = z.enum(EMOTE_KINDS);

export const CustomMatchRulesSchema = z.object({
  walkSpeedMultiplier: z.number().finite().min(0.8).max(1.6),
  missionDurationSec: z.number().int().min(60).max(150),
  discussionDurationSec: z.number().int().min(45).max(120),
  votingDurationSec: z.number().int().min(15).max(45),
  visionScale: z.number().finite().min(0.75).max(1.35),
  forgeChargesPerSaboteur: z.number().int().min(1).max(3),
});

export const ChatEmoteSchema = z.object({
  clientActionId: ClientActionIdSchema,
  emote: EmoteKindSchema,
});

export const ChatTypingSchema = z.object({
  activity: z.string().trim().min(1).max(48),
  isActive: z.boolean(),
});

export const ArenaMovePosSchema = z.object({
  x: z.number().finite().min(-45).max(45),
  z: z.number().finite().min(-45).max(45),
  yaw: z.number().finite().min(-Math.PI * 4).max(Math.PI * 4),
  moving: z.boolean(),
});

export const ArenaCctvToggleSchema = z.object({
  active: z.boolean(),
  camRoomId: RoomIdSchema.optional(),
});

export const ActionEmergencyMeetingSchema = z.object({
  clientActionId: ClientActionIdSchema,
});

export const ActionVentSchema = z.object({
  clientActionId: ClientActionIdSchema,
  targetRoom: RoomIdSchema,
});

export const ActionScanShardSchema = z.object({
  clientActionId: ClientActionIdSchema,
  shardId: IdSchema,
});

export const ActionTechLogsSchema = z.object({
  clientActionId: ClientActionIdSchema,
});

export const PinboardLinkCluesSchema = z.object({
  clientActionId: ClientActionIdSchema,
  clueAId: IdSchema,
  clueBId: IdSchema,
  label: z.enum(['CONTRADICTS', 'CORROBORATES']),
});

export const ClientEventSchemas = {
  'room:reconnect': RoomReconnectSchema,
  'action:move': ActionMoveSchema,
  'action:task_submit': ActionTaskSubmitSchema,
  'action:sabotage': ActionSabotageSchema,
  'action:diagnostic_ping': ActionDiagnosticPingSchema,
  'action:medic_shield': ActionMedicShieldSchema,
  'action:analyst_audit': ActionAnalystAuditSchema,
  'clue:share': ClueShareSchema,
  'clue:forge': ClueForgeSchema,
  'clue:react': ClueReactSchema,
  'chat:message': ChatMessageSchema,
  'chat:whisper': ChatWhisperSchema,
  'vote:cast': VoteCastSchema,
  'discussion:ready_to_vote': DiscussionReadyToVoteSchema,
  'chat:emote': ChatEmoteSchema,
  'chat:typing': ChatTypingSchema,
  'arena:move_pos': ArenaMovePosSchema,
  'arena:cctv_toggle': ArenaCctvToggleSchema,
  'action:emergency_meeting': ActionEmergencyMeetingSchema,
  'action:vent': ActionVentSchema,
  'action:scan_shard': ActionScanShardSchema,
  'action:tech_logs': ActionTechLogsSchema,
  'pinboard:link_clues': PinboardLinkCluesSchema,
  'voice:state': VoiceStateSchema,
  'voice:clip': VoiceClipSchema,
} as const;
