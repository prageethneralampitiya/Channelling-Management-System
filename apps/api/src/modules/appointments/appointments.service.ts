import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AllocationType,
  AppointmentStatus,
  BookingSource,
  CheckInMethod,
  OnlinePaymentPolicy,
  PaymentMethod,
  PaymentStatus,
  QueueStatus,
  SessionStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { SmsService } from '../sms/sms.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import { assertBranchAccess } from '../../common/utils/tenant-scope';
import {
  generateNextPatientCode,
  retryOnUniqueConflict,
} from '../../common/utils/code-generator';
import { getRequestIp } from '../../common/utils/request-context';

export interface CreateBookingInput {
  sessionId: string;
  patientId?: string;
  patientName?: string;
  patientMobile?: string;
  bookingSource: BookingSource;
  checkInImmediately?: boolean;
  paymentMethod?: PaymentMethod;
  markPaid?: boolean;
  discountAmount?: number;
  notes?: string;
  createdByUserId?: string;
  actor?: AuthUser;
}

function compareWaitingPriority(
  a: { manualOrder: number | null; queueNumber: number },
  b: { manualOrder: number | null; queueNumber: number },
): number {
  if (a.manualOrder !== null && b.manualOrder !== null) {
    if (a.manualOrder !== b.manualOrder) return a.manualOrder - b.manualOrder;
  } else if (a.manualOrder !== null) {
    return -1;
  } else if (b.manualOrder !== null) {
    return 1;
  }
  return a.queueNumber - b.queueNumber;
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    private readonly smsService: SmsService,
  ) {}

  async createBooking(tenantId: string | null, input: CreateBookingInput) {
    const result = await retryOnUniqueConflict(() =>
      this.prisma.$transaction(async (tx) => {
        // 1. Load & validate session
        const session = await tx.doctorSession.findFirst({
          where: {
            id: input.sessionId,
            ...(tenantId ? { tenantId } : {}),
          },
          include: {
            doctor: true,
            branch: true,
            tenant: { select: { name: true, currency: true } },
          },
        });

        if (!session) throw new NotFoundException('Doctor session not found');
        if (input.actor) {
          assertBranchAccess(input.actor, session.branchId);
        }
        if (
          session.status === SessionStatus.CLOSED ||
          session.status === SessionStatus.CANCELLED ||
          session.status === SessionStatus.PAUSED
        ) {
          throw new BadRequestException(`Session is currently ${session.status}`);
        }

        // 2. Atomic slot reservation + sequential per-doctor-session queue number (1, 2, 3...)
        // maxPatients === 0 means unlimited (no booking limit)
        const reserved = await tx.doctorSession.updateMany({
          where: {
            id: session.id,
            ...(session.maxPatients > 0 ? { bookedCount: { lt: session.maxPatients } } : {}),
          },
          data: {
            bookedCount: { increment: 1 },
            nextQueueNumber: { increment: 1 },
          },
        });

        if (reserved.count === 0) {
          throw new BadRequestException('This doctor session has reached maximum booking capacity');
        }

        const refreshedSession = await tx.doctorSession.findUniqueOrThrow({
          where: { id: session.id },
        });
        const allocatedQueueNumber = refreshedSession.nextQueueNumber - 1;

        // 3. Resolve or create patient (prevent unnecessary duplication by mobile)
        let patientId = input.patientId;
        if (patientId) {
          const existing = await tx.patient.findFirst({
            where: { id: patientId, tenantId: session.tenantId },
            select: { id: true },
          });
          if (!existing) {
            throw new NotFoundException('Patient not found');
          }
        } else {
          if (!input.patientName || !input.patientMobile) {
            throw new BadRequestException('Patient name and mobile number are required');
          }
          const existingPatient = await tx.patient.findFirst({
            where: {
              tenantId: session.tenantId,
              mobile: input.patientMobile.trim(),
              fullName: { equals: input.patientName.trim(), mode: 'insensitive' },
            },
          });
          if (existingPatient) {
            patientId = existingPatient.id;
          } else {
            const patientCode = await generateNextPatientCode(tx, session.tenantId);
            const createdPatient = await tx.patient.create({
              data: {
                tenantId: session.tenantId,
                patientCode,
                fullName: input.patientName.trim(),
                mobile: input.patientMobile.trim(),
              },
            });
            patientId = createdPatient.id;
          }
        }

        // 4. Calculate fees (Doctor Fee + Clinic Service Charge - Discount)
        const doctorFee = Number(session.doctor.defaultDoctorFee);
        const clinicServiceFee = Number(
          session.doctor.defaultClinicFee ?? session.branch.defaultServiceCharge,
        );
        const rawTotal = doctorFee + clinicServiceFee;
        const discountAmount = Math.min(Math.max(0, input.discountAmount ?? 0), rawTotal);
        const totalPayable = Math.max(0, rawTotal - discountAmount);

        const qrToken = `QR-${randomBytes(6).toString('hex').toUpperCase()}`;
        const channelChitNumber = `CH-${Date.now().toString(36).toUpperCase()}-${allocatedQueueNumber}`;

        const isArrivedNow =
          input.bookingSource === BookingSource.WALK_IN || Boolean(input.checkInImmediately);
        const isPaidNow = Boolean(input.markPaid && input.paymentMethod) || totalPayable === 0;
        // Only paid + arrived patients enter the active clinic queue (WAITING).
        // Unpaid bookings stay in BOOKED (waiting list) until paid & checked in.
        const canEnterClinicQueueNow = isArrivedNow && isPaidNow;

        const requiresOnlinePayment =
          input.bookingSource === BookingSource.ONLINE &&
          session.onlinePaymentPolicy !== OnlinePaymentPolicy.PAY_AT_RECEPTION;

        const requiredOnlineAmount = !requiresOnlinePayment
          ? 0
          : session.onlinePaymentPolicy === OnlinePaymentPolicy.FULL_PAYMENT
            ? totalPayable
            : Math.min(
                clinicServiceFee > 0 ? clinicServiceFee : Math.round(totalPayable * 0.25),
                totalPayable,
              );

        const gatewayRef =
          requiresOnlinePayment && requiredOnlineAmount > 0
            ? `PGW-${randomBytes(6).toString('hex').toUpperCase()}`
            : null;

        // 5. Create appointment + independent QueueEntry
        const appointment = await tx.appointment.create({
          data: {
            tenantId: session.tenantId,
            branchId: session.branchId,
            sessionId: session.id,
            patientId,
            channelChitNumber,
            qrToken,
            bookingSource: input.bookingSource,
            status: requiresOnlinePayment
              ? AppointmentStatus.PENDING_PAYMENT
              : canEnterClinicQueueNow
                ? AppointmentStatus.CHECKED_IN
                : AppointmentStatus.CONFIRMED,
            doctorFee,
            clinicServiceFee,
            discountAmount,
            totalPayable,
            notes: input.notes?.trim() || null,
            createdByUserId: input.createdByUserId,
          },
          include: {
            patient: true,
          },
        });

        const queueEntry = await tx.queueEntry.create({
          data: {
            tenantId: session.tenantId,
            branchId: session.branchId,
            sessionId: session.id,
            appointmentId: appointment.id,
            patientId,
            queueNumber: allocatedQueueNumber,
            status: canEnterClinicQueueNow ? QueueStatus.WAITING : QueueStatus.BOOKED,
            arrivedAt: canEnterClinicQueueNow ? new Date() : null,
            checkedInVia: canEnterClinicQueueNow
              ? input.bookingSource === BookingSource.WALK_IN
                ? CheckInMethod.WALK_IN
                : CheckInMethod.MANUAL
              : null,
          },
        });

        // 6. Online gateway pending payment OR immediate staff payment
        if (requiresOnlinePayment && requiredOnlineAmount > 0 && gatewayRef) {
          await tx.payment.create({
            data: {
              tenantId: session.tenantId,
              branchId: session.branchId,
              appointmentId: appointment.id,
              amount: requiredOnlineAmount,
              method: PaymentMethod.ONLINE_GATEWAY,
              status: PaymentStatus.PENDING,
              gatewayRef,
            },
          });
        } else if (input.markPaid && input.paymentMethod) {
          const allocations: { type: AllocationType; amount: number }[] = [
            { type: AllocationType.DOCTOR_FEE, amount: doctorFee },
            { type: AllocationType.CLINIC_SERVICE_CHARGE, amount: clinicServiceFee },
          ];
          if (discountAmount > 0) {
            allocations.push({ type: AllocationType.DISCOUNT, amount: discountAmount });
          }

          await tx.payment.create({
            data: {
              tenantId: session.tenantId,
              branchId: session.branchId,
              appointmentId: appointment.id,
              amount: totalPayable,
              method: input.paymentMethod,
              status: PaymentStatus.PAID,
              receivedById: input.createdByUserId,
              allocations: {
                create: allocations,
              },
            },
          });
        }

        return {
          appointment,
          queueEntry,
          session,
          requiresOnlinePayment,
          requiredOnlineAmount,
          gatewayRef,
        };
      }),
    );

    await this.queueService.recalculateAndBroadcast(
      result.session.tenantId,
      result.session.branchId,
      result.session.id,
    );

    // Send chit registration confirmation SMS (non-blocking — never fails the booking)
    let smsStatus: { ok: boolean; mode: 'LIVE' | 'DEMO' | 'SKIPPED'; error?: string } = {
      ok: false,
      mode: 'SKIPPED',
    };
    try {
      smsStatus = await this.smsService.sendBookingConfirmationSms({
        tenantId: result.session.tenantId,
        clinicName: result.session.tenant.name,
        patientName: result.appointment.patient.fullName,
        patientMobile: result.appointment.patient.mobile,
        doctorName: result.session.doctor.fullName,
        sessionLabel: result.session.label,
        sessionDate: result.session.sessionDate,
        sessionStartTime: result.session.expectedStartTime,
        sessionEndTime: result.session.sessionEndTime,
        queueNumber: result.queueEntry.queueNumber,
        channelChitNumber: result.appointment.channelChitNumber,
        qrToken: result.appointment.qrToken,
        currency: result.session.tenant.currency || 'LKR',
        totalPayable: Number(result.appointment.totalPayable),
        isPaid: Boolean(input.markPaid && input.paymentMethod),
      });
    } catch {
      // Never fail a booking due to SMS error
    }

    return {
      appointmentId: result.appointment.id,
      appointmentStatus: result.appointment.status,
      channelChitNumber: result.appointment.channelChitNumber,
      qrToken: result.appointment.qrToken,
      queueNumber: result.queueEntry.queueNumber,
      queueStatus: result.queueEntry.status,
      doctorName: result.session.doctor.fullName,
      patientName: result.appointment.patient.fullName,
      doctorFee: Number(result.appointment.doctorFee),
      clinicServiceFee: Number(result.appointment.clinicServiceFee),
      discountAmount: Number(result.appointment.discountAmount),
      totalPayable: Number(result.appointment.totalPayable),
      onlinePaymentPolicy: result.session.onlinePaymentPolicy,
      requiresOnlinePayment: result.requiresOnlinePayment,
      requiredOnlineAmount: result.requiredOnlineAmount,
      balanceAfterOnline: Math.max(
        0,
        Number(result.appointment.totalPayable) - result.requiredOnlineAmount,
      ),
      gatewayRef: result.gatewayRef,
      smsSent: smsStatus.ok,
      smsMode: smsStatus.mode,
    };
  }

  async cancelBooking(
    tenantId: string,
    appointmentId: string,
    actor: AuthUser,
    reason?: string,
  ) {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, tenantId },
      include: {
        queueEntry: true,
        session: true,
        payments: {
          where: { status: { in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_PAID] } },
          select: { amount: true },
        },
      },
    });

    if (!appointment) throw new NotFoundException('Appointment not found');
    assertBranchAccess(actor, appointment.branchId);

    if (appointment.status === AppointmentStatus.CANCELLED) {
      throw new BadRequestException('Appointment is already cancelled');
    }
    if (appointment.status === AppointmentStatus.COMPLETED) {
      throw new BadRequestException('Completed appointments cannot be cancelled');
    }
    const netPaid = appointment.payments.reduce((sum, p) => sum + Number(p.amount), 0);
    if (netPaid > 0) {
      throw new BadRequestException(
        'Cannot cancel a paid appointment — please use Refund instead.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const updatedNotes = reason?.trim()
        ? appointment.notes
          ? `${appointment.notes}\nCancelled: ${reason.trim()}`
          : `Cancelled: ${reason.trim()}`
        : appointment.notes;

      await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: AppointmentStatus.CANCELLED,
          notes: updatedNotes,
        },
      });

      if (appointment.queueEntry && appointment.queueEntry.status !== QueueStatus.COMPLETED) {
        await tx.queueEntry.update({
          where: { id: appointment.queueEntry.id },
          data: { status: QueueStatus.CANCELLED },
        });
      }

      await tx.doctorSession.updateMany({
        where: {
          id: appointment.sessionId,
          bookedCount: { gt: 0 },
        },
        data: { bookedCount: { decrement: 1 } },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: actor.userId,
          action: 'APPOINTMENT_CANCELLED',
          entityType: 'Appointment',
          entityId: appointment.id,
          ipAddress: getRequestIp(),
          beforeData: {
            status: appointment.status,
            queueStatus: appointment.queueEntry?.status ?? null,
          },
          afterData: {
            status: AppointmentStatus.CANCELLED,
            reason: reason?.trim() || null,
          },
        },
      });
    });

    await this.queueService.recalculateAndBroadcast(
      tenantId,
      appointment.branchId,
      appointment.sessionId,
    );

    return { cancelled: true, appointmentId: appointment.id };
  }

  async lookupPublicBooking(rawQuery?: string) {
    const query = rawQuery?.trim();
    if (!query) {
      throw new BadRequestException('Please enter the mobile number used to book');
    }

    const digits = query.replace(/\D/g, '');
    const isPhoneLike = digits.length >= 9 && !query.toUpperCase().startsWith('QR-') && !query.toUpperCase().startsWith('CH-');
    const last9 = isPhoneLike ? digits.slice(-9) : '';

    const includeSpec = {
      tenant: { select: { name: true, currency: true } },
      branch: { select: { name: true } },
      patient: { select: { fullName: true, mobile: true } },
      session: {
        include: {
          doctor: {
            select: {
              fullName: true,
              specialties: { include: { specialty: { select: { name: true } } } },
            },
          },
        },
      },
      queueEntry: true,
      payments: {
        include: { refunds: true },
        orderBy: { createdAt: 'desc' as const },
      },
    };

    const appointment = isPhoneLike
      ? await (async () => {
          // Find the patient's most recent non-cancelled booking matching this mobile number
          const candidates = await this.prisma.appointment.findMany({
            where: {
              status: { not: AppointmentStatus.CANCELLED },
              patient: {
                OR: [
                  { mobile: { equals: query, mode: 'insensitive' } },
                  { mobile: { endsWith: last9 } },
                  { mobile: { contains: last9 } },
                ],
              },
            },
            include: includeSpec,
            orderBy: { createdAt: 'desc' },
            take: 10,
          });

          // Prefer an active/upcoming session (not yet completed), otherwise return the latest booking
          return (
            candidates.find(
              (c) =>
                c.queueEntry?.status !== QueueStatus.COMPLETED &&
                c.queueEntry?.status !== QueueStatus.CANCELLED &&
                c.queueEntry?.status !== QueueStatus.NO_SHOW,
            ) ||
            candidates[0] ||
            null
          );
        })()
      : await this.prisma.appointment.findFirst({
          where: {
            OR: [
              { qrToken: { equals: query, mode: 'insensitive' } },
              { channelChitNumber: { equals: query, mode: 'insensitive' } },
            ],
          },
          include: includeSpec,
        });

    if (!appointment) {
      throw new NotFoundException(
        'No booking found for this mobile number. Please check the number and try again.',
      );
    }

    const paidAmount = appointment.payments
      .filter((p) => p.status === PaymentStatus.PAID || p.status === PaymentStatus.PARTIALLY_PAID)
      .reduce((sum, p) => {
        const refunded = p.refunds.reduce((rs, r) => rs + Number(r.amount), 0);
        return sum + Math.max(0, Number(p.amount) - refunded);
      }, 0);
    const totalPayable = Number(appointment.totalPayable);
    const balanceDue = Math.max(0, totalPayable - paidAmount);
    const pendingOnline = appointment.payments.find(
      (p) => p.method === PaymentMethod.ONLINE_GATEWAY && p.status === PaymentStatus.PENDING,
    );
    const derivedPaymentStatus =
      balanceDue <= 0 && paidAmount > 0
        ? 'PAID'
        : paidAmount > 0 && balanceDue > 0
          ? 'PARTIALLY_PAID'
          : appointment.payments[0]?.status ?? 'PENDING';

    const activeEntries = await this.prisma.queueEntry.findMany({
      where: {
        sessionId: appointment.sessionId,
        status: {
          in: [QueueStatus.IN_CONSULTATION, QueueStatus.CALLED, QueueStatus.WAITING],
        },
      },
      select: { id: true, queueNumber: true, manualOrder: true, status: true },
      orderBy: { queueNumber: 'asc' },
    });

    const currentEntry =
      activeEntries.find((e) => e.status === QueueStatus.IN_CONSULTATION) ??
      activeEntries.find((e) => e.status === QueueStatus.CALLED) ??
      null;

    const waitingEntries = activeEntries
      .filter((e) => e.status === QueueStatus.WAITING)
      .sort(compareWaitingPriority);

    let patientsAhead = 0;
    const myStatus = appointment.queueEntry?.status;
    if (myStatus === QueueStatus.WAITING && appointment.queueEntry) {
      const idx = waitingEntries.findIndex((e) => e.id === appointment.queueEntry!.id);
      patientsAhead = idx >= 0 ? idx : 0;
    } else if (myStatus === QueueStatus.BOOKED) {
      patientsAhead = waitingEntries.length;
    }

    const maskPersonName = (raw: string) => {
      const parts = String(raw || '').trim().split(/\s+/).filter(Boolean);
      if (parts.length === 0) return 'Patient';
      return parts
        .map((part) => {
          if (part.length <= 2) return `${part[0]}*`;
          if (part.length <= 4) return `${part.slice(0, 1)}${'*'.repeat(part.length - 2)}${part.slice(-1)}`;
          return `${part.slice(0, 2)}${'*'.repeat(Math.min(4, part.length - 3))}${part.slice(-1)}`;
        })
        .join(' ');
    };

    const maskCode = (raw: string) => {
      const s = String(raw || '').trim();
      if (s.length <= 4) return '****';
      return `****${s.slice(-4)}`;
    };

    // Phone-only lookups mask PII (full name, QR token, chit code, financial breakdown)
    // so strangers cannot harvest patient details by enumerating mobile numbers.
    return {
      appointmentId: isPhoneLike ? undefined : appointment.id,
      channelChitNumber: isPhoneLike
        ? maskCode(appointment.channelChitNumber)
        : appointment.channelChitNumber,
      qrToken: isPhoneLike ? '' : appointment.qrToken,
      bookingStatus: appointment.status,
      queueNumber: appointment.queueEntry?.queueNumber ?? null,
      queueStatus: appointment.queueEntry?.status ?? null,
      estimatedTime:
        appointment.queueEntry?.estimatedTime ?? appointment.session.expectedStartTime,
      currentQueueNumber: currentEntry?.queueNumber ?? null,
      patientsAhead,
      delayMinutes: appointment.session.delayMinutes,
      sessionStatus: appointment.session.status,
      sessionLabel: appointment.session.label,
      sessionDate: appointment.session.sessionDate,
      expectedStartTime: appointment.session.expectedStartTime,
      doctorName: appointment.session.doctor.fullName,
      specialty: appointment.session.doctor.specialties[0]?.specialty.name ?? 'Consultant',
      branchName: appointment.branch.name,
      clinicName: appointment.tenant.name,
      patientName: isPhoneLike
        ? maskPersonName(appointment.patient.fullName)
        : appointment.patient.fullName,
      doctorFee: isPhoneLike ? 0 : Number(appointment.doctorFee),
      clinicServiceFee: isPhoneLike ? 0 : Number(appointment.clinicServiceFee),
      discountAmount: isPhoneLike ? 0 : Number(appointment.discountAmount),
      totalPayable: isPhoneLike ? 0 : totalPayable,
      paidAmount: isPhoneLike ? 0 : paidAmount,
      balanceDue: isPhoneLike ? 0 : balanceDue,
      onlinePaymentPolicy: appointment.session.onlinePaymentPolicy,
      pendingGatewayRef: isPhoneLike ? null : pendingOnline?.gatewayRef ?? null,
      pendingOnlineAmount: isPhoneLike ? 0 : pendingOnline ? Number(pendingOnline.amount) : 0,
      paymentStatus: derivedPaymentStatus,
    };
  }
}

