import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsDateString, IsOptional, IsString, ValidateIf } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';
import {
  generateNextPatientCode,
  retryOnUniqueConflict,
} from '../../common/utils/code-generator';
import { getRequestIp } from '../../common/utils/request-context';

class CreatePatientDto {
  @IsString()
  fullName!: string;

  @IsString()
  mobile!: string;

  @IsOptional()
  @IsString()
  altPhone?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '' && value !== null && value !== undefined)
  @IsDateString()
  dateOfBirth?: string | null;

  @IsOptional()
  @IsString()
  gender?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  emergencyContact?: string;
}

class UpdatePatientDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  altPhone?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '' && value !== null && value !== undefined)
  @IsDateString()
  dateOfBirth?: string | null;

  @IsOptional()
  @IsString()
  gender?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  emergencyContact?: string;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('patients')
export class PatientsController {
  constructor(private readonly prisma: PrismaService) {}

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.RECEPTIONIST,
    RoleCode.CASHIER,
  )
  @Get()
  async search(@CurrentUser() user: AuthUser, @Query('q') q?: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const query = q?.trim();
    return this.prisma.patient.findMany({
      where: {
        tenantId,
        ...(query
          ? {
              OR: [
                { fullName: { contains: query, mode: 'insensitive' } },
                { mobile: { contains: query } },
                { patientCode: { contains: query, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      take: 30,
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.RECEPTIONIST,
    RoleCode.CASHIER,
  )
  @Get(':id')
  async findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const patient = await this.prisma.patient.findFirst({
      where: { id, tenantId },
      include: {
        appointments: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: {
            session: {
              select: {
                label: true,
                sessionDate: true,
                doctor: { select: { fullName: true } },
              },
            },
            branch: { select: { name: true } },
            queueEntry: { select: { queueNumber: true, status: true } },
            payments: { select: { amount: true, status: true, method: true, paidAt: true } },
          },
        },
      },
    });
    if (!patient) throw new NotFoundException('Patient not found');

    this.prisma.auditLog
      .create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'PATIENT_VIEWED',
          entityType: 'Patient',
          entityId: patient.id,
          ipAddress: getRequestIp(),
          afterData: {
            patientCode: patient.patientCode,
            source: 'PATIENTS_DIRECTORY',
          },
        },
      })
      .catch(() => {});

    return patient;
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreatePatientDto) {
    const tenantId = await resolveTenantId(user, this.prisma);

    return retryOnUniqueConflict(async () => {
      const patientCode = await generateNextPatientCode(this.prisma, tenantId);
      return this.prisma.patient.create({
        data: {
          tenantId,
          patientCode,
          fullName: dto.fullName.trim(),
          mobile: dto.mobile.trim(),
          altPhone: dto.altPhone?.trim() || null,
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
          gender: dto.gender?.trim() || null,
          address: dto.address?.trim() || null,
          emergencyContact: dto.emergencyContact?.trim() || null,
        },
      });
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdatePatientDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.patient.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Patient not found');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.patient.update({
        where: { id },
        data: {
          fullName: dto.fullName !== undefined ? dto.fullName.trim() : existing.fullName,
          mobile: dto.mobile !== undefined ? dto.mobile.trim() : existing.mobile,
          altPhone: dto.altPhone !== undefined ? dto.altPhone.trim() || null : existing.altPhone,
          dateOfBirth:
            dto.dateOfBirth !== undefined
              ? dto.dateOfBirth
                ? new Date(dto.dateOfBirth)
                : null
              : existing.dateOfBirth,
          gender: dto.gender !== undefined ? dto.gender.trim() || null : existing.gender,
          address: dto.address !== undefined ? dto.address.trim() || null : existing.address,
          emergencyContact:
            dto.emergencyContact !== undefined
              ? dto.emergencyContact.trim() || null
              : existing.emergencyContact,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'PATIENT_UPDATED',
          entityType: 'Patient',
          entityId: id,
          ipAddress: getRequestIp(),
          beforeData: { fullName: existing.fullName, mobile: existing.mobile },
          afterData: { fullName: updated.fullName, mobile: updated.mobile },
        },
      });

      return updated;
    });
  }
}

