import { AsyncLocalStorage } from 'async_hooks';

export interface RequestContext {
  ipAddress: string;
}

export const requestContextStorage = new AsyncLocalStorage<RequestContext>();

export function extractClientIp(req: any): string {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const raw =
    (typeof forwarded === 'string' && forwarded.split(',')[0]?.trim()) ||
    req?.ip ||
    req?.socket?.remoteAddress ||
    '';
  return String(raw).replace(/^::ffff:/, '').trim() || 'unknown';
}

export function getRequestIp(): string | null {
  return requestContextStorage.getStore()?.ipAddress ?? null;
}

export function requestContextMiddleware(req: any, _res: any, next: () => void) {
  requestContextStorage.run({ ipAddress: extractClientIp(req) }, next);
}
