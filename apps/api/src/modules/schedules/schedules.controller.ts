import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { OnlinePaymentPolicy, RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import {
  assertBranchAccess,
  getBranchFilter,
  resolveTenantId,
} from '../../common/utils/tenant-scope';
import { toUtcDateOnly } from '../../common/utils/date-utils';

class CreateScheduleDto {
  @IsString()
  branchId!: string;

  @IsString()
  doctorId!: string;

  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek!: number;

  @IsString()
  label!: string;

  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'arrivalTime must be HH:mm' })
  arrivalTime!: string;

  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'expectedStartTime must be HH:mm' })
  expectedStartTime!: string;

  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'sessionEndTime must be HH:mm' })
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

class UpdateScheduleDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek?: number;

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'arrivalTime must be HH:mm' })
  arrivalTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'expectedStartTime must be HH:mm' })
  expectedStartTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'sessionEndTime must be HH:mm' })
  sessionEndTime?: string;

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

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class GenerateSessionsDto {
  @IsOptional()
  @IsString()
  date?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(14)
  days?: number;
}

function combineDateAndTime(dateIso: string, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    throw new BadRequestException(`Invalid time format: ${hhmm}`);
  }
  const d = new Date(`${dateIso}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException(`Invalid date/time: ${dateIso} ${hhmm}`);
  }
  return d;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('schedules')
export class SchedulesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async findAll(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);

    return this.prisma.doctorSchedule.findMany({
      where: {
        tenantId,
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
      include: {
        doctor: { select: { id: true, fullName: true } },
        branch: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { expectedStartTime: 'asc' }],
    });
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateScheduleDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    assertBranchAccess(user, dto.branchId);

    const [branch, doctor] = await Promise.all([
      this.prisma.branch.findFirst({ where: { id: dto.branchId, tenantId }, select: { id: true } }),
      this.prisma.doctor.findFirst({ where: { id: dto.doctorId, tenantId }, select: { id: true } }),
    ]);
    if (!branch) throw new NotFoundException('Branch not found in this tenant');
    if (!doctor) throw new NotFoundException('Doctor not found in this tenant');

    return this.prisma.doctorSchedule.create({
      data: {
        tenantId,
        branchId: dto.branchId,
        doctorId: dto.doctorId,
        dayOfWeek: dto.dayOfWeek,
        label: dto.label.trim(),
        arrivalTime: dto.arrivalTime,
        expectedStartTime: dto.expectedStartTime,
        sessionEndTime: dto.sessionEndTime,
        avgConsultationMins: dto.avgConsultationMins ?? 5,
        maxPatients: dto.maxPatients ?? 30,
        onlinePaymentPolicy: dto.onlinePaymentPolicy ?? OnlinePaymentPolicy.PAY_AT_RECEPTION,
      },
      include: {
        doctor: { select: { id: true, fullName: true } },
        branch: { select: { id: true, name: true, code: true } },
      },
    });
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateScheduleDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.doctorSchedule.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Schedule not found');
    assertBranchAccess(user, existing.branchId);

    return this.prisma.doctorSchedule.update({
      where: { id },
      data: {
        dayOfWeek: dto.dayOfWeek ?? existing.dayOfWeek,
        label: dto.label !== undefined ? dto.label.trim() : existing.label,
        arrivalTime: dto.arrivalTime ?? existing.arrivalTime,
        expectedStartTime: dto.expectedStartTime ?? existing.expectedStartTime,
        sessionEndTime: dto.sessionEndTime ?? existing.sessionEndTime,
        avgConsultationMins: dto.avgConsultationMins ?? existing.avgConsultationMins,
        maxPatients: dto.maxPatients ?? existing.maxPatients,
        onlinePaymentPolicy: dto.onlinePaymentPolicy ?? existing.onlinePaymentPolicy,
        isActive: dto.isActive ?? existing.isActive,
      },
      include: {
        doctor: { select: { id: true, fullName: true } },
        branch: { select: { id: true, name: true, code: true } },
      },
    });
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.doctorSchedule.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Schedule not found');
    assertBranchAccess(user, existing.branchId);

    await this.prisma.doctorSchedule.delete({ where: { id } });
    return { deleted: true, id };
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post('generate')
  async generateSessions(@CurrentUser() user: AuthUser, @Body() dto: GenerateSessionsDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);

    const sessionDate = toUtcDateOnly(dto.date);
    const dateIso = sessionDate.toISOString().slice(0, 10);
    const dayOfWeek = sessionDate.getUTCDay();

    const schedules = await this.prisma.doctorSchedule.findMany({
      where: {
        tenantId,
        dayOfWeek,
        isActive: true,
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
    });

    const createdSessions: any[] = [];
    let skippedCount = 0;

    for (const sch of schedules) {
      const existing = await this.prisma.doctorSession.findFirst({
        where: {
          tenantId,
          sessionDate,
          OR: [
            { scheduleId: sch.id },
            {
              doctorId: sch.doctorId,
              branchId: sch.branchId,
              label: sch.label,
            },
          ],
        },
        select: { id: true },
      });

      if (existing) {
        skippedCount++;
        continue;
      }

      const created = await this.prisma.doctorSession.create({
        data: {
          tenantId,
          branchId: sch.branchId,
          doctorId: sch.doctorId,
          scheduleId: sch.id,
          label: sch.label,
          sessionDate,
          arrivalTime: combineDateAndTime(dateIso, sch.arrivalTime),
          expectedStartTime: combineDateAndTime(dateIso, sch.expectedStartTime),
          sessionEndTime: combineDateAndTime(dateIso, sch.sessionEndTime),
          avgConsultationMins: sch.avgConsultationMins,
          maxPatients: sch.maxPatients,
          onlinePaymentPolicy: sch.onlinePaymentPolicy,
        },
      });
      createdSessions.push(created);
    }

    return {
      date: dateIso,
      dayOfWeek,
      createdCount: createdSessions.length,
      skippedCount,
      createdSessions,
    };
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post('generate-week')
  async generateWeekSessions(@CurrentUser() user: AuthUser, @Body() dto: GenerateSessionsDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);
    const startDate = toUtcDateOnly(dto.date);
    const totalDays = dto.days ?? 7;

    const allSchedules = await this.prisma.doctorSchedule.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
    });

    let createdCount = 0;
    let skippedCount = 0;

    for (let offset = 0; offset < totalDays; offset++) {
      const targetDate = new Date(startDate.getTime() + offset * 86400000);
      const dateIso = targetDate.toISOString().slice(0, 10);
      const dow = targetDate.getUTCDay();
      const daySchedules = allSchedules.filter((s) => s.dayOfWeek === dow);

      for (const sch of daySchedules) {
        const existing = await this.prisma.doctorSession.findFirst({
          where: {
            tenantId,
            sessionDate: targetDate,
            OR: [
              { scheduleId: sch.id },
              {
                doctorId: sch.doctorId,
                branchId: sch.branchId,
                label: sch.label,
              },
            ],
          },
          select: { id: true },
        });

        if (existing) {
          skippedCount++;
          continue;
        }

        await this.prisma.doctorSession.create({
          data: {
            tenantId,
            branchId: sch.branchId,
            doctorId: sch.doctorId,
            scheduleId: sch.id,
            label: sch.label,
            sessionDate: targetDate,
            arrivalTime: combineDateAndTime(dateIso, sch.arrivalTime),
            expectedStartTime: combineDateAndTime(dateIso, sch.expectedStartTime),
            sessionEndTime: combineDateAndTime(dateIso, sch.sessionEndTime),
            avgConsultationMins: sch.avgConsultationMins,
            maxPatients: sch.maxPatients,
            onlinePaymentPolicy: sch.onlinePaymentPolicy,
          },
        });
        createdCount++;
      }
    }

    return {
      startDate: startDate.toISOString().slice(0, 10),
      days: totalDays,
      createdCount,
      skippedCount,
    };
  }
}
