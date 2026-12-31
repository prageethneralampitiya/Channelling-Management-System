'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  History,
  Package,
  Plus,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  user: any;
  tenantKey: string;
}

export function InventoryTab({ user, tenantKey }: Props) {
  const roles: string[] = user?.roles || [];
  const isSuperAdmin = roles.includes('SUPER_ADMIN');
  const isOwnerOrSuper = isSuperAdmin || roles.includes('CLINIC_OWNER');
  const isPharmacist = roles.includes('PHARMACIST');

  const [entitlements, setEntitlements] = useState<any>(null);
  const canUpdateStock =
    isOwnerOrSuper || isPharmacist || Boolean(entitlements?.receptionStockUpdateEnabled);
  const [branches, setBranches] = useState<any[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any>(null);
  const [movements, setMovements] = useState<any[]>([]);
  const [subView, setSubView] = useState<'catalogue' | 'ledger' | 'modules'>('catalogue');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Forms
  const [showAddItem, setShowAddItem] = useState(false);
  const [showReceive, setShowReceive] = useState(false);
  const [adjustBatch, setAdjustBatch] = useState<any>(null);

  const [itemForm, setItemForm] = useState({
    sku: '',
    name: '',
    genericName: '',
    kind: 'MEDICINE',
    categoryName: '',
    strength: '',
    dosageForm: 'Tablet',
    baseUnit: 'tablet',
    packUnit: 'box',
    unitsPerPack: '100',
    reorderLevel: '20',
    defaultSellingPrice: '0',
  });

  const [receiveForm, setReceiveForm] = useState({
    itemId: '',
    branchId: '',
    batchNumber: '',
    expiryDate: '',
    locationName: 'Main Store',
    quantity: '1',
    isPackQuantity: false,
    unitCost: '0',
    sellingPrice: '0',
    reason: 'Supplier delivery',
  });

  const [adjustForm, setAdjustForm] = useState({
    type: 'MANUAL_OUT',
    quantity: '1',
    reason: '',
  });

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [ent, branchList] = await Promise.all([
        apiFetch('/inventory/entitlements'),
        apiFetch<any[]>('/branches'),
      ]);
      setEntitlements(ent);
      setBranches(branchList);

      const defaultBranch = selectedBranchId || branchList[0]?.id || '';
      if (!selectedBranchId && defaultBranch) {
        setSelectedBranchId(defaultBranch);
        setReceiveForm((prev) => ({ ...prev, branchId: defaultBranch }));
      }

      if (ent.inventoryEnabled) {
        const qs = new URLSearchParams();
        if (defaultBranch) qs.set('branchId', defaultBranch);
        if (search.trim()) qs.set('q', search.trim());

        const [itemList, alertData, moveList] = await Promise.all([
          apiFetch<any[]>(`/inventory/items?${qs.toString()}`),
          apiFetch(`/inventory/alerts${defaultBranch ? `?branchId=${defaultBranch}` : ''}`),
          apiFetch<any[]>(`/inventory/movements${defaultBranch ? `?branchId=${defaultBranch}` : ''}`),
        ]);
        setItems(itemList);
        setAlerts(alertData);
        setMovements(moveList);
      } else {
        setItems([]);
        setAlerts(null);
        setMovements([]);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load inventory');
    }
  }, [selectedBranchId, search]);

  useEffect(() => {
    void loadAll();
  }, [tenantKey, loadAll]);

  async function toggleEntitlement(key: string, value: boolean) {
    setError('');
    setSuccess('');
    try {
      const updated = await apiFetch('/inventory/entitlements', {
        method: 'PATCH',
        body: JSON.stringify({ [key]: value }),
      });
      setEntitlements(updated);
      setSuccess('Module entitlement settings updated.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiFetch('/inventory/items', {
        method: 'POST',
        body: JSON.stringify({
          sku: itemForm.sku,
          name: itemForm.name,
          genericName: itemForm.genericName || undefined,
          kind: itemForm.kind,
          categoryName: itemForm.categoryName || undefined,
          strength: itemForm.strength || undefined,
          dosageForm: itemForm.dosageForm || undefined,
          baseUnit: itemForm.baseUnit || 'tablet',
          packUnit: itemForm.packUnit || undefined,
          unitsPerPack: Number(itemForm.unitsPerPack) || 1,
          reorderLevel: Number(itemForm.reorderLevel) || 20,
          defaultSellingPrice: Number(itemForm.defaultSellingPrice) || 0,
        }),
      });
      setSuccess(`Added "${itemForm.name}" to inventory catalogue.`);
      setShowAddItem(false);
      setItemForm({
        sku: '',
        name: '',
        genericName: '',
        kind: 'MEDICINE',
        categoryName: '',
        strength: '',
        dosageForm: 'Tablet',
        baseUnit: 'tablet',
        packUnit: 'box',
        unitsPerPack: '100',
        reorderLevel: '20',
        defaultSellingPrice: '0',
      });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleReceiveStock(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiFetch('/inventory/receive', {
        method: 'POST',
        body: JSON.stringify({
          branchId: receiveForm.branchId || selectedBranchId || branches[0]?.id,
          itemId: receiveForm.itemId,
          batchNumber: receiveForm.batchNumber,
          expiryDate: receiveForm.expiryDate ? `${receiveForm.expiryDate}T00:00:00.000Z` : undefined,
          locationName: receiveForm.locationName || 'Main Store',
          quantity: Number(receiveForm.quantity),
          isPackQuantity: receiveForm.isPackQuantity,
          unitCost: Number(receiveForm.unitCost) || 0,
          sellingPrice: Number(receiveForm.sellingPrice) || 0,
          reason: receiveForm.reason || 'Stock received',
        }),
      });
      setSuccess(`Stock received for batch ${receiveForm.batchNumber}. Ledger updated.`);
      setShowReceive(false);
      setReceiveForm((prev) => ({ ...prev, batchNumber: '', expiryDate: '', quantity: '1' }));
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleAdjustStock(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustBatch) return;
    setError('');
    setSuccess('');
    try {
      await apiFetch('/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          batchId: adjustBatch.id,
          type: adjustForm.type,
          quantity: Number(adjustForm.quantity),
          reason: adjustForm.reason,
        }),
      });
      setSuccess(`Stock ${adjustForm.type} recorded on batch ${adjustBatch.batchNumber}.`);
      setAdjustBatch(null);
      setAdjustForm({ type: 'MANUAL_OUT', quantity: '1', reason: '' });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900">
          {success}
        </div>
      )}

      {/* Top Navigation & Branch Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('catalogue')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              subView === 'catalogue'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Package className="h-3.5 w-3.5" /> Stock &amp; Batches
          </button>
          <button
            type="button"
            onClick={() => setSubView('ledger')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              subView === 'ledger'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <History className="h-3.5 w-3.5" /> Stock Ledger
          </button>
          <button
            type="button"
            onClick={() => setSubView('modules')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              subView === 'modules'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" /> Module Controls
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branches.length > 0 && (
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          {entitlements?.inventoryEnabled && canUpdateStock && (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowAddItem((v) => !v);
                  setShowReceive(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Item
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowReceive((v) => !v);
                  setShowAddItem(false);
                  if (!receiveForm.itemId && items[0]) {
                    setReceiveForm((prev) => ({ ...prev, itemId: items[0].id }));
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Truck className="h-3.5 w-3.5" /> Receive Stock
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      {entitlements?.inventoryEnabled && alerts && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Catalogue Items</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{alerts.totalItems}</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
            <div className="text-xs text-amber-800">Low Stock</div>
            <div className="mt-1 text-2xl font-bold text-amber-700">{alerts.lowStockCount}</div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
            <div className="text-xs text-rose-800">Out of Stock</div>
            <div className="mt-1 text-2xl font-bold text-rose-700">{alerts.outOfStockCount}</div>
          </div>
          <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-4">
            <div className="text-xs text-orange-800">Expiring ≤ 60d</div>
            <div className="mt-1 text-2xl font-bold text-orange-700">{alerts.expiringSoonCount}</div>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
            <div className="text-xs text-red-800">Expired Batches</div>
            <div className="mt-1 text-2xl font-bold text-red-700">{alerts.expiredCount}</div>
          </div>
        </div>
      )}

      {/* Module Entitlements View */}
      {(subView === 'modules' || (entitlements && !entitlements.inventoryEnabled)) && entitlements && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Subscription &amp; Module Controls (2-Level RBAC)
            </h2>
            <p className="text-xs text-slate-500">
              Level 1 (Platform Super Admin) controls package entitlements. Level 2 (Clinic Owner) controls clinic-level access within entitled modules.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              {
                key: 'onlineBookingEnabled',
                label: 'Online Customer Booking Portal (Super Admin)',
                desc: 'Allow patients to view sessions and book online via public portal',
                superOnly: true,
              },
              {
                key: 'tvDisplayEnabled',
                label: 'Waiting Room TV Display (Super Admin)',
                desc: 'Enable live queue TV display screen for clinic waiting rooms',
                superOnly: true,
              },
              {
                key: 'inventoryEnabled',
                label: 'Inventory & Stock Tracking (Super Admin)',
                desc: 'Catalogue, batches, stock ledger, low-stock & expiry alerts',
                superOnly: true,
              },
              {
                key: 'pharmacyEnabled',
                label: 'Pharmacy Billing & Pharmacist Role (Super Admin)',
                desc: 'Optional module: prescriptions, FEFO dispensing, 80mm pharmacy receipts & reports (requires Inventory)',
                superOnly: true,
              },
              {
                key: 'batchExpiryEnabled',
                label: 'Batch & Expiry FEFO Tracking (Super Admin)',
                desc: 'Track batches, expiry alerts, and block expired dispensing',
                superOnly: true,
              },
              {
                key: 'receptionStockViewEnabled',
                label: 'Reception Stock View Access (Owner / Super Admin)',
                desc: 'Allow receptionists to view stock quantities and low-stock alerts',
                superOnly: false,
              },
              {
                key: 'receptionStockUpdateEnabled',
                label: 'Reception Stock Update Access (Owner / Super Admin)',
                desc: 'Allow receptionists to add items, receive stock, and post stock adjustments',
                superOnly: false,
              },
              {
                key: 'allowNegativeStock',
                label: 'Allow Negative Stock Override (Owner / Super Admin)',
                desc: 'Default OFF — blocks deductions beyond available batch balance',
                superOnly: false,
              },
            ].map((item) => {
              const disabled = item.superOnly ? !isSuperAdmin : !isOwnerOrSuper;
              const checked = Boolean(entitlements[item.key]);
              return (
                <label
                  key={item.key}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-4 ${
                    disabled ? 'border-slate-100 bg-slate-50 opacity-70' : 'border-slate-200 bg-white cursor-pointer'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{item.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{item.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={(e) => toggleEntitlement(item.key, e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-600"
                  />
                </label>
              );
            })}
          </div>
        </section>
      )}

      {/* Add Item Form */}
      {showAddItem && (
        <form onSubmit={handleCreateItem} className="rounded-2xl border border-teal-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-bold text-slate-900">Add Medicine or Consumable Item</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              required
              placeholder="SKU * (e.g. MED-PARA-500)"
              value={itemForm.sku}
              onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              required
              placeholder="Item Name * (e.g. Paracetamol)"
              value={itemForm.name}
              onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="Strength (e.g. 500 mg)"
              value={itemForm.strength}
              onChange={(e) => setItemForm({ ...itemForm, strength: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={itemForm.kind}
              onChange={(e) => setItemForm({ ...itemForm, kind: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="MEDICINE">Medicine</option>
              <option value="CONSUMABLE">Consumable (Gloves, Syringes)</option>
              <option value="EQUIPMENT">Equipment</option>
              <option value="OTHER">Other</option>
            </select>
            <input
              placeholder="Category (e.g. Analgesics)"
              value={itemForm.categoryName}
              onChange={(e) => setItemForm({ ...itemForm, categoryName: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="Base Unit (tablet / pcs)"
              value={itemForm.baseUnit}
              onChange={(e) => setItemForm({ ...itemForm, baseUnit: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min={1}
              placeholder="Units per Pack (e.g. 100)"
              value={itemForm.unitsPerPack}
              onChange={(e) => setItemForm({ ...itemForm, unitsPerPack: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min={0}
              placeholder="Low-Stock Reorder Level"
              value={itemForm.reorderLevel}
              onChange={(e) => setItemForm({ ...itemForm, reorderLevel: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              Save Item
            </button>
            <button
              type="button"
              onClick={() => setShowAddItem(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Receive Stock Form */}
      {showReceive && (
        <form onSubmit={handleReceiveStock} className="rounded-2xl border border-indigo-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-bold text-slate-900">Receive Stock into Batch (Immutable Ledger)</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <select
              required
              value={receiveForm.itemId}
              onChange={(e) => setReceiveForm({ ...receiveForm, itemId: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Select Item *</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} {it.strength || ''} ({it.sku})
                </option>
              ))}
            </select>
            <select
              required
              value={receiveForm.branchId || selectedBranchId}
              onChange={(e) => setReceiveForm({ ...receiveForm, branchId: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Batch Number * (e.g. BATCH-2026A)"
              value={receiveForm.batchNumber}
              onChange={(e) => setReceiveForm({ ...receiveForm, batchNumber: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="date"
              value={receiveForm.expiryDate}
              onChange={(e) => setReceiveForm({ ...receiveForm, expiryDate: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              title="Expiry Date"
            />
            <input
              required
              type="number"
              min={1}
              placeholder="Quantity *"
              value={receiveForm.quantity}
              onChange={(e) => setReceiveForm({ ...receiveForm, quantity: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={receiveForm.isPackQuantity}
                onChange={(e) => setReceiveForm({ ...receiveForm, isPackQuantity: e.target.checked })}
              />
              Quantity is in Packs (auto-convert)
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              placeholder="Unit Cost (LKR)"
              value={receiveForm.unitCost}
              onChange={(e) => setReceiveForm({ ...receiveForm, unitCost: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="Location (e.g. Main Store)"
              value={receiveForm.locationName}
              onChange={(e) => setReceiveForm({ ...receiveForm, locationName: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Record Stock Receipt
            </button>
            <button
              type="button"
              onClick={() => setShowReceive(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Adjust / Deduct Modal */}
      {adjustBatch && (
        <form onSubmit={handleAdjustStock} className="rounded-2xl border border-amber-300 bg-amber-50/40 p-5">
          <h3 className="mb-2 text-sm font-bold text-slate-900">
            Adjust / Deduct Batch {adjustBatch.batchNumber} (Available: {adjustBatch.availableQty})
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={adjustForm.type}
              onChange={(e) => setAdjustForm({ ...adjustForm, type: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="MANUAL_OUT">Manual Usage / Deduction (-)</option>
              <option value="ADJUSTMENT_OUT">Stock Count Loss / Correction (-)</option>
              <option value="ADJUSTMENT_IN">Stock Count Surplus (+)</option>
              <option value="EXPIRED_WRITE_OFF">Expired Batch Write-Off (-)</option>
            </select>
            <input
              required
              type="number"
              min={1}
              value={adjustForm.quantity}
              onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })}
              placeholder="Quantity"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              required
              value={adjustForm.reason}
              onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
              placeholder="Required reason (e.g. Clinic room usage)"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
            >
              Post Ledger Adjustment
            </button>
            <button
              type="button"
              onClick={() => setAdjustBatch(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Catalogue & FEFO Batches Table */}
      {subView === 'catalogue' && entitlements?.inventoryEnabled && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Inventory Catalogue &amp; FEFO Batches ({items.length})
            </h2>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, SKU, or generic..."
              className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div className="space-y-3">
            {items.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">
                        {item.name} {item.strength || ''}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {item.sku}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {item.kind}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {item.category?.name || 'Uncategorized'} · Reorder ≤ {item.reorderLevel} {item.baseUnit}s
                      {item.unitsPerPack > 1 ? ` · 1 ${item.packUnit || 'pack'} = ${item.unitsPerPack} ${item.baseUnit}s` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        item.isOutOfStock
                          ? 'bg-rose-100 text-rose-800'
                          : item.isLowStock
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {item.usableQty} {item.baseUnit}s available
                    </span>
                  </div>
                </div>

                {item.batches.length > 0 && (
                  <div className="mt-3 overflow-x-auto border-t border-slate-100 pt-2">
                    <table className="w-full text-left text-xs">
                      <thead className="text-[11px] text-slate-500">
                        <tr>
                          <th className="py-1 pr-3">Batch (FEFO)</th>
                          <th className="py-1 pr-3">Branch / Location</th>
                          <th className="py-1 pr-3">Expiry</th>
                          <th className="py-1 pr-3">Available</th>
                          <th className="py-1">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {item.batches.map((b: any) => (
                          <tr key={b.id}>
                            <td className="py-1.5 pr-3 font-mono font-semibold text-slate-800">
                              {b.batchNumber}
                            </td>
                            <td className="py-1.5 pr-3 text-slate-600">
                              {b.branch?.name} · {b.locationName}
                            </td>
                            <td className="py-1.5 pr-3">
                              {b.expiryDate ? (
                                <span
                                  className={
                                    b.isExpired
                                      ? 'font-bold text-red-600'
                                      : 'text-slate-700'
                                  }
                                >
                                  {new Date(b.expiryDate).toLocaleDateString()}
                                  {b.isExpired ? ' (EXPIRED)' : ''}
                                </span>
                              ) : (
                                <span className="text-slate-400">N/A</span>
                              )}
                            </td>
                            <td className="py-1.5 pr-3 font-semibold text-slate-900">
                              {b.availableQty} {item.baseUnit}s
                            </td>
                            <td className="py-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustBatch(b);
                                  setAdjustForm({
                                    type: b.isExpired ? 'EXPIRED_WRITE_OFF' : 'MANUAL_OUT',
                                    quantity: '1',
                                    reason: '',
                                  });
                                }}
                                className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                {b.isExpired ? 'Write Off' : 'Deduct / Adjust'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
            {items.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                No inventory items yet. Click <strong>+ Add Item</strong> to add medicines or clinic consumables.
              </div>
            )}
          </div>
        </section>
      )}

      {/* Immutable Stock Movement Ledger */}
      {subView === 'ledger' && entitlements?.inventoryEnabled && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Immutable Stock Movement Ledger (Latest 50)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Item / Batch</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Change</th>
                  <th className="py-2 pr-3">Balance</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3 text-slate-500">
                      {new Date(m.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-semibold text-slate-900">{m.item.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {m.batch.batchNumber} · {m.branch.code}
                      </div>
                    </td>
                    <td className="py-2 pr-3 font-medium text-slate-700">{m.type}</td>
                    <td className="py-2 pr-3 font-bold">
                      {m.quantityDelta > 0 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <ArrowUpCircle className="h-3.5 w-3.5" /> +{m.quantityDelta}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700">
                          <ArrowDownCircle className="h-3.5 w-3.5" /> {m.quantityDelta}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-slate-900">{m.balanceAfter}</td>
                    <td className="py-2 text-slate-600">{m.reason || '—'}</td>
                  </tr>
                ))}
                {movements.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No stock movements recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
