import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { Cache } from '../src/cache';
import type { TaskStore } from '../src/tasks/task.repository';
import type { Task } from '../src/tasks/task.schema';
import { TaskService } from '../src/tasks/task.service';

class MemoryCache implements Cache {
  store = new Map<string, string>();
  async get(key: string) {
    return this.store.get(key) ?? null;
  }
  async set(key: string, value: string) {
    this.store.set(key, value);
  }
  async del(key: string) {
    this.store.delete(key);
  }
  async incr(key: string) {
    const next = Number(this.store.get(key) ?? 0) + 1;
    this.store.set(key, String(next));
    return next;
  }
}

class BrokenCache implements Cache {
  get = () => Promise.reject(new Error('redis down'));
  set = () => Promise.reject(new Error('redis down'));
  del = () => Promise.reject(new Error('redis down'));
  incr = () => Promise.reject(new Error('redis down'));
}

class MemoryStore implements TaskStore {
  tasks: Task[] = [];
  listCalls = 0;

  async list({ status, limit, offset }: { status?: Task['status']; limit: number; offset: number }) {
    this.listCalls++;
    const filtered = this.tasks.filter((t) => !status || t.status === status);
    return { items: filtered.slice(offset, offset + limit), total: filtered.length, limit, offset };
  }
  async findById(id: string) {
    return this.tasks.find((t) => t.id === id) ?? null;
  }
  async create(input: { title: string; description?: string | null; status: Task['status']; dueDate?: Date | null }) {
    const now = new Date().toISOString();
    const task: Task = {
      id: crypto.randomUUID(),
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      dueDate: input.dueDate?.toISOString() ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.unshift(task);
    return task;
  }
  async update(id: string, input: Partial<Pick<Task, 'title' | 'status'>>) {
    const task = await this.findById(id);
    if (!task) return null;
    Object.assign(task, input, { updatedAt: new Date().toISOString() });
    return task;
  }
  async delete(id: string) {
    const before = this.tasks.length;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    return this.tasks.length < before;
  }
}

describe('Tasks API', () => {
  let store: MemoryStore;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    store = new MemoryStore();
    app = createApp({ taskService: new TaskService(store, new MemoryCache(), 60) });
  });

  it('creates and fetches a task', async () => {
    const created = await request(app).post('/api/tasks').send({ title: 'Write docs' }).expect(201);
    expect(created.body).toMatchObject({ title: 'Write docs', status: 'todo' });
    expect(created.headers.location).toBe(`/api/tasks/${created.body.id}`);

    const fetched = await request(app).get(`/api/tasks/${created.body.id}`).expect(200);
    expect(fetched.body.id).toBe(created.body.id);
  });

  it('serves repeated list requests from cache and invalidates on write', async () => {
    await request(app).post('/api/tasks').send({ title: 'A' });

    await request(app).get('/api/tasks').expect(200);
    await request(app).get('/api/tasks').expect(200);
    expect(store.listCalls).toBe(1);

    await request(app).post('/api/tasks').send({ title: 'B' });
    const res = await request(app).get('/api/tasks').expect(200);
    expect(store.listCalls).toBe(2);
    expect(res.body.total).toBe(2);
  });

  it('evicts a cached task after update', async () => {
    const { body } = await request(app).post('/api/tasks').send({ title: 'Old' });
    await request(app).get(`/api/tasks/${body.id}`);
    await request(app).patch(`/api/tasks/${body.id}`).send({ status: 'done' }).expect(200);

    const res = await request(app).get(`/api/tasks/${body.id}`).expect(200);
    expect(res.body.status).toBe('done');
  });

  it('filters and paginates', async () => {
    for (const title of ['a', 'b', 'c']) await request(app).post('/api/tasks').send({ title });
    await request(app).post('/api/tasks').send({ title: 'd', status: 'done' });

    const res = await request(app).get('/api/tasks?status=todo&limit=2&offset=1').expect(200);
    expect(res.body).toMatchObject({ total: 3, limit: 2, offset: 1 });
    expect(res.body.items).toHaveLength(2);
  });

  it('rejects invalid input', async () => {
    await request(app).post('/api/tasks').send({ title: '' }).expect(400);
    await request(app).post('/api/tasks').send({ title: 'x', status: 'unknown' }).expect(400);
    await request(app).patch(`/api/tasks/${crypto.randomUUID()}`).send({}).expect(400);
    await request(app).get('/api/tasks/not-a-uuid').expect(400);
    await request(app).get('/api/tasks?limit=1000').expect(400);
  });

  it('returns 404 for unknown tasks', async () => {
    const id = crypto.randomUUID();
    await request(app).get(`/api/tasks/${id}`).expect(404);
    await request(app).delete(`/api/tasks/${id}`).expect(404);
  });

  it('keeps working when Redis is down', async () => {
    const resilient = createApp({ taskService: new TaskService(store, new BrokenCache(), 60) });
    await request(resilient).post('/api/tasks').send({ title: 'Still works' }).expect(201);
    const res = await request(resilient).get('/api/tasks').expect(200);
    expect(res.body.total).toBe(1);
  });

  it('reports health status', async () => {
    const degraded = createApp({
      taskService: new TaskService(store, new MemoryCache(), 60),
      healthCheck: async () => ({ postgres: 'up', redis: 'down' }),
    });
    const res = await request(degraded).get('/health').expect(503);
    expect(res.body.status).toBe('degraded');
  });
});
