import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { NotificationChannel, NotificationStatus } from '@prisma/client';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export type SmsProviderType =
  | 'DEMO'
  | 'TEXT_LK'
  | 'NOTIFY_LK'
  | 'TWILIO'
  | 'CUSTOM_WEBHOOK';

export interface SmsGatewayConfig {
  provider: SmsProviderType;
  enabled: boolean;
  sendOnBooking: boolean;
  sendOnDoctorArrived: boolean;
  sendOnSessionCancelled: boolean;
  requireOnlineOtp: boolean;
  senderId: string;
  apiKey: string;
  userId?: string; // Notify.lk user_id or Twilio Account SID
  endpointUrl?: string; // Custom webhook URL
  bookingTemplate: string;
  doctorArrivedTemplate: string;
  sessionCancelledTemplate: string;
  sessionCancelledRescheduledTemplate: string;
}

export const DEFAULT_SMS_TEMPLATES = {
  bookingTemplate:
    '{clinicName}: Booking Confirmed! Queue #{queueNumber} | Dr. {doctorName} | Date: {sessionDate} | Time: {sessionTime} | Chit: {chitNo} | {paymentNote}',
  doctorArrivedTemplate:
    '{clinicName}: Reminder - Dr. {doctorName} has arrived ({sessionTime}). Your Queue #{queueNumber}. Please come to reception to complete payment and join the queue.',
  sessionCancelledTemplate:
    '{clinicName}: Notice - Dr. {doctorName}\'s session on {sessionDate} has been cancelled today. Sorry for the inconvenience.',
  sessionCancelledRescheduledTemplate:
    '{clinicName}: Notice - Dr. {doctorName}\'s session on {sessionDate} has been cancelled. New available time: {newTime}. Sorry for the inconvenience.',
};

function renderSmsTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '',
  );
}

function formatTimeRange(start?: Date | null, end?: Date | null, fallbackLabel = ''): string {
  const fmt = (d?: Date | null) => {
    if (!d) return '';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Colombo',
    });
  };
  const s = fmt(start);
  const e = fmt(end);
  if (s && e) return `${s} - ${e}`;
  if (s) return s;
  return fallbackLabel;
}

const SMS_SETTING_KEY = 'sms.gateway_config';

export function normalizeLkMobile(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('94') && digits.length >= 11) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return `94${digits.slice(1)}`;
  }
  if (digits.length === 9 && digits.startsWith('7')) {
    return `94${digits}`;
  }
  return digits;
}

export function maskMobile(raw: string): string {
  const clean = String(raw || '').trim();
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 3)}****${clean.slice(-3)}`;
}

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(private readonly prisma: PrismaService) {}

  private getOtpSecret(): string {
    const secret = process.env.JWT_SECRET || process.env.OTP_SECRET;
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET or OTP_SECRET must be configured in production');
    }
    return secret || 'cms-otp-fallback-secret-change-me';
  }

  private defaultConfigFromEnv(): SmsGatewayConfig {
    const envProvider = (process.env.SMS_PROVIDER || 'DEMO').toUpperCase() as SmsProviderType;
    const validProviders: SmsProviderType[] = [
      'DEMO',
      'TEXT_LK',
      'NOTIFY_LK',
      'TWILIO',
      'CUSTOM_WEBHOOK',
    ];
    return {
      provider: validProviders.includes(envProvider) ? envProvider : 'DEMO',
      enabled: process.env.SMS_ENABLED !== 'false',
      sendOnBooking: true,
      sendOnDoctorArrived: true,
      sendOnSessionCancelled: true,
      requireOnlineOtp: true,
      senderId: process.env.SMS_SENDER_ID || 'ClinicCMS',
      apiKey: process.env.SMS_API_KEY || '',
      userId: process.env.SMS_USER_ID || '',
      endpointUrl: process.env.SMS_ENDPOINT_URL || '',
      ...DEFAULT_SMS_TEMPLATES,
    };
  }

  async getGatewayConfig(tenantId: string): Promise<SmsGatewayConfig> {
    const envDefaults = this.defaultConfigFromEnv();
    const row = await this.prisma.clinicSetting.findUnique({
      where: { tenantId_key: { tenantId, key: SMS_SETTING_KEY } },
    });
    if (!row || !row.value || typeof row.value !== 'object') {
      return envDefaults;
    }
    const v = row.value as Partial<SmsGatewayConfig>;
    return {
      provider: v.provider || envDefaults.provider,
      enabled: v.enabled ?? envDefaults.enabled,
      sendOnBooking: v.sendOnBooking ?? true,
      sendOnDoctorArrived: v.sendOnDoctorArrived ?? true,
      sendOnSessionCancelled: v.sendOnSessionCancelled ?? true,
      requireOnlineOtp: v.requireOnlineOtp ?? true,
      senderId: (v.senderId ?? envDefaults.senderId) || 'ClinicCMS',
      apiKey: v.apiKey ?? envDefaults.apiKey,
      userId: v.userId ?? envDefaults.userId ?? '',
      endpointUrl: v.endpointUrl ?? envDefaults.endpointUrl ?? '',
      bookingTemplate: v.bookingTemplate?.trim() || DEFAULT_SMS_TEMPLATES.bookingTemplate,
      doctorArrivedTemplate:
        v.doctorArrivedTemplate?.trim() || DEFAULT_SMS_TEMPLATES.doctorArrivedTemplate,
      sessionCancelledTemplate:
        v.sessionCancelledTemplate?.trim() || DEFAULT_SMS_TEMPLATES.sessionCancelledTemplate,
      sessionCancelledRescheduledTemplate:
        v.sessionCancelledRescheduledTemplate?.trim() ||
        DEFAULT_SMS_TEMPLATES.sessionCancelledRescheduledTemplate,
    };
  }

  async saveGatewayConfig(
    tenantId: string,
    patch: Partial<SmsGatewayConfig>,
  ): Promise<SmsGatewayConfig> {
    const existing = await this.getGatewayConfig(tenantId);
    const next: SmsGatewayConfig = {
      provider: patch.provider ?? existing.provider,
      enabled: patch.enabled ?? existing.enabled,
      sendOnBooking: patch.sendOnBooking ?? existing.sendOnBooking,
      sendOnDoctorArrived: patch.sendOnDoctorArrived ?? existing.sendOnDoctorArrived,
      sendOnSessionCancelled: patch.sendOnSessionCancelled ?? existing.sendOnSessionCancelled,
      requireOnlineOtp: patch.requireOnlineOtp ?? existing.requireOnlineOtp,
      senderId: patch.senderId !== undefined ? patch.senderId.trim() : existing.senderId,
      // Keep existing apiKey if frontend sends empty string when not changing secret
      apiKey:
        patch.apiKey !== undefined && patch.apiKey.trim() !== '' && patch.apiKey !== '••••••••'
          ? patch.apiKey.trim()
          : existing.apiKey,
      userId: patch.userId !== undefined ? patch.userId.trim() : existing.userId,
      endpointUrl:
        patch.endpointUrl !== undefined ? patch.endpointUrl.trim() : existing.endpointUrl,
      bookingTemplate:
        patch.bookingTemplate !== undefined
          ? patch.bookingTemplate.trim() || DEFAULT_SMS_TEMPLATES.bookingTemplate
          : existing.bookingTemplate,
      doctorArrivedTemplate:
        patch.doctorArrivedTemplate !== undefined
          ? patch.doctorArrivedTemplate.trim() || DEFAULT_SMS_TEMPLATES.doctorArrivedTemplate
          : existing.doctorArrivedTemplate,
      sessionCancelledTemplate:
        patch.sessionCancelledTemplate !== undefined
          ? patch.sessionCancelledTemplate.trim() || DEFAULT_SMS_TEMPLATES.sessionCancelledTemplate
          : existing.sessionCancelledTemplate,
      sessionCancelledRescheduledTemplate:
        patch.sessionCancelledRescheduledTemplate !== undefined
          ? patch.sessionCancelledRescheduledTemplate.trim() ||
            DEFAULT_SMS_TEMPLATES.sessionCancelledRescheduledTemplate
          : existing.sessionCancelledRescheduledTemplate,
    };

    await this.prisma.clinicSetting.upsert({
      where: { tenantId_key: { tenantId, key: SMS_SETTING_KEY } },
      update: { value: next as any },
      create: { tenantId, key: SMS_SETTING_KEY, value: next as any },
    });

    return next;
  }

  async listRecentSmsLogs(tenantId: string, limit = 25) {
    return this.prisma.notificationLog.findMany({
      where: { tenantId, channel: NotificationChannel.SMS },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });
  }

  async sendSms(params: {
    tenantId: string;
    to: string;
    message: string;
    eventType: string;
    forceEvenIfDisabled?: boolean;
  }): Promise<{ ok: boolean; mode: 'LIVE' | 'DEMO' | 'SKIPPED'; error?: string }> {
    const config = await this.getGatewayConfig(params.tenantId);
    const normalizedTo = normalizeLkMobile(params.to);

    if (!normalizedTo || normalizedTo.length < 9) {
      return { ok: false, mode: 'SKIPPED', error: 'Invalid mobile number' };
    }

    if (!config.enabled && !params.forceEvenIfDisabled) {
      return { ok: false, mode: 'SKIPPED', error: 'SMS gateway is disabled' };
    }

    // Demo mode (or missing API key on live provider) logs to NotificationLog without external call
    const isDemo = config.provider === 'DEMO' || !config.apiKey;
    if (isDemo) {
      await this.prisma.notificationLog.create({
        data: {
          tenantId: params.tenantId,
          channel: NotificationChannel.SMS,
          recipient: normalizedTo,
          eventType: params.eventType,
          payload: {
            provider: 'DEMO',
            senderId: config.senderId,
            message: params.message,
          },
          status: NotificationStatus.SENT,
        },
      });
      this.logger.log(`[SMS DEMO] To ${normalizedTo} (${params.eventType}): ${params.message}`);
      return { ok: true, mode: 'DEMO' };
    }

    try {
      await this.dispatchToProvider(config, normalizedTo, params.message, params.eventType);
      await this.prisma.notificationLog.create({
        data: {
          tenantId: params.tenantId,
          channel: NotificationChannel.SMS,
          recipient: normalizedTo,
          eventType: params.eventType,
          payload: {
            provider: config.provider,
            senderId: config.senderId,
            message: params.message,
          },
          status: NotificationStatus.SENT,
        },
      });
      return { ok: true, mode: 'LIVE' };
    } catch (err: any) {
      const errorText = err?.message || 'SMS provider error';
      this.logger.error(`[SMS FAILED] ${config.provider} -> ${normalizedTo}: ${errorText}`);
      await this.prisma.notificationLog.create({
        data: {
          tenantId: params.tenantId,
          channel: NotificationChannel.SMS,
          recipient: normalizedTo,
          eventType: params.eventType,
          payload: {
            provider: config.provider,
            senderId: config.senderId,
            message: params.message,
          },
          status: NotificationStatus.FAILED,
          errorText,
        },
      });
      return { ok: false, mode: 'LIVE', error: errorText };
    }
  }

  private async dispatchToProvider(
    config: SmsGatewayConfig,
    normalizedTo: string,
    message: string,
    eventType: string,
  ): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      if (config.provider === 'TEXT_LK') {
        const res = await fetch('https://app.text.lk/api/v3/sms/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({
            recipient: normalizedTo,
            sender_id: config.senderId || 'TextLKDemo',
            type: 'plain',
            message,
          }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`Text.lk HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        return;
      }

      if (config.provider === 'NOTIFY_LK') {
        if (!config.userId) {
          throw new Error('Notify.lk User ID is required');
        }
        const params = new URLSearchParams({
          user_id: config.userId,
          api_key: config.apiKey,
          sender_id: config.senderId || 'NotifyDEMO',
          to: normalizedTo,
          message,
        });
        const res = await fetch(`https://app.notify.lk/api/v1/send?${params.toString()}`, {
          method: 'POST',
          signal: controller.signal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`Notify.lk HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        return;
      }

      if (config.provider === 'TWILIO') {
        if (!config.userId) {
          throw new Error('Twilio Account SID (User ID field) is required');
        }
        const auth = Buffer.from(`${config.userId}:${config.apiKey}`).toString('base64');
        const body = new URLSearchParams({
          To: `+${normalizedTo}`,
          From: config.senderId,
          Body: message,
        });
        const res = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.userId)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            signal: controller.signal,
            body: body.toString(),
          },
        );
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`Twilio HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        return;
      }

      if (config.provider === 'CUSTOM_WEBHOOK') {
        if (!config.endpointUrl) {
          throw new Error('Custom SMS Gateway Endpoint URL is required');
        }
        const res = await fetch(config.endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
          },
          signal: controller.signal,
          body: JSON.stringify({
            to: normalizedTo,
            senderId: config.senderId,
            message,
            eventType,
          }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`Custom SMS gateway HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        return;
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Sends chit registration confirmation SMS after any booking (Reception, Walk-In, or Online).
   */
  async sendBookingConfirmationSms(params: {
    tenantId: string;
    clinicName: string;
    patientName: string;
    patientMobile: string;
    doctorName: string;
    sessionLabel: string;
    sessionDate: Date;
    sessionStartTime?: Date | null;
    sessionEndTime?: Date | null;
    queueNumber: number;
    channelChitNumber: string;
    qrToken: string;
    currency: string;
    totalPayable: number;
    isPaid: boolean;
  }) {
    const config = await this.getGatewayConfig(params.tenantId);
    if (!config.enabled || !config.sendOnBooking) {
      return { ok: false, mode: 'SKIPPED' as const };
    }

    const dateStr = new Date(params.sessionDate).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const sessionTime = formatTimeRange(
      params.sessionStartTime,
      params.sessionEndTime,
      params.sessionLabel,
    );
    const payNote = params.isPaid
      ? 'PAID'
      : `Pay ${params.currency} ${params.totalPayable.toLocaleString()} at reception`;

    const message = renderSmsTemplate(config.bookingTemplate, {
      clinicName: params.clinicName,
      patientName: params.patientName,
      doctorName: params.doctorName,
      sessionLabel: params.sessionLabel,
      sessionDate: dateStr,
      sessionTime,
      queueNumber: params.queueNumber,
      chitNo: params.channelChitNumber,
      qrToken: params.qrToken,
      totalPayable: `${params.currency} ${params.totalPayable.toLocaleString()}`,
      paymentNote: payNote,
    });

    return this.sendSms({
      tenantId: params.tenantId,
      to: params.patientMobile,
      message,
      eventType: 'BOOKING_CONFIRMED',
    });
  }

  /**
   * Sends Doctor Arrived reminder SMS to an unpaid booked patient.
   */
  async sendDoctorArrivedReminderSms(params: {
    tenantId: string;
    clinicName: string;
    patientName: string;
    patientMobile: string;
    doctorName: string;
    sessionLabel: string;
    sessionDate: Date;
    sessionStartTime?: Date | null;
    sessionEndTime?: Date | null;
    queueNumber: number;
  }) {
    const config = await this.getGatewayConfig(params.tenantId);
    if (!config.enabled || !config.sendOnDoctorArrived) {
      return { ok: false, mode: 'SKIPPED' as const };
    }

    const dateStr = new Date(params.sessionDate).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const sessionTime = formatTimeRange(
      params.sessionStartTime,
      params.sessionEndTime,
      params.sessionLabel,
    );

    const message = renderSmsTemplate(config.doctorArrivedTemplate, {
      clinicName: params.clinicName,
      patientName: params.patientName,
      doctorName: params.doctorName,
      sessionLabel: params.sessionLabel,
      sessionDate: dateStr,
      sessionTime,
      queueNumber: params.queueNumber,
    });

    return this.sendSms({
      tenantId: params.tenantId,
      to: params.patientMobile,
      message,
      eventType: 'DOCTOR_ARRIVED_REMINDER',
    });
  }

  /**
   * Sends Session Cancelled SMS to a booked patient.
   * If rescheduledTime is blank, uses sessionCancelledTemplate (zero time mention!).
   * If rescheduledTime is provided, uses sessionCancelledRescheduledTemplate with {newTime}.
   */
  async sendSessionCancelledSms(params: {
    tenantId: string;
    clinicName: string;
    patientName: string;
    patientMobile: string;
    doctorName: string;
    sessionDate: Date;
    queueNumber: number;
    rescheduledTime?: string;
  }) {
    const config = await this.getGatewayConfig(params.tenantId);
    if (!config.enabled || !config.sendOnSessionCancelled) {
      return { ok: false, mode: 'SKIPPED' as const };
    }

    const dateStr = new Date(params.sessionDate).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const cleanNewTime = (params.rescheduledTime || '').trim();
    const template = cleanNewTime
      ? config.sessionCancelledRescheduledTemplate
      : config.sessionCancelledTemplate;

    const message = renderSmsTemplate(template, {
      clinicName: params.clinicName,
      patientName: params.patientName,
      doctorName: params.doctorName,
      sessionDate: dateStr,
      queueNumber: params.queueNumber,
      newTime: cleanNewTime,
    });

    return this.sendSms({
      tenantId: params.tenantId,
      to: params.patientMobile,
      message,
      eventType: 'SESSION_CANCELLED',
    });
  }

  // ============================================================================
  // ONLINE BOOKING MOBILE OTP (STATELESS HMAC-SIGNED, 5-MINUTE EXPIRY)
  // ============================================================================

  private signOtpPayload(sessionId: string, mobile: string, otp: string, exp: number): string {
    return createHmac('sha256', this.getOtpSecret())
      .update(`${sessionId}|${mobile}|${otp}|${exp}`)
      .digest('hex');
  }

  async sendOnlineBookingOtp(sessionId: string, patientMobile: string) {
    const session = await this.prisma.doctorSession.findUnique({
      where: { id: sessionId },
      include: { tenant: { select: { id: true, name: true } } },
    });
    if (!session) {
      throw new BadRequestException('Doctor session not found');
    }

    const normalizedMobile = normalizeLkMobile(patientMobile);
    if (!normalizedMobile || normalizedMobile.length < 9) {
      throw new BadRequestException('Please enter a valid mobile number (e.g. 0771234567)');
    }

    const otp = String(randomInt(100000, 1000000));
    const expiresInSeconds = 300; // 5 minutes
    const exp = Date.now() + expiresInSeconds * 1000;
    const sig = this.signOtpPayload(session.id, normalizedMobile, otp, exp);
    const otpToken = Buffer.from(
      JSON.stringify({ s: session.id, m: normalizedMobile, e: exp, h: sig }),
    ).toString('base64url');

    const message = `${session.tenant.name}: Your online booking OTP code is ${otp}. Valid for 5 minutes. Do not share this code.`;

    const sent = await this.sendSms({
      tenantId: session.tenant.id,
      to: normalizedMobile,
      message,
      eventType: 'ONLINE_BOOKING_OTP',
      forceEvenIfDisabled: true,
    });

    if (!sent.ok && sent.mode === 'LIVE') {
      throw new BadRequestException(
        `Could not send OTP SMS: ${sent.error || 'SMS gateway failed'}. Please check SMS settings.`,
      );
    }

    return {
      otpToken,
      expiresInSeconds,
      maskedMobile: maskMobile(patientMobile),
      deliveryMode: sent.mode === 'LIVE' ? 'LIVE' : 'DEMO',
      ...(sent.mode !== 'LIVE' ? { demoOtp: otp } : {}),
    };
  }

  verifyOnlineBookingOtp(params: {
    sessionId: string;
    patientMobile: string;
    otpToken?: string;
    otpCode?: string;
  }): void {
    if (!params.otpToken || !params.otpCode) {
      throw new BadRequestException('Mobile OTP verification is required to complete online booking');
    }

    let decoded: { s: string; m: string; e: number; h: string };
    try {
      decoded = JSON.parse(Buffer.from(params.otpToken, 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid OTP session token. Please request a new OTP.');
    }

    if (!decoded?.s || !decoded?.m || !decoded?.e || !decoded?.h) {
      throw new BadRequestException('Invalid OTP session token. Please request a new OTP.');
    }
    if (Date.now() > decoded.e) {
      throw new BadRequestException('OTP code has expired. Please click Resend OTP.');
    }

    const normalizedMobile = normalizeLkMobile(params.patientMobile);
    if (decoded.s !== params.sessionId || decoded.m !== normalizedMobile) {
      throw new BadRequestException(
        'Mobile number or session changed after OTP was sent. Please request a new OTP.',
      );
    }

    const expectedSig = this.signOtpPayload(
      decoded.s,
      decoded.m,
      params.otpCode.trim(),
      decoded.e,
    );

    const a = Buffer.from(decoded.h, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new BadRequestException('Incorrect OTP code. Please check the 6-digit code and try again.');
    }
  }
}
