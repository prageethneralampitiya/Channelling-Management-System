import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { extractClientIp } from '../utils/request-context';

export interface RateLimitConfig {
  limit: number;
  windowSeconds: number;
}

export const RATE_LIMIT_KEY = 'rate_limit';

export const RateLimit = (limit: number, windowSeconds: number) =>
  SetMetadata(RATE_LIMIT_KEY, { limit, windowSeconds } satisfies RateLimitConfig);

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private tableReadyPromise: Promise<void> | null = null;
  private pruneCounter = 0;

  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  private ensureTable(): Promise<void> {
    if (!this.prisma) return Promise.resolve();
    if (!this.tableReadyPromise) {
      this.tableReadyPromise = this.prisma
        .$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS rate_limit_buckets (
             bucket_key TEXT PRIMARY KEY,
             hit_count INTEGER NOT NULL,
             reset_at TIMESTAMPTZ NOT NULL
           )`,
        )
        .then(() => undefined)
        .catch(() => {
          this.tableReadyPromise = null;
        });
    }
    return this.tableReadyPromise;
  }

  private async incrementInDb(
    key: string,
    windowSeconds: number,
  ): Promise<{ count: number; resetAt: number } | null> {
    if (!this.prisma) return null;
    try {
      await this.ensureTable();
      const rows = await this.prisma.$queryRawUnsafe<
        Array<{ hit_count: number; reset_at_ms: number }>
      >(
        `INSERT INTO rate_limit_buckets (bucket_key, hit_count, reset_at)
         VALUES ($1, 1, NOW() + ($2::text || ' seconds')::interval)
         ON CONFLICT (bucket_key) DO UPDATE SET
           hit_count = CASE
             WHEN rate_limit_buckets.reset_at <= NOW() THEN 1
             ELSE rate_limit_buckets.hit_count + 1
           END,
           reset_at = CASE
             WHEN rate_limit_buckets.reset_at <= NOW() THEN NOW() + ($2::text || ' seconds')::interval
             ELSE rate_limit_buckets.reset_at
           END
         RETURNING hit_count, (EXTRACT(EPOCH FROM reset_at) * 1000)::double precision AS reset_at_ms`,
        key,
        windowSeconds,
      );

      this.pruneCounter += 1;
      if (this.pruneCounter % 50 === 0) {
        this.prisma
          .$executeRawUnsafe(`DELETE FROM rate_limit_buckets WHERE reset_at < NOW()`)
          .catch(() => {});
      }

      const row = rows?.[0];
      if (!row) return null;
      return {
        count: Number(row.hit_count),
        resetAt: Math.round(Number(row.reset_at_ms)),
      };
    } catch {
      return null;
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const config = this.reflector.getAllAndOverride<RateLimitConfig>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!config) return true;

    const http = context.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    const now = Date.now();
    const ip = extractClientIp(req);
    const route = req?.route?.path || req?.path || req?.url || 'unknown';
    const key = `${ip}:${req?.method || 'GET'}:${route}`;
    const windowMs = config.windowSeconds * 1000;

    let entry = await this.incrementInDb(key, config.windowSeconds);

    // Fallback to local in-memory bucket if DB is unavailable
    if (!entry) {
      if (this.buckets.size > 500) {
        for (const [k, v] of this.buckets.entries()) {
          if (v.resetAt <= now) this.buckets.delete(k);
        }
      }
      let mem = this.buckets.get(key);
      if (!mem || mem.resetAt <= now) {
        mem = { count: 0, resetAt: now + windowMs };
        this.buckets.set(key, mem);
      }
      mem.count += 1;
      entry = mem;
    }

    const remaining = Math.max(0, config.limit - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res?.setHeader?.('X-RateLimit-Limit', String(config.limit));
    res?.setHeader?.('X-RateLimit-Remaining', String(remaining));
    res?.setHeader?.('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > config.limit) {
      res?.setHeader?.('Retry-After', String(retryAfterSec));
      throw new HttpException(
        'Too many requests. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
