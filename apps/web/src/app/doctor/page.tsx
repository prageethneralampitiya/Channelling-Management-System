'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { io, Socket } from 'socket.io-client';
import { BellRing, CheckCircle, LogOut, Play, SkipForward } from 'lucide-react';
import { apiFetch, clearAuthSession, WS_BASE } from '@/lib/api';
import { AuthGuard } from '@/components/AuthGuard';

const DOCTOR_ALLOWED_ROLES = ['DOCTOR', 'CLINIC_OWNER', 'BRANCH_MANAGER'];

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
  const socketRef = useRef<Socket | null>(null);
  const sessionIdRef = useRef<string>('');

  async function loadQueue(id: string) {
    if (!id) return;
    const data = await apiFetch(`/queue/session/${id}`);
    setQueueData(data);
  }

  useEffect(() => {
    apiFetch<any[]>('/sessions')
      .then((list) => {
        setSessions(list);
        if (list.length > 0) setSessionId(list[0].id);
      })
      .catch((err) => setNotice(err.message));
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
      if (payload?.session?.id === sessionIdRef.current) {
        setQueueData(payload);
      }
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

  const entries: any[] = queueData?.entries ?? [];
  const activeEntry =
    entries.find((e) => e.status === 'IN_CONSULTATION') ??
    entries.find((e) => e.status === 'CALLED') ??
    null;
  const waitingList = entries
    .filter((e) => e.status === 'WAITING')
    .sort(compareWaitingPriority);
  const notArrivedList = entries.filter((e) => e.status === 'BOOKED');
  const completedCount = entries.filter((e) => e.status === 'COMPLETED').length;

  async function callNext() {
    try {
      setNotice('');
      await apiFetch(`/queue/session/${sessionId}/call-next`, { method: 'POST' });
      await loadQueue(sessionId);
    } catch (err: any) {
      setNotice(err.message);
    }
  }

  async function actionEntry(id: string, action: 'start' | 'complete' | 'skip') {
    await apiFetch(`/queue/${id}/${action}`, { method: 'POST' });
    await loadQueue(sessionId);
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Doctor Console</h1>
            <p className="text-xs text-slate-500">Live Arrival-Aware Queue &amp; Consultation Control</p>
          </div>
          <Link href="/login" onClick={clearAuthSession} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white">
            <LogOut className="h-4 w-4" /> Logout
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {notice && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {notice}
          </div>
        )}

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
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Current Patient</h2>
              <button
                onClick={callNext}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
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
                </div>
              </div>
            ) : (
              <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
                No patient currently called. Click &ldquo;Call Next Arrived Patient&rdquo; to summon the
                highest-priority checked-in patient.
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 text-base font-semibold text-slate-900">Arrived Queue (Priority Order)</h2>
            <div className="space-y-2">
              {waitingList.map((w) => (
                <div key={w.id} className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-sm">
                  <span className="font-bold text-emerald-900">#{w.queueNumber}</span>
                  <span className="text-slate-700">{w.patient.fullName}</span>
                </div>
              ))}
              {waitingList.length === 0 && (
                <p className="text-xs text-slate-500">No patients currently waiting.</p>
              )}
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

