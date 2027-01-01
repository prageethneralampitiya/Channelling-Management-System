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
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import {
  AppointmentStatus,
  OnlinePaymentPolicy,
  PaymentStatus,
  QueueStatus,
  RoleCode,
  SessionStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { SmsService } from '../sms/sms.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import {
  assertBranchAccess,
  assertDoctorSessionAccess,
  getBranchFilter,
  resolveTenantId,
} from '../../common/utils/tenant-scope';
import { toUtcDateOnly } from '../../common/utils/date-utils';
import { getRequestIp } from '../../common/utils/request-context';

class CreateSessionDto {
  @IsString()
  branchId!: string;

  @IsString()
  doctorId!: string;

  @IsOptional()
  @IsString()
  label?: string;

  @IsDateString()
  sessionDate!: string;

  @IsDateString()
  arrivalTime!: string;

  @IsDateString()
  expectedStartTime!: string;

  @IsDateString()
  sessionEndTime!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  avgConsultationMins?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxPatients?: number;

  @IsOptional()
  @IsEnum(OnlinePaymentPolicy)
  onlinePaymentPolicy?: OnlinePaymentPolicy;
}

class UpdateSessionStatusDto {
  @IsOptional()
  @IsEnum(SessionStatus)
  status?: SessionStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  delayMinutes?: number;

  @IsOptional()
  @IsBoolean()
  markArrived?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsDateString()
  arrivalTime?: string;

  @IsOptional()
  @IsDateString()
  expectedStartTime?: string;

  @IsOptional()
  @IsDateString()
  sessionEndTime?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxPatients?: number;

  @IsOptional()
  @IsString()
  rescheduledTime?: string;
}

@Controller('sessions')
export class SessionsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    private readonly smsService: SmsService,
  ) {}

  // Public endpoint for patient online booking portal
  @Get('public')
  findPublicSessions(@Query('tenantSlug') tenantSlug = 'lanka-care-medical') {
    const today = toUtcDateOnly();
    // Hide sessions 20 minutes after their scheduled sessionEndTime (e.g. 5pm-7pm hides at 7:20pm)
    const endCutoff = new Date(Date.now() - 20 * 60 * 1000);

    return this.prisma.doctorSession.findMany({
      where: {
        tenant: { slug: tenantSlug, isActive: true },
        sessionDate: { gte: today },
        sessionEndTime: { gte: endCutoff },
        status: { in: [SessionStatus.OPEN, SessionStatus.IN_PROGRESS, SessionStatus.SCHEDULED] },
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        doctor: {
          select: {
            id: true,
            fullName: true,
            slmcNumber: true,
            defaultDoctorFee: true,
            defaultClinicFee: true,
            avgConsultationMins: true,
            specialties: { include: { specialty: true } },
          },
        },
      },
      orderBy: [{ sessionDate: 'asc' }, { expectedStartTime: 'asc' }],
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get()
  async findAll(@CurrentUser() user: AuthUser, @Query('date') date?: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);
    const isDoctorOnly =
      user.roles.includes(RoleCode.DOCTOR) &&
      !user.roles.some((r) =>
        (
          [
            RoleCode.SUPER_ADMIN,
            RoleCode.CLINIC_OWNER,
            RoleCode.BRANCH_MANAGER,
            RoleCode.RECEPTIONIST,
          ] as RoleCode[]
        ).includes(r),
      );
    const targetDate = toUtcDateOnly(date);

    return this.prisma.doctorSession.findMany({
      where: {
        tenantId,
        ...(branchFilter ? { branchId: branchFilter } : {}),
        ...(isDoctorOnly && user.doctorId ? { doctorId: user.doctorId } : {}),
        sessionDate: { gte: targetDate },
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        doctor: {
          select: {
            id: true,
            fullName: true,
            defaultDoctorFee: true,
            defaultClinicFee: true,
            specialties: { include: { specialty: true } },
          },
        },
        _count: { select: { queueEntries: true } },
      },
      orderBy: [{ sessionDate: 'asc' }, { expectedStartTime: 'asc' }],
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    assertBranchAccess(user, dto.branchId);

    const [branch, doctor] = await Promise.all([
      this.prisma.branch.findFirst({ where: { id: dto.branchId, tenantId }, select: { id: true } }),
      this.prisma.doctor.findFirst({ where: { id: dto.doctorId, tenantId }, select: { id: true } }),
    ]);
    if (!branch) throw new NotFoundException('Branch not found in this tenant');
    if (!doctor) throw new NotFoundException('Doctor not found in this tenant');

    const created = await this.prisma.doctorSession.create({
      data: {
        tenantId,
        branchId: dto.branchId,
        doctorId: dto.doctorId,
        label: dto.label ?? 'General Session',
        sessionDate: toUtcDateOnly(dto.sessionDate),
        arrivalTime: new Date(dto.arrivalTime),
        expectedStartTime: new Date(dto.expectedStartTime),
        sessionEndTime: new Date(dto.sessionEndTime),
        avgConsultationMins: dto.avgConsultationMins ?? 5,
        maxPatients: dto.maxPatients ?? 30,
        onlinePaymentPolicy: dto.onlinePaymentPolicy ?? OnlinePaymentPolicy.PAY_AT_RECEPTION,
      },
    });

    await this.queueService.recalculateAndBroadcast(tenantId, created.branchId, created.id);
    return created;
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Patch(':id')
  async updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateSessionStatusDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.doctorSession.findFirst({
      where: { id, tenantId },
      include: {
        doctor: { select: { fullName: true } },
        tenant: { select: { name: true } },
      },
    });
    if (!existing) throw new NotFoundException('Session not found');

    assertBranchAccess(user, existing.branchId);
    assertDoctorSessionAccess(user, existing.doctorId);

    const updated = await this.prisma.doctorSession.update({
      where: { id },
      data: {
        status: dto.status ?? existing.status,
        delayMinutes: dto.delayMinutes ?? existing.delayMinutes,
        label: dto.label ?? existing.label,
        arrivalTime: dto.arrivalTime ? new Date(dto.arrivalTime) : existing.arrivalTime,
        expectedStartTime: dto.expectedStartTime
          ? new Date(dto.expectedStartTime)
          : existing.expectedStartTime,
        sessionEndTime: dto.sessionEndTime
          ? new Date(dto.sessionEndTime)
          : existing.sessionEndTime,
        maxPatients: dto.maxPatients ?? existing.maxPatients,
        actualArrivalTime: dto.markArrived
          ? existing.actualArrivalTime ?? new Date()
          : existing.actualArrivalTime,
        notes: dto.notes !== undefined ? dto.notes : existing.notes,
        actualStartTime:
          dto.status === SessionStatus.IN_PROGRESS && !existing.actualStartTime
            ? new Date()
            : existing.actualStartTime,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.userId,
        action: 'SESSION_UPDATED',
        entityType: 'DoctorSession',
        entityId: id,
        ipAddress: getRequestIp(),
        beforeData: {
          status: existing.status,
          delayMinutes: existing.delayMinutes,
          expectedStartTime: existing.expectedStartTime,
          sessionEndTime: existing.sessionEndTime,
        },
        afterData: {
          status: updated.status,
          delayMinutes: updated.delayMinutes,
          expectedStartTime: updated.expectedStartTime,
          sessionEndTime: updated.sessionEndTime,
        },
      },
    });

    let smsNotifiedCount = 0;

    // 1. Doctor Arrived -> remind all UNPAID BOOKED patients via SMS (if enabled in Owner/Super Admin settings)
    if (dto.markArrived && !existing.actualArrivalTime) {
      try {
        const bookedAppointments = await this.prisma.appointment.findMany({
          where: {
            tenantId,
            sessionId: id,
            queueEntry: { status: QueueStatus.BOOKED },
          },
          include: {
            patient: { select: { fullName: true, mobile: true } },
            queueEntry: { select: { queueNumber: true } },
            payments: {
              where: { status: { in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID] } },
              select: { amount: true },
            },
          },
        });

        for (const appt of bookedAppointments) {
          const totalPaid = appt.payments.reduce((sum, p) => sum + Number(p.amount), 0);
          const totalPayable = Number(appt.totalPayable);
          if (totalPayable > 0 && totalPaid >= totalPayable - 0.01) continue; // Already paid
          const res = await this.smsService.sendDoctorArrivedReminderSms({
            tenantId,
            clinicName: existing.tenant.name,
            patientName: appt.patient.fullName,
            patientMobile: appt.patient.mobile,
            doctorName: existing.doctor.fullName,
            sessionLabel: updated.label,
            sessionDate: updated.sessionDate,
            sessionStartTime: updated.expectedStartTime,
            sessionEndTime: updated.sessionEndTime,
            queueNumber: appt.queueEntry?.queueNumber ?? 0,
          });
          if (res.ok) smsNotifiedCount += 1;
        }
      } catch {
        // Never fail doctor arrival due to SMS error
      }
    }

    // 2. Session Cancelled (doctor not arriving) -> cancel active appointments & notify booked/waiting patients
    if (dto.status === SessionStatus.CANCELLED && existing.status !== SessionStatus.CANCELLED) {
      try {
        const affected = await this.prisma.appointment.findMany({
          where: {
            tenantId,
            sessionId: id,
            queueEntry: {
              status: { in: [QueueStatus.BOOKED, QueueStatus.WAITING, QueueStatus.SKIPPED] },
            },
          },
          include: {
            patient: { select: { fullName: true, mobile: true } },
            queueEntry: { select: { id: true, queueNumber: true } },
          },
        });

        if (affected.length > 0) {
          const apptIds = affected.map((a) => a.id);
          const qeIds = affected.map((a) => a.queueEntry?.id).filter(Boolean) as string[];
          await this.prisma.$transaction([
            this.prisma.appointment.updateMany({
              where: { id: { in: apptIds } },
              data: { status: AppointmentStatus.CANCELLED },
            }),
            this.prisma.queueEntry.updateMany({
              where: { id: { in: qeIds } },
              data: { status: QueueStatus.CANCELLED },
            }),
          ]);
        }

        for (const appt of affected) {
          const res = await this.smsService.sendSessionCancelledSms({
            tenantId,
            clinicName: existing.tenant.name,
            patientName: appt.patient.fullName,
            patientMobile: appt.patient.mobile,
            doctorName: existing.doctor.fullName,
            sessionDate: updated.sessionDate,
            queueNumber: appt.queueEntry?.queueNumber ?? 0,
            rescheduledTime: dto.rescheduledTime,
          });
          if (res.ok) smsNotifiedCount += 1;
        }
      } catch {
        // Never fail cancellation due to SMS error
      }
    }

    await this.queueService.recalculateAndBroadcast(tenantId, updated.branchId, updated.id);
    return { ...updated, smsNotifiedCount };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.doctorSession.findFirst({
      where: { id, tenantId },
      include: {
        doctor: { select: { fullName: true } },
        _count: { select: { appointments: true } },
      },
    });
    if (!existing) throw new NotFoundException('Session not found');
    assertBranchAccess(user, existing.branchId);

    if (existing._count.appointments > 0) {
      throw new BadRequestException(
        `Cannot delete this session because it already has ${existing._count.appointments} booked patient(s). Pause or Close it instead.`,
      );
    }

    await this.prisma.doctorSession.delete({ where: { id } });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.userId,
        action: 'SESSION_DELETED',
        entityType: 'DoctorSession',
        entityId: id,
        ipAddress: getRequestIp(),
        beforeData: {
          doctorName: existing.doctor.fullName,
          label: existing.label,
          sessionDate: existing.sessionDate,
        },
      },
    });

    return { deleted: true, id };
  }
}

