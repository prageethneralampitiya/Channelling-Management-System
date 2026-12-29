import { Body, Controller, ForbiddenException, Get, Post, Query, UseGuards } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

class CreatePatientDto {
  @IsString()
  fullName!: string;

  @IsString()
  mobile!: string;

  @IsOptional()
  @IsString()
  altPhone?: string;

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

  @Get()
  search(@CurrentUser() user: AuthUser, @Query('q') q?: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    const query = q?.trim();
    return this.prisma.patient.findMany({
      where: {
        tenantId: user.tenantId,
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

  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreatePatientDto) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    const count = await this.prisma.patient.count({ where: { tenantId: user.tenantId } });
    const patientCode = `PAT-${String(count + 1).padStart(5, '0')}`;

    return this.prisma.patient.create({
      data: {
        tenantId: user.tenantId,
        patientCode,
        fullName: dto.fullName.trim(),
        mobile: dto.mobile.trim(),
        altPhone: dto.altPhone,
        gender: dto.gender,
        address: dto.address,
        emergencyContact: dto.emergencyContact,
      },
    });
  }
}

