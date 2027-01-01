import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { ItemKind, RoleCode, StockMovementType } from '@prisma/client';
import { InventoryService } from './inventory.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';

class UpdateEntitlementsDto {
  @IsOptional()
  @IsBoolean()
  onlineBookingEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  tvDisplayEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  inventoryEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pharmacyEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  batchExpiryEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  receptionStockViewEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  receptionStockUpdateEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  allowNegativeStock?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  chitPrintCopies?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  receiptPrintCopies?: number;

  @IsOptional()
  @IsIn(['AUTO_CUT', 'AUTO_DELAY', 'WAIT_CONFIRM'])
  printCopyMode?: 'AUTO_CUT' | 'AUTO_DELAY' | 'WAIT_CONFIRM';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  printCopyDelaySeconds?: number;
}

class CreateItemDto {
  @IsOptional()
  @IsString()
  sku?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  genericName?: string;

  @IsOptional()
  @IsEnum(ItemKind)
  kind?: ItemKind;

  @IsOptional()
  @IsString()
  categoryName?: string;

  @IsOptional()
  @IsString()
  strength?: string;

  @IsOptional()
  @IsString()
  dosageForm?: string;

  @IsOptional()
  @IsString()
  baseUnit?: string;

  @IsOptional()
  @IsString()
  packUnit?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  unitsPerPack?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  unitsPerCard?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  reorderLevel?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultSellingPrice?: number;

  @IsOptional()
  @IsString()
  warnings?: string;
}

class ReceiveStockDto {
  @IsString()
  branchId!: string;

  @IsString()
  itemId!: string;

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsString()
  batchNumber!: string;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @IsOptional()
  @IsString()
  locationName?: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsBoolean()
  isPackQuantity?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sellingPrice?: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

class AdjustStockDto {
  @IsString()
  batchId!: string;

  @IsEnum(StockMovementType)
  type!: StockMovementType;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsString()
  reason!: string;
}

class CreateSupplierDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('entitlements')
  async getEntitlements(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.inventoryService.getOrCreateEntitlement(tenantId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER)
  @Patch('entitlements')
  async updateEntitlements(@CurrentUser() user: AuthUser, @Body() dto: UpdateEntitlementsDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.inventoryService.updateEntitlements(tenantId, user, dto);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.RECEPTIONIST,
    RoleCode.PHARMACIST,
    RoleCode.DOCTOR,
  )
  @Get('alerts')
  async getAlerts(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.inventoryService.getAlerts(tenantId, user, branchId);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.RECEPTIONIST,
    RoleCode.PHARMACIST,
    RoleCode.DOCTOR,
  )
  @Get('items')
  async listItems(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('q') q?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    await this.inventoryService.assertCanViewStock(tenantId, user);
    return this.inventoryService.listItems(tenantId, branchId, q);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.PHARMACIST,
    RoleCode.RECEPTIONIST,
  )
  @Post('items')
  async createItem(@CurrentUser() user: AuthUser, @Body() dto: CreateItemDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    await this.inventoryService.assertCanUpdateStock(tenantId, user);
    return this.inventoryService.createItem(tenantId, user.userId, dto);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.PHARMACIST,
    RoleCode.RECEPTIONIST,
  )
  @Post('receive')
  async receiveStock(@CurrentUser() user: AuthUser, @Body() dto: ReceiveStockDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    await this.inventoryService.assertCanUpdateStock(tenantId, user);
    return this.inventoryService.receiveStock(tenantId, user.userId, dto);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.PHARMACIST,
    RoleCode.RECEPTIONIST,
  )
  @Post('adjust')
  async adjustStock(@CurrentUser() user: AuthUser, @Body() dto: AdjustStockDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    await this.inventoryService.assertCanUpdateStock(tenantId, user);
    return this.inventoryService.adjustStock(tenantId, user.userId, dto);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.PHARMACIST,
    RoleCode.RECEPTIONIST,
  )
  @Get('movements')
  async listMovements(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('itemId') itemId?: string,
  ) {
    const tenantId = await resolveTenantId(user, this.prisma);
    await this.inventoryService.assertCanViewStock(tenantId, user);
    return this.inventoryService.listMovements(tenantId, branchId, itemId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Get('suppliers')
  async listSuppliers(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.inventoryService.listSuppliers(tenantId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER)
  @Post('suppliers')
  async createSupplier(@CurrentUser() user: AuthUser, @Body() dto: CreateSupplierDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.inventoryService.createSupplier(tenantId, dto);
  }
}
