'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { Printer } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import type { LandingPageConfig } from '@/components/admin/CustomizeWebsiteTab';

const DEFAULT_LANDING: LandingPageConfig = {
  heroTitle: 'Gentle care starts with an easy booking',
  heroSubtitle:
    'Choose your day, pick your doctor and get your queue number. Wait comfortably, knowing your place.',
  doctorsCount: 10,
  doctorsLabel: 'Doctors',
  patientsCount: 500,
  patientsLabel: 'Patients',
  doctorsHeading: 'Doctors you can channel',
  doctorsSubheading: 'See who consults at our center, then book your session.',
  doctorProfiles: [],
  stepsHeading: 'Three calm steps',
  steps: [
    {
      title: 'Pick a session',
      description: 'Choose a day, then your doctor. The fee is shown before you book.',
    },
    {
      title: 'Add patient details',
      description: 'Only a name and mobile number are needed. Age is optional.',
    },
    {
      title: 'Get your queue number',
      description: 'Keep it with you and track your booking any time.',
    },
  ],
  trackHeading: 'Already booked?',
  trackSubheading: 'Check your booking before you leave home.',
  visitHeading: 'Visit us',
  clinicAddress: 'Near Bus Stand, Kalawana',
  clinicPhone: '045 22 55 005',
  clinicHours: 'Open daily · 8:00 AM – 9:00 PM',
  clinicEmail: 'info@sethsaclinic.lk',
  footerTagline: 'Calm care and easy doctor booking.',
  designerName: 'PRINT X ADS . LK',
  designerUrl: 'https://www.printxads.lk',
};

interface PublicSession {
  id: string;
  label: string;
  sessionDate: string;
  expectedStartTime: string;
  sessionEndTime?: string;
  maxPatients: number;
  bookedCount: number;
  delayMinutes?: number;
  onlinePaymentPolicy?: 'PAY_AT_RECEPTION' | 'DEPOSIT' | 'FULL_PAYMENT';
  status: string;
  branch: { id: string; name: string; code: string; address?: string; phone?: string };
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

interface LookupResult {
  appointmentId?: string;
  channelChitNumber: string;
  qrToken: string;
  bookingStatus: string;
  queueNumber: number | null;
  queueStatus: string | null;
  estimatedTime: string;
  currentQueueNumber: number | null;
  patientsAhead: number;
  delayMinutes: number;
  sessionStatus: string;
  sessionLabel: string;
  sessionDate: string;
  expectedStartTime: string;
  doctorName: string;
  specialty: string;
  branchName: string;
  clinicName: string;
  patientName: string;
  doctorFee: number;
  clinicServiceFee: number;
  totalPayable: number;
  paidAmount: number;
  balanceDue: number;
  paymentStatus: string;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function QrSvg({ token, size = 148 }: { token: string; size?: number }) {
  const [svg, setSvg] = useState('');

  useEffect(() => {
    if (!token) return;
    QRCode.toString(token, { type: 'svg', width: size, margin: 1 })
      .then(setSvg)
      .catch(() => setSvg(''));
  }, [token, size]);

  if (!svg) return null;
  return (
    <div
      style={{
        display: 'inline-block',
        background: '#ffffff',
        padding: 6,
        borderRadius: 12,
        width: size + 12,
        height: size + 12,
      }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getSessionIsoDate(s: PublicSession): string {
  if (typeof s.sessionDate === 'string' && s.sessionDate.length >= 10) {
    return s.sessionDate.slice(0, 10);
  }
  return new Date(s.sessionDate).toISOString().slice(0, 10);
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDayShort(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function padQueue(n: number | null | undefined): string {
  if (n === null || n === undefined) return '--';
  return String(n).padStart(2, '0');
}

export default function PatientBookingHome() {
  // Dynamic clinic branding & landing customization
  const [siteName, setSiteName] = useState('Sethsa Channeling Center');
  const [siteLogo, setSiteLogo] = useState('');
  const [landing, setLanding] = useState<LandingPageConfig>(DEFAULT_LANDING);

  // Live sessions
  const [sessions, setSessions] = useState<PublicSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDayIso, setSelectedDayIso] = useState<string>(() => toLocalIsoDate(new Date()));
  const [selectedSession, setSelectedSession] = useState<PublicSession | null>(null);

  // Patient booking form + OTP
  const [patientName, setPatientName] = useState('');
  const [patientMobile, setPatientMobile] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpToken, setOtpToken] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState('');
  const [otpDemoCode, setOtpDemoCode] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [confirmation, setConfirmation] = useState<any>(null);
  const [message, setMessage] = useState('');

  // Live tracking
  const [showTracker, setShowTracker] = useState(false);
  const [trackQuery, setTrackQuery] = useState('');
  const [trackResult, setTrackResult] = useState<LookupResult | null>(null);
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');

  // Animated stats counter (exact IntersectionObserver cubic ease-out from design)
  const [statsProgress, setStatsProgress] = useState(1);
  const statsContainerRef = useRef<HTMLElement | null>(null);
  const statsCountedRef = useRef(false);

  const next6Days = useMemo(() => {
    const out: { iso: string; label: string; isToday: boolean }[] = [];
    const base = new Date();
    base.setHours(12, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const d = new Date(base.getTime() + i * 86_400_000);
      const dayNum = d.getDate();
      const dow = d.toLocaleDateString('en-US', { weekday: 'short' });
      out.push({
        iso: toLocalIsoDate(d),
        label: i === 0 ? `Today, ${dayNum}` : `${dow} ${dayNum}`,
        isToday: i === 0,
      });
    }
    return out;
  }, []);

  async function fetchSessions() {
    try {
      const data = await apiFetch<PublicSession[]>('/schedules/public');
      setSessions(Array.isArray(data) ? data : []);
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchSessions();
    try {
      const cached = window.localStorage.getItem('cms_site_branding_v1');
      if (cached) {
        const b = JSON.parse(cached);
        if (b?.siteName?.trim()) setSiteName(b.siteName.trim());
        if (b?.faviconDataUrl?.trim()) setSiteLogo(b.faviconDataUrl.trim());
      }
      const cachedLanding = window.localStorage.getItem('cms_landing_config_v1');
      if (cachedLanding) {
        setLanding({ ...DEFAULT_LANDING, ...JSON.parse(cachedLanding) });
      }
    } catch {
      // ignore
    }
    apiFetch<{ siteName?: string; faviconDataUrl?: string }>('/branding/public')
      .then((b) => {
        if (b?.siteName?.trim()) setSiteName(b.siteName.trim());
        if (b?.faviconDataUrl?.trim()) setSiteLogo(b.faviconDataUrl.trim());
      })
      .catch(() => {});
    apiFetch<LandingPageConfig>('/branding/landing/public')
      .then((cfg) => {
        if (cfg) {
          setLanding({ ...DEFAULT_LANDING, ...cfg });
          try {
            window.localStorage.setItem('cms_landing_config_v1', JSON.stringify(cfg));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setInterval(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [otpCooldown]);

  useEffect(() => {
    const el = statsContainerRef.current;
    if (!el || statsCountedRef.current || typeof window === 'undefined' || !window.IntersectionObserver) {
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        statsCountedRef.current = true;
        let start: number | undefined;
        const tick = (now: number) => {
          if (start === undefined) start = now;
          const t = Math.min((now - start) / 1800, 1);
          setStatsProgress(1 - Math.pow(1 - t, 3));
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        setStatsProgress(0);
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  // Filter out sessions 20+ mins after end time
  const activeSessions = useMemo(() => {
    const nowMs = Date.now();
    return sessions.filter((s) => {
      const endIso = s.sessionEndTime || s.expectedStartTime;
      const endMs = new Date(endIso).getTime();
      if (Number.isNaN(endMs)) return true;
      return nowMs <= endMs + 20 * 60_000;
    });
  }, [sessions]);

  const daySessions = useMemo(() => {
    return activeSessions.filter((s) => getSessionIsoDate(s) === selectedDayIso);
  }, [activeSessions, selectedDayIso]);

  // Unique doctors for "Doctors you can channel" section
  const doctorsDirectory = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        fullName: string;
        specialty: string;
        sessionDays: string[];
        firstSession: PublicSession;
      }
    >();
    for (const s of activeSessions) {
      const existing = map.get(s.doctor.id);
      const dayLabel = formatDayShort(getSessionIsoDate(s));
      if (!existing) {
        map.set(s.doctor.id, {
          id: s.doctor.id,
          fullName: s.doctor.fullName,
          specialty: s.doctor.specialties?.[0]?.specialty?.name || 'Consultant Physician',
          sessionDays: [dayLabel],
          firstSession: s,
        });
      } else if (!existing.sessionDays.includes(dayLabel)) {
        existing.sessionDays.push(dayLabel);
      }
    }
    return Array.from(map.values());
  }, [activeSessions]);

  const clinicAddress = landing.clinicAddress || activeSessions[0]?.branch?.address || 'Near Bus Stand, Kalawana';
  const clinicPhone = landing.clinicPhone || activeSessions[0]?.branch?.phone || '045 22 55 005';
  const clinicHours = landing.clinicHours || 'Open daily · 8:00 AM – 9:00 PM';
  const clinicEmail = landing.clinicEmail || 'info@sethsaclinic.lk';

  // Merge Super Admin customized doctor cards (photos & bios) with live scheduled doctors
  const displayDoctors = useMemo(() => {
    const visibleCustom = (landing.doctorProfiles || []).filter(
      (d) => !d.hidden && d.name?.trim(),
    );
    if (visibleCustom.length > 0) {
      return visibleCustom.map((d, idx) => {
        const matchedLive = doctorsDirectory.find(
          (live) =>
            (d.doctorId && live.id === d.doctorId) ||
            live.fullName.toLowerCase() === d.name.trim().toLowerCase(),
        );
        return {
          key: d.doctorId || `custom-${idx}`,
          fullName: d.name.trim(),
          specialty: d.specialty?.trim() || matchedLive?.specialty || 'Consultant Physician',
          bio:
            d.bio?.trim() ||
            (matchedLive ? `Sessions: ${matchedLive.sessionDays.slice(0, 3).join(', ')}` : ''),
          photoDataUrl: d.photoDataUrl || '',
          firstSession: matchedLive?.firstSession || null,
        };
      });
    }
    return doctorsDirectory.map((d) => ({
      key: d.id,
      fullName: d.fullName,
      specialty: d.specialty,
      bio: `Sessions: ${d.sessionDays.slice(0, 3).join(', ')}`,
      photoDataUrl: '',
      firstSession: d.firstSession,
    }));
  }, [landing.doctorProfiles, doctorsDirectory]);

  async function handleSendOtp() {
    if (!selectedSession) {
      setMessage('Please select a doctor session first.');
      return;
    }
    if (!patientName.trim()) {
      setMessage('Please enter the patient name.');
      return;
    }
    if (!/^07\d{8}$/.test(patientMobile.replace(/\s/g, ''))) {
      setMessage('Please enter a 10-digit mobile number starting with 07.');
      return;
    }
    setSendingOtp(true);
    setMessage('');
    try {
      const res = await apiFetch<{
        otpToken: string;
        expiresInSeconds: number;
        maskedMobile: string;
        deliveryMode: 'LIVE' | 'DEMO';
        demoOtp?: string;
      }>('/appointments/public/otp/send', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSession.id,
          patientMobile: patientMobile.trim(),
        }),
      });
      setOtpToken(res.otpToken);
      setOtpSentTo(res.maskedMobile);
      setOtpDemoCode(res.demoOtp || '');
      setOtpCode('');
      setOtpCooldown(45);
      setMessage(`Enter the 6-digit OTP sent to ${res.maskedMobile}.`);
    } catch (err: any) {
      setMessage(err.message || 'Could not send OTP code.');
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleConfirm() {
    if (!selectedSession) {
      setMessage('Please select a doctor session first.');
      return;
    }
    if (!patientName.trim()) {
      setMessage('Please enter the patient name.');
      return;
    }
    if (!/^07\d{8}$/.test(patientMobile.replace(/\s/g, ''))) {
      setMessage('Please enter a 10-digit mobile number starting with 07.');
      return;
    }
    if (!otpToken) {
      await handleSendOtp();
      return;
    }
    if (otpCode.trim().length < 6) {
      setMessage('Please enter the 6-digit OTP code sent to your mobile.');
      return;
    }

    setSubmitting(true);
    setMessage('');
    try {
      const res = await apiFetch('/appointments/public/book', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSession.id,
          patientName: patientName.trim(),
          patientMobile: patientMobile.trim(),
          otpToken,
          otpCode: otpCode.trim(),
        }),
      });
      setConfirmation({
        ...res,
        doctorName: selectedSession.doctor.fullName,
        sessionLabel: selectedSession.label,
        sessionDate: selectedSession.sessionDate,
        expectedStartTime: selectedSession.expectedStartTime,
        patientName: patientName.trim(),
        patientMobile: patientMobile.trim(),
      });
      setPatientName('');
      setPatientMobile('');
      setPatientAge('');
      setOtpToken('');
      setOtpCode('');
      setOtpSentTo('');
      setOtpDemoCode('');
      setMessage('');
      fetchSessions();
    } catch (err: any) {
      setMessage(err.message || 'Could not complete booking.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTrackLookup(e: React.FormEvent) {
    e.preventDefault();
    const q = trackQuery.trim();
    if (!q) return;
    setTracking(true);
    setTrackError('');
    try {
      const data = await apiFetch<LookupResult>(
        `/appointments/public/lookup?query=${encodeURIComponent(q)}`,
      );
      setTrackResult(data);
    } catch (err: any) {
      setTrackResult(null);
      setTrackError(
        err.message || 'No booking found for this mobile number. Please check and try again.',
      );
    } finally {
      setTracking(false);
    }
  }

  function printPass(pass: {
    qrToken: string;
    queueNumber: number | null;
    channelChitNumber: string;
    doctorName: string;
    patientName: string;
    totalPayable: number;
  }) {
    QRCode.toString(pass.qrToken, { type: 'svg', width: 150, margin: 1 }).then((svg) => {
      const win = window.open('', '_blank', 'width=420,height=640');
      if (!win) return;
      win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>Arrival Pass - ${escapeHtml(pass.channelChitNumber)}</title>
  <style>
    body { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; padding: 24px; text-align: center; color: #12302d; }
    .card { border: 2px dashed #0f766e; border-radius: 18px; padding: 20px; max-width: 320px; margin: 0 auto; }
    .q { font-size: 56px; font-weight: 700; color: #0f766e; margin: 8px 0; line-height: 1; }
    .meta { font-size: 13px; margin: 4px 0; }
    .token { font-family: monospace; font-weight: 700; font-size: 14px; margin-top: 6px; }
    .qr { margin: 14px auto; display: flex; justify-content: center; }
  </style>
</head>
<body>
  <div class="card">
    <h2 style="margin:0;">${escapeHtml(siteName)}</h2>
    <p class="meta">Online Booking Arrival Pass</p>
    <div class="q">#${padQueue(pass.queueNumber)}</div>
    <p class="meta"><strong>${escapeHtml(pass.doctorName)}</strong></p>
    <p class="meta">Patient: ${escapeHtml(pass.patientName)}</p>
    <p class="meta">Chit Ref: ${escapeHtml(pass.channelChitNumber)}</p>
    <p class="meta">Total Payable: LKR ${Number(pass.totalPayable || 0).toLocaleString()}</p>
    <div class="qr">${svg}</div>
    <div class="token">${escapeHtml(pass.qrToken)}</div>
    <p style="font-size:11px;color:#47625e;">Please show this QR at reception when you arrive.</p>
  </div>
  <script>window.onload = function(){ window.focus(); window.print(); };</script>
</body>
</html>`);
      win.document.close();
    });
  }

  const doctorCount = Math.round((landing.doctorsCount || 10) * statsProgress);
  const patientCount = Math.round((landing.patientsCount || 500) * statsProgress);
  const currentYear = new Date().getFullYear();

  return (
    <>
      <style>{`
        .sethsa-landing a { color: #0b5f58; }
        .sethsa-landing a:hover { color: #083f3a; }
        .sethsa-landing button, .sethsa-landing input { font-family: inherit; }
        @media (max-width: 600px) {
          .sethsa-landing .top { position: sticky; top: 0; z-index: 20; }
          .sethsa-landing .top-row { padding: 10px 16px !important; }
          .sethsa-landing .brand { font-size: 17px !important; }
          .sethsa-landing .nav-extra { display: none !important; }
          .sethsa-landing .hero-wrap { padding: 24px 12px 32px !important; gap: 20px !important; }
          .sethsa-landing .hero-text { padding-top: 0 !important; gap: 12px !important; flex-basis: 100% !important; }
          .sethsa-landing .hero-title { font-size: 34px !important; }
          .sethsa-landing .hero-art { display: none !important; }
          .sethsa-landing #book { padding: 18px !important; border-radius: 22px !important; flex-basis: 100% !important; }
          .sethsa-landing .stats { grid-template-columns: 1fr 1fr !important; padding: 28px 16px !important; gap: 12px !important; }
          .sethsa-landing .stat-num { font-size: 40px !important; }
          .sethsa-landing #doctors { padding: 40px 16px 0 !important; }
          .sethsa-landing .doc-grid { grid-template-columns: 1fr 1fr !important; gap: 12px !important; }
          .sethsa-landing .doc-card { padding: 12px !important; min-width: 0; overflow-wrap: anywhere; }
          .sethsa-landing #how { padding: 40px 16px !important; }
          .sethsa-landing .extra { padding: 0 16px 40px !important; grid-template-columns: 1fr !important; }
        }
      `}</style>

      <div
        className="sethsa-landing"
        style={{
          background: '#f3f8f6',
          color: '#12302d',
          fontFamily: "'Plus Jakarta Sans', sans-serif",
          lineHeight: 1.55,
          minHeight: '100vh',
        }}
      >
        {/* ===== HEADER ===== */}
        <header className="top" style={{ background: '#ffffff', borderBottom: '1px solid #dceae6' }}>
          <div
            className="top-row"
            style={{
              maxWidth: 1160,
              margin: '0 auto',
              padding: '18px 24px',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {siteLogo ? (
                <img
                  src={siteLogo}
                  alt={siteName}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    objectFit: 'contain',
                    background: '#0f766e',
                    padding: 2,
                  }}
                />
              ) : (
                <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
                  <rect width="40" height="40" rx="12" fill="#0f766e" />
                  <path
                    d="M20 10c5 5 5 12 0 18c-5-6-5-13 0-18zM9 19c6 0 10 3 11 10c-7 0-11-4-11-10zM31 19c-6 0-10 3-11 10c7 0 11-4 11-10z"
                    fill="#e6f6f2"
                  />
                </svg>
              )}
              <span
                className="brand"
                style={{ fontFamily: 'Outfit, sans-serif', fontSize: 22, fontWeight: 600 }}
              >
                {siteName}
              </span>
            </div>

            <nav
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
                fontSize: 15,
                fontWeight: 600,
              }}
            >
              <a
                className="nav-extra"
                href="#how"
                style={{ padding: '11px 14px', textDecoration: 'none' }}
              >
                How it works
              </a>
              <a
                className="nav-extra"
                href="#doctors"
                style={{ padding: '11px 14px', textDecoration: 'none' }}
              >
                Our doctors
              </a>
              <a
                className="nav-extra"
                href="#track"
                onClick={() => setShowTracker(true)}
                style={{ padding: '11px 14px', textDecoration: 'none' }}
              >
                Track my booking
              </a>
              <Link href="/login" style={{ padding: '11px 14px', textDecoration: 'none' }}>
                Log in
              </Link>
              <a
                href="#book"
                style={{
                  padding: '11px 22px',
                  textDecoration: 'none',
                  background: '#0f766e',
                  color: '#ffffff',
                  borderRadius: 999,
                }}
              >
                Book now
              </a>
            </nav>
          </div>
        </header>

        {/* ===== HERO + BOOKING CARD ===== */}
        <section style={{ background: '#e3f1ed' }}>
          <div
            className="hero-wrap"
            style={{
              maxWidth: 1160,
              margin: '0 auto',
              padding: '56px 24px 64px',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 48,
              alignItems: 'flex-start',
            }}
          >
            {/* Left Hero Column */}
            <div
              className="hero-text"
              style={{
                flex: '1 1 360px',
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: 22,
                paddingTop: 24,
              }}
            >
              <h1
                className="hero-title"
                style={{
                  margin: 0,
                  fontFamily: 'Outfit, sans-serif',
                  fontWeight: 600,
                  fontSize: 52,
                  lineHeight: 1.12,
                }}
              >
                {landing.heroTitle}
              </h1>
              <p style={{ margin: 0, fontSize: 18, color: '#3d5a56', maxWidth: 440 }}>
                {landing.heroSubtitle}
              </p>
              <svg
                className="hero-art"
                viewBox="0 0 440 260"
                style={{ width: '100%', maxWidth: 440 }}
                aria-hidden="true"
              >
                <circle cx="220" cy="140" r="112" fill="#cfe7e0" />
                <circle cx="318" cy="66" r="30" fill="#f6dcc4" />
                <path d="M220 70c38 36 38 92 0 136c-38-44-38-100 0-136z" fill="#0f766e" />
                <path d="M118 124c56 0 94 26 102 82c-60 2-102-30-102-82z" fill="#4c9f93" />
                <path d="M322 124c-56 0-94 26-102 82c60 2 102-30 102-82z" fill="#4c9f93" />
                <path
                  d="M76 220q72-18 144 0t144 0"
                  stroke="#0f766e"
                  strokeWidth="3"
                  fill="none"
                  strokeLinecap="round"
                />
                <path
                  d="M120 240q50-12 100 0t100 0"
                  stroke="#7bbcb1"
                  strokeWidth="3"
                  fill="none"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            {/* Right Booking Card */}
            <div
              id="book"
              style={{
                flex: '1.25 1 340px',
                minWidth: 0,
                boxSizing: 'border-box',
                background: '#ffffff',
                borderRadius: 28,
                padding: 28,
                display: 'flex',
                flexDirection: 'column',
                gap: 18,
                boxShadow: '0 24px 60px rgba(15, 90, 80, 0.14)',
              }}
            >
              {confirmation ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'center' }}>
                  <div
                    style={{
                      display: 'inline-block',
                      margin: '0 auto',
                      padding: '4px 12px',
                      borderRadius: 999,
                      background: '#e9f6f2',
                      color: '#0b5f58',
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    Booking Confirmed
                  </div>
                  <div
                    style={{
                      fontFamily: 'Outfit, sans-serif',
                      fontSize: 56,
                      fontWeight: 600,
                      lineHeight: 1,
                      color: '#0f766e',
                    }}
                  >
                    #{padQueue(confirmation.queueNumber)}
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>{confirmation.doctorName}</div>
                  <div style={{ fontSize: 14, color: '#47625e' }}>
                    {confirmation.patientName} · {confirmation.sessionLabel} ·{' '}
                    {formatTimeShort(confirmation.expectedStartTime)}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#0b5f58' }}>
                    Chit Ref: {confirmation.channelChitNumber} · Total LKR{' '}
                    {Number(confirmation.totalPayable || 0).toLocaleString()}
                  </div>
                  {confirmation.qrToken && (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                      <QrSvg token={confirmation.qrToken} size={140} />
                      <div style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700, color: '#3d5a56' }}>
                        {confirmation.qrToken}
                      </div>
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 6 }}>
                    <button
                      type="button"
                      onClick={() =>
                        printPass({
                          qrToken: confirmation.qrToken,
                          queueNumber: confirmation.queueNumber,
                          channelChitNumber: confirmation.channelChitNumber,
                          doctorName: confirmation.doctorName,
                          patientName: confirmation.patientName,
                          totalPayable: Number(confirmation.totalPayable || 0),
                        })
                      }
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '12px 20px',
                        borderRadius: 999,
                        border: 0,
                        background: '#0f766e',
                        color: '#ffffff',
                        fontSize: 15,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <Printer style={{ width: 16, height: 16 }} />
                      Print Arrival Pass
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmation(null);
                        setSelectedSession(null);
                      }}
                      style={{
                        padding: '12px 20px',
                        borderRadius: 999,
                        border: '1px solid #c5dcd6',
                        background: '#ffffff',
                        color: '#12302d',
                        fontSize: 15,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Book another
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <h2
                    style={{
                      margin: 0,
                      fontFamily: 'Outfit, sans-serif',
                      fontWeight: 600,
                      fontSize: 28,
                    }}
                  >
                    Book your doctor
                  </h2>

                  {/* 6-Day Selector */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(70px, 1fr))',
                      gap: 8,
                    }}
                  >
                    {next6Days.map((d) => {
                      const on = selectedDayIso === d.iso;
                      return (
                        <button
                          key={d.iso}
                          type="button"
                          onClick={() => {
                            setSelectedDayIso(d.iso);
                            setSelectedSession(null);
                            setOtpToken('');
                            setOtpCode('');
                            setMessage('');
                          }}
                          aria-pressed={on}
                          style={{
                            minHeight: 60,
                            borderRadius: 16,
                            border: `1px solid ${on ? '#0f766e' : '#c5dcd6'}`,
                            background: on ? '#0f766e' : '#ffffff',
                            color: on ? '#ffffff' : '#12302d',
                            fontSize: 14,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Sessions List for Selected Day */}
                  {loading ? (
                    <div
                      style={{
                        padding: 22,
                        borderRadius: 18,
                        background: '#f3f8f6',
                        color: '#3d5a56',
                        fontSize: 15,
                      }}
                    >
                      Loading available doctor sessions...
                    </div>
                  ) : daySessions.length === 0 ? (
                    <div
                      style={{
                        padding: 22,
                        borderRadius: 18,
                        background: '#f3f8f6',
                        color: '#3d5a56',
                        fontSize: 15,
                      }}
                    >
                      Sessions for this day will show here.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {daySessions.map((s) => {
                        const isSelected = selectedSession?.id === s.id;
                        const docFee = Number(s.doctor.defaultDoctorFee || 0);
                        const clinicFee = Number(s.doctor.defaultClinicFee || 0);
                        const totalFee = docFee + clinicFee;
                        const specialty =
                          s.doctor.specialties?.[0]?.specialty?.name || 'Consultant Physician';
                        const sIso = getSessionIsoDate(s);
                        const isToday = sIso === next6Days[0]?.iso;
                        const remaining =
                          s.maxPatients > 0 ? Math.max(0, s.maxPatients - s.bookedCount) : null;
                        const isFull = remaining !== null && remaining <= 0;

                        return (
                          <button
                            key={s.id}
                            type="button"
                            disabled={isFull}
                            onClick={() => {
                              setSelectedSession(isSelected ? null : s);
                              setOtpToken('');
                              setOtpCode('');
                              setMessage('');
                            }}
                            aria-pressed={isSelected}
                            style={{
                              textAlign: 'left',
                              display: 'flex',
                              flexWrap: 'wrap',
                              justifyContent: 'space-between',
                              gap: 12,
                              padding: '18px 20px',
                              borderRadius: 18,
                              border: `2px solid ${isSelected ? '#0f766e' : '#d3e6e1'}`,
                              background: isSelected ? '#e9f6f2' : '#ffffff',
                              color: '#12302d',
                              cursor: isFull ? 'not-allowed' : 'pointer',
                              opacity: isFull ? 0.6 : 1,
                            }}
                          >
                            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ fontSize: 19, fontWeight: 700 }}>
                                {s.doctor.fullName}
                              </span>
                              <span style={{ fontSize: 14, color: '#47625e' }}>{specialty}</span>
                              <span style={{ fontSize: 15, fontWeight: 600, color: '#0b5f58' }}>
                                {isToday ? 'Today, ' : ''}
                                {formatDayShort(sIso)} · {formatTimeShort(s.expectedStartTime)}
                              </span>
                              {remaining !== null && (
                                <span style={{ fontSize: 12, color: isFull ? '#b91c1c' : '#166534', fontWeight: 600 }}>
                                  {isFull ? 'Session full' : `${remaining} of ${s.maxPatients} places left`}
                                </span>
                              )}
                            </span>
                            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ fontSize: 20, fontWeight: 700 }}>
                                LKR {totalFee.toLocaleString()}
                              </span>
                              <span style={{ fontSize: 13, color: '#47625e' }}>
                                Doctor {docFee.toLocaleString()} + Clinic {clinicFee.toLocaleString()}
                              </span>
                              <span style={{ fontSize: 14, fontWeight: 700, color: '#0b5f58' }}>
                                {isFull ? 'Full' : isSelected ? 'Selected' : 'Select'}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Patient Details Inputs */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                      gap: 14,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <label htmlFor="pname" style={{ fontSize: 14, fontWeight: 600 }}>
                        Patient name
                      </label>
                      <input
                        id="pname"
                        type="text"
                        placeholder="Full name"
                        value={patientName}
                        onChange={(e) => {
                          setPatientName(e.target.value);
                          setMessage('');
                        }}
                        style={{
                          height: 48,
                          boxSizing: 'border-box',
                          width: '100%',
                          padding: '0 14px',
                          borderRadius: 12,
                          border: '1px solid #7d9c96',
                          fontSize: 16,
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <label htmlFor="pmobile" style={{ fontSize: 14, fontWeight: 600 }}>
                        Mobile number
                      </label>
                      <input
                        id="pmobile"
                        type="tel"
                        placeholder="07X XXX XXXX"
                        value={patientMobile}
                        onChange={(e) => {
                          setPatientMobile(e.target.value);
                          setOtpToken('');
                          setOtpCode('');
                          setMessage('');
                        }}
                        style={{
                          height: 48,
                          boxSizing: 'border-box',
                          width: '100%',
                          padding: '0 14px',
                          borderRadius: 12,
                          border: '1px solid #7d9c96',
                          fontSize: 16,
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <label htmlFor="page" style={{ fontSize: 14, fontWeight: 600 }}>
                        Age (optional)
                      </label>
                      <input
                        id="page"
                        type="number"
                        min="0"
                        placeholder="Years"
                        value={patientAge}
                        onChange={(e) => setPatientAge(e.target.value)}
                        style={{
                          height: 48,
                          boxSizing: 'border-box',
                          width: '100%',
                          padding: '0 14px',
                          borderRadius: 12,
                          border: '1px solid #7d9c96',
                          fontSize: 16,
                        }}
                      />
                    </div>
                  </div>

                  {/* Inline OTP Verification when OTP sent */}
                  {otpToken && (
                    <div
                      style={{
                        padding: 16,
                        borderRadius: 16,
                        background: '#e9f6f2',
                        border: '1px solid #7d9c96',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div style={{ fontSize: 14, fontWeight: 700, color: '#0b5f58' }}>
                        Mobile OTP Verification ({otpSentTo})
                      </div>
                      {otpDemoCode && (
                        <div style={{ fontSize: 13, color: '#0f766e', fontWeight: 600 }}>
                          Demo OTP Code: <span style={{ fontFamily: 'monospace', fontSize: 15 }}>{otpDemoCode}</span>
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="Enter 6-digit OTP"
                          value={otpCode}
                          onChange={(e) => {
                            setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                            setMessage('');
                          }}
                          style={{
                            height: 46,
                            flex: 1,
                            padding: '0 14px',
                            borderRadius: 12,
                            border: '1px solid #0f766e',
                            background: '#ffffff',
                            fontSize: 18,
                            letterSpacing: '0.2em',
                            fontWeight: 700,
                          }}
                        />
                        <button
                          type="button"
                          disabled={otpCooldown > 0 || sendingOtp}
                          onClick={handleSendOtp}
                          style={{
                            height: 46,
                            padding: '0 14px',
                            borderRadius: 12,
                            border: '1px solid #0f766e',
                            background: '#ffffff',
                            color: '#0f766e',
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: otpCooldown > 0 ? 'not-allowed' : 'pointer',
                            opacity: otpCooldown > 0 ? 0.6 : 1,
                          }}
                        >
                          {otpCooldown > 0 ? `Resend (${otpCooldown}s)` : 'Resend'}
                        </button>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting || sendingOtp}
                    onClick={handleConfirm}
                    style={{
                      minHeight: 56,
                      border: 0,
                      borderRadius: 999,
                      background: '#0f766e',
                      color: '#ffffff',
                      fontSize: 17,
                      fontWeight: 700,
                      cursor: submitting || sendingOtp ? 'wait' : 'pointer',
                      opacity: submitting || sendingOtp ? 0.8 : 1,
                    }}
                  >
                    {sendingOtp
                      ? 'Sending verification code...'
                      : submitting
                        ? 'Confirming booking...'
                        : otpToken
                          ? 'Verify OTP & get queue number'
                          : 'Confirm and get queue number'}
                  </button>

                  <p
                    role="status"
                    style={{
                      margin: 0,
                      fontSize: 14,
                      fontWeight: 600,
                      color: '#0b5f58',
                      minHeight: 22,
                    }}
                  >
                    {message}
                  </p>
                </>
              )}
            </div>
          </div>
        </section>

        {/* ===== ANIMATED STATS BAR ===== */}
        <section ref={statsContainerRef} style={{ background: '#0f766e', color: '#ffffff' }}>
          <div
            className="stats"
            style={{
              maxWidth: 1160,
              margin: '0 auto',
              padding: '40px 24px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 24,
              textAlign: 'center',
            }}
          >
            <div>
              <div
                className="stat-num"
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  fontSize: 56,
                  fontWeight: 600,
                  lineHeight: 1.1,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {doctorCount}+
              </div>
              <div style={{ fontSize: 17 }}>{landing.doctorsLabel}</div>
            </div>
            <div>
              <div
                className="stat-num"
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  fontSize: 56,
                  fontWeight: 600,
                  lineHeight: 1.1,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {patientCount}+
              </div>
              <div style={{ fontSize: 17 }}>{landing.patientsLabel}</div>
            </div>
          </div>
        </section>

        {/* ===== DOCTORS YOU CAN CHANNEL ===== */}
        <section
          id="doctors"
          style={{
            maxWidth: 1160,
            margin: '0 auto',
            padding: '64px 24px 0',
            display: 'flex',
            flexDirection: 'column',
            gap: 28,
          }}
        >
          <div>
            <h2
              style={{
                margin: '0 0 8px',
                fontFamily: 'Outfit, sans-serif',
                fontWeight: 600,
                fontSize: 34,
              }}
            >
              {landing.doctorsHeading}
            </h2>
            <p style={{ margin: 0, color: '#47625e' }}>{landing.doctorsSubheading}</p>
          </div>

          <div
            className="doc-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 20,
            }}
          >
            {displayDoctors.length > 0 ? (
              displayDoctors.map((doc) => (
                <div
                  key={doc.key}
                  className="doc-card"
                  style={{
                    background: '#ffffff',
                    borderRadius: 22,
                    padding: 26,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    alignItems: 'flex-start',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      aspectRatio: '1 / 1',
                      borderRadius: 16,
                      background: '#e3f1ed',
                      color: '#0f766e',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: 10,
                      overflow: 'hidden',
                      fontFamily: 'Outfit, sans-serif',
                      fontSize: 36,
                      fontWeight: 600,
                    }}
                  >
                    {doc.photoDataUrl ? (
                      <img
                        src={doc.photoDataUrl}
                        alt={doc.fullName}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      doc.fullName
                        .replace(/^Dr\.?\s*/i, '')
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join('')
                        .toUpperCase() || 'DR'
                    )}
                  </div>
                  <h3 style={{ margin: 0, fontSize: 19 }}>{doc.fullName}</h3>
                  <div style={{ color: '#47625e' }}>{doc.specialty}</div>
                  {doc.bio && (
                    <p style={{ margin: '6px 0 0', fontSize: 14, color: '#47625e' }}>{doc.bio}</p>
                  )}
                  <a
                    href="#book"
                    onClick={() => {
                      if (doc.firstSession) {
                        setSelectedDayIso(getSessionIsoDate(doc.firstSession));
                        setSelectedSession(doc.firstSession);
                        setConfirmation(null);
                        setMessage('');
                      }
                    }}
                    style={{ padding: '10px 0', fontWeight: 700 }}
                  >
                    Book a session
                  </a>
                </div>
              ))
            ) : (
              <div
                className="doc-card"
                style={{
                  background: '#ffffff',
                  borderRadius: 22,
                  padding: 26,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  alignItems: 'flex-start',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    aspectRatio: '1 / 1',
                    borderRadius: 16,
                    background: '#e3f1ed',
                    color: '#3d5a56',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 10,
                  }}
                >
                  Doctor photo
                </div>
                <h3 style={{ margin: 0, fontSize: 19 }}>Consultant Doctors</h3>
                <div style={{ color: '#47625e' }}>Daily Sessions</div>
                <p style={{ margin: '6px 0 0', fontSize: 14, color: '#47625e' }}>
                  Upcoming doctor schedules will appear here as sessions are opened.
                </p>
                <a href="#book" style={{ padding: '10px 0', fontWeight: 700 }}>
                  Book a session
                </a>
              </div>
            )}
          </div>
        </section>

        {/* ===== THREE CALM STEPS ===== */}
        <section
          id="how"
          style={{
            maxWidth: 1160,
            margin: '0 auto',
            padding: '64px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 28,
          }}
        >
          <h2
            style={{
              margin: 0,
              fontFamily: 'Outfit, sans-serif',
              fontWeight: 600,
              fontSize: 34,
            }}
          >
            {landing.stepsHeading}
          </h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 20,
            }}
          >
            {landing.steps.map((step, idx) => (
              <div key={idx} style={{ background: '#ffffff', borderRadius: 22, padding: 26 }}>
                <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 30, color: '#0f766e' }}>
                  {idx + 1}
                </div>
                <h3 style={{ margin: '8px 0 6px', fontSize: 19 }}>{step.title}</h3>
                <p style={{ margin: 0, color: '#47625e' }}>{step.description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ===== EXTRA: ALREADY BOOKED? + VISIT US ===== */}
        <section
          className="extra"
          style={{
            maxWidth: 1160,
            margin: '0 auto',
            padding: '0 24px 64px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 20,
          }}
        >
          <div
            id="track"
            style={{
              background: '#0d544e',
              color: '#ffffff',
              borderRadius: 22,
              padding: 30,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              alignItems: 'flex-start',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontFamily: 'Outfit, sans-serif',
                fontWeight: 600,
                fontSize: 26,
              }}
            >
              Already booked?
            </h2>
            <p style={{ margin: 0, color: '#d5ece7' }}>
              Check your booking before you leave home.
            </p>
            {!showTracker ? (
              <button
                type="button"
                onClick={() => setShowTracker(true)}
                style={{
                  padding: '12px 22px',
                  borderRadius: 999,
                  border: 0,
                  background: '#ffffff',
                  color: '#0d544e',
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: 'pointer',
                }}
              >
                Track my booking
              </button>
            ) : (
              <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <form
                  onSubmit={handleTrackLookup}
                  style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap' }}
                >
                  <input
                    type="tel"
                    placeholder="Enter mobile (e.g. 0771234567)"
                    value={trackQuery}
                    onChange={(e) => setTrackQuery(e.target.value)}
                    style={{
                      flex: '1 1 180px',
                      height: 44,
                      padding: '0 14px',
                      borderRadius: 999,
                      border: 0,
                      fontSize: 15,
                      color: '#12302d',
                      background: '#ffffff',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={tracking}
                    style={{
                      height: 44,
                      padding: '0 20px',
                      borderRadius: 999,
                      border: 0,
                      background: '#e3f1ed',
                      color: '#0d544e',
                      fontWeight: 700,
                      fontSize: 14,
                      cursor: 'pointer',
                    }}
                  >
                    {tracking ? 'Checking...' : 'Check'}
                  </button>
                </form>

                {trackError && (
                  <div style={{ fontSize: 13, color: '#fecaca', fontWeight: 600 }}>
                    {trackError}
                  </div>
                )}

                {trackResult && (
                  <div
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      background: '#ffffff',
                      color: '#12302d',
                      borderRadius: 16,
                      padding: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 16 }}>{trackResult.doctorName}</div>
                        <div style={{ fontSize: 13, color: '#47625e' }}>
                          {trackResult.patientName} · {trackResult.sessionLabel}
                        </div>
                      </div>
                      <span
                        style={{
                          padding: '4px 10px',
                          borderRadius: 999,
                          background: '#e9f6f2',
                          color: '#0b5f58',
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        {trackResult.queueStatus || trackResult.bookingStatus}
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div style={{ background: '#f3f8f6', borderRadius: 12, padding: 10, textAlign: 'center' }}>
                        <div style={{ fontSize: 11, color: '#47625e' }}>Now Serving</div>
                        <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 26, fontWeight: 600 }}>
                          #{padQueue(trackResult.currentQueueNumber)}
                        </div>
                      </div>
                      <div style={{ background: '#e9f6f2', borderRadius: 12, padding: 10, textAlign: 'center' }}>
                        <div style={{ fontSize: 11, color: '#0b5f58' }}>Your Number</div>
                        <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 26, fontWeight: 600, color: '#0f766e' }}>
                          #{padQueue(trackResult.queueNumber)}
                        </div>
                      </div>
                    </div>
                    <div style={{ fontSize: 13, color: '#3d5a56' }}>
                      <strong>{trackResult.patientsAhead}</strong>{' '}
                      {trackResult.patientsAhead === 1 ? 'number' : 'numbers'} ahead.
                      {trackResult.estimatedTime
                        ? ` Est. ${formatTimeShort(trackResult.estimatedTime)}.`
                        : ''}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div
            style={{
              background: '#ffffff',
              borderRadius: 22,
              padding: 30,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <h2
              style={{
                margin: 0,
                fontFamily: 'Outfit, sans-serif',
                fontWeight: 600,
                fontSize: 26,
              }}
            >
              {landing.visitHeading}
            </h2>
            <div>{clinicAddress}</div>
            <div>{clinicPhone}</div>
            <div>{clinicHours}</div>
          </div>
        </section>

        {/* ===== FOOTER ===== */}
        <footer id="login" style={{ background: '#0b3b37', color: '#d5ece7', fontSize: 15 }}>
          <div
            style={{
              maxWidth: 1160,
              margin: '0 auto',
              padding: '48px 24px 24px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 32,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  fontSize: 22,
                  fontWeight: 600,
                  color: '#ffffff',
                }}
              >
                {siteName}
              </div>
              <div>{landing.footerTagline}</div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                alignItems: 'flex-start',
              }}
            >
              <div style={{ fontWeight: 700, color: '#ffffff' }}>Quick links</div>
              <a href="#book" style={{ color: '#d5ece7', padding: '10px 0' }}>
                Book now
              </a>
              <a href="#doctors" style={{ color: '#d5ece7', padding: '10px 0' }}>
                Our doctors
              </a>
              <a
                href="#track"
                onClick={() => setShowTracker(true)}
                style={{ color: '#d5ece7', padding: '10px 0' }}
              >
                Track my booking
              </a>
              <Link href="/login" style={{ color: '#d5ece7', padding: '10px 0' }}>
                Log in
              </Link>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 700, color: '#ffffff' }}>Contact</div>
              <div>{clinicAddress}</div>
              <div>{clinicPhone}</div>
              <div>{clinicEmail}</div>
            </div>
          </div>

          <div
            style={{
              maxWidth: 1160,
              margin: '0 auto',
              padding: '16px 24px 28px',
              borderTop: '1px solid #2b625c',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: 12,
              alignItems: 'center',
              fontSize: 14,
            }}
          >
            <div>
              © {currentYear} {siteName}
            </div>

            <div style={{ textAlign: 'center' }}>
              Designed by
              <br />
              &nbsp;&nbsp;
              <a
                href={landing.designerUrl || 'https://www.printxads.lk'}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  color: '#ffffff',
                  fontWeight: 700,
                  display: 'inline-block',
                  padding: '10px 0',
                }}
              >
                {landing.designerName || 'PRINT X ADS . LK'}
              </a>
            </div>

            <Link href="/privacy" style={{ color: '#d5ece7', padding: '10px 0' }}>
              Patient Privacy Notice (Sri Lanka PDPA)
            </Link>
          </div>
        </footer>
      </div>
    </>
  );
}
