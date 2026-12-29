import { Body, Controller, ForbiddenException, Post, UseGuards } from '@nestjs/common';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import { BookingSource, PaymentMethod, RoleCode } from '@prisma/client';
import { AppointmentsService } from './appointments.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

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
}

class PublicOnlineBookingDto {
  @IsString()
  sessionId!: string;

  @IsString()
  patientName!: string;

  @IsString()
  patientMobile!: string;
}

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointmentsService: AppointmentsService) {}

  @Post('public/book')
  bookOnline(@Body() dto: PublicOnlineBookingDto) {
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
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post()
  createStaffBooking(@CurrentUser() user: AuthUser, @Body() dto: StaffBookingDto) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.appointmentsService.createBooking(user.tenantId, {
      ...dto,
      createdByUserId: user.userId,
    });
  }
}

