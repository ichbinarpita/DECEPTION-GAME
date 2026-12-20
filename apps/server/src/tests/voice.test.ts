import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  ChatMessageSchema,
  MAX_VOICE_CLIP_BASE64_LEN,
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

function connectSocket(baseUrl: string, token: string): Promise<TypedClient> {
  return new Promise((resolve, reject) => {
    const s: TypedClient = createClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

describe('Cinematic 3D Moods & Phone-Mic Voice Chat Zero-Leak Suite', () => {
  let server: DeceptionServerHandle | null = null;
  const openSockets: TypedClient[] = [];

  afterEach(async () => {
    for (const s of openSockets) {
      if (s.connected) s.disconnect();
    }
    openSockets.length = 0;
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('validates chat message mood enum and rejects invalid mood values', () => {
    for (const mood of ['CALM', 'ACCUSE', 'DEFEND', 'SHOCKED', 'SMUG'] as const) {
      const ok = ChatMessageSchema.safeParse({
        clientActionId: `m_${mood}`,
        text: 'Checking power core logs.',
        mood,
      });
      expect(ok.success).toBe(true);
    }

    const bad = ChatMessageSchema.safeParse({
      clientActionId: 'm_bad',
      text: 'Invalid mood test',
      mood: 'SUPER_ANGRY_HACK',
    });
    expect(bad.success).toBe(false);
  });

  it('relays valid voice clips, rejects oversized clips, rate-limits bursts, and isolates Contained players', async () => {
    server = await createDeceptionServer();
    const port = await server.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${port}`;

    // Create 4 guest users and join one room
    const guests: Array<{ token: string; user: { id: string; displayName: string } }> = [];
    for (const name of ['Alpha', 'Bravo', 'Charlie', 'Delta']) {
      const res = await postJson<{ token: string; user: { id: string; displayName: string } }>(
        `${base}/auth/guest`,
        { displayName: name }
      );
      guests.push(res.data);
    }

    const roomRes = await postJson<{ room: PublicLobbySnapshot; reconnectToken: string }>(
      `${base}/rooms`,
      { preset: 'STANDARD' },
      guests[0]!.token
    );
    const code = roomRes.data.room.roomCode;
    for (let i = 1; i < 4; i++) {
      await postJson(`${base}/rooms/${code}/join`, {}, guests[i]!.token);
      await postJson(`${base}/rooms/${code}/ready`, { isReady: true }, guests[i]!.token);
    }
    await postJson(`${base}/rooms/${code}/start`, {}, guests[0]!.token);

    const s0 = await connectSocket(base, guests[0]!.token);
    const s1 = await connectSocket(base, guests[1]!.token);
    const s2 = await connectSocket(base, guests[2]!.token);
    openSockets.push(s0, s1, s2);

    // Wait briefly for socket room joins
    await new Promise((r) => setTimeout(r, 80));

    // 1. Valid voice:state & voice:clip relayed to peers
    const gotState = new Promise<{ playerId: string; speaking: boolean }>((resolve) => {
      s1.once('voice:state', resolve);
    });
    const gotClip = new Promise<{ playerId: string; audioBase64: string }>((resolve) => {
      s1.once('voice:clip', resolve);
    });
    s0.emit('voice:state', { speaking: true, micEnabled: true });
    s0.emit('voice:clip', {
      audioBase64: 'AAAAGGZ0eXBtcDQyAAAAAGlzb21tcDQy',
      mimeType: 'audio/webm',
      durationMs: 1200,
    });
    expect(await gotState).toMatchObject({ playerId: guests[0]!.user.id, speaking: true });
    expect((await gotClip).playerId).toBe(guests[0]!.user.id);

    // 2. Oversized voice clip (> 160KB) rejected with VALIDATION_ERROR
    const oversizeErr = new Promise<{ code: string }>((resolve) => {
      s0.once('match:error', resolve);
    });
    s0.emit('voice:clip', {
      audioBase64: 'A'.repeat(MAX_VOICE_CLIP_BASE64_LEN + 256),
      mimeType: 'audio/webm',
      durationMs: 2000,
    });
    expect((await oversizeErr).code).toBe('VALIDATION_ERROR');

    // 3. Zero-leak Contained isolation: mark p1 Contained and p2 Contained; p0 stays alive
    const roomRec = server.roomService.getRoomByCode(code)!;
    const raw = roomRec.engine!.__unsafeGetStateForTesting();
    raw.players.get(guests[1]!.user.id)!.isContained = true;
    raw.players.get(guests[2]!.user.id)!.isContained = true;

    let aliveReceived = false;
    s0.on('voice:clip', () => {
      aliveReceived = true;
    });
    const ghostReceived = new Promise<{ playerId: string }>((resolve) => {
      s2.once('voice:clip', resolve);
    });
    s1.emit('voice:clip', {
      audioBase64: 'BBBBGGZ0eXBtcDQyAAAAAGlzb21tcDQy',
      mimeType: 'audio/webm',
      durationMs: 900,
    });
    expect((await ghostReceived).playerId).toBe(guests[1]!.user.id);
    await new Promise((r) => setTimeout(r, 80));
    expect(aliveReceived).toBe(false);

    // 4. Burst voice clip spam triggers RATE_LIMITED
    const rateLimited = new Promise<{ code: string }>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Expected RATE_LIMITED')), 1500);
      const handler = (err: { code: string }) => {
        if (err.code === 'RATE_LIMITED') {
          clearTimeout(deadline);
          s0.off('match:error', handler);
          resolve(err);
        }
      };
      s0.on('match:error', handler);
    });
    for (let i = 0; i < 12; i++) {
      s0.emit('voice:clip', {
        audioBase64: 'CCCCGGZ0eXBtcDQyAAAAAGlzb21tcDQy',
        mimeType: 'audio/webm',
        durationMs: 500,
      });
    }
    expect((await rateLimited).code).toBe('RATE_LIMITED');
  });
});
