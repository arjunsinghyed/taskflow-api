import { Router } from 'express';
import type { TaskService } from './task.service';
import {
  createTaskSchema,
  listTasksQuerySchema,
  taskIdSchema,
  updateTaskSchema,
} from './task.schema';

// Express 5 forwards rejected promises to the error handler, so no try/catch wrappers needed.
export function taskRouter(service: TaskService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = listTasksQuerySchema.parse(req.query);
    res.json(await service.list(query));
  });

  router.get('/:id', async (req, res) => {
    const task = await service.get(taskIdSchema.parse(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json(task);
  });

  router.post('/', async (req, res) => {
    const task = await service.create(createTaskSchema.parse(req.body));
    res.status(201).location(`/api/tasks/${task.id}`).json(task);
  });

  router.patch('/:id', async (req, res) => {
    const id = taskIdSchema.parse(req.params.id);
    const task = await service.update(id, updateTaskSchema.parse(req.body));
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json(task);
  });

  router.delete('/:id', async (req, res) => {
    const deleted = await service.remove(taskIdSchema.parse(req.params.id));
    res.status(deleted ? 204 : 404).end();
  });

  return router;
}
