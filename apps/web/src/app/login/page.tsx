'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { apiFetch, setAuthSession } from '@/lib/api';
import { SiteBranding } from '@/components/SiteBrandingLoader';

const DEMO_ACCOUNTS = [
  { label: 'Super Admin', email: 'superadmin@cms.lk' },
  { label: 'Clinic Owner', email: 'owner@lankacare.lk' },
  { label: 'Receptionist', email: 'reception@lankacare.lk' },
  { label: 'Doctor', email: 'pereira@lankacare.lk' },
  { label: 'Pharmacist', email: 'pharmacy@lankacare.lk' },
];

export default function LoginPage() {
  const router = useRouter();
  const [branding, setBranding] = useState<SiteBranding>({
    siteName: '',
    faviconDataUrl: '',
    loginSubtitle: '',
    hideFastLogin: false,
    showDemoQuickFill: true,
  });

  const [mode, setMode] = useState<'login' | '2fa' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('reason') === 'idle') {
        setInfo(
          'You were automatically signed out after 30 minutes of inactivity to protect patient privacy.',
        );
      }
    } catch {
      // ignore
    }

    try {
      const cached = window.localStorage.getItem('cms_site_branding_v1');
      if (cached) {
        setBranding(JSON.parse(cached));
      }
    } catch {
      // ignore
    }

    apiFetch<SiteBranding>('/branding/public')
      .then((data) => {
        if (data) setBranding(data);
      })
      .catch(() => {});

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<SiteBranding>).detail;
      if (detail) setBranding(detail);
    };
    window.addEventListener('cms:branding-updated', onUpdated);
    return () => window.removeEventListener('cms:branding-updated', onUpdated);
  }, []);

  function redirectByRole(roles: string[]) {
    if (
      roles.includes('SUPER_ADMIN') ||
      roles.includes('CLINIC_OWNER') ||
      roles.includes('PHARMACIST')
    ) {
      router.push('/admin');
    } else if (roles.includes('DOCTOR')) {
      router.push('/doctor');
    } else {
      router.push('/reception');
    }
  }

  async function submitCredentials(targetEmail: string, targetPassword: string) {
    if (loading) return;
    setLoading(true);
    setError('');
    setInfo('');
    let succeeded = false;
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: targetEmail.trim(),
          password: targetPassword,
          ...(mode === '2fa' && totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        }),
      });
      if (data.requires2fa) {
        setMode('2fa');
        setInfo('Enter the 6-digit code from your authenticator app to complete sign-in.');
        return;
      }
      setAuthSession(data.accessToken, data.user);
      succeeded = true;
      redirectByRole(data.user.roles || []);
    } catch (err: any) {
      setError(err.message || 'Invalid email or password');
    } finally {
      if (!succeeded) {
        setLoading(false);
      }
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    await submitCredentials(email, password);
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');
    try {
      const res = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
        setInfo(`Reset token generated: ${res.devResetToken}`);
      } else {
        setInfo(res.message);
      }
      setMode('reset');
    } catch (err: any) {
      setError(err.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), token: resetToken, newPassword }),
      });
      setPassword(newPassword);
      setNewPassword('');
      setResetToken('');
      setMode('login');
      setInfo('Password updated. You can now sign in.');
    } catch (err: any) {
      setError(err.message || 'Reset failed');
    } finally {
      setLoading(false);
    }
  }

  const displayName = branding.siteName?.trim() || 'Clinic Management System';
  const displaySubtitle =
    branding.loginSubtitle?.trim() || 'Staff & Clinic Management Portal';

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#eef7f5] via-[#f8fafc] to-[#e6f2ef] px-4 py-10">
      {/* Subtle decorative glow */}
      <div className="pointer-events-none absolute -top-24 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-[#2f7f73]/10 blur-3xl" />

      <div className="relative z-10 w-full max-w-[420px]">
        <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-xl shadow-slate-900/5">
          {/* Top Brand Strip */}
          <div className="bg-gradient-to-r from-[#163832] to-[#2f7f73] px-7 py-6 text-white">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
                {branding.faviconDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={branding.faviconDataUrl}
                    alt={displayName}
                    className="h-9 w-9 rounded-lg bg-white object-contain p-0.5"
                  />
                ) : (
                  <Stethoscope className="h-6 w-6 text-white" />
                )}
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold tracking-tight text-white">
                  {displayName}
                </h1>
                <p className="truncate text-xs text-teal-100/90">{displaySubtitle}</p>
              </div>
            </div>
          </div>

          <div className="p-7">
            {info && (
              <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-900">
                {info}
              </div>
            )}
            {error && (
              <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}

            {(mode === 'login' || mode === '2fa') && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Email Address
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      disabled={mode === '2fa'}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@clinic.lk"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/50 py-2.5 pl-9 pr-3 text-sm text-slate-900 transition focus:border-[#2f7f73] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2f7f73]/20 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700">Password</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setError('');
                          setInfo('');
                        }}
                        className="text-xs font-semibold text-[#2f7f73] hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      disabled={mode === '2fa'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/50 py-2.5 pl-9 pr-10 text-sm text-slate-900 transition focus:border-[#2f7f73] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2f7f73]/20 disabled:bg-slate-100"
                    />
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {mode === '2fa' && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                      <ShieldCheck className="h-4 w-4" /> Authenticator 6-Digit Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      autoFocus
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="mt-2 w-full rounded-xl border border-teal-300 bg-white px-3 py-2 text-center font-mono text-lg font-bold tracking-[0.35em] focus:border-[#2f7f73] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setTotpCode('');
                        setInfo('');
                      }}
                      className="mt-2 text-[11px] font-semibold text-slate-600 hover:underline"
                    >
                      ← Use a different account
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2f7f73] px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-[#2f7f73]/25 transition hover:bg-[#24665c] disabled:opacity-50"
                >
                  <Lock className="h-4 w-4" />
                  {loading
                    ? 'Signing in...'
                    : mode === '2fa'
                      ? 'Verify & Sign In'
                      : 'Sign In'}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Account Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@clinic.lk"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-[#2f7f73] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2f7f73] px-4 py-3 text-sm font-semibold text-white hover:bg-[#24665c] disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  {loading ? 'Generating Reset Token...' : 'Request Password Reset'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfo('');
                  }}
                  className="w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  ← Back to Sign In
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={handleReset} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Reset Token</label>
                  <input
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-xs focus:border-[#2f7f73] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    New Password (min 6 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-[#2f7f73] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-[#2f7f73] px-4 py-3 text-sm font-semibold text-white hover:bg-[#24665c] disabled:opacity-50"
                >
                  {loading ? 'Resetting...' : 'Reset Password'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfo('');
                  }}
                  className="w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  ← Back to Sign In
                </button>
              </form>
            )}

            {/* Fast-Login Quick-Fill for All Roles (Super Admin can turn OFF in Settings when going live) */}
            {!branding.hideFastLogin && mode === 'login' && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <p className="mb-2 text-[11px] font-medium text-slate-500">
                  1-Tap Fast Login (Admin@123):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DEMO_ACCOUNTS.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setEmail(acc.email);
                        setPassword('Admin@123');
                        void submitCredentials(acc.email, 'Admin@123');
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {acc.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 border-t border-slate-100 pt-4 text-center">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2f7f73] hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Patient Online Booking
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
