import type { Redis } from 'ioredis';

/** Minimal cache contract so services stay testable without a live Redis. */
export interface Cache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string): Promise<number>;
}

export class RedisCache implements Cache {
  constructor(private readonly client: Redis) {}

  get(key: string) {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number) {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async del(key: string) {
    await this.client.del(key);
  }

  incr(key: string) {
    return this.client.incr(key);
  }
}
