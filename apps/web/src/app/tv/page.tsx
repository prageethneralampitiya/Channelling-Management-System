'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { Clock, Stethoscope, Volume2, VolumeX, Mic, MicOff, Maximize2, Minimize2 } from 'lucide-react';
import { apiFetch, WS_BASE } from '@/lib/api';

interface TvCard {
  sessionId: string;
  clinicName?: string;
  branchId: string;
  branchCode?: string;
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

function playHospitalChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = [
      { freq: 880, start: 0, dur: 0.22 },
      { freq: 660, start: 0.24, dur: 0.35 },
    ];
    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, ctx.currentTime + tone.start);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + tone.start);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + tone.start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + tone.start + tone.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + tone.start);
      osc.stop(ctx.currentTime + tone.start + tone.dur + 0.02);
    }
    setTimeout(() => ctx.close().catch(() => {}), 800);
  } catch {
    // Browser autoplay policy may block audio until user interacts
  }
}

export default function WaitingRoomTvPage() {
  const [cards, setCards] = useState<TvCard[]>([]);
  const [now, setNow] = useState('');
  const [tenantSlug, setTenantSlug] = useState('lanka-care-medical');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [pollMs, setPollMs] = useState(2000);
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFsButton, setShowFsButton] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const joinedBranchesRef = useRef<Set<string>>(new Set());
  const prevServingRef = useRef<Map<string, number | null>>(new Map());
  const chimeRef = useRef(chimeEnabled);
  const voiceRef = useRef(voiceEnabled);

  useEffect(() => {
    chimeRef.current = chimeEnabled;
  }, [chimeEnabled]);

  useEffect(() => {
    voiceRef.current = voiceEnabled;
  }, [voiceEnabled]);

  const refreshBoard = useCallback(async (slug: string) => {
    try {
      const data = await apiFetch<TvCard[]>(
        `/queue/tv/public?tenantSlug=${encodeURIComponent(slug)}`,
      );

      // Detect newly called queue numbers
      const prevMap = prevServingRef.current;
      const isInitialLoad = prevMap.size === 0;
      const newlyCalled: { number: number; doctorName: string }[] = [];

      for (const card of data) {
        const prev = prevMap.get(card.sessionId);
        if (
          !isInitialLoad &&
          card.currentQueueNumber !== null &&
          card.currentQueueNumber !== prev
        ) {
          newlyCalled.push({ number: card.currentQueueNumber, doctorName: card.doctorName });
        }
        prevMap.set(card.sessionId, card.currentQueueNumber);
      }

      if (newlyCalled.length > 0) {
        if (chimeRef.current) {
          playHospitalChime();
        }
        if (voiceRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
          for (const call of newlyCalled) {
            const utter = new SpeechSynthesisUtterance(
              `Queue number ${call.number}, please proceed to ${call.doctorName}`,
            );
            utter.rate = 0.92;
            window.speechSynthesis.speak(utter);
          }
        }
      }

      setCards(data);
    } catch {
      // Keep last known state on transient network hiccup
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setTenantSlug(params.get('tenant') || 'lanka-care-medical');
    const branchParam = params.get('branch');
    if (branchParam) setBranchFilter(branchParam);
    const intervalSec = Number(params.get('interval'));
    if (Number.isFinite(intervalSec) && intervalSec >= 1) {
      setPollMs(Math.round(intervalSec * 1000));
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection if browser blocks it
    }
  }, []);

  useEffect(() => {
    const scheduleHide = () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (document.fullscreenElement) {
        hideTimerRef.current = setTimeout(() => setShowFsButton(false), 2500);
      }
    };

    const handleFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      setShowFsButton(true);
      if (active) {
        scheduleHide();
      } else if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };

    const handleMouseMove = () => {
      setShowFsButton(true);
      scheduleHide();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'f' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        void toggleFullscreen();
      }
    };

    document.addEventListener('fullscreenchange', handleFsChange);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('keydown', handleKeyDown);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [toggleFullscreen]);

  useEffect(() => {
    refreshBoard(tenantSlug);
    const poll = setInterval(() => refreshBoard(tenantSlug), pollMs);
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
  }, [tenantSlug, pollMs, refreshBoard]);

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

  const branches = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    cards.forEach((c) => map.set(c.branchId, { id: c.branchId, name: c.branchName }));
    return Array.from(map.values());
  }, [cards]);

  const visibleCards = useMemo(() => {
    if (branchFilter === 'ALL') return cards;
    return cards.filter(
      (c) =>
        c.branchId === branchFilter ||
        c.branchCode?.toLowerCase() === branchFilter.toLowerCase(),
    );
  }, [cards, branchFilter]);

  const clinicTitle = cards[0]?.clinicName || 'Clinic Waiting Room';

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-white">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-500 text-slate-950">
            <Stethoscope className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{clinicTitle}</h1>
            <p className="text-sm text-slate-400">
              Live Waiting Room Display · Please scan your booking QR at reception upon arrival
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branches.length > 1 && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              const next = !chimeEnabled;
              setChimeEnabled(next);
              if (next) playHospitalChime();
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
              chimeEnabled
                ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                : 'bg-slate-900 text-slate-400 border border-slate-800'
            }`}
          >
            {chimeEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            Chime {chimeEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
              voiceEnabled
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                : 'bg-slate-900 text-slate-400 border border-slate-800'
            }`}
          >
            {voiceEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            Voice {voiceEnabled ? 'ON' : 'OFF'}
          </button>
          <div className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 font-mono text-xl font-semibold text-teal-400">
            <Clock className="h-5 w-5" /> {now || '--:--:--'}
          </div>
        </div>
      </header>

      {visibleCards.length === 0 ? (
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-16 text-center text-slate-400">
          No active doctor sessions at the moment.
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {visibleCards.map((card) => (
            <div
              key={card.sessionId}
              className="flex flex-col justify-between rounded-3xl border border-slate-800 bg-slate-900 p-6 shadow-lg"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-xl font-bold text-white">{card.doctorName}</h2>
                    <p className="text-sm text-teal-400">
                      {card.specialty} · {card.branchName}
                    </p>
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

      {/* Discreet fullscreen toggle in bottom-right corner — auto-hides in fullscreen so it never disturbs patients */}
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        title={isFullscreen ? 'Exit fullscreen (F or Esc)' : 'Fullscreen for TV display (F)'}
        className={`fixed bottom-3 right-3 z-50 rounded-lg border border-slate-800/80 bg-slate-900/70 p-2 text-slate-400 backdrop-blur transition-opacity duration-500 hover:border-slate-700 hover:text-white ${
          isFullscreen
            ? showFsButton
              ? 'opacity-40 hover:opacity-95'
              : 'pointer-events-none opacity-0'
            : 'opacity-25 hover:opacity-95'
        }`}
      >
        {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </button>
    </div>
  );
}
