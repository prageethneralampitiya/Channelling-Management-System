import { BadRequestException, Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { BookingSource, PaymentMethod, PaymentStatus, RoleCode } from '@prisma/client';
import { AppointmentsService } from './appointments.service';
import { SmsService } from '../sms/sms.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { getBranchFilter, resolveTenantId } from '../../common/utils/tenant-scope';

class StaffBookingDto {
  @IsString()
  sessionId!: string;

  @IsOptional()
  @IsString()
  patientId?: string;

  @IsOptional()
  @IsString()
  patientName?: string;

  @IsOptional()
  @IsString()
  patientMobile?: string;

  @IsEnum(BookingSource)
  bookingSource!: BookingSource;

  @IsOptional()
  @IsBoolean()
  checkInImmediately?: boolean;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @IsBoolean()
  markPaid?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

class CancelAppointmentDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

class SendOnlineOtpDto {
  @IsString()
  sessionId!: string;

  @IsString()
  patientMobile!: string;
}

class PublicOnlineBookingDto {
  @IsString()
  sessionId!: string;

  @IsString()
  patientName!: string;

  @IsString()
  patientMobile!: string;

  @IsOptional()
  @IsString()
  otpToken?: string;

  @IsOptional()
  @IsString()
  otpCode?: string;
}

@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly appointmentsService: AppointmentsService,
    private readonly smsService: SmsService,
    private readonly prisma: PrismaService,
  ) {}

  @UseGuards(RateLimitGuard)
  @RateLimit(30, 60)
  @Get('public/lookup')
  lookupPublicBooking(@Query('query') query: string) {
    return this.appointmentsService.lookupPublicBooking(query);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit(10, 60)
  @Post('public/otp/send')
  async sendPublicBookingOtp(@Body() dto: SendOnlineOtpDto) {
    const session = await this.prisma.doctorSession.findUnique({
      where: { id: dto.sessionId },
      select: { sessionEndTime: true },
    });
    if (session && Date.now() > new Date(session.sessionEndTime).getTime() + 20 * 60 * 1000) {
      throw new BadRequestException('Online booking for this session has closed.');
    }
    return this.smsService.sendOnlineBookingOtp(dto.sessionId, dto.patientMobile);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit(15, 60)
  @Post('public/book')
  async bookOnline(@Body() dto: PublicOnlineBookingDto) {
    // Enforce mobile OTP verification if clinic has Online OTP enabled (default ON)
    const session = await this.prisma.doctorSession.findUnique({
      where: { id: dto.sessionId },
      select: { tenantId: true, sessionEndTime: true },
    });
    if (session && Date.now() > new Date(session.sessionEndTime).getTime() + 20 * 60 * 1000) {
      throw new BadRequestException('Online booking for this session has closed.');
    }
    if (session) {
      const smsConfig = await this.smsService.getGatewayConfig(session.tenantId);
      if (smsConfig.requireOnlineOtp) {
        this.smsService.verifyOnlineBookingOtp({
          sessionId: dto.sessionId,
          patientMobile: dto.patientMobile,
          otpToken: dto.otpToken,
          otpCode: dto.otpCode,
        });
      }
    }

    return this.appointmentsService.createBooking(null, {
      sessionId: dto.sessionId,
      patientName: dto.patientName,
      patientMobile: dto.patientMobile,
      bookingSource: BookingSource.ONLINE,
      checkInImmediately: false,
      markPaid: false,
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Get('recent-online')
  async getRecentOnlineBookings(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchId = getBranchFilter(user);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const rows = await this.prisma.appointment.findMany({
      where: {
        tenantId,
        ...(branchId ? { branchId } : {}),
        bookingSource: BookingSource.ONLINE,
        createdAt: { gte: since },
      },
      include: {
        patient: { select: { fullName: true, mobile: true, patientCode: true } },
        session: {
          select: {
            id: true,
            label: true,
            sessionDate: true,
            doctor: { select: { fullName: true } },
          },
        },
        queueEntry: { select: { queueNumber: true, status: true } },
        payments: { select: { status: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    return rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      sessionId: r.session.id,
      doctorName: r.session.doctor?.fullName || 'Doctor',
      sessionLabel: r.session.label,
      sessionDate: r.session.sessionDate,
      queueNumber: r.queueEntry?.queueNumber ?? null,
      queueStatus: r.queueEntry?.status ?? 'BOOKED',
      patientName: r.patient.fullName,
      patientMobile: r.patient.mobile,
      channelChitNumber: r.channelChitNumber,
      isPaid: r.payments.some(
        (p) => p.status === PaymentStatus.PAID || p.status === PaymentStatus.PARTIALLY_PAID,
      ),
    }));
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post()
  async createStaffBooking(@CurrentUser() user: AuthUser, @Body() dto: StaffBookingDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.appointmentsService.createBooking(tenantId, {
      ...dto,
      createdByUserId: user.userId,
      actor: user,
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post(':id/cancel')
  async cancelBooking(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CancelAppointmentDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.appointmentsService.cancelBooking(tenantId, id, user, dto.reason);
  }
}

