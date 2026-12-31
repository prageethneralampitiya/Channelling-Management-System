'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { KeyRound, Lock, ShieldCheck, Stethoscope } from 'lucide-react';
import { apiFetch, setAuthSession } from '@/lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Super Admin', email: 'superadmin@cms.lk' },
  { label: 'Clinic Owner', email: 'owner@lankacare.lk' },
  { label: 'Receptionist', email: 'reception@lankacare.lk' },
  { label: 'Doctor', email: 'pereira@lankacare.lk' },
];

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | '2fa' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('reception@lankacare.lk');
  const [password, setPassword] = useState('Admin@123');
  const [totpCode, setTotpCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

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

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(mode === '2fa' && totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        }),
      });
      if (data.requires2fa) {
        setMode('2fa');
        setInfo('Enter the 6-digit code from your authenticator app to complete sign-in.');
        return;
      }
      setAuthSession(data.accessToken, data.user);
      redirectByRole(data.user.roles || []);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');
    try {
      const res = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
        setInfo(`Dev reset token generated (auto-filled below): ${res.devResetToken}`);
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
        body: JSON.stringify({ email, token: resetToken, newPassword }),
      });
      setPassword(newPassword);
      setNewPassword('');
      setResetToken('');
      setMode('login');
      setInfo('Password reset successfully. You can now sign in.');
    } catch (err: any) {
      setError(err.message || 'Reset failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-white">
            <Stethoscope className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Clinic CMS Login</h1>
            <p className="text-xs text-slate-500">Super Admin · Owner · Reception · Doctor</p>
          </div>
        </div>

        {info && (
          <div className="mb-4 break-all rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-900">
            {info}
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        {(mode === 'login' || mode === '2fa') && (
          <form onSubmit={handleLogin} className="space-y-4">
            {mode === 'login' ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setInfo('');
                        setMode('forgot');
                      }}
                      className="text-[11px] font-medium text-teal-700 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <ShieldCheck className="h-4 w-4 text-teal-600" /> 6-Digit Authenticator Code
                </label>
                <input
                  required
                  autoFocus
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-widest focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setTotpCode('');
                    setInfo('');
                  }}
                  className="mt-2 text-xs text-slate-500 hover:underline"
                >
                  ← Back to password login
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Lock className="h-4 w-4" />
              {loading ? 'Verifying...' : mode === '2fa' ? 'Verify & Sign In' : 'Sign In'}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgot} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Account Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              {loading ? 'Generating Token...' : 'Request Reset Token'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setInfo('');
              }}
              className="w-full text-center text-xs text-slate-500 hover:underline"
            >
              ← Back to Sign In
            </button>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleReset} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Reset Token</label>
              <input
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">New Password (min 6)</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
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
              className="w-full text-center text-xs text-slate-500 hover:underline"
            >
              ← Back to Sign In
            </button>
          </form>
        )}

        {mode === 'login' && (
          <div className="mt-6 border-t border-slate-200 pt-4">
            <p className="mb-2 text-xs font-medium text-slate-500">
              Quick-fill seeded demo accounts (Admin@123):
            </p>
            <div className="flex flex-wrap gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword('Admin@123');
                  }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 text-center text-xs text-slate-500">
          <Link href="/" className="text-teal-700 hover:underline">
            ← Back to Patient Online Booking
          </Link>
        </div>
      </div>
    </div>
  );
}
