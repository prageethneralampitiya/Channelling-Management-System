'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, Pencil, Plus, Stethoscope, Trash2, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function DoctorsSchedulesTab({ tenantKey }: { tenantKey: string }) {
  const [branches, setBranches] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  // Doctor form
  const [showDoctorForm, setShowDoctorForm] = useState(false);
  const [editingDoctorId, setEditingDoctorId] = useState<string | null>(null);
  const [docForm, setDocForm] = useState({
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
    isActive: true,
  });

  // Schedule form
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [schForm, setSchForm] = useState({
    branchId: '',
    doctorId: '',
    dayOfWeek: '1',
    label: 'Evening Session',
    arrivalTime: '17:00',
    expectedStartTime: '17:15',
    sessionEndTime: '20:00',
    avgConsultationMins: '5',
    maxPatients: '30',
    onlinePaymentPolicy: 'PAY_AT_RECEPTION',
  });
  const [generateDate, setGenerateDate] = useState(todayIso());
  const [generating, setGenerating] = useState(false);

  async function loadAll() {
    try {
      const [b, d, s] = await Promise.all([
        apiFetch<any[]>('/branches'),
        apiFetch<any[]>('/doctors'),
        apiFetch<any[]>('/schedules'),
      ]);
      setBranches(b);
      setDoctors(d);
      setSchedules(s);
    } catch (err: any) {
      setError(err.message || 'Failed to load doctors and schedules');
    }
  }

  useEffect(() => {
    loadAll();
  }, [tenantKey]);

  function openAddDoctor() {
    setEditingDoctorId(null);
    setDocForm({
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
      isActive: true,
    });
    setShowDoctorForm(true);
    setError('');
    setSuccess('');
  }

  function openEditDoctor(doc: any) {
    setEditingDoctorId(doc.id);
    setDocForm({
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
      isActive: Boolean(doc.isActive),
    });
    setShowDoctorForm(true);
    setError('');
    setSuccess('');
  }

  async function saveDoctor(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        fullName: docForm.fullName,
        slmcNumber: docForm.slmcNumber || undefined,
        specialtyName: docForm.specialtyName || undefined,
        mobile: docForm.mobile || undefined,
        email: docForm.email || undefined,
        password: docForm.password || undefined,
        branchId: docForm.branchId || undefined,
        defaultDoctorFee: Number(docForm.defaultDoctorFee) || 2500,
        defaultClinicFee: Number(docForm.defaultClinicFee) || 500,
        avgConsultationMins: Number(docForm.avgConsultationMins) || 5,
        settlementFrequency: docForm.settlementFrequency,
        ...(editingDoctorId ? { isActive: docForm.isActive } : {}),
      };
      if (editingDoctorId) {
        await apiFetch(`/doctors/${editingDoctorId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setSuccess(`Doctor "${docForm.fullName}" updated.`);
      } else {
        await apiFetch('/doctors', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess(`Doctor "${docForm.fullName}" added.`);
      }
      setShowDoctorForm(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to save doctor');
    } finally {
      setSaving(false);
    }
  }

  function openAddSchedule() {
    setSchForm({
      branchId: branches[0]?.id || '',
      doctorId: doctors[0]?.id || '',
      dayOfWeek: '1',
      label: 'Evening Session',
      arrivalTime: '17:00',
      expectedStartTime: '17:15',
      sessionEndTime: '20:00',
      avgConsultationMins: '5',
      maxPatients: '30',
      onlinePaymentPolicy: 'PAY_AT_RECEPTION',
    });
    setShowScheduleForm(true);
    setError('');
    setSuccess('');
  }

  async function saveSchedule(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch('/schedules', {
        method: 'POST',
        body: JSON.stringify({
          ...schForm,
          dayOfWeek: Number(schForm.dayOfWeek),
          avgConsultationMins: Number(schForm.avgConsultationMins) || 5,
          maxPatients: Number(schForm.maxPatients) || 30,
        }),
      });
      setSuccess('Recurring schedule created.');
      setShowScheduleForm(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to create schedule');
    } finally {
      setSaving(false);
    }
  }

  async function toggleSchedule(s: any) {
    try {
      await apiFetch(`/schedules/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !s.isActive }),
      });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function deleteSchedule(id: string) {
    if (!window.confirm('Delete this recurring schedule template?')) return;
    try {
      await apiFetch(`/schedules/${id}`, { method: 'DELETE' });
      setSuccess('Schedule deleted.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleGenerate() {
    setGenerating(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/schedules/generate', {
        method: 'POST',
        body: JSON.stringify({ date: generateDate }),
      });
      setSuccess(
        `Generated ${res.createdCount} session(s) for ${res.date} (${DAYS[res.dayOfWeek]}). Skipped ${res.skippedCount} existing.`,
      );
    } catch (err: any) {
      setError(err.message || 'Failed to generate sessions');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-8">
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

      {/* Doctors Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Stethoscope className="h-5 w-5 text-teal-600" /> Doctors Management
            </h2>
            <p className="text-xs text-slate-500">
              Configure doctor profiles, consultation fees, settlement frequency, and portal logins.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddDoctor}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" /> Add Doctor
          </button>
        </div>

        {showDoctorForm && (
          <form
            onSubmit={saveDoctor}
            className="rounded-2xl border border-teal-200 bg-white p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingDoctorId ? 'Edit Doctor Profile' : 'Add New Doctor'}
              </h3>
              <button
                type="button"
                onClick={() => setShowDoctorForm(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Full Name *</label>
                <input
                  required
                  value={docForm.fullName}
                  onChange={(e) => setDocForm({ ...docForm, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">SLMC No.</label>
                <input
                  value={docForm.slmcNumber}
                  onChange={(e) => setDocForm({ ...docForm, slmcNumber: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Specialty</label>
                <input
                  value={docForm.specialtyName}
                  onChange={(e) => setDocForm({ ...docForm, specialtyName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Branch</label>
                <select
                  value={docForm.branchId}
                  onChange={(e) => setDocForm({ ...docForm, branchId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Doctor Fee (LKR)</label>
                <input
                  type="number"
                  min={0}
                  value={docForm.defaultDoctorFee}
                  onChange={(e) => setDocForm({ ...docForm, defaultDoctorFee: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Clinic Fee (LKR)</label>
                <input
                  type="number"
                  min={0}
                  value={docForm.defaultClinicFee}
                  onChange={(e) => setDocForm({ ...docForm, defaultClinicFee: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Avg Mins</label>
                <input
                  type="number"
                  min={1}
                  value={docForm.avgConsultationMins}
                  onChange={(e) => setDocForm({ ...docForm, avgConsultationMins: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Settlement</label>
                <select
                  value={docForm.settlementFrequency}
                  onChange={(e) => setDocForm({ ...docForm, settlementFrequency: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Mobile</label>
                <input
                  value={docForm.mobile}
                  onChange={(e) => setDocForm({ ...docForm, mobile: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Login Email</label>
                <input
                  type="email"
                  value={docForm.email}
                  onChange={(e) => setDocForm({ ...docForm, email: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {editingDoctorId ? 'New Password (blank = keep)' : 'Login Password'}
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={docForm.password}
                  onChange={(e) => setDocForm({ ...docForm, password: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              {editingDoctorId && (
                <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={docForm.isActive}
                    onChange={(e) => setDocForm({ ...docForm, isActive: e.target.checked })}
                    className="accent-teal-600"
                  />
                  Active Doctor
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDoctorForm(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingDoctorId ? 'Update Doctor' : 'Save Doctor'}
              </button>
            </div>
          </form>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          {doctors.map((d) => (
            <div
              key={d.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs"
            >
              <div>
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <span>{d.fullName}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      d.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {d.isActive ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </div>
                <div className="text-slate-500">
                  {d.specialties?.map((s: any) => s.specialty?.name).join(', ') || 'General'} ·{' '}
                  {d.slmcNumber || 'SLMC N/A'} · {d.settlementFrequency}
                </div>
                <div className="text-slate-500">
                  Login: {d.user?.email || 'Not configured'}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="font-semibold text-slate-900">
                    Dr: LKR {Number(d.defaultDoctorFee).toLocaleString()}
                  </div>
                  <div className="text-slate-500">
                    Clinic: LKR {Number(d.defaultClinicFee).toLocaleString()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditDoctor(d)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recurring Schedules Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <CalendarDays className="h-5 w-5 text-teal-600" /> Weekly Recurring Schedules
            </h2>
            <p className="text-xs text-slate-500">
              Define weekly session templates and auto-generate daily doctor sessions with one click.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={generateDate}
              onChange={(e) => setGenerateDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerate}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {generating ? 'Generating...' : 'Generate Sessions'}
            </button>
            <button
              type="button"
              onClick={openAddSchedule}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Plus className="h-4 w-4" /> Add Template
            </button>
          </div>
        </div>

        {showScheduleForm && (
          <form
            onSubmit={saveSchedule}
            className="rounded-2xl border border-teal-200 bg-white p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">New Weekly Schedule Template</h3>
              <button
                type="button"
                onClick={() => setShowScheduleForm(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Branch *</label>
                <select
                  required
                  value={schForm.branchId}
                  onChange={(e) => setSchForm({ ...schForm, branchId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Doctor *</label>
                <select
                  required
                  value={schForm.doctorId}
                  onChange={(e) => setSchForm({ ...schForm, doctorId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Day of Week *</label>
                <select
                  value={schForm.dayOfWeek}
                  onChange={(e) => setSchForm({ ...schForm, dayOfWeek: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {DAYS.map((day, idx) => (
                    <option key={day} value={idx}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Session Label *</label>
                <input
                  required
                  value={schForm.label}
                  onChange={(e) => setSchForm({ ...schForm, label: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Arrival Time</label>
                <input
                  type="time"
                  required
                  value={schForm.arrivalTime}
                  onChange={(e) => setSchForm({ ...schForm, arrivalTime: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Expected Start</label>
                <input
                  type="time"
                  required
                  value={schForm.expectedStartTime}
                  onChange={(e) => setSchForm({ ...schForm, expectedStartTime: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">End Time</label>
                <input
                  type="time"
                  required
                  value={schForm.sessionEndTime}
                  onChange={(e) => setSchForm({ ...schForm, sessionEndTime: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Max Pts</label>
                  <input
                    type="number"
                    min={1}
                    value={schForm.maxPatients}
                    onChange={(e) => setSchForm({ ...schForm, maxPatients: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Avg Min</label>
                  <input
                    type="number"
                    min={1}
                    value={schForm.avgConsultationMins}
                    onChange={(e) => setSchForm({ ...schForm, avgConsultationMins: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowScheduleForm(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Schedule'}
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Day</th>
                <th className="px-4 py-3">Doctor &amp; Branch</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Capacity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {schedules.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{DAYS[s.dayOfWeek]}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{s.doctor?.fullName}</div>
                    <div className="text-slate-500">
                      {s.label} · {s.branch?.name}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700">
                    {s.expectedStartTime} - {s.sessionEndTime}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {s.maxPatients} pts ({s.avgConsultationMins}m)
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSchedule(s)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        s.isActive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {s.isActive ? 'ACTIVE' : 'PAUSED'}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => deleteSchedule(s.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </td>
                </tr>
              ))}
              {schedules.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No recurring schedule templates yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
