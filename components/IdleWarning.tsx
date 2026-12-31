'use client';

import React, { useEffect, useRef } from 'react';
import { Clock } from 'lucide-react';

interface IdleWarningProps {
  secondsLeft: number;
  onStay: () => void;
  onLogout: () => void;
}

// Peringatan sebelum keluar otomatis. Sentuhan/klik apa pun di halaman juga dihitung aktivitas dan menutupnya.
export default function IdleWarning({ secondsLeft, onStay, onLogout }: IdleWarningProps) {
  const stayRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { stayRef.current?.focus(); }, []);

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 p-4" onClick={onStay}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-warning-title"
        aria-describedby="idle-warning-text"
        className="w-full max-w-sm rounded-lg border border-line bg-white p-5 sm:p-6"
        onClick={e => e.stopPropagation()}
      >
        <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-bdx-blue">
          <Clock size={13} strokeWidth={2} /> Sesi
        </p>
        <h2 id="idle-warning-title" className="text-lg font-semibold tracking-tight text-ink">Masih di sana?</h2>
        <p id="idle-warning-text" className="mt-2 text-sm text-text2">
          Untuk keamanan, Anda akan keluar otomatis dalam{' '}
          <span className="font-mono font-semibold tabular-nums text-ink">{secondsLeft} detik</span> karena tidak ada aktivitas.
          Isian checklist tetap tersimpan di perangkat ini.
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onLogout} className="rounded-md border border-line px-4 py-2.5 text-sm font-medium text-grey-4 hover:bg-grey-1">
            Keluar sekarang
          </button>
          <button ref={stayRef} type="button" onClick={onStay} className="rounded-md bg-bdx-blue px-4 py-2.5 text-sm font-medium text-white hover:bg-bdx-blue-hover">
            Tetap masuk
          </button>
        </div>
      </div>
    </div>
  );
}
