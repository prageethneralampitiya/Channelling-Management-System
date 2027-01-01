import {
  Body,
  Controller,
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
import { assertBranchAccess, resolveTenantId } from '../../common/utils/tenant-scope';
import {
  generateNextReceiptNumber,
  retryOnUniqueConflict,
} from '../../common/utils/code-generator';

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
    const tenantId = await resolveTenantId(user, this.prisma);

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
        },
      },
    });

    if (!appointment) {
      throw new NotFoundException('Appointment not found');
    }

    assertBranchAccess(user, appointment.branchId);

    const latestPayment = appointment.payments[0] ?? null;
    const totalPaid = appointment.payments
      .filter((p) => p.status === 'PAID' || p.status === 'PARTIALLY_PAID')
      .reduce((sum, p) => sum + Number(p.amount), 0);
    const totalPayable = Number(appointment.totalPayable);
    const balanceDue = Math.max(0, totalPayable - totalPaid);
    const derivedPaymentStatus =
      balanceDue <= 0 && totalPaid > 0
        ? 'PAID'
        : totalPaid > 0 && balanceDue > 0
          ? 'PARTIALLY_PAID'
          : latestPayment?.status ?? 'PENDING';

    const [printer, entitlement] = await Promise.all([
      this.prisma.printerSetting.findFirst({
        where: { tenantId, branchId: appointment.branchId },
        orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
        select: {
          name: true,
          paperWidthMm: true,
          bridgeUrl: true,
          connectionType: true,
        },
      }),
      this.prisma.tenantFeatureEntitlement.findUnique({
        where: { tenantId },
        select: {
          chitPrintCopies: true,
          receiptPrintCopies: true,
          printCopyMode: true,
          printCopyDelaySeconds: true,
          printTemplateConfig: true,
        },
      }),
    ]);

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
      receipt = await retryOnUniqueConflict(async () => {
        const receiptNumber = await generateNextReceiptNumber(
          this.prisma,
          appointment.branchId,
          appointment.branch.code,
          dto.type,
        );

        return this.prisma.receipt.create({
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
      sessionStartTime: appointment.session.expectedStartTime,
      sessionEndTime: appointment.session.sessionEndTime,
      bookedAt: appointment.createdAt,
      queueNumber: appointment.queueEntry?.queueNumber ?? null,
      estimatedTime: appointment.queueEntry?.estimatedTime ?? appointment.session.expectedStartTime,
      doctorFee: Number(appointment.doctorFee),
      clinicServiceFee: Number(appointment.clinicServiceFee),
      discountAmount: Number(appointment.discountAmount),
      totalPayable,
      paidAmount: totalPaid,
      balanceDue,
      paymentStatus: derivedPaymentStatus,
      paymentMethod: latestPayment?.method ?? 'PAY_AT_RECEPTION',
      printer,
      printConfig: {
        copies:
          dto.type === ReceiptType.CHANNELING_CHIT
            ? (entitlement?.chitPrintCopies ?? 1)
            : (entitlement?.receiptPrintCopies ?? 1),
        copyMode:
          entitlement?.printCopyMode === 'WAIT_CONFIRM'
            ? 'WAIT_CONFIRM'
            : entitlement?.printCopyMode === 'AUTO_DELAY'
              ? 'AUTO_DELAY'
              : 'AUTO_CUT',
        delaySeconds: entitlement?.printCopyDelaySeconds ?? 4,
        templateConfig: entitlement?.printTemplateConfig ?? null,
      },
    };
  }
}
