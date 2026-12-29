'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Calendar, Clock, QrCode, Stethoscope, Tv, UserCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface PublicSession {
  id: string;
  label: string;
  sessionDate: string;
  expectedStartTime: string;
  maxPatients: number;
  bookedCount: number;
  status: string;
  branch: { id: string; name: string; code: string };
  doctor: {
    id: string;
    fullName: string;
    slmcNumber?: string;
    defaultDoctorFee: string;
    defaultClinicFee: string;
    avgConsultationMins: number;
    specialties: { specialty: { name: string } }[];
  };
}

export default function PatientBookingPortal() {
  const [sessions, setSessions] = useState<PublicSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSession, setSelectedSession] = useState<PublicSession | null>(null);
  const [patientName, setPatientName] = useState('');
  const [patientMobile, setPatientMobile] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<any>(null);

  useEffect(() => {
    apiFetch<PublicSession[]>('/sessions/public')
      .then(setSessions)
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }, []);

  async function handleBook(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSession) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch('/appointments/public/book', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSession.id,
          patientName,
          patientMobile,
        }),
      });
      setConfirmation(res);
      setPatientName('');
      setPatientMobile('');
    } catch (err: any) {
      setError(err.message || 'Booking failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Lanka Care Medical Centre</h1>
              <p className="text-xs text-slate-500">Online Doctor Channeling &amp; Live Queue</p>
            </div>
          </div>
          <nav className="flex items-center gap-2 text-sm font-medium">
            <Link
              href="/tv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-slate-700 hover:bg-slate-100"
            >
              <Tv className="h-4 w-4" /> Waiting Room TV
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-white hover:bg-slate-800"
            >
              <UserCheck className="h-4 w-4" /> Staff / Doctor Portal
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <section className="mb-8 rounded-2xl bg-gradient-to-r from-teal-700 to-cyan-700 p-6 text-white shadow-sm">
          <h2 className="text-2xl font-bold">Book Your Doctor Appointment Online</h2>
          <p className="mt-1 max-w-2xl text-sm text-teal-50">
            Select a doctor session below to receive your simple queue number (1, 2, 3...) and QR
            arrival pass. Scan your QR code at reception when you arrive to join the active calling
            queue immediately.
          </p>
        </section>

        {confirmation && (
          <div className="mb-8 rounded-2xl border border-teal-200 bg-teal-50 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className="inline-block rounded-full bg-teal-600 px-3 py-1 text-xs font-semibold text-white">
                  Booking Confirmed
                </span>
                <h3 className="mt-2 text-xl font-bold text-slate-900">
                  Queue Number: #{confirmation.queueNumber}
                </h3>
                <p className="text-sm text-slate-700">
                  {confirmation.doctorName} · Patient: {confirmation.patientName}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Chit Ref: <span className="font-mono font-semibold">{confirmation.channelChitNumber}</span> ·
                  Total Payable: <span className="font-semibold">LKR {confirmation.totalPayable.toLocaleString()}</span>{' '}
                  (Doctor LKR {confirmation.doctorFee.toLocaleString()} + Clinic LKR{' '}
                  {confirmation.clinicServiceFee.toLocaleString()})
                </p>
              </div>
              <div className="rounded-xl border border-teal-300 bg-white p-4 text-center">
                <QrCode className="mx-auto h-12 w-12 text-teal-700" />
                <p className="mt-2 font-mono text-sm font-bold text-slate-900">
                  {confirmation.qrToken}
                </p>
                <p className="mt-1 text-xs text-slate-500">Show / scan at reception on arrival</p>
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h3 className="mb-4 text-base font-semibold text-slate-900">Available Doctor Sessions</h3>
            {loading ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Loading active sessions...
              </div>
            ) : sessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                No active sessions available right now. Start the API and seed the database to view
                sessions.
              </div>
            ) : (
              <div className="space-y-3">
                {sessions.map((s) => {
                  const total = Number(s.doctor.defaultDoctorFee) + Number(s.doctor.defaultClinicFee);
                  const remaining = Math.max(0, s.maxPatients - s.bookedCount);
                  const isSelected = selectedSession?.id === s.id;
                  return (
                    <div
                      key={s.id}
                      onClick={() => setSelectedSession(s)}
                      className={`cursor-pointer rounded-xl border p-4 transition ${
                        isSelected
                          ? 'border-teal-600 bg-teal-50/40 ring-2 ring-teal-500/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="font-semibold text-slate-900">{s.doctor.fullName}</h4>
                          <p className="text-xs text-slate-500">
                            {s.doctor.specialties.map((sp) => sp.specialty.name).join(', ') || 'General'} ·{' '}
                            {s.branch.name}
                          </p>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-bold text-slate-900">
                            LKR {total.toLocaleString()}
                          </div>
                          <div className="text-xs text-slate-500">
                            Dr {Number(s.doctor.defaultDoctorFee).toLocaleString()} + Clinic{' '}
                            {Number(s.doctor.defaultClinicFee).toLocaleString()}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {new Date(s.sessionDate).toLocaleDateString()} ({s.label})
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          Starts {new Date(s.expectedStartTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                          {remaining} / {s.maxPatients} slots left
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <div className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-semibold text-slate-900">Complete Online Booking</h3>
              {!selectedSession ? (
                <p className="mt-2 text-sm text-slate-500">
                  Select a doctor session from the left to enter patient details and get your queue
                  number.
                </p>
              ) : (
                <form onSubmit={handleBook} className="mt-4 space-y-4">
                  <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                    <div className="font-semibold text-slate-900">{selectedSession.doctor.fullName}</div>
                    <div>
                      {selectedSession.label} · {selectedSession.branch.name}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Patient Full Name</label>
                    <input
                      required
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      placeholder="e.g. Kamal Perera"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Mobile Number</label>
                    <input
                      required
                      value={patientMobile}
                      onChange={(e) => setPatientMobile(e.target.value)}
                      placeholder="077 123 4567"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  {error && <p className="text-xs font-medium text-red-600">{error}</p>}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    {submitting ? 'Reserving Slot...' : 'Confirm & Get Queue Number'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

