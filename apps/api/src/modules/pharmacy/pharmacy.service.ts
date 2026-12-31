import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PaymentMethod,
  PaymentStatus,
  PharmacySaleStatus,
  PrescriptionStatus,
  ReturnCondition,
  StockMovementType,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';

@Injectable()
export class PharmacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
  ) {}

  async assertPharmacyEnabled(tenantId: string) {
    const ent = await this.inventoryService.getOrCreateEntitlement(tenantId);
    if (!ent.inventoryEnabled || !ent.pharmacyEnabled) {
      throw new ForbiddenException(
        'Pharmacy module is not enabled for this clinic. Enable Pharmacy in Super Admin Module Controls.',
      );
    }
    return ent;
  }

  async listPrescriptions(tenantId: string, status?: PrescriptionStatus) {
    return this.prisma.prescription.findMany({
      where: {
        tenantId,
        ...(status ? { status } : {}),
      },
      include: {
        doctor: { select: { id: true, fullName: true } },
        patient: { select: { id: true, fullName: true, mobile: true, patientCode: true } },
        branch: { select: { id: true, name: true, code: true } },
        appointment: { select: { id: true, channelChitNumber: true } },
        items: {
          include: {
            inventoryItem: {
              select: { id: true, sku: true, name: true, strength: true, baseUnit: true, defaultSellingPrice: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
  }

  async createPrescription(
    tenantId: string,
    actorId: string,
    dto: {
      branchId: string;
      doctorId: string;
      patientId: string;
      appointmentId?: string;
      notes?: string;
      items: {
        inventoryItemId?: string;
        medicineName: string;
        dosage?: string;
        frequency?: string;
        durationDays?: number;
        quantityPrescribed: number;
        instructions?: string;
      }[];
    },
  ) {
    await this.assertPharmacyEnabled(tenantId);
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one prescribed medicine is required');
    }

    const prescription = await this.prisma.prescription.create({
      data: {
        tenantId,
        branchId: dto.branchId,
        doctorId: dto.doctorId,
        patientId: dto.patientId,
        appointmentId: dto.appointmentId || null,
        notes: dto.notes?.trim() || null,
        items: {
          create: dto.items.map((it) => ({
            inventoryItemId: it.inventoryItemId || null,
            medicineName: it.medicineName.trim(),
            dosage: it.dosage?.trim() || null,
            frequency: it.frequency?.trim() || null,
            durationDays: it.durationDays ?? null,
            quantityPrescribed: it.quantityPrescribed,
            instructions: it.instructions?.trim() || null,
          })),
        },
      },
      include: {
        doctor: { select: { fullName: true } },
        patient: { select: { fullName: true, patientCode: true } },
        items: true,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId,
        action: 'PRESCRIPTION_CREATED',
        entityType: 'Prescription',
        entityId: prescription.id,
        afterData: {
          patientId: dto.patientId,
          itemCount: dto.items.length,
        },
      },
    });

    return prescription;
  }

  /**
   * Dispense medicines (from a Prescription OR Over-The-Counter) using FEFO
   * (First Expiry, First Out) automatic batch allocation + atomic stock deduction.
   */
  async dispense(
    tenantId: string,
    actorId: string,
    dto: {
      branchId: string;
      patientId?: string;
      patientName: string;
      appointmentId?: string;
      prescriptionId?: string;
      discountAmount?: number;
      paymentMethod?: PaymentMethod;
      items: {
        itemId: string;
        quantity: number;
        batchId?: string;
        unitPrice?: number;
      }[];
    },
  ) {
    const ent = await this.assertPharmacyEnabled(tenantId);
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one medicine item is required to dispense');
    }

    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenantId },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return this.prisma.$transaction(
      async (tx) => {
        const allocations: {
          itemId: string;
          batchId: string;
          quantity: number;
          balanceAfter: number;
          unitPrice: number;
          lineTotal: number;
          unitCost: number;
        }[] = [];

      for (const reqItem of dto.items) {
        if (reqItem.quantity <= 0) {
          throw new BadRequestException('Dispensed quantity must be positive');
        }

        const item = await tx.inventoryItem.findFirst({
          where: { id: reqItem.itemId, tenantId },
        });
        if (!item) throw new NotFoundException(`Inventory item not found: ${reqItem.itemId}`);

        let remainingToAllocate = reqItem.quantity;

        // Candidate non-expired batches in this branch ordered by earliest expiry first (FEFO)
        const candidateBatches = await tx.inventoryBatch.findMany({
          where: {
            tenantId,
            branchId: branch.id,
            itemId: item.id,
            ...(reqItem.batchId ? { id: reqItem.batchId } : {}),
            availableQty: { gt: 0 },
            OR: [{ expiryDate: null }, { expiryDate: { gte: today } }],
          },
          orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
        });

        for (const batch of candidateBatches) {
          if (remainingToAllocate <= 0) break;
          const takeQty = Math.min(batch.availableQty, remainingToAllocate);
          if (takeQty <= 0) continue;

          // Atomic conditional decrement to prevent concurrent overselling
          const dec = await tx.inventoryBatch.updateMany({
            where: { id: batch.id, availableQty: { gte: takeQty } },
            data: { availableQty: { decrement: takeQty } },
          });
          if (dec.count === 0) {
            throw new BadRequestException(
              `Concurrent stock change on batch ${batch.batchNumber}. Please retry.`,
            );
          }

          const unitPrice =
            reqItem.unitPrice !== undefined
              ? reqItem.unitPrice
              : Number(batch.sellingPrice) > 0
                ? Number(batch.sellingPrice)
                : Number(item.defaultSellingPrice);

          allocations.push({
            itemId: item.id,
            batchId: batch.id,
            quantity: takeQty,
            balanceAfter: batch.availableQty - takeQty,
            unitPrice,
            lineTotal: Number((unitPrice * takeQty).toFixed(2)),
            unitCost: Number(batch.unitCost),
          });

          remainingToAllocate -= takeQty;
        }

        if (remainingToAllocate > 0 && !ent.allowNegativeStock) {
          throw new BadRequestException(
            `Insufficient non-expired stock for "${item.name}" in ${branch.name} (short by ${remainingToAllocate} ${item.baseUnit}s).`,
          );
        }
      }

      const subtotal = Number(
        allocations.reduce((sum, a) => sum + a.lineTotal, 0).toFixed(2),
      );
      const discountAmount = Math.max(0, Math.min(subtotal, dto.discountAmount ?? 0));
      const totalAmount = Number((subtotal - discountAmount).toFixed(2));

      const saleCount = await tx.pharmacySale.count({ where: { branchId: branch.id } });
      const saleNumber = `PHM-${branch.code}-${String(saleCount + 1).padStart(5, '0')}`;

      const sale = await tx.pharmacySale.create({
        data: {
          tenantId,
          branchId: branch.id,
          patientId: dto.patientId || null,
          patientName: dto.patientName.trim(),
          appointmentId: dto.appointmentId || null,
          prescriptionId: dto.prescriptionId || null,
          saleNumber,
          subtotal,
          discountAmount,
          totalAmount,
          paymentMethod: dto.paymentMethod ?? PaymentMethod.CASH,
          paymentStatus: PaymentStatus.PAID,
          status: PharmacySaleStatus.COMPLETED,
          dispensedById: actorId,
          items: {
            create: allocations.map((a) => ({
              itemId: a.itemId,
              batchId: a.batchId,
              quantity: a.quantity,
              unitPrice: a.unitPrice,
              lineTotal: a.lineTotal,
            })),
          },
        },
        include: {
          items: {
            include: {
              item: { select: { name: true, strength: true, baseUnit: true } },
              batch: { select: { batchNumber: true, expiryDate: true } },
            },
          },
        },
      });

      // Record immutable stock ledger movements in a single batched insert
      if (allocations.length > 0) {
        await tx.stockMovement.createMany({
          data: allocations.map((a) => ({
            tenantId,
            branchId: branch.id,
            itemId: a.itemId,
            batchId: a.batchId,
            type: StockMovementType.DISPENSE,
            quantityDelta: -a.quantity,
            balanceAfter: a.balanceAfter,
            unitCost: a.unitCost,
            referenceType: 'PHARMACY_SALE',
            referenceId: sale.id,
            reason: `Dispensed (${saleNumber}) for ${dto.patientName.trim()}`,
            performedById: actorId,
          })),
        });
      }

      // If linked to a prescription, update dispensed counts & status
      if (dto.prescriptionId) {
        const rx = await tx.prescription.findFirst({
          where: { id: dto.prescriptionId, tenantId },
          include: { items: true },
        });
        if (rx) {
          for (const rxItem of rx.items) {
            if (!rxItem.inventoryItemId) continue;
            const dispensedForItem = allocations
              .filter((a) => a.itemId === rxItem.inventoryItemId)
              .reduce((sum, a) => sum + a.quantity, 0);
            if (dispensedForItem > 0) {
              await tx.prescriptionItem.update({
                where: { id: rxItem.id },
                data: { quantityDispensed: { increment: dispensedForItem } },
              });
            }
          }
          const updatedRxItems = await tx.prescriptionItem.findMany({
            where: { prescriptionId: rx.id },
          });
          const allFulfilled = updatedRxItems.every(
            (i) => i.quantityDispensed >= i.quantityPrescribed,
          );
          await tx.prescription.update({
            where: { id: rx.id },
            data: {
              status: allFulfilled
                ? PrescriptionStatus.DISPENSED
                : PrescriptionStatus.PARTIALLY_DISPENSED,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          action: 'PHARMACY_SALE_COMPLETED',
          entityType: 'PharmacySale',
          entityId: sale.id,
          afterData: {
            saleNumber,
            patientName: sale.patientName,
            totalAmount,
            itemCount: allocations.length,
          },
        },
      });

      return sale;
      },
      { maxWait: 10000, timeout: 25000 },
    );
  }

  async listSales(tenantId: string, branchId?: string) {
    return this.prisma.pharmacySale.findMany({
      where: {
        tenantId,
        ...(branchId ? { branchId } : {}),
      },
      include: {
        branch: { select: { name: true, code: true } },
        items: {
          include: {
            item: { select: { id: true, name: true, strength: true, baseUnit: true } },
            batch: { select: { batchNumber: true, expiryDate: true } },
            returns: true,
          },
        },
        returns: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
  }

  /**
   * Process a medicine return:
   * - UNOPENED_RESTOCKABLE -> restocks batch + immutable RETURN_RESTOCK movement
   * - Quarantine conditions -> does NOT become sellable stock
   */
  async processReturn(
    tenantId: string,
    actorId: string,
    dto: {
      saleId: string;
      saleItemId: string;
      quantity: number;
      condition: ReturnCondition;
      reason: string;
    },
  ) {
    await this.assertPharmacyEnabled(tenantId);
    if (dto.quantity <= 0) throw new BadRequestException('Return quantity must be positive');

    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.pharmacySale.findFirst({
        where: { id: dto.saleId, tenantId },
        include: { items: { include: { returns: true, batch: true, item: true } } },
      });
      if (!sale) throw new NotFoundException('Pharmacy sale not found');

      const saleItem = sale.items.find((i) => i.id === dto.saleItemId);
      if (!saleItem) throw new NotFoundException('Sale line item not found');

      const alreadyReturned = saleItem.returns.reduce((s, r) => s + r.quantity, 0);
      if (alreadyReturned + dto.quantity > saleItem.quantity) {
        throw new BadRequestException(
          `Cannot return ${dto.quantity}; only ${saleItem.quantity - alreadyReturned} remaining from this sale.`,
        );
      }

      const refundAmount = Number((Number(saleItem.unitPrice) * dto.quantity).toFixed(2));
      const shouldRestock = dto.condition === ReturnCondition.UNOPENED_RESTOCKABLE;

      const ret = await tx.pharmacyReturn.create({
        data: {
          tenantId,
          branchId: sale.branchId,
          saleId: sale.id,
          saleItemId: saleItem.id,
          quantity: dto.quantity,
          refundAmount,
          condition: dto.condition,
          restocked: shouldRestock,
          reason: dto.reason.trim(),
          processedById: actorId,
        },
      });

      if (shouldRestock) {
        const updatedBatch = await tx.inventoryBatch.update({
          where: { id: saleItem.batchId },
          data: { availableQty: { increment: dto.quantity } },
        });
        await tx.stockMovement.create({
          data: {
            tenantId,
            branchId: sale.branchId,
            itemId: saleItem.itemId,
            batchId: saleItem.batchId,
            type: StockMovementType.RETURN_RESTOCK,
            quantityDelta: dto.quantity,
            balanceAfter: updatedBatch.availableQty,
            unitCost: saleItem.batch.unitCost,
            referenceType: 'PHARMACY_RETURN',
            referenceId: ret.id,
            reason: `Unopened return restocked: ${dto.reason.trim()}`,
            performedById: actorId,
          },
        });
      }

      await tx.pharmacySale.update({
        where: { id: sale.id },
        data: { status: PharmacySaleStatus.PARTIALLY_RETURNED },
      });

      await tx.auditLog.create({
        data: {
          tenantId,
          actorId,
          action: 'PHARMACY_RETURN_PROCESSED',
          entityType: 'PharmacyReturn',
          entityId: ret.id,
          afterData: {
            saleNumber: sale.saleNumber,
            quantity: dto.quantity,
            condition: dto.condition,
            restocked: shouldRestock,
            refundAmount,
          },
        },
      });

      return ret;
    }, { maxWait: 10000, timeout: 25000 });
  }

  /**
   * Issue / reprint separate 80mm Pharmacy Receipt (never alters consultation receipt).
   */
  async issuePharmacyReceipt(tenantId: string, saleId: string) {
    const sale = await this.prisma.pharmacySale.findFirst({
      where: { id: saleId, tenantId },
      include: {
        tenant: { select: { name: true, phone: true, address: true, currency: true } },
        branch: { select: { name: true, phone: true, address: true, receiptFooter: true } },
        appointment: { select: { channelChitNumber: true } },
        items: {
          include: {
            item: { select: { name: true, strength: true, baseUnit: true } },
            batch: { select: { batchNumber: true, expiryDate: true } },
          },
        },
      },
    });
    if (!sale) throw new NotFoundException('Pharmacy sale not found');

    const updated = await this.prisma.pharmacySale.update({
      where: { id: sale.id },
      data: { printCount: { increment: 1 } },
    });

    return {
      saleId: sale.id,
      saleNumber: sale.saleNumber,
      printCount: updated.printCount,
      isDuplicate: updated.printCount > 1,
      printedAt: new Date().toISOString(),
      createdAt: sale.createdAt,
      clinicName: sale.tenant.name,
      clinicPhone: sale.branch.phone || sale.tenant.phone,
      clinicAddress: sale.branch.address || sale.tenant.address,
      branchName: sale.branch.name,
      receiptFooter: sale.branch.receiptFooter || 'Get well soon! Check dosage instructions carefully.',
      currency: sale.tenant.currency || 'LKR',
      patientName: sale.patientName,
      appointmentRef: sale.appointment?.channelChitNumber || null,
      subtotal: Number(sale.subtotal),
      discountAmount: Number(sale.discountAmount),
      totalAmount: Number(sale.totalAmount),
      paymentMethod: sale.paymentMethod,
      paymentStatus: sale.paymentStatus,
      items: sale.items.map((i) => ({
        name: `${i.item.name}${i.item.strength ? ` ${i.item.strength}` : ''}`,
        batchNumber: i.batch.batchNumber,
        quantity: i.quantity,
        baseUnit: i.item.baseUnit,
        unitPrice: Number(i.unitPrice),
        lineTotal: Number(i.lineTotal),
      })),
    };
  }

  async getPharmacyReports(tenantId: string, branchId?: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [sales, returns, batches] = await Promise.all([
      this.prisma.pharmacySale.findMany({
        where: { tenantId, ...(branchId ? { branchId } : {}) },
        include: {
          items: { include: { item: { select: { name: true, strength: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.pharmacyReturn.findMany({
        where: { tenantId, ...(branchId ? { branchId } : {}) },
      }),
      this.prisma.inventoryBatch.findMany({
        where: { tenantId, ...(branchId ? { branchId } : {}), availableQty: { gt: 0 } },
        select: { availableQty: true, unitCost: true, sellingPrice: true },
      }),
    ]);

    const todaySales = sales.filter((s) => new Date(s.createdAt) >= today);
    const grossRevenue = sales.reduce((sum, s) => sum + Number(s.totalAmount), 0);
    const todayRevenue = todaySales.reduce((sum, s) => sum + Number(s.totalAmount), 0);
    const totalDiscounts = sales.reduce((sum, s) => sum + Number(s.discountAmount), 0);
    const totalRefunds = returns.reduce((sum, r) => sum + Number(r.refundAmount), 0);
    const stockCostValue = batches.reduce(
      (sum, b) => sum + b.availableQty * Number(b.unitCost),
      0,
    );
    const stockRetailValue = batches.reduce(
      (sum, b) => sum + b.availableQty * Number(b.sellingPrice),
      0,
    );

    const topMap = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const s of sales) {
      for (const it of s.items) {
        const label = `${it.item.name}${it.item.strength ? ` ${it.item.strength}` : ''}`;
        const prev = topMap.get(label) || { name: label, quantity: 0, revenue: 0 };
        prev.quantity += it.quantity;
        prev.revenue += Number(it.lineTotal);
        topMap.set(label, prev);
      }
    }

    return {
      currency: 'LKR',
      totalBills: sales.length,
      todayBills: todaySales.length,
      todayRevenue: Number(todayRevenue.toFixed(2)),
      grossRevenue: Number(grossRevenue.toFixed(2)),
      totalDiscounts: Number(totalDiscounts.toFixed(2)),
      totalRefunds: Number(totalRefunds.toFixed(2)),
      netPharmacyIncome: Number((grossRevenue - totalRefunds).toFixed(2)),
      returnsCount: returns.length,
      stockCostValue: Number(stockCostValue.toFixed(2)),
      stockRetailValue: Number(stockRetailValue.toFixed(2)),
      topMedicines: Array.from(topMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 10),
    };
  }
}
