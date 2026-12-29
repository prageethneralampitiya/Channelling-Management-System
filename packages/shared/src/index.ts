export enum SystemRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  CLINIC_OWNER = 'CLINIC_OWNER',
  BRANCH_MANAGER = 'BRANCH_MANAGER',
  RECEPTIONIST = 'RECEPTIONIST',
  CASHIER = 'CASHIER',
  DOCTOR = 'DOCTOR',
  ACCOUNTANT = 'ACCOUNTANT',
  PATIENT = 'PATIENT',
}

export enum QueueStatus {
  BOOKED = 'BOOKED',           // Reserved online/phone, NOT yet arrived at clinic
  WAITING = 'WAITING',         // Checked in (via QR scan or walk-in) and physically waiting
  CALLED = 'CALLED',           // Called by doctor/reception
  IN_CONSULTATION = 'IN_CONSULTATION',
  COMPLETED = 'COMPLETED',
  SKIPPED = 'SKIPPED',         // Called but did not respond
  CANCELLED = 'CANCELLED',
  NO_SHOW = 'NO_SHOW',
}

export enum BookingSource {
  RECEPTION = 'RECEPTION',
  WALK_IN = 'WALK_IN',
  ONLINE = 'ONLINE',
}

export enum SettlementFrequency {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
}

export enum SessionStatus {
  SCHEDULED = 'SCHEDULED',
  OPEN = 'OPEN',
  PAUSED = 'PAUSED',
  IN_PROGRESS = 'IN_PROGRESS',
  CLOSED = 'CLOSED',
  CANCELLED = 'CANCELLED',
}

export interface QueueCandidate {
  id: string;
  queueNumber: number;
  manualOrder: number | null;
  status: QueueStatus;
  arrivedAt: string | null;
}

/**
 * Arrival-aware queue sorting rule:
 * 1. Only WAITING patients are eligible to be called next.
 * 2. If reception manually reordered entries (manualOrder != null), lower manualOrder comes first.
 * 3. Otherwise, lower queueNumber comes first — so if #4 arrives late and scans QR,
 *    #4 immediately takes priority over waiting #11, #12, etc., while unarrived BOOKED
 *    patients never block arrived walk-ins like #10.
 */
export function sortEligibleWaitingQueue<T extends QueueCandidate>(entries: T[]): T[] {
  return entries
    .filter((entry) => entry.status === QueueStatus.WAITING)
    .sort((a, b) => {
      if (a.manualOrder !== null && b.manualOrder !== null) {
        if (a.manualOrder !== b.manualOrder) return a.manualOrder - b.manualOrder;
      } else if (a.manualOrder !== null) {
        return -1;
      } else if (b.manualOrder !== null) {
        return 1;
      }
      return a.queueNumber - b.queueNumber;
    });
}

/**
 * Dynamic ETA calculation:
 * ETA = referenceStartTime + (patientsAhead * effectiveAvgMinutes)
 */
export function calculateEstimatedTime(
  referenceTime: Date,
  patientsAhead: number,
  effectiveAvgMinutes: number,
): Date {
  const offsetMs = Math.max(0, patientsAhead) * Math.max(1, effectiveAvgMinutes) * 60_000;
  return new Date(referenceTime.getTime() + offsetMs);
}

