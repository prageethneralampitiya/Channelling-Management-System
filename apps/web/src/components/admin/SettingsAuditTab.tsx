'use client';

import { useEffect, useState } from 'react';
import { History, Plus, Printer, Settings, Trash2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';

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

  const [printerForm, setPrinterForm] = useState({
    branchId: '',
    name: 'Front Desk 80mm',
    paperWidthMm: '80',
    bridgeUrl: 'http://localhost:9100',
    connectionType: 'USB_ESC_POS',
  });

  async function loadSettings() {
    try {
      const [s, p, b] = await Promise.all([
        apiFetch<any[]>('/admin/settings'),
        apiFetch<any[]>('/admin/printers'),
        apiFetch<any[]>('/branches'),
      ]);
      setSettings(s);
      setPrinters(p);
      setBranches(b);
      if (b.length > 0 && !printerForm.branchId) {
        setPrinterForm((prev) => ({ ...prev, branchId: b[0].id }));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load settings');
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
