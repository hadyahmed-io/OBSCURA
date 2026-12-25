import { buildApp } from './app.js';

async function start() {
  const { app, config, database } = await buildApp();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down OBSCURA API');
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.HOST, port: config.PORT });
  app.log.info(
    { host: config.HOST, port: config.PORT, databaseDriver: database.driver },
    'OBSCURA API listening',
  );
}

start().catch((error) => {
  console.error('[obscura:api] failed to start:', error);
  process.exit(1);
});
