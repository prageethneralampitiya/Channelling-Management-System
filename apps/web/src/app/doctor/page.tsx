'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { io, Socket } from 'socket.io-client';
import {
  Activity,
  BarChart3,
  BellRing,
  Calendar,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  History,
  LogOut,
  PauseCircle,
  Pill,
  Play,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SkipForward,
  Stethoscope,
  Trash2,
  TrendingUp,
  Users,
  UserX,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiFetch, getStoredUser, logoutSession, WS_BASE } from '@/lib/api';
import { AuthGuard } from '@/components/AuthGuard';

const DOCTOR_ALLOWED_ROLES = ['DOCTOR', 'CLINIC_OWNER'];

type DoctorTab = 'queue' | 'income' | 'averages' | 'patients';

interface DoctorAnalyticsResponse {
  doctor: {
    id: string;
    fullName: string;
    slmcNumber: string | null;
    defaultDoctorFee: number;
    avgConsultationMins: number;
    settlementFrequency: string;
    specialties: string[];
    currency: string;
  };
  range: { from: string; to: string };
  summary: {
    todayIncome: number;
    weekIncome: number;
    monthIncome: number;
    rangeIncome: number;
    allTimeIncome: number;
    pendingIncome: number;
    refundedAmount: number;
    refundedCount: number;
    settledTotal: number;
    unsettledBalance: number;
    paymentMethodBreakdown: Record<string, number>;
  };
  averages: {
    avgConsultationMins: number;
    avgPatientsPerSession: number;
    avgIncomePerSession: number;
    avgIncomePerPatient: number;
    totalSessions: number;
    totalBooked: number;
    totalPaid: number;
    totalCompleted: number;
    totalSkippedOrNoShow: number;
    completionRatePct: number;
    uniquePatients: number;
    repeatPatientsCount: number;
    repeatPatientRatePct: number;
  };
  sessionsBreakdown: Array<{
    id: string;
    sessionDate: string;
    label: string;
    branchName: string;
    status: string;
    bookedCount: number;
    paidCount: number;
    completedCount: number;
    refundedCount: number;
    doctorIncome: number;
    avgConsultMins: number | null;
  }>;
  settlements: Array<{
    id: string;
    periodStart: string;
    periodEnd: string;
    grossAmount: number;
    deductions: number;
    netPayable: number;
    paidAt: string | null;
    reference: string | null;
    notes: string | null;
  }>;
  patients: Array<{
    patientId: string;
    patientCode: string;
    fullName: string;
    mobile: string;
    gender: string | null;
    visitCount: number;
    completedVisits: number;
    totalPaidDoctorFee: number;
    lastVisitDate: string;
    visits: Array<{
      appointmentId: string;
      date: string;
      sessionLabel: string;
      branchName: string;
      queueNumber: number | null;
      queueStatus: string;
      paymentStatus: string;
      paymentMethod: string | null;
      doctorFee: number;
      durationMins: number | null;
      notes: string | null;
      prescriptions: Array<{
        id: string;
        createdAt: string;
        notes: string | null;
        items: Array<{
          id: string;
          medicineName: string;
          dosage: string | null;
          frequency: string | null;
          quantityPrescribed: number;
        }>;
      }>;
    }>;
  }>;
}

interface PatientVisitHistory {
  totalVisits: number;
  visits: Array<{
    appointmentId: string;
    date: string;
    sessionLabel: string;
    branchName: string;
    queueNumber: number | null;
    queueStatus: string;
    durationMins: number | null;
    notes: string | null;
    prescriptions: Array<{
      id: string;
      createdAt: string;
      notes: string | null;
      items: Array<{
        id: string;
        medicineName: string;
        dosage: string | null;
        frequency: string | null;
        quantityPrescribed: number;
      }>;
    }>;
  }>;
}

function compareWaitingPriority(
  a: { manualOrder?: number | null; queueNumber: number },
  b: { manualOrder?: number | null; queueNumber: number },
): number {
  const aOrder = a.manualOrder ?? null;
  const bOrder = b.manualOrder ?? null;
  if (aOrder !== null && bOrder !== null) {
    if (aOrder !== bOrder) return aOrder - bOrder;
  } else if (aOrder !== null) {
    return -1;
  } else if (bOrder !== null) {
    return 1;
  }
  return a.queueNumber - b.queueNumber;
}

function formatMoney(amount: number, currency = 'LKR') {
  return `${currency} ${Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function formatDateInput(d: Date) {
  return d.toISOString().slice(0, 10);
}

function DoctorPortalContent() {
  const [user, setUser] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<DoctorTab>('queue');

  // Queue state
  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [queueData, setQueueData] = useState<any>(null);
  const [notice, setNotice] = useState('');

  // Prescription state
  const [rxEnabled, setRxEnabled] = useState(false);
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [showRxForm, setShowRxForm] = useState(false);
  const [rxNotes, setRxNotes] = useState('');
  const [rxLines, setRxLines] = useState<
    {
      inventoryItemId: string;
      medicineName: string;
      dosage: string;
      frequency: string;
      quantityPrescribed: number;
    }[]
  >([]);
  const [sendingRx, setSendingRx] = useState(false);

  // Active patient quick history (for live consultation)
  const [activePatientHistory, setActivePatientHistory] = useState<PatientVisitHistory | null>(
    null,
  );

  // Doctor analytics & patient history state (strictly scoped to this doctor)
  const [analytics, setAnalytics] = useState<DoctorAnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return formatDateInput(d);
  });
  const [toDate, setToDate] = useState(() => formatDateInput(new Date()));
  const [patientSearch, setPatientSearch] = useState('');
  const [expandedPatientId, setExpandedPatientId] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const sessionIdRef = useRef<string>('');

  const isAdminOrOwner = Boolean(
    user?.roles?.some((r: string) => r === 'SUPER_ADMIN' || r === 'CLINIC_OWNER'),
  );

  async function loadSessions() {
    const list = await apiFetch<any[]>('/sessions');
    setSessions(list);
    if (
      list.length > 0 &&
      (!sessionIdRef.current || !list.some((s) => s.id === sessionIdRef.current))
    ) {
      setSessionId(list[0].id);
    }
  }

  async function loadQueue(id: string) {
    if (!id) return;
    const data = await apiFetch(`/queue/session/${id}`);
    setQueueData(data);
  }

  async function loadAnalytics(from = fromDate, to = toDate, docId?: string) {
    setAnalyticsLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (docId) qs.set('doctorId', docId);
      const data = await apiFetch<DoctorAnalyticsResponse>(`/doctors/me/analytics?${qs.toString()}`);
      setAnalytics(data);
    } catch (err: any) {
      setNotice(err.message || 'Failed to load doctor analytics');
    } finally {
      setAnalyticsLoading(false);
    }
  }

  useEffect(() => {
    setUser(getStoredUser());
    loadSessions().catch((err) => setNotice(err.message));
    loadAnalytics().catch(() => {});
    apiFetch('/inventory/entitlements')
      .then(async (ent) => {
        if (ent?.inventoryEnabled && ent?.pharmacyEnabled) {
          setRxEnabled(true);
          const list = await apiFetch<any[]>('/inventory/items').catch(() => []);
          setInventoryItems(list);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('cms_token') : null;
    const socket = io(WS_BASE, {
      transports: ['websocket', 'polling'],
      ...(token ? { auth: { token } } : {}),
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (sessionIdRef.current) {
        socket.emit('join-session', sessionIdRef.current);
      }
    });

    socket.on('queue:updated', (payload: any) => {
      if (!payload?.session?.id) return;
      if (payload.session.id === sessionIdRef.current) {
        setQueueData(payload);
      }
      setSessions((prev) =>
        prev.map((s) =>
          s.id === payload.session.id
            ? {
                ...s,
                status: payload.session.status,
                delayMinutes: payload.session.delayMinutes,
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
    if (!sessionId) return;
    loadQueue(sessionId).catch((err) => setNotice(err.message));

    const socket = socketRef.current;
    if (socket) {
      socket.emit('join-session', sessionId);
      return () => {
        socket.emit('leave-session', sessionId);
      };
    }
  }, [sessionId]);

  const activeSession =
    queueData?.session || sessions.find((s) => s.id === sessionId) || null;
  const entries: any[] = queueData?.entries ?? [];
  const activeEntry =
    entries.find((e) => e.status === 'IN_CONSULTATION') ??
    entries.find((e) => e.status === 'CALLED') ??
    null;
  const waitingList = entries
    .filter((e) => e.status === 'WAITING')
    .sort(compareWaitingPriority);
  const skippedList = entries.filter((e) => e.status === 'SKIPPED');
  const notArrivedList = entries.filter((e) => e.status === 'BOOKED');
  const completedCount = entries.filter((e) => e.status === 'COMPLETED').length;

  // Load previous visits with THIS doctor whenever current patient changes
  useEffect(() => {
    const pid = activeEntry?.patient?.id;
    if (!pid) {
      setActivePatientHistory(null);
      return;
    }
    const docIdParam =
      isAdminOrOwner && activeSession?.doctorId ? `?doctorId=${activeSession.doctorId}` : '';
    apiFetch<PatientVisitHistory>(`/doctors/me/patient/${pid}/history${docIdParam}`)
      .then((res) => setActivePatientHistory(res))
      .catch(() => setActivePatientHistory(null));
  }, [activeEntry?.patient?.id, activeSession?.doctorId, isAdminOrOwner]);

  // If owner/superadmin switches session to a different doctor, refresh analytics for that doctor
  useEffect(() => {
    if (isAdminOrOwner && activeSession?.doctorId && analytics?.doctor?.id !== activeSession.doctorId) {
      loadAnalytics(fromDate, toDate, activeSession.doctorId).catch(() => {});
    }
  }, [activeSession?.doctorId, isAdminOrOwner]);

  async function callNext() {
    if (!sessionId) return;
    try {
      setNotice('');
      await apiFetch(`/queue/session/${sessionId}/call-next`, { method: 'POST' });
      await loadQueue(sessionId);
    } catch (err: any) {
      setNotice(err.message);
    }
  }

  async function actionEntry(
    id: string,
    action: 'start' | 'complete' | 'skip' | 'recall' | 'no-show',
  ) {
    try {
      setNotice('');
      await apiFetch(`/queue/${id}/${action}`, { method: 'POST' });
      await loadQueue(sessionId);
      if (action === 'complete') {
        loadAnalytics(
          fromDate,
          toDate,
          isAdminOrOwner ? activeSession?.doctorId : undefined,
        ).catch(() => {});
      }
    } catch (err: any) {
      setNotice(err.message);
    }
  }

  async function updateSession(patch: {
    status?: string;
    delayMinutes?: number;
    markArrived?: boolean;
  }) {
    if (!sessionId) return;
    try {
      setNotice('');
      await apiFetch(`/sessions/${sessionId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await Promise.all([loadSessions(), loadQueue(sessionId)]);
    } catch (err: any) {
      setNotice(err.message);
    }
  }

  async function handleSendPrescription(e: React.FormEvent) {
    e.preventDefault();
    if (!activeEntry || !activeSession || rxLines.length === 0) return;
    setSendingRx(true);
    setNotice('');
    try {
      await apiFetch('/pharmacy/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeSession.branchId || activeSession.branch?.id,
          doctorId: activeSession.doctorId || activeSession.doctor?.id,
          patientId: activeEntry.patient.id,
          appointmentId: activeEntry.appointment?.id,
          notes: rxNotes || undefined,
          items: rxLines.map((l) => ({
            inventoryItemId: l.inventoryItemId || undefined,
            medicineName: l.medicineName,
            dosage: l.dosage || undefined,
            frequency: l.frequency || undefined,
            quantityPrescribed: Number(l.quantityPrescribed) || 1,
          })),
        }),
      });
      setNotice(`Prescription sent to Pharmacy for ${activeEntry.patient.fullName}.`);
      setShowRxForm(false);
      setRxNotes('');
      setRxLines([]);
    } catch (err: any) {
      setNotice(err.message || 'Failed to send prescription');
    } finally {
      setSendingRx(false);
    }
  }

  function applyDatePreset(preset: 'today' | '7d' | '30d' | 'month') {
    const today = new Date();
    let start = new Date(today);
    if (preset === '7d') start.setDate(today.getDate() - 6);
    else if (preset === '30d') start.setDate(today.getDate() - 29);
    else if (preset === 'month') start = new Date(today.getFullYear(), today.getMonth(), 1);
    const f = formatDateInput(start);
    const t = formatDateInput(today);
    setFromDate(f);
    setToDate(t);
    loadAnalytics(f, t, isAdminOrOwner ? activeSession?.doctorId : undefined);
  }

  const filteredPatients = useMemo(() => {
    const list = analytics?.patients ?? [];
    const q = patientSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        p.mobile.toLowerCase().includes(q) ||
        p.patientCode.toLowerCase().includes(q),
    );
  }, [analytics?.patients, patientSearch]);

  const currency = analytics?.doctor?.currency || 'LKR';

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:px-4 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white sm:h-10 sm:w-10">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-slate-900 sm:text-lg">
                {analytics?.doctor?.fullName || 'Doctor Console'}
              </h1>
              <p className="truncate text-[11px] text-slate-500 sm:text-xs">
                {analytics?.doctor?.specialties?.length
                  ? `${analytics.doctor.specialties.join(' · ')} · `
                  : ''}
                Personal Queue, Income &amp; History
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 text-sm sm:gap-2">
            {analytics && (
              <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] sm:text-xs">
                <Wallet className="h-3.5 w-3.5 text-emerald-700" />
                <span className="hidden text-emerald-800 sm:inline">Today&apos;s Fee:</span>
                <span className="font-bold text-emerald-950">
                  {formatMoney(analytics.summary.todayIncome, currency)}
                </span>
              </div>
            )}
            {isAdminOrOwner && (
              <Link
                href="/admin"
                className="hidden rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-100 sm:inline-block"
              >
                Admin Portal
              </Link>
            )}
            <Link
              href="/login"
              onClick={() => {
                void logoutSession();
              }}
              aria-label="Logout"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-xs text-white hover:bg-slate-800 sm:px-3 sm:py-1.5 sm:text-sm"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </Link>
          </div>
        </div>

        {/* Desktop / Tablet Top Tabs */}
        <div className="mx-auto hidden max-w-6xl px-4 sm:block">
          <nav className="-mb-px flex gap-1 overflow-x-auto no-scrollbar">
            {[
              { id: 'queue' as const, label: 'Live Queue', icon: Activity },
              { id: 'income' as const, label: 'My Income & Money', icon: Wallet },
              { id: 'averages' as const, label: 'Averages & Stats', icon: BarChart3 },
              {
                id: 'patients' as const,
                label: `Patient History${analytics ? ` (${analytics.patients.length})` : ''}`,
                icon: History,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                    active
                      ? 'border-teal-600 text-teal-700'
                      : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Mobile Bottom App Navigation Bar */}
      <nav
        aria-label="Doctor Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur pb-safe sm:hidden"
      >
        <div className="grid grid-cols-4 items-stretch px-1 pt-1">
          {[
            { id: 'queue' as const, label: 'Queue', icon: Activity },
            { id: 'income' as const, label: 'Income', icon: Wallet },
            { id: 'averages' as const, label: 'Stats', icon: BarChart3 },
            { id: 'patients' as const, label: 'Patients', icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                  active ? 'text-teal-700' : 'text-slate-500 active:bg-slate-100'
                }`}
              >
                <div
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                    active ? 'bg-teal-100 text-teal-700' : ''
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl space-y-5 px-3 py-4 pb-24 sm:space-y-6 sm:px-4 sm:py-6 sm:pb-8">
        {notice && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {notice}
          </div>
        )}

        {/* ================================================================
            TAB 1: LIVE QUEUE & CONSULTATION CONTROL
           ================================================================ */}
        {activeTab === 'queue' && (
          <>
            {/* Session Switcher & Controls */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-[260px] flex-1">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Active Session
                  </label>
                  <select
                    value={sessionId}
                    onChange={(e) => setSessionId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
                  >
                    {sessions.length === 0 ? (
                      <option value="">No sessions scheduled</option>
                    ) : (
                      sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.doctor?.fullName ? `${s.doctor.fullName} — ` : ''}
                          {s.label} ({new Date(s.sessionDate).toLocaleDateString()}) [{s.status}]
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {activeSession && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {activeSession.actualArrivalTime ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Arrived{' '}
                        {new Date(activeSession.actualArrivalTime).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateSession({ markArrived: true })}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Mark Arrived
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        updateSession({ delayMinutes: (activeSession.delayMinutes || 0) + 15 })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Clock className="h-3.5 w-3.5" /> +15m Delay ({activeSession.delayMinutes || 0}
                      m)
                    </button>
                    {activeSession.status === 'PAUSED' ? (
                      <button
                        type="button"
                        onClick={() => updateSession({ status: 'OPEN' })}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <PlayCircle className="h-3.5 w-3.5" /> Resume
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateSession({ status: 'PAUSED' })}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-200"
                      >
                        <PauseCircle className="h-3.5 w-3.5" /> Pause
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Close this session now?')) {
                          updateSession({ status: 'CLOSED' });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Close
                    </button>
                  </div>
                )}
              </div>
            </section>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Arrived &amp; Waiting</div>
                <div className="mt-1 text-2xl font-bold text-emerald-700">{waitingList.length}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Booked (Not Arrived Yet)</div>
                <div className="mt-1 text-2xl font-bold text-amber-600">
                  {notArrivedList.length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Completed Today</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{completedCount}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Avg Consultation</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {queueData?.session?.rollingAvgMins ??
                    queueData?.session?.avgConsultationMins ??
                    5}{' '}
                  min
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="text-base font-semibold text-slate-900">Current Patient</h2>
                  <button
                    onClick={callNext}
                    disabled={!sessionId}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 active:scale-[0.99] disabled:opacity-50 sm:w-auto sm:py-2.5"
                  >
                    <BellRing className="h-4 w-4" /> Call Next Arrived Patient
                  </button>
                </div>

                {activeEntry ? (
                  <div className="mt-6 rounded-2xl border border-teal-200 bg-teal-50/50 p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                          {activeEntry.status}
                        </div>
                        <div className="mt-1 text-5xl font-black text-slate-900">
                          #{activeEntry.queueNumber}
                        </div>
                        <div className="mt-2 text-lg font-semibold text-slate-800">
                          {activeEntry.patient.fullName}
                        </div>
                        <div className="text-sm text-slate-500">
                          {activeEntry.patient.patientCode}
                          {activeEntry.patient.mobile ? ` · ${activeEntry.patient.mobile}` : ''}
                        </div>
                      </div>
                      {activePatientHistory && (
                        <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
                          {activePatientHistory.totalVisits} visit
                          {activePatientHistory.totalVisits === 1 ? '' : 's'} with you
                        </span>
                      )}
                    </div>

                    <div className="mt-6 flex flex-wrap gap-3">
                      {activeEntry.status === 'CALLED' && (
                        <button
                          onClick={() => actionEntry(activeEntry.id, 'start')}
                          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                        >
                          <Play className="h-4 w-4" /> Start Consultation
                        </button>
                      )}
                      <button
                        onClick={() => actionEntry(activeEntry.id, 'complete')}
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle className="h-4 w-4" /> Complete Consultation
                      </button>
                      <button
                        onClick={() => actionEntry(activeEntry.id, 'skip')}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <SkipForward className="h-4 w-4" /> Skip Patient
                      </button>
                      {rxEnabled && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowRxForm((v) => !v);
                            if (rxLines.length === 0) {
                              const first = inventoryItems[0];
                              setRxLines([
                                {
                                  inventoryItemId: first?.id || '',
                                  medicineName: first
                                    ? `${first.name}${first.strength ? ` ${first.strength}` : ''}`
                                    : '',
                                  dosage: '1 tablet',
                                  frequency: 'TDS',
                                  quantityPrescribed: 10,
                                },
                              ]);
                            }
                          }}
                          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                        >
                          <Pill className="h-4 w-4" /> Write Prescription
                        </button>
                      )}
                    </div>

                    {/* Quick Previous Visits with THIS doctor */}
                    {activePatientHistory && activePatientHistory.visits.length > 1 && (
                      <div className="mt-5 rounded-xl border border-teal-200/80 bg-white p-3.5">
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                          <History className="h-3.5 w-3.5 text-teal-600" /> Previous Visits with You
                        </div>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                          {activePatientHistory.visits.slice(1, 6).map((v) => (
                            <div
                              key={v.appointmentId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5"
                            >
                              <div>
                                <span className="font-semibold text-slate-800">
                                  {new Date(v.date).toLocaleDateString()}
                                </span>{' '}
                                <span className="text-slate-500">· {v.sessionLabel}</span>
                                {v.notes && (
                                  <span className="ml-2 text-slate-600 italic">
                                    &ldquo;{v.notes}&rdquo;
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                                {v.prescriptions.length > 0 && (
                                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-700">
                                    {v.prescriptions.reduce((a, rx) => a + rx.items.length, 0)} meds
                                  </span>
                                )}
                                <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-medium text-slate-700">
                                  {v.queueStatus}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {showRxForm && (
                      <form
                        onSubmit={handleSendPrescription}
                        className="mt-5 space-y-3 rounded-xl border border-indigo-200 bg-white p-4"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wide text-indigo-800">
                            Send Prescription to Pharmacy
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRxLines((prev) => [
                                ...prev,
                                {
                                  inventoryItemId: inventoryItems[0]?.id || '',
                                  medicineName: inventoryItems[0]?.name || '',
                                  dosage: '1 tablet',
                                  frequency: 'TDS',
                                  quantityPrescribed: 10,
                                },
                              ])
                            }
                            className="inline-flex items-center gap-1 rounded border border-indigo-200 px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            <Plus className="h-3 w-3" /> Add Medicine
                          </button>
                        </div>
                        {rxLines.map((line, idx) => (
                          <div key={idx} className="grid gap-2 sm:grid-cols-12 items-center">
                            <select
                              value={line.inventoryItemId}
                              onChange={(e) => {
                                const chosen = inventoryItems.find((i) => i.id === e.target.value);
                                setRxLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx
                                      ? {
                                          ...l,
                                          inventoryItemId: e.target.value,
                                          medicineName: chosen
                                            ? `${chosen.name}${chosen.strength ? ` ${chosen.strength}` : ''}`
                                            : l.medicineName,
                                        }
                                      : l,
                                  ),
                                );
                              }}
                              className="sm:col-span-5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                            >
                              <option value="">Custom medicine name...</option>
                              {inventoryItems.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.name} {it.strength || ''} ({it.usableQty} left)
                                </option>
                              ))}
                            </select>
                            <input
                              required
                              value={line.medicineName}
                              onChange={(e) =>
                                setRxLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, medicineName: e.target.value } : l,
                                  ),
                                )
                              }
                              placeholder="Medicine name"
                              className="sm:col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                            />
                            <input
                              value={line.frequency}
                              onChange={(e) =>
                                setRxLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, frequency: e.target.value } : l,
                                  ),
                                )
                              }
                              placeholder="TDS / BD"
                              className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                            />
                            <input
                              required
                              type="number"
                              min={1}
                              value={line.quantityPrescribed}
                              onChange={(e) =>
                                setRxLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx
                                      ? { ...l, quantityPrescribed: Number(e.target.value) || 1 }
                                      : l,
                                  ),
                                )
                              }
                              className="sm:col-span-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setRxLines((prev) => prev.filter((_, i) => i !== idx))}
                              className="sm:col-span-1 flex justify-center text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <input
                          value={rxNotes}
                          onChange={(e) => setRxNotes(e.target.value)}
                          placeholder="Optional prescription notes..."
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={sendingRx}
                          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {sendingRx ? 'Sending...' : 'Send Prescription to Pharmacy'}
                        </button>
                      </form>
                    )}
                  </div>
                ) : (
                  <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
                    No patient currently called. Click &ldquo;Call Next Arrived Patient&rdquo; to
                    summon the next checked-in patient.
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <h2 className="mb-3 text-base font-semibold text-slate-900">
                    Arrived Queue (Priority Order)
                  </h2>
                  <div className="space-y-2">
                    {waitingList.map((w) => (
                      <div
                        key={w.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-emerald-900">#{w.queueNumber}</span>
                          {w.manualOrder !== null && (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                              Priority
                            </span>
                          )}
                          <span className="text-slate-700">{w.patient.fullName}</span>
                        </div>
                        {w.estimatedTime && (
                          <span className="text-[11px] text-emerald-700">
                            ~
                            {new Date(w.estimatedTime).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                    ))}
                    {waitingList.length === 0 && (
                      <p className="text-xs text-slate-500">No patients currently waiting.</p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <h2 className="mb-3 text-base font-semibold text-slate-900">
                    Skipped Patients ({skippedList.length})
                  </h2>
                  <div className="space-y-2">
                    {skippedList.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-amber-900">#{s.queueNumber}</span>{' '}
                          <span className="text-slate-700">{s.patient.fullName}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => actionEntry(s.id, 'recall')}
                            className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 font-semibold text-white hover:bg-blue-700"
                          >
                            <RotateCcw className="h-3 w-3" /> Recall
                          </button>
                          <button
                            type="button"
                            onClick={() => actionEntry(s.id, 'no-show')}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                            title="Mark No-Show"
                          >
                            <UserX className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {skippedList.length === 0 && (
                      <p className="text-xs text-slate-500">No skipped patients.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ================================================================
            DATE FILTER BAR (Shared by Income & Averages tabs)
           ================================================================ */}
        {(activeTab === 'income' || activeTab === 'averages') && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Calendar className="h-4 w-4 text-teal-600" />
              <span className="font-semibold text-slate-700">Period:</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <button
                type="button"
                onClick={() =>
                  loadAnalytics(
                    fromDate,
                    toDate,
                    isAdminOrOwner ? activeSession?.doctorId : undefined,
                  )
                }
                disabled={analyticsLoading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${analyticsLoading ? 'animate-spin' : ''}`} />
                Apply
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {[
                { id: 'today' as const, label: 'Today' },
                { id: '7d' as const, label: 'Last 7 Days' },
                { id: '30d' as const, label: 'Last 30 Days' },
                { id: 'month' as const, label: 'This Month' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyDatePreset(p.id)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ================================================================
            TAB 2: MY INCOME & MONEY HANDLING (Doctor's Own Fee Only)
           ================================================================ */}
        {activeTab === 'income' && analytics && (
          <div className="space-y-6">
            {/* Personal Income KPIs */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="text-xs font-medium text-emerald-800">Today&apos;s Doctor Fee</div>
                <div className="mt-1 text-2xl font-bold text-emerald-950">
                  {formatMoney(analytics.summary.todayIncome, currency)}
                </div>
                <div className="mt-1 text-[11px] text-emerald-700">Your consultation fee only</div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Last 7 Days Income</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {formatMoney(analytics.summary.weekIncome, currency)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">Paid appointments</div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">This Month&apos;s Income</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {formatMoney(analytics.summary.monthIncome, currency)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Selected period: {formatMoney(analytics.summary.rangeIncome, currency)}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">All-Time Doctor Earnings</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {formatMoney(analytics.summary.allTimeIncome, currency)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Default fee: {formatMoney(analytics.doctor.defaultDoctorFee, currency)} / patient
                </div>
              </div>
            </div>

            {/* Money Handling & Settlements Summary */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                <div className="text-xs text-amber-800">Unpaid / Pending Bookings</div>
                <div className="mt-1 text-xl font-bold text-amber-950">
                  {formatMoney(analytics.summary.pendingIncome, currency)}
                </div>
                <div className="mt-0.5 text-[11px] text-amber-700">In selected period</div>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
                <div className="text-xs text-rose-800">
                  Refunded ({analytics.summary.refundedCount})
                </div>
                <div className="mt-1 text-xl font-bold text-rose-950">
                  {formatMoney(analytics.summary.refundedAmount, currency)}
                </div>
                <div className="mt-0.5 text-[11px] text-rose-700">Deducted from paid total</div>
              </div>
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                <div className="text-xs text-teal-800">Settled / Paid to You</div>
                <div className="mt-1 text-xl font-bold text-teal-950">
                  {formatMoney(analytics.summary.settledTotal, currency)}
                </div>
                <div className="mt-0.5 text-[11px] text-teal-700">
                  Schedule: {analytics.doctor.settlementFrequency}
                </div>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
                <div className="text-xs text-indigo-800">Unsettled Balance (Due)</div>
                <div className="mt-1 text-xl font-bold text-indigo-950">
                  {formatMoney(analytics.summary.unsettledBalance, currency)}
                </div>
                <div className="mt-0.5 text-[11px] text-indigo-700">
                  All-time earned minus payouts
                </div>
              </div>
            </div>

            {/* Payment Method Breakdown */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
                <CreditCard className="h-4 w-4 text-teal-600" /> Payment Method Breakdown (Your Fee
                in Selected Period)
              </h2>
              <div className="grid gap-3 sm:grid-cols-4 text-xs">
                {[
                  { key: 'CASH', label: 'Cash' },
                  { key: 'CARD', label: 'Card' },
                  { key: 'BANK_TRANSFER', label: 'Bank Transfer' },
                  { key: 'ONLINE_GATEWAY', label: 'Online Payment' },
                ].map((m) => (
                  <div
                    key={m.key}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="text-slate-500">{m.label}</div>
                    <div className="mt-1 text-base font-bold text-slate-900">
                      {formatMoney(analytics.summary.paymentMethodBreakdown[m.key] || 0, currency)}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Session-by-Session Income Table */}
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="text-sm font-bold text-slate-900">
                  Session-by-Session Earnings ({analytics.sessionsBreakdown.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Only your own sessions and your doctor fee share are shown here.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Session</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Booked</th>
                      <th className="px-4 py-3 text-right">Paid</th>
                      <th className="px-4 py-3 text-right">Completed</th>
                      <th className="px-4 py-3 text-right">Refunded</th>
                      <th className="px-4 py-3 text-right">Avg Time</th>
                      <th className="px-4 py-3 text-right">Your Income</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.sessionsBreakdown.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap font-medium text-slate-900">
                          {new Date(s.sessionDate).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{s.label}</div>
                          {s.branchName && (
                            <div className="text-[11px] text-slate-400">{s.branchName}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {s.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">{s.bookedCount}</td>
                        <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                          {s.paidCount}
                        </td>
                        <td className="px-4 py-3 text-right">{s.completedCount}</td>
                        <td className="px-4 py-3 text-right text-rose-600">{s.refundedCount}</td>
                        <td className="px-4 py-3 text-right text-slate-500">
                          {s.avgConsultMins ? `${s.avgConsultMins}m` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900">
                          {formatMoney(s.doctorIncome, currency)}
                        </td>
                      </tr>
                    ))}
                    {analytics.sessionsBreakdown.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                          No sessions found in this date range.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Settlement / Payout History */}
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="text-sm font-bold text-slate-900">
                  Doctor Settlement / Payout History ({analytics.settlements.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Period</th>
                      <th className="px-4 py-3 text-right">Gross</th>
                      <th className="px-4 py-3 text-right">Deductions</th>
                      <th className="px-4 py-3 text-right">Net Payable</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Reference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.settlements.map((st) => (
                      <tr key={st.id}>
                        <td className="px-4 py-3 whitespace-nowrap font-medium text-slate-900">
                          {new Date(st.periodStart).toLocaleDateString()} –{' '}
                          {new Date(st.periodEnd).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {formatMoney(st.grossAmount, currency)}
                        </td>
                        <td className="px-4 py-3 text-right text-rose-600">
                          {formatMoney(st.deductions, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900">
                          {formatMoney(st.netPayable, currency)}
                        </td>
                        <td className="px-4 py-3">
                          {st.paidAt ? (
                            <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              PAID ({new Date(st.paidAt).toLocaleDateString()})
                            </span>
                          ) : (
                            <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              PENDING
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-500">{st.reference || st.notes || '—'}</td>
                      </tr>
                    ))}
                    {analytics.settlements.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                          No settlements recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* ================================================================
            TAB 3: AVERAGES & PERFORMANCE STATS (Doctor Only)
           ================================================================ */}
        {activeTab === 'averages' && analytics && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Avg Consultation Time</span>
                  <Clock className="h-4 w-4 text-teal-600" />
                </div>
                <div className="mt-2 text-3xl font-bold text-slate-900">
                  {analytics.averages.avgConsultationMins} <span className="text-base font-medium text-slate-500">min</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Configured target: {analytics.doctor.avgConsultationMins} min
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Avg Patients / Session</span>
                  <Users className="h-4 w-4 text-teal-600" />
                </div>
                <div className="mt-2 text-3xl font-bold text-slate-900">
                  {analytics.averages.avgPatientsPerSession}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Across {analytics.averages.totalSessions} session
                  {analytics.averages.totalSessions === 1 ? '' : 's'}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Avg Income / Session</span>
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-emerald-800">
                  {formatMoney(analytics.averages.avgIncomePerSession, currency)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Avg / patient: {formatMoney(analytics.averages.avgIncomePerPatient, currency)}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Repeat Patient Rate</span>
                  <History className="h-4 w-4 text-indigo-600" />
                </div>
                <div className="mt-2 text-3xl font-bold text-indigo-900">
                  {analytics.averages.repeatPatientRatePct}%
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {analytics.averages.repeatPatientsCount} of {analytics.averages.uniquePatients}{' '}
                  unique patients
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <h2 className="text-sm font-bold text-slate-900">
                  Patient Funnel &amp; Completion (Selected Period)
                </h2>
                {[
                  {
                    label: 'Total Booked',
                    value: analytics.averages.totalBooked,
                    pct: 100,
                    color: 'bg-slate-600',
                  },
                  {
                    label: 'Paid & Checked In',
                    value: analytics.averages.totalPaid,
                    pct:
                      analytics.averages.totalBooked > 0
                        ? Math.round(
                            (analytics.averages.totalPaid / analytics.averages.totalBooked) * 100,
                          )
                        : 0,
                    color: 'bg-teal-600',
                  },
                  {
                    label: 'Consultations Completed',
                    value: analytics.averages.totalCompleted,
                    pct: analytics.averages.completionRatePct,
                    color: 'bg-emerald-600',
                  },
                  {
                    label: 'Skipped / No-Show',
                    value: analytics.averages.totalSkippedOrNoShow,
                    pct:
                      analytics.averages.totalBooked > 0
                        ? Math.round(
                            (analytics.averages.totalSkippedOrNoShow /
                              analytics.averages.totalBooked) *
                              100,
                          )
                        : 0,
                    color: 'bg-amber-500',
                  },
                ].map((row) => (
                  <div key={row.label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-700">{row.label}</span>
                      <span className="font-bold text-slate-900">
                        {row.value} ({row.pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${row.color}`}
                        style={{ width: `${Math.min(100, row.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Recent Sessions Patient Volume
                </h2>
                {analytics.sessionsBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">No session data in this period.</p>
                ) : (
                  <div className="space-y-2.5">
                    {analytics.sessionsBreakdown.slice(0, 8).map((s) => {
                      const maxPaid = Math.max(
                        1,
                        ...analytics.sessionsBreakdown.map((x) => x.paidCount),
                      );
                      const pct = Math.round((s.paidCount / maxPaid) * 100);
                      return (
                        <div key={s.id} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-slate-700">
                              {new Date(s.sessionDate).toLocaleDateString()} · {s.label}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {s.paidCount} paid · {formatMoney(s.doctorIncome, currency)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-teal-600"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ================================================================
            TAB 4: PATIENT HISTORY (Strictly This Doctor's Patients)
           ================================================================ */}
        {activeTab === 'patients' && analytics && (
          <div className="space-y-4">
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Your Patient History ({filteredPatients.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Showing only patients who have consulted or booked with you. Click a patient to
                  view all visits and prescriptions.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  placeholder="Search name, mobile, or PAT code..."
                  className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
            </section>

            <div className="space-y-2.5">
              {filteredPatients.map((p) => {
                const isOpen = expandedPatientId === p.patientId;
                return (
                  <div
                    key={p.patientId}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedPatientId(isOpen ? null : p.patientId)}
                      className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{p.fullName}</span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                            {p.patientCode}
                          </span>
                          {p.visitCount > 1 && (
                            <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                              Repeat ({p.visitCount} visits)
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {p.mobile} · Last visit: {new Date(p.lastVisitDate).toLocaleDateString()}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs">
                        <div className="text-right">
                          <div className="text-slate-400">Completed</div>
                          <div className="font-bold text-slate-900">
                            {p.completedVisits} / {p.visitCount}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-slate-400">Your Fee Paid</div>
                          <div className="font-bold text-emerald-700">
                            {formatMoney(p.totalPaidDoctorFee, currency)}
                          </div>
                        </div>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4">
                        <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          Visit Timeline with You ({p.visits.length})
                        </div>
                        <div className="space-y-2.5">
                          {p.visits.map((v) => (
                            <div
                              key={v.appointmentId}
                              className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-slate-900">
                                    {new Date(v.date).toLocaleDateString()}
                                  </span>
                                  <span className="text-slate-600">{v.sessionLabel}</span>
                                  {v.queueNumber !== null && (
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                      Queue #{v.queueNumber}
                                    </span>
                                  )}
                                  {v.durationMins && (
                                    <span className="text-[11px] text-slate-500">
                                      ({v.durationMins} min)
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                      v.paymentStatus === 'PAID'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : v.paymentStatus === 'REFUNDED'
                                          ? 'bg-rose-100 text-rose-800'
                                          : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {v.paymentStatus}
                                    {v.paymentMethod ? ` · ${v.paymentMethod}` : ''} ·{' '}
                                    {formatMoney(v.doctorFee, currency)}
                                  </span>
                                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                    {v.queueStatus}
                                  </span>
                                </div>
                              </div>

                              {v.notes && (
                                <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700">
                                  <span className="font-semibold text-slate-500">Notes:</span>{' '}
                                  {v.notes}
                                </p>
                              )}

                              {v.prescriptions.length > 0 && (
                                <div className="mt-2 space-y-1">
                                  {v.prescriptions.map((rx) => (
                                    <div
                                      key={rx.id}
                                      className="rounded-lg border border-indigo-100 bg-indigo-50/50 px-3 py-2"
                                    >
                                      <div className="font-semibold text-indigo-900">
                                        Prescription (
                                        {new Date(rx.createdAt).toLocaleDateString()})
                                      </div>
                                      <ul className="mt-1 list-disc pl-4 text-slate-700">
                                        {rx.items.map((item) => (
                                          <li key={item.id}>
                                            <span className="font-medium">{item.medicineName}</span>
                                            {item.dosage ? ` — ${item.dosage}` : ''}
                                            {item.frequency ? ` (${item.frequency})` : ''} ×{' '}
                                            {item.quantityPrescribed}
                                          </li>
                                        ))}
                                      </ul>
                                      {rx.notes && (
                                        <div className="mt-1 text-[11px] italic text-indigo-800">
                                          {rx.notes}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredPatients.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                  No patients found matching your search.
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function DoctorPortalPage() {
  return (
    <AuthGuard allowedRoles={DOCTOR_ALLOWED_ROLES}>
      <DoctorPortalContent />
    </AuthGuard>
  );
}
