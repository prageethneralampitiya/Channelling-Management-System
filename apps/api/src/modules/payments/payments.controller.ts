import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsEnum, IsNumber, IsString, Min } from 'class-validator';
import { AllocationType, PaymentMethod, PaymentStatus, RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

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
  constructor(private readonly prisma: PrismaService) {}

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.ACCOUNTANT, RoleCode.CASHIER)
  @Get('summary')
  async getFinancialSummary(@CurrentUser() user: AuthUser) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');

    const [allocations, refunds] = await Promise.all([
      this.prisma.paymentAllocation.groupBy({
        by: ['type'],
        where: { payment: { tenantId: user.tenantId, status: PaymentStatus.PAID } },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: { tenantId: user.tenantId },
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
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: dto.appointmentId, tenantId: user.tenantId },
      include: { payments: { where: { status: PaymentStatus.PAID } } },
    });
    if (!appointment) throw new NotFoundException('Appointment not found');
    if (appointment.payments.length > 0) {
      throw new BadRequestException('Payment has already been collected for this appointment');
    }

    return this.prisma.payment.create({
      data: {
        tenantId: user.tenantId,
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
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.CASHIER)
  @Post('refund')
  async refund(@CurrentUser() user: AuthUser, @Body() dto: RefundPaymentDto) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    const payment = await this.prisma.payment.findFirst({
      where: { id: dto.paymentId, tenantId: user.tenantId },
    });
    if (!payment) throw new NotFoundException('Payment not found');

    return this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.create({
        data: {
          tenantId: user.tenantId!,
          paymentId: payment.id,
          amount: dto.amount,
          reason: dto.reason,
          processedById: user.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'PAYMENT_REFUNDED',
          entityType: 'Payment',
          entityId: payment.id,
          afterData: { refundId: refund.id, amount: dto.amount, reason: dto.reason },
        },
      });

      return refund;
    });
  }
}

