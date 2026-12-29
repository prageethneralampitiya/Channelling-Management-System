'use client';

import { useEffect, useState } from 'react';
import { History, Pencil, Search, Users, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  open: boolean;
  onClose: () => void;
  onSelectForBooking?: (patient: any) => void;
}

export function PatientDirectoryModal({ open, onClose, onSelectForBooking }: Props) {
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    mobile: '',
    altPhone: '',
    gender: '',
    dateOfBirth: '',
    address: '',
    emergencyContact: '',
  });

  async function searchPatients(q: string) {
    setLoading(true);
    setError('');
    try {
      const list = await apiFetch<any[]>(`/patients?q=${encodeURIComponent(q.trim())}`);
      setPatients(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load patients');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      searchPatients(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [open, query]);

  async function loadPatientDetail(id: string) {
    setError('');
    setNotice('');
    try {
      const detail = await apiFetch<any>(`/patients/${id}`);
      setSelected(detail);
      setForm({
        fullName: detail.fullName || '',
        mobile: detail.mobile || '',
        altPhone: detail.altPhone || '',
        gender: detail.gender || '',
        dateOfBirth: detail.dateOfBirth
          ? new Date(detail.dateOfBirth).toISOString().slice(0, 10)
          : '',
        address: detail.address || '',
        emergencyContact: detail.emergencyContact || '',
      });
    } catch (err: any) {
      setError(err.message || 'Failed to load patient profile');
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await apiFetch<any>(`/patients/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: form.fullName,
          mobile: form.mobile,
          altPhone: form.altPhone,
          gender: form.gender,
          dateOfBirth: form.dateOfBirth,
          address: form.address,
          emergencyContact: form.emergencyContact,
        }),
      });
      setSelected((prev: any) => (prev ? { ...prev, ...updated } : updated));
      setNotice('Patient profile updated.');
      await searchPatients(query);
    } catch (err: any) {
      setError(err.message || 'Failed to update patient');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Users className="h-5 w-5 text-teal-600" /> Patient Directory &amp; History
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 gap-0 overflow-hidden md:grid-cols-5">
          {/* Search List */}
          <div className="flex flex-col border-b border-slate-200 md:col-span-2 md:border-b-0 md:border-r">
            <div className="p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, mobile, PAT-..."
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto px-3 pb-3">
              {loading ? (
                <p className="py-4 text-center text-xs text-slate-500">Searching...</p>
              ) : patients.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">No patients found.</p>
              ) : (
                patients.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => loadPatientDetail(p.id)}
                    className={`w-full rounded-lg border p-2.5 text-left transition ${
                      selected?.id === p.id
                        ? 'border-teal-600 bg-teal-50'
                        : 'border-slate-100 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{p.fullName}</span>
                      <span className="font-mono text-[10px] font-semibold text-teal-700">
                        {p.patientCode}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">{p.mobile}</div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Profile & Visit History */}
          <div className="overflow-y-auto p-5 md:col-span-3">
            {error && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                {error}
              </div>
            )}
            {notice && (
              <div className="mb-3 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-900">
                {notice}
              </div>
            )}

            {!selected ? (
              <div className="flex h-full min-h-[200px] items-center justify-center text-sm text-slate-400">
                Select a patient on the left to view or edit details and visit history.
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-teal-700">
                      {selected.patientCode}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">{selected.fullName}</h3>
                  </div>
                  {onSelectForBooking && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectForBooking(selected);
                        onClose();
                      }}
                      className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      Use for New Booking
                    </button>
                  )}
                </div>

                <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <h4 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <Pencil className="h-3.5 w-3.5" /> Edit Patient Profile
                  </h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Full Name *</label>
                      <input
                        required
                        value={form.fullName}
                        onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Mobile *</label>
                      <input
                        required
                        value={form.mobile}
                        onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Alt. Phone</label>
                      <input
                        value={form.altPhone}
                        onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Gender</label>
                      <select
                        value={form.gender}
                        onChange={(e) => setForm({ ...form, gender: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Not specified</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Date of Birth</label>
                      <input
                        type="date"
                        value={form.dateOfBirth}
                        onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Emergency Contact</label>
                      <input
                        value={form.emergencyContact}
                        onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600">Address</label>
                      <input
                        value={form.address}
                        onChange={(e) => setForm({ ...form, address: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex justify-end">
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>

                <div>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <History className="h-3.5 w-3.5" /> Visit History ({selected.appointments?.length ?? 0})
                  </h4>
                  {(selected.appointments || []).length === 0 ? (
                    <p className="text-xs text-slate-500">No appointments recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {selected.appointments.map((apt: any) => {
                        const payment = apt.payments?.[0];
                        return (
                          <div
                            key={apt.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-white px-3 py-2 text-xs"
                          >
                            <div>
                              <div className="font-semibold text-slate-900">
                                {apt.session?.doctor?.fullName || 'Doctor'} — {apt.session?.label}
                              </div>
                              <div className="text-slate-500">
                                {new Date(apt.session?.sessionDate || apt.createdAt).toLocaleDateString()} ·{' '}
                                {apt.branch?.name} · Q#{apt.queueEntry?.queueNumber ?? '-'} ({apt.queueEntry?.status ?? apt.status})
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-semibold text-slate-900">
                                LKR {Number(apt.totalPayable).toLocaleString()}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {payment ? `${payment.status} (${payment.method})` : 'UNPAID'}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
