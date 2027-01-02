'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { AlertCircle, Printer } from 'lucide-react';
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
  totalPayable: number;
  paidAmount: number;
  balanceDue: number;
  onlinePaymentPolicy?: 'PAY_AT_RECEPTION' | 'DEPOSIT' | 'FULL_PAYMENT';
  requiresOnlinePayment?: boolean;
  requiredOnlineAmount?: number;
  gatewayRef?: string | null;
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

function QrSvg({ token, size = 156 }: { token: string; size?: number }) {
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
      className="mx-auto inline-block rounded-xl bg-white p-1.5"
      style={{ width: size + 12, height: size + 12 }}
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
  // Desktop top-level tab ('book' | 'track') & Mobile 4-screen flow ('home' | 'form' | 'pass' | 'track')
  const [activeTab, setActiveTab] = useState<'book' | 'track'>('book');
  const [mobileScreen, setMobileScreen] = useState<'home' | 'form' | 'pass' | 'track'>('home');

  // Dynamic clinic branding (Site Name & Logo)
  const [siteName, setSiteName] = useState('Sethsa Channeling Center');
  const [siteLogo, setSiteLogo] = useState('');

  // Live sessions
  const [sessions, setSessions] = useState<PublicSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDayIso, setSelectedDayIso] = useState<string>(() => toLocalIsoDate(new Date()));
  const [selectedSession, setSelectedSession] = useState<PublicSession | null>(null);

  // Patient booking form + 2-step OTP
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
  const [error, setError] = useState('');

  // Online sandbox payment
  const [cardLast4, setCardLast4] = useState('4242');
  const [payingOnline, setPayingOnline] = useState(false);
  const [payError, setPayError] = useState('');

  // Live tracking
  const [trackQuery, setTrackQuery] = useState('');
  const [trackResult, setTrackResult] = useState<LookupResult | null>(null);
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');

  const next6Days = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      const iso = toLocalIsoDate(d);
      const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dayNum = d.getDate();
      return {
        iso,
        dayNum,
        top: i === 0 ? 'Today' : weekday,
        desktopLabel: i === 0 ? `Today, ${dayNum}` : `${weekday} ${dayNum}`,
        isToday: i === 0,
      };
    });
  }, []);

  async function fetchSessions() {
    try {
      const data = await apiFetch<PublicSession[]>('/sessions/public');
      setSessions(data);
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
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

  // Reset OTP when switching session
  useEffect(() => {
    setOtpToken('');
    setOtpCode('');
    setOtpSentTo('');
    setOtpDemoCode('');
    setError('');
  }, [selectedSession?.id]);

  // Resend OTP cooldown
  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  const activeSessions = useMemo(() => {
    const nowMs = Date.now();
    return sessions.filter((s) => {
      if (s.sessionEndTime) {
        const cutoffMs = new Date(s.sessionEndTime).getTime() + 20 * 60 * 1000;
        if (!Number.isNaN(cutoffMs) && nowMs > cutoffMs) return false;
      }
      return true;
    });
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeSessions.filter((s) => {
      if (getSessionIsoDate(s) !== selectedDayIso) return false;
      if (!q) return true;
      const specialties = s.doctor.specialties.map((sp) => sp.specialty.name).join(' ').toLowerCase();
      return (
        s.doctor.fullName.toLowerCase().includes(q) ||
        specialties.includes(q) ||
        s.label.toLowerCase().includes(q)
      );
    });
  }, [activeSessions, selectedDayIso, searchQuery]);

  async function handleSendOtp() {
    if (!selectedSession) {
      setError('Please select a doctor session first.');
      return;
    }
    if (!patientName.trim()) {
      setError('Please enter patient name.');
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
    if (!selectedSession) {
      setError('Please select a doctor session first.');
      return;
    }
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
      const confirmedPayload = {
        ...res,
        doctorName: selectedSession.doctor.fullName,
        sessionLabel: selectedSession.label,
        sessionDate: selectedSession.sessionDate,
        expectedStartTime: selectedSession.expectedStartTime,
        patientName: patientName.trim(),
        patientMobile: patientMobile.trim(),
      };
      setConfirmation(confirmedPayload);
      setMobileScreen('pass');
      setPatientName('');
      setPatientMobile('');
      setPatientAge('');
      setOtpToken('');
      setOtpCode('');
      setOtpSentTo('');
      setOtpDemoCode('');
      fetchSessions();
    } catch (err: any) {
      setError(err.message || 'Could not complete booking');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOnlinePay(
    appointmentId: string,
    gatewayRef: string,
    target: 'confirm' | 'track',
  ) {
    setPayingOnline(true);
    setPayError('');
    try {
      const res = await apiFetch('/payments/public/online-pay', {
        method: 'POST',
        body: JSON.stringify({
          appointmentId,
          gatewayRef,
          cardLast4: cardLast4.replace(/\D/g, '').slice(-4) || '4242',
        }),
      });
      if (target === 'confirm' && confirmation) {
        setConfirmation({
          ...confirmation,
          bookingStatus: res.bookingStatus,
          paymentStatus: res.paymentStatus,
          paidAmount: res.paidAmount,
          balanceDue: res.balanceDue,
          requiresOnlinePayment: false,
          requiredOnlineAmount: 0,
        });
      }
      if (target === 'track' && trackQuery.trim()) {
        await lookupBooking(trackQuery.trim());
      }
    } catch (err: any) {
      setPayError(err.message || 'Online payment failed');
    } finally {
      setPayingOnline(false);
    }
  }

  async function lookupBooking(queryText: string) {
    const q = queryText.trim();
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

  function handleTrack(e: React.FormEvent) {
    e.preventDefault();
    lookupBooking(trackQuery);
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
    body { font-family: system-ui, sans-serif; padding: 24px; text-align: center; color: #0f172a; }
    .card { border: 2px dashed #0f766e; border-radius: 16px; padding: 20px; max-width: 320px; margin: 0 auto; }
    .q { font-size: 56px; font-weight: 800; color: #0f766e; margin: 8px 0; line-height: 1; }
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
    <p class="meta">Total Payable: LKR ${pass.totalPayable.toLocaleString()}</p>
    <div class="qr">${svg}</div>
    <div class="token">${escapeHtml(pass.qrToken)}</div>
    <p style="font-size:11px;color:#475569;">Please show this QR at reception when you arrive.</p>
  </div>
  <script>window.onload = function(){ window.focus(); window.print(); };</script>
</body>
</html>`);
      win.document.close();
    });
  }

  const clinicInitial = (siteName.trim()[0] || 'S').toUpperCase();
  const selectedTotal = selectedSession
    ? Number(selectedSession.doctor.defaultDoctorFee) +
      Number(selectedSession.doctor.defaultClinicFee)
    : 0;

  // Shared Patient Details Form JSX (used in Desktop Right Panel AND Mobile Screen 2)
  const renderPatientForm = (isMobileForm: boolean) => (
    <form onSubmit={handleBook} className="flex flex-col gap-3.5">
      {selectedSession ? (
        <div className="flex items-start justify-between gap-2 rounded-xl bg-[#ecfdf5] px-3.5 py-3 text-[15px] text-[#0f172a]">
          <div className="min-w-0">
            <div className="font-bold">{selectedSession.doctor.fullName}</div>
            <div className="text-[13px] text-[#334155]">
              {getSessionIsoDate(selectedSession) === toLocalIsoDate(new Date()) ? 'Today, ' : ''}
              {formatDayShort(getSessionIsoDate(selectedSession))} ·{' '}
              {formatTimeShort(selectedSession.expectedStartTime)}
            </div>
          </div>
          {!isMobileForm && (
            <button
              type="button"
              onClick={() => setSelectedSession(null)}
              className="shrink-0 rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-semibold text-[#334155] hover:bg-slate-50"
            >
              Clear
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] px-3.5 py-4 text-sm text-[#475569]">
          Select a doctor session from the left to enter patient details and get your queue number.
        </div>
      )}

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-[#0f172a]">
        Patient name
        <input
          required
          autoComplete="name"
          disabled={!selectedSession}
          value={patientName}
          onChange={(e) => setPatientName(e.target.value)}
          placeholder="Full name"
          className="min-h-[48px] rounded-[12px] border border-[#94a3b8] bg-white px-3.5 text-[16px] font-normal text-[#0f172a] focus:border-[#0f766e] focus:outline-none disabled:bg-slate-100 lg:min-h-[48px]"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-[#0f172a]">
        Mobile number
        <input
          required
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          disabled={!selectedSession || Boolean(otpToken)}
          value={patientMobile}
          onChange={(e) => setPatientMobile(e.target.value)}
          placeholder="07X XXX XXXX"
          className="min-h-[48px] rounded-[12px] border border-[#94a3b8] bg-white px-3.5 text-[16px] font-normal text-[#0f172a] focus:border-[#0f766e] focus:outline-none disabled:bg-slate-100"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-[#0f172a]">
        Age <span className="text-xs font-normal text-[#64748b]">(optional)</span>
        <input
          inputMode="numeric"
          disabled={!selectedSession}
          value={patientAge}
          onChange={(e) => setPatientAge(e.target.value.replace(/\D/g, '').slice(0, 3))}
          placeholder="Years"
          className="min-h-[48px] rounded-[12px] border border-[#94a3b8] bg-white px-3.5 text-[16px] font-normal text-[#0f172a] focus:border-[#0f766e] focus:outline-none disabled:bg-slate-100"
        />
      </label>

      {otpToken && (
        <div className="space-y-2 rounded-xl border border-[#0f766e]/30 bg-[#ecfdf5] p-3.5">
          <div className="text-xs font-bold text-[#115e59]">
            Enter 6-digit OTP sent to {otpSentTo}
          </div>
          {otpDemoCode && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
              Demo OTP Code:{' '}
              <strong className="font-mono tracking-widest">{otpDemoCode}</strong>
            </div>
          )}
          <input
            required
            inputMode="numeric"
            maxLength={6}
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="min-h-[48px] w-full rounded-[10px] border border-[#0f766e] bg-white px-3 text-center font-mono text-lg font-bold tracking-[0.35em] text-[#0f172a] focus:outline-none"
          />
          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setOtpToken('');
                setOtpCode('');
                setOtpDemoCode('');
              }}
              className="font-semibold text-[#475569] hover:underline"
            >
              Change number
            </button>
            <button
              type="button"
              disabled={otpCooldown > 0 || sendingOtp}
              onClick={() => void handleSendOtp()}
              className="font-semibold text-[#0f766e] hover:underline disabled:text-slate-400"
            >
              {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-600">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!selectedSession || submitting || sendingOtp}
        className="min-h-[52px] w-full rounded-[12px] bg-[#0f766e] px-4 text-[16px] font-bold text-white transition hover:bg-[#115e59] active:scale-[0.99] disabled:opacity-50"
      >
        {!otpToken
          ? sendingOtp
            ? 'Sending OTP...'
            : 'Confirm and get queue number'
          : submitting
            ? 'Confirming...'
            : 'Verify OTP & get queue number'}
      </button>

      {selectedSession && (
        <div className="text-center text-[14px] text-[#475569]">
          {selectedSession.onlinePaymentPolicy === 'FULL_PAYMENT'
            ? `Online full payment: LKR ${selectedTotal.toLocaleString()}`
            : selectedSession.onlinePaymentPolicy === 'DEPOSIT'
              ? `Online deposit required. Total LKR ${selectedTotal.toLocaleString()}.`
              : `Pay LKR ${selectedTotal.toLocaleString()} at reception.`}
        </div>
      )}
    </form>
  );

  // Shared Queue Pass Confirmation Card
  const renderQueuePass = () => {
    if (!confirmation) return null;
    const passDateIso = confirmation.sessionDate
      ? String(confirmation.sessionDate).slice(0, 10)
      : toLocalIsoDate(new Date());
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[22px] font-bold text-[#115e59]">Booking confirmed</h2>
          <button
            type="button"
            onClick={() => {
              setConfirmation(null);
              setMobileScreen('home');
            }}
            className="rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-semibold text-[#334155] hover:bg-slate-50"
          >
            Book another
          </button>
        </div>

        <div className="flex flex-col items-center gap-3 rounded-[16px] border border-[#e2e8f0] bg-white p-5 text-center">
          <div className="text-[14px] text-[#475569]">Your queue number</div>
          <div className="text-[72px] font-extrabold leading-none text-[#0f766e]">
            {padQueue(confirmation.queueNumber)}
          </div>

          {confirmation.requiresOnlinePayment ? (
            <div className="w-full space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-left">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  {confirmation.onlinePaymentPolicy === 'DEPOSIT'
                    ? 'Online Deposit Due Now'
                    : 'Online Full Payment Due Now'}
                </span>
                <span className="text-base font-bold text-indigo-700">
                  LKR {Number(confirmation.requiredOnlineAmount || 0).toLocaleString()}
                </span>
              </div>
              <input
                value={cardLast4}
                onChange={(e) => setCardLast4(e.target.value)}
                maxLength={4}
                placeholder="Card last 4"
                className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
              />
              {payError && <p className="text-xs font-semibold text-rose-600">{payError}</p>}
              <button
                type="button"
                disabled={payingOnline}
                onClick={() =>
                  handleOnlinePay(confirmation.appointmentId, confirmation.gatewayRef, 'confirm')
                }
                className="min-h-[44px] w-full rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {payingOnline
                  ? 'Processing...'
                  : `Pay LKR ${Number(confirmation.requiredOnlineAmount || 0).toLocaleString()} Now`}
              </button>
            </div>
          ) : (
            <>
              <QrSvg token={confirmation.qrToken} size={156} />
              <div className="font-mono text-xs font-bold text-[#334155]">
                {confirmation.qrToken}
              </div>
            </>
          )}

          <div className="text-[15px] leading-relaxed text-[#0f172a]">
            <strong>{confirmation.doctorName}</strong>
            <br />
            {formatDayShort(passDateIso)}
            {confirmation.expectedStartTime
              ? ` · ${formatTimeShort(confirmation.expectedStartTime)}`
              : ''}
            <br />
            <span className="text-[#475569]">
              Pay LKR {Number(confirmation.totalPayable || 0).toLocaleString()} at reception
            </span>
          </div>

          {!confirmation.requiresOnlinePayment && (
            <div className="mt-1 flex w-full flex-wrap gap-2">
              <button
                type="button"
                onClick={() => printPass(confirmation)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0f172a] px-3 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Printer className="h-4 w-4" /> Print QR pass
              </button>
              <button
                type="button"
                onClick={() => {
                  const q = confirmation.patientMobile || confirmation.qrToken;
                  setTrackQuery(q);
                  setActiveTab('track');
                  setMobileScreen('track');
                  lookupBooking(q);
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#ccfbf1] px-3 text-xs font-bold text-[#115e59] hover:bg-[#99f6e4]"
              >
                Track live queue
              </button>
            </div>
          )}
        </div>

        <div className="text-center text-[14px] text-[#334155]">
          Take a screenshot and show it when you arrive.
        </div>
      </div>
    );
  };

  // Shared Track My Booking View
  const renderTrackView = () => (
    <div className="mx-auto flex w-full max-w-[540px] flex-col gap-4">
      <h1 className="text-[24px] font-bold text-[#0f172a] lg:text-[30px]">Track my booking</h1>

      <form onSubmit={handleTrack} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-[#0f172a]">
          Mobile number used to book
          <input
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={trackQuery}
            onChange={(e) => setTrackQuery(e.target.value)}
            placeholder="07X XXX XXXX"
            className="min-h-[52px] rounded-[12px] border border-[#94a3b8] bg-white px-3.5 text-[16px] font-normal text-[#0f172a] focus:border-[#0f766e] focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={tracking}
          className="min-h-[52px] rounded-[12px] bg-[#0f766e] text-[17px] font-bold text-white transition hover:bg-[#115e59] disabled:opacity-50"
        >
          {tracking ? 'Checking...' : 'Check my place'}
        </button>
        {trackError && (
          <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-600">
            <AlertCircle className="h-4 w-4 shrink-0" /> {trackError}
          </p>
        )}
      </form>

      {trackResult && (
        <div className="flex flex-col gap-3.5 rounded-[16px] border border-[#e2e8f0] bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-lg font-bold text-[#0f172a]">{trackResult.doctorName}</div>
              <div className="text-xs text-[#475569]">
                {trackResult.patientName} · {trackResult.sessionLabel}
              </div>
            </div>
            <span className="rounded-full bg-[#ecfdf5] px-2.5 py-1 text-xs font-bold text-[#115e59]">
              {trackResult.queueStatus || trackResult.bookingStatus}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[12px] bg-[#f1f5f9] p-3.5">
              <div className="text-[13px] text-[#334155]">Now seeing</div>
              <div className="mt-1 text-[36px] font-extrabold leading-none text-[#0f172a]">
                {padQueue(trackResult.currentQueueNumber)}
              </div>
            </div>
            <div className="rounded-[12px] bg-[#ecfdf5] p-3.5">
              <div className="text-[13px] text-[#334155]">Your number</div>
              <div className="mt-1 text-[36px] font-extrabold leading-none text-[#0f766e]">
                {padQueue(trackResult.queueNumber)}
              </div>
            </div>
          </div>

          <div className="text-[15px] text-[#0f172a]">
            <strong>
              {trackResult.patientsAhead}{' '}
              {trackResult.patientsAhead === 1 ? 'number' : 'numbers'} to go.
            </strong>{' '}
            {trackResult.estimatedTime
              ? `Estimated time ${formatTimeShort(trackResult.estimatedTime)}.`
              : ''}
          </div>

          {trackResult.delayMinutes > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              Session delayed by approximately {trackResult.delayMinutes} minutes.
            </div>
          )}

          {trackResult.qrToken ? (
            <div className="flex flex-col items-center gap-1.5 border-t border-[#f1f5f9] pt-3">
              <QrSvg token={trackResult.qrToken} size={120} />
              <div className="font-mono text-xs font-bold text-[#334155]">{trackResult.qrToken}</div>
            </div>
          ) : (
            <div className="border-t border-[#f1f5f9] pt-2.5 text-center text-[11px] text-[#64748b]">
              Personal details &amp; QR pass are masked for mobile lookup to protect patient privacy. Show your SMS chit at reception.
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f4f7f7] text-[#0f172a]">
      {/* ===== HEADER (Matches Sethsa Redesign for Mobile & Desktop) ===== */}
      <header className="sticky top-0 z-30 border-b border-[#e2e8f0] bg-white">
        <div className="mx-auto flex max-w-[1100px] items-center gap-2.5 px-4 py-2.5 lg:gap-4 lg:px-6 lg:py-3.5">
          {/* Logo Badge */}
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[#0f766e] text-base font-bold text-white"
          >
            {siteLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={siteLogo}
                alt={siteName}
                className="h-7 w-7 rounded-md bg-white object-contain p-0.5"
              />
            ) : (
              clinicInitial
            )}
          </div>

          {/* Site Name */}
          <div className="min-w-0 flex-1 truncate text-[16px] font-bold text-[#0f172a] lg:text-[20px]">
            {siteName}
          </div>

          {/* Desktop Navigation */}
          <div className="hidden items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={() => setActiveTab('book')}
              className={`min-h-[44px] rounded-[10px] px-4 text-[15px] font-bold transition ${
                activeTab === 'book'
                  ? 'bg-[#ccfbf1] text-[#115e59]'
                  : 'bg-transparent text-[#115e59] hover:bg-[#ecfdf5]'
              }`}
            >
              Book
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('track')}
              className={`min-h-[44px] rounded-[10px] px-4 text-[15px] font-bold transition ${
                activeTab === 'track'
                  ? 'bg-[#ccfbf1] text-[#115e59]'
                  : 'bg-transparent text-[#115e59] hover:bg-[#ecfdf5]'
              }`}
            >
              Track my booking
            </button>
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#cbd5e1] bg-white px-4 text-[15px] font-medium text-[#334155] transition hover:bg-slate-50"
            >
              Staff / Doctor Portal
            </Link>
          </div>

          {/* Mobile Staff Button */}
          <Link
            href="/login"
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-[10px] border border-[#cbd5e1] bg-white px-3 text-[14px] font-medium text-[#334155] lg:hidden"
          >
            Staff
          </Link>
        </div>
      </header>

      {/* ================================================================= */}
      {/* DESKTOP VIEW (lg+)                                                */}
      {/* ================================================================= */}
      <main className="mx-auto hidden max-w-[1100px] px-6 py-8 lg:block">
        {activeTab === 'track' ? (
          renderTrackView()
        ) : (
          <div className="flex items-start gap-6">
            {/* Left Column: Doctor Booking List */}
            <section className="flex min-w-0 flex-1 flex-col gap-4">
              <h1 className="text-[30px] font-bold leading-tight text-[#0f172a]">
                Book your doctor
              </h1>

              {/* 6-Day Date Pills */}
              <div className="flex flex-wrap gap-2">
                {next6Days.map((d) => {
                  const active = selectedDayIso === d.iso;
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => setSelectedDayIso(d.iso)}
                      className={`min-h-[48px] rounded-[12px] px-[18px] text-[15px] font-medium transition ${
                        active
                          ? 'bg-[#0f766e] text-white'
                          : 'border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-slate-50'
                      }`}
                    >
                      {d.desktopLabel}
                    </button>
                  );
                })}
              </div>

              {/* Search Input */}
              <input
                aria-label="Search doctor or specialty"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search doctor or specialty"
                className="min-h-[48px] w-full rounded-[12px] border border-[#cbd5e1] bg-white px-3.5 text-[16px] text-[#0f172a] focus:border-[#0f766e] focus:outline-none"
              />

              {/* Doctor Cards */}
              {loading ? (
                <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-8 text-center text-sm text-[#475569]">
                  Loading available doctors...
                </div>
              ) : filteredSessions.length === 0 ? (
                <div className="rounded-[16px] border border-dashed border-[#94a3b8] bg-white p-8 text-center text-[15px] text-[#334155]">
                  No doctor sessions scheduled for{' '}
                  <strong>{formatDayShort(selectedDayIso)}</strong>. Try another day above.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {filteredSessions.map((s) => {
                    const total =
                      Number(s.doctor.defaultDoctorFee) + Number(s.doctor.defaultClinicFee);
                    const remaining = Math.max(0, s.maxPatients - s.bookedCount);
                    const isSelected = selectedSession?.id === s.id;
                    const sIso = getSessionIsoDate(s);
                    const isToday = sIso === toLocalIsoDate(new Date());
                    const specialty =
                      s.doctor.specialties.map((sp) => sp.specialty.name).join(', ') || 'General';

                    return (
                      <article
                        key={s.id}
                        onClick={() => {
                          setConfirmation(null);
                          setSelectedSession(isSelected ? null : s);
                        }}
                        className={`flex cursor-pointer flex-wrap items-start justify-between gap-4 rounded-[16px] bg-white p-5 transition ${
                          isSelected
                            ? 'border-2 border-[#0f766e]'
                            : 'border border-[#e2e8f0] hover:border-[#94a3b8]'
                        }`}
                      >
                        <div>
                          <h2 className="text-[22px] font-bold leading-snug text-[#0f172a]">
                            {s.doctor.fullName}
                          </h2>
                          <div className="text-[15px] text-[#475569]">{specialty}</div>
                          <div className="mt-3 text-[18px] font-bold text-[#115e59]">
                            {isToday ? 'Today, ' : ''}
                            {formatDayShort(sIso)} · {formatTimeShort(s.expectedStartTime)}
                          </div>
                          {s.maxPatients > 0 && (
                            <div className="mt-0.5 text-[14px] font-medium text-[#166534]">
                              {remaining} of {s.maxPatients} places left
                            </div>
                          )}
                        </div>

                        <div className="text-right">
                          <div className="text-[22px] font-bold text-[#0f172a]">
                            LKR {total.toLocaleString()}
                          </div>
                          <div className="text-[13px] text-[#475569]">
                            Doctor {Number(s.doctor.defaultDoctorFee).toLocaleString()} + Clinic{' '}
                            {Number(s.doctor.defaultClinicFee).toLocaleString()}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right Column: Patient Details or Confirmed Pass */}
            <aside className="sticky top-24 w-[360px] shrink-0 rounded-[16px] border border-[#e2e8f0] bg-white p-5">
              {confirmation ? (
                renderQueuePass()
              ) : (
                <div className="flex flex-col gap-3.5">
                  <h2 className="text-[20px] font-bold text-[#0f172a]">Patient details</h2>
                  {renderPatientForm(false)}
                </div>
              )}
            </aside>
          </div>
        )}

        <footer className="mt-8 border-t border-[#e2e8f0] pt-4 text-center text-xs text-[#64748b]">
          <Link href="/privacy" className="underline underline-offset-2 hover:text-[#0f766e]">
            Patient Privacy Notice (Sri Lanka PDPA)
          </Link>
        </footer>
      </main>

      {/* ================================================================= */}
      {/* MOBILE VIEW (< lg) — 4-Screen Native App Flow                     */}
      {/* ================================================================= */}
      <main className="flex flex-col gap-3.5 p-4 pb-24 lg:hidden">
        {/* Screen 1: Book your doctor */}
        {mobileScreen === 'home' && (
          <>
            <h1 className="text-[24px] font-bold text-[#0f172a]">Book your doctor</h1>

            {/* 6-Day Grid */}
            <div className="grid grid-cols-6 gap-1.5">
              {next6Days.map((d) => {
                const active = selectedDayIso === d.iso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedDayIso(d.iso)}
                    className={`flex h-[62px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-[14px] border transition ${
                      active
                        ? 'border-[#0f766e] bg-[#0f766e] text-white'
                        : 'border-[#cbd5e1] bg-white text-[#0f172a]'
                    }`}
                  >
                    <span className="text-[12px] leading-none">{d.top}</span>
                    <span className="text-[19px] font-bold leading-tight">{d.dayNum}</span>
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <input
              aria-label="Search doctor or specialty"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search doctor or specialty"
              className="min-h-[48px] w-full rounded-[12px] border border-[#cbd5e1] bg-white px-3.5 text-[16px] text-[#0f172a] focus:border-[#0f766e] focus:outline-none"
            />

            {/* Mobile Doctor Session Cards */}
            {loading ? (
              <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-6 text-center text-sm text-[#475569]">
                Loading available doctors...
              </div>
            ) : filteredSessions.length === 0 ? (
              <div className="rounded-[16px] border border-dashed border-[#94a3b8] bg-white p-5 text-[15px] text-[#334155]">
                No doctor sessions scheduled for{' '}
                <strong>{formatDayShort(selectedDayIso)}</strong>. Tap another day above.
              </div>
            ) : (
              filteredSessions.map((s) => {
                const total =
                  Number(s.doctor.defaultDoctorFee) + Number(s.doctor.defaultClinicFee);
                const remaining = Math.max(0, s.maxPatients - s.bookedCount);
                const sIso = getSessionIsoDate(s);
                const isToday = sIso === toLocalIsoDate(new Date());
                const specialty =
                  s.doctor.specialties.map((sp) => sp.specialty.name).join(', ') || 'General';

                return (
                  <article
                    key={s.id}
                    className="flex flex-col gap-3 rounded-[16px] border border-[#e2e8f0] bg-white p-4"
                  >
                    <div>
                      <h2 className="text-[20px] font-bold leading-snug text-[#0f172a]">
                        {s.doctor.fullName}
                      </h2>
                      <div className="text-[14px] text-[#475569]">{specialty}</div>
                    </div>

                    <div className="flex flex-col gap-0.5 rounded-[12px] bg-[#ecfdf5] p-3">
                      <div className="text-[18px] font-bold text-[#115e59]">
                        {isToday ? 'Today, ' : ''}
                        {formatTimeShort(s.expectedStartTime)}
                      </div>
                      <div className="text-[14px] text-[#334155]">
                        {formatDayShort(sIso)} · {s.label}
                      </div>
                    </div>

                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <div className="text-[20px] font-bold text-[#0f172a]">
                          LKR {total.toLocaleString()}
                        </div>
                        <div className="text-[13px] text-[#475569]">
                          Doctor {Number(s.doctor.defaultDoctorFee).toLocaleString()} + Clinic{' '}
                          {Number(s.doctor.defaultClinicFee).toLocaleString()}
                        </div>
                      </div>
                      {s.maxPatients > 0 && (
                        <div className="text-right text-[14px] font-semibold text-[#166534]">
                          {remaining} of {s.maxPatients} places left
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setConfirmation(null);
                        setSelectedSession(s);
                        setMobileScreen('form');
                      }}
                      className="min-h-[52px] w-full rounded-[12px] bg-[#0f766e] text-[17px] font-bold text-white transition active:scale-[0.99]"
                    >
                      Book this session
                    </button>

                    <div className="text-center text-[13px] text-[#475569]">
                      {s.onlinePaymentPolicy === 'FULL_PAYMENT'
                        ? 'Online full payment required.'
                        : s.onlinePaymentPolicy === 'DEPOSIT'
                          ? 'Online deposit required to confirm.'
                          : 'No online payment. Pay at reception.'}
                    </div>
                  </article>
                );
              })
            )}
          </>
        )}

        {/* Screen 2: Patient details */}
        {mobileScreen === 'form' && (
          <>
            <button
              type="button"
              onClick={() => setMobileScreen('home')}
              className="self-start min-h-[44px] text-[16px] font-semibold text-[#0f766e]"
            >
              ← Back
            </button>
            <h1 className="text-[24px] font-bold text-[#0f172a]">Patient details</h1>
            {renderPatientForm(true)}
          </>
        )}

        {/* Screen 3: Queue pass */}
        {mobileScreen === 'pass' && renderQueuePass()}

        {/* Screen 4: Track my booking */}
        {mobileScreen === 'track' && renderTrackView()}

        <div className="pt-2 text-center text-xs text-[#64748b]">
          <Link href="/privacy" className="underline underline-offset-2 hover:text-[#0f766e]">
            Patient Privacy Notice (PDPA)
          </Link>
        </div>
      </main>

      {/* ===== MOBILE BOTTOM NAVIGATION BAR (< lg) ===== */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 gap-2 border-t border-[#e2e8f0] bg-white px-4 py-2 pb-safe lg:hidden"
      >
        <button
          type="button"
          onClick={() => {
            setActiveTab('book');
            setMobileScreen(confirmation ? 'pass' : 'home');
          }}
          className={`min-h-[52px] rounded-[12px] text-[15px] font-bold text-[#115e59] transition ${
            mobileScreen !== 'track' ? 'bg-[#ccfbf1]' : 'bg-white'
          }`}
        >
          Book
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('track');
            setMobileScreen('track');
          }}
          className={`min-h-[52px] rounded-[12px] text-[15px] font-bold text-[#115e59] transition ${
            mobileScreen === 'track' ? 'bg-[#ccfbf1]' : 'bg-white'
          }`}
        >
          Track my booking
        </button>
      </nav>
    </div>
  );
}
