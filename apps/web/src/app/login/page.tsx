'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Lock, Stethoscope } from 'lucide-react';
import { apiFetch, setAuthSession } from '@/lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Clinic Owner', email: 'owner@lankacare.lk', route: '/owner' },
  { label: 'Receptionist', email: 'reception@lankacare.lk', route: '/reception' },
  { label: 'Doctor (Dr. Pereira)', email: 'pereira@lankacare.lk', route: '/doctor' },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('reception@lankacare.lk');
  const [password, setPassword] = useState('Admin@123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthSession(data.accessToken, data.user);
      const roles: string[] = data.user.roles || [];
      if (roles.includes('CLINIC_OWNER') || roles.includes('SUPER_ADMIN')) {
        router.push('/owner');
      } else if (roles.includes('DOCTOR')) {
        router.push('/doctor');
      } else {
        router.push('/reception');
      }
    } catch (err: any) {
      setError(err.message || 'Login failed');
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
            <p className="text-xs text-slate-500">Owner · Reception · Doctor Portal</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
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
            <label className="block text-xs font-medium text-slate-700">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-200 pt-4">
          <p className="mb-2 text-xs font-medium text-slate-500">Quick-fill seeded demo accounts (Admin@123):</p>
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

        <div className="mt-5 text-center text-xs text-slate-500">
          <Link href="/" className="text-teal-700 hover:underline">
            ← Back to Patient Online Booking
          </Link>
        </div>
      </div>
    </div>
  );
}

