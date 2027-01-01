'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Megaphone,
  MessageSquare,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Props {
  tenantKey: string;
}

interface AnnouncementStats {
  clinicName: string;
  gateway: {
    enabled: boolean;
    provider: string;
    mode: 'LIVE' | 'DEMO';
  };
  counts: {
    allPatients: number;
    recent30Days: number;
    doctorPatients: number;
  };
  doctors: Array<{ id: string; fullName: string }>;
  history: Array<{
    id: string;
    createdAt: string;
    actorName: string;
    title?: string;
    message?: string;
    audience?: string;
    totalRecipients?: number;
    sentCount?: number;
    failedCount?: number;
    mode?: string;
  }>;
}

const QUICK_TEMPLATES = [
  {
    label: 'Promotional / Health Camp',
    title: 'Special Health Checkup Offer',
    text: '{clinicName}: Special Health Checkup & Doctor Consultation Camp this weekend! Call reception or book online to reserve your queue number.',
  },
  {
    label: 'Holiday / Closed Notice',
    title: 'Clinic Holiday Notice',
    text: '{clinicName}: Please note that our clinic will be closed tomorrow for the public holiday. Normal channeling sessions resume the next day.',
  },
  {
    label: 'New Specialist Doctor',
    title: 'New Specialist Available',
    text: '{clinicName}: We are pleased to announce a new Specialist Doctor joining our clinic. Book your appointment online or via reception today.',
  },
];

export function AnnouncementsTab({ tenantKey }: Props) {
  const [stats, setStats] = useState<AnnouncementStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [audience, setAudience] = useState<'ALL_PATIENTS' | 'RECENT_30_DAYS' | 'DOCTOR_PATIENTS'>(
    'ALL_PATIENTS',
  );
  const [doctorId, setDoctorId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadStats(selectedDoctorId = doctorId) {
    setLoading(true);
    try {
      const qs = selectedDoctorId ? `?doctorId=${encodeURIComponent(selectedDoctorId)}` : '';
      const data = await apiFetch<AnnouncementStats>(`/sms/announcements/stats${qs}`);
      setStats(data);
      if (!selectedDoctorId && data.doctors.length > 0) {
        setDoctorId(data.doctors[0].id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load announcement stats');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setError('');
    setSuccess('');
    loadStats('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantKey]);

  useEffect(() => {
    if (audience === 'DOCTOR_PATIENTS' && doctorId) {
      loadStats(doctorId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audience, doctorId]);

  const targetCount =
    audience === 'ALL_PATIENTS'
      ? (stats?.counts.allPatients ?? 0)
      : audience === 'RECENT_30_DAYS'
        ? (stats?.counts.recent30Days ?? 0)
        : (stats?.counts.doctorPatients ?? 0);

  const previewText = message.replace(/\{clinicName\}/gi, stats?.clinicName || 'Clinic');
  const charCount = previewText.length;
  const smsSegments = Math.max(1, Math.ceil(charCount / 160));

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!message.trim()) {
      setError('Please write your announcement message.');
      return;
    }
    if (targetCount === 0) {
      setError('There are 0 registered mobile numbers in the selected audience.');
      return;
    }

    const modeLabel =
      stats?.gateway.mode === 'LIVE'
        ? `LIVE SMS via ${stats.gateway.provider}`
        : 'DEMO mode (no live SMS API key configured yet)';
    const ok = window.confirm(
      `Send this announcement to ${targetCount} unique registered mobile number${
        targetCount === 1 ? '' : 's'
      }?\n\nMode: ${modeLabel}\nEstimated segments per number: ${smsSegments} SMS`,
    );
    if (!ok) return;

    setSending(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        mode: 'LIVE' | 'DEMO';
        totalRecipients: number;
        sentCount: number;
        failedCount: number;
      }>('/sms/announcements/send', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim() || undefined,
          message: message.trim(),
          audience,
          doctorId: audience === 'DOCTOR_PATIENTS' ? doctorId : undefined,
        }),
      });
      setSuccess(
        res.mode === 'LIVE'
          ? `Announcement sent LIVE to ${res.sentCount} of ${res.totalRecipients} registered numbers${
              res.failedCount > 0 ? ` (${res.failedCount} failed)` : ''
            }!`
          : `Announcement logged in DEMO mode for ${res.sentCount} registered numbers (configure a live SMS provider API key in Super Admin Settings to send real SMS).`,
      );
      setTitle('');
      setMessage('');
      await loadStats(doctorId);
    } catch (err: any) {
      setError(err.message || 'Failed to send announcement');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Megaphone className="h-5 w-5 text-teal-600" /> Bulk SMS &amp; Announcements
          </h2>
          <p className="text-xs text-slate-500">
            Send one-time promotional messages, health camp alerts, or holiday notices to all
            registered patient mobile numbers. Duplicate numbers are automatically skipped.
          </p>
        </div>
        {stats && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              stats.gateway.mode === 'LIVE'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-900'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            SMS Gateway: {stats.gateway.mode === 'LIVE' ? `LIVE (${stats.gateway.provider})` : 'DEMO Mode'}
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* Composer Card */}
      <form
        onSubmit={handleSend}
        className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5"
      >
        {/* Audience Selection */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">
            1. Choose Audience
          </label>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            {[
              {
                id: 'ALL_PATIENTS' as const,
                label: 'All Registered Patients',
                desc: 'Every unique mobile number',
                count: stats?.counts.allPatients ?? 0,
              },
              {
                id: 'RECENT_30_DAYS' as const,
                label: 'Recent Patients (30 Days)',
                desc: 'Visited or booked recently',
                count: stats?.counts.recent30Days ?? 0,
              },
              {
                id: 'DOCTOR_PATIENTS' as const,
                label: "Specific Doctor's Patients",
                desc: 'Filter by one doctor',
                count: stats?.counts.doctorPatients ?? 0,
              },
            ].map((opt) => {
              const active = audience === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAudience(opt.id)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    active
                      ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-500/20'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{opt.label}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      <Users className="h-3 w-3" /> {loading ? '…' : opt.count}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          {audience === 'DOCTOR_PATIENTS' && (
            <div className="mt-3 max-w-sm">
              <label className="block text-xs font-semibold text-slate-700">Select Doctor</label>
              <select
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                {(stats?.doctors || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Quick Templates */}
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
              <Sparkles className="h-3.5 w-3.5 text-teal-600" /> Quick Templates:
            </span>
            {QUICK_TEMPLATES.map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => {
                  setTitle(t.title);
                  setMessage(t.text);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Title & Message */}
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Announcement Title (internal label, optional)
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Avurudu Health Checkup Offer"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700">
                SMS Message Content
              </label>
              <span className="text-[11px] text-slate-500">
                Placeholders: <code>{'{clinicName}'}</code>, <code>{'{patientName}'}</code>
              </span>
            </div>
            <textarea
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your announcement or promotional SMS here..."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
            />
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                {charCount} characters · <strong>{smsSegments} SMS</strong> per recipient
              </span>
              <span>
                Total recipients: <strong>{targetCount}</strong> unique mobile number
                {targetCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="text-xs text-slate-500">
            One-time broadcast · Duplicate phone numbers are automatically merged.
          </div>
          <button
            type="submit"
            disabled={sending || targetCount === 0 || !message.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {sending
              ? 'Sending Announcement...'
              : `Send to ${targetCount} Registered Number${targetCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </form>

      {/* Sent Announcements History */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            Recent Announcements ({stats?.history.length ?? 0})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date &amp; Time</th>
                <th className="px-4 py-3">Announcement</th>
                <th className="px-4 py-3">Audience</th>
                <th className="px-4 py-3 text-right">Sent / Total</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Sent By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(stats?.history || []).map((item) => (
                <tr key={item.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                    {new Date(item.createdAt).toLocaleString()}
                  </td>
                  <td className="max-w-md px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {item.title || 'Clinic Announcement'}
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                      {item.message}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {(item.audience || 'ALL_PATIENTS').replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                    {item.sentCount ?? 0} / {item.totalRecipients ?? 0}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                        item.mode === 'LIVE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.mode || 'DEMO'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{item.actorName}</td>
                </tr>
              ))}
              {(!stats || stats.history.length === 0) && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No bulk announcements sent yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
