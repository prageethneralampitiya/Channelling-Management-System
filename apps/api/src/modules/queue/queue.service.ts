import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CheckInMethod, QueueStatus, SessionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueGateway } from './queue.gateway';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import {
  assertBranchAccess,
  assertDoctorSessionAccess,
} from '../../common/utils/tenant-scope';
import { toUtcDateOnly } from '../../common/utils/date-utils';
import { getRequestIp } from '../../common/utils/request-context';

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
export class QueueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: QueueGateway,
  ) {}

  async getSessionQueue(tenantId: string, sessionId: string, user?: AuthUser) {
    const session = await this.prisma.doctorSession.findFirst({
      where: { id: sessionId, tenantId },
      include: {
        doctor: { select: { id: true, fullName: true, avgConsultationMins: true } },
        branch: { select: { id: true, name: true, code: true } },
      },
    });
    if (!session) throw new NotFoundException('Doctor session not found');
    if (user) {
      assertBranchAccess(user, session.branchId);
      assertDoctorSessionAccess(user, session.doctorId);
    }

    const entries = await this.prisma.queueEntry.findMany({
      where: { sessionId, tenantId },
      include: {
        patient: { select: { id: true, patientCode: true, fullName: true, mobile: true } },
        appointment: {
          select: {
            id: true,
            status: true,
            channelChitNumber: true,
            qrToken: true,
            bookingSource: true,
            doctorFee: true,
            clinicServiceFee: true,
            discountAmount: true,
            totalPayable: true,
            payments: { select: { amount: true, status: true, method: true } },
          },
        },
      },
      orderBy: [{ queueNumber: 'asc' }],
    });

    const waitingOrder = entries
      .filter((e) => e.status === QueueStatus.WAITING)
      .sort(compareWaitingPriority)
      .map((e) => e.id);

    return { session, entries, waitingOrder };
  }

  /**
   * Scan patient's booking QR code at reception when they arrive.
   * Marks BOOKED -> WAITING so they enter the active calling order.
   * Because active WAITING patients are sorted by queueNumber ASC,
   * a late-arriving #4 automatically gets priority ahead of #11, #12, etc.
   */
  async checkInByQr(tenantId: string, qrToken: string, user: AuthUser) {
    const appointment = await this.prisma.appointment.findFirst({
      where: { tenantId, qrToken: qrToken.trim() },
      include: { queueEntry: true, patient: true, session: true },
    });

    if (!appointment || !appointment.queueEntry) {
      throw new NotFoundException('Invalid QR code or booking not found');
    }

    assertBranchAccess(user, appointment.branchId);

    if (appointment.queueEntry.status === QueueStatus.WAITING) {
      return { alreadyCheckedIn: true, queueEntry: appointment.queueEntry };
    }

    if (
      appointment.queueEntry.status !== QueueStatus.BOOKED &&
      appointment.queueEntry.status !== QueueStatus.SKIPPED
    ) {
      throw new BadRequestException(
        `Cannot check in patient with status ${appointment.queueEntry.status}`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const entry = await tx.queueEntry.update({
        where: { id: appointment.queueEntry!.id },
        data: {
          status: QueueStatus.WAITING,
          arrivedAt: new Date(),
          checkedInVia: CheckInMethod.QR_SCAN,
        },
        include: {
          patient: { select: { id: true, fullName: true, patientCode: true } },
        },
      });

      await tx.appointment.update({
        where: { id: appointment.id },
        data: { status: 'CHECKED_IN' },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'PATIENT_QR_CHECKIN',
          entityType: 'QueueEntry',
          entityId: entry.id,
          ipAddress: getRequestIp(),
          afterData: { queueNumber: entry.queueNumber, status: QueueStatus.WAITING },
        },
      });

      return entry;
    });

    await this.recalculateAndBroadcast(tenantId, appointment.branchId, appointment.sessionId);
    return { alreadyCheckedIn: false, queueEntry: updated };
  }

  /**
   * Arrival-aware next patient selection:
   * - Picks ONLY from WAITING (physically arrived) patients.
   * - Respects manualOrder override first (if reception reordered with audit log),
   *   then lowest queueNumber ASC (so arrived #4 beats arrived #10, and unarrived #4 never blocks #10).
   */
  async callNextPatient(tenantId: string, sessionId: string, user: AuthUser) {
    const session = await this.prisma.doctorSession.findFirst({
      where: { id: sessionId, tenantId },
    });
    if (!session) throw new NotFoundException('Session not found');

    assertBranchAccess(user, session.branchId);
    assertDoctorSessionAccess(user, session.doctorId);

    const waitingEntries = await this.prisma.queueEntry.findMany({
      where: { sessionId, tenantId, status: QueueStatus.WAITING },
      orderBy: [{ manualOrder: 'asc' }, { queueNumber: 'asc' }],
    });

    if (waitingEntries.length === 0) {
      throw new BadRequestException('No arrived (WAITING) patients in this session queue');
    }

    // Ensure entries with manualOrder come strictly before those with null manualOrder
    waitingEntries.sort(compareWaitingPriority);

    const next = waitingEntries[0];

    const updated = await this.prisma.queueEntry.update({
      where: { id: next.id },
      data: {
        status: QueueStatus.CALLED,
        calledAt: new Date(),
      },
      include: { patient: { select: { id: true, fullName: true, patientCode: true } } },
    });

    if (session.status === SessionStatus.OPEN || session.status === SessionStatus.SCHEDULED) {
      await this.prisma.doctorSession.update({
        where: { id: sessionId },
        data: { status: SessionStatus.IN_PROGRESS, actualStartTime: session.actualStartTime ?? new Date() },
      });
    }

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.userId,
        action: 'QUEUE_CALLED',
        entityType: 'QueueEntry',
        entityId: updated.id,
        ipAddress: getRequestIp(),
        afterData: { queueNumber: updated.queueNumber, status: QueueStatus.CALLED },
      },
    });

    await this.recalculateAndBroadcast(tenantId, session.branchId, sessionId);
    return updated;
  }

  async transitionStatus(
    tenantId: string,
    queueEntryId: string,
    targetStatus: QueueStatus,
    actor: AuthUser,
  ) {
    const entry = await this.prisma.queueEntry.findFirst({
      where: { id: queueEntryId, tenantId },
      include: { session: true },
    });
    if (!entry) throw new NotFoundException('Queue entry not found');

    assertBranchAccess(actor, entry.branchId);
    assertDoctorSessionAccess(actor, entry.session.doctorId);

    if (entry.status === QueueStatus.COMPLETED || entry.status === QueueStatus.CANCELLED) {
      throw new BadRequestException(`Cannot change status of a ${entry.status} queue entry`);
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const data: any = { status: targetStatus };

      if (targetStatus === QueueStatus.WAITING && !entry.arrivedAt) {
        data.arrivedAt = now;
        data.checkedInVia = CheckInMethod.MANUAL;
      }
      if (targetStatus === QueueStatus.WAITING) {
        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: { status: 'CHECKED_IN' },
        });
      }
      if (targetStatus === QueueStatus.CALLED) {
        data.calledAt = now;
        if (
          entry.session.status === SessionStatus.OPEN ||
          entry.session.status === SessionStatus.SCHEDULED
        ) {
          await tx.doctorSession.update({
            where: { id: entry.sessionId },
            data: {
              status: SessionStatus.IN_PROGRESS,
              actualStartTime: entry.session.actualStartTime ?? now,
            },
          });
        }
      }
      if (targetStatus === QueueStatus.NO_SHOW) {
        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: { status: 'NO_SHOW' },
        });
      }
      if (targetStatus === QueueStatus.IN_CONSULTATION) {
        data.startedAt = now;
        await tx.consultation.upsert({
          where: { appointmentId: entry.appointmentId },
          update: { startedAt: now },
          create: {
            tenantId,
            sessionId: entry.sessionId,
            doctorId: entry.session.doctorId,
            patientId: entry.patientId,
            appointmentId: entry.appointmentId,
            startedAt: now,
          },
        });
      }
      if (targetStatus === QueueStatus.COMPLETED) {
        data.completedAt = now;
        const startRef = entry.startedAt ?? entry.calledAt ?? now;
        const durationSeconds = Math.max(60, Math.round((now.getTime() - startRef.getTime()) / 1000));

        await tx.consultation.upsert({
          where: { appointmentId: entry.appointmentId },
          update: { endedAt: now, durationSeconds },
          create: {
            tenantId,
            sessionId: entry.sessionId,
            doctorId: entry.session.doctorId,
            patientId: entry.patientId,
            appointmentId: entry.appointmentId,
            startedAt: startRef,
            endedAt: now,
            durationSeconds,
          },
        });

        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: { status: 'COMPLETED' },
        });

        // Update rolling average consultation duration for dynamic ETA
        const completedConsults = await tx.consultation.findMany({
          where: { sessionId: entry.sessionId, durationSeconds: { not: null } },
          orderBy: { endedAt: 'desc' },
          take: 10,
        });
        if (completedConsults.length > 0) {
          const avgMins =
            completedConsults.reduce((sum, c) => sum + (c.durationSeconds ?? 300), 0) /
            completedConsults.length /
            60;
          await tx.doctorSession.update({
            where: { id: entry.sessionId },
            data: { rollingAvgMins: Number(avgMins.toFixed(2)) },
          });
        }
      }

      const result = await tx.queueEntry.update({
        where: { id: queueEntryId },
        data,
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: actor.userId,
          action: `QUEUE_${targetStatus}`,
          entityType: 'QueueEntry',
          entityId: queueEntryId,
          ipAddress: getRequestIp(),
          beforeData: { status: entry.status },
          afterData: { status: targetStatus },
        },
      });

      return result;
    });

    await this.recalculateAndBroadcast(tenantId, entry.branchId, entry.sessionId);
    return updated;
  }

  async reorderEntry(
    tenantId: string,
    queueEntryId: string,
    manualOrder: number | null,
    user: AuthUser,
  ) {
    const entry = await this.prisma.queueEntry.findFirst({
      where: { id: queueEntryId, tenantId },
    });
    if (!entry) throw new NotFoundException('Queue entry not found');

    assertBranchAccess(user, entry.branchId);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (manualOrder !== null) {
        await tx.queueEntry.updateMany({
          where: {
            sessionId: entry.sessionId,
            tenantId,
            status: QueueStatus.WAITING,
            id: { not: queueEntryId },
            manualOrder: { gte: manualOrder },
          },
          data: { manualOrder: { increment: 1 } },
        });
      }

      const result = await tx.queueEntry.update({
        where: { id: queueEntryId },
        data: { manualOrder },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'QUEUE_REORDERED',
          entityType: 'QueueEntry',
          entityId: queueEntryId,
          ipAddress: getRequestIp(),
          beforeData: { manualOrder: entry.manualOrder },
          afterData: { manualOrder },
        },
      });

      return result;
    });

    await this.recalculateAndBroadcast(tenantId, entry.branchId, entry.sessionId);
    return updated;
  }

  async recalculateAndBroadcast(tenantId: string, branchId: string, sessionId: string) {
    const session = await this.prisma.doctorSession.findUnique({
      where: { id: sessionId },
      include: { tenant: { select: { slug: true } } },
    });
    if (!session) return;

    const effectiveAvgMins = session.rollingAvgMins ?? session.avgConsultationMins;
    const baseTime = new Date(
      Math.max(
        Date.now(),
        session.expectedStartTime.getTime() + session.delayMinutes * 60_000,
      ),
    );

    const activeEntries = await this.prisma.queueEntry.findMany({
      where: {
        sessionId,
        status: { in: [QueueStatus.WAITING, QueueStatus.BOOKED] },
      },
      orderBy: [{ queueNumber: 'asc' }],
    });

    // Prioritize WAITING first, then BOOKED for approximate ETA display
    const waiting = activeEntries.filter((e) => e.status === QueueStatus.WAITING);
    waiting.sort(compareWaitingPriority);
    const booked = activeEntries.filter((e) => e.status === QueueStatus.BOOKED);
    const ordered = [...waiting, ...booked];

    await Promise.all(
      ordered.map((entry, idx) =>
        this.prisma.queueEntry.update({
          where: { id: entry.id },
          data: {
            estimatedTime: new Date(baseTime.getTime() + idx * effectiveAvgMins * 60_000),
          },
        }),
      ),
    );

    const payload = await this.getSessionQueue(tenantId, sessionId);
    this.gateway.broadcastSessionUpdate(branchId, sessionId, payload, session.tenant.slug);
  }

  /**
   * Privacy-safe Waiting Room TV Feed:
   * Never exposes full patient names or mobile numbers — only queue numbers & session status.
   */
  async getPublicTvBoard(tenantSlug = 'lanka-care-medical') {
    const today = toUtcDateOnly();

    const sessions = await this.prisma.doctorSession.findMany({
      where: {
        tenant: { slug: tenantSlug, isActive: true },
        sessionDate: { gte: today },
        status: { in: [SessionStatus.OPEN, SessionStatus.IN_PROGRESS, SessionStatus.PAUSED] },
      },
      include: {
        tenant: { select: { name: true } },
        doctor: {
          select: {
            fullName: true,
            specialties: { include: { specialty: { select: { name: true } } } },
          },
        },
        branch: { select: { id: true, name: true, code: true } },
        queueEntries: {
          where: {
            status: {
              in: [QueueStatus.IN_CONSULTATION, QueueStatus.CALLED, QueueStatus.WAITING],
            },
          },
          select: {
            queueNumber: true,
            status: true,
            manualOrder: true,
            estimatedTime: true,
          },
          orderBy: { queueNumber: 'asc' },
        },
      },
      orderBy: { expectedStartTime: 'asc' },
    });

    return sessions.map((s) => {
      const current =
        s.queueEntries.find((q) => q.status === QueueStatus.IN_CONSULTATION) ??
        s.queueEntries.find((q) => q.status === QueueStatus.CALLED) ??
        null;

      const waiting = s.queueEntries
        .filter((q) => q.status === QueueStatus.WAITING)
        .sort(compareWaitingPriority);

      return {
        sessionId: s.id,
        clinicName: s.tenant.name,
        branchId: s.branch.id,
        branchCode: s.branch.code,
        branchName: s.branch.name,
        doctorName: s.doctor.fullName,
        specialty: s.doctor.specialties[0]?.specialty.name ?? 'Consultant',
        sessionLabel: s.label,
        status: s.status,
        delayMinutes: s.delayMinutes,
        currentQueueNumber: current?.queueNumber ?? null,
        currentStatus: current?.status ?? null,
        nextQueueNumbers: waiting.slice(0, 5).map((w) => w.queueNumber),
        waitingCount: waiting.length,
      };
    });
  }
}

