import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsOptional, IsString } from 'class-validator';
import {
  AllocationType,
  AppointmentStatus,
  PaymentMethod,
  PaymentStatus,
} from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { getRequestIp } from '../../common/utils/request-context';

export function allocatePaymentSplit(
  doctorFee: number,
  clinicServiceFee: number,
  discountAmount: number,
  alreadyAllocated: { doctor: number; clinic: number; discount: number },
  payAmount: number,
): { type: AllocationType; amount: number }[] {
  const allocations: { type: AllocationType; amount: number }[] = [];
  let remaining = Math.max(0, Math.round(payAmount * 100) / 100);

  const remClinic = Math.max(0, clinicServiceFee - alreadyAllocated.clinic);
  const clinicPortion = Math.min(remaining, remClinic);
  if (clinicPortion > 0) {
    allocations.push({
      type: AllocationType.CLINIC_SERVICE_CHARGE,
      amount: Math.round(clinicPortion * 100) / 100,
    });
    remaining = Math.max(0, remaining - clinicPortion);
  }

  const remDoctor = Math.max(0, doctorFee - alreadyAllocated.doctor);
  const doctorPortion = Math.min(remaining, remDoctor);
  if (doctorPortion > 0) {
    allocations.push({
      type: AllocationType.DOCTOR_FEE,
      amount: Math.round(doctorPortion * 100) / 100,
    });
    remaining = Math.max(0, remaining - doctorPortion);
  }

  const totalPayable = Math.max(0, doctorFee + clinicServiceFee - discountAmount);
  const totalPaidAfter =
    alreadyAllocated.clinic + alreadyAllocated.doctor + Math.max(0, payAmount);
  const remDiscount = Math.max(0, discountAmount - alreadyAllocated.discount);
  if (remDiscount > 0 && totalPaidAfter >= totalPayable - 0.01) {
    allocations.push({
      type: AllocationType.DISCOUNT,
      amount: Math.round(remDiscount * 100) / 100,
    });
  }

  return allocations;
}

function maskPersonName(raw: string): string {
  const parts = String(raw || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Patient';
  return parts
    .map((part) => {
      if (part.length <= 2) return `${part[0]}*`;
      if (part.length <= 4) return `${part.slice(0, 1)}${'*'.repeat(part.length - 2)}${part.slice(-1)}`;
      return `${part.slice(0, 2)}${'*'.repeat(Math.min(4, part.length - 3))}${part.slice(-1)}`;
    })
    .join(' ');
}

function verifyHmac(payload: string, secret: string, signature?: string): boolean {
  if (!signature) return false;
  const expected = createHmac('sha256', secret).update(payload).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

class ConfirmOnlinePaymentDto {
  @IsString()
  appointmentId!: string;

  @IsOptional()
  @IsString()
  gatewayRef?: string;

  @IsOptional()
  @IsString()
  signature?: string;

  @IsOptional()
  @IsString()
  cardLast4?: string;
}

class OnlineWebhookDto {
  @IsString()
  gatewayRef!: string;

  @IsIn(['SUCCESS', 'FAILED'])
  status!: 'SUCCESS' | 'FAILED';

  @IsOptional()
  @IsString()
  signature?: string;
}

@Controller('payments/online')
export class OnlinePaymentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
  ) {}

  @UseGuards(RateLimitGuard)
  @RateLimit(20, 60)
  @Get('session/:appointmentId')
  async getCheckoutSession(@Param('appointmentId') appointmentId: string) {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        tenant: { select: { name: true, currency: true } },
        branch: { select: { name: true } },
        patient: { select: { fullName: true, mobile: true } },
        session: {
          include: { doctor: { select: { fullName: true } } },
        },
        queueEntry: { select: { queueNumber: true, status: true } },
        payments: {
          include: { refunds: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!appointment) throw new NotFoundException('Appointment not found');

    const paidAmount = appointment.payments
      .filter((p) => p.status === PaymentStatus.PAID || p.status === PaymentStatus.PARTIALLY_PAID)
      .reduce((sum, p) => {
        const refunded = p.refunds.reduce((rs, r) => rs + Number(r.amount), 0);
        return sum + Math.max(0, Number(p.amount) - refunded);
      }, 0);

    const balanceDue = Math.max(0, Number(appointment.totalPayable) - paidAmount);
    const pendingPayment =
      appointment.payments.find(
        (p) => p.method === PaymentMethod.ONLINE_GATEWAY && p.status === PaymentStatus.PENDING,
      ) ?? null;

    return {
      appointmentId: appointment.id,
      channelChitNumber: appointment.channelChitNumber,
      bookingStatus: appointment.status,
      onlinePaymentPolicy: appointment.session.onlinePaymentPolicy,
      clinicName: appointment.tenant.name,
      currency: appointment.tenant.currency || 'LKR',
      branchName: appointment.branch.name,
      doctorName: appointment.session.doctor.fullName,
      patientName: maskPersonName(appointment.patient.fullName),
      queueNumber: appointment.queueEntry?.queueNumber ?? null,
      totalPayable: Number(appointment.totalPayable),
      paidAmount,
      balanceDue,
      requiredNow: pendingPayment ? Number(pendingPayment.amount) : balanceDue,
      gatewayRef: pendingPayment?.gatewayRef ?? null,
      gatewayMode: process.env.PAYHERE_MERCHANT_SECRET ? 'PAYHERE' : 'SANDBOX',
    };
  }

  private async confirmPendingPayment(
    appointmentId: string,
    gatewayRef?: string,
    cardLast4?: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const appointment = await tx.appointment.findUnique({
        where: { id: appointmentId },
        include: {
          payments: {
            include: { allocations: true, refunds: true },
            orderBy: { createdAt: 'desc' },
          },
          queueEntry: true,
        },
      });
      if (!appointment) throw new NotFoundException('Appointment not found');

      const pendingPayment = appointment.payments.find(
        (p) =>
          p.method === PaymentMethod.ONLINE_GATEWAY &&
          p.status === PaymentStatus.PENDING &&
          (!gatewayRef || p.gatewayRef === gatewayRef),
      );
      if (!pendingPayment) {
        throw new BadRequestException('No pending online payment found for this booking');
      }

      const priorPaid = appointment.payments.filter(
        (p) => p.status === PaymentStatus.PAID || p.status === PaymentStatus.PARTIALLY_PAID,
      );
      const alreadyAllocated = { doctor: 0, clinic: 0, discount: 0 };
      let alreadyPaidAmt = 0;

      for (const p of priorPaid) {
        const refunded = p.refunds.reduce((rs, r) => rs + Number(r.amount), 0);
        alreadyPaidAmt += Math.max(0, Number(p.amount) - refunded);
        for (const a of p.allocations) {
          if (a.type === AllocationType.DOCTOR_FEE) alreadyAllocated.doctor += Number(a.amount);
          if (a.type === AllocationType.CLINIC_SERVICE_CHARGE) {
            alreadyAllocated.clinic += Number(a.amount);
          }
          if (a.type === AllocationType.DISCOUNT) alreadyAllocated.discount += Number(a.amount);
        }
      }

      const payAmount = Number(pendingPayment.amount);
      const totalPayable = Number(appointment.totalPayable);
      const totalPaidAfter = alreadyPaidAmt + payAmount;
      const balanceDue = Math.max(0, totalPayable - totalPaidAfter);
      const paymentStatus =
        balanceDue > 0.01 ? PaymentStatus.PARTIALLY_PAID : PaymentStatus.PAID;

      const allocations = allocatePaymentSplit(
        Number(appointment.doctorFee),
        Number(appointment.clinicServiceFee),
        Number(appointment.discountAmount),
        alreadyAllocated,
        payAmount,
      );

      const updatedPayment = await tx.payment.update({
        where: { id: pendingPayment.id },
        data: {
          status: paymentStatus,
          paidAt: new Date(),
          gatewayRef: gatewayRef || pendingPayment.gatewayRef,
          allocations: { create: allocations },
        },
      });

      let newAppointmentStatus = appointment.status;
      if (appointment.status === AppointmentStatus.PENDING_PAYMENT) {
        newAppointmentStatus = AppointmentStatus.CONFIRMED;
        await tx.appointment.update({
          where: { id: appointment.id },
          data: { status: AppointmentStatus.CONFIRMED },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId: appointment.tenantId,
          action: 'ONLINE_PAYMENT_CONFIRMED',
          entityType: 'Payment',
          entityId: updatedPayment.id,
          ipAddress: getRequestIp(),
          afterData: {
            appointmentId: appointment.id,
            gatewayRef: updatedPayment.gatewayRef,
            amount: payAmount,
            balanceDue,
            paymentStatus,
            cardLast4: cardLast4 || null,
          },
        },
      });

      return {
        paid: true,
        appointmentId: appointment.id,
        tenantId: appointment.tenantId,
        branchId: appointment.branchId,
        sessionId: appointment.sessionId,
        paymentId: updatedPayment.id,
        gatewayRef: updatedPayment.gatewayRef,
        amountPaid: payAmount,
        totalPaid: totalPaidAfter,
        balanceDue,
        appointmentStatus: newAppointmentStatus,
        paymentStatus,
      };
    });

    await this.queueService.recalculateAndBroadcast(
      result.tenantId,
      result.branchId,
      result.sessionId,
    );

    const { tenantId: _t, branchId: _b, sessionId: _s, ...response } = result;
    return response;
  }

  @UseGuards(RateLimitGuard)
  @RateLimit(15, 60)
  @Post('confirm')
  async confirm(@Body() dto: ConfirmOnlinePaymentDto) {
    const merchantSecret = process.env.PAYHERE_MERCHANT_SECRET;
    const allowSandbox = process.env.ALLOW_SANDBOX_PAYMENTS === 'true';
    const isProd = process.env.NODE_ENV === 'production';

    if (isProd && !allowSandbox && !merchantSecret) {
      throw new UnauthorizedException('Online payment gateway is not configured');
    }

    if (merchantSecret && !allowSandbox) {
      const ref = dto.gatewayRef || '';
      if (!verifyHmac(`${dto.appointmentId}:${ref}`, merchantSecret, dto.signature)) {
        throw new BadRequestException('Invalid payment signature');
      }
    }

    return this.confirmPendingPayment(dto.appointmentId, dto.gatewayRef, dto.cardLast4);
  }

  @Post('webhook')
  async webhook(@Body() dto: OnlineWebhookDto) {
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    const allowSandbox = process.env.ALLOW_SANDBOX_PAYMENTS === 'true';
    const isProd = process.env.NODE_ENV === 'production';

    if (isProd && !allowSandbox && !webhookSecret) {
      throw new UnauthorizedException('Payment webhook secret is not configured');
    }

    if (webhookSecret) {
      if (!verifyHmac(`${dto.gatewayRef}:${dto.status}`, webhookSecret, dto.signature)) {
        throw new UnauthorizedException('Invalid webhook signature');
      }
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        gatewayRef: dto.gatewayRef,
        method: PaymentMethod.ONLINE_GATEWAY,
        status: PaymentStatus.PENDING,
      },
    });
    if (!payment) {
      throw new NotFoundException('Pending online payment not found for gatewayRef');
    }

    if (dto.status === 'FAILED') {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.VOIDED },
        });
        await tx.auditLog.create({
          data: {
            tenantId: payment.tenantId,
            action: 'ONLINE_PAYMENT_FAILED',
            entityType: 'Payment',
            entityId: payment.id,
            ipAddress: getRequestIp(),
            afterData: { gatewayRef: dto.gatewayRef },
          },
        });
      });
      return { handled: true, status: 'VOIDED' };
    }

    return this.confirmPendingPayment(payment.appointmentId, dto.gatewayRef);
  }
}
