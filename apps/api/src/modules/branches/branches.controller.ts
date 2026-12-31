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
import { IsBoolean, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { getRequestIp } from '../../common/utils/request-context';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import {
  assertBranchAccess,
  getBranchFilter,
  resolveTenantId,
} from '../../common/utils/tenant-scope';

class CreateBranchDto {
  @IsString()
  name!: string;

  @IsString()
  code!: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultServiceCharge?: number;

  @IsOptional()
  @IsString()
  receiptHeader?: string;

  @IsOptional()
  @IsString()
  receiptFooter?: string;
}

class UpdateBranchDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultServiceCharge?: number;

  @IsOptional()
  @IsString()
  receiptHeader?: string;

  @IsOptional()
  @IsString()
  receiptFooter?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('branches')
export class BranchesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async findAll(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);
    return this.prisma.branch.findMany({
      where: {
        tenantId,
        ...(branchFilter ? { id: branchFilter } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER)
  @RequirePermissions('branches.manage')
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateBranchDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const isSuperAdmin = user.roles.includes(RoleCode.SUPER_ADMIN);

    if (!isSuperAdmin) {
      const [tenant, branchCount] = await Promise.all([
        this.prisma.tenant.findUnique({
          where: { id: tenantId },
          select: { planCode: true },
        }),
        this.prisma.branch.count({ where: { tenantId } }),
      ]);

      if ((tenant?.planCode || 'SINGLE_CLINIC') === 'SINGLE_CLINIC' && branchCount >= 1) {
        throw new ForbiddenException(
          'Your clinic is on a Single Clinic plan. Contact Platform Support (Super Admin) to upgrade to Multi-Branch.',
        );
      }
    }

    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.branch.findFirst({
      where: { tenantId, code },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException(`Branch code "${code}" already exists`);
    }

    return this.prisma.branch.create({
      data: {
        tenantId,
        name: dto.name.trim(),
        code,
        address: dto.address?.trim() || null,
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        defaultServiceCharge: dto.defaultServiceCharge ?? 500,
        receiptHeader: dto.receiptHeader?.trim() || null,
        receiptFooter: dto.receiptFooter?.trim() || null,
      },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @RequirePermissions('branches.manage')
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.branch.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Branch not found');
    assertBranchAccess(user, id);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.branch.update({
        where: { id },
        data: {
          name: dto.name !== undefined ? dto.name.trim() : existing.name,
          address: dto.address !== undefined ? dto.address.trim() || null : existing.address,
          phone: dto.phone !== undefined ? dto.phone.trim() || null : existing.phone,
          email: dto.email !== undefined ? dto.email.trim() || null : existing.email,
          defaultServiceCharge: dto.defaultServiceCharge ?? existing.defaultServiceCharge,
          receiptHeader:
            dto.receiptHeader !== undefined
              ? dto.receiptHeader.trim() || null
              : existing.receiptHeader,
          receiptFooter:
            dto.receiptFooter !== undefined
              ? dto.receiptFooter.trim() || null
              : existing.receiptFooter,
          isActive: dto.isActive ?? existing.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'BRANCH_UPDATED',
          entityType: 'Branch',
          entityId: id,
          ipAddress: getRequestIp(),
          beforeData: { name: existing.name, defaultServiceCharge: existing.defaultServiceCharge },
          afterData: { name: updated.name, defaultServiceCharge: updated.defaultServiceCharge },
        },
      });

      return updated;
    });
  }
}

