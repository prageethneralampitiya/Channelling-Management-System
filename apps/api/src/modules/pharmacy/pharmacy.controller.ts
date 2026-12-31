import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  PaymentMethod,
  PrescriptionStatus,
  ReturnCondition,
  RoleCode,
} from '@prisma/client';
import { PharmacyService } from './pharmacy.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';

class PrescriptionItemDto {
  @IsOptional()
  @IsString()
  inventoryItemId?: string;

  @IsString()
  medicineName!: string;

  @IsOptional()
  @IsString()
  dosage?: string;

  @IsOptional()
  @IsString()
  frequency?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationDays?: number;

  @IsInt()
  @Min(1)
  quantityPrescribed!: number;

  @IsOptional()
  @IsString()
  instructions?: string;
}

class CreatePrescriptionDto {
  @IsString()
  branchId!: string;

  @IsString()
  doctorId!: string;

  @IsString()
  patientId!: string;

  @IsOptional()
  @IsString()
  appointmentId?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemDto)
  items!: PrescriptionItemDto[];
}

class DispenseItemDto {
  @IsString()
  itemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsString()
  batchId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;
}

class DispenseDto {
  @IsString()
  branchId!: string;

  @IsOptional()
  @IsString()
  patientId?: string;

  @IsString()
  patientName!: string;

  @IsOptional()
  @IsString()
  appointmentId?: string;

  @IsOptional()
  @IsString()
  prescriptionId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DispenseItemDto)
  items!: DispenseItemDto[];
}

class ReturnMedicineDto {
  @IsString()
  saleId!: string;

  @IsString()
  saleItemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsEnum(ReturnCondition)
  condition!: ReturnCondition;

  @IsString()
  reason!: string;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('pharmacy')
export class PharmacyController {
  constructor(
    private readonly pharmacyService: PharmacyService,
    private readonly prisma: PrismaService,
  ) {}

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.PHARMACIST,
    RoleCode.DOCTOR,
  )
  @Get('prescriptions')
  async listPrescriptions(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: PrescriptionStatus,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.pharmacyService.listPrescriptions(tenantId, status);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.DOCTOR)
  @Post('prescriptions')
  async createPrescription(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePrescriptionDto,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.pharmacyService.createPrescription(tenantId, user.userId, dto);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.PHARMACIST)
  @Get('sales')
  async listSales(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.pharmacyService.listSales(tenantId, branchId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.PHARMACIST)
  @Get('reports')
  async getReports(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.pharmacyService.getPharmacyReports(tenantId, branchId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.PHARMACIST)
  @Post('dispense')
  async dispense(@CurrentUser() user: AuthUser, @Body() dto: DispenseDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.pharmacyService.dispense(tenantId, user.userId, dto);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.PHARMACIST)
  @Post('returns')
  async processReturn(@CurrentUser() user: AuthUser, @Body() dto: ReturnMedicineDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.pharmacyService.processReturn(tenantId, user.userId, dto);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.PHARMACIST)
  @Post('sales/:id/receipt')
  async issueReceipt(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.pharmacyService.issuePharmacyReceipt(tenantId, id);
  }
}
