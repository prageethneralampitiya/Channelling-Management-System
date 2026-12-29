import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { OnlinePaymentPolicy, RoleCode, SessionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

class CreateSessionDto {
  @IsString()
  branchId!: string;

  @IsString()
  doctorId!: string;

  @IsOptional()
  @IsString()
  label?: string;

  @IsDateString()
  sessionDate!: string;

  @IsDateString()
  arrivalTime!: string;

  @IsDateString()
  expectedStartTime!: string;

  @IsDateString()
  sessionEndTime!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  avgConsultationMins?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxPatients?: number;

  @IsOptional()
  @IsEnum(OnlinePaymentPolicy)
  onlinePaymentPolicy?: OnlinePaymentPolicy;
}

class UpdateSessionStatusDto {
  @IsOptional()
  @IsEnum(SessionStatus)
  status?: SessionStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  delayMinutes?: number;
}

@Controller('sessions')
export class SessionsController {
  constructor(private readonly prisma: PrismaService) {}

  // Public endpoint for patient online booking portal
  @Get('public')
  findPublicSessions(@Query('tenantSlug') tenantSlug = 'lanka-care-medical') {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return this.prisma.doctorSession.findMany({
      where: {
        tenant: { slug: tenantSlug, isActive: true },
        sessionDate: { gte: today },
        status: { in: [SessionStatus.OPEN, SessionStatus.IN_PROGRESS, SessionStatus.SCHEDULED] },
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        doctor: {
          select: {
            id: true,
            fullName: true,
            slmcNumber: true,
            defaultDoctorFee: true,
            defaultClinicFee: true,
            avgConsultationMins: true,
            specialties: { include: { specialty: true } },
          },
        },
      },
      orderBy: [{ sessionDate: 'asc' }, { expectedStartTime: 'asc' }],
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('date') date?: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    const targetDate = date ? new Date(date) : new Date();
    targetDate.setHours(0, 0, 0, 0);

    return this.prisma.doctorSession.findMany({
      where: {
        tenantId: user.tenantId,
        ...(user.roles.includes(RoleCode.DOCTOR) && user.doctorId
          ? { doctorId: user.doctorId }
          : {}),
        sessionDate: { gte: targetDate },
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        doctor: {
          select: {
            id: true,
            fullName: true,
            defaultDoctorFee: true,
            defaultClinicFee: true,
            specialties: { include: { specialty: true } },
          },
        },
        _count: { select: { queueEntries: true } },
      },
      orderBy: [{ sessionDate: 'asc' }, { expectedStartTime: 'asc' }],
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.prisma.doctorSession.create({
      data: {
        tenantId: user.tenantId,
        branchId: dto.branchId,
        doctorId: dto.doctorId,
        label: dto.label ?? 'General Session',
        sessionDate: new Date(dto.sessionDate),
        arrivalTime: new Date(dto.arrivalTime),
        expectedStartTime: new Date(dto.expectedStartTime),
        sessionEndTime: new Date(dto.sessionEndTime),
        avgConsultationMins: dto.avgConsultationMins ?? 5,
        maxPatients: dto.maxPatients ?? 30,
        onlinePaymentPolicy: dto.onlinePaymentPolicy ?? OnlinePaymentPolicy.PAY_AT_RECEPTION,
      },
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Patch(':id')
  async updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateSessionStatusDto,
  ) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    const existing = await this.prisma.doctorSession.findFirst({
      where: { id, tenantId: user.tenantId },
    });
    if (!existing) throw new NotFoundException('Session not found');

    const updated = await this.prisma.doctorSession.update({
      where: { id },
      data: {
        status: dto.status ?? existing.status,
        delayMinutes: dto.delayMinutes ?? existing.delayMinutes,
        actualStartTime:
          dto.status === SessionStatus.IN_PROGRESS && !existing.actualStartTime
            ? new Date()
            : existing.actualStartTime,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'SESSION_UPDATED',
        entityType: 'DoctorSession',
        entityId: id,
        beforeData: { status: existing.status, delayMinutes: existing.delayMinutes },
        afterData: { status: updated.status, delayMinutes: updated.delayMinutes },
      },
    });

    return updated;
  }
}

