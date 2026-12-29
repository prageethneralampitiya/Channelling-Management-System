import { BadRequestException } from '@nestjs/common';

/**
 * Converts a date input into a UTC midnight Date matching Postgres `@db.Date` semantics
 * without shifting the calendar day in non-UTC timezones (e.g. Asia/Colombo UTC+05:30).
 */
export function toUtcDateOnly(input?: string | Date): Date {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('Invalid date format');
    }
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
  }

  const d = input ?? new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}
