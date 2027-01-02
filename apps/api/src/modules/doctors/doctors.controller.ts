import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Min, MinLength } from 'class-validator';
import {
  AllocationType,
  PaymentStatus,
  QueueStatus,
  RoleCode,
  SettlementFrequency,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { getRequestIp } from '../../common/utils/request-context';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';

class CreateDoctorDto {
  @IsString()
  fullName!: string;

  @IsOptional()
  @IsString()
  slmcNumber?: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsString()
  specialtyName?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultDoctorFee?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultClinicFee?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  avgConsultationMins?: number;

  @IsOptional()
  @IsEnum(SettlementFrequency)
  settlementFrequency?: SettlementFrequency;
}

class UpdateDoctorDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  slmcNumber?: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsString()
  specialtyName?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultDoctorFee?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultClinicFee?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  avgConsultationMins?: number;

  @IsOptional()
  @IsEnum(SettlementFrequency)
  settlementFrequency?: SettlementFrequency;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('doctors')
export class DoctorsController {
  constructor(private readonly prisma: PrismaService) {}

  private async resolveScopedDoctorId(
    user: AuthUser,
    tenantId: string,
    requestedDoctorId?: string,
  ): Promise<string> {
    const isAdminOrOwner = user.roles.some((r) =>
      ([RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER] as RoleCode[]).includes(r),
    );

    // Strict isolation: DOCTOR role can ONLY ever access their own doctor profile
    if (!isAdminOrOwner) {
      if (user.doctorId) return user.doctorId;
      const doc = await this.prisma.doctor.findFirst({
        where: { tenantId, userId: user.userId },
        select: { id: true },
      });
      if (!doc) throw new NotFoundException('Doctor profile not linked to this account');
      return doc.id;
    }

    if (requestedDoctorId) {
      const doc = await this.prisma.doctor.findFirst({
        where: { id: requestedDoctorId, tenantId },
        select: { id: true },
      });
      if (doc) return doc.id;
    }

    if (user.doctorId) return user.doctorId;
    const firstDoc = await this.prisma.doctor.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { fullName: 'asc' },
      select: { id: true },
    });
    if (!firstDoc) throw new NotFoundException('No doctors found in this clinic');
    return firstDoc.id;
  }

  @Roles(RoleCode.DOCTOR, RoleCode.CLINIC_OWNER, RoleCode.SUPER_ADMIN)
  @Get('me/analytics')
  async getMyAnalytics(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('doctorId') requestedDoctorId?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const doctorId = await this.resolveScopedDoctorId(user, tenantId, requestedDoctorId);

    const [doctor, tenant] = await Promise.all([
      this.prisma.doctor.findFirst({
        where: { id: doctorId, tenantId },
        include: {
          specialties: { include: { specialty: true } },
          branches: { include: { branch: { select: { id: true, name: true, code: true } } } },
        },
      }),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { currency: true, name: true },
      }),
    ]);
    if (!doctor) throw new NotFoundException('Doctor not found');

    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const tomorrowStart = new Date(todayStart.getTime() + 86400000);
    const weekStart = new Date(todayStart.getTime() - 6 * 86400000);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const rangeFrom = from ? new Date(`${from}T00:00:00.000Z`) : new Date(todayStart.getTime() - 29 * 86400000);
    const rangeToEnd = to
      ? new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86400000)
      : tomorrowStart;

    const [allAppointments, sessionsInRange, settlements] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          tenantId,
          session: { doctorId },
        },
        include: {
          patient: {
            select: {
              id: true,
              patientCode: true,
              fullName: true,
              mobile: true,
              gender: true,
            },
          },
          session: {
            select: {
              id: true,
              label: true,
              sessionDate: true,
              status: true,
              branch: { select: { name: true } },
            },
          },
          queueEntry: {
            select: {
              queueNumber: true,
              status: true,
              arrivedAt: true,
              startedAt: true,
              completedAt: true,
            },
          },
          consultation: {
            select: {
              durationSeconds: true,
              startedAt: true,
              endedAt: true,
            },
          },
          payments: {
            include: {
              allocations: true,
              refunds: true,
            },
            orderBy: { paidAt: 'desc' },
          },
          prescriptions: {
            include: {
              items: {
                select: {
                  id: true,
                  medicineName: true,
                  dosage: true,
                  frequency: true,
                  quantityPrescribed: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: [{ session: { sessionDate: 'desc' } }, { createdAt: 'desc' }],
      }),
      this.prisma.doctorSession.findMany({
        where: {
          tenantId,
          doctorId,
          sessionDate: { gte: rangeFrom, lt: rangeToEnd },
        },
        include: {
          branch: { select: { name: true } },
        },
        orderBy: [{ sessionDate: 'desc' }, { expectedStartTime: 'desc' }],
      }),
      this.prisma.doctorSettlement.findMany({
        where: { tenantId, doctorId },
        orderBy: { periodEnd: 'desc' },
        take: 50,
      }),
    ]);

    const getDoctorFeePortion = (appt: (typeof allAppointments)[number]): number => {
      const paidPayment = appt.payments.find(
        (p) => p.status === PaymentStatus.PAID || p.status === PaymentStatus.PARTIALLY_PAID,
      );
      if (paidPayment) {
        const alloc = paidPayment.allocations.find((a) => a.type === AllocationType.DOCTOR_FEE);
        if (alloc) return Number(alloc.amount);
      }
      return Number(appt.doctorFee || 0);
    };

    const getPaymentState = (appt: (typeof allAppointments)[number]) => {
      const hasPaid = appt.payments.some(
        (p) => p.status === PaymentStatus.PAID || p.status === PaymentStatus.PARTIALLY_PAID,
      );
      const hasRefunded = appt.payments.some((p) => p.status === PaymentStatus.REFUNDED);
      const primaryPayment = appt.payments[0];
      if (hasPaid) return { status: 'PAID' as const, method: primaryPayment?.method || 'CASH' };
      if (hasRefunded) return { status: 'REFUNDED' as const, method: primaryPayment?.method || 'CASH' };
      return { status: 'PENDING' as const, method: null };
    };

    let todayIncome = 0;
    let weekIncome = 0;
    let monthIncome = 0;
    let rangeIncome = 0;
    let allTimeIncome = 0;
    let pendingIncome = 0;
    let refundedAmount = 0;
    let refundedCount = 0;

    let totalBooked = 0;
    let totalPaid = 0;
    let totalCompleted = 0;
    let totalSkippedOrNoShow = 0;
    const durationSamplesSec: number[] = [];

    const paymentMethodBreakdown: Record<string, number> = {
      CASH: 0,
      CARD: 0,
      BANK_TRANSFER: 0,
      ONLINE_GATEWAY: 0,
    };

    const sessionMap = new Map<
      string,
      {
        id: string;
        sessionDate: Date;
        label: string;
        branchName: string;
        status: string;
        bookedCount: number;
        paidCount: number;
        completedCount: number;
        refundedCount: number;
        doctorIncome: number;
        durationsSec: number[];
      }
    >();

    for (const s of sessionsInRange) {
      sessionMap.set(s.id, {
        id: s.id,
        sessionDate: s.sessionDate,
        label: s.label,
        branchName: s.branch?.name || '',
        status: s.status,
        bookedCount: 0,
        paidCount: 0,
        completedCount: 0,
        refundedCount: 0,
        doctorIncome: 0,
        durationsSec: [],
      });
    }

    const patientMap = new Map<
      string,
      {
        patientId: string;
        patientCode: string;
        fullName: string;
        mobile: string;
        gender: string | null;
        visitCount: number;
        completedVisits: number;
        totalPaidDoctorFee: number;
        lastVisitDate: Date;
        visits: Array<{
          appointmentId: string;
          date: Date;
          sessionLabel: string;
          branchName: string;
          queueNumber: number | null;
          queueStatus: string;
          paymentStatus: string;
          paymentMethod: string | null;
          doctorFee: number;
          durationMins: number | null;
          notes: string | null;
          prescriptions: Array<{
            id: string;
            createdAt: Date;
            notes: string | null;
            items: Array<{
              id: string;
              medicineName: string;
              dosage: string | null;
              frequency: string | null;
              quantityPrescribed: number;
            }>;
          }>;
        }>;
      }
    >();

    for (const appt of allAppointments) {
      const sDate = new Date(appt.session.sessionDate);
      const { status: payStatus, method: payMethod } = getPaymentState(appt);
      const fee = getDoctorFeePortion(appt);
      const qStatus = appt.queueEntry?.status || 'BOOKED';
      const inRange = sDate >= rangeFrom && sDate < rangeToEnd;

      const durSec =
        appt.consultation?.durationSeconds ??
        (appt.queueEntry?.startedAt && appt.queueEntry?.completedAt
          ? Math.max(
              0,
              Math.round(
                (new Date(appt.queueEntry.completedAt).getTime() -
                  new Date(appt.queueEntry.startedAt).getTime()) /
                  1000,
              ),
            )
          : null);

      if (payStatus === 'PAID') {
        allTimeIncome += fee;
        if (sDate >= todayStart && sDate < tomorrowStart) todayIncome += fee;
        if (sDate >= weekStart && sDate < tomorrowStart) weekIncome += fee;
        if (sDate >= monthStart && sDate < tomorrowStart) monthIncome += fee;
      }

      if (inRange) {
        totalBooked += 1;
        if (payStatus === 'PAID') {
          rangeIncome += fee;
          totalPaid += 1;
          if (payMethod) {
            paymentMethodBreakdown[payMethod] = (paymentMethodBreakdown[payMethod] || 0) + fee;
          }
        } else if (payStatus === 'REFUNDED') {
          refundedAmount += Number(appt.doctorFee || 0);
          refundedCount += 1;
        } else if (qStatus !== QueueStatus.CANCELLED && qStatus !== QueueStatus.NO_SHOW) {
          pendingIncome += Number(appt.doctorFee || 0);
        }

        if (qStatus === QueueStatus.COMPLETED) totalCompleted += 1;
        if (qStatus === QueueStatus.SKIPPED || qStatus === QueueStatus.NO_SHOW) {
          totalSkippedOrNoShow += 1;
        }
        if (durSec && durSec > 0) durationSamplesSec.push(durSec);

        const sBucket = sessionMap.get(appt.session.id);
        if (sBucket) {
          sBucket.bookedCount += 1;
          if (payStatus === 'PAID') {
            sBucket.paidCount += 1;
            sBucket.doctorIncome += fee;
          } else if (payStatus === 'REFUNDED') {
            sBucket.refundedCount += 1;
          }
          if (qStatus === QueueStatus.COMPLETED) sBucket.completedCount += 1;
          if (durSec && durSec > 0) sBucket.durationsSec.push(durSec);
        }
      }

      // Build doctor-scoped patient history (all-time with THIS doctor)
      let pBucket = patientMap.get(appt.patient.id);
      if (!pBucket) {
        pBucket = {
          patientId: appt.patient.id,
          patientCode: appt.patient.patientCode,
          fullName: appt.patient.fullName,
          mobile: appt.patient.mobile,
          gender: appt.patient.gender,
          visitCount: 0,
          completedVisits: 0,
          totalPaidDoctorFee: 0,
          lastVisitDate: sDate,
          visits: [],
        };
        patientMap.set(appt.patient.id, pBucket);
      }
      pBucket.visitCount += 1;
      if (qStatus === QueueStatus.COMPLETED) pBucket.completedVisits += 1;
      if (payStatus === 'PAID') pBucket.totalPaidDoctorFee += fee;
      if (sDate > pBucket.lastVisitDate) pBucket.lastVisitDate = sDate;
      pBucket.visits.push({
        appointmentId: appt.id,
        date: sDate,
        sessionLabel: appt.session.label,
        branchName: appt.session.branch?.name || '',
        queueNumber: appt.queueEntry?.queueNumber ?? null,
        queueStatus: qStatus,
        paymentStatus: payStatus,
        paymentMethod: payMethod,
        doctorFee: payStatus === 'PAID' ? fee : Number(appt.doctorFee || 0),
        durationMins: durSec ? Math.max(1, Math.round(durSec / 60)) : null,
        notes: appt.notes || null,
        prescriptions: appt.prescriptions.map((rx) => ({
          id: rx.id,
          createdAt: rx.createdAt,
          notes: rx.notes || null,
          items: rx.items,
        })),
      });
    }

    const settledTotal = settlements
      .filter((s) => s.paidAt !== null)
      .reduce((acc, s) => acc + Number(s.netPayable || 0), 0);

    const avgConsultationMins =
      durationSamplesSec.length > 0
        ? Math.max(
            1,
            Math.round(
              (durationSamplesSec.reduce((a, b) => a + b, 0) / durationSamplesSec.length / 60) * 10,
            ) / 10,
          )
        : doctor.avgConsultationMins;

    const totalSessions = sessionsInRange.length;
    const avgPatientsPerSession =
      totalSessions > 0 ? Math.round((totalPaid / totalSessions) * 10) / 10 : 0;
    const avgIncomePerSession = totalSessions > 0 ? Math.round(rangeIncome / totalSessions) : 0;
    const avgIncomePerPatient = totalPaid > 0 ? Math.round(rangeIncome / totalPaid) : 0;
    const completionRatePct = totalPaid > 0 ? Math.round((totalCompleted / totalPaid) * 100) : 0;

    const patientsList = Array.from(patientMap.values()).sort(
      (a, b) => b.lastVisitDate.getTime() - a.lastVisitDate.getTime(),
    );
    const repeatPatientsCount = patientsList.filter((p) => p.visitCount > 1).length;
    const repeatPatientRatePct =
      patientsList.length > 0 ? Math.round((repeatPatientsCount / patientsList.length) * 100) : 0;

    const sessionsBreakdown = Array.from(sessionMap.values()).map((s) => ({
      id: s.id,
      sessionDate: s.sessionDate,
      label: s.label,
      branchName: s.branchName,
      status: s.status,
      bookedCount: s.bookedCount,
      paidCount: s.paidCount,
      completedCount: s.completedCount,
      refundedCount: s.refundedCount,
      doctorIncome: s.doctorIncome,
      avgConsultMins:
        s.durationsSec.length > 0
          ? Math.max(
              1,
              Math.round(
                (s.durationsSec.reduce((a, b) => a + b, 0) / s.durationsSec.length / 60) * 10,
              ) / 10,
            )
          : null,
    }));

    return {
      doctor: {
        id: doctor.id,
        fullName: doctor.fullName,
        slmcNumber: doctor.slmcNumber,
        defaultDoctorFee: Number(doctor.defaultDoctorFee),
        avgConsultationMins: doctor.avgConsultationMins,
        settlementFrequency: doctor.settlementFrequency,
        specialties: doctor.specialties.map((s) => s.specialty.name),
        currency: tenant?.currency || 'LKR',
      },
      range: {
        from: rangeFrom.toISOString().slice(0, 10),
        to: new Date(rangeToEnd.getTime() - 86400000).toISOString().slice(0, 10),
      },
      summary: {
        todayIncome,
        weekIncome,
        monthIncome,
        rangeIncome,
        allTimeIncome,
        pendingIncome,
        refundedAmount,
        refundedCount,
        settledTotal,
        unsettledBalance: Math.max(0, allTimeIncome - settledTotal),
        paymentMethodBreakdown,
      },
      averages: {
        avgConsultationMins,
        avgPatientsPerSession,
        avgIncomePerSession,
        avgIncomePerPatient,
        totalSessions,
        totalBooked,
        totalPaid,
        totalCompleted,
        totalSkippedOrNoShow,
        completionRatePct,
        uniquePatients: patientsList.length,
        repeatPatientsCount,
        repeatPatientRatePct,
      },
      sessionsBreakdown,
      settlements: settlements.map((s) => ({
        id: s.id,
        periodStart: s.periodStart,
        periodEnd: s.periodEnd,
        grossAmount: Number(s.grossAmount),
        deductions: Number(s.deductions),
        netPayable: Number(s.netPayable),
        paidAt: s.paidAt,
        reference: s.reference,
        notes: s.notes,
      })),
      patients: patientsList,
    };
  }

  @Roles(RoleCode.DOCTOR, RoleCode.CLINIC_OWNER, RoleCode.SUPER_ADMIN)
  @Get('me/patient/:patientId/history')
  async getMyPatientHistory(
    @CurrentUser() user: AuthUser,
    @Param('patientId') patientId: string,
    @Query('doctorId') requestedDoctorId?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const doctorId = await this.resolveScopedDoctorId(user, tenantId, requestedDoctorId);

    const appointments = await this.prisma.appointment.findMany({
      where: {
        tenantId,
        patientId,
        session: { doctorId },
      },
      include: {
        session: {
          select: {
            label: true,
            sessionDate: true,
            branch: { select: { name: true } },
          },
        },
        queueEntry: { select: { queueNumber: true, status: true } },
        consultation: { select: { durationSeconds: true } },
        prescriptions: {
          include: {
            items: {
              select: {
                id: true,
                medicineName: true,
                dosage: true,
                frequency: true,
                quantityPrescribed: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: [{ session: { sessionDate: 'desc' } }, { createdAt: 'desc' }],
      take: 25,
    });

    this.prisma.auditLog
      .create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'PATIENT_VIEWED',
          entityType: 'Patient',
          entityId: patientId,
          ipAddress: getRequestIp(),
          afterData: {
            doctorId,
            source: 'DOCTOR_PATIENT_HISTORY',
          },
        },
      })
      .catch(() => {});

    return {
      totalVisits: appointments.length,
      visits: appointments.map((a) => ({
        appointmentId: a.id,
        date: a.session.sessionDate,
        sessionLabel: a.session.label,
        branchName: a.session.branch?.name || '',
        queueNumber: a.queueEntry?.queueNumber ?? null,
        queueStatus: a.queueEntry?.status || 'BOOKED',
        durationMins: a.consultation?.durationSeconds
          ? Math.max(1, Math.round(a.consultation.durationSeconds / 60))
          : null,
        notes: a.notes || null,
        prescriptions: a.prescriptions,
      })),
    };
  }

  @Get()
  async findAll(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.prisma.doctor.findMany({
      where: { tenantId },
      include: {
        user: { select: { id: true, email: true, isActive: true } },
        specialties: { include: { specialty: true } },
        branches: { include: { branch: { select: { id: true, name: true, code: true } } } },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @RequirePermissions('doctors.manage')
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateDoctorDto) {
    const tenantId = await resolveTenantId(user, this.prisma);

    return this.prisma.$transaction(async (tx) => {
      const targetBranchId =
        dto.branchId ||
        (await tx.branch.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' } }))?.id;

      let userId: string | undefined;
      if (dto.email && dto.password) {
        const normalizedEmail = dto.email.toLowerCase().trim();
        const existingUser = await tx.user.findUnique({ where: { email: normalizedEmail } });
        if (existingUser) {
          throw new BadRequestException(`Email ${normalizedEmail} is already in use`);
        }

        const passwordHash = await bcrypt.hash(dto.password, 10);
        const createdUser = await tx.user.create({
          data: {
            tenantId,
            fullName: dto.fullName.trim(),
            email: normalizedEmail,
            mobile: dto.mobile,
            passwordHash,
          },
        });
        userId = createdUser.id;

        const doctorRole = await tx.role.findUnique({ where: { code: RoleCode.DOCTOR } });
        if (doctorRole) {
          await tx.userRole.create({
            data: {
              userId: createdUser.id,
              roleId: doctorRole.id,
              branchId: targetBranchId ?? null,
            },
          });
        }
      }

      const doctor = await tx.doctor.create({
        data: {
          tenantId,
          userId,
          fullName: dto.fullName.trim(),
          slmcNumber: dto.slmcNumber?.trim() || null,
          mobile: dto.mobile?.trim() || null,
          email: dto.email?.toLowerCase().trim() || null,
          defaultDoctorFee: dto.defaultDoctorFee ?? 2500,
          defaultClinicFee: dto.defaultClinicFee ?? 500,
          avgConsultationMins: dto.avgConsultationMins ?? 5,
          settlementFrequency: dto.settlementFrequency ?? SettlementFrequency.WEEKLY,
        },
      });

      if (dto.specialtyName?.trim()) {
        const specialty = await tx.specialty.upsert({
          where: { tenantId_name: { tenantId, name: dto.specialtyName.trim() } },
          update: {},
          create: { tenantId, name: dto.specialtyName.trim() },
        });
        await tx.doctorSpecialty.create({
          data: { doctorId: doctor.id, specialtyId: specialty.id },
        });
      }

      if (targetBranchId) {
        await tx.doctorBranch.create({
          data: { doctorId: doctor.id, branchId: targetBranchId },
        });
      }

      return tx.doctor.findUnique({
        where: { id: doctor.id },
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          specialties: { include: { specialty: true } },
          branches: { include: { branch: { select: { id: true, name: true, code: true } } } },
        },
      });
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @RequirePermissions('doctors.manage')
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateDoctorDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);

    const existing = await this.prisma.doctor.findFirst({
      where: { id, tenantId },
      include: { user: true },
    });
    if (!existing) throw new NotFoundException('Doctor not found');

    return this.prisma.$transaction(async (tx) => {
      const normalizedEmail = dto.email?.toLowerCase().trim();
      let linkedUserId = existing.userId;

      if (linkedUserId) {
        // Update existing login account email / password / name
        const userUpdate: any = {};
        if (dto.fullName?.trim()) userUpdate.fullName = dto.fullName.trim();
        if (dto.mobile !== undefined) userUpdate.mobile = dto.mobile.trim() || null;
        if (dto.isActive !== undefined) userUpdate.isActive = dto.isActive;

        if (normalizedEmail && normalizedEmail !== existing.user?.email) {
          const emailTaken = await tx.user.findUnique({ where: { email: normalizedEmail } });
          if (emailTaken && emailTaken.id !== linkedUserId) {
            throw new BadRequestException(`Email ${normalizedEmail} is already in use`);
          }
          userUpdate.email = normalizedEmail;
        }

        if (dto.password) {
          userUpdate.passwordHash = await bcrypt.hash(dto.password, 10);
        }

        if (Object.keys(userUpdate).length > 0) {
          await tx.user.update({
            where: { id: linkedUserId },
            data: userUpdate,
          });
        }
      } else if (dto.password) {
        // Doctor had no login account yet — create one now
        const accountEmail = normalizedEmail || existing.email?.toLowerCase().trim();
        if (!accountEmail) {
          throw new BadRequestException('Email is required to create a doctor login account');
        }
        const emailTaken = await tx.user.findUnique({ where: { email: accountEmail } });
        if (emailTaken) {
          throw new BadRequestException(`Email ${accountEmail} is already in use`);
        }

        const passwordHash = await bcrypt.hash(dto.password, 10);
        const createdUser = await tx.user.create({
          data: {
            tenantId,
            fullName: dto.fullName?.trim() || existing.fullName,
            email: accountEmail,
            mobile: dto.mobile?.trim() || existing.mobile,
            passwordHash,
          },
        });
        linkedUserId = createdUser.id;

        const targetBranchId =
          dto.branchId ||
          (await tx.branch.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' } }))?.id;
        const doctorRole = await tx.role.findUnique({ where: { code: RoleCode.DOCTOR } });
        if (doctorRole) {
          await tx.userRole.create({
            data: {
              userId: createdUser.id,
              roleId: doctorRole.id,
              branchId: targetBranchId ?? null,
            },
          });
        }
      }

      await tx.doctor.update({
        where: { id },
        data: {
          userId: linkedUserId,
          fullName: dto.fullName?.trim() ?? existing.fullName,
          slmcNumber: dto.slmcNumber !== undefined ? dto.slmcNumber.trim() || null : existing.slmcNumber,
          mobile: dto.mobile !== undefined ? dto.mobile.trim() || null : existing.mobile,
          email: normalizedEmail !== undefined ? normalizedEmail || null : existing.email,
          defaultDoctorFee: dto.defaultDoctorFee ?? existing.defaultDoctorFee,
          defaultClinicFee: dto.defaultClinicFee ?? existing.defaultClinicFee,
          avgConsultationMins: dto.avgConsultationMins ?? existing.avgConsultationMins,
          settlementFrequency: dto.settlementFrequency ?? existing.settlementFrequency,
          isActive: dto.isActive ?? existing.isActive,
        },
      });

      if (dto.specialtyName !== undefined) {
        await tx.doctorSpecialty.deleteMany({ where: { doctorId: id } });
        if (dto.specialtyName.trim()) {
          const specialty = await tx.specialty.upsert({
            where: { tenantId_name: { tenantId, name: dto.specialtyName.trim() } },
            update: {},
            create: { tenantId, name: dto.specialtyName.trim() },
          });
          await tx.doctorSpecialty.create({
            data: { doctorId: id, specialtyId: specialty.id },
          });
        }
      }

      if (dto.branchId) {
        await tx.doctorBranch.upsert({
          where: { doctorId_branchId: { doctorId: id, branchId: dto.branchId } },
          update: {},
          create: { doctorId: id, branchId: dto.branchId },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'DOCTOR_UPDATED',
          entityType: 'Doctor',
          entityId: id,
          ipAddress: getRequestIp(),
          afterData: {
            fullName: dto.fullName ?? existing.fullName,
            email: normalizedEmail ?? existing.email,
            passwordChanged: Boolean(dto.password),
          },
        },
      });

      return tx.doctor.findUnique({
        where: { id },
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          specialties: { include: { specialty: true } },
          branches: { include: { branch: { select: { id: true, name: true, code: true } } } },
        },
      });
    });
  }
}

