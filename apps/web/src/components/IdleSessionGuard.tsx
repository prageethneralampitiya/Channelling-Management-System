'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { clearAuthSession, getToken } from '@/lib/api';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const WARNING_BEFORE_MS = 2 * 60 * 1000; // Warn 2 minutes before logout
const ACTIVITY_STORAGE_KEY = 'cms_last_activity_at';
const PROTECTED_PREFIXES = ['/admin', '/owner', '/reception', '/doctor'];

export function IdleSessionGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastWriteRef = useRef<number>(0);

  const isProtectedRoute = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname?.startsWith(`${prefix}/`),
  );

  useEffect(() => {
    if (!isProtectedRoute || typeof window === 'undefined') {
      setSecondsLeft(null);
      return;
    }

    const touchActivity = (force = false) => {
      const now = Date.now();
      if (!force && now - lastWriteRef.current < 15_000) return;
      lastWriteRef.current = now;
      try {
        window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
      } catch {
        // ignore storage quota issues
      }
      setSecondsLeft(null);
    };

    if (getToken()) {
      touchActivity(true);
    }

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    const onActivity = () => touchActivity(false);
    events.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));

    const interval = window.setInterval(() => {
      if (!getToken()) {
        setSecondsLeft(null);
        return;
      }
      const raw = window.localStorage.getItem(ACTIVITY_STORAGE_KEY);
      const last = raw ? Number(raw) : lastWriteRef.current || Date.now();
      const elapsed = Date.now() - last;
      const remaining = IDLE_TIMEOUT_MS - elapsed;

      if (remaining <= 0) {
        clearAuthSession();
        window.localStorage.removeItem(ACTIVITY_STORAGE_KEY);
        setSecondsLeft(null);
        router.replace('/login?reason=idle');
        return;
      }

      if (remaining <= WARNING_BEFORE_MS) {
        setSecondsLeft(Math.ceil(remaining / 1000));
      } else {
        setSecondsLeft(null);
      }
    }, 5_000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, onActivity));
      window.clearInterval(interval);
    };
  }, [isProtectedRoute, router]);

  if (!isProtectedRoute || secondsLeft === null) return null;

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = mins > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${secs}s`;

  return (
    <div
      role="alert"
      className="fixed bottom-4 right-4 z-[9999] max-w-sm rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 shadow-lg"
    >
      <div className="font-bold">Session expiring in {formatted}</div>
      <p className="mt-1 text-amber-900">
        For patient privacy, inactive staff sessions automatically sign out after 30 minutes.
      </p>
      <button
        type="button"
        onClick={() => {
          const now = Date.now();
          lastWriteRef.current = now;
          try {
            window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
          } catch {
            // ignore
          }
          setSecondsLeft(null);
        }}
        className="mt-2 rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
      >
        Stay Signed In
      </button>
    </div>
  );
}
