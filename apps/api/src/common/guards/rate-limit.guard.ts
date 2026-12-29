import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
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

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const config = this.reflector.getAllAndOverride<RateLimitConfig>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!config) return true;

    const http = context.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    const now = Date.now();
    if (this.buckets.size > 500) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.resetAt <= now) this.buckets.delete(k);
      }
    }

    const ip = extractClientIp(req);
    const route = req?.route?.path || req?.path || req?.url || 'unknown';
    const key = `${ip}:${req?.method || 'GET'}:${route}`;
    const windowMs = config.windowSeconds * 1000;

    let entry = this.buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, entry);
    }

    entry.count += 1;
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
