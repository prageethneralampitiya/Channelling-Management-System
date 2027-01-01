import { Body, Controller, Get, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { SmsProviderType, SmsService } from './sms.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';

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
}
