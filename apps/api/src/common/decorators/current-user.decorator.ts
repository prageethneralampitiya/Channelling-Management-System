import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { extractClientIp, getRequestIp } from '../utils/request-context';

export interface AuthUser {
  userId: string;
  tenantId: string | null;
  email: string;
  fullName: string;
  roles: RoleCode[];
  permissions: string[];
  branchIds: string[];
  doctorId?: string | null;
  twoFaEnabled?: boolean;
  requestedTenantId?: string;
  ipAddress?: string | null;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest();
    const rawHeader = request.headers?.['x-tenant-id'];
    const requestedTenantId =
      typeof rawHeader === 'string' && rawHeader.trim() ? rawHeader.trim() : undefined;
    return {
      ...request.user,
      requestedTenantId,
      ipAddress: getRequestIp() ?? extractClientIp(request),
    };
  },
);

