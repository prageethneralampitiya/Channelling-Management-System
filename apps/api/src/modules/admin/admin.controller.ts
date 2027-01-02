import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AllocationType, PaymentStatus, QueueStatus, RoleCode } from '@prisma/client';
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
import { toUtcDateOnly } from '../../common/utils/date-utils';

class UpsertSettingDto {
  @IsString()
  key!: string;

  value!: any;
}

class CreatePrinterDto {
  @IsString()
  branchId!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(40)
  paperWidthMm?: number;

  @IsOptional()
  @IsString()
  bridgeUrl?: string;

  @IsOptional()
  @IsString()
  connectionType?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

class UpdatePrinterDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(40)
  paperWidthMm?: number;

  @IsOptional()
  @IsString()
  bridgeUrl?: string;

  @IsOptional()
  @IsString()
  connectionType?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

const FINANCE_ROLES: RoleCode[] = [
  RoleCode.SUPER_ADMIN,
  RoleCode.CLINIC_OWNER,
  RoleCode.BRANCH_MANAGER,
  RoleCode.ACCOUNTANT,
  RoleCode.CASHIER,
];

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.RECEPTIONIST,
    RoleCode.ACCOUNTANT,
    RoleCode.CASHIER,
  )
  @Get('overview')
  async getOverview(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);
    const today = toUtcDateOnly();
    const tomorrow = new Date(today.getTime() + 86_400_000);

    const [
      tenant,
      branchesCount,
      doctorsCount,
      staffCount,
      patientsCount,
      todaySessions,
      todayAppointments,
      todayWaiting,
      todayCompleted,
    ] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          name: true,
          slug: true,
          currency: true,
          timezone: true,
          planCode: true,
          isActive: true,
        },
      }),
      this.prisma.branch.count({
        where: { tenantId, ...(branchFilter ? { id: branchFilter } : {}) },
      }),
      this.prisma.doctor.count({ where: { tenantId } }),
      this.prisma.user.count({ where: { tenantId } }),
      this.prisma.patient.count({ where: { tenantId } }),
      this.prisma.doctorSession.count({
        where: {
          tenantId,
          sessionDate: { gte: today, lt: tomorrow },
          ...(branchFilter ? { branchId: branchFilter } : {}),
        },
      }),
      this.prisma.appointment.count({
        where: {
          tenantId,
          session: { sessionDate: { gte: today, lt: tomorrow } },
          ...(branchFilter ? { branchId: branchFilter } : {}),
        },
      }),
      this.prisma.queueEntry.count({
        where: {
          tenantId,
          status: QueueStatus.WAITING,
          session: { sessionDate: { gte: today, lt: tomorrow } },
          ...(branchFilter ? { branchId: branchFilter } : {}),
        },
      }),
      this.prisma.queueEntry.count({
        where: {
          tenantId,
          status: QueueStatus.COMPLETED,
          session: { sessionDate: { gte: today, lt: tomorrow } },
          ...(branchFilter ? { branchId: branchFilter } : {}),
        },
      }),
    ]);

    let financialSummary: {
      currency: string;
      grossCollections: number;
      doctorFeeCollections: number;
      clinicServiceIncome: number;
      totalDiscounts: number;
      totalRefunds: number;
      netCollections: number;
    } | null = null;

    if (user.roles.some((r) => FINANCE_ROLES.includes(r))) {
      const [allocations, refunds] = await Promise.all([
        this.prisma.paymentAllocation.groupBy({
          by: ['type'],
          where: {
            payment: {
              tenantId,
              status: {
                in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID, PaymentStatus.REFUNDED],
              },
              ...(branchFilter ? { branchId: branchFilter } : {}),
            },
          },
          _sum: { amount: true },
        }),
        this.prisma.refund.aggregate({
          where: {
            tenantId,
            ...(branchFilter ? { payment: { branchId: branchFilter } } : {}),
          },
          _sum: { amount: true },
        }),
      ]);

      const doctorCollections = Number(
        allocations.find((a) => a.type === AllocationType.DOCTOR_FEE)?._sum.amount ?? 0,
      );
      const rawClinicIncome = Number(
        allocations.find((a) => a.type === AllocationType.CLINIC_SERVICE_CHARGE)?._sum.amount ?? 0,
      );
      const totalDiscounts = Number(
        allocations.find((a) => a.type === AllocationType.DISCOUNT)?._sum.amount ?? 0,
      );
      const grossCollections = Math.max(0, doctorCollections + rawClinicIncome - totalDiscounts);
      const clinicIncome = Math.max(0, rawClinicIncome - totalDiscounts);
      const totalRefunds = Number(refunds._sum.amount ?? 0);

      financialSummary = {
        currency: tenant?.currency || 'LKR',
        grossCollections,
        doctorFeeCollections: doctorCollections,
        clinicServiceIncome: clinicIncome,
        totalDiscounts,
        totalRefunds,
        netCollections: grossCollections - totalRefunds,
      };
    }

    let platformStats: { tenantsCount: number; activeTenantsCount: number } | null = null;
    if (user.roles.includes(RoleCode.SUPER_ADMIN)) {
      const [tenantsCount, activeTenantsCount] = await Promise.all([
        this.prisma.tenant.count(),
        this.prisma.tenant.count({ where: { isActive: true } }),
      ]);
      platformStats = { tenantsCount, activeTenantsCount };
    }

    return {
      tenant,
      counts: {
        branches: branchesCount,
        doctors: doctorsCount,
        staff: staffCount,
        patients: patientsCount,
        todaySessions,
        todayAppointments,
        todayWaiting,
        todayCompleted,
      },
      financialSummary,
      platformStats,
    };
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.ACCOUNTANT)
  @RequirePermissions('reports.view')
  @Get('audit-logs')
  async getAuditLogs(
    @CurrentUser() user: AuthUser,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('limit') limit?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const take = Math.min(Math.max(Number(limit) || 50, 1), 100);

    return this.prisma.auditLog.findMany({
      where: {
        tenantId,
        ...(action?.trim() ? { action: { contains: action.trim(), mode: 'insensitive' } } : {}),
        ...(entityType?.trim()
          ? { entityType: { equals: entityType.trim(), mode: 'insensitive' } }
          : {}),
      },
      include: {
        actor: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Get('settings')
  async getSettings(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const rows = await this.prisma.clinicSetting.findMany({
      where: { tenantId },
      orderBy: { key: 'asc' },
    });
    // Never expose raw third-party API secrets (e.g. SMS gateway apiKey) through generic settings
    return rows.map((row) => {
      if (row.key === 'sms.gateway_config' && row.value && typeof row.value === 'object') {
        const val = row.value as Record<string, any>;
        return {
          ...row,
          value: {
            ...val,
            apiKey: val.apiKey ? '••••••••' : '',
          },
        };
      }
      return row;
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Put('settings')
  async upsertSetting(@CurrentUser() user: AuthUser, @Body() dto: UpsertSettingDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const key = dto.key.trim();

    if (key === 'sms.gateway_config') {
      throw new BadRequestException('SMS gateway settings must be updated via /sms/config');
    }

    const setting = await this.prisma.clinicSetting.upsert({
      where: { tenantId_key: { tenantId, key } },
      update: { value: dto.value ?? '' },
      create: { tenantId, key, value: dto.value ?? '' },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.userId,
        action: 'SETTING_UPDATED',
        entityType: 'ClinicSetting',
        entityId: setting.id,
        ipAddress: getRequestIp(),
        afterData: { key, value: dto.value ?? '' },
      },
    });

    return setting;
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Get('printers')
  async getPrinters(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);

    return this.prisma.printerSetting.findMany({
      where: {
        tenantId,
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Post('printers')
  async createPrinter(@CurrentUser() user: AuthUser, @Body() dto: CreatePrinterDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    assertBranchAccess(user, dto.branchId);

    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenantId },
      select: { id: true },
    });
    if (!branch) throw new NotFoundException('Branch not found in this tenant');

    return this.prisma.printerSetting.create({
      data: {
        tenantId,
        branchId: dto.branchId,
        name: dto.name.trim(),
        paperWidthMm: dto.paperWidthMm ?? 80,
        bridgeUrl: dto.bridgeUrl?.trim() || 'http://localhost:9100',
        connectionType: dto.connectionType?.trim() || 'USB_ESC_POS',
        isDefault: dto.isDefault ?? true,
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
      },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Patch('printers/:id')
  async updatePrinter(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdatePrinterDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.printerSetting.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Printer setting not found');
    assertBranchAccess(user, existing.branchId);

    return this.prisma.printerSetting.update({
      where: { id },
      data: {
        name: dto.name !== undefined ? dto.name.trim() : existing.name,
        paperWidthMm: dto.paperWidthMm ?? existing.paperWidthMm,
        bridgeUrl: dto.bridgeUrl !== undefined ? dto.bridgeUrl.trim() : existing.bridgeUrl,
        connectionType:
          dto.connectionType !== undefined ? dto.connectionType.trim() : existing.connectionType,
        isDefault: dto.isDefault ?? existing.isDefault,
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
      },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Delete('printers/:id')
  async deletePrinter(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.printerSetting.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Printer setting not found');
    assertBranchAccess(user, existing.branchId);

    await this.prisma.printerSetting.delete({ where: { id } });
    return { deleted: true, id };
  }
}
