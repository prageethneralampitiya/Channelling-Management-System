import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { RoleCode, SettlementFrequency } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { getRequestIp } from '../../common/utils/request-context';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';

class CreateDoctorDto {
  @IsString()
  fullName!: string;

  @IsOptional()
  @IsString()
  slmcNumber?: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsString()
  specialtyName?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultDoctorFee?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultClinicFee?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  avgConsultationMins?: number;

  @IsOptional()
  @IsEnum(SettlementFrequency)
  settlementFrequency?: SettlementFrequency;
}

class UpdateDoctorDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  slmcNumber?: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsString()
  specialtyName?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultDoctorFee?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultClinicFee?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  avgConsultationMins?: number;

  @IsOptional()
  @IsEnum(SettlementFrequency)
  settlementFrequency?: SettlementFrequency;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('doctors')
export class DoctorsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async findAll(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.prisma.doctor.findMany({
      where: { tenantId },
      include: {
        user: { select: { id: true, email: true, isActive: true } },
        specialties: { include: { specialty: true } },
        branches: { include: { branch: { select: { id: true, name: true, code: true } } } },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @RequirePermissions('doctors.manage')
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateDoctorDto) {
    const tenantId = await resolveTenantId(user, this.prisma);

    return this.prisma.$transaction(async (tx) => {
      const targetBranchId =
        dto.branchId ||
        (await tx.branch.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' } }))?.id;

      let userId: string | undefined;
      if (dto.email && dto.password) {
        const normalizedEmail = dto.email.toLowerCase().trim();
        const existingUser = await tx.user.findUnique({ where: { email: normalizedEmail } });
        if (existingUser) {
          throw new BadRequestException(`Email ${normalizedEmail} is already in use`);
        }

        const passwordHash = await bcrypt.hash(dto.password, 10);
        const createdUser = await tx.user.create({
          data: {
            tenantId,
            fullName: dto.fullName.trim(),
            email: normalizedEmail,
            mobile: dto.mobile,
            passwordHash,
          },
        });
        userId = createdUser.id;

        const doctorRole = await tx.role.findUnique({ where: { code: RoleCode.DOCTOR } });
        if (doctorRole) {
          await tx.userRole.create({
            data: {
              userId: createdUser.id,
              roleId: doctorRole.id,
              branchId: targetBranchId ?? null,
            },
          });
        }
      }

      const doctor = await tx.doctor.create({
        data: {
          tenantId,
          userId,
          fullName: dto.fullName.trim(),
          slmcNumber: dto.slmcNumber?.trim() || null,
          mobile: dto.mobile?.trim() || null,
          email: dto.email?.toLowerCase().trim() || null,
          defaultDoctorFee: dto.defaultDoctorFee ?? 2500,
          defaultClinicFee: dto.defaultClinicFee ?? 500,
          avgConsultationMins: dto.avgConsultationMins ?? 5,
          settlementFrequency: dto.settlementFrequency ?? SettlementFrequency.WEEKLY,
        },
      });

      if (dto.specialtyName?.trim()) {
        const specialty = await tx.specialty.upsert({
          where: { tenantId_name: { tenantId, name: dto.specialtyName.trim() } },
          update: {},
          create: { tenantId, name: dto.specialtyName.trim() },
        });
        await tx.doctorSpecialty.create({
          data: { doctorId: doctor.id, specialtyId: specialty.id },
        });
      }

      if (targetBranchId) {
        await tx.doctorBranch.create({
          data: { doctorId: doctor.id, branchId: targetBranchId },
        });
      }

      return tx.doctor.findUnique({
        where: { id: doctor.id },
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          specialties: { include: { specialty: true } },
          branches: { include: { branch: { select: { id: true, name: true, code: true } } } },
        },
      });
    });
  }

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @RequirePermissions('doctors.manage')
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateDoctorDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);

    const existing = await this.prisma.doctor.findFirst({
      where: { id, tenantId },
      include: { user: true },
    });
    if (!existing) throw new NotFoundException('Doctor not found');

    return this.prisma.$transaction(async (tx) => {
      const normalizedEmail = dto.email?.toLowerCase().trim();
      let linkedUserId = existing.userId;

      if (linkedUserId) {
        // Update existing login account email / password / name
        const userUpdate: any = {};
        if (dto.fullName?.trim()) userUpdate.fullName = dto.fullName.trim();
        if (dto.mobile !== undefined) userUpdate.mobile = dto.mobile.trim() || null;
        if (dto.isActive !== undefined) userUpdate.isActive = dto.isActive;

        if (normalizedEmail && normalizedEmail !== existing.user?.email) {
          const emailTaken = await tx.user.findUnique({ where: { email: normalizedEmail } });
          if (emailTaken && emailTaken.id !== linkedUserId) {
            throw new BadRequestException(`Email ${normalizedEmail} is already in use`);
          }
          userUpdate.email = normalizedEmail;
        }

        if (dto.password) {
          userUpdate.passwordHash = await bcrypt.hash(dto.password, 10);
        }

        if (Object.keys(userUpdate).length > 0) {
          await tx.user.update({
            where: { id: linkedUserId },
            data: userUpdate,
          });
        }
      } else if (dto.password) {
        // Doctor had no login account yet — create one now
        const accountEmail = normalizedEmail || existing.email?.toLowerCase().trim();
        if (!accountEmail) {
          throw new BadRequestException('Email is required to create a doctor login account');
        }
        const emailTaken = await tx.user.findUnique({ where: { email: accountEmail } });
        if (emailTaken) {
          throw new BadRequestException(`Email ${accountEmail} is already in use`);
        }

        const passwordHash = await bcrypt.hash(dto.password, 10);
        const createdUser = await tx.user.create({
          data: {
            tenantId,
            fullName: dto.fullName?.trim() || existing.fullName,
            email: accountEmail,
            mobile: dto.mobile?.trim() || existing.mobile,
            passwordHash,
          },
        });
        linkedUserId = createdUser.id;

        const targetBranchId =
          dto.branchId ||
          (await tx.branch.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' } }))?.id;
        const doctorRole = await tx.role.findUnique({ where: { code: RoleCode.DOCTOR } });
        if (doctorRole) {
          await tx.userRole.create({
            data: {
              userId: createdUser.id,
              roleId: doctorRole.id,
              branchId: targetBranchId ?? null,
            },
          });
        }
      }

      await tx.doctor.update({
        where: { id },
        data: {
          userId: linkedUserId,
          fullName: dto.fullName?.trim() ?? existing.fullName,
          slmcNumber: dto.slmcNumber !== undefined ? dto.slmcNumber.trim() || null : existing.slmcNumber,
          mobile: dto.mobile !== undefined ? dto.mobile.trim() || null : existing.mobile,
          email: normalizedEmail !== undefined ? normalizedEmail || null : existing.email,
          defaultDoctorFee: dto.defaultDoctorFee ?? existing.defaultDoctorFee,
          defaultClinicFee: dto.defaultClinicFee ?? existing.defaultClinicFee,
          avgConsultationMins: dto.avgConsultationMins ?? existing.avgConsultationMins,
          settlementFrequency: dto.settlementFrequency ?? existing.settlementFrequency,
          isActive: dto.isActive ?? existing.isActive,
        },
      });

      if (dto.specialtyName !== undefined) {
        await tx.doctorSpecialty.deleteMany({ where: { doctorId: id } });
        if (dto.specialtyName.trim()) {
          const specialty = await tx.specialty.upsert({
            where: { tenantId_name: { tenantId, name: dto.specialtyName.trim() } },
            update: {},
            create: { tenantId, name: dto.specialtyName.trim() },
          });
          await tx.doctorSpecialty.create({
            data: { doctorId: id, specialtyId: specialty.id },
          });
        }
      }

      if (dto.branchId) {
        await tx.doctorBranch.upsert({
          where: { doctorId_branchId: { doctorId: id, branchId: dto.branchId } },
          update: {},
          create: { doctorId: id, branchId: dto.branchId },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId: user.userId,
          action: 'DOCTOR_UPDATED',
          entityType: 'Doctor',
          entityId: id,
          ipAddress: getRequestIp(),
          afterData: {
            fullName: dto.fullName ?? existing.fullName,
            email: normalizedEmail ?? existing.email,
            passwordChanged: Boolean(dto.password),
          },
        },
      });

      return tx.doctor.findUnique({
        where: { id },
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          specialties: { include: { specialty: true } },
          branches: { include: { branch: { select: { id: true, name: true, code: true } } } },
        },
      });
    });
  }
}

