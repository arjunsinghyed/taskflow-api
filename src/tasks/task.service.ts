import type { Cache } from '../cache';
import { logger } from '../logger';
import type { TaskStore } from './task.repository';
import type { CreateTaskInput, ListTasksQuery, Page, Task, UpdateTaskInput } from './task.schema';

const LIST_VERSION_KEY = 'tasks:list:version';
const taskKey = (id: string) => `tasks:item:${id}`;

/**
 * Business logic with a cache-aside strategy:
 *  - single tasks are cached by id and evicted on write
 *  - list pages are namespaced by a version counter; any write bumps the version,
 *    which invalidates every cached page in O(1) without SCAN/KEYS
 * Redis is treated as best-effort: if it is down, requests fall through to PostgreSQL.
 */
export class TaskService {
  constructor(
    private readonly store: TaskStore,
    private readonly cache: Cache,
    private readonly ttlSeconds: number,
  ) {}

  async list(query: ListTasksQuery): Promise<Page<Task>> {
    const version = await this.safe(() => this.cache.get(LIST_VERSION_KEY));
    if (version === undefined) return this.store.list(query);

    const key = `tasks:list:v${version ?? 0}:${query.status ?? 'all'}:${query.limit}:${query.offset}`;
    return this.cached(key, () => this.store.list(query));
  }

  get(id: string): Promise<Task | null> {
    return this.cached(taskKey(id), () => this.store.findById(id));
  }

  async create(input: CreateTaskInput): Promise<Task> {
    const task = await this.store.create(input);
    await this.invalidateLists();
    return task;
  }

  async update(id: string, input: UpdateTaskInput): Promise<Task | null> {
    const task = await this.store.update(id, input);
    if (task) await Promise.all([this.evict(id), this.invalidateLists()]);
    return task;
  }

  async remove(id: string): Promise<boolean> {
    const deleted = await this.store.delete(id);
    if (deleted) await Promise.all([this.evict(id), this.invalidateLists()]);
    return deleted;
  }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = await this.safe(() => this.cache.get(key));
    if (hit) return JSON.parse(hit) as T;

    const value = await load();
    if (value !== null && hit !== undefined) {
      await this.safe(() => this.cache.set(key, JSON.stringify(value), this.ttlSeconds));
    }
    return value;
  }

  private evict(id: string) {
    return this.safe(() => this.cache.del(taskKey(id)));
  }

  private invalidateLists() {
    return this.safe(() => this.cache.incr(LIST_VERSION_KEY));
  }

  /** Runs a cache operation; returns `undefined` when the cache is unavailable. */
  private async safe<T>(op: () => Promise<T>): Promise<T | undefined> {
    try {
      return await op();
    } catch (err) {
      logger.warn({ err }, 'cache unavailable, falling back to database');
      return undefined;
    }
  }
}
