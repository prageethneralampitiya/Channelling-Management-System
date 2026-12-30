'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  Building2,
  Calendar,
  CheckCircle2,
  DollarSign,
  ExternalLink,
  Globe,
  KeyRound,
  ShieldCheck,
  Stethoscope,
  Tv,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  user: any;
  tenantKey: string;
}

export function AdminOverviewTab({ user, tenantKey }: Props) {
  const [overview, setOverview] = useState<any>(null);
  const [error, setError] = useState('');
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwStatus, setPwStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  // 2FA state
  const [twoFaEnabled, setTwoFaEnabled] = useState<boolean>(Boolean(user?.twoFaEnabled));
  const [twoFaSetup, setTwoFaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [twoFaQrSvg, setTwoFaQrSvg] = useState('');
  const [twoFaCode, setTwoFaCode] = useState('');
  const [disablePw, setDisablePw] = useState('');
  const [twoFaStatus, setTwoFaStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  const roles: string[] = user?.roles || [];
  const canOpenReception = roles.some((r) =>
    ['SUPER_ADMIN', 'CLINIC_OWNER', 'RECEPTIONIST'].includes(r),
  );
  const canOpenDoctor = roles.some((r) =>
    ['SUPER_ADMIN', 'CLINIC_OWNER', 'DOCTOR'].includes(r),
  );

  useEffect(() => {
    setError('');
    apiFetch('/admin/overview')
      .then(setOverview)
      .catch((err) => setError(err.message || 'Failed to load overview'));
    apiFetch('/auth/me')
      .then((me) => setTwoFaEnabled(Boolean(me?.twoFaEnabled)))
      .catch(() => {});
  }, [tenantKey]);

  useEffect(() => {
    if (!twoFaSetup?.otpauthUri) {
      setTwoFaQrSvg('');
      return;
    }
    QRCode.toString(twoFaSetup.otpauthUri, { type: 'svg', width: 140, margin: 1 })
      .then(setTwoFaQrSvg)
      .catch(() => setTwoFaQrSvg(''));
  }, [twoFaSetup]);

  async function handleStart2Fa() {
    setTwoFaBusy(true);
    setTwoFaStatus(null);
    try {
      const data = await apiFetch('/auth/2fa/setup', { method: 'POST' });
      setTwoFaSetup(data);
      setTwoFaCode('');
    } catch (err: any) {
      setTwoFaStatus({ type: 'err', text: err.message || 'Failed to start 2FA setup' });
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleEnable2Fa(e: React.FormEvent) {
    e.preventDefault();
    setTwoFaBusy(true);
    setTwoFaStatus(null);
    try {
      await apiFetch('/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: twoFaCode }),
      });
      setTwoFaEnabled(true);
      setTwoFaSetup(null);
      setTwoFaCode('');
      setTwoFaStatus({ type: 'ok', text: 'Two-factor authentication is now enabled.' });
    } catch (err: any) {
      setTwoFaStatus({ type: 'err', text: err.message || 'Invalid verification code' });
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleDisable2Fa(e: React.FormEvent) {
    e.preventDefault();
    setTwoFaBusy(true);
    setTwoFaStatus(null);
    try {
      await apiFetch('/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePw, code: twoFaCode }),
      });
      setTwoFaEnabled(false);
      setDisablePw('');
      setTwoFaCode('');
      setTwoFaStatus({ type: 'ok', text: 'Two-factor authentication has been disabled.' });
    } catch (err: any) {
      setTwoFaStatus({ type: 'err', text: err.message || 'Failed to disable 2FA' });
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwStatus(null);
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwStatus({ type: 'err', text: 'New passwords do not match.' });
      return;
    }
    setPwSaving(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      setPwStatus({ type: 'ok', text: 'Password updated successfully.' });
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      setPwStatus({ type: 'err', text: err.message || 'Failed to update password' });
    } finally {
      setPwSaving(false);
    }
  }

  const currency = overview?.financialSummary?.currency || overview?.tenant?.currency || 'LKR';

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {error}
        </div>
      )}

      {/* Tenant Banner */}
      {overview?.tenant && (
        <div className="rounded-2xl bg-gradient-to-r from-slate-900 to-teal-900 p-6 text-white">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-block rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
                {overview.tenant.planCode} · {overview.tenant.isActive ? 'Active' : 'Suspended'}
              </span>
              <h2 className="mt-2 text-2xl font-bold">{overview.tenant.name}</h2>
              <p className="text-xs text-teal-100">
                Slug: <span className="font-mono">{overview.tenant.slug}</span> · Currency:{' '}
                {overview.tenant.currency} · Timezone: {overview.tenant.timezone}
              </p>
            </div>
            <div className="text-right text-xs text-teal-100">
              <div className="font-semibold text-white">{user?.fullName}</div>
              <div>{user?.email}</div>
              <div className="mt-1 flex flex-wrap justify-end gap-1">
                {roles.map((r) => (
                  <span key={r} className="rounded bg-teal-500/30 px-2 py-0.5 text-[10px] font-semibold">
                    {r}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {overview?.platformStats && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
            <div className="flex items-center justify-between text-xs font-medium text-indigo-700">
              SaaS Clinics <Globe className="h-4 w-4" />
            </div>
            <div className="mt-2 text-2xl font-bold text-indigo-900">
              {overview.platformStats.activeTenantsCount} / {overview.platformStats.tenantsCount}
            </div>
            <div className="text-[11px] text-indigo-600">Active / Total Tenants</div>
          </div>
        )}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Branches / Doctors <Building2 className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {overview?.counts?.branches ?? 0} / {overview?.counts?.doctors ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Staff / Patients <Users className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {overview?.counts?.staff ?? 0} / {overview?.counts?.patients ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Today&apos;s Sessions / Bookings <Calendar className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {overview?.counts?.todaySessions ?? 0} / {overview?.counts?.todayAppointments ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Waiting / Completed Today <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {overview?.counts?.todayWaiting ?? 0} / {overview?.counts?.todayCompleted ?? 0}
          </div>
        </div>
      </div>

      {/* Financial Summary (role-gated by API) */}
      {overview?.financialSummary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Gross Collections <DollarSign className="h-4 w-4 text-teal-600" />
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900">
              {currency} {overview.financialSummary.grossCollections.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Clinic Service Income</div>
            <div className="mt-2 text-xl font-bold text-teal-700">
              {currency} {overview.financialSummary.clinicServiceIncome.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Doctor Payable Pool</div>
            <div className="mt-2 text-xl font-bold text-indigo-700">
              {currency} {overview.financialSummary.doctorFeeCollections.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Net After Refunds</div>
            <div className="mt-2 text-xl font-bold text-emerald-700">
              {currency} {overview.financialSummary.netCollections.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400">
              Refunds: {currency} {overview.financialSummary.totalRefunds.toLocaleString()}
            </div>
          </div>
        </div>
      )}

      {/* Quick Portals + Self-Service Password */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Quick Launch Portals</h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {canOpenReception && (
              <Link
                href="/reception"
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-800 hover:border-teal-400 hover:bg-teal-50"
              >
                <span className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-teal-600" /> Reception Desk
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
              </Link>
            )}
            {canOpenDoctor && (
              <Link
                href="/doctor"
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-800 hover:border-teal-400 hover:bg-teal-50"
              >
                <span className="flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-teal-600" /> Doctor Console
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
              </Link>
            )}
            <Link
              href="/tv"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-800 hover:border-teal-400 hover:bg-teal-50"
            >
              <span className="flex items-center gap-2">
                <Tv className="h-4 w-4 text-teal-600" /> Waiting Room TV
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </Link>
            <Link
              href="/"
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-800 hover:border-teal-400 hover:bg-teal-50"
            >
              <span className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-teal-600" /> Patient Portal
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </Link>
          </div>
        </div>

        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <KeyRound className="h-4 w-4 text-teal-600" /> Change My Password
          </h3>
          {pwStatus && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium ${
                pwStatus.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {pwStatus.text}
            </div>
          )}
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              type="password"
              required
              minLength={6}
              placeholder="Current password"
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="New password"
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Confirm new"
              value={pwForm.confirmPassword}
              onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pwSaving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {pwSaving ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>

      {/* Two-Factor Authentication (TOTP) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-teal-600" /> Two-Factor Authentication (TOTP)
          </h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              twoFaEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {twoFaEnabled ? 'Enabled' : 'Disabled'}
          </span>
        </div>

        {twoFaStatus && (
          <div
            className={`rounded-lg px-3 py-2 text-xs font-medium ${
              twoFaStatus.type === 'ok'
                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {twoFaStatus.text}
          </div>
        )}

        {!twoFaEnabled && !twoFaSetup && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <p>
              Protect your account with a 6-digit authenticator code (Google Authenticator, Authy,
              or 1Password).
            </p>
            <button
              type="button"
              disabled={twoFaBusy}
              onClick={handleStart2Fa}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              Enable 2FA
            </button>
          </div>
        )}

        {!twoFaEnabled && twoFaSetup && (
          <form
            onSubmit={handleEnable2Fa}
            className="flex flex-wrap items-center gap-4 rounded-xl border border-teal-200 bg-teal-50/40 p-4 text-xs"
          >
            {twoFaQrSvg && (
              <div
                className="rounded-lg border border-slate-200 bg-white p-1"
                dangerouslySetInnerHTML={{ __html: twoFaQrSvg }}
              />
            )}
            <div className="flex-1 min-w-[220px] space-y-2">
              <div className="text-slate-700">
                Scan the QR code or enter this key manually in your authenticator app:
              </div>
              <div className="break-all rounded bg-white px-2.5 py-1.5 font-mono text-[11px] font-bold text-slate-900 border border-slate-200">
                {twoFaSetup.secret}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  required
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={twoFaCode}
                  onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm"
                />
                <button
                  type="submit"
                  disabled={twoFaBusy}
                  className="rounded-lg bg-teal-600 px-4 py-1.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  Confirm &amp; Enable
                </button>
                <button
                  type="button"
                  onClick={() => setTwoFaSetup(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        )}

        {twoFaEnabled && (
          <form onSubmit={handleDisable2Fa} className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="password"
              required
              minLength={6}
              placeholder="Current password"
              value={disablePw}
              onChange={(e) => setDisablePw(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5"
            />
            <input
              required
              inputMode="numeric"
              maxLength={6}
              placeholder="6-digit 2FA code"
              value={twoFaCode}
              onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-36 rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
            />
            <button
              type="submit"
              disabled={twoFaBusy}
              className="rounded-lg bg-rose-600 px-4 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              Disable 2FA
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
