import { createServer, type Server as HttpServer } from 'node:http';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { z } from 'zod';
import {
  AvatarColorSchema,
  AvatarIdSchema,
  BotDifficultySchema,
  ChaosPresetSchema,
  ClientEventSchemas,
  CompanionPetSchema,
  CosmeticHeadgearSchema,
  CustomMatchRulesSchema,
  MapIdSchema,
  RoomVisibilitySchema,
  VisorTintSchema,
  type ClientToServerEvents,
  type DialogueMood,
  type ServerToClientEvents,
} from '@deception/shared';
import {
  resolveJwtSecret,
  signGuestToken,
  signReconnectToken,
  verifyGuestToken,
  verifyReconnectToken,
} from '../auth/jwt.js';
import { createEventStore, type EventStore } from '../db/EventStore.js';
import { generateDailyCase, getTodayUtcDate } from '../daily/DailyCaseService.js';
import type { EngineDomainEvent } from '../engine/index.js';
import {
  RoomService,
  RoomServiceError,
  type RoomRecord,
} from '../rooms/RoomService.js';
import { TokenBucketRateLimiter } from './rateLimiter.js';

const GuestLoginSchema = z.object({
  displayName: z.string().trim().min(2).max(24),
});

const CreateRoomSchema = z.object({
  preset: ChaosPresetSchema.optional().default('STANDARD'),
  maxPlayers: z.number().int().min(4).max(8).optional().default(8),
  avatarId: AvatarIdSchema.optional(),
  avatarColor: AvatarColorSchema.optional(),
});

const JoinRoomSchema = z.object({
  avatarId: AvatarIdSchema.optional(),
  avatarColor: AvatarColorSchema.optional(),
});

const AvatarUpdateSchema = z.object({
  avatarId: AvatarIdSchema,
  avatarColor: AvatarColorSchema,
  headgear: CosmeticHeadgearSchema.optional(),
  visorTint: VisorTintSchema.optional(),
  pet: CompanionPetSchema.optional(),
});

const WildcardsUpdateSchema = z.object({
  enabled: z.boolean(),
});

const ReadySchema = z.object({
  isReady: z.boolean(),
});

const PresetUpdateSchema = z.object({
  preset: ChaosPresetSchema,
});

const MapUpdateSchema = z.object({
  mapId: MapIdSchema,
});

const DailyCaseSubmitSchema = z.object({
  caseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  selectedSuspectId: z.string().min(1).max(64),
  elapsedSec: z.number().finite().min(0).max(300),
});

const BotsManageSchema = z.object({
  action: z.enum(['add', 'remove', 'fill', 'difficulty']),
  targetCount: z.number().int().min(4).max(8).optional(),
  difficulty: BotDifficultySchema.optional(),
});

const SoloRoomSchema = z.object({
  targetSize: z.union([z.literal(4), z.literal(6)]).optional().default(4),
  preset: ChaosPresetSchema.optional().default('STANDARD'),
  botDifficulty: BotDifficultySchema.optional().default('CASUAL'),
  avatarId: AvatarIdSchema.optional(),
  avatarColor: AvatarColorSchema.optional(),
});

const QuickPlaySchema = z.object({
  targetPlayers: z.union([z.literal(4), z.literal(6)]).optional().default(4),
  botDifficulty: BotDifficultySchema.optional().default('CASUAL'),
  autoFillBots: z.boolean().optional().default(true),
  preset: ChaosPresetSchema.optional().default('STANDARD'),
  avatarId: AvatarIdSchema.optional(),
  avatarColor: AvatarColorSchema.optional(),
});

const VisibilityUpdateSchema = z.object({
  visibility: RoomVisibilitySchema,
  autoFillBots: z.boolean().optional(),
  targetPlayers: z.number().int().min(4).max(8).optional(),
});

const ModerationReportSchema = z.object({
  reportedUserId: z.string().min(1).max(128),
  matchId: z.string().min(1).max(128).optional(),
  category: z.enum(['HARASSMENT', 'CHEATING', 'SPAM', 'GRIEFING', 'OTHER']),
  chatExcerpt: z.string().max(400).optional(),
});

interface SocketSessionData {
  userId: string;
  displayName: string;
  roomCode?: string;
}

export interface DeceptionServerOptions {
  databaseUrl?: string;
  jwtSecret?: string;
  tickIntervalMs?: number;
  socketRateCapacity?: number;
  socketRateRefillPerSec?: number;
}

export interface DeceptionServerHandle {
  app: express.Express;
  httpServer: HttpServer;
  io: SocketIOServer<ClientToServerEvents, ServerToClientEvents>;
  eventStore: EventStore;
  roomService: RoomService;
  jwtSecret: string;
  listen: (port?: number, host?: string) => Promise<number>;
  close: () => Promise<void>;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim();
}

function resolveCorsOrigin(): cors.CorsOptions['origin'] {
  const raw = process.env.CORS_ORIGIN?.trim();
  if (!raw || raw === '*') {
    return '*';
  }
  const allowed = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (allowed.length === 0 || allowed.includes('*')) {
    return '*';
  }
  return (origin, callback) => {
    // Allow native mobile / curl / server-to-server requests with no Origin header
    if (!origin || allowed.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} not allowed by CORS`));
  };
}

export async function createDeceptionServer(
  options: DeceptionServerOptions = {}
): Promise<DeceptionServerHandle> {
  const jwtSecret = resolveJwtSecret(options.jwtSecret);
  const eventStore = await createEventStore(options.databaseUrl);
  const app = express();
  const httpServer = createServer(app);
  const corsOrigin = resolveCorsOrigin();

  const emitLobbyUpdate = (room: RoomRecord): void => {
    io.to(`room:${room.roomCode}`).emit('lobby:updated', roomService.toPublicLobby(room));
  };

  app.use(
    cors({
      origin: corsOrigin,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '64kb' }));

  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
  });

  const rateLimiter = new TokenBucketRateLimiter(
    options.socketRateCapacity ?? 30,
    options.socketRateRefillPerSec ?? 12
  );
  // Dedicated strict voice clip rate limiter (prevents audio spam / flooding)
  const voiceRateLimiter = new TokenBucketRateLimiter(6, 0.8);

  // Track active socket IDs per userId for targeted zero-leak snapshot delivery
  const userSockets = new Map<string, Set<string>>();

  const emitSnapshotToUser = (room: RoomRecord, userId: string): void => {
    if (!room.engine) return;
    const snap = room.engine.getSnapshotForPlayer(userId);
    const sids = userSockets.get(userId);
    if (!sids) return;
    for (const sid of sids) {
      io.to(sid).emit('match:snapshot', snap);
    }
  };

  const broadcastSnapshotsToRoom = (room: RoomRecord): void => {
    if (!room.engine) return;
    for (const uid of room.memberOrder) {
      emitSnapshotToUser(room, uid);
    }
  };

  const handleRoomEvents = (room: RoomRecord, events: EngineDomainEvent[]): void => {
    if (!room.engine) return;
    const roomChannel = `room:${room.roomCode}`;

    for (const ev of events) {
      if (ev.type === 'PHASE_CHANGED' && ev.data) {
        io.to(roomChannel).emit('match:phase_change', {
          phase: ev.data.phase as Parameters<ServerToClientEvents['match:phase_change']>[0]['phase'],
          round: ev.data.round as number,
          endsAtMs: ev.data.endsAtMs as number,
        });
      }
      if (ev.type === 'CHAT_MESSAGE' && ev.data) {
        io.to(roomChannel).emit('chat:broadcast', {
          senderId: ev.data.senderId as string,
          text: ev.message ?? '',
          sentAtMs: ev.timestampMs,
          mood: (ev.data.mood as DialogueMood | undefined) ?? 'CALM',
          ...(ev.data.targetPlayerId
            ? { targetPlayerId: ev.data.targetPlayerId as string }
            : {}),
        });
      }
      if (ev.type === 'WHISPER_SENT' && ev.data) {
        const toId = ev.data.toPlayerId as string;
        const fromId = ev.data.fromPlayerId as string;
        const sids = userSockets.get(toId);
        if (sids) {
          for (const sid of sids) {
            io.to(sid).emit('chat:whisper_received', {
              fromPlayerId: fromId,
              text: ev.message ?? '',
              sentAtMs: ev.timestampMs,
            });
          }
        }
      }
      if (ev.type === 'TASK_COMPLETED' && ev.data) {
        io.to(roomChannel).emit('match:ticker', {
          id: `tk_${ev.seq}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'MISSION',
          text: `Facility Integrity: ${String(ev.data.facilityProgress ?? 0)}%`,
          sentAtMs: ev.timestampMs,
        });
      }
      if (ev.type === 'SABOTAGE_TRIGGERED' && ev.data) {
        io.to(roomChannel).emit('match:ticker', {
          id: `tk_${ev.seq}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'SABOTAGE',
          text: `ALERT: ${String(ev.data.kind ?? 'SABOTAGE').replace(/_/g, ' ')} triggered!`,
          sentAtMs: ev.timestampMs,
        });
      }
      if (ev.type === 'SHARD_SPAWNED' || ev.type === 'SHARD_SCANNED') {
        io.to(roomChannel).emit('arena:shards', room.engine.getShards());
      }
      if (ev.type === 'EMERGENCY_MEETING_CALLED') {
        io.to(roomChannel).emit('arena:cctv_status', { activeCams: [] });
      }
      if (ev.type === 'CLUE_LINKED') {
        io.to(roomChannel).emit('pinboard:links_updated', room.engine.getClueLinks());
      }
      if (ev.type === 'PHASE_CHANGED' && ev.data?.phase !== 'MISSION') {
        io.to(roomChannel).emit('arena:cctv_status', { activeCams: [] });
      }
      if (ev.type === 'DIAGNOSTIC_PING' && ev.data) {
        io.to(roomChannel).emit('match:ticker', {
          id: `tk_${ev.seq}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'PING',
          text: `Containment Ping dropped on ${String(ev.data.targetRoom ?? 'facility')}`,
          sentAtMs: ev.timestampMs,
        });
      }
      if (ev.type === 'PUBLIC_ALERT' && ev.message) {
        io.to(roomChannel).emit('match:ticker', {
          id: `tk_${ev.seq}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'ALERT',
          text: ev.message,
          sentAtMs: ev.timestampMs,
        });
      }
      if (ev.type === 'PLAYER_CONTAINED' && ev.message) {
        io.to(roomChannel).emit('match:ticker', {
          id: `tk_${ev.seq}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'VOTE',
          text: ev.message,
          sentAtMs: ev.timestampMs,
        });
      }
      if (ev.type === 'MATCH_ENDED' && !room.truthTimelineBroadcasted) {
        room.truthTimelineBroadcasted = true;
        // Emitted STRICTLY when phase === 'ENDED'
        const timeline = room.engine.getTruthTimeline();
        io.to(roomChannel).emit('match:truth_timeline', timeline);
      }
    }

    // Always push fresh zero-leak per-player snapshots after state changes
    broadcastSnapshotsToRoom(room);
  };

  const makeBotSideChannel = (room: RoomRecord) => ({
    onEmote: (botId: string, emote: Parameters<ServerToClientEvents['chat:emote_received']>[0]['emote']) => {
      const m = room.members.get(botId);
      io.to(`room:${room.roomCode}`).emit('chat:emote_received', {
        senderId: botId,
        displayName: m?.displayName ?? botId,
        emote,
        color: m?.avatarColor,
        sentAtMs: Date.now(),
      });
    },
    onTyping: (botId: string, activity: string, isActive: boolean) => {
      const m = room.members.get(botId);
      io.to(`room:${room.roomCode}`).emit('chat:typing_update', {
        playerId: botId,
        displayName: m?.displayName ?? botId,
        activity,
        isActive,
      });
    },
  });

  const emitPositionsToRoom = (room: RoomRecord): void => {
    if (!room.engine || room.engine.getPhase() !== 'MISSION') return;
    for (const uid of room.memberOrder) {
      const sids = userSockets.get(uid);
      if (!sids) continue;
      // Zero-Leak Vision Culling: each player receives ONLY players in their vision radius!
      const visible = room.engine.getVisiblePositionsForPlayer(uid);
      for (const sid of sids) {
        io.to(sid).emit('arena:positions', visible);
      }
    }
  };

  const roomService = new RoomService(
    eventStore,
    handleRoomEvents,
    options.tickIntervalMs ?? 80,
    makeBotSideChannel,
    emitPositionsToRoom,
    emitLobbyUpdate
  );
  roomService.startTicker();

  const requireGuestAuth = (
    req: Request,
    res: Response
  ): { userId: string; displayName: string } | null => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Bearer token' });
      return null;
    }
    try {
      const payload = verifyGuestToken(token, jwtSecret);
      return { userId: payload.sub, displayName: payload.displayName };
    } catch {
      res.status(401).json({ error: 'INVALID_TOKEN', message: 'Invalid or expired JWT' });
      return null;
    }
  };

  const sendRoomError = (res: Response, err: unknown): void => {
    if (err instanceof RoomServiceError) {
      res.status(err.httpStatus).json({ error: err.code, message: err.message });
      return;
    }
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unexpected server error' });
  };

  // --- REST API ---
  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      ok: true,
      uptimeSec: Math.round(process.uptime()),
      dbMode: eventStore.mode,
      activeRooms: roomService.getActiveRoomCount(),
    });
  });

  app.post('/auth/guest', async (req, res) => {
    try {
      const parsed = GuestLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          issues: parsed.error.flatten(),
        });
        return;
      }
      const user = await eventStore.createGuestUser(parsed.data.displayName);
      const token = signGuestToken(user.id, user.displayName, jwtSecret);
      res.status(201).json({
        user: {
          id: user.id,
          displayName: user.displayName,
          isGuest: user.isGuest,
        },
        token,
      });
    } catch (err) {
      console.error('[/auth/guest] error:', err);
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Guest login failed' });
    }
  });

  app.post('/rooms', async (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = CreateRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = await roomService.createRoom(
        {
          ...auth,
          avatarId: parsed.data.avatarId,
          avatarColor: parsed.data.avatarColor,
        },
        parsed.data.preset,
        parsed.data.maxPlayers
      );
      const reconnectToken = signReconnectToken(
        auth.userId,
        room.roomCode,
        auth.displayName,
        jwtSecret
      );
      res.status(201).json({
        room: roomService.toPublicLobby(room),
        reconnectToken,
      });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  // --- Online Quick-Play Matchmaking & Public Lobbies ---
  app.get('/api/rooms/public', (_req, res) => {
    res.json({ rooms: roomService.listPublicRooms() });
  });

  app.get('/api/leaderboard', async (_req, res) => {
    try {
      const entries = await eventStore.getLeaderboard(25);
      res.json({ leaderboard: entries });
    } catch (err) {
      res.status(500).json({ error: 'LEADERBOARD_ERROR', message: String(err) });
    }
  });

  app.post('/api/matchmaking/quick-play', async (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = QuickPlaySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const { room, created } = await roomService.quickPlayJoinOrCreate(
        {
          ...auth,
          avatarId: parsed.data.avatarId,
          avatarColor: parsed.data.avatarColor,
        },
        {
          targetPlayers: parsed.data.targetPlayers,
          botDifficulty: parsed.data.botDifficulty,
          autoFillBots: parsed.data.autoFillBots,
          preset: parsed.data.preset,
        }
      );
      const reconnectToken = signReconnectToken(
        auth.userId,
        room.roomCode,
        auth.displayName,
        jwtSecret
      );
      emitLobbyUpdate(room);
      res.status(created ? 201 : 200).json({
        room: roomService.toPublicLobby(room),
        created,
        reconnectToken,
      });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/visibility', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = VisibilityUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = roomService.setRoomVisibility(
        String(req.params.code),
        auth.userId,
        parsed.data.visibility,
        parsed.data.autoFillBots,
        parsed.data.targetPlayers
      );
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/map', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = MapUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = roomService.setMapId(
        String(req.params.code),
        auth.userId,
        parsed.data.mapId
      );
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/solo', async (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = SoloRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = await roomService.createRoom(
        {
          ...auth,
          avatarId: parsed.data.avatarId,
          avatarColor: parsed.data.avatarColor,
        },
        parsed.data.preset,
        parsed.data.targetSize,
        parsed.data.botDifficulty
      );
      roomService.fillBotsTo(room.roomCode, auth.userId, parsed.data.targetSize);
      const { room: startedRoom } = await roomService.startMatch(room.roomCode, auth.userId);
      const reconnectToken = signReconnectToken(
        auth.userId,
        startedRoom.roomCode,
        auth.displayName,
        jwtSecret
      );
      res.status(201).json({
        room: roomService.toPublicLobby(startedRoom),
        matchId: startedRoom.matchId,
        reconnectToken,
      });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/bots', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = BotsManageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    const code = String(req.params.code);
    try {
      let room: RoomRecord;
      if (parsed.data.action === 'add') {
        room = roomService.addBot(code, auth.userId);
      } else if (parsed.data.action === 'remove') {
        room = roomService.removeBot(code, auth.userId);
      } else if (parsed.data.action === 'fill') {
        room = roomService.fillBotsTo(code, auth.userId, parsed.data.targetCount ?? 4);
      } else {
        room = roomService.setBotDifficulty(
          code,
          auth.userId,
          parsed.data.difficulty ?? 'CASUAL'
        );
      }
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/join', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = JoinRoomSchema.safeParse(req.body ?? {});
    try {
      const room = roomService.joinRoom(String(req.params.code), {
        ...auth,
        avatarId: parsed.success ? parsed.data.avatarId : undefined,
        avatarColor: parsed.success ? parsed.data.avatarColor : undefined,
      });
      const reconnectToken = signReconnectToken(
        auth.userId,
        room.roomCode,
        auth.displayName,
        jwtSecret
      );
      emitLobbyUpdate(room);
      res.json({
        room: roomService.toPublicLobby(room),
        reconnectToken,
      });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/avatar', async (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = AvatarUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      let headgear = parsed.data.headgear;
      let visorTint = parsed.data.visorTint;
      if (headgear !== undefined || visorTint !== undefined) {
        const saved = await eventStore.setUserCosmetics(
          auth.userId,
          headgear ?? 'NONE',
          visorTint ?? 'CYAN'
        );
        headgear = saved.headgear;
        visorTint = saved.visorTint;
      }
      const room = roomService.setAvatar(
        String(req.params.code),
        auth.userId,
        parsed.data.avatarId,
        parsed.data.avatarColor,
        headgear,
        visorTint,
        parsed.data.pet
      );
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/rules', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = CustomMatchRulesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = roomService.setCustomRules(
        String(req.params.code),
        auth.userId,
        parsed.data
      );
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/wildcards', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = WildcardsUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = roomService.setWildcardsEnabled(
        String(req.params.code),
        auth.userId,
        parsed.data.enabled
      );
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.get('/rooms/:code', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const room = roomService.getRoomByCode(String(req.params.code));
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Room not found' });
      return;
    }
    res.json({ room: roomService.toPublicLobby(room) });
  });

  app.post('/rooms/:code/ready', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = ReadySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = roomService.setReady(String(req.params.code), auth.userId, parsed.data.isReady);
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/preset', async (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    const parsed = PresetUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
      return;
    }
    try {
      const room = await roomService.setPreset(
        String(req.params.code),
        auth.userId,
        parsed.data.preset
      );
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/start', async (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    try {
      const { room } = await roomService.startMatch(String(req.params.code), auth.userId);
      res.json({ room: roomService.toPublicLobby(room), matchId: room.matchId });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  app.post('/rooms/:code/rematch', async (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    try {
      const room = await roomService.rematchRoom(String(req.params.code), auth.userId);
      emitLobbyUpdate(room);
      res.json({ room: roomService.toPublicLobby(room) });
    } catch (err) {
      sendRoomError(res, err);
    }
  });

  // --- Daily 60-Second Solo Deduction Case ---
  app.get('/api/daily-case', async (req, res) => {
    try {
      const dateParam =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : getTodayUtcDate();
      const { publicCase } = generateDailyCase(dateParam);
      const stats = await eventStore.getDailyStats(dateParam);
      res.json({ ...publicCase, stats });
    } catch (err) {
      console.error('[/api/daily-case] error:', err);
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to load daily case' });
    }
  });

  app.post('/api/daily-case/submit', async (req, res) => {
    try {
      const parsed = DailyCaseSubmitSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
        return;
      }
      const caseDate = parsed.data.caseDate ?? getTodayUtcDate();
      const { solution } = generateDailyCase(caseDate);
      const timedOut = parsed.data.elapsedSec > 60;
      const correct = !timedOut && parsed.data.selectedSuspectId === solution.saboteurId;

      // Optional Bearer userId for streak tracking
      let userId = 'anonymous_daily';
      const token = extractBearerToken(req);
      if (token) {
        try {
          userId = verifyGuestToken(token, jwtSecret).sub;
        } catch {
          // Allow anonymous daily play even if token expired
        }
      }

      const { stats, streak } = await eventStore.recordDailyAttempt(caseDate, userId, correct);
      res.json({
        correct,
        timedOut,
        saboteurId: solution.saboteurId,
        saboteurName: solution.saboteurName,
        contradictionLogIds: solution.contradictionLogIds,
        explanation: solution.explanation,
        streak,
        stats,
      });
    } catch (err) {
      console.error('[/api/daily-case/submit] error:', err);
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to submit daily case' });
    }
  });

  // --- Profile & Stats ---
  app.get('/api/profile', async (req, res) => {
    try {
      const auth = requireGuestAuth(req, res);
      if (!auth) return;
      const summary = await eventStore.getUserProfileSummary(auth.userId);
      res.json({
        user: auth,
        ...summary,
      });
    } catch (err) {
      console.error('[/api/profile] error:', err);
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to load profile' });
    }
  });

  // --- Trust & Safety Moderation Reports ---
  app.post('/api/moderation/report', async (req, res) => {
    try {
      const auth = requireGuestAuth(req, res);
      if (!auth) return;
      const parsed = ModerationReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
        return;
      }
      const saved = await eventStore.createModerationReport({
        reporterId: auth.userId,
        reportedUserId: parsed.data.reportedUserId,
        matchId: parsed.data.matchId,
        category: parsed.data.category,
        chatExcerpt: parsed.data.chatExcerpt,
      });
      res.status(201).json({ reportId: saved.id, status: saved.status });
    } catch (err) {
      console.error('[/api/moderation/report] error:', err);
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to submit report' });
    }
  });

  // --- Socket.IO Auth Handshake ---
  io.use((socket, next) => {
    const rawToken =
      (socket.handshake.auth?.token as string | undefined) ??
      (socket.handshake.auth?.reconnectToken as string | undefined);
    if (!rawToken) {
      next(new Error('AUTH_REQUIRED'));
      return;
    }
    try {
      const guest = verifyGuestToken(rawToken, jwtSecret);
      socket.data = {
        userId: guest.sub,
        displayName: guest.displayName,
      } satisfies SocketSessionData;
      next();
      return;
    } catch {
      // Allow handshake with a valid reconnectToken too
    }
    try {
      const reconnect = verifyReconnectToken(rawToken, jwtSecret);
      socket.data = {
        userId: reconnect.sub,
        displayName: reconnect.displayName,
        roomCode: reconnect.roomCode,
      } satisfies SocketSessionData;
      next();
    } catch {
      next(new Error('INVALID_TOKEN'));
    }
  });

  io.on('connection', (socket: Socket<ClientToServerEvents, ServerToClientEvents>) => {
    const session = socket.data as SocketSessionData;
    const activeSet = userSockets.get(session.userId) ?? new Set<string>();
    activeSet.add(socket.id);
    userSockets.set(session.userId, activeSet);

    const attachToRoom = (roomCode: string): RoomRecord | null => {
      const room = roomService.getRoomByCode(roomCode);
      if (!room || !room.members.has(session.userId)) return null;
      session.roomCode = room.roomCode;
      void socket.join(`room:${room.roomCode}`);
      roomService.markConnected(room.roomCode, session.userId, true);
      if (room.engine) {
        emitSnapshotToUser(room, session.userId);
      } else {
        emitLobbyUpdate(room);
      }
      return room;
    };

    // Auto-join player's active room if present
    const existingRoom = session.roomCode
      ? roomService.getRoomByCode(session.roomCode)
      : roomService.getRoomForUser(session.userId);
    if (existingRoom) {
      attachToRoom(existingRoom.roomCode);
    }

    const guardPacket = <T extends z.ZodTypeAny>(
      eventName: keyof ClientToServerEvents,
      schema: T,
      rawPayload: unknown
    ): z.infer<T> | null => {
      if (!rateLimiter.consume(socket.id)) {
        socket.emit('match:error', {
          code: 'RATE_LIMITED',
          message: `Too many requests on ${eventName}`,
        });
        return null;
      }
      const parsed = schema.safeParse(rawPayload);
      if (!parsed.success) {
        const cid =
          rawPayload && typeof rawPayload === 'object' && 'clientActionId' in rawPayload
            ? String((rawPayload as Record<string, unknown>).clientActionId)
            : undefined;
        socket.emit('match:error', {
          clientActionId: cid,
          code: 'VALIDATION_ERROR',
          message: `Invalid payload for ${eventName}`,
        });
        return null;
      }
      return parsed.data;
    };

    const runEngineAction = (
      clientActionId: string,
      fn: (room: RoomRecord) => ReturnType<NonNullable<RoomRecord['engine']>['move']>
    ): void => {
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) {
        socket.emit('match:error', {
          clientActionId,
          code: 'NO_ACTIVE_MATCH',
          message: 'No active match for this socket',
        });
        return;
      }
      const result = fn(room);
      if (!result.ok) {
        socket.emit('match:error', {
          clientActionId,
          code: result.errorCode ?? 'ACTION_REJECTED',
          message: result.errorMessage ?? 'Action rejected',
        });
        return;
      }
      if (!result.duplicate) {
        void roomService.syncPersistence(room).catch((err) => {
          console.error('[socketServer] syncPersistence error:', err);
        });
        handleRoomEvents(room, result.events);
      }
    };

    socket.on('room:reconnect', (raw) => {
      const p = guardPacket('room:reconnect', ClientEventSchemas['room:reconnect'], raw);
      if (!p) return;
      try {
        const decoded = verifyReconnectToken(p.reconnectToken, jwtSecret);
        if (decoded.sub !== session.userId) {
          socket.emit('match:error', {
            code: 'FORBIDDEN',
            message: 'Reconnect token does not match authenticated user',
          });
          return;
        }
        const room = attachToRoom(decoded.roomCode);
        if (!room) {
          socket.emit('match:error', {
            code: 'ROOM_NOT_FOUND',
            message: 'Room no longer exists',
          });
        }
      } catch {
        socket.emit('match:error', {
          code: 'INVALID_RECONNECT_TOKEN',
          message: 'Reconnect token is invalid or expired',
        });
      }
    });

    socket.on('action:move', (raw) => {
      const p = guardPacket('action:move', ClientEventSchemas['action:move'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.move(session.userId, p.targetRoom, p.clientActionId)
      );
    });

    socket.on('action:task_submit', (raw) => {
      const p = guardPacket(
        'action:task_submit',
        ClientEventSchemas['action:task_submit'],
        raw
      );
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.submitTask(
          session.userId,
          p.missionId,
          p.solutionHash,
          p.elapsedMs,
          p.clientActionId
        )
      );
    });

    socket.on('action:sabotage', (raw) => {
      const p = guardPacket('action:sabotage', ClientEventSchemas['action:sabotage'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.triggerSabotage(
          session.userId,
          p.kind,
          p.targetRoom,
          p.clientActionId
        )
      );
    });

    socket.on('action:diagnostic_ping', (raw) => {
      const p = guardPacket(
        'action:diagnostic_ping',
        ClientEventSchemas['action:diagnostic_ping'],
        raw
      );
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.diagnosticPing(session.userId, p.targetRoom, p.clientActionId)
      );
    });

    socket.on('action:medic_shield', (raw) => {
      const p = guardPacket(
        'action:medic_shield',
        ClientEventSchemas['action:medic_shield'],
        raw
      );
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.setMedicShield(
          session.userId,
          p.targetPlayerId,
          p.clientActionId
        )
      );
    });

    socket.on('action:analyst_audit', (raw) => {
      const p = guardPacket(
        'action:analyst_audit',
        ClientEventSchemas['action:analyst_audit'],
        raw
      );
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.analystAudit(session.userId, p.clueId, p.clientActionId)
      );
    });

    socket.on('clue:share', (raw) => {
      const p = guardPacket('clue:share', ClientEventSchemas['clue:share'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.shareClue(
          session.userId,
          p.clueId,
          p.clientActionId,
          p.redactField
        )
      );
    });

    socket.on('clue:forge', (raw) => {
      const p = guardPacket('clue:forge', ClientEventSchemas['clue:forge'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.forgeClue(
          session.userId,
          p.clueId,
          p.field,
          p.fakeValue,
          p.clientActionId
        )
      );
    });

    socket.on('clue:react', (raw) => {
      const p = guardPacket('clue:react', ClientEventSchemas['clue:react'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) => {
        const res = room.engine!.reactToClue(
          session.userId,
          p.clueId,
          p.reaction,
          p.clientActionId
        );
        if (res.ok && !res.duplicate) {
          const defenseEvents = roomService.triggerBotReactionToChallenge(
            room,
            p.clueId,
            session.userId,
            p.reaction
          );
          res.events.push(...defenseEvents);
        }
        return res;
      });
    });

    socket.on('chat:message', (raw) => {
      const p = guardPacket('chat:message', ClientEventSchemas['chat:message'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.sendChatMessage(
          session.userId,
          p.text,
          p.clientActionId,
          p.mood,
          p.targetPlayerId
        )
      );
    });

    socket.on('voice:state', (raw) => {
      const parsed = ClientEventSchemas['voice:state'].safeParse(raw);
      if (!parsed.success) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room) return;
      const senderContained =
        room.engine?.getSnapshotForPlayer(session.userId).myState.isContained ?? false;
      for (const uid of room.memberOrder) {
        if (uid === session.userId) continue;
        if (senderContained && room.engine) {
          const recipContained =
            room.engine.getSnapshotForPlayer(uid).myState.isContained;
          if (!recipContained) continue;
        }
        const sids = userSockets.get(uid);
        if (!sids) continue;
        for (const sid of sids) {
          io.to(sid).emit('voice:state', {
            playerId: session.userId,
            speaking: parsed.data.speaking && parsed.data.micEnabled,
          });
        }
      }
    });

    socket.on('voice:clip', (raw) => {
      if (!voiceRateLimiter.consume(socket.id)) {
        socket.emit('match:error', {
          code: 'RATE_LIMITED',
          message: 'Voice transmission rate limit exceeded. Wait a moment.',
        });
        return;
      }
      const parsed = ClientEventSchemas['voice:clip'].safeParse(raw);
      if (!parsed.success) {
        socket.emit('match:error', {
          code: 'VALIDATION_ERROR',
          message: 'Invalid or oversized voice clip (max 160KB).',
        });
        return;
      }
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room) return;

      const senderContained =
        room.engine?.getSnapshotForPlayer(session.userId).myState.isContained ?? false;
      const member = room.members.get(session.userId);

      // Zero-Leak Isolation: Contained players' voice clips NEVER reach alive players!
      for (const uid of room.memberOrder) {
        if (uid === session.userId) continue;
        if (senderContained && room.engine) {
          const recipContained =
            room.engine.getSnapshotForPlayer(uid).myState.isContained;
          if (!recipContained) continue;
        }
        const sids = userSockets.get(uid);
        if (!sids) continue;
        for (const sid of sids) {
          io.to(sid).emit('voice:clip', {
            playerId: session.userId,
            displayName: member?.displayName ?? session.displayName,
            audioBase64: parsed.data.audioBase64,
            mimeType: parsed.data.mimeType,
            durationMs: parsed.data.durationMs,
          });
        }
      }
    });

    socket.on('chat:whisper', (raw) => {
      const p = guardPacket('chat:whisper', ClientEventSchemas['chat:whisper'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.sendWhisper(
          session.userId,
          p.targetPlayerId,
          p.text,
          p.clientActionId
        )
      );
    });

    socket.on('vote:cast', (raw) => {
      const p = guardPacket('vote:cast', ClientEventSchemas['vote:cast'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.castVote(session.userId, p.targetPlayerId, p.clientActionId)
      );
    });

    socket.on('discussion:ready_to_vote', (raw) => {
      const p = guardPacket(
        'discussion:ready_to_vote',
        ClientEventSchemas['discussion:ready_to_vote'],
        raw
      );
      if (!p) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: 'NO_ACTIVE_MATCH',
          message: 'No active match',
        });
        return;
      }
      try {
        const res = roomService.markReadyToVote(room.roomCode, session.userId);
        if (res.fastForwarded) {
          void roomService.syncPersistence(room).catch((err) => {
          console.error('[socketServer] syncPersistence error:', err);
        });
          handleRoomEvents(room, res.events);
        }
      } catch (err) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: err instanceof RoomServiceError ? err.code : 'ACTION_REJECTED',
          message: err instanceof Error ? err.message : 'Unable to mark ready to vote',
        });
      }
    });

    socket.on('chat:emote', (raw) => {
      const p = guardPacket('chat:emote', ClientEventSchemas['chat:emote'], raw);
      if (!p) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: 'NO_ACTIVE_ROOM',
          message: 'Not in a room',
        });
        return;
      }
      const member = room.members.get(session.userId);
      io.to(`room:${room.roomCode}`).emit('chat:emote_received', {
        senderId: session.userId,
        displayName: member?.displayName ?? session.displayName,
        emote: p.emote,
        color: member?.avatarColor,
        sentAtMs: Date.now(),
      });
    });

    socket.on('chat:typing', (raw) => {
      const parsed = ClientEventSchemas['chat:typing'].safeParse(raw);
      if (!parsed.success) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room) return;
      socket.to(`room:${room.roomCode}`).emit('chat:typing_update', {
        playerId: session.userId,
        displayName: session.displayName,
        activity: parsed.data.activity,
        isActive: parsed.data.isActive,
      });
    });

    socket.on('arena:move_pos', (raw) => {
      const parsed = ClientEventSchemas['arena:move_pos'].safeParse(raw);
      if (!parsed.success) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) return;
      const res = room.engine.movePosition3D(
        session.userId,
        parsed.data.x,
        parsed.data.z,
        parsed.data.yaw,
        parsed.data.moving,
        Date.now()
      );
      if (res.events.length > 0) {
        void roomService.syncPersistence(room).catch((err) => {
          console.error('[socketServer] syncPersistence error:', err);
        });
        handleRoomEvents(room, res.events);
      }
    });

    socket.on('arena:cctv_toggle', (raw) => {
      const parsed = ClientEventSchemas['arena:cctv_toggle'].safeParse(raw);
      if (!parsed.success) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) return;
      const res = room.engine.setCctvWatching(
        session.userId,
        parsed.data.active,
        parsed.data.camRoomId
      );
      io.to(`room:${room.roomCode}`).emit('arena:cctv_status', {
        activeCams: res.activeCams,
      });
      emitPositionsToRoom(room);
    });

    socket.on('action:emergency_meeting', (raw) => {
      const p = guardPacket(
        'action:emergency_meeting',
        ClientEventSchemas['action:emergency_meeting'],
        raw
      );
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.callEmergencyMeeting(session.userId, p.clientActionId)
      );
    });

    socket.on('action:vent', (raw) => {
      const p = guardPacket('action:vent', ClientEventSchemas['action:vent'], raw);
      if (!p) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: 'NO_ACTIVE_MATCH',
          message: 'No active match',
        });
        return;
      }
      const res = room.engine.useVent(session.userId, p.targetRoom, p.clientActionId);
      if (!res.ok) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: res.errorCode ?? 'ACTION_REJECTED',
          message: res.errorMessage ?? 'Vent rejected',
        });
        return;
      }
      if (!res.duplicate) {
        void roomService.syncPersistence(room).catch((err) => {
          console.error('[socketServer] syncPersistence error:', err);
        });
        handleRoomEvents(room, res.events);
        emitPositionsToRoom(room);
        for (const nearbyId of res.nearbyPlayerIds) {
          const sids = userSockets.get(nearbyId);
          if (!sids) continue;
          for (const sid of sids) {
            io.to(sid).emit('arena:vent_alert', {
              roomId: res.originRoom ?? p.targetRoom,
              message: 'Metallic clank heard from a maintenance vent nearby!',
              sentAtMs: Date.now(),
            });
          }
        }
      }
    });

    socket.on('action:scan_shard', (raw) => {
      const p = guardPacket(
        'action:scan_shard',
        ClientEventSchemas['action:scan_shard'],
        raw
      );
      if (!p) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: 'NO_ACTIVE_MATCH',
          message: 'No active match',
        });
        return;
      }
      const res = room.engine.scanShard(session.userId, p.shardId, p.clientActionId);
      if (!res.ok) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: res.errorCode ?? 'ACTION_REJECTED',
          message: res.errorMessage ?? 'Shard scan failed',
        });
        return;
      }
      if (!res.duplicate) {
        void roomService.syncPersistence(room).catch((err) => {
          console.error('[socketServer] syncPersistence error:', err);
        });
        if (res.clue) {
          socket.emit('clue:received', res.clue);
        }
        handleRoomEvents(room, res.events);
      }
    });

    socket.on('action:tech_logs', (raw) => {
      const p = guardPacket(
        'action:tech_logs',
        ClientEventSchemas['action:tech_logs'],
        raw
      );
      if (!p) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: 'NO_ACTIVE_MATCH',
          message: 'No active match',
        });
        return;
      }
      const res = room.engine.getTechDoorLogs(session.userId, p.clientActionId);
      if (!res.ok) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: res.errorCode ?? 'FORBIDDEN',
          message: res.errorMessage ?? 'Unable to read door logs',
        });
        return;
      }
      if (res.logs) {
        socket.emit('tech:door_logs', res.logs);
      }
    });

    socket.on('pinboard:link_clues', (raw) => {
      const p = guardPacket(
        'pinboard:link_clues',
        ClientEventSchemas['pinboard:link_clues'],
        raw
      );
      if (!p) return;
      const room = session.roomCode
        ? roomService.getRoomByCode(session.roomCode)
        : roomService.getRoomForUser(session.userId);
      if (!room || !room.engine) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: 'NO_ACTIVE_MATCH',
          message: 'No active match',
        });
        return;
      }
      const res = room.engine.linkClues(
        session.userId,
        p.clueAId,
        p.clueBId,
        p.label,
        p.clientActionId
      );
      if (!res.ok) {
        socket.emit('match:error', {
          clientActionId: p.clientActionId,
          code: res.errorCode ?? 'INVALID_LINK',
          message: res.errorMessage ?? 'Could not link clues',
        });
        return;
      }
      if (res.links) {
        io.to(`room:${room.roomCode}`).emit('pinboard:links_updated', res.links);
      }
      if (res.events.length > 0) {
        void roomService.syncPersistence(room).catch((err) => {
          console.error('[socketServer] syncPersistence error:', err);
        });
        handleRoomEvents(room, res.events);
      }
    });

    socket.on('disconnect', () => {
      rateLimiter.delete(socket.id);
      voiceRateLimiter.delete(socket.id);
      const set = userSockets.get(session.userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          userSockets.delete(session.userId);
          if (session.roomCode) {
            roomService.markConnected(session.roomCode, session.userId, false);
            const disconnectedRoom = roomService.getRoomByCode(session.roomCode);
            if (disconnectedRoom && !disconnectedRoom.engine) {
              emitLobbyUpdate(disconnectedRoom);
            }
          }
        }
      }
    });
  });

  return {
    app,
    httpServer,
    io,
    eventStore,
    roomService,
    jwtSecret,
    async listen(port = 3001, host = '0.0.0.0'): Promise<number> {
      return new Promise((resolve) => {
        httpServer.listen(port, host, () => {
          const addr = httpServer.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      });
    },
    async close(): Promise<void> {
      roomService.dispose();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await eventStore.close();
    },
  };
}
