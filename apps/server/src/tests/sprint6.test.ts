import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  AvatarColorSchema,
  AvatarIdSchema,
  ChatEmoteSchema,
  type ClientToServerEvents,
  type PublicLobbySnapshot,
  type ServerToClientEvents,
} from '@deception/shared';
import {
  createDeceptionServer,
  type DeceptionServerHandle,
} from '../gateway/socketServer.js';

type TypedClient = Socket<ServerToClientEvents, ClientToServerEvents>;

async function postJson<T>(
  url: string,
  body: unknown,
  token?: string
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

describe('DECEPTION Sprint 6 — Avatars, Emotes, Typing, Ticker & Reactive AI', () => {
  let server: DeceptionServerHandle | null = null;
  const openClients: TypedClient[] = [];

  afterEach(async () => {
    for (const c of openClients) {
      if (c.connected) c.disconnect();
    }
    openClients.length = 0;
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('validates avatar & emote Zod schemas strictly', () => {
    expect(AvatarIdSchema.safeParse('GHOST').success).toBe(true);
    expect(AvatarIdSchema.safeParse('INVALID').success).toBe(false);
    expect(AvatarColorSchema.safeParse('#22D3EE').success).toBe(true);
    expect(AvatarColorSchema.safeParse('red').success).toBe(false);
    expect(ChatEmoteSchema.safeParse({ clientActionId: 'e1', emote: 'SUS' }).success).toBe(true);
    expect(ChatEmoteSchema.safeParse({ clientActionId: 'e2', emote: 'DANCE' }).success).toBe(false);
  });

  it('updates lobby avatar, broadcasts Zod-validated chat:emote, rejects invalid emote, and triggers reactive AI defense', async () => {
    server = await createDeceptionServer({ tickIntervalMs: 100 });
    const port = await server.listen(0, '127.0.0.1');
    const baseUrl = `http://127.0.0.1:${port}`;

    const guest = await postJson<{ user: { id: string }; token: string }>(
      `${baseUrl}/auth/guest`,
      { displayName: 'VibeTester' }
    );
    const created = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms`,
      { preset: 'STANDARD', avatarId: 'NOVA', avatarColor: '#A78BFA' },
      guest.data.token
    );
    expect(created.status).toBe(201);
    const code = created.data.room.roomCode;
    expect(created.data.room.players[0]?.avatarId).toBe('NOVA');
    expect(created.data.room.players[0]?.avatarColor).toBe('#A78BFA');

    // Update avatar via POST /rooms/:code/avatar
    const avRes = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${code}/avatar`,
      { avatarId: 'GHOST', avatarColor: '#F43F5E' },
      guest.data.token
    );
    expect(avRes.status).toBe(200);
    expect(avRes.data.room.players[0]?.avatarId).toBe('GHOST');
    expect(avRes.data.room.players[0]?.avatarColor).toBe('#F43F5E');

    // Fill with 3 AI bots (each auto-assigned an avatar!)
    const filled = await postJson<{ room: PublicLobbySnapshot }>(
      `${baseUrl}/rooms/${code}/bots`,
      { action: 'fill', targetCount: 4 },
      guest.data.token
    );
    expect(filled.data.room.players).toHaveLength(4);
    for (const p of filled.data.room.players) {
      expect(p.avatarId).toBeDefined();
      expect(p.avatarColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }

    const socket: TypedClient = createClient(baseUrl, {
      auth: { token: guest.data.token },
      transports: ['websocket'],
    });
    openClients.push(socket);
    await new Promise<void>((r) => (socket.connected ? r() : socket.once('connect', () => r())));

    // Valid emote broadcasts back cleanly
    const emoteGot = new Promise<{ emote: string; color?: string }>((resolve) => {
      socket.once('chat:emote_received', resolve);
    });
    socket.emit('chat:emote', { clientActionId: 'em_ok_1', emote: 'SUS' });
    const em = await emoteGot;
    expect(em.emote).toBe('SUS');
    expect(em.color).toBe('#F43F5E');

    // Invalid emote rejected via Zod
    const errGot = new Promise<{ code: string }>((resolve) => {
      socket.once('match:error', resolve);
    });
    (socket as unknown as Socket).emit('chat:emote', {
      clientActionId: 'em_bad_1',
      emote: 'NOT_AN_EMOTE',
    });
    expect((await errGot).code).toBe('VALIDATION_ERROR');

    // Start match, flush bots into Discussion, challenge a bot's pinned clue -> reactive defense!
    await postJson(`${baseUrl}/rooms/${code}/start`, {}, guest.data.token);
    const room = server.roomService.getRoomByCode(code)!;
    const engine = room.engine!;
    while (engine.getPhase() !== 'DISCUSSION') {
      engine.advanceTime(5_000);
    }
    server.roomService.liveBotManager.flushDiscussionActions(
      room.matchId!,
      engine,
      'SHARP',
      engine.getNowMs()
    );
    const botPinned = engine
      .getSnapshotForPlayer(guest.data.user.id)
      .pinnedClues.find((c) => c.provenance.sharedBy !== guest.data.user.id);
    expect(botPinned).toBeDefined();

    const chatPromise = new Promise<{ senderId: string; text: string }>((resolve) => {
      const h = (msg: { senderId: string; text: string }) => {
        if (msg.senderId === botPinned!.provenance.sharedBy) {
          socket.off('chat:broadcast', h);
          resolve(msg);
        }
      };
      socket.on('chat:broadcast', h);
    });

    socket.emit('clue:react', {
      clientActionId: 'challenge_bot_1',
      clueId: botPinned!.clueId,
      reaction: 'DOUBT',
    });

    const defenseMsg = await chatPromise;
    expect(defenseMsg.text.length).toBeGreaterThan(10);
  });
});
