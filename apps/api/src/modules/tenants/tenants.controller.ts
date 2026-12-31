import {
  BadRequestException,
  Body,
  Controller,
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
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import { RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { getRequestIp } from '../../common/utils/request-context';

class CreateTenantDto {
  @IsString()
  name!: string;

  @IsString()
  slug!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  planCode?: string;

  @IsOptional()
  @IsString()
  ownerFullName?: string;

  @IsOptional()
  @IsEmail()
  ownerEmail?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  ownerPassword?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  chitPrintCopies?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  receiptPrintCopies?: number;

  @IsOptional()
  @IsIn(['AUTO_CUT', 'AUTO_DELAY', 'WAIT_CONFIRM'])
  printCopyMode?: 'AUTO_CUT' | 'AUTO_DELAY' | 'WAIT_CONFIRM';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  printCopyDelaySeconds?: number;

  @IsOptional()
  @IsObject()
  printTemplateConfig?: Record<string, any>;
}

class UpdateTenantDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  planCode?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  chitPrintCopies?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  receiptPrintCopies?: number;

  @IsOptional()
  @IsIn(['AUTO_CUT', 'AUTO_DELAY', 'WAIT_CONFIRM'])
  printCopyMode?: 'AUTO_CUT' | 'AUTO_DELAY' | 'WAIT_CONFIRM';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  printCopyDelaySeconds?: number;

  @IsOptional()
  @IsObject()
  printTemplateConfig?: Record<string, any>;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.SUPER_ADMIN)
@Controller('tenants')
export class TenantsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  findAll() {
    return this.prisma.tenant.findMany({
      include: {
        featureEntitlement: {
          select: {
            chitPrintCopies: true,
            receiptPrintCopies: true,
            printCopyMode: true,
            printCopyDelaySeconds: true,
            printTemplateConfig: true,
          },
        },
        _count: {
          select: {
            branches: true,
            users: true,
            doctors: true,
            appointments: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateTenantDto) {
    const normalizedSlug = dto.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');

    if (!normalizedSlug) {
      throw new BadRequestException('A valid clinic slug is required');
    }

    const existingSlug = await this.prisma.tenant.findUnique({ where: { slug: normalizedSlug } });
    if (existingSlug) {
      throw new BadRequestException(`Slug "${normalizedSlug}" is already in use`);
    }

    if (dto.ownerEmail) {
      const normalizedOwnerEmail = dto.ownerEmail.trim().toLowerCase();
      const existingEmail = await this.prisma.user.findUnique({
        where: { email: normalizedOwnerEmail },
      });
      if (existingEmail) {
        throw new BadRequestException(`Owner email "${normalizedOwnerEmail}" is already in use`);
      }
      if (!dto.ownerPassword) {
        throw new BadRequestException('Owner password is required when creating an owner account');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: dto.name.trim(),
          slug: normalizedSlug,
          phone: dto.phone?.trim() || null,
          email: dto.email?.trim().toLowerCase() || null,
          address: dto.address?.trim() || null,
          currency: dto.currency?.trim() || 'LKR',
          timezone: dto.timezone?.trim() || 'Asia/Colombo',
          planCode: dto.planCode?.trim() || 'SINGLE_CLINIC',
        },
      });

      const mainBranch = await tx.branch.create({
        data: {
          tenantId: tenant.id,
          name: `${tenant.name} - Main Branch`,
          code: 'MAIN',
          address: tenant.address,
          phone: tenant.phone,
          email: tenant.email,
          defaultServiceCharge: 500,
          receiptHeader: tenant.name.toUpperCase(),
          receiptFooter: 'Please scan your QR at reception upon arrival. Thank you!',
        },
      });

      if (dto.ownerEmail && dto.ownerPassword) {
        const ownerRole = await tx.role.findUnique({ where: { code: RoleCode.CLINIC_OWNER } });
        const passwordHash = await bcrypt.hash(dto.ownerPassword, 10);
        const ownerUser = await tx.user.create({
          data: {
            tenantId: tenant.id,
            fullName: dto.ownerFullName?.trim() || `${tenant.name} Owner`,
            email: dto.ownerEmail.trim().toLowerCase(),
            mobile: dto.phone?.trim() || null,
            passwordHash,
          },
        });

        if (ownerRole) {
          await tx.userRole.create({
            data: {
              userId: ownerUser.id,
              roleId: ownerRole.id,
              branchId: mainBranch.id,
            },
          });
        }
      }

      await tx.tenantFeatureEntitlement.create({
        data: {
          tenantId: tenant.id,
          chitPrintCopies: dto.chitPrintCopies ?? 1,
          receiptPrintCopies: dto.receiptPrintCopies ?? 1,
          printCopyMode: dto.printCopyMode ?? 'AUTO_CUT',
          printCopyDelaySeconds: dto.printCopyDelaySeconds ?? 4,
          ...(dto.printTemplateConfig !== undefined
            ? { printTemplateConfig: dto.printTemplateConfig }
            : {}),
          updatedById: user.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          actorId: user.userId,
          action: 'TENANT_CREATED',
          entityType: 'Tenant',
          entityId: tenant.id,
          ipAddress: getRequestIp(),
          afterData: { name: tenant.name, slug: tenant.slug, planCode: tenant.planCode },
        },
      });

      return tx.tenant.findUnique({
        where: { id: tenant.id },
        include: {
          featureEntitlement: {
            select: {
              chitPrintCopies: true,
              receiptPrintCopies: true,
              printCopyMode: true,
              printCopyDelaySeconds: true,
            },
          },
          _count: {
            select: { branches: true, users: true, doctors: true, appointments: true },
          },
        },
      });
    });
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateTenantDto,
  ) {
    const existing = await this.prisma.tenant.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Tenant not found');

    return this.prisma.$transaction(async (tx) => {
      if (
        dto.chitPrintCopies !== undefined ||
        dto.receiptPrintCopies !== undefined ||
        dto.printCopyMode !== undefined ||
        dto.printCopyDelaySeconds !== undefined ||
        dto.printTemplateConfig !== undefined
      ) {
        await tx.tenantFeatureEntitlement.upsert({
          where: { tenantId: id },
          create: {
            tenantId: id,
            chitPrintCopies: dto.chitPrintCopies ?? 1,
            receiptPrintCopies: dto.receiptPrintCopies ?? 1,
            printCopyMode: dto.printCopyMode ?? 'AUTO_CUT',
            printCopyDelaySeconds: dto.printCopyDelaySeconds ?? 4,
            ...(dto.printTemplateConfig !== undefined
              ? { printTemplateConfig: dto.printTemplateConfig }
              : {}),
            updatedById: user.userId,
          },
          update: {
            ...(dto.chitPrintCopies !== undefined ? { chitPrintCopies: dto.chitPrintCopies } : {}),
            ...(dto.receiptPrintCopies !== undefined
              ? { receiptPrintCopies: dto.receiptPrintCopies }
              : {}),
            ...(dto.printCopyMode !== undefined ? { printCopyMode: dto.printCopyMode } : {}),
            ...(dto.printCopyDelaySeconds !== undefined
              ? { printCopyDelaySeconds: dto.printCopyDelaySeconds }
              : {}),
            ...(dto.printTemplateConfig !== undefined
              ? { printTemplateConfig: dto.printTemplateConfig }
              : {}),
            updatedById: user.userId,
          },
        });
      }

      const updated = await tx.tenant.update({
        where: { id },
        data: {
          name: dto.name !== undefined ? dto.name.trim() : existing.name,
          phone: dto.phone !== undefined ? dto.phone.trim() || null : existing.phone,
          email: dto.email !== undefined ? dto.email.trim().toLowerCase() || null : existing.email,
          address: dto.address !== undefined ? dto.address.trim() || null : existing.address,
          currency: dto.currency !== undefined ? dto.currency.trim() : existing.currency,
          timezone: dto.timezone !== undefined ? dto.timezone.trim() : existing.timezone,
          planCode: dto.planCode !== undefined ? dto.planCode.trim() : existing.planCode,
          isActive: dto.isActive ?? existing.isActive,
        },
        include: {
          featureEntitlement: {
            select: {
              chitPrintCopies: true,
              receiptPrintCopies: true,
              printCopyMode: true,
              printCopyDelaySeconds: true,
            },
          },
          _count: {
            select: { branches: true, users: true, doctors: true, appointments: true },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: id,
          actorId: user.userId,
          action: 'TENANT_UPDATED',
          entityType: 'Tenant',
          entityId: id,
          ipAddress: getRequestIp(),
          beforeData: { name: existing.name, isActive: existing.isActive, planCode: existing.planCode },
          afterData: { name: updated.name, isActive: updated.isActive, planCode: updated.planCode },
        },
      });

      return updated;
    });
  }
}
