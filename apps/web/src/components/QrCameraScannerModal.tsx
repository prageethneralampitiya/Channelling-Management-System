'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<{ rawValue?: string }[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onDetected: (qrToken: string) => void;
}

export function QrCameraScannerModal({ open, onClose, onDetected }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  const [status, setStatus] = useState('Starting camera...');
  const [error, setError] = useState('');

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    if (!open) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    async function start() {
      setError('');
      setStatus('Requesting camera permission...');

      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
        .BarcodeDetector;

      if (!navigator.mediaDevices?.getUserMedia) {
        setError(
          'Camera access is not available in this browser context. Please use a USB QR scanner or enter the token manually.',
        );
        return;
      }

      if (!Detector) {
        setError(
          'This browser does not support built-in QR detection (BarcodeDetector). Please use Chrome/Edge or scan with a USB barcode scanner.',
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStatus('Point camera at the patient QR pass...');

        const detector = new Detector({ formats: ['qr_code'] });
        intervalId = setInterval(async () => {
          if (stopped || !videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const raw = codes.find((c) => c.rawValue)?.rawValue?.trim();
            if (raw && !stopped) {
              stopped = true;
              if (intervalId) clearInterval(intervalId);
              stream?.getTracks().forEach((t) => t.stop());
              onDetectedRef.current(raw);
            }
          } catch {
            // Ignore transient frame detection errors
          }
        }, 300);
      } catch (err: any) {
        setError(
          err?.message ||
            'Unable to access camera. Allow camera permission or use a USB scanner / manual token entry.',
        );
      }
    }

    start();

    return () => {
      stopped = true;
      if (intervalId) clearInterval(intervalId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Camera className="h-4 w-4 text-teal-600" /> Camera QR Check-In Scanner
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            {error}
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-xl bg-slate-950">
            <video
              ref={videoRef}
              playsInline
              muted
              className="aspect-[4/3] w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-44 w-44 rounded-2xl border-2 border-teal-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
            </div>
            <div className="absolute bottom-2 left-0 right-0 text-center text-xs font-medium text-white drop-shadow">
              {status}
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
