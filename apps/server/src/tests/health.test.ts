import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDeceptionServer, type DeceptionServerHandle } from '../gateway/socketServer.js';

describe('Sprint 12 — Production Health Endpoint & Cloud Readiness', () => {
  let server: DeceptionServerHandle;
  let baseUrl: string;

  beforeAll(async () => {
    server = await createDeceptionServer({ jwtSecret: 'health_test_secret_123456' });
    const port = await server.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await server.close();
  });

  it('returns 200 and { status: "ok", uptimeSec, dbMode } from GET /health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      ok: boolean;
      uptimeSec: number;
      dbMode: string;
      activeRooms: number;
    };
    expect(body.status).toBe('ok');
    expect(body.ok).toBe(true);
    expect(body.dbMode).toBe('memory');
    expect(typeof body.uptimeSec).toBe('number');
    expect(body.uptimeSec).toBeGreaterThanOrEqual(0);
    expect(typeof body.activeRooms).toBe('number');
  });
});
