import { createDeceptionServer } from './gateway/socketServer.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATABASE_URL = process.env.DATABASE_URL;

async function main(): Promise<void> {
  const server = await createDeceptionServer({ databaseUrl: DATABASE_URL });
  const boundPort = await server.listen(PORT, HOST);
  console.log(
    `[DECEPTION Server] Listening on http://${HOST}:${boundPort} (dbMode=${server.eventStore.mode})`
  );

  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
