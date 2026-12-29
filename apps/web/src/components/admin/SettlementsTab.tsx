'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Wallet } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  user: any;
  tenantKey: string;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function SettlementsTab({ user, tenantKey }: Props) {
  const [doctors, setDoctors] = useState<any[]>([]);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const canManage = (user?.roles || []).some((r: string) =>
    ['SUPER_ADMIN', 'CLINIC_OWNER'].includes(r),
  );

  const [doctorId, setDoctorId] = useState('');
  const [periodStart, setPeriodStart] = useState(todayIso());
  const [periodEnd, setPeriodEnd] = useState(todayIso());
  const [preview, setPreview] = useState<any>(null);
  const [deductions, setDeductions] = useState('0');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [markPaid, setMarkPaid] = useState(false);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    try {
      const s = await apiFetch<any[]>('/payments/settlements');
      setSettlements(s);
      if (canManage) {
        const d = await apiFetch<any[]>('/doctors');
        setDoctors(d);
        if (d.length > 0 && !doctorId) setDoctorId(d[0].id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load settlements');
    }
  }

  useEffect(() => {
    loadAll();
  }, [tenantKey]);

  async function handlePreview() {
    if (!doctorId) return;
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const data = await apiFetch(
        `/payments/settlements/preview?doctorId=${encodeURIComponent(doctorId)}&periodStart=${encodeURIComponent(periodStart)}&periodEnd=${encodeURIComponent(periodEnd)}`,
      );
      setPreview(data);
    } catch (err: any) {
      setError(err.message || 'Failed to calculate settlement');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!preview) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch('/payments/settlements', {
        method: 'POST',
        body: JSON.stringify({
          doctorId,
          periodStart,
          periodEnd,
          grossAmount: preview.grossAmount,
          deductions: Number(deductions) || 0,
          reference: reference || undefined,
          notes: notes || undefined,
          markPaid,
        }),
      });
      setSuccess('Doctor settlement created.');
      setPreview(null);
      setDeductions('0');
      setReference('');
      setNotes('');
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to create settlement');
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkPaid(id: string) {
    const ref = window.prompt('Enter bank transfer / payment reference (optional):') ?? '';
    setError('');
    try {
      await apiFetch(`/payments/settlements/${id}/pay`, {
        method: 'PATCH',
        body: JSON.stringify({ reference: ref || undefined }),
      });
      setSuccess('Settlement marked as paid.');
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to update settlement');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Wallet className="h-5 w-5 text-teal-600" /> Doctor Settlements &amp; Payouts
        </h2>
        <p className="text-xs text-slate-500">
          Calculate doctor payable pools per period, apply deductions, and record payout references.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          {success}
        </div>
      )}

      {canManage && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Calculate New Settlement</h3>
          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <select
              value={doctorId}
              onChange={(e) => setDoctorId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName} ({d.settlementFrequency})
                </option>
              ))}
            </select>
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <button
              type="button"
              disabled={busy || !doctorId}
              onClick={handlePreview}
              className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Calculate Payable
            </button>
          </div>

          {preview && (
            <form
              onSubmit={handleCreate}
              className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-900">{preview.doctor?.fullName}</span> ·{' '}
                  {preview.periodStart} to {preview.periodEnd} ({preview.appointmentCount} payments)
                </div>
                <div className="text-base font-bold text-teal-800">
                  Gross Payable: LKR {preview.grossAmount.toLocaleString()}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-medium text-slate-700">Deductions (LKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={deductions}
                    onChange={(e) => setDeductions(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Reference (optional)</label>
                  <input
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="TXN-..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Notes</label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={markPaid}
                    onChange={(e) => setMarkPaid(e.target.checked)}
                    className="accent-teal-600"
                  />
                  Mark as Paid immediately
                </label>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-900">
                    Net: LKR{' '}
                    {Math.max(0, preview.grossAmount - (Number(deductions) || 0)).toLocaleString()}
                  </span>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    Create Settlement
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Doctor</th>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3 text-right">Gross / Ded.</th>
              <th className="px-4 py-3 text-right">Net Payable</th>
              <th className="px-4 py-3">Status / Ref</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {settlements.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-semibold text-slate-900">{s.doctor?.fullName}</td>
                <td className="px-4 py-3 text-slate-600">
                  {new Date(s.periodStart).toLocaleDateString()} –{' '}
                  {new Date(s.periodEnd).toLocaleDateString()}
                </td>
                <td className="px-4 py-3 text-right text-slate-600">
                  LKR {Number(s.grossAmount).toLocaleString()} / -
                  {Number(s.deductions).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right font-bold text-slate-900">
                  LKR {Number(s.netPayable).toLocaleString()}
                </td>
                <td className="px-4 py-3">
                  {s.paidAt ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" /> PAID{' '}
                      {s.reference ? `(${s.reference})` : ''}
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      PENDING
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  {canManage && !s.paidAt && (
                    <button
                      type="button"
                      onClick={() => handleMarkPaid(s.id)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                    >
                      Mark Paid
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {settlements.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  No settlements recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
