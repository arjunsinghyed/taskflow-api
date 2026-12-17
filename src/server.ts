import { createApp } from './app';
import { RedisCache } from './cache';
import { config } from './config';
import { pool } from './db';
import { logger } from './logger';
import { rateLimit } from './middleware/rateLimit';
import { redis } from './redis';
import { TaskRepository } from './tasks/task.repository';
import { TaskService } from './tasks/task.service';

const check = (probe: () => Promise<unknown>) =>
  probe().then(
    () => 'up' as const,
    () => 'down' as const,
  );

const app = createApp({
  taskService: new TaskService(new TaskRepository(pool), new RedisCache(redis), config.CACHE_TTL_SECONDS),
  rateLimiter: rateLimit(redis, {
    max: config.RATE_LIMIT_MAX,
    windowSeconds: config.RATE_LIMIT_WINDOW_SECONDS,
  }),
  corsOrigin: config.CORS_ORIGIN,
  healthCheck: async () => ({
    postgres: await check(() => pool.query('SELECT 1')),
    redis: await check(() => redis.ping()),
  }),
});

const server = app.listen(config.PORT, () => {
  logger.info(`taskflow-api listening on http://localhost:${config.PORT}`);
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down gracefully');
  server.close(async () => {
    await Promise.allSettled([pool.end(), redis.quit()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
