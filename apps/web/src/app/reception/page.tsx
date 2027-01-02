'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { io, Socket } from 'socket.io-client';
import {
  QrCode,
  Camera,
  UserPlus,
  CheckCircle2,
  Tv,
  LogOut,
  Clock,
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
  SlidersHorizontal,
  AlertTriangle,
  X,
  Check,
  Plus,
  CalendarCheck,
  Package,
  Bell,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, getStoredUser, logoutSession, WS_BASE } from '@/lib/api';
import {
  ThermalReceiptModal,
  ReceiptPayload,
  printReceiptDirect,
  printReceiptBatchAutoCut,
  checkPrintBridgeHealth,
} from '@/components/ThermalReceiptModal';
import { PatientDirectoryModal } from '@/components/PatientDirectoryModal';
import { QrCameraScannerModal } from '@/components/QrCameraScannerModal';
import { AuthGuard } from '@/components/AuthGuard';

interface MultiCopyPrintJob {
  receipt: ReceiptPayload;
  totalCopies: number;
  printedCopies: number;
  copyMode: 'AUTO_DELAY' | 'WAIT_CONFIRM';
  delaySeconds: number;
  secondsLeft: number;
  printingNext: boolean;
}

const RECEPTION_ALLOWED_ROLES = ['CLINIC_OWNER', 'RECEPTIONIST'];

type SlotKey = 'morning' | 'noon' | 'evening';

interface DefaultSlotTimes {
  morning: { start: string; end: string };
  noon: { start: string; end: string };
  evening: { start: string; end: string };
}

const DEFAULT_SLOT_STORAGE_KEY = 'cms_default_session_times';
const INSTANT_PRINT_STORAGE_KEY = 'cms_reception_instant_print';

const INITIAL_SLOT_TIMES: DefaultSlotTimes = {
  morning: { start: '08:30', end: '11:30' },
  noon: { start: '13:30', end: '16:00' },
  evening: { start: '17:00', end: '20:00' },
};

const SLOT_META: { key: SlotKey; shortLabel: string; apiLabel: string }[] = [
  { key: 'morning', shortLabel: 'Morning', apiLabel: 'Morning Session' },
  { key: 'noon', shortLabel: 'Noon', apiLabel: 'Afternoon Session' },
  { key: 'evening', shortLabel: 'Evening', apiLabel: 'Evening Session' },
];

function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatReadableToday() {
  return new Date().toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatShortTime(hhmm: string) {
  if (!hhmm || !hhmm.includes(':')) return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const suffix = h >= 12 ? 'p' : 'a';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, '0')}${suffix}`;
}

function formatIsoShortTime(iso?: string) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const h = dt.getHours();
  const m = dt.getMinutes();
  const suffix = h >= 12 ? 'p' : 'a';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, '0')}${suffix}`;
}

function formatSessionTimeRange(session: any) {
  if (!session) return '';
  return `${formatIsoShortTime(session.expectedStartTime)}–${formatIsoShortTime(session.sessionEndTime)}`;
}

function toTimeInputValue(isoString?: string) {
  if (!isoString) return '17:00';
  const dt = new Date(isoString);
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

function isEndAfterStart(start: string, end: string) {
  if (!start || !end) return false;
  return end > start;
}

function ReceptionPortalContent() {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [activeView, setActiveView] = useState<'desk' | 'doctors' | 'timetable'>('desk');
  const [selectedScheduleDate, setSelectedScheduleDate] = useState<string>(() => todayIsoDate());
  const [weeklySchedules, setWeeklySchedules] = useState<any[]>([]);
  const [selectedDow, setSelectedDow] = useState<number>(() => new Date().getDay());
  const [generatingWeek, setGeneratingWeek] = useState(false);
  const [branches, setBranches] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [queueData, setQueueData] = useState<any>(null);
  const [stockAlerts, setStockAlerts] = useState<any>(null);

  const socketRef = useRef<Socket | null>(null);
  const selectedSessionRef = useRef<string>('');

  // QR check-in
  const [qrInput, setQrInput] = useState('');
  const [showCameraScanner, setShowCameraScanner] = useState(false);

  // New Walk-In / Advance Booking form
  const [bookingSource, setBookingSource] = useState<'WALK_IN' | 'RECEPTION'>('WALK_IN');
  const [markPaid, setMarkPaid] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [patientLookup, setPatientLookup] = useState('');
  const [patientMatches, setPatientMatches] = useState<any[]>([]);
  const [searchingPatients, setSearchingPatients] = useState(false);
  const [searchDoneQuery, setSearchDoneQuery] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);
  const [patientName, setPatientName] = useState('');
  const [patientMobile, setPatientMobile] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const patientNameInputRef = useRef<HTMLInputElement | null>(null);
  const patientMobileInputRef = useRef<HTMLInputElement | null>(null);

  // Queue collection & modals
  const [collectMethod, setCollectMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [collectingId, setCollectingId] = useState<string | null>(null);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [showDirectory, setShowDirectory] = useState(false);
  const [lastAppointmentId, setLastAppointmentId] = useState<string | null>(null);
  const [lastAppointmentPaid, setLastAppointmentPaid] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<ReceiptPayload | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);

  // Status feedback
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Active session inline time editor
  const [editingTime, setEditingTime] = useState(false);
  const [editStartTime, setEditStartTime] = useState('17:00');
  const [editEndTime, setEditEndTime] = useState('20:00');

  // Inline max booking limit editor (works on both Reception Desk & 7-Day Doctors)
  const [editingMaxSessionId, setEditingMaxSessionId] = useState<string | null>(null);
  const [editMaxValue, setEditMaxValue] = useState('');
  const [savingMax, setSavingMax] = useState(false);

  // Mobile app workspace tab (only affects < lg screens; desktop shows all 3 columns)
  const [mobileDeskTab, setMobileDeskTab] = useState<'queue' | 'book' | 'stock'>('queue');

  // Online Appointment Notifications (under Low Stock)
  const [onlineNotifs, setOnlineNotifs] = useState<
    Array<{
      id: string;
      createdAt: string;
      sessionId: string;
      doctorName: string;
      sessionLabel: string;
      sessionDate: string;
      queueNumber: number | null;
      queueStatus: string;
      patientName: string;
      patientMobile: string;
      channelChitNumber: string;
      isPaid: boolean;
    }>
  >([]);
  const [seenNotifIds, setSeenNotifIds] = useState<string[]>([]);
  const [notifSoundEnabled, setNotifSoundEnabled] = useState(true);
  const knownNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitializedRef = useRef(false);

  // Today's Doctors view state
  const [doctorSearch, setDoctorSearch] = useState('');
  const [maxPatients, setMaxPatients] = useState('30');
  const [sessionPaymentPolicy, setSessionPaymentPolicy] = useState<
    'PAY_AT_RECEPTION' | 'DEPOSIT' | 'FULL_PAYMENT'
  >('PAY_AT_RECEPTION');
  const [defaultTimes, setDefaultTimes] = useState<DefaultSlotTimes>(INITIAL_SLOT_TIMES);
  const [draftDefaultTimes, setDraftDefaultTimes] = useState<DefaultSlotTimes>(INITIAL_SLOT_TIMES);
  const [showDefaultTimesEditor, setShowDefaultTimesEditor] = useState(false);
  const [defaultTimesError, setDefaultTimesError] = useState('');
  const [customTimes, setCustomTimes] = useState<Record<string, { start: string; end: string }>>({});
  const [customTimeErrors, setCustomTimeErrors] = useState<Record<string, string>>({});
  const [busySlotKey, setBusySlotKey] = useState<string | null>(null);
  const [instantPrint, setInstantPrint] = useState(true);
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [multiCopyJob, setMultiCopyJob] = useState<MultiCopyPrintJob | null>(null);
  const multiCopyTriggerRef = useRef<() => void>(() => {});
  const [showCancelSessionModal, setShowCancelSessionModal] = useState(false);
  const [rescheduledTimeInput, setRescheduledTimeInput] = useState('');
  const [cancellingSession, setCancellingSession] = useState(false);

  // Load persisted default session times & instant print preference from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(DEFAULT_SLOT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.morning?.start && parsed?.noon?.start && parsed?.evening?.start) {
          setDefaultTimes(parsed);
          setDraftDefaultTimes(parsed);
        }
      }
      const savedPrint = window.localStorage.getItem(INSTANT_PRINT_STORAGE_KEY);
      if (savedPrint === 'false') {
        setInstantPrint(false);
      }
    } catch {
      // ignore malformed localStorage
    }
  }, []);

  function toggleInstantPrint() {
    setInstantPrint((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(INSTANT_PRINT_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      setMessage(
        next
          ? 'Auto-Print ON — clicking Chit or Receipt prints immediately without preview.'
          : 'Auto-Print OFF — clicking Chit or Receipt will show the 80mm thermal preview.',
      );
      return next;
    });
  }

  async function loadStockAlerts() {
    try {
      const data = await apiFetch('/inventory/alerts');
      setStockAlerts(data);
    } catch {
      setStockAlerts(null);
    }
  }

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
    } else if (s.length === 0) {
      setSelectedSessionId('');
      setQueueData(null);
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
    loadStockAlerts();
    checkPrintBridgeHealth()
      .then((h) => setBridgeConnected(h.ok))
      .catch(() => setBridgeConnected(false));
  }, []);

  useEffect(() => {
    selectedSessionRef.current = selectedSessionId;
  }, [selectedSessionId]);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('cms_token') : null;
    const socket = io(WS_BASE, {
      transports: ['websocket', 'polling'],
      ...(token ? { auth: { token } } : {}),
    });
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
    const trimmed = patientLookup.trim();
    if (!trimmed || selectedPatient) {
      setPatientMatches([]);
      setSearchingPatients(false);
      setSearchDoneQuery('');
      return;
    }
    let cancelled = false;
    setSearchingPatients(true);
    const timer = setTimeout(() => {
      apiFetch<any[]>(`/patients?q=${encodeURIComponent(trimmed)}`)
        .then((res) => {
          if (cancelled) return;
          setPatientMatches(res);
          setSearchDoneQuery(trimmed);
        })
        .catch(() => {
          if (cancelled) return;
          setPatientMatches([]);
          setSearchDoneQuery(trimmed);
        })
        .finally(() => {
          if (!cancelled) setSearchingPatients(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [patientLookup, selectedPatient]);

  function isMobileLikeQuery(q: string) {
    const digits = q.replace(/\D/g, '');
    return /^[\d\s+\-()]+$/.test(q) && digits.length >= 3;
  }

  function promoteLookupToNewPatient(rawQuery: string) {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;
    setSelectedPatient(null);
    setPatientLookup('');
    setPatientMatches([]);
    setSearchDoneQuery('');
    if (isMobileLikeQuery(trimmed)) {
      setPatientMobile(trimmed);
      setPatientName('');
      requestAnimationFrame(() => {
        patientNameInputRef.current?.focus();
      });
    } else {
      setPatientName(trimmed);
      requestAnimationFrame(() => {
        patientMobileInputRef.current?.focus();
      });
    }
  }

  async function handlePatientSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const trimmed = patientLookup.trim();
    if (!trimmed) return;

    let matches = patientMatches;
    if (searchDoneQuery !== trimmed) {
      setSearchingPatients(true);
      try {
        matches = await apiFetch<any[]>(`/patients?q=${encodeURIComponent(trimmed)}`);
        setPatientMatches(matches);
        setSearchDoneQuery(trimmed);
      } catch {
        matches = [];
        setPatientMatches([]);
        setSearchDoneQuery(trimmed);
      } finally {
        setSearchingPatients(false);
      }
    }

    if (matches.length === 0) {
      promoteLookupToNewPatient(trimmed);
      return;
    }

    const normalizedDigits = trimmed.replace(/\D/g, '');
    const exactMobile =
      normalizedDigits.length >= 7
        ? matches.find((p) => (p.mobile || '').replace(/\D/g, '') === normalizedDigits)
        : null;
    const chosen = exactMobile || (matches.length === 1 ? matches[0] : null);
    if (chosen) {
      setSelectedPatient(chosen);
      setPatientName(chosen.fullName);
      setPatientMobile(chosen.mobile);
      setPatientMatches([]);
      setPatientLookup('');
      setSearchDoneQuery('');
    }
  }

  useEffect(() => {
    if (!selectedSessionId) return;
    setEditingTime(false);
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

  const activeDoctorCount = useMemo(() => {
    const ids = new Set(sessions.filter((s) => s.status !== 'CLOSED').map((s) => s.doctorId));
    return ids.size;
  }, [sessions]);

  const filteredDoctors = useMemo(() => {
    const q = doctorSearch.trim().toLowerCase();
    if (!q) return doctors;
    return doctors.filter((doc) => {
      const nameMatch = doc.fullName?.toLowerCase().includes(q);
      const specMatch = (doc.specialties || []).some((sp: any) =>
        sp.specialty?.name?.toLowerCase().includes(q),
      );
      return nameMatch || specMatch;
    });
  }, [doctors, doctorSearch]);

  const liveWaitingCount = useMemo(() => {
    const entries = queueData?.entries ?? [];
    return entries.filter((e: any) => e.status === 'WAITING' || e.status === 'BOOKED').length;
  }, [queueData]);

  const showStockSidebar = Boolean(
    stockAlerts?.inventoryEnabled && stockAlerts?.receptionStockViewEnabled,
  );

  function playNotifChime() {
    if (!notifSoundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(1175, now + 0.12);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    } catch {
      // ignore autoplay block
    }
  }

  async function loadOnlineNotifs() {
    try {
      const list = await apiFetch<typeof onlineNotifs>('/appointments/recent-online');
      if (!Array.isArray(list)) return;
      if (notifInitializedRef.current) {
        const hasBrandNew = list.some((item) => !knownNotifIdsRef.current.has(item.id));
        if (hasBrandNew) {
          playNotifChime();
        }
      } else {
        notifInitializedRef.current = true;
      }
      list.forEach((item) => knownNotifIdsRef.current.add(item.id));
      setOnlineNotifs(list);
    } catch {
      // ignore transient errors
    }
  }

  function markNotifSeen(id: string) {
    setSeenNotifIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev.slice(-100), id];
      try {
        window.localStorage.setItem('cms_seen_online_notifs_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  function markAllNotifsSeen() {
    const allIds = onlineNotifs.map((n) => n.id);
    setSeenNotifIds((prev) => {
      const merged = Array.from(new Set([...prev, ...allIds])).slice(-150);
      try {
        window.localStorage.setItem('cms_seen_online_notifs_v1', JSON.stringify(merged));
      } catch {
        // ignore
      }
      return merged;
    });
  }

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('cms_seen_online_notifs_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSeenNotifIds(parsed);
      }
    } catch {
      // ignore
    }
    loadOnlineNotifs();
    const timer = window.setInterval(() => {
      loadOnlineNotifs();
    }, 8000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unreadOnlineCount = useMemo(
    () => onlineNotifs.filter((n) => !seenNotifIds.includes(n.id)).length,
    [onlineNotifs, seenNotifIds],
  );

  // ---- 7-Day Week & Weekly Timetable helpers ----
  const DOW_LABELS = [
    { dow: 0, short: 'Sun', full: 'Sunday' },
    { dow: 1, short: 'Mon', full: 'Monday' },
    { dow: 2, short: 'Tue', full: 'Tuesday' },
    { dow: 3, short: 'Wed', full: 'Wednesday' },
    { dow: 4, short: 'Thu', full: 'Thursday' },
    { dow: 5, short: 'Fri', full: 'Friday' },
    { dow: 6, short: 'Sat', full: 'Saturday' },
  ];

  const next7Days = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const iso = `${y}-${m}-${day}`;
      const dow = d.getDay();
      const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dayNum = d.getDate();
      const monthShort = d.toLocaleDateString('en-US', { month: 'short' });
      return {
        iso,
        dow,
        weekday,
        dayNum,
        monthShort,
        isToday: i === 0,
        label: i === 0 ? `Today (${dayNum})` : `${weekday} ${dayNum}`,
      };
    });
  }, []);

  const getSessionIsoDate = (s: any) =>
    typeof s?.sessionDate === 'string'
      ? s.sessionDate.slice(0, 10)
      : new Date(s?.sessionDate).toISOString().slice(0, 10);

  const selectedDateSessions = useMemo(
    () => sessions.filter((s) => getSessionIsoDate(s) === selectedScheduleDate),
    [sessions, selectedScheduleDate],
  );

  const deskSessions = useMemo(() => {
    const todayIso = todayIsoDate();
    const todays = sessions.filter((s) => getSessionIsoDate(s) === todayIso);
    return todays.length > 0 ? todays : sessions;
  }, [sessions]);

  async function loadWeeklySchedules() {
    try {
      const list = await apiFetch<any[]>('/schedules');
      setWeeklySchedules(Array.isArray(list) ? list : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadWeeklySchedules();
  }, []);

  async function handleGenerateNext7Days() {
    setGeneratingWeek(true);
    setError('');
    setMessage('');
    try {
      const res = await apiFetch<{ createdCount: number; skippedCount: number }>(
        '/schedules/generate-week',
        {
          method: 'POST',
          body: JSON.stringify({ date: todayIsoDate(), days: 7 }),
        },
      );
      await loadDashboard();
      setMessage(
        res.createdCount > 0
          ? `Weekly timetable applied: created ${res.createdCount} session(s) across the next 7 days (${res.skippedCount} already scheduled).`
          : `All sessions for the next 7 days are already scheduled (${res.skippedCount} existing).`,
      );
    } catch (err: any) {
      setError(err.message || 'Failed to apply weekly timetable');
    } finally {
      setGeneratingWeek(false);
    }
  }

  async function toggleWeeklySlot(doctor: any, slotKey: SlotKey) {
    const meta = SLOT_META.find((s) => s.key === slotKey)!;
    const existing = weeklySchedules.find(
      (sch) =>
        sch.doctorId === doctor.id &&
        sch.dayOfWeek === selectedDow &&
        sch.label === meta.apiLabel,
    );
    const busyKey = `wk:${doctor.id}:${selectedDow}:${slotKey}`;
    setBusySlotKey(busyKey);
    setError('');
    setMessage('');
    try {
      if (existing) {
        await apiFetch(`/schedules/${existing.id}`, { method: 'DELETE' });
        setMessage(
          `Removed ${doctor.fullName} — ${meta.apiLabel} from ${DOW_LABELS[selectedDow].full}.`,
        );
      } else {
        const branchId = doctor.branches?.[0]?.branch?.id || branches[0]?.id;
        if (!branchId) {
          setError('No clinic branch found.');
          return;
        }
        const t = defaultTimes[slotKey];
        await apiFetch('/schedules', {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            doctorId: doctor.id,
            dayOfWeek: selectedDow,
            label: meta.apiLabel,
            arrivalTime: t.start,
            expectedStartTime: t.start,
            sessionEndTime: t.end,
            avgConsultationMins: doctor.avgConsultationMins || 5,
            maxPatients: maxPatients.trim() === '' ? 0 : Math.max(0, Number(maxPatients) || 0),
            onlinePaymentPolicy: sessionPaymentPolicy,
          }),
        });
        setMessage(
          `Added ${doctor.fullName} — ${meta.apiLabel} to every ${DOW_LABELS[selectedDow].full}.`,
        );
      }
      await loadWeeklySchedules();
    } catch (err: any) {
      setError(err.message || 'Failed to update weekly timetable');
    } finally {
      setBusySlotKey(null);
    }
  }

  async function addWeeklyCustomSlot(doctor: any) {
    const t = getCustomTime(doctor.id);
    if (!isEndAfterStart(t.start, t.end)) {
      setCustomTimeErrors((prev) => ({
        ...prev,
        [doctor.id]: 'End time must be after start time.',
      }));
      return;
    }
    setCustomTimeErrors((prev) => ({ ...prev, [doctor.id]: '' }));
    const branchId = doctor.branches?.[0]?.branch?.id || branches[0]?.id;
    if (!branchId) {
      setError('No clinic branch found.');
      return;
    }
    const busyKey = `wk:${doctor.id}:${selectedDow}:custom`;
    setBusySlotKey(busyKey);
    setError('');
    setMessage('');
    try {
      const label = `Custom (${formatShortTime(t.start)}–${formatShortTime(t.end)})`;
      await apiFetch('/schedules', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          doctorId: doctor.id,
          dayOfWeek: selectedDow,
          label,
          arrivalTime: t.start,
          expectedStartTime: t.start,
          sessionEndTime: t.end,
          avgConsultationMins: doctor.avgConsultationMins || 5,
          maxPatients: maxPatients.trim() === '' ? 0 : Math.max(0, Number(maxPatients) || 0),
          onlinePaymentPolicy: sessionPaymentPolicy,
        }),
      });
      setMessage(`Added ${doctor.fullName} (${label}) to every ${DOW_LABELS[selectedDow].full}.`);
      await loadWeeklySchedules();
    } catch (err: any) {
      setError(err.message || 'Failed to add custom weekly slot');
    } finally {
      setBusySlotKey(null);
    }
  }

  async function removeWeeklySchedule(scheduleId: string, label: string, doctorName: string) {
    setBusySlotKey(`wkdel:${scheduleId}`);
    setError('');
    try {
      await apiFetch(`/schedules/${scheduleId}`, { method: 'DELETE' });
      setMessage(`Removed ${doctorName} (${label}) from ${DOW_LABELS[selectedDow].full}.`);
      await loadWeeklySchedules();
    } catch (err: any) {
      setError(err.message || 'Failed to remove weekly slot');
    } finally {
      setBusySlotKey(null);
    }
  }

  // ---- Today's Doctors handlers ----

  function saveDefaultTimes() {
    for (const slot of SLOT_META) {
      const t = draftDefaultTimes[slot.key];
      if (!isEndAfterStart(t.start, t.end)) {
        setDefaultTimesError(`${slot.shortLabel} end time must be after start time.`);
        return;
      }
    }
    setDefaultTimesError('');
    setDefaultTimes(draftDefaultTimes);
    try {
      window.localStorage.setItem(DEFAULT_SLOT_STORAGE_KEY, JSON.stringify(draftDefaultTimes));
    } catch {
      // ignore storage errors
    }
    setShowDefaultTimesEditor(false);
    setMessage('Default session times updated.');
  }

  async function createDoctorSession(
    doctor: any,
    label: string,
    start: string,
    end: string,
    busyKey: string,
  ) {
    const branchId = doctor.branches?.[0]?.branch?.id || branches[0]?.id;
    if (!branchId) {
      setError('No clinic branch found. Please add a branch in the Admin Portal first.');
      return;
    }
    setBusySlotKey(busyKey);
    setError('');
    setMessage('');
    try {
      const dateStr = selectedScheduleDate || todayIsoDate();
      const created = await apiFetch('/sessions', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          doctorId: doctor.id,
          label,
          sessionDate: `${dateStr}T00:00:00.000Z`,
          arrivalTime: new Date(`${dateStr}T${start}:00`).toISOString(),
          expectedStartTime: new Date(`${dateStr}T${start}:00`).toISOString(),
          sessionEndTime: new Date(`${dateStr}T${end}:00`).toISOString(),
          avgConsultationMins: doctor.avgConsultationMins || 5,
          maxPatients: maxPatients.trim() === '' ? 0 : Math.max(0, Number(maxPatients) || 0),
          onlinePaymentPolicy: sessionPaymentPolicy,
        }),
      });
      setMessage(
        `Added ${doctor.fullName} — ${label} (${formatShortTime(start)}–${formatShortTime(end)}) for ${dateStr}.`,
      );
      await loadDashboard();
      if (!selectedSessionId && dateStr === todayIsoDate()) {
        setSelectedSessionId(created.id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to add session');
    } finally {
      setBusySlotKey(null);
    }
  }

  async function toggleDoctorSlot(doctor: any, slotKey: SlotKey) {
    const meta = SLOT_META.find((s) => s.key === slotKey)!;
    const existing = selectedDateSessions.find(
      (s) => s.doctorId === doctor.id && s.label === meta.apiLabel,
    );
    const busyKey = `${doctor.id}:${slotKey}`;

    if (!existing) {
      const t = defaultTimes[slotKey];
      await createDoctorSession(doctor, meta.apiLabel, t.start, t.end, busyKey);
      return;
    }

    setBusySlotKey(busyKey);
    setError('');
    setMessage('');
    try {
      if ((existing.bookedCount || 0) === 0) {
        await apiFetch(`/sessions/${existing.id}`, { method: 'DELETE' });
        setMessage(`Removed ${doctor.fullName} — ${meta.apiLabel}.`);
        if (selectedSessionId === existing.id) {
          setSelectedSessionId('');
          setQueueData(null);
        }
      } else {
        const nextStatus =
          existing.status === 'PAUSED' || existing.status === 'CLOSED' ? 'OPEN' : 'PAUSED';
        await apiFetch(`/sessions/${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
        setMessage(
          `${doctor.fullName} (${meta.apiLabel}) has ${existing.bookedCount} patient(s) booked — set to ${nextStatus}.`,
        );
      }
      await loadDashboard();
    } catch (err: any) {
      setError(err.message || 'Failed to update session');
    } finally {
      setBusySlotKey(null);
    }
  }

  async function saveSessionMaxLimit(targetSessionId: string, rawVal: string) {
    const trimmed = rawVal.trim();
    const parsed = trimmed === '' ? 0 : Math.max(0, Math.floor(Number(trimmed)));
    if (trimmed !== '' && Number.isNaN(parsed)) {
      setError('Please enter a valid number, or leave empty for no booking limit.');
      return;
    }
    setSavingMax(true);
    setError('');
    try {
      await apiFetch(`/sessions/${targetSessionId}`, {
        method: 'PATCH',
        body: JSON.stringify({ maxPatients: parsed }),
      });
      setEditingMaxSessionId(null);
      setMessage(
        parsed === 0
          ? 'Booking limit removed (unlimited slots — hidden on online booking).'
          : `Maximum booking limit updated to ${parsed}.`,
      );
      await loadDashboard();
      if (selectedSessionId === targetSessionId) {
        await loadQueue(targetSessionId);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to update max booking count');
    } finally {
      setSavingMax(false);
    }
  }

  function getCustomTime(doctorId: string) {
    return customTimes[doctorId] || { start: '10:00', end: '12:00' };
  }

  function setCustomTime(doctorId: string, field: 'start' | 'end', value: string) {
    setCustomTimes((prev) => ({
      ...prev,
      [doctorId]: { ...(prev[doctorId] || { start: '10:00', end: '12:00' }), [field]: value },
    }));
    setCustomTimeErrors((prev) => ({ ...prev, [doctorId]: '' }));
  }

  async function addCustomSession(doctor: any) {
    const t = getCustomTime(doctor.id);
    if (!isEndAfterStart(t.start, t.end)) {
      setCustomTimeErrors((prev) => ({
        ...prev,
        [doctor.id]: 'End time must be after start time.',
      }));
      return;
    }
    setCustomTimeErrors((prev) => ({ ...prev, [doctor.id]: '' }));
    const label = `Custom (${formatShortTime(t.start)}–${formatShortTime(t.end)})`;
    await createDoctorSession(doctor, label, t.start, t.end, `${doctor.id}:custom`);
  }

  async function removeOrPauseSession(session: any) {
    setBusySlotKey(session.id);
    setError('');
    setMessage('');
    try {
      if ((session.bookedCount || 0) === 0) {
        await apiFetch(`/sessions/${session.id}`, { method: 'DELETE' });
        setMessage(`Deleted ${session.doctor?.fullName || 'Doctor'} — ${session.label}.`);
        if (selectedSessionId === session.id) {
          setSelectedSessionId('');
          setQueueData(null);
        }
      } else {
        const nextStatus = session.status === 'PAUSED' ? 'OPEN' : 'PAUSED';
        await apiFetch(`/sessions/${session.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
        setMessage(
          `Session has ${session.bookedCount} booked patient(s) — set to ${nextStatus}.`,
        );
      }
      await loadDashboard();
    } catch (err: any) {
      setError(err.message || 'Failed to update session');
    } finally {
      setBusySlotKey(null);
    }
  }

  // ---- Active Session Controls ----

  async function updateActiveSession(patch: {
    status?: string;
    delayMinutes?: number;
    markArrived?: boolean;
    arrivalTime?: string;
    expectedStartTime?: string;
    sessionEndTime?: string;
    rescheduledTime?: string;
  }) {
    if (!activeSession) return;
    try {
      setError('');
      const res = await apiFetch<any>(`/sessions/${activeSession.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const notified = Number(res?.smsNotifiedCount || 0);
      if (patch.markArrived) {
        setMessage(
          notified > 0
            ? `Doctor marked as arrived — reminder SMS sent to ${notified} unpaid booked patient(s).`
            : 'Doctor marked as arrived.',
        );
      } else if (patch.status === 'CANCELLED') {
        setMessage(
          notified > 0
            ? `Session cancelled — SMS sent to ${notified} booked patient(s)${patch.rescheduledTime?.trim() ? ` with new time (${patch.rescheduledTime.trim()})` : ''}.`
            : 'Session cancelled.',
        );
      } else {
        setMessage('Session updated.');
      }
      setEditingTime(false);
      await loadDashboard();
      await loadQueue(activeSession.id);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleConfirmCancelSession(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    setCancellingSession(true);
    try {
      await updateActiveSession({
        status: 'CANCELLED',
        rescheduledTime: rescheduledTimeInput.trim() || undefined,
      });
      setShowCancelSessionModal(false);
      setRescheduledTimeInput('');
    } finally {
      setCancellingSession(false);
    }
  }

  async function saveActiveSessionTime(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    if (!isEndAfterStart(editStartTime, editEndTime)) {
      setError('Session end time must be after start time.');
      return;
    }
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
      setMessage(`Deleted "${activeSession.doctor.fullName} — ${activeSession.label}".`);
      setSelectedSessionId('');
      setQueueData(null);
      await loadDashboard();
    } catch (err: any) {
      setError(err.message || 'Failed to delete session');
    }
  }

  // ---- QR Check-In & Patient Registration ----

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
        res.lateArrivalDeferredBehind
          ? `QR Checked In: Queue #${res.queueEntry.queueNumber} (${res.queueEntry.patient?.fullName ?? 'Patient'}) entered clinic queue after #${res.lateArrivalDeferredBehind} (who was already next).`
          : `QR Checked In: Queue #${res.queueEntry.queueNumber} (${res.queueEntry.patient?.fullName ?? 'Patient'}) is now WAITING in the clinic queue.`,
      );
      setQrInput('');
      setActiveView('desk');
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
      setError("Please select an active doctor session first (open Today's Doctors tab).");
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
          checkInImmediately: markPaid,
          paymentMethod: markPaid ? paymentMethod : undefined,
          markPaid,
          discountAmount: parsedDiscount > 0 ? parsedDiscount : undefined,
          notes: bookingNotes.trim() || undefined,
        }),
      });
      setMessage(
        markPaid
          ? `Registered & Paid — Queue #${res.queueNumber} added to active clinic queue · Chit ${res.channelChitNumber}`
          : `Booked (Unpaid) — Queue #${res.queueNumber} (will enter clinic queue when paid) · Chit ${res.channelChitNumber}`,
      );
      setLastAppointmentId(res.appointmentId);
      setLastAppointmentPaid(markPaid);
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

  // ---- Queue Actions & Receipts ----

  async function triggerNextMultiCopy(job: MultiCopyPrintJob) {
    if (job.printingNext) return;
    const nextCopyIndex = job.printedCopies + 1;
    setMultiCopyJob((prev) => (prev ? { ...prev, printingNext: true } : null));
    try {
      const result = await printReceiptDirect(job.receipt, {
        copyIndex: nextCopyIndex,
        totalCopies: job.totalCopies,
      });
      const docLabel = job.receipt.type === 'CHANNELING_CHIT' ? 'Chit' : 'Receipt';
      if (nextCopyIndex >= job.totalCopies) {
        setMultiCopyJob(null);
        setMessage(
          result.mode === 'bridge'
            ? `Printed all ${job.totalCopies} copies of ${docLabel} (${job.receipt.receiptNumber}).`
            : `Sent copy ${nextCopyIndex} of ${job.totalCopies} (${job.receipt.receiptNumber}) to printer.`,
        );
      } else {
        setMultiCopyJob({
          ...job,
          printedCopies: nextCopyIndex,
          secondsLeft: job.delaySeconds,
          printingNext: false,
        });
      }
    } catch (err: any) {
      setMultiCopyJob(null);
      setError(err.message || 'Failed to print next copy');
    }
  }

  useEffect(() => {
    multiCopyTriggerRef.current = () => {
      if (multiCopyJob && !multiCopyJob.printingNext) {
        void triggerNextMultiCopy(multiCopyJob);
      }
    };
  }, [multiCopyJob]);

  // Countdown timer for AUTO_DELAY multi-copy mode
  useEffect(() => {
    if (!multiCopyJob || multiCopyJob.copyMode !== 'AUTO_DELAY' || multiCopyJob.printingNext) {
      return;
    }
    if (multiCopyJob.secondsLeft <= 0) {
      void triggerNextMultiCopy(multiCopyJob);
      return;
    }
    const timer = window.setTimeout(() => {
      setMultiCopyJob((prev) =>
        prev && !prev.printingNext
          ? { ...prev, secondsLeft: Math.max(0, prev.secondsLeft - 1) }
          : prev,
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [multiCopyJob]);

  // Keyboard shortcuts (Enter / Space to print next copy, Escape to skip remaining)
  useEffect(() => {
    if (!multiCopyJob) return;
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        multiCopyTriggerRef.current();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setMultiCopyJob(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [Boolean(multiCopyJob)]);

  async function openReceipt(appointmentId: string, type: 'CHANNELING_CHIT' | 'PAYMENT_RECEIPT') {
    setPrintingId(`${appointmentId}:${type}`);
    setError('');
    setMultiCopyJob(null);
    try {
      const payload = await apiFetch<ReceiptPayload>('/receipts/issue', {
        method: 'POST',
        body: JSON.stringify({ appointmentId, type }),
      });
      if (instantPrint) {
        const totalCopies = Math.max(1, payload.printConfig?.copies ?? 1);
        const copyMode =
          payload.printConfig?.copyMode === 'WAIT_CONFIRM'
            ? 'WAIT_CONFIRM'
            : payload.printConfig?.copyMode === 'AUTO_DELAY'
              ? 'AUTO_DELAY'
              : 'AUTO_CUT';
        const delaySeconds = Math.max(1, payload.printConfig?.delaySeconds ?? 4);
        const docLabel = type === 'CHANNELING_CHIT' ? 'Chit' : 'Receipt';

        if (totalCopies > 1 && copyMode === 'AUTO_CUT') {
          const result = await printReceiptBatchAutoCut(payload, totalCopies);
          setMessage(
            result.mode === 'bridge'
              ? `Printed ${totalCopies} auto-cut copies (Customer + Doctor's Copy) of ${docLabel} (${payload.receiptNumber}).`
              : `Sent ${totalCopies} separate copies of ${docLabel} (${payload.receiptNumber}) to printer.`,
          );
          return;
        }

        const result = await printReceiptDirect(
          payload,
          totalCopies > 1 ? { copyIndex: 1, totalCopies } : undefined,
        );

        if (totalCopies > 1) {
          const pausedMode: 'AUTO_DELAY' | 'WAIT_CONFIRM' =
            copyMode === 'WAIT_CONFIRM' ? 'WAIT_CONFIRM' : 'AUTO_DELAY';
          setMultiCopyJob({
            receipt: payload,
            totalCopies,
            printedCopies: 1,
            copyMode: pausedMode,
            delaySeconds,
            secondsLeft: delaySeconds,
            printingNext: false,
          });
          setMessage(
            copyMode === 'WAIT_CONFIRM'
              ? `Printed ${docLabel} Copy 1 of ${totalCopies} (${payload.receiptNumber}) — Tear paper, then press Enter or click Print Copy 2.`
              : `Printed ${docLabel} Copy 1 of ${totalCopies} (${payload.receiptNumber}) — Tear paper cleanly, Copy 2 prints in ${delaySeconds}s.`,
          );
        } else {
          setMessage(
            result.mode === 'bridge'
              ? `Printed ${docLabel} (${payload.receiptNumber}) on ${result.printerName || 'Thermal Printer'}.`
              : `Sent ${docLabel} (${payload.receiptNumber}) directly to printer.`,
          );
        }
      } else {
        setActiveReceipt(payload);
      }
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
    if (!window.confirm(`Cancel appointment for Queue #${queueNumber}?`)) return;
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

  async function handleRefundPayment(
    paymentId: string,
    refundableAmount: number,
    queueNumber: number,
    patientNameLabel: string,
  ) {
    const reason = window.prompt(
      `Refund LKR ${refundableAmount.toLocaleString()} for Queue #${queueNumber} (${patientNameLabel})?\nEnter refund reason:`,
      'Patient requested refund',
    );
    if (!reason || !reason.trim()) return;
    setRefundingId(paymentId);
    setError('');
    try {
      await apiFetch('/payments/refund', {
        method: 'POST',
        body: JSON.stringify({
          paymentId,
          amount: refundableAmount,
          reason: reason.trim(),
        }),
      });
      setMessage(
        `Refunded LKR ${refundableAmount.toLocaleString()} for Queue #${queueNumber} (${patientNameLabel}) — marked as REFUNDED.`,
      );
      await loadQueue(selectedSessionId);
      await loadDashboard();
    } catch (err: any) {
      setError(err.message || 'Failed to process refund');
    } finally {
      setRefundingId(null);
    }
  }

  async function handleCollectPayment(
    appointmentId: string,
    queueNumber: number,
    shouldCheckIn = false,
  ) {
    setCollectingId(appointmentId);
    setError('');
    try {
      await apiFetch('/payments', {
        method: 'POST',
        body: JSON.stringify({
          appointmentId,
          method: collectMethod,
          checkIn: shouldCheckIn,
        }),
      });
      setLastAppointmentId(appointmentId);
      setLastAppointmentPaid(true);
      setMessage(
        shouldCheckIn
          ? `Paid (${collectMethod}) — Queue #${queueNumber} is now in the active clinic queue. You can print the Receipt now.`
          : `Payment collected (${collectMethod}) for Queue #${queueNumber}.`,
      );
      await loadQueue(selectedSessionId);
    } catch (err: any) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setCollectingId(null);
    }
  }

  const waitingOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    const order: string[] = queueData?.waitingOrder ?? [];
    order.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [queueData?.waitingOrder]);

  const queueEntries = useMemo(() => {
    const raw: any[] = queueData?.entries ?? [];
    const groupRank = (status: string) => {
      if (status === 'IN_CONSULTATION') return 0;
      if (status === 'CALLED') return 1;
      if (status === 'WAITING') return 2;
      if (status === 'BOOKED') return 3;
      if (status === 'SKIPPED') return 4;
      if (status === 'COMPLETED') return 5;
      return 6;
    };
    return [...raw].sort((a, b) => {
      const ra = groupRank(a.status);
      const rb = groupRank(b.status);
      if (ra !== rb) return ra - rb;
      if (a.status === 'WAITING' && b.status === 'WAITING') {
        const oa = waitingOrderMap.get(a.id) ?? 9999;
        const ob = waitingOrderMap.get(b.id) ?? 9999;
        if (oa !== ob) return oa - ob;
      }
      return a.queueNumber - b.queueNumber;
    });
  }, [queueData?.entries, waitingOrderMap]);

  return (
    <div className="flex min-h-screen flex-col bg-[#f6f7f9] text-[#111827] lg:h-screen lg:overflow-hidden">
      {/* ===== TOP BAR (60px desktop, stacked mobile) ===== */}
      <header className="shrink-0 border-b border-[#e2e8f0] bg-white px-3 py-2 sm:px-4">
        <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-3">
          {/* Left: Title + Segmented Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-4">
            <div className="leading-tight">
              <h1 className="text-[15px] font-bold tracking-tight text-[#111827]">
                Reception Desk
              </h1>
              <p className="text-[11px] text-[#64748b]">
                {currentUser?.fullName || 'Reception'} · {formatReadableToday()}
              </p>
            </div>

            <div className="inline-flex rounded-[10px] bg-[#eef1f4] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveView('desk')}
                className={`rounded-[7px] px-2.5 py-1.5 transition sm:px-3 ${
                  activeView === 'desk'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#475569] hover:text-[#111827]'
                }`}
              >
                Reception Desk
              </button>
              <button
                type="button"
                onClick={() => setActiveView('doctors')}
                className={`inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1.5 transition sm:px-3 ${
                  activeView === 'doctors'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#475569] hover:text-[#111827]'
                }`}
              >
                <span>7-Day Doctors</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    activeDoctorCount > 0
                      ? 'bg-[#e9f7f3] text-[#1d5c53]'
                      : 'bg-[#e2e8f0] text-[#475569]'
                  }`}
                >
                  {activeDoctorCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('timetable')}
                className={`inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1.5 transition sm:px-3 ${
                  activeView === 'timetable'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#475569] hover:text-[#111827]'
                }`}
              >
                <span>Weekly Timetable</span>
              </button>
            </div>
          </div>

          {/* Center: Prominent Arrival QR Check-In Bar */}
          <form
            onSubmit={handleQrCheckIn}
            className="flex w-full min-w-0 items-center gap-1.5 lg:max-w-[500px] lg:flex-1"
          >
            <div className="relative min-w-0 flex-1">
              <QrCode className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2f7f73]" />
              <input
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Scan or enter QR token (QR-…)"
                className="w-full rounded-lg border-2 border-[#2f7f73] bg-white py-2 pl-8 pr-2.5 font-mono text-xs text-[#111827] placeholder:font-sans placeholder:text-[#94a3b8] focus:outline-none focus:ring-2 focus:ring-[#2f7f73]/25 lg:py-1.5"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCameraScanner(true)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#9fd3c9] bg-[#eefaf7] px-2.5 py-2 text-xs font-semibold text-[#1d5c53] hover:bg-[#dff4ee] lg:py-1.5"
              title="Scan QR with Webcam / Tablet Camera"
            >
              <Camera className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Camera</span>
            </button>
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-[#2f7f73] px-3 py-2 text-xs font-semibold text-white hover:bg-[#25685e] lg:py-1.5"
            >
              Check In
            </button>
          </form>

          {/* Right: Utility Navigation */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs font-medium lg:pb-0">
            <button
              type="button"
              onClick={toggleInstantPrint}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
                instantPrint
                  ? bridgeConnected
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-[#9fd3c9] bg-[#eefaf7] text-[#1d5c53] hover:bg-[#dff4ee]'
                  : 'border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8fafc]'
              }`}
              title={
                instantPrint
                  ? bridgeConnected
                    ? 'Xprinter Print Bridge is connected (localhost:9100). Clicking Chit/Receipt prints silently with zero Chrome dialog.'
                    : 'Auto-Print is ON (Browser mode). To skip Chrome print dialog completely, run Start-ESC-POS-Bridge.bat or Start-Reception-AutoPrint.bat.'
                  : 'Auto-Print is OFF: clicking Chit or Receipt opens preview first. Click to enable 1-click Auto-Print.'
              }
            >
              <Printer className="h-3.5 w-3.5" />
              <span>
                {!instantPrint
                  ? 'Print Preview'
                  : bridgeConnected
                    ? 'Xprinter: Silent'
                    : 'Auto-Print: ON'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowDirectory(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[#334155] hover:bg-[#f8fafc]"
            >
              <Users className="h-3.5 w-3.5 text-[#64748b]" />
              <span>Patients</span>
            </button>
            <Link
              href="/tv"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[#334155] hover:bg-[#f8fafc]"
            >
              <Tv className="h-3.5 w-3.5 text-[#64748b]" />
              <span className="hidden xl:inline">Waiting Room TV</span>
              <span className="xl:hidden">TV</span>
            </Link>
            <Link
              href="/login"
              onClick={() => {
                void logoutSession();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1.5 font-semibold text-white hover:bg-[#1f2937]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </Link>
          </div>
        </div>
      </header>

      {/* ===== COMPACT TOAST / STATUS STRIP ===== */}
      {(error || message) && (
        <div className="shrink-0 px-3 pt-2">
          {error && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {message && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#bfe3da] bg-[#eefaf7] px-3 py-1.5 text-xs font-medium text-[#1d5c53]">
              <span>{message}</span>
              <div className="flex items-center gap-1.5">
                {lastAppointmentId && (
                  <>
                    <button
                      type="button"
                      onClick={() => openReceipt(lastAppointmentId, 'CHANNELING_CHIT')}
                      className="inline-flex items-center gap-1 rounded-md bg-[#111827] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1f2937]"
                    >
                      <Printer className="h-3 w-3" /> Print Chit
                    </button>
                    {lastAppointmentPaid && (
                      <button
                        type="button"
                        onClick={() => openReceipt(lastAppointmentId, 'PAYMENT_RECEIPT')}
                        className="inline-flex items-center gap-1 rounded-md bg-[#2f7f73] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#25685e]"
                      >
                        <Receipt className="h-3 w-3" /> Print Receipt
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setMessage('')}
                  className="rounded p-0.5 text-[#1d5c53] hover:bg-[#d8f1ea]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 1: RECEPTION DESK (ONE SCREEN)                               */}
      {/* ================================================================= */}
      {activeView === 'desk' ? (
        <main className="flex min-h-0 flex-1 flex-col gap-3 p-3 pb-24 lg:overflow-hidden lg:pb-3">
          {/* Active Doctor Sessions Strip */}
          <section className="shrink-0 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {deskSessions.length === 0 ? (
                <div className="flex flex-1 flex-wrap items-center justify-between gap-2 py-1 text-xs text-[#64748b]">
                  <span>
                    No active session. Open <strong>7-Day Doctors</strong> or{' '}
                    <strong>Weekly Timetable</strong> to schedule.
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveView('doctors')}
                    className="rounded-lg bg-[#2f7f73] px-3 py-1.5 font-semibold text-white hover:bg-[#25685e]"
                  >
                    Open 7-Day Doctors
                  </button>
                </div>
              ) : (
                <div className="flex flex-1 items-center gap-2 overflow-x-auto pb-0.5">
                  {deskSessions.map((s) => {
                    const isSelected = s.id === selectedSessionId;
                    const countLabel = isSelected
                      ? `${liveWaitingCount} waiting`
                      : `${s._count?.queueEntries ?? s.bookedCount ?? 0} in queue`;

                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedSessionId(s.id)}
                        className={`flex min-w-[172px] shrink-0 flex-col items-start rounded-[10px] px-3 py-1.5 text-left transition ${
                          isSelected
                            ? 'border-2 border-[#2f7f73] bg-[#e9f7f3]'
                            : 'border border-[#e2e8f0] bg-[#f8fafc] hover:border-[#cbd5e1] hover:bg-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1.5">
                          <span
                            className={`truncate text-xs font-bold ${
                              isSelected ? 'text-[#1d5c53]' : 'text-[#111827]'
                            }`}
                          >
                            {s.doctor?.fullName}
                          </span>
                          {s.status !== 'OPEN' && s.status !== 'IN_PROGRESS' && (
                            <span className="shrink-0 rounded bg-slate-200 px-1 py-0.2 text-[9px] font-bold text-slate-700">
                              {s.status}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#475569]">
                          <span>{formatSessionTimeRange(s)}</span>
                          <span>·</span>
                          <span className="font-semibold text-[#1d5c53]">{countLabel}</span>
                          {(s.delayMinutes || 0) > 0 && (
                            <span className="rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">
                              +{s.delayMinutes}m
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Active Session Inline Quick Controls */}
              {activeSession && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#f1f5f9] pt-1.5 text-[11px] xl:border-l xl:border-t-0 xl:pl-2.5 xl:pt-0">
                  {activeSession.actualArrivalTime ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#e9f7f3] px-2 py-1 font-semibold text-[#1d5c53]">
                      <CheckCircle2 className="h-3 w-3" />
                      Arrived {formatIsoShortTime(activeSession.actualArrivalTime)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateActiveSession({ markArrived: true })}
                      className="inline-flex items-center gap-1 rounded-md border border-[#9fd3c9] bg-[#eefaf7] px-2 py-1 font-semibold text-[#1d5c53] hover:bg-[#dff4ee]"
                    >
                      <CheckCircle2 className="h-3 w-3" /> Mark Arrived
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      updateActiveSession({ delayMinutes: (activeSession.delayMinutes || 0) + 15 })
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <Clock className="h-3 w-3" /> +15m ({activeSession.delayMinutes || 0}m)
                  </button>

                  {activeSession.status === 'PAUSED' ? (
                    <button
                      type="button"
                      onClick={() => updateActiveSession({ status: 'OPEN' })}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <PlayCircle className="h-3 w-3" /> Resume
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateActiveSession({ status: 'PAUSED' })}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      <PauseCircle className="h-3 w-3" /> Pause
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setEditStartTime(toTimeInputValue(activeSession.expectedStartTime));
                      setEditEndTime(toTimeInputValue(activeSession.sessionEndTime));
                      setEditingMaxSessionId(null);
                      setEditingTime((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2 py-1 font-semibold text-[#334155] hover:bg-[#f8fafc]"
                  >
                    <Pencil className="h-3 w-3" /> Time
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingTime(false);
                      if (editingMaxSessionId === activeSession.id) {
                        setEditingMaxSessionId(null);
                      } else {
                        setEditingMaxSessionId(activeSession.id);
                        setEditMaxValue(
                          activeSession.maxPatients > 0 ? String(activeSession.maxPatients) : '',
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2 py-1 font-semibold text-[#334155] hover:bg-[#f8fafc]"
                    title="Edit maximum booking count (leave empty for no limit)"
                  >
                    <Pencil className="h-3 w-3" />
                    {activeSession.maxPatients > 0
                      ? `Max: ${activeSession.maxPatients}`
                      : 'Max: No limit'}
                  </button>

                  <button
                    type="button"
                    onClick={() => updateActiveSession({ status: 'CLOSED' })}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2 py-1 font-semibold text-[#334155] hover:bg-[#f8fafc]"
                  >
                    <XCircle className="h-3 w-3" /> Close
                  </button>

                  {activeSession.status !== 'CANCELLED' && activeSession.status !== 'CLOSED' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRescheduledTimeInput('');
                        setShowCancelSessionModal(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                      title="Doctor not arriving today — cancel session & notify booked patients via SMS"
                    >
                      <Ban className="h-3 w-3" /> Cancel Session
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={deleteActiveSession}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                    title="Delete session (only if 0 patients booked)"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Inline Active Session Time Editor */}
            {activeSession && editingTime && (
              <form
                onSubmit={saveActiveSessionTime}
                className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#bfe3da] bg-[#eefaf7] px-3 py-1.5 text-xs"
              >
                <span className="font-semibold text-[#1d5c53]">
                  Edit {activeSession.doctor?.fullName} time:
                </span>
                <input
                  type="time"
                  required
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                  className="rounded border border-[#cbd5e1] bg-white px-2 py-0.5 text-xs"
                />
                <span className="text-[#64748b]">to</span>
                <input
                  type="time"
                  required
                  value={editEndTime}
                  onChange={(e) => setEditEndTime(e.target.value)}
                  className="rounded border border-[#cbd5e1] bg-white px-2 py-0.5 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-md bg-[#2f7f73] px-2.5 py-1 font-semibold text-white hover:bg-[#25685e]"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingTime(false)}
                  className="rounded-md border border-[#cbd5e1] bg-white px-2 py-1 text-[#475569]"
                >
                  Cancel
                </button>
              </form>
            )}

            {/* Inline Active Session Max Count Editor */}
            {activeSession && editingMaxSessionId === activeSession.id && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveSessionMaxLimit(activeSession.id, editMaxValue);
                }}
                className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#bfe3da] bg-[#eefaf7] px-3 py-1.5 text-xs"
              >
                <span className="font-semibold text-[#1d5c53]">
                  Max bookings ({activeSession.doctor?.fullName}):
                </span>
                <input
                  type="number"
                  min={0}
                  value={editMaxValue}
                  onChange={(e) => setEditMaxValue(e.target.value)}
                  placeholder="No limit"
                  className="w-24 rounded border border-[#cbd5e1] bg-white px-2 py-0.5 text-xs"
                />
                <span className="text-[11px] text-[#64748b]">(Leave empty = no limit)</span>
                <button
                  type="submit"
                  disabled={savingMax}
                  className="rounded-md bg-[#2f7f73] px-2.5 py-1 font-semibold text-white hover:bg-[#25685e] disabled:opacity-50"
                >
                  {savingMax ? 'Saving...' : 'Save'}
                </button>
                <button
                  type="button"
                  disabled={savingMax}
                  onClick={() => void saveSessionMaxLimit(activeSession.id, '')}
                  className="rounded-md border border-[#9fd3c9] bg-white px-2 py-1 font-semibold text-[#1d5c53] hover:bg-[#dff4ee]"
                >
                  Set No Limit
                </button>
                <button
                  type="button"
                  onClick={() => setEditingMaxSessionId(null)}
                  className="rounded-md border border-[#cbd5e1] bg-white px-2 py-1 text-[#475569]"
                >
                  Cancel
                </button>
              </form>
            )}
          </section>

          {/* 3-Column Main Workspace */}
          <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
            {/* LEFT (310px): New Walk-In / Booking */}
            <form
              onSubmit={handleRegister}
              className={`${
                mobileDeskTab === 'book' ? 'flex' : 'hidden lg:flex'
              } w-full shrink-0 flex-col justify-between gap-3 rounded-xl border border-[#e2e8f0] bg-white p-3.5 lg:w-[310px] lg:overflow-y-auto`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#111827]">
                    <UserPlus className="h-4 w-4 text-[#2f7f73]" />
                    New Walk-In / Booking
                  </h2>
                  {activeSession && (
                    <span className="rounded bg-[#eef1f4] px-1.5 py-0.5 text-[10px] font-semibold text-[#475569]">
                      {activeSession.maxPatients > 0
                        ? `${activeSession.bookedCount}/${activeSession.maxPatients}`
                        : `${activeSession.bookedCount} booked`}
                    </span>
                  )}
                </div>

                {/* Walk-In vs Advance */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setBookingSource('WALK_IN');
                      setMarkPaid(true);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      bookingSource === 'WALK_IN'
                        ? 'border-[#2f7f73] bg-[#e9f7f3] text-[#1d5c53]'
                        : 'border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8fafc]'
                    }`}
                  >
                    Walk-In (Now)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBookingSource('RECEPTION');
                      setMarkPaid(false);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      bookingSource === 'RECEPTION'
                        ? 'border-[#2f7f73] bg-[#e9f7f3] text-[#1d5c53]'
                        : 'border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8fafc]'
                    }`}
                  >
                    Advance
                  </button>
                </div>

                {/* On Arrival vs Paid Now + Method */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMarkPaid(false)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        !markPaid
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8fafc]'
                      }`}
                    >
                      On Arrival
                    </button>
                    <button
                      type="button"
                      onClick={() => setMarkPaid(true)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        markPaid
                          ? 'border-[#2f7f73] bg-[#e9f7f3] text-[#1d5c53]'
                          : 'border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8fafc]'
                      }`}
                    >
                      Paid Now
                    </button>
                  </div>
                  {markPaid && (
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as any)}
                      className="w-full rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827]"
                    >
                      <option value="CASH">Cash</option>
                      <option value="CARD">Card</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                    </select>
                  )}
                </div>

                {/* Returning Patient Search */}
                <div className="relative">
                  {selectedPatient ? (
                    <div className="flex items-center justify-between rounded-lg border border-[#9fd3c9] bg-[#eefaf7] px-2.5 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[#1d5c53]">
                          {selectedPatient.fullName}
                        </div>
                        <div className="text-[11px] text-[#2f7f73]">
                          {selectedPatient.patientCode} · {selectedPatient.mobile}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPatient(null);
                          setPatientLookup('');
                        }}
                        className="ml-2 shrink-0 rounded border border-[#9fd3c9] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1d5c53] hover:bg-[#e9f7f3]"
                      >
                        Clear
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
                        <input
                          value={patientLookup}
                          onChange={(e) => setPatientLookup(e.target.value)}
                          onKeyDown={handlePatientSearchKeyDown}
                          placeholder="Search mobile / name (Enter to add new)"
                          className="w-full rounded-lg border border-[#cbd5e1] py-1.5 pl-8 pr-2.5 text-xs focus:border-[#2f7f73] focus:outline-none"
                        />
                      </div>
                      {patientMatches.length > 0 && (
                        <div className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-[#cbd5e1] bg-white shadow-lg">
                          {patientMatches.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setSelectedPatient(p);
                                setPatientName(p.fullName);
                                setPatientMobile(p.mobile);
                                setPatientMatches([]);
                                setPatientLookup('');
                                setSearchDoneQuery('');
                              }}
                              className="flex w-full items-center justify-between border-b border-slate-100 px-2.5 py-2 text-left text-xs last:border-b-0 hover:bg-[#eefaf7]"
                            >
                              <span className="truncate font-semibold text-[#111827]">
                                {p.fullName}
                              </span>
                              <span className="ml-2 shrink-0 text-[11px] text-[#64748b]">
                                {p.mobile}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {patientLookup.trim().length > 0 &&
                        !searchingPatients &&
                        searchDoneQuery === patientLookup.trim() &&
                        patientMatches.length === 0 && (
                          <div className="absolute z-20 mt-1 w-full rounded-lg border border-[#9fd3c9] bg-[#eefaf7] p-2 shadow-lg">
                            <p className="text-[11px] text-[#475569]">
                              No patient found for{' '}
                              <span className="font-semibold text-[#111827]">
                                &ldquo;{patientLookup.trim()}&rdquo;
                              </span>
                            </p>
                            <button
                              type="button"
                              onClick={() => promoteLookupToNewPatient(patientLookup)}
                              className="mt-1.5 flex w-full items-center justify-between rounded-md bg-[#2f7f73] px-2.5 py-1.5 text-left text-[11px] font-semibold text-white hover:bg-[#25685e]"
                            >
                              <span>
                                {isMobileLikeQuery(patientLookup.trim())
                                  ? 'Use mobile & enter patient name'
                                  : 'Register as new patient'}
                              </span>
                              <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">
                                Enter ↵
                              </span>
                            </button>
                          </div>
                        )}
                    </>
                  )}
                </div>

                {/* New Patient Details */}
                {!selectedPatient && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569]">
                        Patient full name
                      </label>
                      <input
                        ref={patientNameInputRef}
                        required
                        value={patientName}
                        onChange={(e) => setPatientName(e.target.value)}
                        placeholder="e.g. Nimal Perera"
                        className="mt-0.5 w-full rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs focus:border-[#2f7f73] focus:outline-none focus:ring-2 focus:ring-[#2f7f73]/20"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569]">
                        Mobile number
                      </label>
                      <input
                        ref={patientMobileInputRef}
                        required
                        value={patientMobile}
                        onChange={(e) => setPatientMobile(e.target.value)}
                        placeholder="07X XXX XXXX"
                        className="mt-0.5 w-full rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs focus:border-[#2f7f73] focus:outline-none focus:ring-2 focus:ring-[#2f7f73]/20"
                      />
                    </div>
                  </div>
                )}

                {/* Discount + Notes */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569]">
                      Discount (LKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(e.target.value)}
                      placeholder="0"
                      className="mt-0.5 w-full rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs focus:border-[#2f7f73] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569]">
                      Notes
                    </label>
                    <input
                      value={bookingNotes}
                      onChange={(e) => setBookingNotes(e.target.value)}
                      placeholder="Optional"
                      className="mt-0.5 w-full rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs focus:border-[#2f7f73] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={!selectedSessionId}
                className="mt-2 w-full rounded-lg bg-[#2f7f73] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#25685e] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Register &amp; Allocate Queue #
              </button>
            </form>

            {/* CENTER (flex-1): Live Session Queue Table */}
            <section
              className={`${
                mobileDeskTab === 'queue' ? 'flex' : 'hidden lg:flex'
              } min-h-[320px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#e2e8f0] bg-white`}
            >
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] px-4 py-2.5">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-[#111827]">
                    {activeSession
                      ? `${activeSession.doctor?.fullName} · ${formatSessionTimeRange(activeSession)} · ${queueEntries.length} patients`
                      : 'Live Session Queue (0 patients)'}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-[#475569]">
                  <span>Collect via</span>
                  <select
                    value={collectMethod}
                    onChange={(e) => setCollectMethod(e.target.value as any)}
                    className="rounded-md border border-[#cbd5e1] bg-white px-2 py-1 text-xs font-semibold text-[#111827]"
                  >
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                </div>
              </div>

              {/* Mobile Queue Cards (< md) */}
              <div className="divide-y divide-[#f1f5f9] md:hidden">
                {queueEntries.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-[#64748b]">
                    {activeSession
                      ? 'No patients in this session queue yet. Register a walk-in or scan a QR token above.'
                      : "Select a doctor session above or open Today's Doctors to activate a session."}
                  </div>
                ) : (
                  queueEntries.map((entry: any) => {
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
                    const latestPayment = settledPayments[0] || null;
                    const latestRefundedSoFar = (latestPayment?.refunds || []).reduce(
                      (s: number, r: any) => s + Number(r.amount),
                      0,
                    );
                    const refundableAmount = latestPayment
                      ? Math.max(0, Number(latestPayment.amount) - latestRefundedSoFar)
                      : 0;
                    const isPaid = totalPaid > 0 && balanceDue <= 0;
                    const isPartial = totalPaid > 0 && balanceDue > 0;
                    const isRefunded = Boolean(refundedPayment) && totalPaid === 0;

                    return (
                      <div key={entry.id} className="space-y-2.5 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eef1f4] text-sm font-bold text-[#111827]">
                              #{entry.queueNumber}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold text-[#111827]">
                                {entry.patient.fullName}
                              </div>
                              <div className="text-[11px] text-[#64748b]">
                                {entry.patient.mobile} · {entry.appointment.bookingSource}
                              </div>
                              <div className="font-mono text-[10px] text-[#94a3b8]">
                                {entry.appointment.qrToken}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                entry.status === 'WAITING'
                                  ? 'bg-[#e9f7f3] text-[#1d5c53]'
                                  : entry.status === 'BOOKED'
                                    ? 'bg-amber-100 text-amber-800'
                                    : entry.status === 'IN_CONSULTATION' ||
                                        entry.status === 'CALLED'
                                      ? 'bg-blue-100 text-blue-800'
                                      : entry.status === 'CANCELLED' || entry.status === 'NO_SHOW'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {entry.status === 'BOOKED' ? 'Booked (Not in Queue)' : entry.status}
                            </span>
                            {isPaid ? (
                              <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                PAID ({latestMethod})
                              </span>
                            ) : isPartial ? (
                              <span className="inline-flex rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                                Bal LKR {balanceDue.toLocaleString()}
                              </span>
                            ) : isRefunded ? (
                              <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                REFUNDED
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                                UNPAID · LKR {totalPayable.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {balanceDue > 0 && !isRefunded && entry.status !== 'CANCELLED' && (
                            <button
                              type="button"
                              disabled={collectingId === entry.appointment.id}
                              onClick={() =>
                                handleCollectPayment(
                                  entry.appointment.id,
                                  entry.queueNumber,
                                  entry.status === 'BOOKED' || entry.status === 'SKIPPED',
                                )
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-[#2f7f73] px-3 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              {isPartial ? 'Pay Bal' : 'Pay'}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={printingId === `${entry.appointment.id}:CHANNELING_CHIT`}
                            onClick={() => openReceipt(entry.appointment.id, 'CHANNELING_CHIT')}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2.5 text-xs font-medium text-[#334155]"
                          >
                            <Printer className="h-3.5 w-3.5" /> Chit
                          </button>
                          {isPaid && (
                            <button
                              type="button"
                              disabled={printingId === `${entry.appointment.id}:PAYMENT_RECEIPT`}
                              onClick={() => openReceipt(entry.appointment.id, 'PAYMENT_RECEIPT')}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[#9fd3c9] bg-[#eefaf7] px-2.5 text-xs font-semibold text-[#1d5c53]"
                            >
                              <Receipt className="h-3.5 w-3.5" /> Receipt
                            </button>
                          )}
                          {latestPayment && refundableAmount > 0 && !isRefunded && (
                            <button
                              type="button"
                              disabled={refundingId === latestPayment.id}
                              onClick={() =>
                                handleRefundPayment(
                                  latestPayment.id,
                                  refundableAmount,
                                  entry.queueNumber,
                                  entry.patient.fullName,
                                )
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 disabled:opacity-50"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {refundingId === latestPayment.id ? 'Refunding...' : 'Refund'}
                            </button>
                          )}
                          {entry.status === 'SKIPPED' && isPaid && (
                            <button
                              type="button"
                              onClick={() =>
                                queueAction(
                                  entry.id,
                                  'recall',
                                  `Recalled Queue #${entry.queueNumber}.`,
                                )
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-blue-50 px-2.5 text-xs font-semibold text-blue-700"
                            >
                              <RotateCcw className="h-3.5 w-3.5" /> Recall
                            </button>
                          )}
                          {entry.status === 'BOOKED' && totalPaid <= 0 && !isRefunded && (
                            <button
                              type="button"
                              onClick={() =>
                                cancelAppointment(entry.appointment.id, entry.queueNumber)
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-700"
                            >
                              <Ban className="h-3.5 w-3.5" /> Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Queue Table (md+) */}
              <div className="hidden flex-1 overflow-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wide text-[#64748b]">
                    <tr>
                      <th className="px-3 py-2">No.</th>
                      <th className="px-3 py-2">Patient</th>
                      <th className="px-3 py-2">Queue Status</th>
                      <th className="px-3 py-2">Payment</th>
                      <th className="px-3 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9]">
                    {queueEntries.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-12 text-center text-xs text-[#64748b]">
                          {activeSession
                            ? 'No patients in this session queue yet. Register a walk-in or scan a QR token above.'
                            : "Select a doctor session above or open Today's Doctors to activate a session."}
                        </td>
                      </tr>
                    ) : (
                      queueEntries.map((entry: any) => {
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
                        const latestPayment = settledPayments[0] || null;
                        const latestRefundedSoFar = (latestPayment?.refunds || []).reduce(
                          (s: number, r: any) => s + Number(r.amount),
                          0,
                        );
                        const refundableAmount = latestPayment
                          ? Math.max(0, Number(latestPayment.amount) - latestRefundedSoFar)
                          : 0;
                        const isPaid = totalPaid > 0 && balanceDue <= 0;
                        const isPartial = totalPaid > 0 && balanceDue > 0;
                        const isRefunded = Boolean(refundedPayment) && totalPaid === 0;

                        return (
                          <tr key={entry.id} className="hover:bg-[#f8fafc]">
                            <td className="whitespace-nowrap px-3 py-2.5 font-bold text-[#111827]">
                              <div className="text-sm">#{entry.queueNumber}</div>
                              {entry.status === 'WAITING' && waitingOrderMap.has(entry.id) && (
                                <span className="mt-0.5 inline-block rounded bg-[#e9f7f3] px-1.5 py-0.5 text-[10px] font-semibold text-[#1d5c53]">
                                  Call #{waitingOrderMap.get(entry.id)}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-[#111827]">
                                {entry.patient.fullName}
                              </div>
                              <div className="text-[11px] text-[#64748b]">
                                {entry.patient.mobile} · {entry.appointment.bookingSource}
                              </div>
                              <div className="font-mono text-[10px] text-[#94a3b8]">
                                {entry.appointment.qrToken}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  entry.status === 'WAITING'
                                    ? 'bg-[#e9f7f3] text-[#1d5c53]'
                                    : entry.status === 'BOOKED'
                                      ? 'bg-amber-100 text-amber-800'
                                      : entry.status === 'IN_CONSULTATION' ||
                                          entry.status === 'CALLED'
                                        ? 'bg-blue-100 text-blue-800'
                                        : entry.status === 'CANCELLED' ||
                                            entry.status === 'NO_SHOW'
                                          ? 'bg-rose-100 text-rose-800'
                                          : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {entry.status === 'BOOKED' ? 'BOOKED (Not in Queue)' : entry.status}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              {isPaid ? (
                                <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                  PAID ({latestMethod})
                                </span>
                              ) : isPartial ? (
                                <div className="space-y-0.5">
                                  <span className="inline-flex rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                                    DEPOSIT · LKR {totalPaid.toLocaleString()}
                                  </span>
                                  <div className="text-[10px] font-semibold text-rose-700">
                                    Bal: LKR {balanceDue.toLocaleString()}
                                  </div>
                                </div>
                              ) : isRefunded ? (
                                <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                  REFUNDED
                                </span>
                              ) : (
                                <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                                  UNPAID · LKR {totalPayable.toLocaleString()}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1">
                                {balanceDue > 0 && !isRefunded && entry.status !== 'CANCELLED' && (
                                  <button
                                    type="button"
                                    disabled={collectingId === entry.appointment.id}
                                    onClick={() =>
                                      handleCollectPayment(
                                        entry.appointment.id,
                                        entry.queueNumber,
                                        entry.status === 'BOOKED' || entry.status === 'SKIPPED',
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md bg-[#2f7f73] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#25685e] disabled:opacity-50"
                                  >
                                    <Banknote className="h-3 w-3" />
                                    {isPartial ? 'Pay Bal' : 'Pay'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={printingId === `${entry.appointment.id}:CHANNELING_CHIT`}
                                  onClick={() => openReceipt(entry.appointment.id, 'CHANNELING_CHIT')}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2 py-1 text-[11px] font-medium text-[#334155] hover:bg-[#f8fafc]"
                                  title="Print 80mm Channeling Chit"
                                >
                                  <Printer className="h-3 w-3" /> Chit
                                </button>
                                {isPaid && (
                                  <button
                                    type="button"
                                    disabled={printingId === `${entry.appointment.id}:PAYMENT_RECEIPT`}
                                    onClick={() => openReceipt(entry.appointment.id, 'PAYMENT_RECEIPT')}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#9fd3c9] bg-[#eefaf7] px-2 py-1 text-[11px] font-semibold text-[#1d5c53] hover:bg-[#dff4ee]"
                                    title="Print 80mm Payment Receipt"
                                  >
                                    <Receipt className="h-3 w-3" /> Receipt
                                  </button>
                                )}
                                {latestPayment && refundableAmount > 0 && !isRefunded && (
                                  <button
                                    type="button"
                                    disabled={refundingId === latestPayment.id}
                                    onClick={() =>
                                      handleRefundPayment(
                                        latestPayment.id,
                                        refundableAmount,
                                        entry.queueNumber,
                                        entry.patient.fullName,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                    title="Refund payment"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    {refundingId === latestPayment.id ? 'Refunding...' : 'Refund'}
                                  </button>
                                )}
                                {entry.status === 'SKIPPED' && isPaid && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      queueAction(
                                        entry.id,
                                        'recall',
                                        `Recalled Queue #${entry.queueNumber}.`,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                                  >
                                    <RotateCcw className="h-3 w-3" /> Recall
                                  </button>
                                )}
                                {entry.status === 'BOOKED' && totalPaid <= 0 && !isRefunded && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      cancelAppointment(entry.appointment.id, entry.queueNumber)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                                  >
                                    <Ban className="h-3 w-3" /> Cancel
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* RIGHT (260px): Live Low Stock Alerts + Online Booking Notifications Sidebar */}
            <aside
              className={`${
                mobileDeskTab === 'stock' ? 'flex' : 'hidden lg:flex'
              } w-full shrink-0 flex-col gap-3 lg:w-[260px] lg:min-h-0`}
            >
              {/* Layer 1: Low Stock (when enabled) */}
              {showStockSidebar && (
                <div className="flex max-h-[46%] flex-col overflow-hidden rounded-xl border border-[#e2e8f0] bg-white p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#111827]">Low Stock</h2>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        (stockAlerts.lowStockCount || 0) + (stockAlerts.outOfStockCount || 0) > 0
                          ? 'bg-[#fdecc8] text-[#7c4a03]'
                          : 'bg-[#e9f7f3] text-[#1d5c53]'
                      }`}
                    >
                      {stockAlerts.lowStockItems?.length ?? 0}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#64748b]">
                    {stockAlerts.totalItems} items tracked ·{' '}
                    {stockAlerts.receptionStockUpdateEnabled ? 'update enabled' : 'read-only'}
                  </p>

                  {stockAlerts.receptionStockUpdateEnabled && (
                    <Link
                      href="/admin?tab=inventory"
                      className="mt-2 inline-flex items-center justify-center rounded-lg border border-[#9fd3c9] bg-[#eefaf7] px-2.5 py-1.5 text-xs font-semibold text-[#1d5c53] hover:bg-[#dff4ee]"
                    >
                      Update Stock →
                    </Link>
                  )}

                  {stockAlerts.expiringSoonCount > 0 && (
                    <div className="mt-2 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] font-semibold text-orange-800">
                      {stockAlerts.expiringSoonCount} batch(es) expiring soon
                    </div>
                  )}

                  <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto">
                    {stockAlerts.lowStockItems?.length > 0 ? (
                      stockAlerts.lowStockItems.map((item: any) => (
                        <div
                          key={item.id}
                          className={`rounded-lg border px-2.5 py-2 text-xs ${
                            item.isOutOfStock
                              ? 'border-[#f3b4b4] bg-[#fef1f1] text-rose-900'
                              : 'border-[#f0d58a] bg-[#fff8e6] text-[#7c4a03]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold leading-snug">
                              {item.name} {item.strength || ''}
                            </span>
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          </div>
                          <div className="mt-1 text-[11px] font-medium">
                            {item.isOutOfStock
                              ? 'Out of stock (0 left)'
                              : `${item.usableQty} ${item.baseUnit}s left`}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-lg border border-[#bfe3da] bg-[#eefaf7] px-3 py-3 text-xs font-medium text-[#1d5c53]">
                        All stocked. No low items.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Layer 2: Live Online Booking Notifications */}
              <div className="flex min-h-[220px] flex-1 flex-col overflow-hidden rounded-xl border border-[#e2e8f0] bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Bell
                      className={`h-4 w-4 ${
                        unreadOnlineCount > 0 ? 'text-[#2f7f73]' : 'text-[#64748b]'
                      }`}
                    />
                    <h2 className="text-sm font-bold text-[#111827]">Notifications</h2>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setNotifSoundEnabled((v) => !v)}
                      title={notifSoundEnabled ? 'Mute sound alert' : 'Unmute sound alert'}
                      className="rounded p-1 text-[#64748b] hover:bg-slate-100 hover:text-[#111827]"
                    >
                      {notifSoundEnabled ? (
                        <Volume2 className="h-3.5 w-3.5" />
                      ) : (
                        <VolumeX className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        unreadOnlineCount > 0
                          ? 'bg-[#2f7f73] text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {unreadOnlineCount}
                    </span>
                  </div>
                </div>

                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#64748b]">
                  <span>Online bookings (24h)</span>
                  {unreadOnlineCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotifsSeen}
                      className="font-semibold text-[#2f7f73] hover:underline"
                    >
                      Mark read
                    </button>
                  )}
                </div>

                <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto">
                  {onlineNotifs.length > 0 ? (
                    onlineNotifs.map((n) => {
                      const isUnread = !seenNotifIds.includes(n.id);
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            markNotifSeen(n.id);
                            if (n.sessionId && sessions.some((s) => s.id === n.sessionId)) {
                              setSelectedSessionId(n.sessionId);
                            }
                            setMobileDeskTab('queue');
                          }}
                          className={`w-full rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                            isUnread
                              ? 'border-[#8fd1c4] bg-[#eefaf7] hover:bg-[#e1f5ef]'
                              : 'border-[#e2e8f0] bg-[#f8fafc] hover:bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <span className="font-bold text-[#111827] leading-snug">
                              {n.patientName}
                              {n.queueNumber !== null ? ` (#${n.queueNumber})` : ''}
                            </span>
                            {isUnread && (
                              <span className="shrink-0 rounded bg-[#2f7f73] px-1.5 py-0.5 text-[9px] font-bold text-white">
                                NEW
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-[11px] font-medium text-[#334155]">
                            {n.doctorName}
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[#64748b]">
                            <span>{n.patientMobile}</span>
                            <span>
                              {new Date(n.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="rounded-lg border border-dashed border-[#cbd5e1] bg-[#f8fafc] px-3 py-4 text-center text-[11px] text-[#64748b]">
                      No online appointments yet today. New bookings will appear here automatically.
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </main>
      ) : activeView === 'doctors' ? (
        /* ================================================================= */
        /* VIEW 2: 7-DAY DOCTORS SCHEDULE (CURRENT WEEK OVERRIDES)           */
        /* ================================================================= */
        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 pb-24 lg:pb-4">
          {/* Header Toolbar */}
          <section className="rounded-xl border border-[#e2e8f0] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111827]">
                  Who is in? ({next7Days.find((d) => d.iso === selectedScheduleDate)?.label || selectedScheduleDate})
                </h2>
                <p className="text-xs text-[#64748b]">
                  Pick any of the next 7 days to add, change, or cancel doctors for online booking.{' '}
                  {selectedDateSessions.length} session(s) on this day.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={generatingWeek}
                  onClick={handleGenerateNext7Days}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#9fd3c9] bg-[#eefaf7] px-3 py-1.5 font-semibold text-[#1d5c53] hover:bg-[#dff4ee] disabled:opacity-50"
                >
                  <CalendarCheck className="h-3.5 w-3.5" />
                  {generatingWeek ? 'Applying...' : 'Load Weekly Timetable (7d)'}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveView('timetable')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#cbd5e1] bg-white px-3 py-1.5 font-semibold text-[#334155] hover:bg-[#f8fafc]"
                >
                  Edit Weekly Timetable
                </button>

                <div className="relative w-full sm:w-44">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
                  <input
                    value={doctorSearch}
                    onChange={(e) => setDoctorSearch(e.target.value)}
                    placeholder="Search doctor..."
                    className="w-full rounded-lg border border-[#cbd5e1] py-1.5 pl-8 pr-2.5 text-xs focus:border-[#2f7f73] focus:outline-none"
                  />
                </div>

                <label
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-1 text-[#475569]"
                  title="Leave empty for no booking limit"
                >
                  <span>Max</span>
                  <input
                    type="number"
                    min={0}
                    value={maxPatients}
                    onChange={(e) => setMaxPatients(e.target.value)}
                    placeholder="∞"
                    className="w-14 rounded border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-center font-semibold text-[#111827]"
                  />
                </label>

                <select
                  value={sessionPaymentPolicy}
                  onChange={(e) => setSessionPaymentPolicy(e.target.value as any)}
                  className="rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1.5 font-medium text-[#111827]"
                  title="Online Payment Policy"
                >
                  <option value="PAY_AT_RECEPTION">Pay at Reception</option>
                  <option value="DEPOSIT">Online Deposit</option>
                  <option value="FULL_PAYMENT">Online Full Payment</option>
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setDraftDefaultTimes(defaultTimes);
                    setDefaultTimesError('');
                    setShowDefaultTimesEditor((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition ${
                    showDefaultTimesEditor
                      ? 'border-[#2f7f73] bg-[#e9f7f3] text-[#1d5c53]'
                      : 'border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#f8fafc]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Default times
                </button>

                <button
                  type="button"
                  onClick={() => setActiveView('desk')}
                  className="rounded-lg bg-[#2f7f73] px-3.5 py-1.5 font-bold text-white hover:bg-[#25685e]"
                >
                  Done, open desk
                </button>
              </div>
            </div>

            {/* 7-Day Date Strip */}
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {next7Days.map((day) => {
                const count = sessions.filter((s) => getSessionIsoDate(s) === day.iso).length;
                const active = selectedScheduleDate === day.iso;
                return (
                  <button
                    key={day.iso}
                    type="button"
                    onClick={() => setSelectedScheduleDate(day.iso)}
                    className={`flex min-w-[94px] shrink-0 flex-col items-center rounded-xl border px-3 py-2 text-center transition ${
                      active
                        ? 'border-[#2f7f73] bg-[#2f7f73] text-white shadow-sm'
                        : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155] hover:border-[#cbd5e1] hover:bg-white'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-semibold uppercase ${
                        active ? 'text-teal-100' : 'text-[#64748b]'
                      }`}
                    >
                      {day.isToday ? 'Today' : day.weekday}
                    </span>
                    <span className="text-base font-extrabold leading-tight">
                      {day.dayNum}{' '}
                      <span className="text-[11px] font-semibold opacity-80">{day.monthShort}</span>
                    </span>
                    <span
                      className={`mt-1 rounded-full px-2 py-0.2 text-[10px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : count > 0
                            ? 'bg-[#e9f7f3] text-[#1d5c53]'
                            : 'bg-slate-200/70 text-slate-500'
                      }`}
                    >
                      {count} {count === 1 ? 'session' : 'sessions'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Expandable Default Times Editor */}
            {showDefaultTimesEditor && (
              <div className="mt-3 rounded-xl border border-[#bfe3da] bg-[#eefaf7] p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    {SLOT_META.map((slot) => (
                      <div key={slot.key} className="flex items-center gap-1.5">
                        <span className="font-bold text-[#1d5c53]">{slot.shortLabel}</span>
                        <input
                          type="time"
                          value={draftDefaultTimes[slot.key].start}
                          onChange={(e) =>
                            setDraftDefaultTimes((prev) => ({
                              ...prev,
                              [slot.key]: { ...prev[slot.key], start: e.target.value },
                            }))
                          }
                          className="rounded border border-[#9fd3c9] bg-white px-2 py-1 text-xs"
                        />
                        <span className="text-[#475569]">–</span>
                        <input
                          type="time"
                          value={draftDefaultTimes[slot.key].end}
                          onChange={(e) =>
                            setDraftDefaultTimes((prev) => ({
                              ...prev,
                              [slot.key]: { ...prev[slot.key], end: e.target.value },
                            }))
                          }
                          className="rounded border border-[#9fd3c9] bg-white px-2 py-1 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={saveDefaultTimes}
                      className="rounded-lg bg-[#2f7f73] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#25685e]"
                    >
                      Save defaults
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDefaultTimesEditor(false)}
                      className="rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
                {defaultTimesError && (
                  <p className="mt-2 text-xs font-semibold text-rose-700">{defaultTimesError}</p>
                )}
              </div>
            )}
          </section>

          {/* Doctor Card Grid (for Selected Date) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredDoctors.map((doc) => {
              const docSessions = selectedDateSessions.filter((s) => s.doctorId === doc.id);
              const isInToday = docSessions.some((s) => s.status !== 'CLOSED');
              const specialtyText =
                doc.specialties?.map((sp: any) => sp.specialty?.name).join(', ') || 'General';
              const customTime = getCustomTime(doc.id);
              const customSessions = docSessions.filter(
                (s) => !SLOT_META.some((m) => m.apiLabel === s.label),
              );

              return (
                <div
                  key={doc.id}
                  className={`flex flex-col justify-between gap-3 rounded-xl p-3.5 transition ${
                    isInToday
                      ? 'border-2 border-[#2f7f73] bg-[#f3fbf9]'
                      : 'border border-[#e2e8f0] bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#111827]">{doc.fullName}</h3>
                        <p className="text-xs text-[#64748b]">
                          {specialtyText} ·{' '}
                          <span className={isInToday ? 'font-semibold text-[#1d5c53]' : ''}>
                            {docSessions.length > 0
                              ? `${docSessions.length} session(s) today`
                              : 'Not in today'}
                          </span>
                        </p>
                      </div>
                      {isInToday && (
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2f7f73] text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>

                    {/* 1-Tap Morning / Noon / Evening Slot Buttons */}
                    <div className="mt-3 grid grid-cols-3 gap-1.5">
                      {SLOT_META.map((slot) => {
                        const existing = docSessions.find((s) => s.label === slot.apiLabel);
                        const active = Boolean(existing && existing.status !== 'CLOSED');
                        const isPaused = existing?.status === 'PAUSED';
                        const isBusy = busySlotKey === `${doc.id}:${slot.key}`;
                        const slotRange = existing
                          ? formatSessionTimeRange(existing)
                          : `${formatShortTime(defaultTimes[slot.key].start)}–${formatShortTime(defaultTimes[slot.key].end)}`;

                        return (
                          <button
                            key={slot.key}
                            type="button"
                            disabled={isBusy}
                            onClick={() => toggleDoctorSlot(doc, slot.key)}
                            className={`flex flex-col items-center rounded-lg border px-1.5 py-2 text-center transition disabled:opacity-50 ${
                              active
                                ? isPaused
                                  ? 'border-amber-400 bg-amber-50 text-amber-900'
                                  : 'border-[#2f7f73] bg-[#2f7f73] text-white'
                                : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155] hover:border-[#9fd3c9] hover:bg-[#eefaf7]'
                            }`}
                          >
                            <span className="text-[11px] font-bold">
                              {slot.shortLabel}
                              {isPaused ? ' (Paused)' : ''}
                            </span>
                            <span
                              className={`mt-0.5 text-[10px] ${
                                active && !isPaused ? 'text-white/90' : 'text-[#64748b]'
                              }`}
                            >
                              {slotRange}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Edit Max Limit for Active Slots on this Date */}
                    {docSessions.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {docSessions.map((ds) => {
                          const isEditingThis = editingMaxSessionId === ds.id;
                          return (
                            <div
                              key={ds.id}
                              className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-2 py-1.5 text-[11px]"
                            >
                              {isEditingThis ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    void saveSessionMaxLimit(ds.id, editMaxValue);
                                  }}
                                  className="flex flex-wrap items-center gap-1"
                                >
                                  <span className="font-semibold text-[#1d5c53]">{ds.label}:</span>
                                  <input
                                    type="number"
                                    min={0}
                                    value={editMaxValue}
                                    onChange={(e) => setEditMaxValue(e.target.value)}
                                    placeholder="No limit"
                                    className="w-16 rounded border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-[11px]"
                                  />
                                  <button
                                    type="submit"
                                    disabled={savingMax}
                                    className="rounded bg-[#2f7f73] px-2 py-0.5 font-semibold text-white hover:bg-[#25685e]"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingMaxSessionId(null)}
                                    className="rounded border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-[#475569]"
                                  >
                                    ×
                                  </button>
                                </form>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate font-medium text-[#334155]">
                                    {ds.label} ({formatSessionTimeRange(ds)})
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMaxSessionId(ds.id);
                                      setEditMaxValue(
                                        ds.maxPatients > 0 ? String(ds.maxPatients) : '',
                                      );
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#1d5c53] hover:bg-[#eefaf7]"
                                    title="Edit max booking limit (leave empty for unlimited)"
                                  >
                                    <Pencil className="h-2.5 w-2.5" />
                                    {ds.maxPatients > 0 ? `Max ${ds.maxPatients}` : 'No limit'}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Active Custom Sessions (if any) */}
                    {customSessions.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {customSessions.map((cs) => (
                          <button
                            key={cs.id}
                            type="button"
                            disabled={busySlotKey === cs.id}
                            onClick={() => removeOrPauseSession(cs)}
                            title={
                              (cs.bookedCount || 0) === 0
                                ? 'Click to remove custom session'
                                : 'Click to pause/resume custom session'
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[#9fd3c9] bg-[#e9f7f3] px-2 py-0.5 text-[11px] font-semibold text-[#1d5c53] hover:bg-[#d8f1ea]"
                          >
                            <span>
                              {formatSessionTimeRange(cs)}
                              {cs.status === 'PAUSED' ? ' (Paused)' : ''}
                            </span>
                            <X className="h-3 w-3" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Inline Custom Time Row */}
                  <div className="border-t border-[#e2e8f0]/80 pt-2.5">
                    <div className="flex items-center gap-1 text-[11px]">
                      <span className="shrink-0 font-semibold text-[#64748b]">Custom</span>
                      <input
                        type="time"
                        value={customTime.start}
                        onChange={(e) => setCustomTime(doc.id, 'start', e.target.value)}
                        className="min-w-0 flex-1 rounded border border-[#cbd5e1] bg-white px-1 py-0.5 text-[11px]"
                      />
                      <span className="text-[#94a3b8]">to</span>
                      <input
                        type="time"
                        value={customTime.end}
                        onChange={(e) => setCustomTime(doc.id, 'end', e.target.value)}
                        className="min-w-0 flex-1 rounded border border-[#cbd5e1] bg-white px-1 py-0.5 text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={busySlotKey === `${doc.id}:custom`}
                        onClick={() => addCustomSession(doc)}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[#111827] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" /> Add
                      </button>
                    </div>
                    {customTimeErrors[doc.id] && (
                      <p className="mt-1 text-[11px] font-semibold text-rose-700">
                        {customTimeErrors[doc.id]}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredDoctors.length === 0 && (
              <div className="col-span-full rounded-xl border border-[#e2e8f0] bg-white p-8 text-center text-sm text-[#64748b]">
                {doctors.length === 0
                  ? 'No doctors registered yet. Add doctors in the Admin Portal.'
                  : 'No doctors match your search.'}
              </div>
            )}
          </div>
        </main>
      ) : (
        /* ================================================================= */
        /* VIEW 3: WEEKLY TIMETABLE (DEFAULT RECURRING WEEKLY SCHEDULE)      */
        /* ================================================================= */
        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 pb-24 lg:pb-4">
          <section className="rounded-xl border border-[#e2e8f0] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111827]">
                  Default Weekly Timetable ({DOW_LABELS[selectedDow].full})
                </h2>
                <p className="text-xs text-[#64748b]">
                  Set each doctor&apos;s regular weekly days once, then click{' '}
                  <strong>Apply to Next 7 Days</strong> to populate online booking automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={generatingWeek}
                  onClick={handleGenerateNext7Days}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f7f73] px-3.5 py-1.5 font-bold text-white hover:bg-[#25685e] disabled:opacity-50"
                >
                  <CalendarCheck className="h-3.5 w-3.5" />
                  {generatingWeek ? 'Applying...' : 'Apply to Next 7 Days'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('doctors')}
                  className="rounded-lg border border-[#cbd5e1] bg-white px-3 py-1.5 font-semibold text-[#334155] hover:bg-[#f8fafc]"
                >
                  Back to 7-Day Doctors
                </button>
              </div>
            </div>

            {/* Day-of-Week Strip (Sun..Sat) */}
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {DOW_LABELS.map((d) => {
                const count = weeklySchedules.filter((s) => s.dayOfWeek === d.dow && s.isActive).length;
                const active = selectedDow === d.dow;
                return (
                  <button
                    key={d.dow}
                    type="button"
                    onClick={() => setSelectedDow(d.dow)}
                    className={`flex min-w-[90px] shrink-0 flex-col items-center rounded-xl border px-3 py-2 text-center transition ${
                      active
                        ? 'border-[#111827] bg-[#111827] text-white shadow-sm'
                        : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155] hover:border-[#cbd5e1] hover:bg-white'
                    }`}
                  >
                    <span className="text-sm font-bold">{d.short}</span>
                    <span
                      className={`mt-1 rounded-full px-2 py-0.2 text-[10px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : count > 0
                            ? 'bg-[#e9f7f3] text-[#1d5c53]'
                            : 'bg-slate-200/70 text-slate-500'
                      }`}
                    >
                      {count} {count === 1 ? 'slot' : 'slots'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Doctor Cards for Selected Day of Week */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredDoctors.map((doc) => {
              const dayRules = weeklySchedules.filter(
                (sch) => sch.doctorId === doc.id && sch.dayOfWeek === selectedDow && sch.isActive,
              );
              const customRules = dayRules.filter(
                (sch) => !SLOT_META.some((m) => m.apiLabel === sch.label),
              );
              const customTime = getCustomTime(doc.id);
              const specialtyText =
                doc.specialties?.map((sp: any) => sp.specialty?.name).join(', ') || 'General';

              return (
                <div
                  key={doc.id}
                  className={`flex flex-col justify-between rounded-xl border bg-white p-3.5 transition ${
                    dayRules.length > 0
                      ? 'border-[#2f7f73] bg-[#f7fcfb] ring-1 ring-[#2f7f73]/25'
                      : 'border-[#e2e8f0]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[#111827]">
                          {doc.fullName}
                        </div>
                        <div className="truncate text-[11px] text-[#64748b]">
                          {specialtyText} · {dayRules.length} slot(s) every{' '}
                          {DOW_LABELS[selectedDow].short}
                        </div>
                      </div>
                      {dayRules.length > 0 && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2f7f73] text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>

                    {/* Morning / Noon / Evening Weekly Toggle Buttons */}
                    <div className="mt-3 grid grid-cols-3 gap-1.5">
                      {SLOT_META.map((slot) => {
                        const existing = dayRules.find((sch) => sch.label === slot.apiLabel);
                        const busyKey = `wk:${doc.id}:${selectedDow}:${slot.key}`;
                        const t = defaultTimes[slot.key];
                        return (
                          <button
                            key={slot.key}
                            type="button"
                            disabled={busySlotKey === busyKey}
                            onClick={() => toggleWeeklySlot(doc, slot.key)}
                            className={`flex flex-col items-center rounded-lg border px-1.5 py-2 text-center transition disabled:opacity-50 ${
                              existing
                                ? 'border-[#2f7f73] bg-[#2f7f73] text-white shadow-sm'
                                : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155] hover:border-[#9fd3c9] hover:bg-[#eefaf7]'
                            }`}
                          >
                            <span className="text-[11px] font-bold">{slot.shortLabel}</span>
                            <span
                              className={`mt-0.5 text-[9.5px] ${
                                existing ? 'text-teal-100' : 'text-[#64748b]'
                              }`}
                            >
                              {existing
                                ? `${formatShortTime(existing.expectedStartTime)}–${formatShortTime(existing.sessionEndTime)}`
                                : `${formatShortTime(t.start)}–${formatShortTime(t.end)}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom Weekly Slots List */}
                    {customRules.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {customRules.map((sch) => (
                          <span
                            key={sch.id}
                            className="inline-flex items-center gap-1 rounded-md border border-[#9fd3c9] bg-[#eefaf7] px-2 py-0.5 text-[10px] font-semibold text-[#1d5c53]"
                          >
                            {formatShortTime(sch.expectedStartTime)}–
                            {formatShortTime(sch.sessionEndTime)}
                            <button
                              type="button"
                              onClick={() => removeWeeklySchedule(sch.id, sch.label, doc.fullName)}
                              className="text-rose-700 hover:text-rose-900"
                              title="Remove weekly slot"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Add Custom Weekly Time */}
                  <div className="mt-3 border-t border-[#f1f5f9] pt-2.5">
                    <div className="flex items-center gap-1 text-[11px]">
                      <span className="shrink-0 font-semibold text-[#64748b]">Custom</span>
                      <input
                        type="time"
                        value={customTime.start}
                        onChange={(e) => setCustomTime(doc.id, 'start', e.target.value)}
                        className="min-w-0 flex-1 rounded border border-[#cbd5e1] bg-white px-1 py-0.5 text-[11px]"
                      />
                      <span className="text-[#94a3b8]">to</span>
                      <input
                        type="time"
                        value={customTime.end}
                        onChange={(e) => setCustomTime(doc.id, 'end', e.target.value)}
                        className="min-w-0 flex-1 rounded border border-[#cbd5e1] bg-white px-1 py-0.5 text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={busySlotKey === `wk:${doc.id}:${selectedDow}:custom`}
                        onClick={() => addWeeklyCustomSlot(doc)}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[#111827] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" /> Add
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      )}

      {/* ===== MULTI-COPY PAPER TEAR & NEXT-COPY BAR ===== */}
      {multiCopyJob && (
        <div className="fixed bottom-4 left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 rounded-2xl border-2 border-[#2f7f73] bg-white p-4 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1d5c53]">
                <Printer className="h-4 w-4 shrink-0" />
                <span>
                  Copy {multiCopyJob.printedCopies} of {multiCopyJob.totalCopies} Printed — Tear Off
                  Paper Cleanly
                </span>
              </div>
              <p className="mt-1 text-xs text-[#475569]">
                {multiCopyJob.copyMode === 'WAIT_CONFIRM' ? (
                  <>
                    Tear off copy {multiCopyJob.printedCopies}, then click{' '}
                    <strong>
                      Print Copy {multiCopyJob.printedCopies + 1}
                    </strong>{' '}
                    or press <strong>Enter / Space</strong>.
                  </>
                ) : (
                  <>
                    Printing Copy {multiCopyJob.printedCopies + 1} of {multiCopyJob.totalCopies}{' '}
                    automatically in{' '}
                    <strong className="text-[#111827]">{multiCopyJob.secondsLeft}s</strong>…
                  </>
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={multiCopyJob.printingNext}
                onClick={() => void triggerNextMultiCopy(multiCopyJob)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f7f73] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#25685e] disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5" />
                {multiCopyJob.printingNext
                  ? 'Printing...'
                  : `Print Copy ${multiCopyJob.printedCopies + 1} Now`}
              </button>
              <button
                type="button"
                onClick={() => setMultiCopyJob(null)}
                className="rounded-lg border border-[#e2e8f0] px-2.5 py-2 text-xs font-semibold text-[#475569] hover:bg-[#f8fafc]"
              >
                Skip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== CANCEL DOCTOR SESSION MODAL (WITH OPTIONAL NEW TIME FOR SMS) ===== */}
      {showCancelSessionModal && activeSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleConfirmCancelSession}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Cancel Session — {activeSession.doctor?.fullName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  All active booked patients will be cancelled and notified via SMS.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCancelSessionModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                New Available Time for Doctor (Optional)
              </label>
              <input
                value={rescheduledTimeInput}
                onChange={(e) => setRescheduledTimeInput(e.target.value)}
                placeholder="e.g. Tomorrow 5:00 PM (leave blank if no new time)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#2f7f73] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {rescheduledTimeInput.trim()
                  ? `SMS will include: "New available time: ${rescheduledTimeInput.trim()}"`
                  : 'Left blank — SMS will NOT mention any rescheduled time.'}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCancelSessionModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={cancellingSession}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {cancellingSession ? 'Cancelling & Sending SMS...' : 'Cancel Session & Send SMS'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===== MOBILE APP BOTTOM NAVIGATION BAR (< lg) ===== */}
      <nav
        aria-label="Reception Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur pb-safe lg:hidden"
      >
        <div className="grid grid-cols-4 items-stretch px-1 pt-1">
          <button
            type="button"
            onClick={() => {
              setActiveView('desk');
              setMobileDeskTab('queue');
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
              activeView === 'desk' && mobileDeskTab === 'queue'
                ? 'text-[#1d5c53]'
                : 'text-slate-500 active:bg-slate-100'
            }`}
          >
            <div
              className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
                activeView === 'desk' && mobileDeskTab === 'queue'
                  ? 'bg-[#e9f7f3] text-[#1d5c53]'
                  : ''
              }`}
            >
              <Users className="h-4 w-4" />
              {liveWaitingCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2f7f73] px-1 text-[9px] font-bold text-white">
                  {liveWaitingCount}
                </span>
              )}
            </div>
            <span>Queue</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('desk');
              setMobileDeskTab('book');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
              activeView === 'desk' && mobileDeskTab === 'book'
                ? 'text-[#1d5c53]'
                : 'text-slate-500 active:bg-slate-100'
            }`}
          >
            <div
              className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                activeView === 'desk' && mobileDeskTab === 'book'
                  ? 'bg-[#e9f7f3] text-[#1d5c53]'
                  : ''
              }`}
            >
              <UserPlus className="h-4 w-4" />
            </div>
            <span>New Book</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('doctors')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
              activeView === 'doctors'
                ? 'text-[#1d5c53]'
                : 'text-slate-500 active:bg-slate-100'
            }`}
          >
            <div
              className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                activeView === 'doctors' ? 'bg-[#e9f7f3] text-[#1d5c53]' : ''
              }`}
            >
              <CalendarCheck className="h-4 w-4" />
            </div>
            <span>Doctors</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('desk');
              setMobileDeskTab('stock');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
              activeView === 'desk' && mobileDeskTab === 'stock'
                ? 'text-[#1d5c53]'
                : 'text-slate-500 active:bg-slate-100'
            }`}
          >
            <div
              className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
                activeView === 'desk' && mobileDeskTab === 'stock'
                  ? 'bg-[#e9f7f3] text-[#1d5c53]'
                  : ''
              }`}
            >
              <Bell className="h-4 w-4" />
              {unreadOnlineCount +
                (showStockSidebar
                  ? (stockAlerts?.lowStockCount || 0) + (stockAlerts?.outOfStockCount || 0)
                  : 0) >
                0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2f7f73] px-1 text-[9px] font-bold text-white">
                  {unreadOnlineCount +
                    (showStockSidebar
                      ? (stockAlerts?.lowStockCount || 0) + (stockAlerts?.outOfStockCount || 0)
                      : 0)}
                </span>
              )}
            </div>
            <span>Alerts</span>
          </button>
        </div>
      </nav>

      {/* ===== MODALS ===== */}
      <ThermalReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
      <PatientDirectoryModal
        open={showDirectory}
        onClose={() => setShowDirectory(false)}
        onSelectForBooking={(patient) => {
          setSelectedPatient(patient);
          setPatientName(patient.fullName);
          setPatientMobile(patient.mobile);
          setActiveView('desk');
          setMobileDeskTab('book');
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
