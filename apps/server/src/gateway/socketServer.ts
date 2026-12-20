import { createServer, type Server as HttpServer } from 'node:http';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { z } from 'zod';
import {
  ChaosPresetSchema,
  ClientEventSchemas,
  type ClientToServerEvents,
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
});

const ReadySchema = z.object({
  isReady: z.boolean(),
});

const PresetUpdateSchema = z.object({
  preset: ChaosPresetSchema,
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

export async function createDeceptionServer(
  options: DeceptionServerOptions = {}
): Promise<DeceptionServerHandle> {
  const jwtSecret = resolveJwtSecret(options.jwtSecret);
  const eventStore = await createEventStore(options.databaseUrl);
  const app = express();
  const httpServer = createServer(app);

  const emitLobbyUpdate = (room: RoomRecord): void => {
    io.to(`room:${room.roomCode}`).emit('lobby:updated', roomService.toPublicLobby(room));
  };

  app.use(
    cors({
      origin: '*',
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '64kb' }));

  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  const rateLimiter = new TokenBucketRateLimiter(
    options.socketRateCapacity ?? 30,
    options.socketRateRefillPerSec ?? 12
  );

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

  const roomService = new RoomService(
    eventStore,
    handleRoomEvents,
    options.tickIntervalMs ?? 250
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
    res.json({
      ok: true,
      dbMode: eventStore.mode,
      activeRooms: roomService.getActiveRoomCount(),
    });
  });

  app.post('/auth/guest', async (req, res) => {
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
      const room = await roomService.createRoom(auth, parsed.data.preset, parsed.data.maxPlayers);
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

  app.post('/rooms/:code/join', (req, res) => {
    const auth = requireGuestAuth(req, res);
    if (!auth) return;
    try {
      const room = roomService.joinRoom(String(req.params.code), auth);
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
        void roomService.syncPersistence(room);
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
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.reactToClue(
          session.userId,
          p.clueId,
          p.reaction,
          p.clientActionId
        )
      );
    });

    socket.on('chat:message', (raw) => {
      const p = guardPacket('chat:message', ClientEventSchemas['chat:message'], raw);
      if (!p) return;
      runEngineAction(p.clientActionId, (room) =>
        room.engine!.sendChatMessage(session.userId, p.text, p.clientActionId)
      );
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

    socket.on('disconnect', () => {
      rateLimiter.delete(socket.id);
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
