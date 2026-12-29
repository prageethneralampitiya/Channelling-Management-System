'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { Clock, Stethoscope } from 'lucide-react';
import { apiFetch, WS_BASE } from '@/lib/api';

interface TvCard {
  sessionId: string;
  branchId: string;
  branchName: string;
  doctorName: string;
  specialty: string;
  sessionLabel: string;
  status: string;
  delayMinutes: number;
  currentQueueNumber: number | null;
  currentStatus: string | null;
  nextQueueNumbers: number[];
  waitingCount: number;
}

export default function WaitingRoomTvPage() {
  const [cards, setCards] = useState<TvCard[]>([]);
  const [now, setNow] = useState('');
  const [tenantSlug, setTenantSlug] = useState('lanka-care-medical');
  const socketRef = useRef<Socket | null>(null);
  const joinedBranchesRef = useRef<Set<string>>(new Set());

  const refreshBoard = useCallback(async (slug: string) => {
    try {
      const data = await apiFetch<TvCard[]>(
        `/queue/tv/public?tenantSlug=${encodeURIComponent(slug)}`,
      );
      setCards(data);
    } catch {
      // Keep last known state on transient network hiccup
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const slug = params.get('tenant') || 'lanka-care-medical';
    setTenantSlug(slug);
  }, []);

  useEffect(() => {
    refreshBoard(tenantSlug);
    const poll = setInterval(() => refreshBoard(tenantSlug), 30000);
    const clock = setInterval(() => {
      setNow(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 1000);

    const socket = io(WS_BASE, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    const joinedBranches = joinedBranchesRef.current;

    const joinRooms = () => {
      socket.emit('join-tenant', tenantSlug);
      joinedBranches.forEach((branchId) => {
        socket.emit('join-branch', branchId);
      });
    };

    joinRooms();
    socket.on('connect', joinRooms);
    socket.on('tv:updated', () => refreshBoard(tenantSlug));

    return () => {
      clearInterval(poll);
      clearInterval(clock);
      socket.disconnect();
      socketRef.current = null;
      joinedBranches.clear();
    };
  }, [tenantSlug, refreshBoard]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;
    const uniqueBranchIds = Array.from(new Set(cards.map((c) => c.branchId).filter(Boolean)));
    for (const branchId of uniqueBranchIds) {
      if (!joinedBranchesRef.current.has(branchId)) {
        joinedBranchesRef.current.add(branchId);
        socket.emit('join-branch', branchId);
      }
    }
  }, [cards]);

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-white">
      <header className="mb-8 flex items-center justify-between border-b border-slate-800 pb-5">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-500 text-slate-950">
            <Stethoscope className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Lanka Care Medical Centre</h1>
            <p className="text-sm text-slate-400">
              Live Waiting Room Display · Please scan your booking QR at reception upon arrival
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 font-mono text-xl font-semibold text-teal-400">
          <Clock className="h-5 w-5" /> {now || '--:--:--'}
        </div>
      </header>

      {cards.length === 0 ? (
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-16 text-center text-slate-400">
          No active doctor sessions at the moment.
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <div
              key={card.sessionId}
              className="flex flex-col justify-between rounded-3xl border border-slate-800 bg-slate-900 p-6 shadow-lg"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-xl font-bold text-white">{card.doctorName}</h2>
                    <p className="text-sm text-teal-400">{card.specialty}</p>
                  </div>
                  <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-300">
                    {card.status}
                  </span>
                </div>

                {card.delayMinutes > 0 && (
                  <div className="mt-3 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300">
                    Session delayed by ~{card.delayMinutes} minutes
                  </div>
                )}

                <div className="my-6 rounded-2xl bg-slate-950 p-6 text-center">
                  <div className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                    Now Serving
                  </div>
                  <div className="mt-2 text-7xl font-black text-teal-400">
                    {card.currentQueueNumber !== null ? `#${card.currentQueueNumber}` : '—'}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Next Arrived Queue Numbers
                </div>
                <div className="flex flex-wrap gap-2">
                  {card.nextQueueNumbers.length > 0 ? (
                    card.nextQueueNumbers.map((num) => (
                      <span
                        key={num}
                        className="rounded-xl bg-slate-800 px-4 py-2 text-lg font-bold text-white"
                      >
                        #{num}
                      </span>
                    ))
                  ) : (
                    <span className="text-sm text-slate-500">Waiting for check-ins</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

