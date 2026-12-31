'use client';

import { useEffect, useState } from 'react';
import { Globe, Pencil, Plus, Printer, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  activeTenantId: string | null;
  onSelectTenant: (tenantId: string) => void;
  onTenantsChanged?: () => void;
}

export function TenantsTab({ activeTenantId, onSelectTenant, onTenantsChanged }: Props) {
  const [tenants, setTenants] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const emptyForm = {
    name: '',
    slug: '',
    phone: '',
    email: '',
    address: '',
    currency: 'LKR',
    timezone: 'Asia/Colombo',
    planCode: 'SINGLE_CLINIC',
    isActive: true,
    ownerFullName: '',
    ownerEmail: '',
    ownerPassword: '',
    chitPrintCopies: 1,
    receiptPrintCopies: 1,
    printCopyMode: 'AUTO_CUT' as 'AUTO_CUT' | 'AUTO_DELAY' | 'WAIT_CONFIRM',
    printCopyDelaySeconds: 4,
  };
  const [form, setForm] = useState(emptyForm);

  async function loadTenants() {
    try {
      const list = await apiFetch<any[]>('/tenants');
      setTenants(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load tenants');
    }
  }

  useEffect(() => {
    loadTenants();
  }, []);

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  function openEdit(t: any) {
    setEditingId(t.id);
    setForm({
      ...emptyForm,
      name: t.name || '',
      slug: t.slug || '',
      phone: t.phone || '',
      email: t.email || '',
      address: t.address || '',
      currency: t.currency || 'LKR',
      timezone: t.timezone || 'Asia/Colombo',
      planCode: t.planCode || 'SINGLE_CLINIC',
      isActive: Boolean(t.isActive),
      chitPrintCopies: t.featureEntitlement?.chitPrintCopies ?? 1,
      receiptPrintCopies: t.featureEntitlement?.receiptPrintCopies ?? 1,
      printCopyMode:
        t.featureEntitlement?.printCopyMode === 'WAIT_CONFIRM'
          ? 'WAIT_CONFIRM'
          : t.featureEntitlement?.printCopyMode === 'AUTO_DELAY'
            ? 'AUTO_DELAY'
            : 'AUTO_CUT',
      printCopyDelaySeconds: t.featureEntitlement?.printCopyDelaySeconds ?? 4,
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
        await apiFetch(`/tenants/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name,
            phone: form.phone,
            email: form.email,
            address: form.address,
            currency: form.currency,
            timezone: form.timezone,
            planCode: form.planCode,
            isActive: form.isActive,
            chitPrintCopies: Number(form.chitPrintCopies) || 1,
            receiptPrintCopies: Number(form.receiptPrintCopies) || 1,
            printCopyMode: form.printCopyMode,
            printCopyDelaySeconds: Number(form.printCopyDelaySeconds) || 4,
          }),
        });
        setSuccess(`Clinic "${form.name}" updated.`);
      } else {
        await apiFetch('/tenants', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name,
            slug: form.slug,
            phone: form.phone || undefined,
            email: form.email || undefined,
            address: form.address || undefined,
            currency: form.currency,
            timezone: form.timezone,
            planCode: form.planCode,
            ownerFullName: form.ownerFullName || undefined,
            ownerEmail: form.ownerEmail || undefined,
            ownerPassword: form.ownerPassword || undefined,
            chitPrintCopies: Number(form.chitPrintCopies) || 1,
            receiptPrintCopies: Number(form.receiptPrintCopies) || 1,
            printCopyMode: form.printCopyMode,
            printCopyDelaySeconds: Number(form.printCopyDelaySeconds) || 4,
          }),
        });
        setSuccess(`Clinic "${form.name}" created with default Main Branch.`);
      }
      setShowForm(false);
      await loadTenants();
      onTenantsChanged?.();
    } catch (err: any) {
      setError(err.message || 'Failed to save tenant');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Globe className="h-5 w-5 text-teal-600" /> SaaS Clinics (Tenants)
          </h2>
          <p className="text-xs text-slate-500">
            Onboard, manage, suspend, or switch into any clinic tenant on the platform.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" /> Add Clinic Tenant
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

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit Clinic Tenant' : 'New Clinic Tenant'}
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
              <label className="block text-xs font-medium text-slate-700">Clinic Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Slug *</label>
              <input
                required
                disabled={Boolean(editingId)}
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                placeholder="city-health-clinic"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Plan</label>
              <select
                value={form.planCode}
                onChange={(e) => setForm({ ...form, planCode: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="SINGLE_CLINIC">SINGLE_CLINIC</option>
                <option value="MULTI_BRANCH">MULTI_BRANCH</option>
                <option value="ENTERPRISE">ENTERPRISE</option>
              </select>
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
              <label className="block text-xs font-medium text-slate-700">Currency / Timezone</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <input
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
                />
                <input
                  value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
                />
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700">Address</label>
              <input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            {editingId && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="accent-teal-600"
                />
                Clinic Active
              </label>
            )}

            {/* Thermal Print Copies & Tear Pause Settings (Super Admin Only) */}
            <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-teal-100 bg-teal-50/50 p-3.5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-teal-900">
                <Printer className="h-4 w-4 text-teal-700" />
                Thermal Print Copies &amp; Paper Tear Settings
              </div>
              <p className="text-[11px] text-slate-600">
                Configure how many copies print each time reception clicks Chit or Receipt (e.g. 2
                copies: Clinic/Patient + Doctor), and how to pause between copies so staff can tear
                the paper cleanly.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Chit Copies per Print
                  </label>
                  <select
                    value={form.chitPrintCopies}
                    onChange={(e) =>
                      setForm({ ...form, chitPrintCopies: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value={1}>1 copy (Single)</option>
                    <option value={2}>2 copies (Clinic + Doctor)</option>
                    <option value={3}>3 copies</option>
                    <option value={4}>4 copies</option>
                    <option value={5}>5 copies</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Receipt Copies per Print
                  </label>
                  <select
                    value={form.receiptPrintCopies}
                    onChange={(e) =>
                      setForm({ ...form, receiptPrintCopies: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value={1}>1 copy (Single)</option>
                    <option value={2}>2 copies (Patient + Office)</option>
                    <option value={3}>3 copies</option>
                    <option value={4}>4 copies</option>
                    <option value={5}>5 copies</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Between Copies (Cutter / Tear)
                  </label>
                  <select
                    value={form.printCopyMode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        printCopyMode: e.target.value as 'AUTO_CUT' | 'AUTO_DELAY' | 'WAIT_CONFIRM',
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="AUTO_CUT">Auto-Cut Instant (Both at Once)</option>
                    <option value="AUTO_DELAY">Auto Delay (Manual Tear Timer)</option>
                    <option value="WAIT_CONFIRM">Wait for Button / Enter Key</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Delay Seconds
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    disabled={form.printCopyMode !== 'AUTO_DELAY'}
                    value={form.printCopyDelaySeconds}
                    onChange={(e) =>
                      setForm({ ...form, printCopyDelaySeconds: Number(e.target.value) || 4 })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>
              </div>
            </div>

            {!editingId && (
              <>
                <div className="sm:col-span-2 lg:col-span-3 border-t border-slate-100 pt-3 text-xs font-semibold text-slate-700">
                  Initial Clinic Owner Login (optional)
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Owner Full Name</label>
                  <input
                    value={form.ownerFullName}
                    onChange={(e) => setForm({ ...form, ownerFullName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Owner Email</label>
                  <input
                    type="email"
                    value={form.ownerEmail}
                    onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Owner Password (min 6)
                  </label>
                  <input
                    type="password"
                    minLength={6}
                    value={form.ownerPassword}
                    onChange={(e) => setForm({ ...form, ownerPassword: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </>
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
              {saving ? 'Saving...' : editingId ? 'Update Clinic' : 'Create Clinic'}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {tenants.map((t) => {
          const isCurrent = activeTenantId === t.id;
          return (
            <div
              key={t.id}
              className={`rounded-2xl border bg-white p-5 ${
                isCurrent ? 'border-teal-500 ring-2 ring-teal-500/20' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-slate-900">{t.name}</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        t.isActive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {t.isActive ? 'ACTIVE' : 'SUSPENDED'}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-slate-500">{t.slug}</div>
                </div>
                <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">
                  {t.planCode}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600">
                <span>Branches: {t._count?.branches ?? 0}</span>
                <span>Doctors: {t._count?.doctors ?? 0}</span>
                <span>Users: {t._count?.users ?? 0}</span>
                <span>Bookings: {t._count?.appointments ?? 0}</span>
              </div>

              <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600">
                <Printer className="h-3 w-3 text-teal-600" />
                <span>
                  Chits: <strong>{t.featureEntitlement?.chitPrintCopies ?? 1}x</strong> · Receipts:{' '}
                  <strong>{t.featureEntitlement?.receiptPrintCopies ?? 1}x</strong>
                </span>
                {(t.featureEntitlement?.chitPrintCopies ?? 1) > 1 ||
                (t.featureEntitlement?.receiptPrintCopies ?? 1) > 1 ? (
                  <span className="text-teal-700">
                    (
                    {t.featureEntitlement?.printCopyMode === 'WAIT_CONFIRM'
                      ? 'Wait for button/Enter'
                      : t.featureEntitlement?.printCopyMode === 'AUTO_DELAY'
                        ? `${t.featureEntitlement?.printCopyDelaySeconds ?? 4}s tear delay`
                        : 'Auto-Cut instant'}
                    )
                  </span>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectTenant(t.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    isCurrent
                      ? 'bg-teal-600 text-white'
                      : 'border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  }`}
                >
                  {isCurrent ? 'Managing This Clinic' : 'Manage This Clinic'}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(t)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
