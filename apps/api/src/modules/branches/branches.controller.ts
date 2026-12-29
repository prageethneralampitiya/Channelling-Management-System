import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsNumber, IsOptional, IsString } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { getBranchFilter, resolveTenantId } from '../../common/utils/tenant-scope';

class CreateBranchDto {
  @IsString()
  name!: string;

  @IsString()
  code!: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsNumber()
  defaultServiceCharge?: number;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('branches')
export class BranchesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async findAll(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const branchFilter = getBranchFilter(user);
    return this.prisma.branch.findMany({
      where: {
        tenantId,
        ...(branchFilter ? { id: branchFilter } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(RoleCode.CLINIC_OWNER)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateBranchDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.prisma.branch.create({
      data: {
        tenantId,
        name: dto.name,
        code: dto.code.toUpperCase(),
        address: dto.address,
        phone: dto.phone,
        defaultServiceCharge: dto.defaultServiceCharge ?? 500,
      },
    });
  }
}

