'use client';

import { useEffect, useState } from 'react';
import { DollarSign, Download, RotateCcw, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  user: any;
  tenantKey: string;
}

export function FinancesTab({ user, tenantKey }: Props) {
  const [branches, setBranches] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [filters, setFilters] = useState({
    from: '',
    to: '',
    branchId: '',
    doctorId: '',
    method: '',
    status: '',
  });

  // Refund modal
  const [refundTarget, setRefundTarget] = useState<any | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refunding, setRefunding] = useState(false);

  const canRefund = (user?.roles || []).some((r: string) =>
    ['SUPER_ADMIN', 'CLINIC_OWNER'].includes(r),
  );

  function buildQuery(includeMethodStatus = false) {
    const params = new URLSearchParams();
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (filters.branchId) params.set('branchId', filters.branchId);
    if (filters.doctorId) params.set('doctorId', filters.doctorId);
    if (includeMethodStatus) {
      if (filters.method) params.set('method', filters.method);
      if (filters.status) params.set('status', filters.status);
    }
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }

  async function loadData() {
    setError('');
    try {
      const [s, p] = await Promise.all([
        apiFetch(`/payments/summary${buildQuery(false)}`),
        apiFetch<any[]>(`/payments${buildQuery(true)}`),
      ]);
      setSummary(s);
      setPayments(p);
    } catch (err: any) {
      setError(err.message || 'Failed to load financial records');
    }
  }

  useEffect(() => {
    Promise.all([apiFetch<any[]>('/branches'), apiFetch<any[]>('/doctors')])
      .then(([b, d]) => {
        setBranches(b);
        setDoctors(d);
      })
      .catch(() => {});
  }, [tenantKey]);

  useEffect(() => {
    loadData();
  }, [tenantKey, filters.from, filters.to, filters.branchId, filters.doctorId, filters.method, filters.status]);

  function exportCsv() {
    const headers = [
      'Paid At',
      'Chit Ref',
      'Branch',
      'Doctor',
      'Patient',
      'Method',
      'Status',
      'Amount',
      'Refunded',
    ];
    const escapeCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = payments.map((p) => {
      const refunded = (p.refunds || []).reduce((sum: number, r: any) => sum + Number(r.amount), 0);
      return [
        new Date(p.paidAt).toISOString(),
        p.appointment?.channelChitNumber,
        p.branch?.name,
        p.appointment?.session?.doctor?.fullName,
        p.appointment?.patient?.fullName,
        p.method,
        p.status,
        Number(p.amount),
        refunded,
      ]
        .map(escapeCell)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clinic-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openRefundModal(payment: any) {
    const already = (payment.refunds || []).reduce(
      (sum: number, r: any) => sum + Number(r.amount),
      0,
    );
    const remaining = Math.max(0, Number(payment.amount) - already);
    setRefundTarget({ ...payment, remaining });
    setRefundAmount(String(remaining));
    setRefundReason('');
    setError('');
    setSuccess('');
  }

  async function submitRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    setRefunding(true);
    setError('');
    try {
      await apiFetch('/payments/refund', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: refundTarget.id,
          amount: Number(refundAmount),
          reason: refundReason,
        }),
      });
      setSuccess(`Refund of LKR ${Number(refundAmount).toLocaleString()} processed.`);
      setRefundTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Refund failed');
    } finally {
      setRefunding(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <DollarSign className="h-5 w-5 text-teal-600" /> Finances, Reports &amp; Refunds
          </h2>
          <p className="text-xs text-slate-500">
            Filter collections by date, branch, doctor, or method; export CSV; issue refunds.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4" /> Export CSV
        </button>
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

      {/* Filter Bar */}
      <div className="grid gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6 text-xs">
        <input
          type="date"
          value={filters.from}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
          title="From Date"
        />
        <input
          type="date"
          value={filters.to}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
          title="To Date"
        />
        <select
          value={filters.branchId}
          onChange={(e) => setFilters({ ...filters, branchId: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
        >
          <option value="">All Branches</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          value={filters.doctorId}
          onChange={(e) => setFilters({ ...filters, doctorId: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
        >
          <option value="">All Doctors</option>
          {doctors.map((d) => (
            <option key={d.id} value={d.id}>
              {d.fullName}
            </option>
          ))}
        </select>
        <select
          value={filters.method}
          onChange={(e) => setFilters({ ...filters, method: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
        >
          <option value="">All Methods</option>
          <option value="CASH">CASH</option>
          <option value="CARD">CARD</option>
          <option value="BANK_TRANSFER">BANK_TRANSFER</option>
          <option value="ONLINE_GATEWAY">ONLINE_GATEWAY</option>
        </select>
        <select
          value={filters.status}
          onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
        >
          <option value="">All Statuses</option>
          <option value="PAID">PAID</option>
          <option value="REFUNDED">REFUNDED</option>
          <option value="PENDING">PENDING</option>
          <option value="VOIDED">VOIDED</option>
        </select>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">Gross</div>
          <div className="mt-1 text-lg font-bold text-slate-900">
            LKR {(summary?.grossCollections ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">Doctor Pool</div>
          <div className="mt-1 text-lg font-bold text-indigo-700">
            LKR {(summary?.doctorFeeCollections ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">Clinic Income</div>
          <div className="mt-1 text-lg font-bold text-teal-700">
            LKR {(summary?.clinicServiceIncome ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">Discounts</div>
          <div className="mt-1 text-lg font-bold text-amber-700">
            LKR {(summary?.totalDiscounts ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">Refunds</div>
          <div className="mt-1 text-lg font-bold text-rose-700">
            LKR {(summary?.totalRefunds ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
          <div className="text-[11px] text-emerald-700">Net Collections</div>
          <div className="mt-1 text-lg font-bold text-emerald-900">
            LKR {(summary?.netCollections ?? 0).toLocaleString()}
          </div>
        </div>
      </div>

      {/* Method Breakdown */}
      {summary?.byMethod && (
        <div className="grid gap-3 sm:grid-cols-4 text-xs">
          {(['CASH', 'CARD', 'BANK_TRANSFER', 'ONLINE_GATEWAY'] as const).map((m) => (
            <div
              key={m}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
            >
              <span className="font-semibold text-slate-700">
                {m} ({summary.byMethod[m]?.count ?? 0})
              </span>
              <span className="font-bold text-slate-900">
                LKR {(summary.byMethod[m]?.amount ?? 0).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Transactions Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Date / Chit</th>
              <th className="px-4 py-3">Patient / Doctor</th>
              <th className="px-4 py-3">Branch</th>
              <th className="px-4 py-3">Method / Status</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {payments.map((p) => {
              const refunded = (p.refunds || []).reduce(
                (sum: number, r: any) => sum + Number(r.amount),
                0,
              );
              const remaining = Math.max(0, Number(p.amount) - refunded);
              return (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {new Date(p.paidAt).toLocaleString()}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {p.appointment?.channelChitNumber}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {p.appointment?.patient?.fullName}
                    </div>
                    <div className="text-slate-500">
                      {p.appointment?.session?.doctor?.fullName}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{p.branch?.name}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800">{p.method}</div>
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        p.status === 'PAID'
                          ? 'bg-emerald-100 text-emerald-800'
                          : p.status === 'REFUNDED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="font-bold text-slate-900">
                      LKR {Number(p.amount).toLocaleString()}
                    </div>
                    {refunded > 0 && (
                      <div className="text-[11px] text-rose-600">
                        Refunded: LKR {refunded.toLocaleString()}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canRefund && remaining > 0 && p.status !== 'VOIDED' && p.status !== 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => openRefundModal(p)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <RotateCcw className="h-3 w-3" /> Refund
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {payments.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  No payments match the selected filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Refund Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={submitRefund}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Issue Payment Refund</h3>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <div>
                <strong>Chit:</strong> {refundTarget.appointment?.channelChitNumber}
              </div>
              <div>
                <strong>Patient:</strong> {refundTarget.appointment?.patient?.fullName}
              </div>
              <div>
                <strong>Remaining Refundable:</strong> LKR{' '}
                {refundTarget.remaining.toLocaleString()}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Refund Amount (LKR)</label>
              <input
                type="number"
                required
                min={1}
                max={refundTarget.remaining}
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reason *</label>
              <input
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="e.g. Doctor cancelled session"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={refunding}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {refunding ? 'Processing...' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
