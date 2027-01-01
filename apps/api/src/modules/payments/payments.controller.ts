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
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import {
  AllocationType,
  AppointmentStatus,
  PaymentMethod,
  PaymentStatus,
  QueueStatus,
  RoleCode,
} from '@prisma/client';
import { allocatePaymentSplit } from './online-payments.controller';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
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

class RecordPaymentDto {
  @IsString()
  appointmentId!: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsOptional()
  @IsNumber()
  @Min(1)
  amount?: number;

  @IsOptional()
  @IsBoolean()
  checkIn?: boolean;
}

class RefundPaymentDto {
  @IsString()
  paymentId!: string;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsString()
  reason!: string;
}

class CreateDailyClosingDto {
  @IsString()
  branchId!: string;

  @IsString()
  date!: string;
}

class CreateSettlementDto {
  @IsString()
  doctorId!: string;

  @IsString()
  periodStart!: string;

  @IsString()
  periodEnd!: string;

  @IsNumber()
  @Min(0)
  grossAmount!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  deductions?: number;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  markPaid?: boolean;
}

class PaySettlementDto {
  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

function buildDayRange(from?: string, to?: string): { gte?: Date; lt?: Date } | undefined {
  const range: { gte?: Date; lt?: Date } = {};
  if (from?.trim()) {
    range.gte = toUtcDateOnly(from);
  }
  if (to?.trim()) {
    const endDate = toUtcDateOnly(to);
    range.lt = new Date(endDate.getTime() + 86_400_000);
  }
  return Object.keys(range).length > 0 ? range : undefined;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
  ) {}

  private buildPaymentWhere(
    tenantId: string,
    user: AuthUser,
    filters: {
      from?: string;
      to?: string;
      branchId?: string;
      doctorId?: string;
      method?: PaymentMethod;
      status?: PaymentStatus;
    },
  ) {
    const branchFilter = getBranchFilter(user);
    if (filters.branchId?.trim()) {
      assertBranchAccess(user, filters.branchId.trim());
    }
    const paidAtRange = buildDayRange(filters.from, filters.to);

    return {
      tenantId,
      ...(filters.branchId?.trim()
        ? { branchId: filters.branchId.trim() }
        : branchFilter
          ? { branchId: branchFilter }
          : {}),
      ...(paidAtRange ? { paidAt: paidAtRange } : {}),
      ...(filters.method ? { method: filters.method } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.doctorId?.trim()
        ? { appointment: { session: { doctorId: filters.doctorId.trim() } } }
        : {}),
    };
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.ACCOUNTANT, RoleCode.CASHIER)
  @Get('summary')
  async getFinancialSummary(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const paymentWhere = {
      ...this.buildPaymentWhere(tenantId, user, { from, to, branchId, doctorId }),
      status: {
        in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID, PaymentStatus.REFUNDED],
      },
    };

    const [allocations, refunds, methodGroups] = await Promise.all([
      this.prisma.paymentAllocation.groupBy({
        by: ['type'],
        where: { payment: paymentWhere },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: {
          tenantId,
          payment: paymentWhere,
        },
        _sum: { amount: true },
      }),
      this.prisma.payment.groupBy({
        by: ['method'],
        where: paymentWhere,
        _sum: { amount: true },
        _count: { _all: true },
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

    const byMethod: Record<PaymentMethod, { amount: number; count: number }> = {
      CASH: { amount: 0, count: 0 },
      CARD: { amount: 0, count: 0 },
      BANK_TRANSFER: { amount: 0, count: 0 },
      ONLINE_GATEWAY: { amount: 0, count: 0 },
    };
    for (const g of methodGroups) {
      byMethod[g.method] = {
        amount: Number(g._sum.amount ?? 0),
        count: g._count._all,
      };
    }

    return {
      currency: 'LKR',
      grossCollections,
      doctorFeeCollections: doctorCollections,
      clinicServiceIncome: clinicIncome,
      totalDiscounts,
      totalRefunds,
      netCollections: grossCollections - totalRefunds,
      byMethod,
    };
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.ACCOUNTANT, RoleCode.CASHIER)
  @Get()
  async listPayments(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
    @Query('method') method?: PaymentMethod,
    @Query('status') status?: PaymentStatus,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const where = this.buildPaymentWhere(tenantId, user, {
      from,
      to,
      branchId,
      doctorId,
      method,
      status,
    });

    return this.prisma.payment.findMany({
      where,
      include: {
        branch: { select: { id: true, name: true, code: true } },
        appointment: {
          select: {
            id: true,
            channelChitNumber: true,
            patient: { select: { id: true, fullName: true, mobile: true, patientCode: true } },
            session: {
              select: {
                id: true,
                label: true,
                sessionDate: true,
                doctor: { select: { id: true, fullName: true } },
              },
            },
          },
        },
        allocations: true,
        refunds: true,
      },
      orderBy: { paidAt: 'desc' },
      take: 100,
    });
  }

  // ============================================================================
  // DAILY CASHIER CLOSINGS
  // ============================================================================

  private async computeDailyTotals(tenantId: string, branchId: string, dateStr?: string) {
    const closingDate = toUtcDateOnly(dateStr);
    const nextDay = new Date(closingDate.getTime() + 86_400_000);

    const paymentWhere = {
      tenantId,
      branchId,
      paidAt: { gte: closingDate, lt: nextDay },
      status: {
        in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID, PaymentStatus.REFUNDED],
      },
    };

    const [methodGroups, allocations, refunds, existingClosing] = await Promise.all([
      this.prisma.payment.groupBy({
        by: ['method'],
        where: paymentWhere,
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.prisma.paymentAllocation.groupBy({
        by: ['type'],
        where: { payment: paymentWhere },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: {
          tenantId,
          payment: { branchId },
          createdAt: { gte: closingDate, lt: nextDay },
        },
        _sum: { amount: true },
      }),
      this.prisma.dailyClosing.findUnique({
        where: { branchId_closingDate: { branchId, closingDate } },
      }),
    ]);

    const amountFor = (m: PaymentMethod) =>
      Number(methodGroups.find((g) => g.method === m)?._sum.amount ?? 0);
    const transactionCount = methodGroups.reduce((s, g) => s + g._count._all, 0);

    const cashCollected = amountFor(PaymentMethod.CASH);
    const cardCollected = amountFor(PaymentMethod.CARD);
    const bankTransferCollected = amountFor(PaymentMethod.BANK_TRANSFER);
    const onlineGatewayCollected = amountFor(PaymentMethod.ONLINE_GATEWAY);
    const onlineCollected = bankTransferCollected + onlineGatewayCollected;
    const refundsTotal = Number(refunds._sum.amount ?? 0);

    const doctorPayable = Number(
      allocations.find((a) => a.type === AllocationType.DOCTOR_FEE)?._sum.amount ?? 0,
    );
    const rawClinicIncome = Number(
      allocations.find((a) => a.type === AllocationType.CLINIC_SERVICE_CHARGE)?._sum.amount ?? 0,
    );
    const totalDiscounts = Number(
      allocations.find((a) => a.type === AllocationType.DISCOUNT)?._sum.amount ?? 0,
    );
    const clinicIncome = Math.max(0, rawClinicIncome - totalDiscounts);

    return {
      branchId,
      closingDate,
      date: closingDate.toISOString().slice(0, 10),
      cashCollected,
      cardCollected,
      bankTransferCollected,
      onlineGatewayCollected,
      onlineCollected,
      refundsTotal,
      doctorPayable,
      clinicIncome,
      transactionCount,
      existingClosing,
    };
  }

  @Roles(
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.ACCOUNTANT,
    RoleCode.CASHIER,
    RoleCode.RECEPTIONIST,
  )
  @Get('closings')
  async listClosings(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);
    if (branchId?.trim()) {
      assertBranchAccess(user, branchId.trim());
    }

    return this.prisma.dailyClosing.findMany({
      where: {
        tenantId,
        ...(branchId?.trim()
          ? { branchId: branchId.trim() }
          : branchFilter
            ? { branchId: branchFilter }
            : {}),
      },
      include: { branch: { select: { id: true, name: true, code: true } } },
      orderBy: { closingDate: 'desc' },
      take: 60,
    });
  }

  @Roles(
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.ACCOUNTANT,
    RoleCode.CASHIER,
    RoleCode.RECEPTIONIST,
  )
  @Get('closings/preview')
  async previewClosing(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId: string,
    @Query('date') date?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    if (!branchId?.trim()) {
      throw new BadRequestException('branchId is required');
    }
    assertBranchAccess(user, branchId.trim());
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId.trim(), tenantId },
      select: { id: true, name: true, code: true },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const totals = await this.computeDailyTotals(tenantId, branch.id, date);
    return { ...totals, branch };
  }

  @Roles(
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.ACCOUNTANT,
    RoleCode.CASHIER,
    RoleCode.RECEPTIONIST,
  )
  @Post('closings')
  async createClosing(@CurrentUser() user: AuthUser, @Body() dto: CreateDailyClosingDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    assertBranchAccess(user, dto.branchId);

    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenantId },
      select: { id: true, name: true },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const totals = await this.computeDailyTotals(tenantId, dto.branchId, dto.date);
    if (totals.existingClosing) {
      throw new BadRequestException(
        `Day ${totals.date} is already closed and locked for ${branch.name}`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const closing = await tx.dailyClosing.create({
        data: {
          tenantId,
          branchId: dto.branchId,
          closingDate: totals.closingDate,
          cashCollected: totals.cashCollected,
          cardCollected: totals.cardCollected,
          onlineCollected: totals.onlineCollected,
          refundsTotal: totals.refundsTotal,
          doctorPayable: totals.doctorPayable,
          clinicIncome: totals.clinicIncome,
          closedById: user.userId,
          isLocked: true,
        },
        include: { branch: { select: { id: true, name: true, code: true } } },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'DAILY_CLOSING_LOCKED',
          entityType: 'DailyClosing',
          entityId: closing.id,
          ipAddress: getRequestIp(),
          afterData: {
            branchId: dto.branchId,
            date: totals.date,
            cashCollected: totals.cashCollected,
            cardCollected: totals.cardCollected,
            onlineCollected: totals.onlineCollected,
            refundsTotal: totals.refundsTotal,
          },
        },
      });

      return closing;
    });
  }

  // ============================================================================
  // DOCTOR SETTLEMENTS
  // ============================================================================

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.ACCOUNTANT, RoleCode.DOCTOR)
  @Get('settlements')
  async listSettlements(@CurrentUser() user: AuthUser, @Query('doctorId') doctorId?: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const isDoctorOnly =
      user.roles.includes(RoleCode.DOCTOR) &&
      !user.roles.some((r) =>
        (
          [
            RoleCode.SUPER_ADMIN,
            RoleCode.CLINIC_OWNER,
            RoleCode.BRANCH_MANAGER,
            RoleCode.ACCOUNTANT,
          ] as RoleCode[]
        ).includes(r),
      );

    if (isDoctorOnly && !user.doctorId) {
      throw new ForbiddenException('Doctor profile not linked to this account');
    }

    return this.prisma.doctorSettlement.findMany({
      where: {
        tenantId,
        ...(isDoctorOnly
          ? { doctorId: user.doctorId! }
          : doctorId?.trim()
            ? { doctorId: doctorId.trim() }
            : {}),
      },
      include: {
        doctor: {
          select: { id: true, fullName: true, settlementFrequency: true, slmcNumber: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.ACCOUNTANT)
  @Get('settlements/preview')
  async previewSettlement(
    @CurrentUser() user: AuthUser,
    @Query('doctorId') doctorId: string,
    @Query('periodStart') periodStart: string,
    @Query('periodEnd') periodEnd: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    if (!doctorId?.trim() || !periodStart?.trim() || !periodEnd?.trim()) {
      throw new BadRequestException('doctorId, periodStart, and periodEnd are required');
    }

    const doctor = await this.prisma.doctor.findFirst({
      where: { id: doctorId.trim(), tenantId },
      select: { id: true, fullName: true, settlementFrequency: true },
    });
    if (!doctor) throw new NotFoundException('Doctor not found');

    const startDate = toUtcDateOnly(periodStart);
    const endDate = toUtcDateOnly(periodEnd);
    const endExclusive = new Date(endDate.getTime() + 86_400_000);

    const payments = await this.prisma.payment.findMany({
      where: {
        tenantId,
        status: { in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID, PaymentStatus.REFUNDED] },
        paidAt: { gte: startDate, lt: endExclusive },
        appointment: { session: { doctorId: doctor.id } },
      },
      include: { allocations: true, refunds: true },
    });

    let grossAmount = 0;
    for (const p of payments) {
      const doctorFee = Number(
        p.allocations.find((a) => a.type === AllocationType.DOCTOR_FEE)?.amount ?? 0,
      );
      const totalRefunded = p.refunds.reduce((s, r) => s + Number(r.amount), 0);
      const paidAmt = Number(p.amount);
      if (paidAmt > 0 && totalRefunded > 0) {
        const retainedRatio = Math.max(0, (paidAmt - totalRefunded) / paidAmt);
        grossAmount += doctorFee * retainedRatio;
      } else {
        grossAmount += doctorFee;
      }
    }

    const existingSettlements = await this.prisma.doctorSettlement.findMany({
      where: {
        tenantId,
        doctorId: doctor.id,
        periodStart: { lte: endDate },
        periodEnd: { gte: startDate },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      doctor,
      periodStart: startDate.toISOString().slice(0, 10),
      periodEnd: endDate.toISOString().slice(0, 10),
      appointmentCount: payments.length,
      grossAmount: Math.round(grossAmount * 100) / 100,
      existingSettlements,
    };
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.ACCOUNTANT)
  @RequirePermissions('settlements.manage')
  @Post('settlements')
  async createSettlement(@CurrentUser() user: AuthUser, @Body() dto: CreateSettlementDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const doctor = await this.prisma.doctor.findFirst({
      where: { id: dto.doctorId, tenantId },
      select: { id: true, fullName: true },
    });
    if (!doctor) throw new NotFoundException('Doctor not found');

    const periodStart = toUtcDateOnly(dto.periodStart);
    const periodEnd = toUtcDateOnly(dto.periodEnd);
    const deductions = dto.deductions ?? 0;
    const netPayable = Math.max(0, dto.grossAmount - deductions);

    return this.prisma.$transaction(async (tx) => {
      const settlement = await tx.doctorSettlement.create({
        data: {
          tenantId,
          doctorId: dto.doctorId,
          periodStart,
          periodEnd,
          grossAmount: dto.grossAmount,
          deductions,
          netPayable,
          paidAt: dto.markPaid ? new Date() : null,
          reference: dto.reference?.trim() || null,
          notes: dto.notes?.trim() || null,
        },
        include: {
          doctor: { select: { id: true, fullName: true, settlementFrequency: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'SETTLEMENT_CREATED',
          entityType: 'DoctorSettlement',
          entityId: settlement.id,
          ipAddress: getRequestIp(),
          afterData: {
            doctorId: dto.doctorId,
            grossAmount: dto.grossAmount,
            deductions,
            netPayable,
            markPaid: Boolean(dto.markPaid),
          },
        },
      });

      return settlement;
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.ACCOUNTANT)
  @RequirePermissions('settlements.manage')
  @Patch('settlements/:id/pay')
  async paySettlement(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: PaySettlementDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.doctorSettlement.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException('Settlement not found');
    if (existing.paidAt) {
      throw new BadRequestException('Settlement has already been marked as paid');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.doctorSettlement.update({
        where: { id },
        data: {
          paidAt: new Date(),
          reference: dto.reference?.trim() || existing.reference,
          notes: dto.notes !== undefined ? dto.notes.trim() || null : existing.notes,
        },
        include: {
          doctor: { select: { id: true, fullName: true, settlementFrequency: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'SETTLEMENT_PAID',
          entityType: 'DoctorSettlement',
          entityId: id,
          ipAddress: getRequestIp(),
          afterData: { reference: updated.reference, netPayable: Number(updated.netPayable) },
        },
      });

      return updated;
    });
  }

  // ============================================================================
  // RECORD PAYMENT & REFUNDS
  // ============================================================================

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.CASHIER)
  @Post()
  async recordPayment(@CurrentUser() user: AuthUser, @Body() dto: RecordPaymentDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: dto.appointmentId, tenantId },
      include: {
        queueEntry: { select: { id: true, status: true } },
        payments: {
          where: { status: { in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID] } },
          include: { allocations: true },
        },
      },
    });
    if (!appointment) throw new NotFoundException('Appointment not found');
    assertBranchAccess(user, appointment.branchId);

    const alreadyPaid = appointment.payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const remainingBalance = Math.max(0, Number(appointment.totalPayable) - alreadyPaid);
    if (remainingBalance <= 0) {
      throw new BadRequestException('Payment has already been fully collected for this appointment');
    }

    const payAmount = dto.amount ? Math.min(dto.amount, remainingBalance) : remainingBalance;
    const isPartial = payAmount < remainingBalance - 0.01;

    const alreadyAllocated = { doctor: 0, clinic: 0, discount: 0 };
    for (const p of appointment.payments) {
      for (const a of p.allocations) {
        if (a.type === AllocationType.DOCTOR_FEE) alreadyAllocated.doctor += Number(a.amount);
        if (a.type === AllocationType.CLINIC_SERVICE_CHARGE) {
          alreadyAllocated.clinic += Number(a.amount);
        }
        if (a.type === AllocationType.DISCOUNT) alreadyAllocated.discount += Number(a.amount);
      }
    }

    const allocations = allocatePaymentSplit(
      Number(appointment.doctorFee),
      Number(appointment.clinicServiceFee),
      Number(appointment.discountAmount),
      alreadyAllocated,
      payAmount,
    );

    const payment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          tenantId,
          branchId: appointment.branchId,
          appointmentId: appointment.id,
          amount: payAmount,
          method: dto.method,
          status: isPartial ? PaymentStatus.PARTIALLY_PAID : PaymentStatus.PAID,
          receivedById: user.userId,
          allocations: {
            create: allocations,
          },
        },
        include: { allocations: true },
      });

      if (appointment.status === AppointmentStatus.PENDING_PAYMENT) {
        await tx.appointment.update({
          where: { id: appointment.id },
          data: { status: AppointmentStatus.CONFIRMED },
        });
      }

      return created;
    });

    // If reception requested Pay & Check-In on arrival and payment completed the balance,
    // mark attendance & apply late-arrival grace ordering automatically.
    if (
      dto.checkIn &&
      !isPartial &&
      appointment.queueEntry &&
      (appointment.queueEntry.status === QueueStatus.BOOKED ||
        appointment.queueEntry.status === QueueStatus.SKIPPED)
    ) {
      await this.queueService.transitionStatus(
        tenantId,
        appointment.queueEntry.id,
        QueueStatus.WAITING,
        user,
      );
    } else {
      await this.queueService.recalculateAndBroadcast(
        tenantId,
        appointment.branchId,
        appointment.sessionId,
      );
    }

    return payment;
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.CASHIER)
  @Post('refund')
  async refund(@CurrentUser() user: AuthUser, @Body() dto: RefundPaymentDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const payment = await this.prisma.payment.findFirst({
      where: { id: dto.paymentId, tenantId },
      include: {
        refunds: true,
        appointment: {
          select: {
            id: true,
            sessionId: true,
            queueEntry: { select: { id: true, status: true } },
          },
        },
      },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    assertBranchAccess(user, payment.branchId);

    if (
      payment.status === PaymentStatus.VOIDED ||
      payment.status === PaymentStatus.PENDING
    ) {
      throw new BadRequestException('Only paid payments can be refunded');
    }

    const alreadyRefunded = payment.refunds.reduce((sum, r) => sum + Number(r.amount), 0);
    const remaining = Number(payment.amount) - alreadyRefunded;
    if (remaining <= 0) {
      throw new BadRequestException('Payment has already been fully refunded');
    }
    if (dto.amount > remaining) {
      throw new BadRequestException(
        `Refund amount exceeds remaining refundable balance (LKR ${remaining})`,
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.create({
        data: {
          tenantId,
          paymentId: payment.id,
          amount: dto.amount,
          reason: dto.reason,
          processedById: user.userId,
        },
      });

      const isFullyRefunded = alreadyRefunded + dto.amount >= Number(payment.amount);
      if (isFullyRefunded) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.REFUNDED },
        });
        // If patient has not been consulted yet, remove from active clinic queue on full refund
        const qe = payment.appointment.queueEntry;
        if (
          qe &&
          (qe.status === QueueStatus.WAITING ||
            qe.status === QueueStatus.BOOKED ||
            qe.status === QueueStatus.SKIPPED)
        ) {
          await tx.queueEntry.update({
            where: { id: qe.id },
            data: { status: QueueStatus.CANCELLED },
          });
          await tx.appointment.update({
            where: { id: payment.appointment.id },
            data: { status: AppointmentStatus.CANCELLED },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'PAYMENT_REFUNDED',
          entityType: 'Payment',
          entityId: payment.id,
          ipAddress: getRequestIp(),
          afterData: {
            refundId: refund.id,
            amount: dto.amount,
            reason: dto.reason,
            fullyRefunded: isFullyRefunded,
          },
        },
      });

      return refund;
    });

    await this.queueService.recalculateAndBroadcast(
      tenantId,
      payment.branchId,
      payment.appointment.sessionId,
    );

    return result;
  }
}
