import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AllocationType,
  AppointmentStatus,
  BookingSource,
  CheckInMethod,
  PaymentMethod,
  PaymentStatus,
  QueueStatus,
  SessionStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import { assertBranchAccess } from '../../common/utils/tenant-scope';
import {
  generateNextPatientCode,
  retryOnUniqueConflict,
} from '../../common/utils/code-generator';

export interface CreateBookingInput {
  sessionId: string;
  patientId?: string;
  patientName?: string;
  patientMobile?: string;
  bookingSource: BookingSource;
  checkInImmediately?: boolean;
  paymentMethod?: PaymentMethod;
  markPaid?: boolean;
  createdByUserId?: string;
  actor?: AuthUser;
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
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
          include: { doctor: true, branch: true },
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
        const reserved = await tx.doctorSession.updateMany({
          where: {
            id: session.id,
            bookedCount: { lt: session.maxPatients },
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
        if (!patientId) {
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

        // 4. Calculate fees (Doctor Fee + Clinic Service Charge)
        const doctorFee = Number(session.doctor.defaultDoctorFee);
        const clinicServiceFee = Number(
          session.doctor.defaultClinicFee ?? session.branch.defaultServiceCharge,
        );
        const totalPayable = doctorFee + clinicServiceFee;

        const qrToken = `QR-${randomBytes(6).toString('hex').toUpperCase()}`;
        const channelChitNumber = `CH-${Date.now().toString(36).toUpperCase()}-${allocatedQueueNumber}`;

        const isArrivedNow =
          input.bookingSource === BookingSource.WALK_IN || Boolean(input.checkInImmediately);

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
            status: isArrivedNow ? AppointmentStatus.CHECKED_IN : AppointmentStatus.CONFIRMED,
            doctorFee,
            clinicServiceFee,
            totalPayable,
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
            status: isArrivedNow ? QueueStatus.WAITING : QueueStatus.BOOKED,
            arrivedAt: isArrivedNow ? new Date() : null,
            checkedInVia:
              input.bookingSource === BookingSource.WALK_IN
                ? CheckInMethod.WALK_IN
                : isArrivedNow
                  ? CheckInMethod.MANUAL
                  : null,
          },
        });

        // 6. Optional immediate payment with immutable doctor/clinic split allocations
        if (input.markPaid && input.paymentMethod) {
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
                create: [
                  { type: AllocationType.DOCTOR_FEE, amount: doctorFee },
                  { type: AllocationType.CLINIC_SERVICE_CHARGE, amount: clinicServiceFee },
                ],
              },
            },
          });
        }

        return { appointment, queueEntry, session };
      }),
    );

    await this.queueService.recalculateAndBroadcast(
      result.session.tenantId,
      result.session.branchId,
      result.session.id,
    );

    return {
      appointmentId: result.appointment.id,
      channelChitNumber: result.appointment.channelChitNumber,
      qrToken: result.appointment.qrToken,
      queueNumber: result.queueEntry.queueNumber,
      queueStatus: result.queueEntry.status,
      doctorName: result.session.doctor.fullName,
      patientName: result.appointment.patient.fullName,
      doctorFee: Number(result.appointment.doctorFee),
      clinicServiceFee: Number(result.appointment.clinicServiceFee),
      totalPayable: Number(result.appointment.totalPayable),
    };
  }
}

