import { Prisma, ReceiptType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export function isUniqueConstraintError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    return true;
  }
  return (err as { code?: string } | null)?.code === 'P2002';
}

export async function generateNextPatientCode(
  tx: Prisma.TransactionClient | PrismaService,
  tenantId: string,
): Promise<string> {
  const latest = await tx.patient.findFirst({
    where: { tenantId, patientCode: { startsWith: 'PAT-' } },
    orderBy: { patientCode: 'desc' },
    select: { patientCode: true },
  });

  const lastNum = latest ? parseInt(latest.patientCode.replace(/^PAT-/, ''), 10) : 0;
  const nextNum = Number.isFinite(lastNum) && lastNum > 0 ? lastNum + 1 : 1;
  return `PAT-${String(nextNum).padStart(5, '0')}`;
}

export async function generateNextReceiptNumber(
  tx: Prisma.TransactionClient | PrismaService,
  branchId: string,
  branchCode: string,
  type: ReceiptType,
): Promise<string> {
  const prefix = type === ReceiptType.CHANNELING_CHIT ? 'CHT' : 'RCP';
  const fullPrefix = `${prefix}-${branchCode}-`;

  const latest = await tx.receipt.findFirst({
    where: { branchId, receiptNumber: { startsWith: fullPrefix } },
    orderBy: { receiptNumber: 'desc' },
    select: { receiptNumber: true },
  });

  const suffix = latest ? latest.receiptNumber.slice(fullPrefix.length) : '';
  const lastNum = suffix ? parseInt(suffix, 10) : 0;
  const nextNum = Number.isFinite(lastNum) && lastNum > 0 ? lastNum + 1 : 1;
  return `${fullPrefix}${String(nextNum).padStart(5, '0')}`;
}

export async function retryOnUniqueConflict<T>(
  fn: () => Promise<T>,
  maxAttempts = 5,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isUniqueConstraintError(err) || attempt === maxAttempts) {
        throw err;
      }
      lastError = err;
    }
  }
  throw lastError;
}
