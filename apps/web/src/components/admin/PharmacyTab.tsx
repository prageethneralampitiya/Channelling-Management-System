'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ClipboardList,
  Pill,
  Plus,
  Printer,
  RotateCcw,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  PharmacyReceiptModal,
  PharmacyReceiptPayload,
} from '@/components/PharmacyReceiptModal';

interface Props {
  tenantKey: string;
}

export function PharmacyTab({ tenantKey }: Props) {
  const [entitlements, setEntitlements] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Dispenser cart
  const [patientName, setPatientName] = useState('');
  const [patientId, setPatientId] = useState<string | undefined>(undefined);
  const [appointmentId, setAppointmentId] = useState<string | undefined>(undefined);
  const [prescriptionId, setPrescriptionId] = useState<string | undefined>(undefined);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [cart, setCart] = useState<{ itemId: string; quantity: number; unitPrice: number }[]>([]);
  const [dispensing, setDispensing] = useState(false);

  // Return modal state
  const [returnTarget, setReturnTarget] = useState<{
    saleId: string;
    saleNumber: string;
    saleItem: any;
  } | null>(null);
  const [returnForm, setReturnForm] = useState({
    quantity: '1',
    condition: 'UNOPENED_RESTOCKABLE',
    reason: '',
  });

  // 80mm Pharmacy Receipt modal
  const [activeReceipt, setActiveReceipt] = useState<PharmacyReceiptPayload | null>(null);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [ent, branchList] = await Promise.all([
        apiFetch('/inventory/entitlements'),
        apiFetch<any[]>('/branches'),
      ]);
      setEntitlements(ent);
      setBranches(branchList);
      const bId = branchId || branchList[0]?.id || '';
      if (!branchId && bId) setBranchId(bId);

      if (ent.inventoryEnabled && ent.pharmacyEnabled) {
        const [itemList, rxList, saleList, reportData] = await Promise.all([
          apiFetch<any[]>(`/inventory/items${bId ? `?branchId=${bId}` : ''}`),
          apiFetch<any[]>('/pharmacy/prescriptions?status=PENDING'),
          apiFetch<any[]>(`/pharmacy/sales${bId ? `?branchId=${bId}` : ''}`),
          apiFetch(`/pharmacy/reports${bId ? `?branchId=${bId}` : ''}`),
        ]);
        setItems(itemList);
        setPrescriptions(rxList);
        setSales(saleList);
        setReport(reportData);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load pharmacy');
    }
  }, [branchId]);

  useEffect(() => {
    void loadAll();
  }, [tenantKey, loadAll]);

  function addCartLine() {
    const first = items[0];
    if (!first) return;
    setCart((prev) => [
      ...prev,
      { itemId: first.id, quantity: 1, unitPrice: Number(first.defaultSellingPrice || 0) },
    ]);
  }

  function loadPrescriptionIntoDispenser(rx: any) {
    setPatientName(rx.patient?.fullName || '');
    setPatientId(rx.patientId);
    setAppointmentId(rx.appointmentId || undefined);
    setPrescriptionId(rx.id);
    const mapped = (rx.items || [])
      .filter((i: any) => i.inventoryItemId)
      .map((i: any) => ({
        itemId: i.inventoryItemId,
        quantity: Math.max(1, i.quantityPrescribed - (i.quantityDispensed || 0)),
        unitPrice: Number(i.inventoryItem?.defaultSellingPrice || 0),
      }));
    setCart(mapped);
    setSuccess(`Loaded prescription for ${rx.patient?.fullName} into dispenser.`);
  }

  async function openPharmacyReceipt(saleId: string) {
    try {
      const receipt = await apiFetch<PharmacyReceiptPayload>(`/pharmacy/sales/${saleId}/receipt`, {
        method: 'POST',
      });
      setActiveReceipt(receipt);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleDispense(e: React.FormEvent) {
    e.preventDefault();
    if (!branchId || cart.length === 0) {
      setError('Add at least one medicine to dispense.');
      return;
    }
    setDispensing(true);
    setError('');
    setSuccess('');
    try {
      const sale = await apiFetch('/pharmacy/dispense', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          patientId,
          patientName,
          appointmentId,
          prescriptionId,
          discountAmount: Number(discountAmount) || 0,
          paymentMethod,
          items: cart,
        }),
      });
      setSuccess(`Dispensed ${sale.saleNumber} using FEFO batches! Stock ledger updated.`);
      setPatientName('');
      setPatientId(undefined);
      setAppointmentId(undefined);
      setPrescriptionId(undefined);
      setDiscountAmount('0');
      setCart([]);
      await loadAll();
      await openPharmacyReceipt(sale.id);
    } catch (err: any) {
      setError(err.message || 'Dispensing failed');
    } finally {
      setDispensing(false);
    }
  }

  async function handleReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returnTarget) return;
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/pharmacy/returns', {
        method: 'POST',
        body: JSON.stringify({
          saleId: returnTarget.saleId,
          saleItemId: returnTarget.saleItem.id,
          quantity: Number(returnForm.quantity),
          condition: returnForm.condition,
          reason: returnForm.reason,
        }),
      });
      setSuccess(
        `Return recorded (Refund LKR ${Number(res.refundAmount).toLocaleString()}). ${
          res.restocked ? 'Batch restocked.' : 'Placed in quarantine (not restocked).'
        }`,
      );
      setReturnTarget(null);
      setReturnForm({ quantity: '1', condition: 'UNOPENED_RESTOCKABLE', reason: '' });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (entitlements && (!entitlements.inventoryEnabled || !entitlements.pharmacyEnabled)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <div className="font-bold">Pharmacy Module Is Currently Disabled</div>
        <p className="mt-1 text-xs">
          A Platform Super Admin can enable <strong>Pharmacy Dispensing Module</strong> under{' '}
          <strong>Inventory &amp; Stock → Module Controls</strong> without affecting any existing
          data.
        </p>
      </div>
    );
  }

  const subtotal = cart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const netTotal = Math.max(0, subtotal - (Number(discountAmount) || 0));

  return (
    <div className="space-y-6">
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

      {/* Pharmacy Reports & Printable Summary */}
      {report && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Pharmacy Sales &amp; Stock Report</h2>
              <p className="text-xs text-slate-500">
                Real-time pharmacy revenue, returns, and stock valuation
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" /> Print Pharmacy Report
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Today&apos;s Revenue ({report.todayBills} bills)</div>
              <div className="mt-1 text-lg font-bold text-teal-700">
                LKR {Number(report.todayRevenue || 0).toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Net Pharmacy Income ({report.totalBills} bills)</div>
              <div className="mt-1 text-lg font-bold text-slate-900">
                LKR {Number(report.netPharmacyIncome || 0).toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Returns / Refunds ({report.returnsCount})</div>
              <div className="mt-1 text-lg font-bold text-rose-700">
                LKR {Number(report.totalRefunds || 0).toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Stock Cost Value</div>
              <div className="mt-1 text-lg font-bold text-slate-800">
                LKR {Number(report.stockCostValue || 0).toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Stock Retail Value</div>
              <div className="mt-1 text-lg font-bold text-indigo-700">
                LKR {Number(report.stockRetailValue || 0).toLocaleString()}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Pending Prescriptions from Doctors */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
          <ClipboardList className="h-4 w-4 text-teal-600" /> Pending Doctor Prescriptions (
          {prescriptions.length})
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {prescriptions.map((rx) => (
            <div
              key={rx.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">{rx.patient?.fullName}</span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    {rx.status}
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  {rx.doctor?.fullName} · {new Date(rx.createdAt).toLocaleTimeString()}
                </div>
                <ul className="mt-2 space-y-1 text-xs text-slate-700">
                  {rx.items.map((it: any) => (
                    <li key={it.id}>
                      • <strong>{it.medicineName}</strong> — Qty {it.quantityPrescribed}{' '}
                      {it.dosage ? `(${it.dosage} ${it.frequency || ''})` : ''}
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => loadPrescriptionIntoDispenser(rx)}
                className="mt-3 w-full rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
              >
                Load into Dispenser
              </button>
            </div>
          ))}
          {prescriptions.length === 0 && (
            <p className="text-xs text-slate-500">No pending prescriptions from doctors.</p>
          )}
        </div>
      </section>

      {/* FEFO Dispensing & OTC Sale Counter */}
      <form onSubmit={handleDispense} className="rounded-2xl border border-teal-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShoppingBag className="h-4 w-4 text-teal-600" /> Dispense Medicines (FEFO Auto-Batch / OTC)
          </h2>
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <input
            required
            value={patientName}
            onChange={(e) => setPatientName(e.target.value)}
            placeholder="Patient / OTC Customer Name *"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as any)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="CASH">Cash</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
          </select>
          <input
            type="number"
            min={0}
            value={discountAmount}
            onChange={(e) => setDiscountAmount(e.target.value)}
            placeholder="Discount (LKR)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
        </div>

        <div className="space-y-2">
          {cart.map((line, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-12 items-center">
              <select
                value={line.itemId}
                onChange={(e) => {
                  const chosen = items.find((i) => i.id === e.target.value);
                  setCart((prev) =>
                    prev.map((c, i) =>
                      i === idx
                        ? {
                            ...c,
                            itemId: e.target.value,
                            unitPrice: Number(chosen?.defaultSellingPrice || 0),
                          }
                        : c,
                    ),
                  );
                }}
                className="sm:col-span-6 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} {it.strength || ''} (Avail: {it.usableQty} {it.baseUnit}s)
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={line.quantity}
                onChange={(e) =>
                  setCart((prev) =>
                    prev.map((c, i) =>
                      i === idx ? { ...c, quantity: Math.max(1, Number(e.target.value)) } : c,
                    ),
                  )
                }
                className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                placeholder="Qty"
              />
              <input
                type="number"
                min={0}
                step="0.01"
                value={line.unitPrice}
                onChange={(e) =>
                  setCart((prev) =>
                    prev.map((c, i) =>
                      i === idx ? { ...c, unitPrice: Math.max(0, Number(e.target.value)) } : c,
                    ),
                  )
                }
                className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                placeholder="Unit LKR"
              />
              <button
                type="button"
                onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                className="sm:col-span-1 flex justify-center rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={addCartLine}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add Medicine Line
          </button>
          <div className="flex items-center gap-4">
            <div className="text-sm font-bold text-slate-900">
              Total: LKR {netTotal.toLocaleString()}
            </div>
            <button
              type="submit"
              disabled={dispensing || cart.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Pill className="h-3.5 w-3.5" />
              {dispensing ? 'Dispensing...' : 'Dispense & Print 80mm Receipt'}
            </button>
          </div>
        </div>
      </form>

      {/* Return Form */}
      {returnTarget && (
        <form onSubmit={handleReturn} className="rounded-2xl border border-amber-300 bg-amber-50/40 p-5">
          <h3 className="mb-2 text-sm font-bold text-slate-900">
            Process Return — {returnTarget.saleNumber} ({returnTarget.saleItem.item.name})
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              required
              type="number"
              min={1}
              max={returnTarget.saleItem.quantity}
              value={returnForm.quantity}
              onChange={(e) => setReturnForm({ ...returnForm, quantity: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <select
              value={returnForm.condition}
              onChange={(e) => setReturnForm({ ...returnForm, condition: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="UNOPENED_RESTOCKABLE">Unopened (Restockable)</option>
              <option value="OPENED_QUARANTINE">Opened (Quarantine — Do Not Restock)</option>
              <option value="DAMAGED_QUARANTINE">Damaged (Quarantine)</option>
              <option value="EXPIRED_QUARANTINE">Expired (Quarantine)</option>
            </select>
            <input
              required
              value={returnForm.reason}
              onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })}
              placeholder="Return reason *"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
            >
              Confirm Return
            </button>
            <button
              type="button"
              onClick={() => setReturnTarget(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Recent Pharmacy Sales */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">
          Recent Pharmacy Sales &amp; Receipts ({sales.length})
        </h2>
        <div className="space-y-3">
          {sales.map((s) => (
            <div key={s.id} className="rounded-xl border border-slate-200 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-slate-900">{s.saleNumber}</span> ·{' '}
                  <span className="font-semibold text-slate-800">{s.patientName}</span> ·{' '}
                  <span className="text-slate-500">{new Date(s.createdAt).toLocaleString()}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-teal-800">
                    LKR {Number(s.totalAmount).toLocaleString()} ({s.paymentMethod})
                  </span>
                  <button
                    type="button"
                    onClick={() => openPharmacyReceipt(s.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Printer className="h-3.5 w-3.5" /> 80mm Receipt
                  </button>
                </div>
              </div>
              <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                {s.items.map((it: any) => (
                  <div key={it.id} className="flex items-center justify-between text-[11px]">
                    <span>
                      {it.item.name} {it.item.strength || ''} × {it.quantity} (Batch{' '}
                      {it.batch.batchNumber}) — LKR {Number(it.lineTotal).toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setReturnTarget({ saleId: s.id, saleNumber: s.saleNumber, saleItem: it })
                      }
                      className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <RotateCcw className="h-3 w-3" /> Return
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {sales.length === 0 && (
            <p className="text-xs text-slate-500">No pharmacy sales recorded yet.</p>
          )}
        </div>
      </section>

      <PharmacyReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
    </div>
  );
}
