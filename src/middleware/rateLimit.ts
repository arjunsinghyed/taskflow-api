import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { logger } from '../logger';

interface RateLimitOptions {
  max: number;
  windowSeconds: number;
}

/**
 * Fixed-window rate limiter backed by Redis (INCR + EXPIRE in one MULTI),
 * so limits hold across every API instance behind a load balancer.
 * Fails open: if Redis is unreachable, traffic is allowed through.
 */
export function rateLimit(redis: Redis, { max, windowSeconds }: RateLimitOptions): RequestHandler {
  return async (req, res, next) => {
    const window = Math.floor(Date.now() / 1000 / windowSeconds);
    const key = `ratelimit:${req.ip}:${window}`;

    try {
      const results = await redis.multi().incr(key).expire(key, windowSeconds).exec();
      const count = Number(results?.[0]?.[1] ?? 0);

      res.setHeader('X-RateLimit-Limit', max);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, max - count));

      if (count > max) {
        res.setHeader('Retry-After', windowSeconds);
        res.status(429).json({ error: 'Too many requests' });
        return;
      }
    } catch (err) {
      logger.warn({ err }, 'rate limiter unavailable, allowing request');
    }
    next();
  };
}
