import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import {
  assertBranchAccess,
  getBranchFilter,
  resolveTenantId,
} from '../../common/utils/tenant-scope';
import { getRequestIp } from '../../common/utils/request-context';

class CreateUserDto {
  @IsString()
  fullName!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsEnum(RoleCode)
  roleCode!: RoleCode;

  @IsOptional()
  @IsString()
  branchId?: string;
}

class UpdateUserDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsEnum(RoleCode)
  roleCode?: RoleCode;

  @IsOptional()
  @IsString()
  branchId?: string | null;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Get('roles')
  listRoles() {
    return this.prisma.role.findMany({
      select: { id: true, code: true, name: true, description: true },
      orderBy: { code: 'asc' },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Get()
  async findAll(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);

    return this.prisma.user.findMany({
      where: {
        tenantId,
        ...(branchFilter
          ? { userRoles: { some: { branchId: branchFilter } } }
          : {}),
      },
      select: {
        id: true,
        tenantId: true,
        fullName: true,
        email: true,
        mobile: true,
        isActive: true,
        twoFaEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        userRoles: {
          include: {
            role: { select: { id: true, code: true, name: true } },
            branch: { select: { id: true, name: true, code: true } },
          },
        },
        doctorProfile: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateUserDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const isSuperAdmin = user.roles.includes(RoleCode.SUPER_ADMIN);
    const isOwner = user.roles.includes(RoleCode.CLINIC_OWNER);

    if (dto.roleCode === RoleCode.SUPER_ADMIN && !isSuperAdmin) {
      throw new ForbiddenException('Only Super Admin can create Super Admin users');
    }
    if (dto.roleCode === RoleCode.PHARMACIST) {
      if (!isSuperAdmin) {
        throw new ForbiddenException(
          'Pharmacist is an optional module role — only Platform Super Admin can add Pharmacist accounts',
        );
      }
      const ent = await this.prisma.tenantFeatureEntitlement.findUnique({
        where: { tenantId },
      });
      if (!ent?.pharmacyEnabled) {
        throw new BadRequestException(
          'Enable the Pharmacy module for this clinic first before adding a Pharmacist account',
        );
      }
    }
    if (dto.roleCode === RoleCode.CLINIC_OWNER && !isSuperAdmin && !isOwner) {
      throw new ForbiddenException('Branch Managers cannot create Clinic Owner users');
    }

    if (dto.branchId) {
      assertBranchAccess(user, dto.branchId);
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId },
        select: { id: true },
      });
      if (!branch) throw new NotFoundException('Branch not found in this tenant');
    }

    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      throw new BadRequestException(`Email ${normalizedEmail} is already in use`);
    }

    const role = await this.prisma.role.upsert({
      where: { code: dto.roleCode },
      update: {},
      create: {
        code: dto.roleCode,
        name:
          dto.roleCode === RoleCode.PHARMACIST
            ? 'Pharmacist'
            : dto.roleCode.replace(/_/g, ' '),
        description:
          dto.roleCode === RoleCode.PHARMACIST
            ? 'Pharmacy billing, dispensing, receipts, and pharmacy reports'
            : undefined,
      },
    });

    const passwordHash = await bcrypt.hash(dto.password, 10);

    return this.prisma.$transaction(async (tx) => {
      const targetTenantId = dto.roleCode === RoleCode.SUPER_ADMIN ? null : tenantId;
      const created = await tx.user.create({
        data: {
          tenantId: targetTenantId,
          fullName: dto.fullName.trim(),
          email: normalizedEmail,
          mobile: dto.mobile?.trim() || null,
          passwordHash,
        },
      });

      await tx.userRole.create({
        data: {
          userId: created.id,
          roleId: role.id,
          branchId: targetTenantId ? dto.branchId ?? null : null,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'USER_CREATED',
          entityType: 'User',
          entityId: created.id,
          ipAddress: getRequestIp(),
          afterData: {
            email: created.email,
            roleCode: dto.roleCode,
            branchId: dto.branchId ?? null,
          },
        },
      });

      return tx.user.findUnique({
        where: { id: created.id },
        select: {
          id: true,
          tenantId: true,
          fullName: true,
          email: true,
          mobile: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          userRoles: {
            include: {
              role: { select: { id: true, code: true, name: true } },
              branch: { select: { id: true, name: true, code: true } },
            },
          },
        },
      });
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const isSuperAdmin = user.roles.includes(RoleCode.SUPER_ADMIN);
    const isOwner = user.roles.includes(RoleCode.CLINIC_OWNER);

    const existing = await this.prisma.user.findFirst({
      where: { id, tenantId },
      include: { userRoles: { include: { role: true } } },
    });
    if (!existing) throw new NotFoundException('User not found');

    if (dto.roleCode === RoleCode.SUPER_ADMIN && !isSuperAdmin) {
      throw new ForbiddenException('Only Super Admin can assign Super Admin role');
    }
    if (dto.roleCode === RoleCode.CLINIC_OWNER && !isSuperAdmin && !isOwner) {
      throw new ForbiddenException('Branch Managers cannot assign Clinic Owner role');
    }

    if (dto.branchId) {
      assertBranchAccess(user, dto.branchId);
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId },
        select: { id: true },
      });
      if (!branch) throw new NotFoundException('Branch not found in this tenant');
    }

    return this.prisma.$transaction(async (tx) => {
      const updateData: any = {};
      if (dto.fullName !== undefined) updateData.fullName = dto.fullName.trim();
      if (dto.mobile !== undefined) updateData.mobile = dto.mobile.trim() || null;
      if (dto.isActive !== undefined) updateData.isActive = dto.isActive;
      if (dto.email !== undefined) {
        const normalizedEmail = dto.email.trim().toLowerCase();
        if (normalizedEmail !== existing.email) {
          const taken = await tx.user.findUnique({ where: { email: normalizedEmail } });
          if (taken && taken.id !== id) {
            throw new BadRequestException(`Email ${normalizedEmail} is already in use`);
          }
          updateData.email = normalizedEmail;
        }
      }
      if (dto.password) {
        updateData.passwordHash = await bcrypt.hash(dto.password, 10);
      }

      if (Object.keys(updateData).length > 0) {
        await tx.user.update({ where: { id }, data: updateData });
      }

      if (dto.roleCode) {
        const role = await tx.role.findUnique({ where: { code: dto.roleCode } });
        if (!role) throw new BadRequestException(`Role ${dto.roleCode} not found`);
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.create({
          data: {
            userId: id,
            roleId: role.id,
            branchId:
              dto.branchId !== undefined
                ? dto.branchId || null
                : existing.userRoles[0]?.branchId ?? null,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'USER_UPDATED',
          entityType: 'User',
          entityId: id,
          ipAddress: getRequestIp(),
          afterData: {
            fullName: dto.fullName ?? existing.fullName,
            isActive: dto.isActive ?? existing.isActive,
            roleCode: dto.roleCode ?? existing.userRoles[0]?.role.code,
            passwordChanged: Boolean(dto.password),
          },
        },
      });

      return tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          tenantId: true,
          fullName: true,
          email: true,
          mobile: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          userRoles: {
            include: {
              role: { select: { id: true, code: true, name: true } },
              branch: { select: { id: true, name: true, code: true } },
            },
          },
        },
      });
    });
  }
}
