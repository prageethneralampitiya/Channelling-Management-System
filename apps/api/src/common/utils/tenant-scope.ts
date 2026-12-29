import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../decorators/current-user.decorator';

const TENANT_WIDE_ROLES: RoleCode[] = [
  RoleCode.SUPER_ADMIN,
  RoleCode.CLINIC_OWNER,
  RoleCode.ACCOUNTANT,
];

const SESSION_OVERRIDE_ROLES: RoleCode[] = [
  RoleCode.SUPER_ADMIN,
  RoleCode.CLINIC_OWNER,
  RoleCode.BRANCH_MANAGER,
  RoleCode.RECEPTIONIST,
];

export async function resolveTenantId(
  user: AuthUser,
  prisma: PrismaService,
  requestedTenantId?: string,
): Promise<string> {
  if (user.tenantId) {
    return user.tenantId;
  }

  if (user.roles.includes(RoleCode.SUPER_ADMIN)) {
    const targetTenantId = requestedTenantId ?? user.requestedTenantId;
    if (targetTenantId) {
      const tenant = await prisma.tenant.findUnique({
        where: { id: targetTenantId },
        select: { id: true },
      });
      if (!tenant) {
        throw new NotFoundException('Requested tenant not found');
      }
      return tenant.id;
    }

    const tenant = await prisma.tenant.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!tenant) {
      throw new ForbiddenException('No active tenant found');
    }
    return tenant.id;
  }

  throw new ForbiddenException('Tenant scope required');
}

export function assertBranchAccess(user: AuthUser, branchId: string): void {
  if (
    user.roles.some((role) => TENANT_WIDE_ROLES.includes(role)) ||
    user.branchIds.length === 0
  ) {
    return;
  }

  if (!user.branchIds.includes(branchId)) {
    throw new ForbiddenException('You do not have access to this branch');
  }
}

export function assertDoctorSessionAccess(user: AuthUser, sessionDoctorId: string): void {
  const isDoctorOnly =
    user.roles.includes(RoleCode.DOCTOR) &&
    !user.roles.some((role) => SESSION_OVERRIDE_ROLES.includes(role));

  if (isDoctorOnly && user.doctorId !== sessionDoctorId) {
    throw new ForbiddenException('You can only access or manage your own sessions');
  }
}

export function getBranchFilter(user: AuthUser): { in: string[] } | undefined {
  if (
    user.roles.some((role) => TENANT_WIDE_ROLES.includes(role)) ||
    user.branchIds.length === 0
  ) {
    return undefined;
  }

  return { in: user.branchIds };
}
