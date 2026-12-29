import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsEnum, IsNumber, IsString, Min } from 'class-validator';
import { AllocationType, PaymentMethod, PaymentStatus, RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import {
  assertBranchAccess,
  getBranchFilter,
  resolveTenantId,
} from '../../common/utils/tenant-scope';

class RecordPaymentDto {
  @IsString()
  appointmentId!: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;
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

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
  ) {}

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.ACCOUNTANT, RoleCode.CASHIER)
  @Get('summary')
  async getFinancialSummary(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);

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
    const clinicIncome = Number(
      allocations.find((a) => a.type === AllocationType.CLINIC_SERVICE_CHARGE)?._sum.amount ?? 0,
    );
    const totalRefunds = Number(refunds._sum.amount ?? 0);

    return {
      currency: 'LKR',
      grossCollections: doctorCollections + clinicIncome,
      doctorFeeCollections: doctorCollections,
      clinicServiceIncome: clinicIncome,
      totalRefunds,
      netCollections: doctorCollections + clinicIncome - totalRefunds,
    };
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.CASHIER)
  @Post()
  async recordPayment(@CurrentUser() user: AuthUser, @Body() dto: RecordPaymentDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: dto.appointmentId, tenantId },
      include: { payments: { where: { status: PaymentStatus.PAID } } },
    });
    if (!appointment) throw new NotFoundException('Appointment not found');
    assertBranchAccess(user, appointment.branchId);
    if (appointment.payments.length > 0) {
      throw new BadRequestException('Payment has already been collected for this appointment');
    }

    const payment = await this.prisma.payment.create({
      data: {
        tenantId,
        branchId: appointment.branchId,
        appointmentId: appointment.id,
        amount: appointment.totalPayable,
        method: dto.method,
        status: PaymentStatus.PAID,
        receivedById: user.userId,
        allocations: {
          create: [
            { type: AllocationType.DOCTOR_FEE, amount: appointment.doctorFee },
            { type: AllocationType.CLINIC_SERVICE_CHARGE, amount: appointment.clinicServiceFee },
          ],
        },
      },
      include: { allocations: true },
    });

    await this.queueService.recalculateAndBroadcast(
      tenantId,
      appointment.branchId,
      appointment.sessionId,
    );

    return payment;
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.CASHIER)
  @Post('refund')
  async refund(@CurrentUser() user: AuthUser, @Body() dto: RefundPaymentDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const payment = await this.prisma.payment.findFirst({
      where: { id: dto.paymentId, tenantId },
      include: {
        refunds: true,
        appointment: { select: { sessionId: true } },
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
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'PAYMENT_REFUNDED',
          entityType: 'Payment',
          entityId: payment.id,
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

