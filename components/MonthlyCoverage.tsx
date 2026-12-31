'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fetchSubmissionSummary, peekSubmissionSummary, type SubmissionSummary } from '@/lib/submissionSummary';
import { CalendarDays, Loader2 } from 'lucide-react';

// Rekap satu bulan per gedung untuk sistem halaman ini (seperti Today's Submissions, tapi sebulan): tanggal mana yang sudah ada checklist (✓ + inisial petugas)
// dan mana yang masih kosong. Strukturnya mengikuti blok "Date & Initial" di laporan cetak.

interface MonthlyCoverageProps {
  table: 'logs' | 'logs_ac';
  systemName: string; // nama sistem halaman ini, mis. "Access Control"
  building: string; // gedung yang dipilih di form; kosong = belum pilih (rekap tidak dimuat)
  date: string; // tanggal terpilih di form (YYYY-MM-DD); bulan rekap mengikuti tanggal ini
  refreshToken?: unknown; // berubah setelah submit supaya rekap dimuat ulang
}

const MONTH_LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const pad = (n: number) => String(n).padStart(2, '0');

const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

// "Irwan Herdiansyah" -> "IRW" (seperti kolom Initial di laporan).
const toInitial = (name: string) => (name.trim().split(/\s+/)[0] || '').slice(0, 3).toUpperCase();

export default function MonthlyCoverage({ table, systemName, building, date, refreshToken }: MonthlyCoverageProps) {
  const [year, month] = (date || localToday()).split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const monthKey = `${year}-${pad(month)}`;
  const startDate = `${monthKey}-01`;
  const endDate = `${monthKey}-${pad(daysInMonth)}`;
  const queryKey = `${table}|${monthKey}|${building}`;
  const buildings = building ? [building] : [];

  const [loaded, setLoaded] = useState<{ key: string; token: unknown; rows: SubmissionSummary[]; error: string } | null>(null);
  // Data yang ditampilkan: hasil terbaru untuk bulan ini, atau cache dari kunjungan sebelumnya (langsung tampil).
  const freshRows = loaded && loaded.key === queryKey && !loaded.error ? loaded.rows : null;
  const rows = building ? freshRows ?? peekSubmissionSummary(table, startDate, endDate, building) ?? null : null;
  const isFetching = !loaded || loaded.key !== queryKey || loaded.token !== refreshToken;
  const isLoading = isFetching && !rows; // belum ada data sama sekali
  const isRefreshing = isFetching && !!rows; // data lama tampil, sedang diperbarui
  const loadError = !isFetching && loaded?.error ? loaded.error : '';
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!building) return;
    let ignore = false;
    fetchSubmissionSummary(table, startDate, endDate, building)
      .then(result => { if (!ignore) setLoaded({ key: queryKey, token: refreshToken, rows: result, error: '' }); })
      .catch((err: Error) => { if (!ignore) setLoaded({ key: queryKey, token: refreshToken, rows: [], error: err.message }); });
    return () => { ignore = true; };
  }, [table, startDate, endDate, building, queryKey, refreshToken]);

  // building -> hari -> daftar nama petugas
  const byBuilding = useMemo(() => {
    const map = new Map<string, Map<number, string[]>>();
    for (const row of rows || []) {
      if (!row.building || !row.submission_date?.startsWith(monthKey)) continue;
      const day = Number(row.submission_date.slice(8, 10));
      const days = map.get(row.building) || new Map<number, string[]>();
      const names = days.get(day) || [];
      const name = (row.inspector_name || '').trim();
      if (name && !names.includes(name)) names.push(name);
      days.set(day, names);
      map.set(row.building, days);
    }
    return map;
  }, [rows, monthKey]);

  const today = localToday();
  const isCurrentMonth = today.startsWith(monthKey);
  const isPastMonth = today.slice(0, 7) > monthKey;
  const todayDay = isCurrentMonth ? Number(today.slice(8, 10)) : 0;
  // Hari yang sudah lewat (hari ini belum dihitung kosong karena masih bisa diisi).
  const lastClosedDay = isPastMonth ? daysInMonth : isCurrentMonth ? todayDay - 1 : 0;
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const emptyCountFor = (b: string) => {
    const filled = byBuilding.get(b);
    let count = 0;
    for (let d = 1; d <= lastClosedDay; d++) if (!filled?.has(d)) count++;
    return count;
  };
  const totalEmpty = building ? emptyCountFor(building) : 0;

  // Di layar sempit, geser tabel supaya tanggal hari ini (dan beberapa hari sebelumnya) langsung terlihat.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || !todayDay || box.scrollWidth <= box.clientWidth) return;
    const cell = box.querySelector<HTMLElement>(`[data-day="${todayDay}"]`);
    if (cell) box.scrollLeft = Math.max(0, cell.offsetLeft + cell.offsetWidth - box.clientWidth + 8);
  }, [todayDay, monthKey, building, isLoading]);

  return (
    <section className="bg-white border border-line rounded-lg p-4 sm:p-6" aria-labelledby="monthly-coverage-title">
      <div className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between ${building ? 'mb-4' : ''}`}>
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-bdx-blue mb-1.5">Rekap bulanan · {systemName}</p>
          <h3 id="monthly-coverage-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
            <CalendarDays size={18} strokeWidth={1.75} className="text-grey-4" /> Tanggal kosong · {MONTH_LABELS[month - 1]} {year}
          </h3>
          <p className="mt-1 text-xs text-text2">
            {!building
              ? 'Pilih gedung di atas untuk melihat tanggal yang masih kosong bulan ini.'
              : isLoading
                ? `Memuat rekap ${building}...`
                : loadError && !rows
                  ? `Gagal memuat rekap: ${loadError}`
                  : lastClosedDay === 0
                    ? 'Belum ada tanggal yang lewat di bulan ini.'
                    : totalEmpty === 0
                      ? `${building} lengkap${isCurrentMonth ? ' sampai kemarin' : ''}.`
                      : `${building}: ${totalEmpty} tanggal kosong${isCurrentMonth ? ' (sampai kemarin)' : ''}.`}
            {isRefreshing && (
              <span className="ml-2 inline-flex items-center gap-1 text-meta"><Loader2 size={11} className="animate-spin" /> memperbarui</span>
            )}
          </p>
        </div>
        {building && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text2">
          <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded-[3px] text-bdx-blue">✓</span> Sudah</span>
          <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded-[3px] bg-rose-50 font-medium text-rose-600">–</span> Kosong</span>
          <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded-[3px] border border-dashed border-bdx-blue" /> Hari ini</span>
        </div>}
      </div>

      {building && <div ref={scrollRef} className="relative overflow-x-auto rounded-md border border-line">
        {isLoading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70"><Loader2 className="animate-spin text-bdx-blue" size={24} /></div>
        )}
        <table className="w-full border-collapse text-center text-[11px]">
          <thead>
            <tr className="bg-canvas">
              <th rowSpan={2} data-sticky-col className="sticky left-0 z-10 min-w-[7rem] sm:min-w-[8.5rem] border-b border-r border-line bg-canvas shadow-[inset_-1px_0_0_var(--color-line)] px-3 py-2 text-left font-mono text-[10px] font-medium uppercase tracking-wider text-grey-4">Gedung</th>
              <th colSpan={daysInMonth} className="border-b border-line px-2 py-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-grey-4">Date &amp; Initial</th>
              <th rowSpan={2} className="hidden sm:table-cell border-b border-l border-line bg-canvas px-2 py-2 font-mono text-[10px] font-medium uppercase tracking-wider text-grey-4">Kosong</th>
            </tr>
            <tr className="bg-canvas">
              {days.map(d => (
                <th
                  key={d}
                  scope="col"
                  data-day={d}
                  className={`min-w-[1.6rem] border-b border-l border-line px-0.5 py-1.5 font-mono text-[10px] font-medium ${d === todayDay ? 'bg-bdx-blue text-white' : 'text-grey-4'}`}
                >
                  {pad(d)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {buildings.map(b => {
              const filled = byBuilding.get(b);
              const empty = emptyCountFor(b);
              return (
                <React.Fragment key={b}>
                  <tr>
                    <th rowSpan={2} scope="row" className="sticky left-0 z-10 max-w-[9.5rem] sm:max-w-none border-b border-r border-line bg-white shadow-[inset_-1px_0_0_var(--color-line)] px-3 py-1.5 text-left text-xs font-medium leading-snug text-ink sm:whitespace-nowrap">
                      {b}
                      <span className={`mt-1 block font-mono text-[10px] font-medium sm:hidden ${empty > 0 ? 'text-rose-600' : 'text-meta'}`}>{empty} kosong</span>
                    </th>
                    {days.map(d => {
                      const names = filled?.get(d) || [];
                      return (
                        <td key={d} title={names.length ? names.join(', ') : undefined} className={`h-11 border-b border-l border-line px-0 align-middle ${d === todayDay ? 'bg-bdx-blue/5' : ''}`}>
                          {names.length > 0 && (
                            <span className="inline-block rotate-180 font-mono text-[9px] font-medium leading-none tracking-wider text-grey-4 [writing-mode:vertical-rl]">
                              {toInitial(names[0])}{names.length > 1 ? '+' : ''}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td rowSpan={2} className={`hidden sm:table-cell border-b border-l border-line px-2 font-mono text-xs font-medium tabular-nums ${empty > 0 ? 'text-rose-600' : 'text-meta'}`}>{empty}</td>
                  </tr>
                  <tr>
                    {days.map(d => {
                      const done = Boolean(filled?.has(d));
                      const isEmpty = !done && d <= lastClosedDay;
                      const isToday = d === todayDay;
                      return (
                        <td
                          key={d}
                          aria-label={`${b} ${pad(d)} ${MONTH_LABELS[month - 1]}: ${done ? 'sudah checklist' : isEmpty ? 'kosong' : isToday ? 'belum checklist hari ini' : 'belum lewat'}`}
                          className={`h-7 border-b border-l border-line px-0 font-medium ${done ? 'text-bdx-blue' : isEmpty ? 'bg-rose-50 text-rose-600' : isToday ? 'text-bdx-blue' : 'text-grey-2'} ${isToday ? 'outline outline-1 -outline-offset-2 outline-dashed outline-bdx-blue' : ''}`}
                        >
                          {done ? '✓' : isEmpty ? '–' : ''}
                        </td>
                      );
                    })}
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>}
    </section>
  );
}
