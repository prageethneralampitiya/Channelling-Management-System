'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { io, Socket } from 'socket.io-client';
import {
  QrCode,
  Camera,
  UserPlus,
  CheckCircle2,
  Tv,
  LogOut,
  CalendarCheck,
  Clock,
  Plus,
  PauseCircle,
  PlayCircle,
  XCircle,
  Printer,
  Receipt,
  Banknote,
  Users,
  Search,
  ArrowUp,
  RotateCcw,
  UserX,
  Ban,
  Trash2,
  Pencil,
} from 'lucide-react';
import { apiFetch, getStoredUser, logoutSession, WS_BASE } from '@/lib/api';
import { ThermalReceiptModal, ReceiptPayload } from '@/components/ThermalReceiptModal';
import { ReceptionStockWidget } from '@/components/ReceptionStockWidget';
import { PatientDirectoryModal } from '@/components/PatientDirectoryModal';
import { QrCameraScannerModal } from '@/components/QrCameraScannerModal';
import { AuthGuard } from '@/components/AuthGuard';

const RECEPTION_ALLOWED_ROLES = ['CLINIC_OWNER', 'RECEPTIONIST'];

function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ReceptionPortalContent() {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [queueData, setQueueData] = useState<any>(null);
  const socketRef = useRef<Socket | null>(null);
  const selectedSessionRef = useRef<string>('');

  const [qrInput, setQrInput] = useState('');
  const [patientName, setPatientName] = useState('');
  const [patientMobile, setPatientMobile] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const [patientLookup, setPatientLookup] = useState('');
  const [patientMatches, setPatientMatches] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);
  const [showDirectory, setShowDirectory] = useState(false);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [bookingSource, setBookingSource] = useState<'WALK_IN' | 'RECEPTION'>('WALK_IN');
  const [markPaid, setMarkPaid] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [collectingId, setCollectingId] = useState<string | null>(null);
  const [collectMethod, setCollectMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [lastAppointmentId, setLastAppointmentId] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<ReceiptPayload | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);

  // Quick session activation defaults
  const [sessionLabel, setSessionLabel] = useState('Evening Session');
  const [startTime, setStartTime] = useState('17:00');
  const [endTime, setEndTime] = useState('20:00');
  const [maxPatients, setMaxPatients] = useState('30');
  const [sessionPaymentPolicy, setSessionPaymentPolicy] = useState<
    'PAY_AT_RECEPTION' | 'DEPOSIT' | 'FULL_PAYMENT'
  >('PAY_AT_RECEPTION');
  const [activatingDoctorId, setActivatingDoctorId] = useState<string | null>(null);

  async function loadDashboard() {
    const [b, d, s] = await Promise.all([
      apiFetch<any[]>('/branches'),
      apiFetch<any[]>('/doctors'),
      apiFetch<any[]>(`/sessions?date=${todayIsoDate()}`),
    ]);
    setBranches(b);
    setDoctors(d);
    setSessions(s);
    if (s.length > 0 && (!selectedSessionId || !s.some((item) => item.id === selectedSessionId))) {
      setSelectedSessionId(s[0].id);
    }
  }

  async function loadQueue(sessionId: string) {
    if (!sessionId) {
      setQueueData(null);
      return;
    }
    const data = await apiFetch(`/queue/session/${sessionId}`);
    setQueueData(data);
  }

  useEffect(() => {
    setCurrentUser(getStoredUser());
    loadDashboard().catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    selectedSessionRef.current = selectedSessionId;
  }, [selectedSessionId]);

  useEffect(() => {
    const socket = io(WS_BASE, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (selectedSessionRef.current) {
        socket.emit('join-session', selectedSessionRef.current);
      }
    });

    socket.on('queue:updated', (payload: any) => {
      if (!payload?.session?.id) return;
      if (payload.session.id === selectedSessionRef.current) {
        setQueueData(payload);
      }
      setSessions((prev) =>
        prev.map((s) =>
          s.id === payload.session.id
            ? {
                ...s,
                status: payload.session.status,
                delayMinutes: payload.session.delayMinutes,
                bookedCount: payload.session.bookedCount,
                actualArrivalTime: payload.session.actualArrivalTime ?? s.actualArrivalTime,
              }
            : s,
        ),
      );
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!patientLookup.trim() || selectedPatient) {
      setPatientMatches([]);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<any[]>(`/patients?q=${encodeURIComponent(patientLookup.trim())}`)
        .then(setPatientMatches)
        .catch(() => setPatientMatches([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [patientLookup, selectedPatient]);

  useEffect(() => {
    if (!selectedSessionId) return;
    loadQueue(selectedSessionId).catch((err) => setError(err.message));

    const socket = socketRef.current;
    if (socket) {
      socket.emit('join-session', selectedSessionId);
      return () => {
        socket.emit('leave-session', selectedSessionId);
      };
    }
  }, [selectedSessionId]);

  const activeSession = sessions.find((s) => s.id === selectedSessionId) || null;
  const [doctorTimes, setDoctorTimes] = useState<Record<string, { start: string; end: string }>>({});
  const [editingTime, setEditingTime] = useState(false);
  const [editStartTime, setEditStartTime] = useState('17:00');
  const [editEndTime, setEditEndTime] = useState('20:00');

  function getDocTime(doctorId: string) {
    return doctorTimes[doctorId] || { start: startTime, end: endTime };
  }

  function setDocTime(doctorId: string, field: 'start' | 'end', value: string) {
    setDoctorTimes((prev) => ({
      ...prev,
      [doctorId]: {
        ...(prev[doctorId] || { start: startTime, end: endTime }),
        [field]: value,
      },
    }));
  }

  function applyTimePreset(label: string, start: string, end: string) {
    setSessionLabel(label);
    setStartTime(start);
    setEndTime(end);
  }

  function toTimeInputValue(isoString?: string) {
    if (!isoString) return '17:00';
    const dt = new Date(isoString);
    return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  }

  async function activateDoctorSession(doctor: any) {
    const branchId = doctor.branches?.[0]?.branch?.id || branches[0]?.id;
    if (!branchId) {
      setError('No clinic branch found. Please add a branch in the Owner Portal first.');
      return;
    }

    const docTime = getDocTime(doctor.id);
    setActivatingDoctorId(doctor.id);
    setError('');
    setMessage('');
    try {
      const dateStr = todayIsoDate();
      const arrivalIso = new Date(`${dateStr}T${docTime.start}:00`).toISOString();
      const expectedIso = new Date(`${dateStr}T${docTime.start}:00`).toISOString();
      const endIso = new Date(`${dateStr}T${docTime.end}:00`).toISOString();

      const created = await apiFetch('/sessions', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          doctorId: doctor.id,
          label: sessionLabel,
          sessionDate: `${dateStr}T00:00:00.000Z`,
          arrivalTime: arrivalIso,
          expectedStartTime: expectedIso,
          sessionEndTime: endIso,
          avgConsultationMins: doctor.avgConsultationMins || 5,
          maxPatients: Number(maxPatients) || 30,
          onlinePaymentPolicy: sessionPaymentPolicy,
        }),
      });

      setMessage(
        `Activated ${doctor.fullName} (${sessionLabel}: ${docTime.start}–${docTime.end}) for today.`,
      );
      await loadDashboard();
      setSelectedSessionId(created.id);
    } catch (err: any) {
      setError(err.message || 'Failed to activate doctor session');
    } finally {
      setActivatingDoctorId(null);
    }
  }

  async function toggleDoctorCheckbox(doctor: any, existingSession?: any) {
    if (!existingSession) {
      await activateDoctorSession(doctor);
      return;
    }

    // Toggle between OPEN and CLOSED/PAUSED when unchecking/checking
    const nextStatus =
      existingSession.status === 'CLOSED' || existingSession.status === 'PAUSED'
        ? 'OPEN'
        : 'PAUSED';
    try {
      setError('');
      await apiFetch(`/sessions/${existingSession.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setMessage(`${doctor.fullName} session set to ${nextStatus}.`);
      await loadDashboard();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function updateActiveSession(patch: {
    status?: string;
    delayMinutes?: number;
    markArrived?: boolean;
    arrivalTime?: string;
    expectedStartTime?: string;
    sessionEndTime?: string;
  }) {
    if (!activeSession) return;
    try {
      setError('');
      await apiFetch(`/sessions/${activeSession.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setMessage(patch.markArrived ? 'Doctor marked as arrived.' : 'Session updated.');
      setEditingTime(false);
      await loadDashboard();
      await loadQueue(activeSession.id);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function saveActiveSessionTime(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    const dateStr = new Date(activeSession.sessionDate).toISOString().slice(0, 10);
    await updateActiveSession({
      arrivalTime: new Date(`${dateStr}T${editStartTime}:00`).toISOString(),
      expectedStartTime: new Date(`${dateStr}T${editStartTime}:00`).toISOString(),
      sessionEndTime: new Date(`${dateStr}T${editEndTime}:00`).toISOString(),
    });
  }

  async function deleteActiveSession() {
    if (!activeSession) return;
    if (
      !window.confirm(
        `Delete "${activeSession.doctor.fullName} — ${activeSession.label}"? This only succeeds if no patients have booked this session.`,
      )
    ) {
      return;
    }
    try {
      setError('');
      setMessage('');
      await apiFetch(`/sessions/${activeSession.id}`, { method: 'DELETE' });
      setMessage(`Deleted session "${activeSession.doctor.fullName} — ${activeSession.label}".`);
      setSelectedSessionId('');
      setQueueData(null);
      await loadDashboard();
    } catch (err: any) {
      setError(err.message || 'Failed to delete session');
    }
  }

  async function performQrCheckIn(token: string) {
    const trimmed = token.trim();
    if (!trimmed) return;
    try {
      setError('');
      const res = await apiFetch('/queue/checkin-qr', {
        method: 'POST',
        body: JSON.stringify({ qrToken: trimmed }),
      });
      setMessage(
        `QR Checked In: Queue #${res.queueEntry.queueNumber} (${res.queueEntry.patient?.fullName ?? 'Patient'}) is now WAITING with priority.`,
      );
      setQrInput('');
      if (selectedSessionId) await loadQueue(selectedSessionId);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleQrCheckIn(e: React.FormEvent) {
    e.preventDefault();
    await performQrCheckIn(qrInput);
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSessionId) {
      setError('Please activate and select a doctor session first.');
      return;
    }
    try {
      setError('');
      const parsedDiscount = Math.max(0, Number(discountAmount) || 0);
      const res = await apiFetch('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSessionId,
          patientId: selectedPatient?.id || undefined,
          patientName: selectedPatient ? selectedPatient.fullName : patientName,
          patientMobile: selectedPatient ? selectedPatient.mobile : patientMobile,
          bookingSource,
          checkInImmediately: bookingSource === 'WALK_IN',
          paymentMethod: markPaid ? paymentMethod : undefined,
          markPaid,
          discountAmount: parsedDiscount > 0 ? parsedDiscount : undefined,
          notes: bookingNotes.trim() || undefined,
        }),
      });
      setMessage(
        `Registered! Queue #${res.queueNumber} (${res.queueStatus} · ${markPaid ? 'PAID' : 'UNPAID — Pay on Arrival'}) · Chit: ${res.channelChitNumber} · QR: ${res.qrToken}`,
      );
      setLastAppointmentId(res.appointmentId);
      setPatientName('');
      setPatientMobile('');
      setDiscountAmount('');
      setBookingNotes('');
      setSelectedPatient(null);
      setPatientLookup('');
      setPatientMatches([]);
      await loadQueue(selectedSessionId);
      await loadDashboard();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function openReceipt(appointmentId: string, type: 'CHANNELING_CHIT' | 'PAYMENT_RECEIPT') {
    setPrintingId(`${appointmentId}:${type}`);
    setError('');
    try {
      const payload = await apiFetch<ReceiptPayload>('/receipts/issue', {
        method: 'POST',
        body: JSON.stringify({ appointmentId, type }),
      });
      setActiveReceipt(payload);
    } catch (err: any) {
      setError(err.message || 'Failed to generate receipt');
    } finally {
      setPrintingId(null);
    }
  }

  async function manualCheckIn(queueEntryId: string) {
    setError('');
    try {
      await apiFetch(`/queue/${queueEntryId}/checkin`, { method: 'POST' });
      await loadQueue(selectedSessionId);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function queueAction(queueEntryId: string, action: 'recall' | 'no-show', label: string) {
    setError('');
    try {
      await apiFetch(`/queue/${queueEntryId}/${action}`, { method: 'POST' });
      setMessage(label);
      await loadQueue(selectedSessionId);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function reorderQueueEntry(queueEntryId: string, manualOrder: number | null, label: string) {
    setError('');
    try {
      await apiFetch(`/queue/${queueEntryId}/reorder`, {
        method: 'PATCH',
        body: JSON.stringify({ manualOrder }),
      });
      setMessage(label);
      await loadQueue(selectedSessionId);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function cancelAppointment(appointmentId: string, queueNumber: number) {
    const confirmed = window.confirm(`Cancel appointment for Queue #${queueNumber}?`);
    if (!confirmed) return;
    setError('');
    try {
      await apiFetch(`/appointments/${appointmentId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled at reception desk' }),
      });
      setMessage(`Appointment for Queue #${queueNumber} cancelled.`);
      await loadQueue(selectedSessionId);
      await loadDashboard();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleCollectPayment(appointmentId: string, queueNumber: number) {
    setCollectingId(appointmentId);
    setError('');
    try {
      await apiFetch('/payments', {
        method: 'POST',
        body: JSON.stringify({
          appointmentId,
          method: collectMethod,
        }),
      });
      setLastAppointmentId(appointmentId);
      setMessage(`Payment collected (${collectMethod}) for Queue #${queueNumber}. You can now print the Payment Receipt.`);
      await loadQueue(selectedSessionId);
    } catch (err: any) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setCollectingId(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Reception Desk</h1>
            <p className="text-xs text-slate-500">
              {currentUser
                ? `${currentUser.fullName} · Today's Doctors · QR Arrival Check-In · Live Queue`
                : 'Daily Doctor Activation · QR Check-In · Walk-In & Advance Channeling'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <button
              type="button"
              onClick={() => setShowDirectory(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-100"
            >
              <Users className="h-4 w-4" /> Patients
            </button>
            <Link href="/admin" className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-100">
              Admin Portal
            </Link>
            <Link
              href="/tv"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-100"
            >
              <Tv className="h-4 w-4" /> Waiting Room TV
            </Link>
            <Link href="/login" onClick={() => { void logoutSession(); }} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-white">
              <LogOut className="h-4 w-4" /> Logout
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
        <ReceptionStockWidget />
        {error && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
            {error}
          </div>
        )}
        {message && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-900">
            <span>{message}</span>
            {lastAppointmentId && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openReceipt(lastAppointmentId, 'CHANNELING_CHIT')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" /> Print 80mm Chit
                </button>
                <button
                  type="button"
                  onClick={() => openReceipt(lastAppointmentId, 'PAYMENT_RECEIPT')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <Receipt className="h-3.5 w-3.5" /> Payment Receipt
                </button>
              </div>
            )}
          </div>
        )}

        {/* Daily Doctor Activation Panel */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <CalendarCheck className="h-4 w-4 text-teal-600" /> Today&apos;s Doctors ({todayIsoDate()})
              </h2>
              <p className="text-xs text-slate-500">
                Check a doctor to activate their session for today, or add an extra session (e.g. Morning + Evening).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => applyTimePreset('Morning Session', '08:30', '11:30')}
                  className={`rounded-md px-2 py-1 font-semibold ${
                    sessionLabel === 'Morning Session' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Morning (8:30–11:30)
                </button>
                <button
                  type="button"
                  onClick={() => applyTimePreset('Afternoon Session', '13:30', '16:00')}
                  className={`rounded-md px-2 py-1 font-semibold ${
                    sessionLabel === 'Afternoon Session' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Afternoon (1:30–4:00)
                </button>
                <button
                  type="button"
                  onClick={() => applyTimePreset('Evening Session', '17:00', '20:00')}
                  className={`rounded-md px-2 py-1 font-semibold ${
                    sessionLabel === 'Evening Session' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Evening (5:00–8:00)
                </button>
              </div>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5"
                title="Default Session Start Time"
              />
              <span className="text-slate-400">to</span>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5"
                title="Default Session End Time"
              />
              <input
                type="number"
                min={1}
                value={maxPatients}
                onChange={(e) => setMaxPatients(e.target.value)}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1.5"
                title="Max Patients"
              />
              <span className="text-slate-500">max</span>
              <select
                value={sessionPaymentPolicy}
                onChange={(e) => setSessionPaymentPolicy(e.target.value as any)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-medium"
                title="Online Payment Policy"
              >
                <option value="PAY_AT_RECEPTION">Pay at Reception</option>
                <option value="DEPOSIT">Online Deposit</option>
                <option value="FULL_PAYMENT">Online Full Payment</option>
              </select>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {doctors.map((doc) => {
              const docSessions = sessions.filter((s) => s.doctorId === doc.id);
              const primarySession = docSessions[0];
              const isActiveToday =
                primarySession &&
                (primarySession.status === 'OPEN' || primarySession.status === 'IN_PROGRESS');
              const docTime = getDocTime(doc.id);

              return (
                <div
                  key={doc.id}
                  className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 transition ${
                    isActiveToday
                      ? 'border-teal-300 bg-teal-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex flex-1 cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={Boolean(isActiveToday)}
                        disabled={activatingDoctorId === doc.id}
                        onChange={() => toggleDoctorCheckbox(doc, primarySession)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 accent-teal-600"
                      />
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{doc.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {doc.specialties?.map((sp: any) => sp.specialty?.name).join(', ') || 'General'}
                        </div>
                        <div className="mt-1 text-xs">
                          {docSessions.length > 0 ? (
                            <span className="font-medium text-teal-700">
                              {docSessions.length} session(s) today · {primarySession.status}
                            </span>
                          ) : (
                            <span className="text-slate-400">Not active today</span>
                          )}
                        </div>
                      </div>
                    </label>
                    <button
                      type="button"
                      disabled={activatingDoctorId === doc.id}
                      onClick={() => activateDoctorSession(doc)}
                      title="Add session for this doctor with the time below"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      <Plus className="h-3.5 w-3.5" /> Session
                    </button>
                  </div>

                  {/* Per-doctor quick time selector */}
                  <div className="flex items-center gap-1.5 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600">
                    <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <input
                      type="time"
                      value={docTime.start}
                      onChange={(e) => setDocTime(doc.id, 'start', e.target.value)}
                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                      title={`${doc.fullName} start time`}
                    />
                    <span>to</span>
                    <input
                      type="time"
                      value={docTime.end}
                      onChange={(e) => setDocTime(doc.id, 'end', e.target.value)}
                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                      title={`${doc.fullName} end time`}
                    />
                  </div>
                </div>
              );
            })}
            {doctors.length === 0 && (
              <p className="text-sm text-slate-500">No doctors registered yet.</p>
            )}
          </div>
        </section>

        {/* Active Session Selector + QR Scanner Check-In */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Active Doctor Session
            </label>
            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
            >
              {sessions.length === 0 ? (
                <option value="">— Activate a doctor above to start —</option>
              ) : (
                sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.doctor.fullName} — {s.label} [{s.status}] ({s.bookedCount}/{s.maxPatients})
                  </option>
                ))
              )}
            </select>

            {activeSession && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                {activeSession.actualArrivalTime ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Arrived{' '}
                    {new Date(activeSession.actualArrivalTime).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => updateActiveSession({ markArrived: true })}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Mark Doctor Arrived
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updateActiveSession({ delayMinutes: (activeSession.delayMinutes || 0) + 15 })}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-100"
                >
                  <Clock className="h-3.5 w-3.5" /> +15m Delay ({activeSession.delayMinutes || 0}m)
                </button>
                {activeSession.status === 'PAUSED' ? (
                  <button
                    type="button"
                    onClick={() => updateActiveSession({ status: 'OPEN' })}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    <PlayCircle className="h-3.5 w-3.5" /> Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => updateActiveSession({ status: 'PAUSED' })}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-200"
                  >
                    <PauseCircle className="h-3.5 w-3.5" /> Pause
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditStartTime(toTimeInputValue(activeSession.expectedStartTime));
                    setEditEndTime(toTimeInputValue(activeSession.sessionEndTime));
                    setEditingTime((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit Time (
                  {new Date(activeSession.expectedStartTime).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  –
                  {new Date(activeSession.sessionEndTime).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  )
                </button>
                <button
                  type="button"
                  onClick={() => updateActiveSession({ status: 'CLOSED' })}
                  className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2.5 py-1 font-medium text-red-700 hover:bg-red-100"
                >
                  <XCircle className="h-3.5 w-3.5" /> Close Session
                </button>
                <button
                  type="button"
                  onClick={deleteActiveSession}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-100"
                  title="Delete session (only if 0 patients booked)"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Session
                </button>
              </div>
            )}

            {activeSession && editingTime && (
              <form
                onSubmit={saveActiveSessionTime}
                className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-teal-200 bg-teal-50/40 p-2.5 text-xs"
              >
                <span className="font-semibold text-teal-900">Set Time:</span>
                <input
                  type="time"
                  required
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1"
                />
                <span>to</span>
                <input
                  type="time"
                  required
                  value={editEndTime}
                  onChange={(e) => setEditEndTime(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1"
                />
                <button
                  type="submit"
                  className="rounded-md bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-700"
                >
                  Save Time
                </button>
                <button
                  type="button"
                  onClick={() => setEditingTime(false)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-700"
                >
                  Cancel
                </button>
              </form>
            )}
          </div>

          <form onSubmit={handleQrCheckIn} className="rounded-2xl border border-teal-200 bg-white p-5">
            <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-teal-700">
              <QrCode className="h-4 w-4" /> Scan Patient Booking QR Code on Arrival
            </label>
            <div className="mt-2 flex gap-2">
              <input
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Scan or enter QR token (e.g. QR-A1B2C3...)"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCameraScanner(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100"
                title="Scan QR with Webcam / Tablet Camera"
              >
                <Camera className="h-4 w-4" /> Camera
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Check In
              </button>
            </div>
          </form>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Quick Registration Form */}
          <form onSubmit={handleRegister} className="h-fit space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <UserPlus className="h-4 w-4 text-teal-600" /> New Walk-In / Channel Booking
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setBookingSource('WALK_IN');
                  setMarkPaid(true);
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  bookingSource === 'WALK_IN'
                    ? 'border-teal-600 bg-teal-50 text-teal-800'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                Walk-In (Arrived Now)
              </button>
              <button
                type="button"
                onClick={() => {
                  setBookingSource('RECEPTION');
                  setMarkPaid(false);
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  bookingSource === 'RECEPTION'
                    ? 'border-teal-600 bg-teal-50 text-teal-800'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                Advance Booking
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Payment Timing</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMarkPaid(false)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    !markPaid
                      ? 'border-amber-500 bg-amber-50 text-amber-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Pay on Arrival
                </button>
                <button
                  type="button"
                  onClick={() => setMarkPaid(true)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    markPaid
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Paid Now
                </button>
              </div>
              {markPaid && (
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
                >
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              )}
            </div>
            {/* Returning Patient Search */}
            <div className="relative">
              <label className="block text-xs font-medium text-slate-700">
                Search Returning Patient (optional)
              </label>
              {selectedPatient ? (
                <div className="mt-1 flex items-center justify-between rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-xs">
                  <div>
                    <div className="font-semibold text-teal-900">{selectedPatient.fullName}</div>
                    <div className="text-teal-700">
                      {selectedPatient.patientCode} · {selectedPatient.mobile}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPatient(null);
                      setPatientLookup('');
                    }}
                    className="rounded border border-teal-300 bg-white px-2 py-0.5 font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    Clear
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative mt-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      value={patientLookup}
                      onChange={(e) => setPatientLookup(e.target.value)}
                      placeholder="Type name, mobile, or PAT-..."
                      className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  {patientMatches.length > 0 && (
                    <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-sm">
                      {patientMatches.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSelectedPatient(p);
                            setPatientName(p.fullName);
                            setPatientMobile(p.mobile);
                            setPatientMatches([]);
                          }}
                          className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs last:border-b-0 hover:bg-teal-50"
                        >
                          <span className="font-semibold text-slate-900">{p.fullName}</span>
                          <span className="text-slate-500">
                            {p.patientCode} · {p.mobile}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {!selectedPatient && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Patient Full Name</label>
                  <input
                    required
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder="Patient name"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Mobile Number</label>
                  <input
                    required
                    value={patientMobile}
                    onChange={(e) => setPatientMobile(e.target.value)}
                    placeholder="07X XXX XXXX"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Discount (LKR)</label>
                <input
                  type="number"
                  min={0}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  placeholder="0"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Notes (optional)</label>
                <input
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="e.g. Senior discount"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={!selectedSessionId}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Register &amp; Allocate Queue #
            </button>
          </form>

          {/* Live Session Queue Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Live Session Queue ({queueData?.entries?.length ?? 0} patients)
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span>Collect via:</span>
                <select
                  value={collectMethod}
                  onChange={(e) => setCollectMethod(e.target.value as any)}
                  className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium"
                >
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">No.</th>
                    <th className="py-2 pr-3">Patient</th>
                    <th className="py-2 pr-3">Queue Status</th>
                    <th className="py-2 pr-3">Payment</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(queueData?.entries ?? []).map((entry: any) => {
                    const settledPayments = (entry.appointment.payments || []).filter(
                      (p: any) => p.status === 'PAID' || p.status === 'PARTIALLY_PAID',
                    );
                    const totalPaid = settledPayments.reduce(
                      (sum: number, p: any) => sum + Number(p.amount),
                      0,
                    );
                    const totalPayable = Number(entry.appointment.totalPayable);
                    const balanceDue = Math.max(0, totalPayable - totalPaid);
                    const latestMethod = settledPayments[0]?.method || 'CASH';
                    const refundedPayment = (entry.appointment.payments || []).find(
                      (p: any) => p.status === 'REFUNDED',
                    );
                    const isPaid = totalPaid > 0 && balanceDue <= 0;
                    const isPartial = totalPaid > 0 && balanceDue > 0;
                    const isRefunded = Boolean(refundedPayment) && totalPaid === 0;

                    return (
                      <tr key={entry.id}>
                        <td className="py-3 pr-3 font-bold text-slate-900">
                          <div>#{entry.queueNumber}</div>
                          {entry.manualOrder !== null && entry.status === 'WAITING' && (
                            <span className="mt-0.5 inline-block rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                              Priority #{entry.manualOrder}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-slate-900">{entry.patient.fullName}</div>
                          <div className="text-xs text-slate-500">
                            {entry.patient.mobile} · {entry.appointment.bookingSource}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {entry.appointment.qrToken}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              entry.status === 'WAITING'
                                ? 'bg-emerald-100 text-emerald-800'
                                : entry.status === 'BOOKED'
                                  ? 'bg-amber-100 text-amber-800'
                                  : entry.status === 'IN_CONSULTATION' || entry.status === 'CALLED'
                                    ? 'bg-blue-100 text-blue-800'
                                    : entry.status === 'CANCELLED' || entry.status === 'NO_SHOW'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {entry.status === 'BOOKED' ? 'BOOKED (Not Arrived)' : entry.status}
                          </span>
                        </td>
                        <td className="py-3 pr-3">
                          {isPaid ? (
                            <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                              PAID ({latestMethod})
                            </span>
                          ) : isPartial ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                                DEPOSIT PAID · LKR {totalPaid.toLocaleString()}
                              </span>
                              <div className="text-[11px] font-semibold text-rose-700">
                                Bal: LKR {balanceDue.toLocaleString()}
                              </div>
                            </div>
                          ) : isRefunded ? (
                            <span className="inline-flex rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                              REFUNDED
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <span className="inline-flex rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                                UNPAID · LKR {totalPayable.toLocaleString()}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {entry.status === 'BOOKED' && (
                              <>
                                <button
                                  onClick={() => manualCheckIn(entry.id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Arrived
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    queueAction(
                                      entry.id,
                                      'no-show',
                                      `Queue #${entry.queueNumber} marked NO_SHOW.`,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                  title="Mark No-Show"
                                >
                                  <UserX className="h-3.5 w-3.5" /> No-Show
                                </button>
                              </>
                            )}
                            {entry.status === 'WAITING' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    reorderQueueEntry(
                                      entry.id,
                                      1,
                                      `Queue #${entry.queueNumber} moved to top priority.`,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                                  title="Move to top priority"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" /> Priority
                                </button>
                                {entry.manualOrder !== null && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      reorderQueueEntry(
                                        entry.id,
                                        null,
                                        `Queue #${entry.queueNumber} restored to normal order.`,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                    title="Reset queue order"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                            {entry.status === 'SKIPPED' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    queueAction(
                                      entry.id,
                                      'recall',
                                      `Recalled Queue #${entry.queueNumber}.`,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" /> Recall
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    queueAction(
                                      entry.id,
                                      'no-show',
                                      `Queue #${entry.queueNumber} marked NO_SHOW.`,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                >
                                  <UserX className="h-3.5 w-3.5" /> No-Show
                                </button>
                              </>
                            )}
                            {(entry.status === 'BOOKED' || entry.status === 'WAITING') && (
                              <button
                                type="button"
                                onClick={() =>
                                  cancelAppointment(entry.appointment.id, entry.queueNumber)
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                                title="Cancel Appointment"
                              >
                                <Ban className="h-3.5 w-3.5" /> Cancel
                              </button>
                            )}
                            {balanceDue > 0 && !isRefunded && entry.status !== 'CANCELLED' && (
                              <button
                                type="button"
                                disabled={collectingId === entry.appointment.id}
                                onClick={() =>
                                  handleCollectPayment(entry.appointment.id, entry.queueNumber)
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <Banknote className="h-3.5 w-3.5" />{' '}
                                {isPartial ? 'Collect Bal' : 'Collect'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={printingId === `${entry.appointment.id}:CHANNELING_CHIT`}
                              onClick={() => openReceipt(entry.appointment.id, 'CHANNELING_CHIT')}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              title="Print 80mm Channeling Chit with QR"
                            >
                              <Printer className="h-3.5 w-3.5" /> Chit
                            </button>
                            <button
                              type="button"
                              disabled={printingId === `${entry.appointment.id}:PAYMENT_RECEIPT`}
                              onClick={() => openReceipt(entry.appointment.id, 'PAYMENT_RECEIPT')}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              title="Print 80mm Payment Receipt"
                            >
                              <Receipt className="h-3.5 w-3.5" /> Receipt
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>

      <ThermalReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
      />
      <PatientDirectoryModal
        open={showDirectory}
        onClose={() => setShowDirectory(false)}
        onSelectForBooking={(patient) => {
          setSelectedPatient(patient);
          setPatientName(patient.fullName);
          setPatientMobile(patient.mobile);
          setMessage(`Selected returning patient ${patient.fullName} (${patient.patientCode}).`);
        }}
      />
      <QrCameraScannerModal
        open={showCameraScanner}
        onClose={() => setShowCameraScanner(false)}
        onDetected={(token) => {
          setShowCameraScanner(false);
          setQrInput(token);
          performQrCheckIn(token);
        }}
      />
    </div>
  );
}

export default function ReceptionPortalPage() {
  return (
    <AuthGuard allowedRoles={RECEPTION_ALLOWED_ROLES}>
      <ReceptionPortalContent />
    </AuthGuard>
  );
}
