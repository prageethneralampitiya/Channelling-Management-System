'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, DollarSign, LogOut, Pencil, Plus, Stethoscope, X } from 'lucide-react';
import { apiFetch, clearAuthSession, getStoredUser } from '@/lib/api';
import { AuthGuard } from '@/components/AuthGuard';

const OWNER_ALLOWED_ROLES = ['CLINIC_OWNER', 'BRANCH_MANAGER', 'ACCOUNTANT'];

function OwnerDashboardContent() {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showDoctorForm, setShowDoctorForm] = useState(false);
  const [editingDoctorId, setEditingDoctorId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    slmcNumber: '',
    specialtyName: '',
    mobile: '',
    email: '',
    password: '',
    branchId: '',
    defaultDoctorFee: '2500',
    defaultClinicFee: '500',
    avgConsultationMins: '5',
    settlementFrequency: 'WEEKLY',
  });

  async function loadAll() {
    const [b, d, s] = await Promise.all([
      apiFetch('/branches'),
      apiFetch('/doctors'),
      apiFetch('/payments/summary'),
    ]);
    setBranches(b);
    setDoctors(d);
    setSummary(s);
    if (b.length > 0 && !form.branchId) {
      setForm((prev) => ({ ...prev, branchId: b[0].id }));
    }
  }

  useEffect(() => {
    setCurrentUser(getStoredUser());
    loadAll().catch((err) => setError(err.message));
  }, []);

  function openAddDoctorForm() {
    setEditingDoctorId(null);
    setForm({
      fullName: '',
      slmcNumber: '',
      specialtyName: '',
      mobile: '',
      email: '',
      password: '',
      branchId: branches[0]?.id || '',
      defaultDoctorFee: '2500',
      defaultClinicFee: '500',
      avgConsultationMins: '5',
      settlementFrequency: 'WEEKLY',
    });
    setShowDoctorForm(true);
  }

  function openEditDoctorForm(doc: any) {
    setEditingDoctorId(doc.id);
    setForm({
      fullName: doc.fullName || '',
      slmcNumber: doc.slmcNumber || '',
      specialtyName: doc.specialties?.[0]?.specialty?.name || '',
      mobile: doc.mobile || '',
      email: doc.user?.email || doc.email || '',
      password: '',
      branchId: doc.branches?.[0]?.branch?.id || branches[0]?.id || '',
      defaultDoctorFee: String(Number(doc.defaultDoctorFee ?? 2500)),
      defaultClinicFee: String(Number(doc.defaultClinicFee ?? 500)),
      avgConsultationMins: String(doc.avgConsultationMins ?? 5),
      settlementFrequency: doc.settlementFrequency || 'WEEKLY',
    });
    setShowDoctorForm(true);
  }

  async function handleSaveDoctor(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        fullName: form.fullName,
        slmcNumber: form.slmcNumber || undefined,
        specialtyName: form.specialtyName || undefined,
        mobile: form.mobile || undefined,
        email: form.email || undefined,
        password: form.password || undefined,
        branchId: form.branchId || undefined,
        defaultDoctorFee: Number(form.defaultDoctorFee) || 2500,
        defaultClinicFee: Number(form.defaultClinicFee) || 500,
        avgConsultationMins: Number(form.avgConsultationMins) || 5,
        settlementFrequency: form.settlementFrequency,
      };

      if (editingDoctorId) {
        await apiFetch(`/doctors/${editingDoctorId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setSuccess(
          `Doctor "${form.fullName}" updated successfully!${form.password ? ' (Login password updated)' : ''}`,
        );
      } else {
        await apiFetch('/doctors', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess(`Doctor "${form.fullName}" added successfully!`);
      }

      setShowDoctorForm(false);
      setEditingDoctorId(null);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to save doctor');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Owner Portal</h1>
            <p className="text-xs text-slate-500">
              {currentUser
                ? `Signed in as ${currentUser.fullName} (${(currentUser.roles || []).join(', ')})`
                : 'Branches · Doctors · Clinic vs Doctor Finances'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <Link href="/reception" className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-100">
              Reception
            </Link>
            <Link href="/tv" className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-100">
              TV Display
            </Link>
            <Link
              href="/login"
              onClick={clearAuthSession}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-white"
            >
              <LogOut className="h-4 w-4" /> Logout
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {error && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            {error} — Make sure you are signed in as Clinic Owner and the API is running.
          </div>
        )}
        {success && (
          <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm font-medium text-teal-900">
            {success}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Gross Collections <DollarSign className="h-4 w-4 text-teal-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              LKR {(summary?.grossCollections ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">Clinic Service Income</div>
            <div className="mt-2 text-2xl font-bold text-teal-700">
              LKR {(summary?.clinicServiceIncome ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-medium text-slate-500">Doctor Payable Pool</div>
            <div className="mt-2 text-2xl font-bold text-indigo-700">
              LKR {(summary?.doctorFeeCollections ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Active Branches / Doctors <Building2 className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {branches.length} / {doctors.length}
            </div>
          </div>
        </div>

        {/* Add / Edit Doctor Form */}
        {showDoctorForm && (
          <section className="rounded-2xl border border-teal-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editingDoctorId ? 'Edit Doctor Profile & Login' : 'Add New Doctor'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowDoctorForm(false);
                  setEditingDoctorId(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveDoctor} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Doctor Full Name *</label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Dr. K. Jayawardena"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">SLMC Registration No.</label>
                <input
                  value={form.slmcNumber}
                  onChange={(e) => setForm({ ...form, slmcNumber: e.target.value })}
                  placeholder="SLMC-40211"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Specialty</label>
                <input
                  value={form.specialtyName}
                  onChange={(e) => setForm({ ...form, specialtyName: e.target.value })}
                  placeholder="Cardiologist / Physician"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Mobile Number</label>
                <input
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  placeholder="+94 77 123 4567"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Branch</label>
                <select
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Settlement Frequency</label>
                <select
                  value={form.settlementFrequency}
                  onChange={(e) => setForm({ ...form, settlementFrequency: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Doctor Fee (LKR)</label>
                <input
                  type="number"
                  min={0}
                  value={form.defaultDoctorFee}
                  onChange={(e) => setForm({ ...form, defaultDoctorFee: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Clinic Service Charge (LKR)</label>
                <input
                  type="number"
                  min={0}
                  value={form.defaultClinicFee}
                  onChange={(e) => setForm({ ...form, defaultClinicFee: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Avg Consultation (mins)</label>
                <input
                  type="number"
                  min={1}
                  value={form.avgConsultationMins}
                  onChange={(e) => setForm({ ...form, avgConsultationMins: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Login Email (optional)</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="doctor@lankacare.lk"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {editingDoctorId ? 'New Password (leave blank to keep)' : 'Login Password (optional, min 6)'}
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={editingDoctorId ? 'Enter new password to reset' : 'Optional portal login password'}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingDoctorId ? 'Update Doctor' : 'Save Doctor'}
                </button>
              </div>
            </form>
          </section>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
              <Building2 className="h-4 w-4 text-teal-600" /> Clinic Branches
            </h2>
            <div className="space-y-2">
              {branches.map((b) => (
                <div key={b.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm">
                  <div>
                    <div className="font-semibold text-slate-900">{b.name}</div>
                    <div className="text-xs text-slate-500">{b.address || b.code}</div>
                  </div>
                  <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-medium text-teal-800">
                    Service Fee: LKR {Number(b.defaultServiceCharge).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Stethoscope className="h-4 w-4 text-teal-600" /> Registered Doctors
              </h2>
              <button
                type="button"
                onClick={openAddDoctorForm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Doctor
              </button>
            </div>
            <div className="space-y-2">
              {doctors.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm">
                  <div>
                    <div className="flex items-center gap-2 font-semibold text-slate-900">
                      <span>{d.fullName}</span>
                      {d.user ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Login: {d.user.email}
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          No login
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {d.specialties?.map((s: any) => s.specialty?.name).join(', ') || 'General'} ·{' '}
                      {d.slmcNumber || 'SLMC N/A'} · Settlement: {d.settlementFrequency}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right text-xs">
                      <div className="font-semibold text-slate-900">
                        Dr: LKR {Number(d.defaultDoctorFee).toLocaleString()}
                      </div>
                      <div className="text-slate-500">
                        Clinic: LKR {Number(d.defaultClinicFee).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditDoctorForm(d)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

export default function OwnerDashboardPage() {
  return (
    <AuthGuard allowedRoles={OWNER_ALLOWED_ROLES}>
      <OwnerDashboardContent />
    </AuthGuard>
  );
}
