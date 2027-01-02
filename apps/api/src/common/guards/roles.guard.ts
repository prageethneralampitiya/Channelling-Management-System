import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleCode } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { AuthUser } from '../decorators/current-user.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const hasRoleCheck = Boolean(requiredRoles && requiredRoles.length > 0);
    const hasPermCheck = Boolean(requiredPermissions && requiredPermissions.length > 0);

    if (!hasRoleCheck && !hasPermCheck) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (!user) {
      throw new ForbiddenException('Authentication required');
    }
    if (user.roles.includes(RoleCode.SUPER_ADMIN)) {
      return true;
    }

    if (hasRoleCheck) {
      const hasRole = requiredRoles!.some((role) => user.roles.includes(role));
      if (!hasRole) {
        throw new ForbiddenException('Insufficient permissions for this action');
      }
    }

    if (hasPermCheck && !user.roles.includes(RoleCode.CLINIC_OWNER)) {
      const userPerms = user.permissions || [];
      const hasAllPerms = requiredPermissions!.every((perm) => userPerms.includes(perm));
      if (!hasAllPerms) {
        throw new ForbiddenException(
          `Missing required permission(s): ${requiredPermissions!.join(', ')}`,
        );
      }
    }

    return true;
  }
}

