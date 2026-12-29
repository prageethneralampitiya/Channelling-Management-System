'use client';

import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { apiFetch } from '@/lib/api';

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function DailyClosingTab({ tenantKey }: { tenantKey: string }) {
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [preview, setPreview] = useState<any>(null);
  const [closings, setClosings] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadBase() {
    try {
      const [b, c] = await Promise.all([
        apiFetch<any[]>('/branches'),
        apiFetch<any[]>('/payments/closings'),
      ]);
      setBranches(b);
      setClosings(c);
      if (b.length > 0 && (!branchId || !b.some((item) => item.id === branchId))) {
        setBranchId(b[0].id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load daily closings');
    }
  }

  async function loadPreview(targetBranchId: string, targetDate: string) {
    if (!targetBranchId) return;
    setError('');
    try {
      const data = await apiFetch(
        `/payments/closings/preview?branchId=${encodeURIComponent(targetBranchId)}&date=${encodeURIComponent(targetDate)}`,
      );
      setPreview(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load day preview');
    }
  }

  useEffect(() => {
    loadBase();
  }, [tenantKey]);

  useEffect(() => {
    if (branchId && date) {
      loadPreview(branchId, date);
    }
  }, [branchId, date, tenantKey]);

  async function handleCloseDay() {
    if (!branchId || !date) return;
    if (
      !window.confirm(
        `Close and lock ${date} for ${preview?.branch?.name || 'this branch'}? This action cannot be undone.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch('/payments/closings', {
        method: 'POST',
        body: JSON.stringify({ branchId, date }),
      });
      setSuccess(`Day ${date} closed and locked.`);
      await Promise.all([loadBase(), loadPreview(branchId, date)]);
    } catch (err: any) {
      setError(err.message || 'Failed to close day');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Lock className="h-5 w-5 text-teal-600" /> Daily Cashier Closing
        </h2>
        <p className="text-xs text-slate-500">
          Reconcile cash, card, online payments, refunds, and doctor/clinic split before locking the day.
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

      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
          {preview?.existingClosing ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-800">
              <Lock className="h-3.5 w-3.5" /> Already Closed &amp; Locked
            </span>
          ) : (
            <button
              type="button"
              disabled={busy || !branchId}
              onClick={handleCloseDay}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Lock className="h-3.5 w-3.5" /> Close &amp; Lock Day
            </button>
          )}
        </div>

        {preview && (
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs">
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-slate-500">Cash</div>
              <div className="mt-1 text-base font-bold text-slate-900">
                LKR {preview.cashCollected.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-slate-500">Card</div>
              <div className="mt-1 text-base font-bold text-slate-900">
                LKR {preview.cardCollected.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-slate-500">Online / Transfer</div>
              <div className="mt-1 text-base font-bold text-slate-900">
                LKR {preview.onlineCollected.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-rose-50 p-3">
              <div className="text-rose-700">Refunds</div>
              <div className="mt-1 text-base font-bold text-rose-800">
                LKR {preview.refundsTotal.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-indigo-50 p-3">
              <div className="text-indigo-700">Doctor Payable</div>
              <div className="mt-1 text-base font-bold text-indigo-900">
                LKR {preview.doctorPayable.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-teal-50 p-3">
              <div className="text-teal-700">Clinic Income</div>
              <div className="mt-1 text-base font-bold text-teal-900">
                LKR {preview.clinicIncome.toLocaleString()}
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Branch</th>
              <th className="px-4 py-3 text-right">Cash</th>
              <th className="px-4 py-3 text-right">Card</th>
              <th className="px-4 py-3 text-right">Online</th>
              <th className="px-4 py-3 text-right">Refunds</th>
              <th className="px-4 py-3 text-right">Clinic Income</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {closings.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-semibold text-slate-900">
                  {new Date(c.closingDate).toLocaleDateString()}
                </td>
                <td className="px-4 py-3 text-slate-600">{c.branch?.name}</td>
                <td className="px-4 py-3 text-right">
                  LKR {Number(c.cashCollected).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right">
                  LKR {Number(c.cardCollected).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right">
                  LKR {Number(c.onlineCollected).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right text-rose-700">
                  LKR {Number(c.refundsTotal).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right font-bold text-teal-800">
                  LKR {Number(c.clinicIncome).toLocaleString()}
                </td>
              </tr>
            ))}
            {closings.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                  No daily closings locked yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
