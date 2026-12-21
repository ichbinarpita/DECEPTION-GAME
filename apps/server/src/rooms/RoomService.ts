import { randomBytes, randomUUID } from 'node:crypto';
import {
  AVATAR_COLORS,
  AVATAR_IDS,
  COMPANION_PET_IDS,
  DEFAULT_CUSTOM_RULES,
  type AvatarId,
  type BotDifficulty,
  type ChaosPreset,
  type ClueReaction,
  type CompanionPetId,
  type CosmeticHeadgearId,
  type CustomMatchRules,
  type MapId,
  type RoomVisibility,
  type VisorTintId,
} from '@deception/shared';
import {
  BOT_CALLSIGNS,
  LiveBotManager,
  type BotSideChannel,
} from '../bots/LiveBotManager.js';
import type { EventStore } from '../db/EventStore.js';
import {
  MatchEngine,
  type BalanceConfig,
  type EngineDomainEvent,
  type ServerPlayerState,
} from '../engine/index.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface RoomMember {
  userId: string;
  displayName: string;
  isReady: boolean;
  isConnected: boolean;
  isBot: boolean;
  avatarId: AvatarId;
  avatarColor: string;
  headgear: CosmeticHeadgearId;
  visorTint: VisorTintId;
  pet: CompanionPetId;
  joinedAtMs: number;
}

export interface RoomRecord {
  roomId: string;
  roomCode: string;
  hostUserId: string;
  preset: ChaosPreset;
  mapId: MapId;
  wildcardsEnabled: boolean;
  customRules: CustomMatchRules;
  botDifficulty: BotDifficulty;
  visibility: RoomVisibility;
  autoFillBots: boolean;
  targetPlayers: number;
  matchmakingEndsAtMs: number | null;
  lastBroadcastCountdownSec: number | null;
  maxPlayers: number;
  status: 'LOBBY' | 'IN_MATCH' | 'ENDED';
  members: Map<string, RoomMember>;
  memberOrder: string[];
  matchId: string | null;
  engine: MatchEngine | null;
  lastPersistedGtCount: number;
  matchEndedPersisted?: boolean;
  syncQueue?: Promise<void>;
  truthTimelineBroadcasted: boolean;
  readyToVoteIds: Set<string>;
  createdAtMs: number;
}

export interface PublicLobbyState {
  roomId: string;
  roomCode: string;
  hostUserId: string;
  preset: ChaosPreset;
  mapId: MapId;
  wildcardsEnabled: boolean;
  customRules: CustomMatchRules;
  botDifficulty: BotDifficulty;
  visibility: RoomVisibility;
  autoFillBots: boolean;
  targetPlayers: number;
  matchmakingCountdownSec: number | null;
  maxPlayers: number;
  status: 'LOBBY' | 'IN_MATCH' | 'ENDED';
  matchId: string | null;
  players: Array<{
    userId: string;
    displayName: string;
    isReady: boolean;
    isConnected: boolean;
    isHost: boolean;
    isBot: boolean;
    avatarId: AvatarId;
    avatarColor: string;
    headgear: CosmeticHeadgearId;
    visorTint: VisorTintId;
    pet: CompanionPetId;
  }>;
}

export class RoomServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus = 400
  ) {
    super(message);
  }
}

export class RoomService {
  private readonly roomsByCode = new Map<string, RoomRecord>();
  private readonly userActiveRoom = new Map<string, string>();
  public readonly liveBotManager = new LiveBotManager();
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly eventStore: EventStore,
    private readonly onRoomEvents?: (room: RoomRecord, events: EngineDomainEvent[]) => void,
    private readonly tickIntervalMs = 80,
    private readonly onBotSideChannel?: (room: RoomRecord) => BotSideChannel,
    private readonly onPositionsBroadcast?: (room: RoomRecord) => void,
    private readonly onLobbyBroadcast?: (room: RoomRecord) => void
  ) {}

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      const bytes = randomBytes(6);
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length]!;
      }
      if (!this.roomsByCode.has(code)) return code;
    }
    throw new RoomServiceError('CODE_EXHAUSTED', 'Failed to allocate room code', 500);
  }

  public startTicker(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => {
      const now = Date.now();
      for (const room of this.roomsByCode.values()) {
        // Drive Quick-Play / Public Lobby 20s matchmaking countdown + auto-bot backfill
        if (room.status === 'LOBBY' && room.matchmakingEndsAtMs !== null) {
          const secLeft = Math.max(0, Math.ceil((room.matchmakingEndsAtMs - now) / 1000));
          if (secLeft !== room.lastBroadcastCountdownSec) {
            room.lastBroadcastCountdownSec = secLeft;
            this.onLobbyBroadcast?.(room);
          }
          if (now >= room.matchmakingEndsAtMs) {
            room.matchmakingEndsAtMs = null;
            room.lastBroadcastCountdownSec = null;
            const humanCount = room.memberOrder.filter((uid) => !room.members.get(uid)?.isBot).length;
            if (humanCount > 0 && room.autoFillBots) {
              this.fillBotsTo(room.roomCode, room.hostUserId, room.targetPlayers);
              void this.startMatch(room.roomCode, room.hostUserId, {
                requireAllReady: false,
              }).catch(() => {});
            } else if (room.memberOrder.length >= 4) {
              void this.startMatch(room.roomCode, room.hostUserId, {
                requireAllReady: false,
              }).catch(() => {});
            }
          }
          continue;
        }

        if (!room.engine || room.status !== 'IN_MATCH') continue;
        const events = room.engine.tick(now);
        if (room.matchId && room.engine.getPhase() !== 'ENDED') {
          const botEvents = this.liveBotManager.stepMatch(
            room.matchId,
            room.engine,
            room.botDifficulty,
            now,
            this.onBotSideChannel?.(room)
          );
          events.push(...botEvents);
        }
        if (room.engine.getPhase() !== 'DISCUSSION') {
          room.readyToVoteIds.clear();
        }
        if (events.length > 0) {
          void this.syncPersistence(room).catch((err) => {
            console.error(`[RoomService] syncPersistence error (${room.roomCode}):`, err);
          });
          if (room.engine.getPhase() === 'ENDED') {
            room.status = 'ENDED';
            if (room.matchId) this.liveBotManager.clearMatch(room.matchId);
          }
          this.onRoomEvents?.(room, events);
        }
        if (room.engine.getPhase() === 'MISSION') {
          this.onPositionsBroadcast?.(room);
        }
      }
    }, this.tickIntervalMs);
    this.tickTimer.unref?.();
  }

  public stopTicker(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  public getRoomByCode(roomCode: string): RoomRecord | undefined {
    return this.roomsByCode.get(roomCode.trim().toUpperCase());
  }

  public getRoomForUser(userId: string): RoomRecord | undefined {
    const code = this.userActiveRoom.get(userId);
    return code ? this.roomsByCode.get(code) : undefined;
  }

  public getActiveRoomCount(): number {
    return this.roomsByCode.size;
  }

  public toPublicLobby(room: RoomRecord): PublicLobbyState {
    const countdownSec =
      room.status === 'LOBBY' && room.matchmakingEndsAtMs !== null
        ? Math.max(0, Math.ceil((room.matchmakingEndsAtMs - Date.now()) / 1000))
        : null;
    return {
      roomId: room.roomId,
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      preset: room.preset,
      mapId: room.mapId,
      wildcardsEnabled: room.wildcardsEnabled,
      customRules: { ...room.customRules },
      botDifficulty: room.botDifficulty,
      visibility: room.visibility,
      autoFillBots: room.autoFillBots,
      targetPlayers: room.targetPlayers,
      matchmakingCountdownSec: countdownSec,
      maxPlayers: room.maxPlayers,
      status: room.status,
      matchId: room.matchId,
      players: room.memberOrder.map((uid) => {
        const m = room.members.get(uid)!;
        return {
          userId: m.userId,
          displayName: m.displayName,
          isReady: m.isReady,
          isConnected: m.isConnected,
          isHost: m.userId === room.hostUserId,
          isBot: m.isBot,
          avatarId: m.avatarId,
          avatarColor: m.avatarColor,
          headgear: m.headgear,
          visorTint: m.visorTint,
          pet: m.pet,
        };
      }),
    };
  }

  public listPublicRooms(): PublicLobbyState[] {
    const out: PublicLobbyState[] = [];
    for (const room of this.roomsByCode.values()) {
      if (
        room.visibility === 'PUBLIC' &&
        room.status === 'LOBBY' &&
        room.memberOrder.length < room.maxPlayers
      ) {
        out.push(this.toPublicLobby(room));
      }
    }
    return out;
  }

  public setRoomVisibility(
    roomCode: string,
    hostUserId: string,
    visibility: RoomVisibility,
    autoFillBots?: boolean,
    targetPlayers?: number
  ): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can change room visibility', 403);
    }
    room.visibility = visibility;
    if (autoFillBots !== undefined) room.autoFillBots = autoFillBots;
    if (targetPlayers !== undefined) {
      room.targetPlayers = Math.max(4, Math.min(room.maxPlayers, targetPlayers));
    }
    if (visibility === 'PUBLIC' && room.status === 'LOBBY' && room.matchmakingEndsAtMs === null) {
      room.matchmakingEndsAtMs = Date.now() + 20_000;
      room.lastBroadcastCountdownSec = 20;
    } else if (visibility === 'PRIVATE') {
      room.matchmakingEndsAtMs = null;
      room.lastBroadcastCountdownSec = null;
    }
    return room;
  }

  public async quickPlayJoinOrCreate(
    user: { userId: string; displayName: string; avatarId?: AvatarId; avatarColor?: string },
    options: {
      targetPlayers: number;
      botDifficulty: BotDifficulty;
      autoFillBots: boolean;
      preset?: ChaosPreset;
      countdownMs?: number;
    }
  ): Promise<{ room: RoomRecord; created: boolean }> {
    const target = Math.max(4, Math.min(8, options.targetPlayers));
    const countdownMs = options.countdownMs ?? 20_000;

    // Look for an open PUBLIC lobby matching targetPlayers with space
    for (const candidate of this.roomsByCode.values()) {
      if (
        candidate.visibility === 'PUBLIC' &&
        candidate.status === 'LOBBY' &&
        candidate.targetPlayers === target &&
        candidate.memberOrder.length < target
      ) {
        this.joinRoom(candidate.roomCode, user);
        const member = candidate.members.get(user.userId);
        if (member) member.isReady = true;
        if (candidate.matchmakingEndsAtMs === null) {
          candidate.matchmakingEndsAtMs = Date.now() + countdownMs;
          candidate.lastBroadcastCountdownSec = Math.ceil(countdownMs / 1000);
        }
        return { room: candidate, created: false };
      }
    }

    // Otherwise create a new PUBLIC lobby and start the 20s matchmaking countdown
    const room = await this.createRoom(
      user,
      options.preset ?? 'STANDARD',
      8,
      options.botDifficulty
    );
    room.visibility = 'PUBLIC';
    room.autoFillBots = options.autoFillBots;
    room.targetPlayers = target;
    room.matchmakingEndsAtMs = Date.now() + countdownMs;
    room.lastBroadcastCountdownSec = Math.ceil(countdownMs / 1000);
    return { room, created: true };
  }

  public async createRoom(
    hostUser: { userId: string; displayName: string; avatarId?: AvatarId; avatarColor?: string },
    preset: ChaosPreset = 'STANDARD',
    maxPlayers = 8,
    botDifficulty: BotDifficulty = 'CASUAL'
  ): Promise<RoomRecord> {
    const clampedMax = Math.max(4, Math.min(8, maxPlayers));
    const roomId = randomUUID();
    const roomCode = this.generateRoomCode();
    const room: RoomRecord = {
      roomId,
      roomCode,
      hostUserId: hostUser.userId,
      preset,
      mapId: 'LAST_FACILITY',
      wildcardsEnabled: false,
      customRules: { ...DEFAULT_CUSTOM_RULES },
      botDifficulty,
      visibility: 'PRIVATE',
      autoFillBots: true,
      targetPlayers: Math.min(4, clampedMax),
      matchmakingEndsAtMs: null,
      lastBroadcastCountdownSec: null,
      maxPlayers: clampedMax,
      status: 'LOBBY',
      members: new Map([
        [
          hostUser.userId,
          {
            userId: hostUser.userId,
            displayName: hostUser.displayName,
            isReady: true,
            isConnected: true,
            isBot: false,
            avatarId: hostUser.avatarId ?? AVATAR_IDS[0],
            avatarColor: hostUser.avatarColor ?? AVATAR_COLORS[0],
            headgear: 'NONE',
            visorTint: 'CYAN',
            pet: 'NONE',
            joinedAtMs: Date.now(),
          },
        ],
      ]),
      memberOrder: [hostUser.userId],
      matchId: null,
      engine: null,
      lastPersistedGtCount: 0,
      truthTimelineBroadcasted: false,
      readyToVoteIds: new Set(),
      createdAtMs: Date.now(),
    };

    this.roomsByCode.set(roomCode, room);
    this.userActiveRoom.set(hostUser.userId, roomCode);
    await this.eventStore.upsertRoom({
      id: room.roomId,
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      preset: room.preset,
      maxPlayers: room.maxPlayers,
      status: room.status,
    });
    return room;
  }

  public joinRoom(
    roomCode: string,
    user: { userId: string; displayName: string; avatarId?: AvatarId; avatarColor?: string }
  ): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) {
      throw new RoomServiceError('ROOM_NOT_FOUND', `Room ${roomCode} not found`, 404);
    }

    const existing = room.members.get(user.userId);
    if (existing) {
      existing.isConnected = true;
      this.userActiveRoom.set(user.userId, room.roomCode);
      return room;
    }

    if (room.status !== 'LOBBY') {
      throw new RoomServiceError(
        'MATCH_IN_PROGRESS',
        'Cannot join a match already in progress',
        409
      );
    }
    if (room.memberOrder.length >= room.maxPlayers) {
      throw new RoomServiceError('ROOM_FULL', 'Room has reached max players', 409);
    }

    const idx = room.memberOrder.length;
    room.members.set(user.userId, {
      userId: user.userId,
      displayName: user.displayName,
      isReady: false,
      isConnected: true,
      isBot: false,
      avatarId: user.avatarId ?? AVATAR_IDS[idx % AVATAR_IDS.length]!,
      avatarColor: user.avatarColor ?? AVATAR_COLORS[idx % AVATAR_COLORS.length]!,
      headgear: 'NONE',
      visorTint: 'CYAN',
      pet: 'NONE',
      joinedAtMs: Date.now(),
    });
    room.memberOrder.push(user.userId);
    this.userActiveRoom.set(user.userId, room.roomCode);
    return room;
  }

  public addBot(roomCode: string, hostUserId: string): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can add AI bots', 403);
    }
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('INVALID_PHASE', 'Cannot modify bots after match start', 409);
    }
    if (room.memberOrder.length >= room.maxPlayers) {
      throw new RoomServiceError('ROOM_FULL', 'Room has reached max players', 409);
    }

    const usedNames = new Set([...room.members.values()].map((m) => m.displayName));
    const name =
      BOT_CALLSIGNS.find((n) => !usedNames.has(n)) ??
      `AI-Unit-${room.memberOrder.length + 1}`;
    const botId = `bot_${randomUUID().slice(0, 8)}`;

    const botIdx = room.memberOrder.length;
    room.members.set(botId, {
      userId: botId,
      displayName: name,
      isReady: true,
      isConnected: true,
      isBot: true,
      avatarId: AVATAR_IDS[botIdx % AVATAR_IDS.length]!,
      avatarColor: AVATAR_COLORS[botIdx % AVATAR_COLORS.length]!,
      headgear: botIdx % 3 === 0 ? 'HEADSET' : botIdx % 3 === 1 ? 'FEDORA' : 'NONE',
      visorTint: botIdx % 2 === 0 ? 'CYAN' : 'AMBER',
      pet: COMPANION_PET_IDS[botIdx % COMPANION_PET_IDS.length]!,
      joinedAtMs: Date.now(),
    });
    room.memberOrder.push(botId);
    return room;
  }

  public removeBot(roomCode: string, hostUserId: string): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can remove AI bots', 403);
    }
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('INVALID_PHASE', 'Cannot modify bots after match start', 409);
    }

    for (let i = room.memberOrder.length - 1; i >= 0; i--) {
      const uid = room.memberOrder[i]!;
      const member = room.members.get(uid);
      if (member?.isBot) {
        room.members.delete(uid);
        room.memberOrder.splice(i, 1);
        return room;
      }
    }
    return room;
  }

  public fillBotsTo(roomCode: string, hostUserId: string, targetCount: number): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can fill AI bots', 403);
    }
    const clamped = Math.max(4, Math.min(room.maxPlayers, targetCount));
    while (room.memberOrder.length < clamped) {
      this.addBot(roomCode, hostUserId);
    }
    return room;
  }

  public setBotDifficulty(
    roomCode: string,
    hostUserId: string,
    difficulty: BotDifficulty
  ): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can change AI difficulty', 403);
    }
    room.botDifficulty = difficulty;
    return room;
  }

  public markReadyToVote(
    roomCode: string,
    userId: string
  ): { room: RoomRecord; fastForwarded: boolean; events: EngineDomainEvent[] } {
    const room = this.getRoomByCode(roomCode);
    if (!room || !room.engine || !room.matchId) {
      throw new RoomServiceError('NO_ACTIVE_MATCH', 'No active match', 404);
    }
    if (room.engine.getPhase() !== 'DISCUSSION') {
      throw new RoomServiceError(
        'WRONG_PHASE',
        'Ready to Vote is only available during DISCUSSION',
        409
      );
    }

    room.readyToVoteIds.add(userId);
    const snap = room.engine.getSnapshotForPlayer(userId);
    const activeHumanIds = room.memberOrder.filter((uid) => {
      const m = room.members.get(uid)!;
      if (m.isBot) return false;
      const pub = snap.publicPlayers.find((p) => p.playerId === uid);
      return Boolean(pub && !pub.isContained);
    });

    const allHumansReady =
      activeHumanIds.length > 0 &&
      activeHumanIds.every((uid) => room.readyToVoteIds.has(uid));

    if (!allHumansReady) {
      return { room, fastForwarded: false, events: [] };
    }

    const botEvents = this.liveBotManager.flushDiscussionActions(
      room.matchId,
      room.engine,
      room.botDifficulty,
      Date.now()
    );
    const phaseEvents = room.engine.fastForwardToVoting();
    room.readyToVoteIds.clear();
    return {
      room,
      fastForwarded: true,
      events: [...botEvents, ...phaseEvents],
    };
  }

  public setAvatar(
    roomCode: string,
    userId: string,
    avatarId: AvatarId,
    avatarColor: string,
    headgear?: CosmeticHeadgearId,
    visorTint?: VisorTintId,
    pet?: CompanionPetId
  ): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    const member = room.members.get(userId);
    if (!member) throw new RoomServiceError('NOT_IN_ROOM', 'Player not in room', 403);
    member.avatarId = avatarId;
    member.avatarColor = avatarColor;
    if (headgear !== undefined) member.headgear = headgear;
    if (visorTint !== undefined) member.visorTint = visorTint;
    if (pet !== undefined) member.pet = pet;
    return room;
  }

  public setCustomRules(
    roomCode: string,
    hostUserId: string,
    rules: CustomMatchRules
  ): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can customize match rules', 403);
    }
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('INVALID_PHASE', 'Cannot change rules after match start', 409);
    }
    room.customRules = { ...rules };
    return room;
  }

  public setWildcardsEnabled(
    roomCode: string,
    hostUserId: string,
    enabled: boolean
  ): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can toggle Wildcard Roles', 403);
    }
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('INVALID_PHASE', 'Cannot change wildcards after match start', 409);
    }
    room.wildcardsEnabled = enabled;
    return room;
  }

  public triggerBotReactionToChallenge(
    room: RoomRecord,
    clueId: string,
    challengerId: string,
    reaction: ClueReaction
  ): EngineDomainEvent[] {
    if (!room.engine || !room.matchId) return [];
    return this.liveBotManager.reactToClueChallenge(
      room.matchId,
      room.engine,
      clueId,
      challengerId,
      reaction,
      this.onBotSideChannel?.(room)
    );
  }

  public setReady(roomCode: string, userId: string, isReady: boolean): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    const member = room.members.get(userId);
    if (!member) throw new RoomServiceError('NOT_IN_ROOM', 'Player not in room', 403);
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('INVALID_PHASE', 'Cannot toggle ready after match start', 409);
    }
    member.isReady = isReady;
    return room;
  }

  public async setPreset(
    roomCode: string,
    userId: string,
    preset: ChaosPreset
  ): Promise<RoomRecord> {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== userId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can change Chaos Preset', 403);
    }
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('INVALID_PHASE', 'Cannot change preset after match start', 409);
    }
    room.preset = preset;
    await this.eventStore.upsertRoom({
      id: room.roomId,
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      preset: room.preset,
      maxPlayers: room.maxPlayers,
      status: room.status,
    });
    return room;
  }

  public setMapId(
    roomCode: string,
    hostUserId: string,
    mapId: MapId
  ): RoomRecord {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can change map', 403);
    }
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('INVALID_PHASE', 'Cannot change map after match start', 409);
    }
    room.mapId = mapId;
    return room;
  }

  public async startMatch(
    roomCode: string,
    hostUserId: string,
    options?: {
      seed?: number;
      config?: Partial<BalanceConfig>;
      forcedRoles?: Record<string, ServerPlayerState['role']>;
      requireAllReady?: boolean;
    }
  ): Promise<{ room: RoomRecord; events: EngineDomainEvent[] }> {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can start the match', 403);
    }
    if (room.status !== 'LOBBY') {
      throw new RoomServiceError('MATCH_ALREADY_STARTED', 'Match already started', 409);
    }
    if (room.memberOrder.length < 4 || room.memberOrder.length > 8) {
      throw new RoomServiceError(
        'INVALID_PLAYER_COUNT',
        `DECEPTION requires 4-8 players (have ${room.memberOrder.length})`,
        400
      );
    }
    const requireAllReady = options?.requireAllReady ?? true;
    if (requireAllReady) {
      const notReady = room.memberOrder.filter((uid) => !room.members.get(uid)!.isReady);
      if (notReady.length > 0) {
        throw new RoomServiceError(
          'PLAYERS_NOT_READY',
          'All players must be Ready before starting',
          409
        );
      }
    }

    const matchId = randomUUID();
    const players = room.memberOrder.map((uid) => {
      const m = room.members.get(uid)!;
      return {
        playerId: m.userId,
        displayName: m.displayName,
        avatarId: m.avatarId,
        avatarColor: m.avatarColor,
        headgear: m.headgear,
        visorTint: m.visorTint,
        pet: m.pet,
      };
    });

    const engine = new MatchEngine({
      matchId,
      players,
      seed: options?.seed ?? Math.floor(Math.random() * 2_000_000_000),
      preset: room.preset,
      mapId: room.mapId,
      wildcardsEnabled: room.wildcardsEnabled,
      customRules: room.customRules,
      startTimeMs: Date.now(),
      config: options?.config,
      forcedRoles: options?.forcedRoles,
    });

    const startRes = engine.startMatch();
    if (!startRes.ok) {
      throw new RoomServiceError(
        startRes.errorCode ?? 'START_FAILED',
        startRes.errorMessage ?? 'Failed to start match',
        500
      );
    }

    room.matchId = matchId;
    room.engine = engine;
    room.status = 'IN_MATCH';
    room.matchmakingEndsAtMs = null;
    room.lastBroadcastCountdownSec = null;
    room.lastPersistedGtCount = 0;
    room.matchEndedPersisted = false;
    room.truthTimelineBroadcasted = false;
    room.readyToVoteIds.clear();

    const botIds = room.memberOrder.filter((uid) => room.members.get(uid)?.isBot);
    if (botIds.length > 0) {
      this.liveBotManager.initMatch(
        matchId,
        engine,
        botIds,
        room.botDifficulty,
        options?.seed ?? Date.now()
      );
    }

    const raw = engine.__unsafeGetStateForTesting();
    await this.eventStore.upsertRoom({
      id: room.roomId,
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      preset: room.preset,
      maxPlayers: room.maxPlayers,
      status: room.status,
    });
    await this.eventStore.createMatch(
      {
        id: matchId,
        roomId: room.roomId,
        preset: room.preset,
        scenarioId: room.mapId,
        startedAt: new Date(raw.startedAtMs),
      },
      raw.playerOrder.map((uid) => {
        const p = raw.players.get(uid)!;
        return {
          matchId,
          userId: uid,
          roleId: p.role,
          team: p.team,
          finalContained: p.isContained,
        };
      })
    );

    this.onRoomEvents?.(room, startRes.events);
    return { room, events: startRes.events };
  }

  public async rematchRoom(roomCode: string, hostUserId: string): Promise<RoomRecord> {
    const room = this.getRoomByCode(roomCode);
    if (!room) throw new RoomServiceError('ROOM_NOT_FOUND', 'Room not found', 404);
    if (room.hostUserId !== hostUserId) {
      throw new RoomServiceError('FORBIDDEN', 'Only host can trigger Rematch', 403);
    }
    const isEnded =
      room.status === 'ENDED' || room.engine?.getPhase() === 'ENDED';
    if (!isEnded) {
      throw new RoomServiceError(
        'MATCH_STILL_ACTIVE',
        'Cannot rematch until the current match ends',
        409
      );
    }

    if (room.matchId) {
      this.liveBotManager.clearMatch(room.matchId);
    }
    room.status = 'LOBBY';
    room.engine = null;
    room.matchId = null;
    room.lastPersistedGtCount = 0;
    room.matchEndedPersisted = false;
    room.truthTimelineBroadcasted = false;
    room.readyToVoteIds.clear();

    for (const member of room.members.values()) {
      // Keep connected friends and AI bots ready for instant 1-tap rematch
      member.isReady = member.isBot || member.isConnected;
    }

    await this.eventStore.upsertRoom({
      id: room.roomId,
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      preset: room.preset,
      maxPlayers: room.maxPlayers,
      status: room.status,
    });
    return room;
  }

  public markConnected(roomCode: string, userId: string, isConnected: boolean): void {
    const room = this.getRoomByCode(roomCode);
    if (!room) return;
    const member = room.members.get(userId);
    if (member) {
      member.isConnected = isConnected;
    }
    if (room.engine) {
      const p = room.engine.__unsafeGetStateForTesting().players.get(userId);
      if (p) {
        p.isConnected = isConnected;
      }
    }
  }

  public async syncPersistence(room: RoomRecord): Promise<void> {
    if (!room.engine || !room.matchId) return;
    // Serialize persistence per room so concurrent calls never race or double-award XP
    const prev = room.syncQueue ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        if (!room.engine || !room.matchId) return;
        const raw = room.engine.__unsafeGetStateForTesting();

        if (raw.groundTruthLog.length > room.lastPersistedGtCount) {
          const delta = raw.groundTruthLog.slice(room.lastPersistedGtCount);
          const nextCount = raw.groundTruthLog.length;
          await this.eventStore.appendGroundTruthEvents(room.matchId, delta);
          for (const ev of delta) {
            if (ev.type === 'VOTE_CAST') {
              await this.eventStore.recordVote(
                room.matchId,
                ev.round,
                ev.actorId,
                String(ev.meta.targetPlayerId ?? 'SKIP')
              );
            }
          }
          // Advance pointer ONLY after DB writes succeed so failed inserts retry cleanly
          room.lastPersistedGtCount = nextCount;
        }

        for (const clue of raw.serverClues.values()) {
          await this.eventStore.upsertServerClue(room.matchId, clue);
        }

        if (raw.phase === 'ENDED' && raw.winningTeam && !room.matchEndedPersisted) {
          room.matchEndedPersisted = true;
          const timeline = room.engine.getTruthTimeline();
          const awardByPlayer = new Map<string, string>();
          for (const a of timeline.awards) {
            if (!awardByPlayer.has(a.playerId)) {
              awardByPlayer.set(a.playerId, a.title);
            }
          }
          await this.eventStore.endMatch(
            room.matchId,
            raw.winningTeam,
            raw.winReason ?? 'ENDED',
            raw.playerOrder.map((uid) => {
              const p = raw.players.get(uid)!;
              return {
                matchId: room.matchId!,
                userId: uid,
                roleId: p.role,
                team: p.team,
                finalContained: p.isContained,
                awardTitle: awardByPlayer.get(uid),
                result: p.team === raw.winningTeam ? 'WIN' : 'LOSS',
              };
            })
          );

          // Award XP & career medals ONCE at match end
          for (const uid of raw.playerOrder) {
            const member = room.members.get(uid);
            if (member?.isBot) continue;
            const p = raw.players.get(uid)!;
            const won = p.team === raw.winningTeam;
            const xpGain =
              40 +
              (won ? 80 : 15) +
              p.completedMissionIds.length * 15 +
              p.exposedForgeriesCount * 35;
            let medal: string | undefined;
            if (won && p.role === 'SABOTEUR' && !p.isContained) medal = 'Ghost Saboteur';
            else if (won && p.team === 'CREW' && p.exposedForgeriesCount > 0) medal = 'Zero-Error Sleuth';
            else if (p.emergencyMeetingUsed) medal = 'Emergency Caller';
            else if (raw.groundTruthLog.some((e) => e.type === 'SHARD_SCANNED' && e.actorId === uid)) {
              medal = 'Shard Hunter';
            }
            await this.eventStore.awardXp(uid, xpGain, medal);
          }
        }
      });
    room.syncQueue = next;
    await next;
  }

  public dispose(): void {
    this.stopTicker();
    this.roomsByCode.clear();
    this.userActiveRoom.clear();
  }
}
