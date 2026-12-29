import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RoleCode } from '@prisma/client';

export interface AuthUser {
  userId: string;
  tenantId: string | null;
  email: string;
  fullName: string;
  roles: RoleCode[];
  branchIds: string[];
  doctorId?: string | null;
  requestedTenantId?: string;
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
    };
  },
);

