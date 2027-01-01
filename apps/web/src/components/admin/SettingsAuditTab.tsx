'use client';

import { useEffect, useState } from 'react';
import { Globe, History, MessageSquare, Plus, Printer, Send, Settings, Trash2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { notifySiteBrandingUpdated } from '@/components/SiteBrandingLoader';

interface Props {
  mode: 'settings' | 'audit';
  tenantKey: string;
}

export function SettingsAuditTab({ mode, tenantKey }: Props) {
  const [settings, setSettings] = useState<any[]>([]);
  const [printers, setPrinters] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [settingKey, setSettingKey] = useState('');
  const [settingValue, setSettingValue] = useState('');

  // SMS Gateway state
  const [smsForm, setSmsForm] = useState({
    provider: 'DEMO',
    enabled: true,
    sendOnBooking: true,
    sendOnDoctorArrived: true,
    sendOnSessionCancelled: true,
    requireOnlineOtp: true,
    senderId: 'ClinicCMS',
    apiKey: '',
    userId: '',
    endpointUrl: '',
    bookingTemplate:
      '{clinicName}: Booking Confirmed! Queue #{queueNumber} | Dr. {doctorName} | Date: {sessionDate} | Time: {sessionTime} | Chit: {chitNo} | {paymentNote}',
    doctorArrivedTemplate:
      '{clinicName}: Reminder - Dr. {doctorName} has arrived ({sessionTime}). Your Queue #{queueNumber}. Please come to reception to complete payment and join the queue.',
    sessionCancelledTemplate:
      "{clinicName}: Notice - Dr. {doctorName}'s session on {sessionDate} has been cancelled today. Sorry for the inconvenience.",
    sessionCancelledRescheduledTemplate:
      "{clinicName}: Notice - Dr. {doctorName}'s session on {sessionDate} has been cancelled. New available time: {newTime}. Sorry for the inconvenience.",
  });
  const [smsHasKey, setSmsHasKey] = useState(false);
  const [smsLogs, setSmsLogs] = useState<any[]>([]);
  const [smsSaving, setSmsSaving] = useState(false);
  const [testSmsMobile, setTestSmsMobile] = useState('');
  const [sendingTestSms, setSendingTestSms] = useState(false);

  // Site Branding (Site Name & Favicon — Super Admin only)
  const [brandingForm, setBrandingForm] = useState({
    siteName: '',
    faviconDataUrl: '',
    loginSubtitle: '',
    hideFastLogin: false,
  });
  const [brandingSaving, setBrandingSaving] = useState(false);

  const [printerForm, setPrinterForm] = useState({
    branchId: '',
    name: 'Front Desk 80mm',
    paperWidthMm: '80',
    bridgeUrl: 'http://localhost:9100',
    connectionType: 'USB_ESC_POS',
  });

  async function loadSettings() {
    try {
      const [s, p, b, smsData, brandingData] = await Promise.all([
        apiFetch<any[]>('/admin/settings'),
        apiFetch<any[]>('/admin/printers'),
        apiFetch<any[]>('/branches'),
        apiFetch<{ config: any; logs: any[] }>('/sms/config').catch(() => null),
        apiFetch<{
          siteName: string;
          faviconDataUrl: string;
          loginSubtitle?: string;
          hideFastLogin?: boolean;
          showDemoQuickFill?: boolean;
        }>('/branding').catch(() => null),
      ]);
      setSettings(s);
      setPrinters(p);
      setBranches(b);
      if (brandingData) {
        setBrandingForm({
          siteName: brandingData.siteName || '',
          faviconDataUrl: brandingData.faviconDataUrl || '',
          loginSubtitle: brandingData.loginSubtitle || '',
          hideFastLogin: Boolean(brandingData.hideFastLogin),
        });
      }
      if (b.length > 0 && !printerForm.branchId) {
        setPrinterForm((prev) => ({ ...prev, branchId: b[0].id }));
      }
      if (smsData?.config) {
        setSmsForm({
          provider: smsData.config.provider || 'DEMO',
          enabled: smsData.config.enabled ?? true,
          sendOnBooking: smsData.config.sendOnBooking ?? true,
          sendOnDoctorArrived: smsData.config.sendOnDoctorArrived ?? true,
          sendOnSessionCancelled: smsData.config.sendOnSessionCancelled ?? true,
          requireOnlineOtp: smsData.config.requireOnlineOtp ?? true,
          senderId: smsData.config.senderId || 'ClinicCMS',
          apiKey: '',
          userId: smsData.config.userId || '',
          endpointUrl: smsData.config.endpointUrl || '',
          bookingTemplate: smsData.config.bookingTemplate || '',
          doctorArrivedTemplate: smsData.config.doctorArrivedTemplate || '',
          sessionCancelledTemplate: smsData.config.sessionCancelledTemplate || '',
          sessionCancelledRescheduledTemplate:
            smsData.config.sessionCancelledRescheduledTemplate || '',
        });
        setSmsHasKey(Boolean(smsData.config.hasApiKey));
        setSmsLogs(smsData.logs || []);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load settings');
    }
  }

  function handleFaviconUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const scale = Math.min(size / img.width, size / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
          setBrandingForm((prev) => ({
            ...prev,
            faviconDataUrl: canvas.toDataURL('image/png'),
          }));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function saveBranding(e: React.FormEvent) {
    e.preventDefault();
    setBrandingSaving(true);
    setError('');
    setSuccess('');
    try {
      const saved = await apiFetch<{
        siteName: string;
        faviconDataUrl: string;
        loginSubtitle?: string;
        hideFastLogin?: boolean;
        showDemoQuickFill?: boolean;
      }>('/branding', {
        method: 'PUT',
        body: JSON.stringify({
          ...brandingForm,
          showDemoQuickFill: !brandingForm.hideFastLogin,
        }),
      });
      notifySiteBrandingUpdated(saved);
      setSuccess('Site Name & Favicon updated across the platform.');
    } catch (err: any) {
      setError(err.message || 'Failed to save site branding');
    } finally {
      setBrandingSaving(false);
    }
  }

  async function saveSmsConfig(e: React.FormEvent) {
    e.preventDefault();
    setSmsSaving(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch('/sms/config', {
        method: 'PUT',
        body: JSON.stringify(smsForm),
      });
      setSuccess('SMS Gateway & OTP configuration saved.');
      await loadSettings();
    } catch (err: any) {
      setError(err.message || 'Failed to save SMS gateway config');
    } finally {
      setSmsSaving(false);
    }
  }

  async function handleSendTestSms(e: React.FormEvent) {
    e.preventDefault();
    if (!testSmsMobile.trim()) return;
    setSendingTestSms(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch<{ ok: boolean; mode: string; error?: string }>('/sms/test', {
        method: 'POST',
        body: JSON.stringify({ to: testSmsMobile.trim() }),
      });
      if (res.ok) {
        setSuccess(
          res.mode === 'LIVE'
            ? `Live test SMS sent to ${testSmsMobile.trim()}!`
            : `Demo test SMS logged for ${testSmsMobile.trim()} (configure a live provider API key above to send real SMS).`,
        );
      } else {
        setError(res.error || 'Test SMS failed');
      }
      await loadSettings();
    } catch (err: any) {
      setError(err.message || 'Failed to send test SMS');
    } finally {
      setSendingTestSms(false);
    }
  }

  async function loadLogs() {
    try {
      const qs = actionFilter.trim()
        ? `?action=${encodeURIComponent(actionFilter.trim())}&limit=100`
        : '?limit=100';
      const logs = await apiFetch<any[]>(`/admin/audit-logs${qs}`);
      setAuditLogs(logs);
    } catch (err: any) {
      setError(err.message || 'Failed to load audit logs');
    }
  }

  useEffect(() => {
    setError('');
    setSuccess('');
    if (mode === 'settings') {
      loadSettings();
    } else {
      loadLogs();
    }
  }, [mode, tenantKey]);

  async function saveSetting(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiFetch('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ key: settingKey, value: settingValue }),
      });
      setSuccess(`Setting "${settingKey}" saved.`);
      setSettingKey('');
      setSettingValue('');
      await loadSettings();
    } catch (err: any) {
      setError(err.message || 'Failed to save setting');
    }
  }

  async function addPrinter(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiFetch('/admin/printers', {
        method: 'POST',
        body: JSON.stringify({
          branchId: printerForm.branchId,
          name: printerForm.name,
          paperWidthMm: Number(printerForm.paperWidthMm) || 80,
          bridgeUrl: printerForm.bridgeUrl,
          connectionType: printerForm.connectionType,
        }),
      });
      setSuccess('Printer configuration saved.');
      await loadSettings();
    } catch (err: any) {
      setError(err.message || 'Failed to save printer');
    }
  }

  async function deletePrinter(id: string) {
    try {
      await apiFetch(`/admin/printers/${id}`, { method: 'DELETE' });
      await loadSettings();
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (mode === 'audit') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <History className="h-5 w-5 text-teal-600" /> Audit Logs
            </h2>
            <p className="text-xs text-slate-500">
              Immutable trail of queue overrides, refunds, closings, user changes, and edits.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              placeholder="Filter action (e.g. REFUND)"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
            />
            <button
              type="button"
              onClick={loadLogs}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white"
            >
              Filter
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {error}
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {log.actor?.fullName || 'System'}
                    </div>
                    <div className="text-[11px] text-slate-500">{log.actor?.email || ''}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                    {log.ipAddress || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-800">
                      {log.action}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {log.entityType}
                  </td>
                  <td className="px-4 py-3 max-w-xs truncate font-mono text-[10px] text-slate-500">
                    {log.afterData ? JSON.stringify(log.afterData) : '—'}
                  </td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No audit log entries found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          {success}
        </div>
      )}

      {/* Site Name & Favicon (Super Admin Only) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Globe className="h-5 w-5 text-teal-600" /> Site Name &amp; Favicon (Super Admin)
          </h2>
          <p className="text-xs text-slate-500">
            Customize the browser tab title (site name) and favicon icon across all portals.
          </p>
        </div>

        <form onSubmit={saveBranding} className="grid gap-4 md:grid-cols-2 text-xs">
          <div>
            <label className="block font-semibold text-slate-700">
              Site Name (Tab Title &amp; Login Heading)
            </label>
            <input
              value={brandingForm.siteName}
              onChange={(e) => setBrandingForm({ ...brandingForm, siteName: e.target.value })}
              placeholder="e.g. Sethsa Channeling Center"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700">
              Login Page Subtitle (optional)
            </label>
            <input
              value={brandingForm.loginSubtitle}
              onChange={(e) => setBrandingForm({ ...brandingForm, loginSubtitle: e.target.value })}
              placeholder="e.g. Staff & Clinic Management Portal"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700">
              Favicon &amp; Login Logo Icon (PNG / JPG / SVG / ICO)
            </label>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              {brandingForm.faviconDataUrl ? (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={brandingForm.faviconDataUrl}
                    alt="Favicon preview"
                    className="h-6 w-6 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setBrandingForm({ ...brandingForm, faviconDataUrl: '' })}
                    className="text-[11px] font-semibold text-rose-700 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-slate-500">Default icon</span>
              )}
              <label className="cursor-pointer rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 font-semibold text-teal-800 hover:bg-teal-100">
                Upload Icon
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml,image/x-icon,image/webp"
                  onChange={handleFaviconUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="flex items-end">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={!brandingForm.hideFastLogin}
                onChange={(e) =>
                  setBrandingForm({ ...brandingForm, hideFastLogin: !e.target.checked })
                }
                className="accent-teal-600"
              />
              Show Fast-Login Quick-Fill Buttons on Login Page
            </label>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={brandingSaving}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {brandingSaving ? 'Saving...' : 'Save Site Name & Favicon'}
            </button>
          </div>
        </form>
      </section>

      {/* SMS Gateway & Online Booking OTP */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <MessageSquare className="h-5 w-5 text-teal-600" /> SMS Gateway &amp; Mobile OTP
          </h2>
          <p className="text-xs text-slate-500">
            Send automatic chit registration SMS on every booking and require mobile OTP
            verification for online bookings. Supports Text.lk, Notify.lk, Twilio, or any custom
            HTTP SMS gateway.
          </p>
        </div>

        <form onSubmit={saveSmsConfig} className="space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block font-semibold text-slate-700">SMS Provider</label>
              <select
                value={smsForm.provider}
                onChange={(e) => setSmsForm({ ...smsForm, provider: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="DEMO">Demo / Test Mode (No API Key)</option>
                <option value="TEXT_LK">Text.lk (Sri Lanka)</option>
                <option value="NOTIFY_LK">Notify.lk (Sri Lanka)</option>
                <option value="TWILIO">Twilio</option>
                <option value="CUSTOM_WEBHOOK">Custom HTTP Gateway</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Sender ID</label>
              <input
                value={smsForm.senderId}
                onChange={(e) => setSmsForm({ ...smsForm, senderId: e.target.value })}
                placeholder="e.g. SethsaMed"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">
                API Key / Bearer Token {smsHasKey ? '(Saved)' : ''}
              </label>
              <input
                type="password"
                value={smsForm.apiKey}
                onChange={(e) => setSmsForm({ ...smsForm, apiKey: e.target.value })}
                placeholder={smsHasKey ? 'Leave blank to keep saved key' : 'Enter API Key / Token'}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            {(smsForm.provider === 'NOTIFY_LK' || smsForm.provider === 'TWILIO') && (
              <div>
                <label className="block font-semibold text-slate-700">
                  {smsForm.provider === 'NOTIFY_LK' ? 'Notify.lk User ID' : 'Twilio Account SID'}
                </label>
                <input
                  value={smsForm.userId}
                  onChange={(e) => setSmsForm({ ...smsForm, userId: e.target.value })}
                  placeholder={smsForm.provider === 'NOTIFY_LK' ? 'e.g. 12345' : 'ACxxxxxxxx'}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            )}
            {smsForm.provider === 'CUSTOM_WEBHOOK' && (
              <div>
                <label className="block font-semibold text-slate-700">Gateway Endpoint URL</label>
                <input
                  value={smsForm.endpointUrl}
                  onChange={(e) => setSmsForm({ ...smsForm, endpointUrl: e.target.value })}
                  placeholder="https://sms.example.lk/api/send"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={smsForm.enabled}
                onChange={(e) => setSmsForm({ ...smsForm, enabled: e.target.checked })}
                className="accent-teal-600"
              />
              Enable SMS Gateway
            </label>
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={smsForm.sendOnBooking}
                onChange={(e) => setSmsForm({ ...smsForm, sendOnBooking: e.target.checked })}
                className="accent-teal-600"
              />
              Send Chit Registration SMS on Booking
            </label>
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={smsForm.sendOnDoctorArrived}
                onChange={(e) => setSmsForm({ ...smsForm, sendOnDoctorArrived: e.target.checked })}
                className="accent-teal-600"
              />
              Send Doctor Arrived Reminder SMS (Unpaid Booked)
            </label>
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={smsForm.sendOnSessionCancelled}
                onChange={(e) =>
                  setSmsForm({ ...smsForm, sendOnSessionCancelled: e.target.checked })
                }
                className="accent-teal-600"
              />
              Send Session Cancelled SMS
            </label>
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={smsForm.requireOnlineOtp}
                onChange={(e) => setSmsForm({ ...smsForm, requireOnlineOtp: e.target.checked })}
                className="accent-teal-600"
              />
              Require Mobile OTP for Online Booking
            </label>
          </div>

          {/* Customizable SMS Message Templates (Super Admin) */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div>
              <div className="text-xs font-bold text-slate-900">
                Customize SMS Message Templates
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Available placeholders:{' '}
                <code className="rounded bg-white px-1 py-0.5 text-[10px]">
                  {'{clinicName} {patientName} {queueNumber} {doctorName} {sessionDate} {sessionTime} {chitNo} {qrToken} {totalPayable} {paymentNote} {newTime}'}
                </code>
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="block font-semibold text-slate-700">
                  1. Appointment Booked SMS
                </label>
                <textarea
                  rows={3}
                  value={smsForm.bookingTemplate}
                  onChange={(e) => setSmsForm({ ...smsForm, bookingTemplate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">
                  2. Doctor Arrived Reminder SMS (Unpaid Booked Patients)
                </label>
                <textarea
                  rows={3}
                  value={smsForm.doctorArrivedTemplate}
                  onChange={(e) =>
                    setSmsForm({ ...smsForm, doctorArrivedTemplate: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">
                  3. Session Cancelled SMS (No New Time Given)
                </label>
                <textarea
                  rows={3}
                  value={smsForm.sessionCancelledTemplate}
                  onChange={(e) =>
                    setSmsForm({ ...smsForm, sessionCancelledTemplate: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">
                  4. Session Cancelled SMS (With New Time {'{newTime}'})
                </label>
                <textarea
                  rows={3}
                  value={smsForm.sessionCancelledRescheduledTemplate}
                  onChange={(e) =>
                    setSmsForm({
                      ...smsForm,
                      sessionCancelledRescheduledTemplate: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <button
              type="submit"
              disabled={smsSaving}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {smsSaving ? 'Saving...' : 'Save SMS Settings'}
            </button>
          </div>
        </form>

        {/* Send Test SMS */}
        <form
          onSubmit={handleSendTestSms}
          className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs"
        >
          <input
            required
            value={testSmsMobile}
            onChange={(e) => setTestSmsMobile(e.target.value)}
            placeholder="Test mobile number (e.g. 0771234567)"
            className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5"
          />
          <button
            type="submit"
            disabled={sendingTestSms}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sendingTestSms ? 'Sending...' : 'Send Test SMS'}
          </button>
        </form>

        {/* Recent SMS Delivery Log */}
        {smsLogs.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-100">
            <table className="w-full text-left text-[11px]">
              <thead className="border-b border-slate-100 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Recipient</th>
                  <th className="px-3 py-2">Event</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {smsLogs.slice(0, 10).map((log) => (
                  <tr key={log.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-800">
                      {log.recipient}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                        {log.eventType}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          log.status === 'SENT'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-3 py-2 text-slate-600">
                      {log.errorText || log.payload?.message || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Clinic Settings */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Settings className="h-5 w-5 text-teal-600" /> Clinic Settings
          </h2>
          <p className="text-xs text-slate-500">
            Key-value preferences such as SMS sender ID, online booking rules, and display notices.
          </p>
        </div>

        <form onSubmit={saveSetting} className="grid gap-3 sm:grid-cols-3 text-xs">
          <input
            required
            value={settingKey}
            onChange={(e) => setSettingKey(e.target.value)}
            placeholder="Key (e.g. sms.sender_id)"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
          <input
            required
            value={settingValue}
            onChange={(e) => setSettingValue(e.target.value)}
            placeholder="Value (e.g. LANKACARE)"
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" /> Save Setting
          </button>
        </form>

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-100">
          {settings.map((s) => (
            <div key={s.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
              <span className="font-mono font-semibold text-slate-800">{s.key}</span>
              <span className="text-slate-600">
                {typeof s.value === 'string' ? s.value : JSON.stringify(s.value)}
              </span>
            </div>
          ))}
          {settings.length === 0 && (
            <div className="px-4 py-4 text-center text-xs text-slate-500">
              No custom clinic settings configured yet.
            </div>
          )}
        </div>
      </section>

      {/* Thermal Printers */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Printer className="h-5 w-5 text-teal-600" /> Thermal Printer Settings
          </h2>
          <p className="text-xs text-slate-500">
            Configure ESC/POS thermal receipt printers (80mm / 58mm) per branch.
          </p>
        </div>

        <form onSubmit={addPrinter} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
          <select
            required
            value={printerForm.branchId}
            onChange={(e) => setPrinterForm({ ...printerForm, branchId: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <input
            required
            value={printerForm.name}
            onChange={(e) => setPrinterForm({ ...printerForm, name: e.target.value })}
            placeholder="Printer Name"
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
          <select
            value={printerForm.paperWidthMm}
            onChange={(e) => setPrinterForm({ ...printerForm, paperWidthMm: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2"
          >
            <option value="80">80 mm</option>
            <option value="58">58 mm</option>
          </select>
          <input
            value={printerForm.bridgeUrl}
            onChange={(e) => setPrinterForm({ ...printerForm, bridgeUrl: e.target.value })}
            placeholder="http://localhost:9100"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
          >
            Add Printer
          </button>
        </form>

        <div className="grid gap-3 md:grid-cols-2">
          {printers.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs"
            >
              <div>
                <div className="font-bold text-slate-900">{p.name}</div>
                <div className="text-slate-500">
                  {p.branch?.name} · {p.paperWidthMm}mm · {p.connectionType}
                </div>
                <div className="font-mono text-[11px] text-slate-400">{p.bridgeUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => deletePrinter(p.id)}
                className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {printers.length === 0 && (
            <div className="text-xs text-slate-500">No printers configured yet.</div>
          )}
        </div>
      </section>
    </div>
  );
}
