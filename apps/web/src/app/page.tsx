'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  Calendar,
  Clock,
  Printer,
  Search,
  Stethoscope,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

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

interface LookupResult {
  appointmentId: string;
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
  discountAmount: number;
  totalPayable: number;
  paidAmount?: number;
  balanceDue?: number;
  onlinePaymentPolicy?: string;
  pendingGatewayRef?: string | null;
  pendingOnlineAmount?: number;
  paymentStatus: string;
}

const POLICY_BADGE: Record<string, { label: string; className: string }> = {
  PAY_AT_RECEPTION: { label: 'Pay at Reception', className: 'bg-slate-100 text-slate-600' },
  DEPOSIT: { label: 'Online Deposit', className: 'bg-indigo-100 text-indigo-800' },
  FULL_PAYMENT: { label: 'Online Full Payment', className: 'bg-teal-100 text-teal-800' },
};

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

  if (!svg) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[11px] text-slate-400"
        style={{ width: size, height: size }}
      >
        Generating QR...
      </div>
    );
  }

  return (
    <div
      className="inline-block rounded-lg border border-slate-200 bg-white p-1"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export default function PatientBookingPortal() {
  const [activeTab, setActiveTab] = useState<'book' | 'track'>('book');
  const [siteName, setSiteName] = useState('Clinic Channeling Portal');
  const [siteLogo, setSiteLogo] = useState('');
  const [sessions, setSessions] = useState<PublicSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');
  const [selectedSession, setSelectedSession] = useState<PublicSession | null>(null);
  const [patientName, setPatientName] = useState('');
  const [patientMobile, setPatientMobile] = useState('');
  const [otpToken, setOtpToken] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState('');
  const [otpDemoCode, setOtpDemoCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<any>(null);
  const [cardLast4, setCardLast4] = useState('4242');
  const [payingOnline, setPayingOnline] = useState(false);
  const [payError, setPayError] = useState('');

  // Track booking state
  const [trackQuery, setTrackQuery] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackResult, setTrackResult] = useState<LookupResult | null>(null);

  function fetchSessions() {
    return apiFetch<PublicSession[]>('/sessions/public')
      .then(setSessions)
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchSessions();
    try {
      const raw = window.localStorage.getItem('cms_site_branding_v1');
      if (raw) {
        const b = JSON.parse(raw);
        if (b?.siteName) setSiteName(b.siteName);
        if (b?.faviconDataUrl) setSiteLogo(b.faviconDataUrl);
      }
    } catch {
      // ignore
    }
    apiFetch<{ siteName?: string; faviconDataUrl?: string }>('/branding/public')
      .then((b) => {
        if (b?.siteName) setSiteName(b.siteName);
        if (b?.faviconDataUrl) setSiteLogo(b.faviconDataUrl);
      })
      .catch(() => {});
  }, []);

  // Reset OTP when user switches doctor session
  useEffect(() => {
    setOtpToken('');
    setOtpCode('');
    setOtpSentTo('');
    setOtpDemoCode('');
    setError('');
  }, [selectedSession?.id]);

  // Resend OTP cooldown timer
  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  const branches = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    sessions.forEach((s) => map.set(s.branch.id, s.branch));
    return Array.from(map.values());
  }, [sessions]);

  const availableDates = useMemo(() => {
    const nowMs = Date.now();
    const map = new Map<string, { iso: string; label: string; count: number }>();
    const todayIso = new Date().toISOString().slice(0, 10);
    for (const s of sessions) {
      if (s.sessionEndTime) {
        const cutoffMs = new Date(s.sessionEndTime).getTime() + 20 * 60 * 1000;
        if (!Number.isNaN(cutoffMs) && nowMs > cutoffMs) continue;
      }
      const iso =
        typeof s.sessionDate === 'string'
          ? s.sessionDate.slice(0, 10)
          : new Date(s.sessionDate).toISOString().slice(0, 10);
      const existing = map.get(iso);
      if (existing) {
        existing.count += 1;
      } else {
        const d = new Date(`${iso}T12:00:00`);
        const label =
          iso === todayIso
            ? `Today (${d.getDate()})`
            : d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
        map.set(iso, { iso, label, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.iso.localeCompare(b.iso));
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowMs = Date.now();
    return sessions.filter((s) => {
      if (s.sessionEndTime) {
        const cutoffMs = new Date(s.sessionEndTime).getTime() + 20 * 60 * 1000;
        if (!Number.isNaN(cutoffMs) && nowMs > cutoffMs) return false;
      }
      if (branchFilter !== 'ALL' && s.branch.id !== branchFilter) return false;
      if (dateFilter !== 'ALL') {
        const iso =
          typeof s.sessionDate === 'string'
            ? s.sessionDate.slice(0, 10)
            : new Date(s.sessionDate).toISOString().slice(0, 10);
        if (iso !== dateFilter) return false;
      }
      if (!q) return true;
      const specialties = s.doctor.specialties.map((sp) => sp.specialty.name).join(' ').toLowerCase();
      return (
        s.doctor.fullName.toLowerCase().includes(q) ||
        specialties.includes(q) ||
        s.label.toLowerCase().includes(q)
      );
    });
  }, [sessions, searchQuery, branchFilter, dateFilter]);

  async function handleSendOtp() {
    if (!selectedSession) return;
    if (!patientName.trim()) {
      setError('Please enter your full name first.');
      return;
    }
    if (!patientMobile.trim() || patientMobile.replace(/\D/g, '').length < 9) {
      setError('Please enter a valid mobile number (e.g. 077 123 4567).');
      return;
    }
    setSendingOtp(true);
    setError('');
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
    } catch (err: any) {
      setError(err.message || 'Could not send OTP code');
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleBook(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSession) return;
    if (!otpToken) {
      await handleSendOtp();
      return;
    }
    if (otpCode.trim().length < 6) {
      setError('Please enter the 6-digit OTP code sent to your mobile.');
      return;
    }
    setSubmitting(true);
    setError('');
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
      setConfirmation(res);
      setPatientName('');
      setPatientMobile('');
      setOtpToken('');
      setOtpCode('');
      setOtpSentTo('');
      setOtpDemoCode('');
      await fetchSessions();
    } catch (err: any) {
      setError(err.message || 'Booking failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function lookupBooking(rawQuery: string) {
    const q = rawQuery.trim();
    if (!q) return;
    setTracking(true);
    setTrackError('');
    setTrackResult(null);
    try {
      const res = await apiFetch<LookupResult>(
        `/appointments/public/lookup?query=${encodeURIComponent(q)}`,
      );
      setTrackResult(res);
    } catch (err: any) {
      setTrackError(err.message || 'Could not find booking');
    } finally {
      setTracking(false);
    }
  }

  async function handleTrack(e: React.FormEvent) {
    e.preventDefault();
    await lookupBooking(trackQuery);
  }

  async function handleOnlinePay(
    appointmentId: string,
    gatewayRef: string | null | undefined,
    source: 'confirm' | 'track',
  ) {
    setPayingOnline(true);
    setPayError('');
    try {
      const res = await apiFetch('/payments/online/confirm', {
        method: 'POST',
        body: JSON.stringify({
          appointmentId,
          gatewayRef: gatewayRef || undefined,
          cardLast4: cardLast4.replace(/\D/g, '').slice(-4) || '4242',
        }),
      });
      if (source === 'confirm') {
        setConfirmation((prev: any) =>
          prev
            ? {
                ...prev,
                requiresOnlinePayment: false,
                appointmentStatus: res.appointmentStatus,
                paymentStatus: res.paymentStatus,
                paidAmount: res.totalPaid,
                balanceDue: res.balanceDue,
              }
            : prev,
        );
      } else {
        await lookupBooking(trackQuery);
      }
    } catch (err: any) {
      setPayError(err.message || 'Online payment failed');
    } finally {
      setPayingOnline(false);
    }
  }

  function printPass(pass: {
    qrToken: string;
    channelChitNumber: string;
    queueNumber: number | null;
    doctorName: string;
    patientName: string;
    totalPayable: number;
    doctorFee: number;
    clinicServiceFee: number;
  }) {
    QRCode.toString(pass.qrToken, { type: 'svg', width: 180, margin: 1 }).then((svg) => {
      const win = window.open('', '_blank', 'width=380,height=600');
      if (!win) return;
      win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Arrival Pass ${escapeHtml(pass.channelChitNumber)}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 20px; text-align: center; color: #0f172a; }
    .card { border: 2px dashed #0f766e; border-radius: 12px; padding: 20px; max-width: 320px; margin: 0 auto; }
    .q { font-size: 48px; font-weight: 800; color: #0f766e; margin: 8px 0; }
    .meta { font-size: 13px; margin: 4px 0; }
    .token { font-family: monospace; font-weight: 700; font-size: 14px; margin-top: 6px; }
    .qr { margin: 14px auto; display: flex; justify-content: center; }
  </style>
</head>
<body>
  <div class="card">
    <h2 style="margin:0;">Lanka Care Medical Centre</h2>
    <p class="meta">Online Booking Arrival Pass</p>
    <div class="q">#${pass.queueNumber ?? '-'}</div>
    <p class="meta"><strong>${escapeHtml(pass.doctorName)}</strong></p>
    <p class="meta">Patient: ${escapeHtml(pass.patientName)}</p>
    <p class="meta">Chit Ref: ${escapeHtml(pass.channelChitNumber)}</p>
    <p class="meta">Total Payable: LKR ${pass.totalPayable.toLocaleString()}</p>
    <div class="qr">${svg}</div>
    <div class="token">${escapeHtml(pass.qrToken)}</div>
    <p style="font-size:11px;color:#475569;">Please scan this QR at reception on arrival.</p>
  </div>
  <script>window.onload = function(){ window.focus(); window.print(); };</script>
</body>
</html>`);
      win.document.close();
    });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:px-4 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-teal-600 text-white sm:h-10 sm:w-10">
              {siteLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={siteLogo} alt={siteName} className="h-7 w-7 rounded bg-white object-contain p-0.5" />
              ) : (
                <Stethoscope className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-slate-900 sm:text-lg">{siteName}</h1>
              <p className="truncate text-[11px] text-slate-500 sm:text-xs">
                Online Doctor Channeling &amp; Live Queue
              </p>
            </div>
          </div>
          <nav className="flex shrink-0 items-center gap-1.5 text-xs font-medium sm:gap-2 sm:text-sm">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-white hover:bg-slate-800 sm:px-4"
            >
              <UserCheck className="h-4 w-4" />
              <span className="hidden sm:inline">Staff / Doctor Portal</span>
              <span className="sm:hidden">Login</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 py-5 pb-24 sm:px-4 sm:py-8 sm:pb-10">
        <section className="mb-6 rounded-2xl bg-gradient-to-r from-teal-700 to-cyan-700 p-6 text-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold">Doctor Channeling &amp; Arrival Pass</h2>
              <p className="mt-1 max-w-2xl text-sm text-teal-50">
                Book online to get your queue number and scannable QR pass, or track your live queue
                position and estimated consultation time.
              </p>
            </div>
            <div className="flex rounded-xl bg-white/15 p-1 text-sm font-semibold">
              <button
                type="button"
                onClick={() => setActiveTab('book')}
                className={`rounded-lg px-4 py-2 transition ${
                  activeTab === 'book'
                    ? 'bg-white text-teal-800 shadow-sm'
                    : 'text-white hover:bg-white/10'
                }`}
              >
                Book Appointment
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('track')}
                className={`rounded-lg px-4 py-2 transition ${
                  activeTab === 'track'
                    ? 'bg-white text-teal-800 shadow-sm'
                    : 'text-white hover:bg-white/10'
                }`}
              >
                Track My Booking
              </button>
            </div>
          </div>
        </section>

        {activeTab === 'track' ? (
          <section className="mx-auto max-w-2xl space-y-6">
            <form
              onSubmit={handleTrack}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h3 className="text-base font-semibold text-slate-900">
                Check Live Queue Status &amp; ETA
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Enter the QR Token (e.g. <code>QR-XXXXXX</code>) or Chit Number (e.g.{' '}
                <code>CH-...</code>) from your confirmation pass.
              </p>
              <div className="mt-4 flex gap-2">
                <input
                  required
                  value={trackQuery}
                  onChange={(e) => setTrackQuery(e.target.value)}
                  placeholder="Enter QR token or Chit number..."
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-sm focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={tracking}
                  className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {tracking ? 'Checking...' : 'Track'}
                </button>
              </div>
              {trackError && (
                <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-red-600">
                  <AlertCircle className="h-4 w-4" /> {trackError}
                </p>
              )}
            </form>

            {trackResult && (
              <div className="rounded-2xl border border-teal-200 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                        {trackResult.queueStatus || trackResult.bookingStatus}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        {trackResult.sessionStatus}
                      </span>
                    </div>
                    <h4 className="mt-2 text-xl font-bold text-slate-900">
                      {trackResult.doctorName}
                    </h4>
                    <p className="text-xs text-slate-500">
                      {trackResult.specialty} · {trackResult.branchName} · {trackResult.sessionLabel}
                    </p>
                    <p className="mt-1 text-sm text-slate-700">
                      Patient: <span className="font-semibold">{trackResult.patientName}</span>
                    </p>
                  </div>
                  <div className="text-center">
                    <QrSvg token={trackResult.qrToken} size={120} />
                    <div className="mt-1 font-mono text-xs font-bold text-slate-800">
                      {trackResult.qrToken}
                    </div>
                  </div>
                </div>

                {trackResult.delayMinutes > 0 && (
                  <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                    Notice: This session is currently delayed by approximately{' '}
                    {trackResult.delayMinutes} minutes.
                  </div>
                )}

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-teal-50 p-3 text-center">
                    <div className="text-[11px] font-medium text-teal-700">Your Number</div>
                    <div className="mt-1 text-2xl font-black text-teal-900">
                      {trackResult.queueNumber !== null ? `#${trackResult.queueNumber}` : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-100 p-3 text-center">
                    <div className="text-[11px] font-medium text-slate-500">Now Serving</div>
                    <div className="mt-1 text-2xl font-black text-slate-900">
                      {trackResult.currentQueueNumber !== null
                        ? `#${trackResult.currentQueueNumber}`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-100 p-3 text-center">
                    <div className="text-[11px] font-medium text-slate-500">Waiting Ahead</div>
                    <div className="mt-1 text-2xl font-black text-slate-900">
                      {trackResult.patientsAhead}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-100 p-3 text-center">
                    <div className="text-[11px] font-medium text-slate-500">Approx. ETA</div>
                    <div className="mt-1 text-lg font-bold text-slate-900">
                      {new Date(trackResult.estimatedTime).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      Chit Ref:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {trackResult.channelChitNumber}
                      </span>{' '}
                      · Total:{' '}
                      <span className="font-semibold">
                        LKR {trackResult.totalPayable.toLocaleString()}
                      </span>{' '}
                      ({trackResult.paymentStatus})
                      {(trackResult.paidAmount ?? 0) > 0 && (
                        <>
                          {' '}
                          · Paid:{' '}
                          <span className="font-semibold text-emerald-700">
                            LKR {(trackResult.paidAmount ?? 0).toLocaleString()}
                          </span>
                        </>
                      )}
                      {(trackResult.balanceDue ?? 0) > 0 && (
                        <>
                          {' '}
                          · Balance:{' '}
                          <span className="font-semibold text-amber-700">
                            LKR {(trackResult.balanceDue ?? 0).toLocaleString()}
                          </span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => printPass(trackResult)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print Arrival Pass
                    </button>
                  </div>

                  {trackResult.bookingStatus === 'PENDING_PAYMENT' &&
                    (trackResult.pendingOnlineAmount ?? 0) > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3">
                        <div className="text-indigo-900">
                          <div className="font-semibold">
                            Online Payment Pending: LKR{' '}
                            {(trackResult.pendingOnlineAmount ?? 0).toLocaleString()}
                          </div>
                          <div className="text-[11px] text-indigo-700">
                            Ref: {trackResult.pendingGatewayRef || '—'} · Sandbox Checkout
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={payingOnline}
                          onClick={() =>
                            handleOnlinePay(
                              trackResult.appointmentId,
                              trackResult.pendingGatewayRef,
                              'track',
                            )
                          }
                          className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {payingOnline
                            ? 'Processing...'
                            : `Pay LKR ${(trackResult.pendingOnlineAmount ?? 0).toLocaleString()} Now`}
                        </button>
                      </div>
                    )}
                  {payError && <p className="font-medium text-red-600">{payError}</p>}
                </div>
              </div>
            )}
          </section>
        ) : (
          <>
            {confirmation && (
              <div
                className={`mb-8 rounded-2xl border p-6 ${
                  confirmation.requiresOnlinePayment
                    ? 'border-indigo-200 bg-indigo-50'
                    : 'border-teal-200 bg-teal-50'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex-1 min-w-[260px]">
                    <span
                      className={`inline-block rounded-full px-3 py-1 text-xs font-semibold text-white ${
                        confirmation.requiresOnlinePayment ? 'bg-indigo-600' : 'bg-teal-600'
                      }`}
                    >
                      {confirmation.requiresOnlinePayment
                        ? 'Payment Required to Confirm'
                        : confirmation.paymentStatus === 'PARTIALLY_PAID'
                          ? 'Deposit Paid — Booking Confirmed'
                          : confirmation.paymentStatus === 'PAID'
                            ? 'Paid & Confirmed'
                            : 'Booking Confirmed'}
                    </span>
                    <h3 className="mt-2 text-2xl font-bold text-slate-900">
                      Queue Number: #{confirmation.queueNumber}
                    </h3>
                    <p className="text-sm text-slate-700">
                      {confirmation.doctorName} · Patient: {confirmation.patientName}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      Chit Ref:{' '}
                      <span className="font-mono font-semibold">
                        {confirmation.channelChitNumber}
                      </span>{' '}
                      · Total Payable:{' '}
                      <span className="font-semibold">
                        LKR {confirmation.totalPayable.toLocaleString()}
                      </span>{' '}
                      (Doctor LKR {confirmation.doctorFee.toLocaleString()} + Clinic LKR{' '}
                      {confirmation.clinicServiceFee.toLocaleString()})
                    </p>
                    {confirmation.paymentStatus === 'PARTIALLY_PAID' && (
                      <p className="mt-1 text-xs font-semibold text-indigo-800">
                        Paid Online: LKR {(confirmation.paidAmount ?? 0).toLocaleString()} ·
                        Balance Due at Reception: LKR{' '}
                        {(confirmation.balanceDue ?? 0).toLocaleString()}
                      </p>
                    )}

                    {confirmation.requiresOnlinePayment ? (
                      <div className="mt-4 max-w-md rounded-xl border border-indigo-200 bg-white p-4 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-700">
                            {confirmation.onlinePaymentPolicy === 'DEPOSIT'
                              ? 'Online Deposit Due Now'
                              : 'Online Full Payment Due Now'}
                          </span>
                          <span className="text-base font-bold text-indigo-700">
                            LKR {confirmation.requiredOnlineAmount.toLocaleString()}
                          </span>
                        </div>
                        {confirmation.balanceAfterOnline > 0 && (
                          <div className="text-[11px] text-slate-500">
                            Remaining balance payable at reception: LKR{' '}
                            {confirmation.balanceAfterOnline.toLocaleString()}
                          </div>
                        )}
                        <div className="text-[11px] font-mono text-slate-400">
                          Gateway Ref: {confirmation.gatewayRef} (Sandbox Mode)
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">
                            Card Last 4 Digits (Sandbox)
                          </label>
                          <input
                            value={cardLast4}
                            onChange={(e) => setCardLast4(e.target.value)}
                            maxLength={4}
                            className="mt-1 w-32 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs"
                          />
                        </div>
                        {payError && <p className="text-xs font-medium text-red-600">{payError}</p>}
                        <button
                          type="button"
                          disabled={payingOnline}
                          onClick={() =>
                            handleOnlinePay(
                              confirmation.appointmentId,
                              confirmation.gatewayRef,
                              'confirm',
                            )
                          }
                          className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {payingOnline
                            ? 'Processing Payment...'
                            : `Pay LKR ${confirmation.requiredOnlineAmount.toLocaleString()} Now`}
                        </button>
                      </div>
                    ) : (
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => printPass(confirmation)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <Printer className="h-3.5 w-3.5" /> Print QR Pass
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTrackQuery(confirmation.qrToken);
                            setActiveTab('track');
                            lookupBooking(confirmation.qrToken);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          Track Live Queue
                        </button>
                      </div>
                    )}
                  </div>
                  {!confirmation.requiresOnlinePayment && (
                    <div className="rounded-xl border border-teal-300 bg-white p-3 text-center">
                      <QrSvg token={confirmation.qrToken} size={140} />
                      <p className="mt-2 font-mono text-sm font-bold text-slate-900">
                        {confirmation.qrToken}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Scan at reception on arrival
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900">
                    Available Doctor Sessions
                  </h3>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <div className="relative flex-1 sm:flex-initial">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search doctor or specialty..."
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs focus:border-teal-600 focus:outline-none sm:w-64 sm:py-1.5"
                      />
                    </div>
                    {branches.length > 1 && (
                      <select
                        value={branchFilter}
                        onChange={(e) => setBranchFilter(e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium sm:py-1.5"
                      >
                        <option value="ALL">All Branches</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {availableDates.length > 1 && (
                  <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setDateFilter('ALL')}
                      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        dateFilter === 'ALL'
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      All Days
                    </button>
                    {availableDates.map((d) => (
                      <button
                        key={d.iso}
                        type="button"
                        onClick={() => setDateFilter(d.iso)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          dateFilter === d.iso
                            ? 'bg-teal-600 text-white shadow-sm'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {d.label} ({d.count})
                      </button>
                    ))}
                  </div>
                )}

                {loading ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                    Loading active sessions...
                  </div>
                ) : filteredSessions.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                    {sessions.length === 0
                      ? 'No active sessions available right now. Start the API and seed the database to view sessions.'
                      : 'No sessions match your search filter.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredSessions.map((s) => {
                      const total =
                        Number(s.doctor.defaultDoctorFee) + Number(s.doctor.defaultClinicFee);
                      const remaining = Math.max(0, s.maxPatients - s.bookedCount);
                      const isSelected = selectedSession?.id === s.id;
                      return (
                        <div
                          key={s.id}
                          onClick={() => {
                            if (isSelected) {
                              setSelectedSession(null);
                              return;
                            }
                            setSelectedSession(s);
                            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                              document
                                .getElementById('booking-form-card')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }
                          }}
                          className={`cursor-pointer rounded-2xl border p-4 transition active:scale-[0.99] ${
                            isSelected
                              ? 'border-teal-600 bg-teal-50/40 ring-2 ring-teal-500/20'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          {/* Row 1: Doctor Name + Total Fee cleanly aligned side-by-side */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <h4 className="truncate text-base font-bold text-slate-900">
                                {s.doctor.fullName}
                              </h4>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {s.doctor.specialties.map((sp) => sp.specialty.name).join(', ') ||
                                  'General'}
                                {s.branch.name ? ` · ${s.branch.name}` : ''}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="text-base font-extrabold text-teal-800">
                                LKR {total.toLocaleString()}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Dr {Number(s.doctor.defaultDoctorFee).toLocaleString()} + Clinic{' '}
                                {Number(s.doctor.defaultClinicFee).toLocaleString()}
                              </div>
                            </div>
                          </div>

                          {/* Row 2: Date & Time neatly grouped */}
                          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <Calendar className="h-3.5 w-3.5 text-teal-600" />
                              {new Date(s.sessionDate).toLocaleDateString()} ({s.label})
                            </span>
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <Clock className="h-3.5 w-3.5 text-teal-600" />
                              Starts{' '}
                              {new Date(s.expectedStartTime).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>

                          {/* Row 3: Slots & Payment Policy */}
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                              {remaining} / {s.maxPatients} slots left
                            </span>
                            {s.onlinePaymentPolicy && POLICY_BADGE[s.onlinePaymentPolicy] && (
                              <span
                                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${POLICY_BADGE[s.onlinePaymentPolicy].className}`}
                              >
                                {POLICY_BADGE[s.onlinePaymentPolicy].label}
                              </span>
                            )}
                            {s.delayMinutes && s.delayMinutes > 0 ? (
                              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                                Delayed ~{s.delayMinutes}m
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div id="booking-form-card" className="scroll-mt-20">
                <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="text-base font-semibold text-slate-900">
                    Complete Online Booking
                  </h3>
                  {!selectedSession ? (
                    <p className="mt-2 text-sm text-slate-500">
                      Select a doctor session from the left to enter patient details and get your
                      queue number.
                    </p>
                  ) : (
                    <form onSubmit={handleBook} className="mt-4 space-y-4">
                      <div className="flex items-start justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">
                            {selectedSession.doctor.fullName}
                          </div>
                          <div>
                            {selectedSession.label} · {selectedSession.branch.name}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedSession(null)}
                          className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          Clear
                        </button>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Patient Full Name
                        </label>
                        <input
                          required
                          value={patientName}
                          onChange={(e) => setPatientName(e.target.value)}
                          placeholder="e.g. Kamal Perera"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Mobile Number (for OTP &amp; Chit SMS)
                        </label>
                        <input
                          required
                          disabled={Boolean(otpToken)}
                          value={patientMobile}
                          onChange={(e) => setPatientMobile(e.target.value)}
                          placeholder="077 123 4567"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100"
                        />
                      </div>

                      {otpToken && (
                        <div className="space-y-2.5 rounded-xl border border-teal-200 bg-teal-50/60 p-3.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-teal-900">
                              OTP sent to {otpSentTo}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setOtpToken('');
                                setOtpCode('');
                                setOtpDemoCode('');
                                setError('');
                              }}
                              className="font-semibold text-slate-500 underline hover:text-slate-800"
                            >
                              Change number
                            </button>
                          </div>
                          {otpDemoCode && (
                            <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] text-indigo-900">
                              SMS Gateway is in <strong>Demo Mode</strong>. Test OTP code:{' '}
                              <span className="font-mono font-bold">{otpDemoCode}</span>
                            </div>
                          )}
                          <div>
                            <label className="block text-xs font-medium text-slate-700">
                              Enter 6-Digit Verification Code
                            </label>
                            <input
                              required
                              inputMode="numeric"
                              maxLength={6}
                              value={otpCode}
                              onChange={(e) =>
                                setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="123456"
                              className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-center font-mono text-lg font-bold tracking-[0.35em] focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>Code expires in 5 minutes</span>
                            <button
                              type="button"
                              disabled={otpCooldown > 0 || sendingOtp}
                              onClick={() => void handleSendOtp()}
                              className="font-semibold text-teal-700 hover:underline disabled:text-slate-400 disabled:no-underline"
                            >
                              {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend OTP'}
                            </button>
                          </div>
                        </div>
                      )}

                      {error && <p className="text-xs font-medium text-red-600">{error}</p>}
                      <button
                        type="submit"
                        disabled={submitting || sendingOtp}
                        className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        {!otpToken
                          ? sendingOtp
                            ? 'Sending OTP...'
                            : 'Send OTP Verification Code'
                          : submitting
                            ? 'Verifying & Booking...'
                            : 'Verify OTP & Confirm Booking'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Mobile App Bottom Navigation Bar */}
      <nav
        aria-label="Patient Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur pb-safe sm:hidden"
      >
        <div className="grid grid-cols-3 items-stretch px-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveTab('book')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
              activeTab === 'book' ? 'text-teal-700' : 'text-slate-500 active:bg-slate-100'
            }`}
          >
            <div
              className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                activeTab === 'book' ? 'bg-teal-100 text-teal-700' : ''
              }`}
            >
              <Calendar className="h-4 w-4" />
            </div>
            <span>Book Doctor</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('track')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
              activeTab === 'track' ? 'text-teal-700' : 'text-slate-500 active:bg-slate-100'
            }`}
          >
            <div
              className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                activeTab === 'track' ? 'bg-teal-100 text-teal-700' : ''
              }`}
            >
              <Search className="h-4 w-4" />
            </div>
            <span>Track Queue</span>
          </button>

          <Link
            href="/login"
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold text-slate-500 active:bg-slate-100"
          >
            <div className="flex h-7 w-12 items-center justify-center rounded-full">
              <UserCheck className="h-4 w-4" />
            </div>
            <span>Staff Login</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
