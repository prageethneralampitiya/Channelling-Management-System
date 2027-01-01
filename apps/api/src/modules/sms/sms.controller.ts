import { BadRequestException, Body, Controller, Get, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { SmsProviderType, SmsService } from './sms.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';
import { getRequestIp } from '../../common/utils/request-context';

class UpdateSmsConfigDto {
  @IsOptional()
  @IsIn(['DEMO', 'TEXT_LK', 'NOTIFY_LK', 'TWILIO', 'CUSTOM_WEBHOOK'])
  provider?: SmsProviderType;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  sendOnBooking?: boolean;

  @IsOptional()
  @IsBoolean()
  sendOnDoctorArrived?: boolean;

  @IsOptional()
  @IsBoolean()
  sendOnSessionCancelled?: boolean;

  @IsOptional()
  @IsBoolean()
  requireOnlineOtp?: boolean;

  @IsOptional()
  @IsString()
  senderId?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  endpointUrl?: string;

  @IsOptional()
  @IsString()
  bookingTemplate?: string;

  @IsOptional()
  @IsString()
  doctorArrivedTemplate?: string;

  @IsOptional()
  @IsString()
  sessionCancelledTemplate?: string;

  @IsOptional()
  @IsString()
  sessionCancelledRescheduledTemplate?: string;
}

class OwnerSmsPreferencesDto {
  @IsOptional()
  @IsBoolean()
  sendOnDoctorArrived?: boolean;

  @IsOptional()
  @IsBoolean()
  sendOnSessionCancelled?: boolean;
}

class TestSmsDto {
  @IsString()
  to!: string;

  @IsOptional()
  @IsString()
  message?: string;
}

class SendBulkAnnouncementDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsString()
  @MinLength(3)
  message!: string;

  @IsIn(['ALL_PATIENTS', 'RECENT_30_DAYS', 'DOCTOR_PATIENTS'])
  audience!: 'ALL_PATIENTS' | 'RECENT_30_DAYS' | 'DOCTOR_PATIENTS';

  @IsOptional()
  @IsString()
  doctorId?: string;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER)
@Controller('sms')
export class SmsController {
  constructor(
    private readonly smsService: SmsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('config')
  async getConfig(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const [config, logs] = await Promise.all([
      this.smsService.getGatewayConfig(tenantId),
      this.smsService.listRecentSmsLogs(tenantId, 25),
    ]);
    return {
      config: {
        ...config,
        hasApiKey: Boolean(config.apiKey),
        apiKey: config.apiKey ? '••••••••' : '',
      },
      logs,
    };
  }

  @Put('config')
  async updateConfig(@CurrentUser() user: AuthUser, @Body() dto: UpdateSmsConfigDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const updated = await this.smsService.saveGatewayConfig(tenantId, dto);
    return {
      ...updated,
      hasApiKey: Boolean(updated.apiKey),
      apiKey: updated.apiKey ? '••••••••' : '',
    };
  }

  @Get('owner-preferences')
  async getOwnerPreferences(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const config = await this.smsService.getGatewayConfig(tenantId);
    return {
      enabled: config.enabled,
      sendOnBooking: config.sendOnBooking,
      sendOnDoctorArrived: config.sendOnDoctorArrived,
      sendOnSessionCancelled: config.sendOnSessionCancelled,
    };
  }

  @Patch('owner-preferences')
  async updateOwnerPreferences(
    @CurrentUser() user: AuthUser,
    @Body() dto: OwnerSmsPreferencesDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const updated = await this.smsService.saveGatewayConfig(tenantId, {
      ...(dto.sendOnDoctorArrived !== undefined
        ? { sendOnDoctorArrived: dto.sendOnDoctorArrived }
        : {}),
      ...(dto.sendOnSessionCancelled !== undefined
        ? { sendOnSessionCancelled: dto.sendOnSessionCancelled }
        : {}),
    });
    return {
      enabled: updated.enabled,
      sendOnBooking: updated.sendOnBooking,
      sendOnDoctorArrived: updated.sendOnDoctorArrived,
      sendOnSessionCancelled: updated.sendOnSessionCancelled,
    };
  }

  @Post('test')
  async sendTestSms(@CurrentUser() user: AuthUser, @Body() dto: TestSmsDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });
    const text =
      dto.message?.trim() ||
      `${tenant?.name || 'Clinic CMS'}: Test SMS successful! Your SMS gateway is connected.`;
    return this.smsService.sendSms({
      tenantId,
      to: dto.to,
      message: text,
      eventType: 'TEST_SMS',
      forceEvenIfDisabled: true,
    });
  }

  private normalizePhoneKey(raw?: string | null): string {
    if (!raw) return '';
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 9) return '';
    // Normalize Sri Lankan numbers (077... / 9477... / 77...) to last 9 digits for deduplication
    return digits.slice(-9);
  }

  private async resolveAnnouncementRecipients(
    tenantId: string,
    audience: 'ALL_PATIENTS' | 'RECENT_30_DAYS' | 'DOCTOR_PATIENTS',
    doctorId?: string,
  ): Promise<Array<{ mobile: string; fullName: string }>> {
    const seen = new Map<string, { mobile: string; fullName: string }>();

    if (audience === 'ALL_PATIENTS') {
      const patients = await this.prisma.patient.findMany({
        where: { tenantId },
        select: { mobile: true, fullName: true },
      });
      for (const p of patients) {
        const key = this.normalizePhoneKey(p.mobile);
        if (key && !seen.has(key)) {
          seen.set(key, { mobile: p.mobile.trim(), fullName: p.fullName });
        }
      }
      return Array.from(seen.values());
    }

    if (audience === 'RECENT_30_DAYS') {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const appts = await this.prisma.appointment.findMany({
        where: { tenantId, createdAt: { gte: since } },
        select: { patient: { select: { mobile: true, fullName: true } } },
      });
      for (const a of appts) {
        const key = this.normalizePhoneKey(a.patient.mobile);
        if (key && !seen.has(key)) {
          seen.set(key, { mobile: a.patient.mobile.trim(), fullName: a.patient.fullName });
        }
      }
      return Array.from(seen.values());
    }

    if (audience === 'DOCTOR_PATIENTS') {
      if (!doctorId) return [];
      const appts = await this.prisma.appointment.findMany({
        where: { tenantId, session: { doctorId } },
        select: { patient: { select: { mobile: true, fullName: true } } },
      });
      for (const a of appts) {
        const key = this.normalizePhoneKey(a.patient.mobile);
        if (key && !seen.has(key)) {
          seen.set(key, { mobile: a.patient.mobile.trim(), fullName: a.patient.fullName });
        }
      }
      return Array.from(seen.values());
    }

    return [];
  }

  @Get('announcements/stats')
  async getAnnouncementStats(
    @CurrentUser() user: AuthUser,
    @Query('doctorId') doctorId?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const [tenant, config, allRecipients, recentRecipients, doctorRecipients, doctors, historyLogs] =
      await Promise.all([
        this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
        this.smsService.getGatewayConfig(tenantId),
        this.resolveAnnouncementRecipients(tenantId, 'ALL_PATIENTS'),
        this.resolveAnnouncementRecipients(tenantId, 'RECENT_30_DAYS'),
        doctorId
          ? this.resolveAnnouncementRecipients(tenantId, 'DOCTOR_PATIENTS', doctorId)
          : Promise.resolve([]),
        this.prisma.doctor.findMany({
          where: { tenantId, isActive: true },
          select: { id: true, fullName: true },
          orderBy: { fullName: 'asc' },
        }),
        this.prisma.auditLog.findMany({
          where: { tenantId, action: 'BULK_SMS_ANNOUNCEMENT' },
          include: { actor: { select: { fullName: true, email: true } } },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
      ]);

    const isLive = config.provider !== 'DEMO' && Boolean(config.apiKey);

    return {
      clinicName: tenant?.name || 'Clinic CMS',
      gateway: {
        enabled: config.enabled,
        provider: config.provider,
        mode: isLive ? 'LIVE' : 'DEMO',
      },
      counts: {
        allPatients: allRecipients.length,
        recent30Days: recentRecipients.length,
        doctorPatients: doctorRecipients.length,
      },
      doctors,
      history: historyLogs.map((log) => ({
        id: log.id,
        createdAt: log.createdAt,
        actorName: log.actor?.fullName || 'Admin',
        ...(log.afterData && typeof log.afterData === 'object' ? (log.afterData as any) : {}),
      })),
    };
  }

  @Post('announcements/send')
  async sendBulkAnnouncement(
    @CurrentUser() user: AuthUser,
    @Body() dto: SendBulkAnnouncementDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const trimmedMessage = dto.message.trim();
    if (!trimmedMessage) {
      throw new BadRequestException('Announcement message cannot be empty');
    }
    if (dto.audience === 'DOCTOR_PATIENTS' && !dto.doctorId) {
      throw new BadRequestException('Please select a doctor for this audience');
    }

    const [tenant, recipients] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
      this.resolveAnnouncementRecipients(tenantId, dto.audience, dto.doctorId),
    ]);

    if (recipients.length === 0) {
      throw new BadRequestException('No registered mobile numbers found for the selected audience');
    }

    const clinicName = tenant?.name || 'Clinic';
    const finalMessage = trimmedMessage.replace(/\{clinicName\}/gi, clinicName);

    let sentCount = 0;
    let failedCount = 0;
    let mode: 'LIVE' | 'DEMO' = 'DEMO';

    // Send in batches of 5 for speed without overwhelming the SMS gateway
    const BATCH_SIZE = 5;
    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batch = recipients.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map((r) =>
          this.smsService
            .sendSms({
              tenantId,
              to: r.mobile,
              message: finalMessage.replace(/\{patientName\}/gi, r.fullName),
              eventType: 'BULK_ANNOUNCEMENT',
              forceEvenIfDisabled: true,
            })
            .catch(() => ({ ok: false, mode: 'DEMO' as const })),
        ),
      );
      for (const res of results) {
        if (res.mode === 'LIVE') mode = 'LIVE';
        if (res.ok) sentCount += 1;
        else failedCount += 1;
      }
    }

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.userId,
        action: 'BULK_SMS_ANNOUNCEMENT',
        entityType: 'SmsAnnouncement',
        entityId: `ann-${Date.now()}`,
        ipAddress: getRequestIp(),
        afterData: {
          title: dto.title?.trim() || 'Clinic Announcement',
          message: finalMessage,
          audience: dto.audience,
          doctorId: dto.doctorId || null,
          totalRecipients: recipients.length,
          sentCount,
          failedCount,
          mode,
        },
      },
    });

    return {
      ok: true,
      mode,
      totalRecipients: recipients.length,
      sentCount,
      failedCount,
    };
  }
}
