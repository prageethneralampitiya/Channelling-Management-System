'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { io, Socket } from 'socket.io-client';
import {
  BellRing,
  CheckCircle,
  CheckCircle2,
  Clock,
  LogOut,
  PauseCircle,
  Pill,
  Play,
  PlayCircle,
  Plus,
  RotateCcw,
  SkipForward,
  Trash2,
  UserX,
  XCircle,
} from 'lucide-react';
import { apiFetch, logoutSession, WS_BASE } from '@/lib/api';
import { AuthGuard } from '@/components/AuthGuard';

const DOCTOR_ALLOWED_ROLES = ['DOCTOR', 'CLINIC_OWNER'];

function compareWaitingPriority(
  a: { manualOrder?: number | null; queueNumber: number },
  b: { manualOrder?: number | null; queueNumber: number },
): number {
  const aOrder = a.manualOrder ?? null;
  const bOrder = b.manualOrder ?? null;
  if (aOrder !== null && bOrder !== null) {
    if (aOrder !== bOrder) return aOrder - bOrder;
  } else if (aOrder !== null) {
    return -1;
  } else if (bOrder !== null) {
    return 1;
  }
  return a.queueNumber - b.queueNumber;
}

function DoctorPortalContent() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [queueData, setQueueData] = useState<any>(null);
  const [notice, setNotice] = useState('');
  const [rxEnabled, setRxEnabled] = useState(false);
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [showRxForm, setShowRxForm] = useState(false);
  const [rxNotes, setRxNotes] = useState('');
  const [rxLines, setRxLines] = useState<
    { inventoryItemId: string; medicineName: string; dosage: string; frequency: string; quantityPrescribed: number }[]
  >([]);
  const [sendingRx, setSendingRx] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const sessionIdRef = useRef<string>('');

  async function loadSessions() {
    const list = await apiFetch<any[]>('/sessions');
    setSessions(list);
    if (list.length > 0 && (!sessionIdRef.current || !list.some((s) => s.id === sessionIdRef.current))) {
      setSessionId(list[0].id);
    }
  }

  async function loadQueue(id: string) {
    if (!id) return;
    const data = await apiFetch(`/queue/session/${id}`);
    setQueueData(data);
  }

  useEffect(() => {
    loadSessions().catch((err) => setNotice(err.message));
    apiFetch('/inventory/entitlements')
      .then(async (ent) => {
        if (ent?.inventoryEnabled && ent?.pharmacyEnabled) {
          setRxEnabled(true);
          const list = await apiFetch<any[]>('/inventory/items').catch(() => []);
          setInventoryItems(list);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    const socket = io(WS_BASE, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (sessionIdRef.current) {
        socket.emit('join-session', sessionIdRef.current);
      }
    });

    socket.on('queue:updated', (payload: any) => {
      if (!payload?.session?.id) return;
      if (payload.session.id === sessionIdRef.current) {
        setQueueData(payload);
      }
      setSessions((prev) =>
        prev.map((s) =>
          s.id === payload.session.id
            ? {
                ...s,
                status: payload.session.status,
                delayMinutes: payload.session.delayMinutes,
                actualArrivalTime: payload.session.actualArrivalTime ?? s.actualArrivalTime,
              }
            : s,
        ),
      );
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    loadQueue(sessionId).catch((err) => setNotice(err.message));

    const socket = socketRef.current;
    if (socket) {
      socket.emit('join-session', sessionId);
      return () => {
        socket.emit('leave-session', sessionId);
      };
    }
  }, [sessionId]);

  const activeSession =
    queueData?.session || sessions.find((s) => s.id === sessionId) || null;
  const entries: any[] = queueData?.entries ?? [];
  const activeEntry =
    entries.find((e) => e.status === 'IN_CONSULTATION') ??
    entries.find((e) => e.status === 'CALLED') ??
    null;
  const waitingList = entries
    .filter((e) => e.status === 'WAITING')
    .sort(compareWaitingPriority);
  const skippedList = entries.filter((e) => e.status === 'SKIPPED');
  const notArrivedList = entries.filter((e) => e.status === 'BOOKED');
  const completedCount = entries.filter((e) => e.status === 'COMPLETED').length;

  async function callNext() {
    if (!sessionId) return;
    try {
      setNotice('');
      await apiFetch(`/queue/session/${sessionId}/call-next`, { method: 'POST' });
      await loadQueue(sessionId);
    } catch (err: any) {
      setNotice(err.message);
    }
  }

  async function actionEntry(id: string, action: 'start' | 'complete' | 'skip' | 'recall' | 'no-show') {
    try {
      setNotice('');
      await apiFetch(`/queue/${id}/${action}`, { method: 'POST' });
      await loadQueue(sessionId);
    } catch (err: any) {
      setNotice(err.message);
    }
  }

  async function updateSession(patch: {
    status?: string;
    delayMinutes?: number;
    markArrived?: boolean;
  }) {
    if (!sessionId) return;
    try {
      setNotice('');
      await apiFetch(`/sessions/${sessionId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await Promise.all([loadSessions(), loadQueue(sessionId)]);
    } catch (err: any) {
      setNotice(err.message);
    }
  }

  async function handleSendPrescription(e: React.FormEvent) {
    e.preventDefault();
    if (!activeEntry || !activeSession || rxLines.length === 0) return;
    setSendingRx(true);
    setNotice('');
    try {
      await apiFetch('/pharmacy/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeSession.branchId || activeSession.branch?.id,
          doctorId: activeSession.doctorId || activeSession.doctor?.id,
          patientId: activeEntry.patient.id,
          appointmentId: activeEntry.appointment?.id,
          notes: rxNotes || undefined,
          items: rxLines.map((l) => ({
            inventoryItemId: l.inventoryItemId || undefined,
            medicineName: l.medicineName,
            dosage: l.dosage || undefined,
            frequency: l.frequency || undefined,
            quantityPrescribed: Number(l.quantityPrescribed) || 1,
          })),
        }),
      });
      setNotice(`Prescription sent to Pharmacy for ${activeEntry.patient.fullName}.`);
      setShowRxForm(false);
      setRxNotes('');
      setRxLines([]);
    } catch (err: any) {
      setNotice(err.message || 'Failed to send prescription');
    } finally {
      setSendingRx(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Doctor Console</h1>
            <p className="text-xs text-slate-500">Live Arrival-Aware Queue &amp; Consultation Control</p>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Link href="/admin" className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-100">
              Admin Portal
            </Link>
            <Link href="/login" onClick={() => { void logoutSession(); }} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white">
              <LogOut className="h-4 w-4" /> Logout
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {notice && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {notice}
          </div>
        )}

        {/* Session Switcher & Controls */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-[260px] flex-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Active Session
              </label>
              <select
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
              >
                {sessions.length === 0 ? (
                  <option value="">No sessions scheduled</option>
                ) : (
                  sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.doctor?.fullName ? `${s.doctor.fullName} — ` : ''}
                      {s.label} ({new Date(s.sessionDate).toLocaleDateString()}) [{s.status}]
                    </option>
                  ))
                )}
              </select>
            </div>

            {activeSession && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {activeSession.actualArrivalTime ? (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Arrived{' '}
                    {new Date(activeSession.actualArrivalTime).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => updateSession({ markArrived: true })}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Mark Arrived
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    updateSession({ delayMinutes: (activeSession.delayMinutes || 0) + 15 })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Clock className="h-3.5 w-3.5" /> +15m Delay ({activeSession.delayMinutes || 0}m)
                </button>
                {activeSession.status === 'PAUSED' ? (
                  <button
                    type="button"
                    onClick={() => updateSession({ status: 'OPEN' })}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <PlayCircle className="h-3.5 w-3.5" /> Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => updateSession({ status: 'PAUSED' })}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    <PauseCircle className="h-3.5 w-3.5" /> Pause
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('Close this session now?')) {
                      updateSession({ status: 'CLOSED' });
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <XCircle className="h-3.5 w-3.5" /> Close
                </button>
              </div>
            )}
          </div>
        </section>

        <div className="grid gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Arrived &amp; Waiting</div>
            <div className="mt-1 text-2xl font-bold text-emerald-700">{waitingList.length}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Booked (Not Arrived Yet)</div>
            <div className="mt-1 text-2xl font-bold text-amber-600">{notArrivedList.length}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Completed Today</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{completedCount}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Avg Consultation</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {queueData?.session?.rollingAvgMins ?? queueData?.session?.avgConsultationMins ?? 5} min
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">Current Patient</h2>
              <button
                onClick={callNext}
                disabled={!sessionId}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <BellRing className="h-4 w-4" /> Call Next Arrived Patient
              </button>
            </div>

            {activeEntry ? (
              <div className="mt-6 rounded-2xl border border-teal-200 bg-teal-50/50 p-6">
                <div className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                  {activeEntry.status}
                </div>
                <div className="mt-1 text-5xl font-black text-slate-900">
                  #{activeEntry.queueNumber}
                </div>
                <div className="mt-2 text-lg font-semibold text-slate-800">
                  {activeEntry.patient.fullName}
                </div>
                <div className="text-sm text-slate-500">{activeEntry.patient.patientCode}</div>

                <div className="mt-6 flex flex-wrap gap-3">
                  {activeEntry.status === 'CALLED' && (
                    <button
                      onClick={() => actionEntry(activeEntry.id, 'start')}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                    >
                      <Play className="h-4 w-4" /> Start Consultation
                    </button>
                  )}
                  <button
                    onClick={() => actionEntry(activeEntry.id, 'complete')}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle className="h-4 w-4" /> Complete Consultation
                  </button>
                  <button
                    onClick={() => actionEntry(activeEntry.id, 'skip')}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <SkipForward className="h-4 w-4" /> Skip Patient
                  </button>
                  {rxEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowRxForm((v) => !v);
                        if (rxLines.length === 0) {
                          const first = inventoryItems[0];
                          setRxLines([
                            {
                              inventoryItemId: first?.id || '',
                              medicineName: first
                                ? `${first.name}${first.strength ? ` ${first.strength}` : ''}`
                                : '',
                              dosage: '1 tablet',
                              frequency: 'TDS',
                              quantityPrescribed: 10,
                            },
                          ]);
                        }
                      }}
                      className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                    >
                      <Pill className="h-4 w-4" /> Write Prescription
                    </button>
                  )}
                </div>

                {showRxForm && (
                  <form
                    onSubmit={handleSendPrescription}
                    className="mt-5 space-y-3 rounded-xl border border-indigo-200 bg-white p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wide text-indigo-800">
                        Send Prescription to Pharmacy
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRxLines((prev) => [
                            ...prev,
                            {
                              inventoryItemId: inventoryItems[0]?.id || '',
                              medicineName: inventoryItems[0]?.name || '',
                              dosage: '1 tablet',
                              frequency: 'TDS',
                              quantityPrescribed: 10,
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <Plus className="h-3 w-3" /> Add Medicine
                      </button>
                    </div>
                    {rxLines.map((line, idx) => (
                      <div key={idx} className="grid gap-2 sm:grid-cols-12 items-center">
                        <select
                          value={line.inventoryItemId}
                          onChange={(e) => {
                            const chosen = inventoryItems.find((i) => i.id === e.target.value);
                            setRxLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? {
                                      ...l,
                                      inventoryItemId: e.target.value,
                                      medicineName: chosen
                                        ? `${chosen.name}${chosen.strength ? ` ${chosen.strength}` : ''}`
                                        : l.medicineName,
                                    }
                                  : l,
                              ),
                            );
                          }}
                          className="sm:col-span-5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                        >
                          <option value="">Custom medicine name...</option>
                          {inventoryItems.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} {it.strength || ''} ({it.usableQty} left)
                            </option>
                          ))}
                        </select>
                        <input
                          required
                          value={line.medicineName}
                          onChange={(e) =>
                            setRxLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, medicineName: e.target.value } : l,
                              ),
                            )
                          }
                          placeholder="Medicine name"
                          className="sm:col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                        />
                        <input
                          value={line.frequency}
                          onChange={(e) =>
                            setRxLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, frequency: e.target.value } : l,
                              ),
                            )
                          }
                          placeholder="TDS / BD"
                          className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                        />
                        <input
                          required
                          type="number"
                          min={1}
                          value={line.quantityPrescribed}
                          onChange={(e) =>
                            setRxLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? { ...l, quantityPrescribed: Number(e.target.value) || 1 }
                                  : l,
                              ),
                            )
                          }
                          className="sm:col-span-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setRxLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="sm:col-span-1 flex justify-center text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    <input
                      value={rxNotes}
                      onChange={(e) => setRxNotes(e.target.value)}
                      placeholder="Optional prescription notes..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={sendingRx}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {sendingRx ? 'Sending...' : 'Send Prescription to Pharmacy'}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
                No patient currently called. Click &ldquo;Call Next Arrived Patient&rdquo; to summon the
                highest-priority checked-in patient.
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">
                Arrived Queue (Priority Order)
              </h2>
              <div className="space-y-2">
                {waitingList.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-emerald-900">#{w.queueNumber}</span>
                      {w.manualOrder !== null && (
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                          Priority
                        </span>
                      )}
                      <span className="text-slate-700">{w.patient.fullName}</span>
                    </div>
                    {w.estimatedTime && (
                      <span className="text-[11px] text-emerald-700">
                        ~
                        {new Date(w.estimatedTime).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>
                ))}
                {waitingList.length === 0 && (
                  <p className="text-xs text-slate-500">No patients currently waiting.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">
                Skipped Patients ({skippedList.length})
              </h2>
              <div className="space-y-2">
                {skippedList.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-amber-900">#{s.queueNumber}</span>{' '}
                      <span className="text-slate-700">{s.patient.fullName}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => actionEntry(s.id, 'recall')}
                        className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 font-semibold text-white hover:bg-blue-700"
                      >
                        <RotateCcw className="h-3 w-3" /> Recall
                      </button>
                      <button
                        type="button"
                        onClick={() => actionEntry(s.id, 'no-show')}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                        title="Mark No-Show"
                      >
                        <UserX className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
                {skippedList.length === 0 && (
                  <p className="text-xs text-slate-500">No skipped patients.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function DoctorPortalPage() {
  return (
    <AuthGuard allowedRoles={DOCTOR_ALLOWED_ROLES}>
      <DoctorPortalContent />
    </AuthGuard>
  );
}

