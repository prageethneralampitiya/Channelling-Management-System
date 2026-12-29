import {
  Body,
  Controller,
  ForbiddenException,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsEnum, IsString } from 'class-validator';
import { ReceiptType, RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

class IssueReceiptDto {
  @IsString()
  appointmentId!: string;

  @IsEnum(ReceiptType)
  type!: ReceiptType;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('receipts')
export class ReceiptsController {
  constructor(private readonly prisma: PrismaService) {}

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.CASHIER)
  @Post('issue')
  async issueReceipt(@CurrentUser() user: AuthUser, @Body() dto: IssueReceiptDto) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    const tenantId = user.tenantId;

    const appointment = await this.prisma.appointment.findFirst({
      where: { id: dto.appointmentId, tenantId },
      include: {
        tenant: { select: { name: true, phone: true, address: true, currency: true } },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            phone: true,
            address: true,
            receiptHeader: true,
            receiptFooter: true,
          },
        },
        patient: { select: { fullName: true, mobile: true, patientCode: true } },
        session: {
          include: {
            doctor: { select: { fullName: true, slmcNumber: true } },
          },
        },
        queueEntry: {
          select: { queueNumber: true, status: true, estimatedTime: true },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!appointment) {
      throw new NotFoundException('Appointment not found');
    }

    const latestPayment = appointment.payments[0] ?? null;

    // Check if a receipt of this type already exists for this appointment -> increment printCount (DUPLICATE)
    const existing = await this.prisma.receipt.findFirst({
      where: {
        tenantId,
        appointmentId: appointment.id,
        type: dto.type,
      },
    });

    let receipt;
    if (existing) {
      receipt = await this.prisma.receipt.update({
        where: { id: existing.id },
        data: {
          printCount: { increment: 1 },
          printedAt: new Date(),
        },
      });
    } else {
      const count = await this.prisma.receipt.count({
        where: { branchId: appointment.branchId, type: dto.type },
      });
      const prefix = dto.type === ReceiptType.CHANNELING_CHIT ? 'CHT' : 'RCP';
      const receiptNumber = `${prefix}-${appointment.branch.code}-${String(count + 1).padStart(5, '0')}`;

      receipt = await this.prisma.receipt.create({
        data: {
          tenantId,
          branchId: appointment.branchId,
          appointmentId: appointment.id,
          paymentId: latestPayment?.id ?? null,
          receiptNumber,
          type: dto.type,
          printCount: 1,
        },
      });
    }

    return {
      receiptId: receipt.id,
      receiptNumber: receipt.receiptNumber,
      type: receipt.type,
      printCount: receipt.printCount,
      isDuplicate: receipt.printCount > 1,
      printedAt: receipt.printedAt,
      clinicName: appointment.tenant.name,
      clinicPhone: appointment.branch.phone || appointment.tenant.phone,
      clinicAddress: appointment.branch.address || appointment.tenant.address,
      branchName: appointment.branch.name,
      receiptHeader: appointment.branch.receiptHeader,
      receiptFooter:
        appointment.branch.receiptFooter ||
        'Please scan your QR at reception upon arrival. Thank you!',
      currency: appointment.tenant.currency || 'LKR',
      channelChitNumber: appointment.channelChitNumber,
      qrToken: appointment.qrToken,
      patientName: appointment.patient.fullName,
      patientMobile: appointment.patient.mobile,
      patientCode: appointment.patient.patientCode,
      doctorName: appointment.session.doctor.fullName,
      sessionLabel: appointment.session.label,
      sessionDate: appointment.session.sessionDate,
      queueNumber: appointment.queueEntry?.queueNumber ?? null,
      estimatedTime: appointment.queueEntry?.estimatedTime ?? appointment.session.expectedStartTime,
      doctorFee: Number(appointment.doctorFee),
      clinicServiceFee: Number(appointment.clinicServiceFee),
      discountAmount: Number(appointment.discountAmount),
      totalPayable: Number(appointment.totalPayable),
      paymentStatus: latestPayment?.status ?? 'PENDING',
      paymentMethod: latestPayment?.method ?? 'PAY_AT_RECEPTION',
    };
  }
}
