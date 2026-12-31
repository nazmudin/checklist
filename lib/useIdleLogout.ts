'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Auto logout karena tidak ada aktivitas.
// - "Aktivitas" = sentuh/klik, ketik, gulir (sentuh/roda mouse), isi form. Selama petugas mengisi checklist, waktu terus di-reset.
// - Sebelum keluar ada peringatan (hitung mundur) supaya bisa memilih "Tetap masuk".
// - Tidak keluar saat sedang submit (busy); ditunda sampai selesai.
// - Waktu aktivitas terakhir disimpan di localStorage: berlaku juga lintas tab, dan saat HP/laptop bangun dari
//   sleep atau tab dibuka lagi setelah lama, langsung dicek.

export const LAST_ACTIVITY_KEY = 'gi:last-activity';
// Tanpa 'scroll': gulir oleh pengguna sudah tertangkap lewat sentuhan/roda mouse/keyboard, sedangkan gulir otomatis
// oleh aplikasi (mis. setelah submit) tidak boleh dihitung aktivitas.
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input', 'change'] as const;
const STORAGE_WRITE_INTERVAL_MS = 5_000;

const readStored = () => {
  try { return Number(window.localStorage.getItem(LAST_ACTIVITY_KEY)) || 0; } catch { return 0; }
};
const writeStored = (time: number) => {
  try { window.localStorage.setItem(LAST_ACTIVITY_KEY, String(time)); } catch { /* storage diblokir: tetap jalan per tab */ }
};
export const markLoginActivity = () => writeStored(Date.now());
export const clearLastActivity = () => {
  try { window.localStorage.removeItem(LAST_ACTIVITY_KEY); } catch { /* abaikan */ }
};

interface IdleLogoutOptions {
  enabled: boolean;
  idleMs: number; // lama tidak aktif sebelum keluar
  warnMs: number; // peringatan muncul sekian ms sebelum keluar
  busy?: boolean; // mis. sedang submit: logout ditunda
  onTimeout: () => void;
}

export function useIdleLogout({ enabled, idleMs, warnMs, busy = false, onTimeout }: IdleLogoutOptions) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null); // null = tidak ada peringatan
  const lastActivityRef = useRef(0);
  const lastWriteRef = useRef(0);
  const busyRef = useRef(busy);
  const onTimeoutRef = useRef(onTimeout);
  const firedRef = useRef(false);

  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => { onTimeoutRef.current = onTimeout; }, [onTimeout]);

  const markActive = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    if (now - lastWriteRef.current > STORAGE_WRITE_INTERVAL_MS) {
      lastWriteRef.current = now;
      writeStored(now);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    firedRef.current = false;
    // Buka lagi setelah lama (tab/HP ditinggal): pakai waktu tersimpan. Belum ada (baru login) = sekarang.
    const stored = readStored();
    lastActivityRef.current = stored || Date.now();
    if (!stored) writeStored(lastActivityRef.current);

    const check = () => {
      if (firedRef.current) return;
      const last = Math.max(lastActivityRef.current, readStored()); // aktivitas di tab lain ikut dihitung
      lastActivityRef.current = last;
      const remaining = idleMs - (Date.now() - last);
      if (remaining <= 0) {
        if (busyRef.current) { setSecondsLeft(null); return; } // tunggu submit selesai, baru keluar
        firedRef.current = true;
        setSecondsLeft(null);
        onTimeoutRef.current();
        return;
      }
      setSecondsLeft(remaining <= warnMs ? Math.ceil(remaining / 1000) : null);
    };
    const onActivity = () => { markActive(); };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };

    ACTIVITY_EVENTS.forEach(e => window.addEventListener(e, onActivity, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    const timer = window.setInterval(check, 1000);
    const first = window.setTimeout(check, 0);
    return () => {
      ACTIVITY_EVENTS.forEach(e => window.removeEventListener(e, onActivity, { capture: true }));
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
      window.clearInterval(timer);
      window.clearTimeout(first);
    };
  }, [enabled, idleMs, warnMs, markActive]);

  // "Tetap masuk": catat aktivitas sekarang dan langsung simpan (supaya tab lain ikut).
  const stayActive = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    lastWriteRef.current = now;
    writeStored(now);
    setSecondsLeft(null);
  }, []);

  return { secondsLeft: enabled ? secondsLeft : null, stayActive };
}
