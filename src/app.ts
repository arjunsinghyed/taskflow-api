import cors from 'cors';
import express, { type RequestHandler } from 'express';
import helmet from 'helmet';
import { errorHandler } from './middleware/errorHandler';
import { taskRouter } from './tasks/task.routes';
import type { TaskService } from './tasks/task.service';

export interface AppDependencies {
  taskService: TaskService;
  rateLimiter?: RequestHandler;
  healthCheck?: () => Promise<Record<string, 'up' | 'down'>>;
  corsOrigin?: string;
}

export function createApp({ taskService, rateLimiter, healthCheck, corsOrigin }: AppDependencies) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: corsOrigin }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (_req, res) => {
    const checks = healthCheck ? await healthCheck() : {};
    const healthy = Object.values(checks).every((status) => status === 'up');
    res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', checks });
  });

  if (rateLimiter) app.use('/api', rateLimiter);
  app.use('/api/tasks', taskRouter(taskService));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use(errorHandler);

  return app;
}
