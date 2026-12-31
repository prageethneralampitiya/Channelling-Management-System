'use client';

import { useEffect, useState } from 'react';
import { Building2, Pencil, Plus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  user: any;
  tenantKey: string;
}

export function BranchesTab({ user, tenantKey }: Props) {
  const [branches, setBranches] = useState<any[]>([]);
  const [planCode, setPlanCode] = useState<string>('SINGLE_CLINIC');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const isSuperAdmin = (user?.roles || []).includes('SUPER_ADMIN');
  const isOwner = (user?.roles || []).includes('CLINIC_OWNER');
  const isSingleClinicLocked =
    !isSuperAdmin && planCode === 'SINGLE_CLINIC' && branches.length >= 1;
  const canCreate = (isSuperAdmin || isOwner) && !isSingleClinicLocked;

  const emptyForm = {
    name: '',
    code: '',
    address: '',
    phone: '',
    email: '',
    defaultServiceCharge: '500',
    receiptHeader: '',
    receiptFooter: '',
    isActive: true,
  };
  const [form, setForm] = useState(emptyForm);

  async function loadBranches() {
    try {
      const [list, ent] = await Promise.all([
        apiFetch<any[]>('/branches'),
        apiFetch<any>('/inventory/entitlements').catch(() => null),
      ]);
      setBranches(list);
      if (ent?.planCode) setPlanCode(ent.planCode);
    } catch (err: any) {
      setError(err.message || 'Failed to load branches');
    }
  }

  useEffect(() => {
    loadBranches();
  }, [tenantKey]);

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  function openEdit(b: any) {
    setEditingId(b.id);
    setForm({
      name: b.name || '',
      code: b.code || '',
      address: b.address || '',
      phone: b.phone || '',
      email: b.email || '',
      defaultServiceCharge: String(Number(b.defaultServiceCharge ?? 500)),
      receiptHeader: b.receiptHeader || '',
      receiptFooter: b.receiptFooter || '',
      isActive: Boolean(b.isActive),
    });
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      if (editingId) {
        await apiFetch(`/branches/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name,
            address: form.address,
            phone: form.phone,
            email: form.email,
            defaultServiceCharge: Number(form.defaultServiceCharge) || 0,
            receiptHeader: form.receiptHeader,
            receiptFooter: form.receiptFooter,
            isActive: form.isActive,
          }),
        });
        setSuccess(`Branch "${form.name}" updated.`);
      } else {
        await apiFetch('/branches', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name,
            code: form.code,
            address: form.address || undefined,
            phone: form.phone || undefined,
            email: form.email || undefined,
            defaultServiceCharge: Number(form.defaultServiceCharge) || 0,
            receiptHeader: form.receiptHeader || undefined,
            receiptFooter: form.receiptFooter || undefined,
          }),
        });
        setSuccess(`Branch "${form.name}" created.`);
      }
      setShowForm(false);
      await loadBranches();
    } catch (err: any) {
      setError(err.message || 'Failed to save branch');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Building2 className="h-5 w-5 text-teal-600" /> Clinic Branches
          </h2>
          <p className="text-xs text-slate-500">
            Manage branch locations, default service charges, and thermal receipt headers/footers.
          </p>
        </div>
        {canCreate ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" /> Add Branch
          </button>
        ) : isSingleClinicLocked ? (
          <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
            Single Clinic Plan — Contact Platform Support to add branches
          </span>
        ) : null}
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

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit Branch' : 'Add New Branch'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Branch Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Branch Code *</label>
              <input
                required
                disabled={Boolean(editingId)}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="KANDY"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Default Service Charge (LKR)
              </label>
              <input
                type="number"
                min={0}
                value={form.defaultServiceCharge}
                onChange={(e) => setForm({ ...form, defaultServiceCharge: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Phone</label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Address</label>
              <input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Receipt Header</label>
                <textarea
                  rows={2}
                  value={form.receiptHeader}
                  onChange={(e) => setForm({ ...form, receiptHeader: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Receipt Footer</label>
                <textarea
                  rows={2}
                  value={form.receiptFooter}
                  onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            {editingId && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="accent-teal-600"
                />
                Branch Active
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Update Branch' : 'Create Branch'}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {branches.map((b) => (
          <div key={b.id} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-slate-900">{b.name}</h3>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                    {b.code}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">{b.address || 'No address set'}</p>
                <p className="text-xs text-slate-500">
                  {b.phone || '—'} {b.email ? `· ${b.email}` : ''}
                </p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  b.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                }`}
              >
                {b.isActive ? 'ACTIVE' : 'INACTIVE'}
              </span>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-xs font-semibold text-teal-700">
                Service Charge: LKR {Number(b.defaultServiceCharge).toLocaleString()}
              </span>
              <button
                type="button"
                onClick={() => openEdit(b)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
