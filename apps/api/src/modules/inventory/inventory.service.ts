import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ItemKind, RoleCode, StockMovementType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrCreateEntitlement(tenantId: string) {
    const [ent, tenant] = await Promise.all([
      this.prisma.tenantFeatureEntitlement.upsert({
        where: { tenantId },
        update: {},
        create: {
          tenantId,
          onlineBookingEnabled: true,
          tvDisplayEnabled: true,
          inventoryEnabled: true,
          pharmacyEnabled: false,
          batchExpiryEnabled: true,
          receptionStockViewEnabled: true,
          receptionStockUpdateEnabled: false,
          allowNegativeStock: false,
          chitPrintCopies: 1,
          receiptPrintCopies: 1,
          printCopyMode: 'AUTO_CUT',
          printCopyDelaySeconds: 4,
        },
      }),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { planCode: true },
      }),
    ]);

    return {
      ...ent,
      planCode: tenant?.planCode || 'SINGLE_CLINIC',
    };
  }

  async assertInventoryEnabled(tenantId: string) {
    const ent = await this.getOrCreateEntitlement(tenantId);
    if (!ent.inventoryEnabled) {
      throw new ForbiddenException(
        'Inventory module is not enabled for this clinic subscription. Contact Platform Super Admin.',
      );
    }
    return ent;
  }

  async assertCanViewStock(tenantId: string, actor: AuthUser) {
    const ent = await this.assertInventoryEnabled(tenantId);
    const isAdminOrClinical = actor.roles.some((r) =>
      ([
        RoleCode.SUPER_ADMIN,
        RoleCode.CLINIC_OWNER,
        RoleCode.BRANCH_MANAGER,
        RoleCode.PHARMACIST,
        RoleCode.DOCTOR,
      ] as RoleCode[]).includes(r),
    );
    if (!isAdminOrClinical && !ent.receptionStockViewEnabled) {
      throw new ForbiddenException(
        'Reception stock view is disabled. Clinic Owner or Super Admin must enable Reception Stock View access.',
      );
    }
    return ent;
  }

  async assertCanUpdateStock(tenantId: string, actor: AuthUser) {
    const ent = await this.assertInventoryEnabled(tenantId);
    const isAdminOrPharmacist = actor.roles.some((r) =>
      ([
        RoleCode.SUPER_ADMIN,
        RoleCode.CLINIC_OWNER,
        RoleCode.BRANCH_MANAGER,
        RoleCode.PHARMACIST,
      ] as RoleCode[]).includes(r),
    );
    if (!isAdminOrPharmacist && !ent.receptionStockUpdateEnabled) {
      throw new ForbiddenException(
        'Reception stock updates are disabled. Clinic Owner or Super Admin must enable Reception Stock Update access.',
      );
    }
    return ent;
  }

  async updateEntitlements(
    tenantId: string,
    actor: AuthUser,
    patch: {
      onlineBookingEnabled?: boolean;
      tvDisplayEnabled?: boolean;
      inventoryEnabled?: boolean;
      pharmacyEnabled?: boolean;
      batchExpiryEnabled?: boolean;
      receptionStockViewEnabled?: boolean;
      receptionStockUpdateEnabled?: boolean;
      allowNegativeStock?: boolean;
      chitPrintCopies?: number;
      receiptPrintCopies?: number;
      printCopyMode?: 'AUTO_CUT' | 'AUTO_DELAY' | 'WAIT_CONFIRM';
      printCopyDelaySeconds?: number;
    },
  ) {
    const isSuperAdmin = actor.roles.includes(RoleCode.SUPER_ADMIN);
    const current = await this.getOrCreateEntitlement(tenantId);

    // Level 1 (Super Admin) vs Level 2 (Clinic Owner) enforcement:
    // Clinic Owner cannot enable package features or change Super Admin print copy rules.
    if (
      !isSuperAdmin &&
      (patch.onlineBookingEnabled !== undefined ||
        patch.tvDisplayEnabled !== undefined ||
        patch.inventoryEnabled !== undefined ||
        patch.pharmacyEnabled !== undefined ||
        patch.batchExpiryEnabled !== undefined ||
        patch.chitPrintCopies !== undefined ||
        patch.receiptPrintCopies !== undefined ||
        patch.printCopyMode !== undefined ||
        patch.printCopyDelaySeconds !== undefined)
    ) {
      throw new ForbiddenException(
        'Only Platform Super Admin can change clinic package facilities and multi-copy print rules.',
      );
    }

    let nextInventory = patch.inventoryEnabled ?? current.inventoryEnabled;
    let nextPharmacy = patch.pharmacyEnabled ?? current.pharmacyEnabled;
    let nextReceptionView = patch.receptionStockViewEnabled ?? current.receptionStockViewEnabled;
    let nextReceptionUpdate =
      patch.receptionStockUpdateEnabled ?? current.receptionStockUpdateEnabled;

    // Business rules: Pharmacy depends on Inventory; disabling View disables Update; enabling Update enables View
    if (nextPharmacy && !nextInventory) {
      nextInventory = true;
    }
    if (!nextInventory) {
      nextPharmacy = false;
      nextReceptionView = false;
      nextReceptionUpdate = false;
    }
    if (patch.receptionStockViewEnabled === false) {
      nextReceptionUpdate = false;
    } else if (patch.receptionStockUpdateEnabled === true && !nextReceptionView) {
      nextReceptionView = true;
    }

    const updated = await this.prisma.tenantFeatureEntitlement.update({
      where: { tenantId },
      data: {
        onlineBookingEnabled: patch.onlineBookingEnabled ?? current.onlineBookingEnabled,
        tvDisplayEnabled: patch.tvDisplayEnabled ?? current.tvDisplayEnabled,
        inventoryEnabled: nextInventory,
        pharmacyEnabled: nextPharmacy,
        batchExpiryEnabled: patch.batchExpiryEnabled ?? current.batchExpiryEnabled,
        receptionStockViewEnabled: nextReceptionView,
        receptionStockUpdateEnabled: nextReceptionUpdate,
        allowNegativeStock: patch.allowNegativeStock ?? current.allowNegativeStock,
        chitPrintCopies: patch.chitPrintCopies ?? current.chitPrintCopies ?? 1,
        receiptPrintCopies: patch.receiptPrintCopies ?? current.receiptPrintCopies ?? 1,
        printCopyMode: patch.printCopyMode ?? current.printCopyMode ?? 'AUTO_CUT',
        printCopyDelaySeconds: patch.printCopyDelaySeconds ?? current.printCopyDelaySeconds ?? 4,
        updatedById: actor.userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: actor.userId,
        action: 'ENTITLEMENTS_UPDATED',
        entityType: 'TenantFeatureEntitlement',
        entityId: updated.id,
        beforeData: {
          inventoryEnabled: current.inventoryEnabled,
          pharmacyEnabled: current.pharmacyEnabled,
          receptionStockViewEnabled: current.receptionStockViewEnabled,
        },
        afterData: {
          inventoryEnabled: updated.inventoryEnabled,
          pharmacyEnabled: updated.pharmacyEnabled,
          receptionStockViewEnabled: updated.receptionStockViewEnabled,
          receptionStockUpdateEnabled: updated.receptionStockUpdateEnabled,
        },
      },
    });

    return updated;
  }

  async listItems(tenantId: string, branchId?: string, q?: string) {
    await this.assertInventoryEnabled(tenantId);
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const items = await this.prisma.inventoryItem.findMany({
      where: {
        tenantId,
        ...(q?.trim()
          ? {
              OR: [
                { name: { contains: q.trim(), mode: 'insensitive' } },
                { genericName: { contains: q.trim(), mode: 'insensitive' } },
                { sku: { contains: q.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        category: { select: { id: true, name: true } },
        batches: {
          where: {
            ...(branchId ? { branchId } : {}),
          },
          include: {
            branch: { select: { id: true, name: true, code: true } },
            supplier: { select: { id: true, name: true } },
          },
          orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
        },
      },
      orderBy: { name: 'asc' },
    });

    return items.map((item) => {
      let usableQty = 0;
      let expiredQty = 0;
      const batches = item.batches.map((b) => {
        const isExpired = b.expiryDate ? new Date(b.expiryDate) < now : false;
        if (isExpired) expiredQty += b.availableQty;
        else usableQty += b.availableQty;
        return {
          ...b,
          unitCost: Number(b.unitCost),
          sellingPrice: Number(b.sellingPrice),
          isExpired,
        };
      });

      return {
        ...item,
        defaultSellingPrice: Number(item.defaultSellingPrice),
        usableQty,
        expiredQty,
        isLowStock: usableQty <= item.reorderLevel,
        isOutOfStock: usableQty === 0,
        batches,
      };
    });
  }

  async createItem(
    tenantId: string,
    actorId: string,
    dto: {
      sku?: string;
      name: string;
      genericName?: string;
      kind?: ItemKind;
      categoryName?: string;
      strength?: string;
      dosageForm?: string;
      baseUnit?: string;
      packUnit?: string;
      unitsPerPack?: number;
      unitsPerCard?: number;
      reorderLevel?: number;
      defaultSellingPrice?: number;
      warnings?: string;
    },
  ) {
    await this.assertInventoryEnabled(tenantId);
    let normalizedSku = dto.sku?.trim().toUpperCase();
    if (!normalizedSku) {
      const slug = dto.name
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 14);
      const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
      normalizedSku = `MED-${slug || 'ITEM'}-${rand}`;
    }

    const exists = await this.prisma.inventoryItem.findUnique({
      where: { tenantId_sku: { tenantId, sku: normalizedSku } },
    });
    if (exists) {
      throw new BadRequestException(`SKU "${normalizedSku}" already exists in this clinic`);
    }

    return this.prisma.$transaction(async (tx) => {
      let categoryId: string | undefined;
      if (dto.categoryName?.trim()) {
        const cat = await tx.inventoryCategory.upsert({
          where: { tenantId_name: { tenantId, name: dto.categoryName.trim() } },
          update: {},
          create: { tenantId, name: dto.categoryName.trim() },
        });
        categoryId = cat.id;
      }

      const item = await tx.inventoryItem.create({
        data: {
          tenantId,
          categoryId,
          sku: normalizedSku,
          name: dto.name.trim(),
          genericName: dto.genericName?.trim() || null,
          kind: dto.kind ?? ItemKind.MEDICINE,
          strength: dto.strength?.trim() || null,
          dosageForm: dto.dosageForm?.trim() || null,
          baseUnit: dto.baseUnit?.trim() || 'tablets',
          packUnit: dto.packUnit?.trim() || null,
          unitsPerPack: dto.unitsPerPack ?? 0,
          unitsPerCard: dto.unitsPerCard ?? 0,
          reorderLevel: dto.reorderLevel ?? 20,
          defaultSellingPrice: dto.defaultSellingPrice ?? 0,
          warnings: dto.warnings?.trim() || null,
        },
        include: { category: true },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          action: 'INVENTORY_ITEM_CREATED',
          entityType: 'InventoryItem',
          entityId: item.id,
          afterData: { sku: item.sku, name: item.name, kind: item.kind },
        },
      });

      return item;
    });
  }

  async receiveStock(
    tenantId: string,
    actorId: string,
    dto: {
      branchId: string;
      itemId: string;
      supplierId?: string;
      batchNumber: string;
      expiryDate?: string;
      locationName?: string;
      quantity: number;
      isPackQuantity?: boolean;
      unitCost?: number;
      sellingPrice?: number;
      reason?: string;
    },
  ) {
    await this.assertInventoryEnabled(tenantId);
    if (dto.quantity <= 0) {
      throw new BadRequestException('Received quantity must be greater than zero');
    }

    const [branch, item] = await Promise.all([
      this.prisma.branch.findFirst({ where: { id: dto.branchId, tenantId } }),
      this.prisma.inventoryItem.findFirst({ where: { id: dto.itemId, tenantId } }),
    ]);
    if (!branch) throw new NotFoundException('Branch not found');
    if (!item) throw new NotFoundException('Inventory item not found');

    const baseQty = dto.isPackQuantity ? dto.quantity * Math.max(1, item.unitsPerPack) : dto.quantity;
    const normalizedBatch = dto.batchNumber.trim().toUpperCase();

    return this.prisma.$transaction(async (tx) => {
      const existingBatch = await tx.inventoryBatch.findUnique({
        where: {
          branchId_itemId_batchNumber: {
            branchId: branch.id,
            itemId: item.id,
            batchNumber: normalizedBatch,
          },
        },
      });

      let batch;
      if (existingBatch) {
        batch = await tx.inventoryBatch.update({
          where: { id: existingBatch.id },
          data: {
            initialQty: { increment: baseQty },
            availableQty: { increment: baseQty },
            unitCost: dto.unitCost ?? existingBatch.unitCost,
            sellingPrice: dto.sellingPrice ?? existingBatch.sellingPrice,
            expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : existingBatch.expiryDate,
            locationName: dto.locationName?.trim() || existingBatch.locationName,
          },
        });
      } else {
        batch = await tx.inventoryBatch.create({
          data: {
            tenantId,
            branchId: branch.id,
            itemId: item.id,
            supplierId: dto.supplierId || null,
            batchNumber: normalizedBatch,
            expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : null,
            locationName: dto.locationName?.trim() || 'Main Store',
            unitCost: dto.unitCost ?? 0,
            sellingPrice: dto.sellingPrice ?? item.defaultSellingPrice,
            initialQty: baseQty,
            availableQty: baseQty,
          },
        });
      }

      const movement = await tx.stockMovement.create({
        data: {
          tenantId,
          branchId: branch.id,
          itemId: item.id,
          batchId: batch.id,
          type: StockMovementType.RECEIPT,
          quantityDelta: baseQty,
          balanceAfter: batch.availableQty,
          unitCost: dto.unitCost ?? batch.unitCost,
          referenceType: 'STOCK_RECEIPT',
          reason: dto.reason?.trim() || 'Stock received',
          performedById: actorId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          action: 'STOCK_RECEIVED',
          entityType: 'InventoryBatch',
          entityId: batch.id,
          afterData: {
            itemName: item.name,
            batchNumber: batch.batchNumber,
            quantityAdded: baseQty,
            balanceAfter: batch.availableQty,
          },
        },
      });

      return { batch, movement };
    });
  }

  async adjustStock(
    tenantId: string,
    actorId: string,
    dto: {
      batchId: string;
      type: StockMovementType;
      quantity: number;
      reason: string;
    },
  ) {
    const ent = await this.assertInventoryEnabled(tenantId);
    if (dto.quantity <= 0) {
      throw new BadRequestException('Adjustment quantity must be greater than zero');
    }
    if (!dto.reason?.trim()) {
      throw new BadRequestException('A reason is required for stock adjustments/deductions');
    }

    const isOut =
      dto.type === StockMovementType.MANUAL_OUT ||
      dto.type === StockMovementType.ADJUSTMENT_OUT ||
      dto.type === StockMovementType.EXPIRED_WRITE_OFF ||
      dto.type === StockMovementType.DISPENSE ||
      dto.type === StockMovementType.TRANSFER_OUT;

    const delta = isOut ? -dto.quantity : dto.quantity;

    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.inventoryBatch.findFirst({
        where: { id: dto.batchId, tenantId },
        include: { item: { select: { name: true } } },
      });
      if (!batch) throw new NotFoundException('Inventory batch not found');

      // Block normal usage/dispensing of expired batches
      if (
        (dto.type === StockMovementType.MANUAL_OUT || dto.type === StockMovementType.DISPENSE) &&
        batch.expiryDate &&
        new Date(batch.expiryDate) < new Date(new Date().setHours(0, 0, 0, 0))
      ) {
        throw new BadRequestException(
          `Batch ${batch.batchNumber} is expired. Use EXPIRED_WRITE_OFF instead.`,
        );
      }

      if (isOut && !ent.allowNegativeStock) {
        // Atomic race-condition-proof deduction
        const updated = await tx.inventoryBatch.updateMany({
          where: { id: batch.id, availableQty: { gte: dto.quantity } },
          data: { availableQty: { decrement: dto.quantity } },
        });
        if (updated.count === 0) {
          throw new BadRequestException(
            `Insufficient stock in batch ${batch.batchNumber}. Available: ${batch.availableQty}`,
          );
        }
      } else {
        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: { availableQty: { increment: delta } },
        });
      }

      const refreshed = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } });

      const movement = await tx.stockMovement.create({
        data: {
          tenantId,
          branchId: batch.branchId,
          itemId: batch.itemId,
          batchId: batch.id,
          type: dto.type,
          quantityDelta: delta,
          balanceAfter: refreshed.availableQty,
          unitCost: batch.unitCost,
          referenceType: 'MANUAL_ADJUSTMENT',
          reason: dto.reason.trim(),
          performedById: actorId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          action: `STOCK_${dto.type}`,
          entityType: 'InventoryBatch',
          entityId: batch.id,
          beforeData: { availableQty: batch.availableQty },
          afterData: {
            itemName: batch.item.name,
            batchNumber: batch.batchNumber,
            delta,
            balanceAfter: refreshed.availableQty,
            reason: dto.reason.trim(),
          },
        },
      });

      return { batch: refreshed, movement };
    });
  }

  async getAlerts(tenantId: string, actor: AuthUser, branchId?: string) {
    const ent = await this.getOrCreateEntitlement(tenantId);
    if (!ent.inventoryEnabled) {
      return {
        inventoryEnabled: false,
        receptionStockViewEnabled: false,
        totalItems: 0,
        lowStockCount: 0,
        outOfStockCount: 0,
        expiringSoonCount: 0,
        expiredCount: 0,
        lowStockItems: [],
        expiringBatches: [],
      };
    }

    const isReceptionOnly =
      actor.roles.includes(RoleCode.RECEPTIONIST) &&
      !actor.roles.includes(RoleCode.CLINIC_OWNER) &&
      !actor.roles.includes(RoleCode.SUPER_ADMIN);

    if (isReceptionOnly && !ent.receptionStockViewEnabled) {
      return {
        inventoryEnabled: true,
        receptionStockViewEnabled: false,
        totalItems: 0,
        lowStockCount: 0,
        outOfStockCount: 0,
        expiringSoonCount: 0,
        expiredCount: 0,
        lowStockItems: [],
        expiringBatches: [],
      };
    }

    const items = await this.listItems(tenantId, branchId);
    const lowStockItems = items
      .filter((i) => i.isLowStock)
      .map((i) => ({
        id: i.id,
        sku: i.sku,
        name: i.name,
        strength: i.strength,
        baseUnit: i.baseUnit,
        usableQty: i.usableQty,
        reorderLevel: i.reorderLevel,
        isOutOfStock: i.isOutOfStock,
      }));

    const now = new Date();
    const soon = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);

    const batches = await this.prisma.inventoryBatch.findMany({
      where: {
        tenantId,
        ...(branchId ? { branchId } : {}),
        availableQty: { gt: 0 },
        expiryDate: { lte: soon },
      },
      include: {
        item: { select: { name: true, strength: true, baseUnit: true } },
        branch: { select: { name: true } },
      },
      orderBy: { expiryDate: 'asc' },
      take: 25,
    });

    const expiredCount = batches.filter((b) => b.expiryDate && new Date(b.expiryDate) < now).length;

    return {
      inventoryEnabled: true,
      receptionStockViewEnabled: ent.receptionStockViewEnabled,
      receptionStockUpdateEnabled: ent.receptionStockUpdateEnabled,
      pharmacyEnabled: ent.pharmacyEnabled,
      totalItems: items.length,
      lowStockCount: lowStockItems.length,
      outOfStockCount: lowStockItems.filter((i) => i.isOutOfStock).length,
      expiringSoonCount: batches.length - expiredCount,
      expiredCount,
      lowStockItems: lowStockItems.slice(0, 15),
      expiringBatches: batches.map((b) => ({
        id: b.id,
        batchNumber: b.batchNumber,
        itemName: b.item.name,
        strength: b.item.strength,
        branchName: b.branch.name,
        availableQty: b.availableQty,
        baseUnit: b.item.baseUnit,
        expiryDate: b.expiryDate,
        isExpired: b.expiryDate ? new Date(b.expiryDate) < now : false,
      })),
    };
  }

  async listMovements(tenantId: string, branchId?: string, itemId?: string) {
    await this.assertInventoryEnabled(tenantId);
    return this.prisma.stockMovement.findMany({
      where: {
        tenantId,
        ...(branchId ? { branchId } : {}),
        ...(itemId ? { itemId } : {}),
      },
      include: {
        item: { select: { sku: true, name: true, baseUnit: true } },
        batch: { select: { batchNumber: true, expiryDate: true } },
        branch: { select: { name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async listSuppliers(tenantId: string) {
    await this.assertInventoryEnabled(tenantId);
    return this.prisma.supplier.findMany({
      where: { tenantId, isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async createSupplier(
    tenantId: string,
    dto: { name: string; phone?: string; email?: string; address?: string },
  ) {
    await this.assertInventoryEnabled(tenantId);
    return this.prisma.supplier.create({
      data: {
        tenantId,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        address: dto.address?.trim() || null,
      },
    });
  }
}
