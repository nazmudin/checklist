'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchInspectorNames } from '@/lib/inspectors';
import { CalendarDays, ChevronLeft, ChevronRight, Download, Loader2, RefreshCw, Trophy, UserX } from 'lucide-react';

type StatSystem = 'all' | 'cctv' | 'access';
type SortKey = 'submissions' | 'days';

interface InspectorStatsProps {
  cctvBuildings: string[];
  accessBuildings: string[];
  users: { full_name?: string | null; role?: string | null }[];
}

interface LogRow {
  inspector_name?: string | null;
  building?: string | null;
  submission_date?: string | null;
  daily_ticket?: string | null;
}

interface InspectorStat {
  name: string;
  submissions: number;
  cctv: number;
  access: number;
  perDay: Record<number, number>;
  buildings: string[];
  lastDate: string;
}

interface StatsResult {
  inspectors: InspectorStat[];
  totalSubmissions: number;
  activeDays: number;
}

const MONTH_LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const SYSTEM_LABELS: Record<StatSystem, string> = { all: 'Semua Sistem', cctv: 'CCTV', access: 'Access Control' };
const PAGE_SIZE = 1000;
const NO_NAME = '(Tanpa nama)';

const normalizeName = (name?: string | null) => (name || '').trim().replace(/\s+/g, ' ');

const fetchSystemRows = async (table: 'logs' | 'logs_ac', startDate: string, endDate: string, building: string) => {
  const rows: LogRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase
      .from(table)
      .select('inspector_name, building, submission_date, daily_ticket')
      .gte('submission_date', startDate)
      .lte('submission_date', endDate)
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (building !== 'all') query = query.eq('building', building);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    rows.push(...((data || []) as LogRow[]));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
};

// 1 checklist = 1 laporan gedung yang dikirim: satu submit menulis banyak baris (aset x checkpoint)
// dengan gedung, tanggal, tiket harian dan nama petugas yang sama.
const buildStats = (rowsBySystem: { system: 'cctv' | 'access'; rows: LogRow[] }[]): StatsResult => {
  const byName = new Map<string, InspectorStat & { buildingSet: Set<string> }>();
  const seen = new Set<string>();
  const activeDays = new Set<string>();
  let totalSubmissions = 0;

  for (const { system, rows } of rowsBySystem) {
    for (const row of rows) {
      const date = row.submission_date || '';
      const name = normalizeName(row.inspector_name) || NO_NAME;
      const building = (row.building || '').trim();
      const key = [system, building, date, (row.daily_ticket || '').trim(), name.toLowerCase()].join('|');
      if (seen.has(key)) continue;
      seen.add(key);

      const nameKey = name.toLowerCase();
      let stat = byName.get(nameKey);
      if (!stat) {
        stat = { name, submissions: 0, cctv: 0, access: 0, perDay: {}, buildings: [], buildingSet: new Set(), lastDate: '' };
        byName.set(nameKey, stat);
      }
      stat.submissions += 1;
      stat[system] += 1;
      const day = Number(date.slice(8, 10));
      if (day) stat.perDay[day] = (stat.perDay[day] || 0) + 1;
      if (building) stat.buildingSet.add(building);
      if (date > stat.lastDate) stat.lastDate = date;
      if (date) activeDays.add(date);
      totalSubmissions += 1;
    }
  }

  const inspectors = Array.from(byName.values()).map(({ buildingSet, ...stat }) => ({
    ...stat,
    buildings: Array.from(buildingSet).sort(),
  }));
  return { inspectors, totalSubmissions, activeDays: activeDays.size };
};

const formatShortDate = (date: string) => {
  if (!date) return '-';
  const [, month, day] = date.split('-');
  return `${Number(day)} ${MONTH_LABELS[Number(month) - 1]?.slice(0, 3) || ''}`;
};

const csvCell = (value: string | number) => {
  const text = String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// Peringkat 1 disorot lime (satu sorotan per halaman), 2–3 biru BDx.
const MEDAL_STYLES = [
  'bg-bdx-lime text-black',
  'bg-bdx-blue text-white',
  'bg-bdx-blue text-white',
];

export default function InspectorStats({ cctvBuildings, accessBuildings, users }: InspectorStatsProps) {
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [system, setSystem] = useState<StatSystem>('all');
  const [building, setBuilding] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('submissions');
  const [refreshToken, setRefreshToken] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; result?: StatsResult; error?: string }>({ key: '' });
  // Daftar nama dropdown Inspector Name (dikelola admin). Kalau ada, dipakai untuk "Belum checklist"
  // karena akun petugas dipakai bersama; kalau kosong/belum ada, tetap nama akun petugas.
  const [rosterNames, setRosterNames] = useState<string[]>([]);
  useEffect(() => {
    let ignore = false;
    fetchInspectorNames().then((list) => { if (!ignore && list.status === 'ready') setRosterNames(list.names.map((row) => row.name)); });
    return () => { ignore = true; };
  }, [refreshToken]);

  const queryKey = `${year}-${month}|${system}|${building}|${refreshToken}`;
  const isLoading = loaded.key !== queryKey;
  const daysInMonth = new Date(year, month, 0).getDate();

  useEffect(() => {
    let cancelled = false;
    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const endDate = `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
    const systems: ('cctv' | 'access')[] = system === 'all' ? ['cctv', 'access'] : [system];
    Promise.all(systems.map(async (item) => ({
      system: item,
      rows: await fetchSystemRows(item === 'cctv' ? 'logs' : 'logs_ac', startDate, endDate, building),
    })))
      .then((rowsBySystem) => { if (!cancelled) setLoaded({ key: queryKey, result: buildStats(rowsBySystem) }); })
      .catch((error: unknown) => {
        if (!cancelled) setLoaded({ key: queryKey, error: error instanceof Error ? error.message : String(error) });
      });
    return () => { cancelled = true; };
  }, [queryKey, year, month, system, building]);

  const result = isLoading ? undefined : loaded.result;
  const loadError = isLoading ? undefined : loaded.error;

  const ranked = useMemo(() => {
    const list = [...(result?.inspectors || [])];
    const daysOf = (stat: InspectorStat) => Object.keys(stat.perDay).length;
    list.sort((a, b) => (sortKey === 'days'
      ? daysOf(b) - daysOf(a) || b.submissions - a.submissions
      : b.submissions - a.submissions || daysOf(b) - daysOf(a)) || a.name.localeCompare(b.name));
    return list;
  }, [result, sortKey]);

  const inactiveUsers = useMemo(() => {
    if (!result) return [];
    const active = new Set(result.inspectors.map((stat) => stat.name.toLowerCase()));
    const roster = rosterNames.length > 0
      ? rosterNames.map((name) => normalizeName(name))
      : users.filter((user) => user.role !== 'admin').map((user) => normalizeName(user.full_name));
    return roster
      .filter((name) => name && !active.has(name.toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
  }, [result, users, rosterNames]);

  const buildingOptions = system === 'cctv' ? cctvBuildings : system === 'access' ? accessBuildings : [...cctvBuildings, ...accessBuildings];
  const topInspector = ranked[0];
  const currentYear = new Date().getFullYear();
  // Satu dropdown "Bulan Tahun" (3 tahun terakhir s.d. akhir tahun ini) agar muat di layar HP;
  // tombol panah tetap bisa melangkah ke bulan di luar daftar.
  const periodOptions = Array.from({ length: 48 }, (_, index) => ({ year: currentYear - 3 + Math.floor(index / 12), month: (index % 12) + 1 }));
  if (!periodOptions.some((option) => option.year === year && option.month === month)) {
    periodOptions.push({ year, month });
    periodOptions.sort((a, b) => a.year - b.year || a.month - b.month);
  }

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month - 1 + delta, 1);
    setMonth(next.getMonth() + 1);
    setYear(next.getFullYear());
  };

  const handleSystemChange = (value: StatSystem) => {
    setSystem(value);
    setBuilding('all');
  };

  const handleDownloadCsv = () => {
    if (!ranked.length) return;
    const header = ['Peringkat', 'Nama Petugas', 'Total Checklist', 'CCTV', 'Access Control', 'Hari Aktif', 'Jumlah Gedung', 'Gedung', 'Terakhir Checklist'];
    const lines = ranked.map((stat, index) => [
      index + 1, stat.name, stat.submissions, stat.cctv, stat.access, Object.keys(stat.perDay).length,
      stat.buildings.length, stat.buildings.join(', '), stat.lastDate,
    ].map(csvCell).join(','));
    const blob = new Blob([`\uFEFF${[header.join(','), ...lines].join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Statistik Petugas ${MONTH_LABELS[month - 1]} ${year} (${SYSTEM_LABELS[system]}${building !== 'all' ? ` - ${building}` : ''}).csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const renderDayStrip = (stat: InspectorStat, variant: 'table' | 'card') => (
    <div className={`flex ${variant === 'table' ? 'mt-1 w-max gap-[2px]' : 'mt-2 flex-wrap gap-[3px]'}`} aria-label={`Hari checklist ${stat.name}`}>
      {Array.from({ length: daysInMonth }, (_, dayIndex) => {
        const day = dayIndex + 1;
        const count = stat.perDay[day] || 0;
        const tone = count === 0 ? 'bg-grey-1 text-grey-2' : count === 1 ? 'bg-bdx-periwinkle/50 text-white' : count <= 3 ? 'bg-bdx-periwinkle text-white' : 'bg-bdx-blue text-white';
        return (
          <span
            key={day}
            title={`${day} ${MONTH_LABELS[month - 1]}: ${count ? `${count} checklist` : 'tidak ada'}`}
            className={variant === 'table'
              ? `h-2.5 w-2 rounded-[2px] ${tone}`
              : `flex h-4 w-4 items-center justify-center rounded-[4px] text-[8px] font-medium ${tone}`}
          >
            {variant === 'card' ? day : null}
          </span>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="hidden md:block font-mono text-[11px] font-medium uppercase tracking-wider text-bdx-blue mb-1.5">Admin · 05</p><h3 className="text-2xl font-semibold tracking-tight text-ink">Statistik Petugas</h3>
          <p className="text-sm text-text2">Siapa yang paling sering mengisi checklist setiap bulan.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setRefreshToken((value) => value + 1)} disabled={isLoading} className="flex items-center gap-2 whitespace-nowrap rounded-md border border-line bg-white px-4 py-2.5 text-sm font-medium text-grey-4 hover:bg-canvas disabled:opacity-50">
            <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} /> Muat Ulang
          </button>
          <button type="button" onClick={handleDownloadCsv} disabled={isLoading || !ranked.length} className="flex items-center gap-2 whitespace-nowrap rounded-md bg-bdx-blue px-4 py-2.5 text-sm font-medium text-white hover:bg-bdx-blue-hover disabled:opacity-40">
            <Download size={16} /> Unduh CSV
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[auto_1fr_1fr]">
          <div className="min-w-0 sm:col-span-2 xl:col-span-1">
            <label className="mb-2 block text-xs font-medium uppercase text-text2 font-mono">Bulan</label>
            <div className="flex min-w-0 items-center gap-1">
              <button type="button" onClick={() => shiftMonth(-1)} aria-label="Bulan sebelumnya" className="shrink-0 rounded-md bg-canvas p-2.5 text-grey-4 hover:bg-grey-1 sm:p-3"><ChevronLeft size={18} /></button>
              <select aria-label="Pilih bulan" value={`${year}-${month}`} onChange={(e) => { const [nextYear, nextMonth] = e.target.value.split('-').map(Number); setYear(nextYear); setMonth(nextMonth); }} className="min-w-0 flex-1 rounded-md border-none bg-canvas px-2.5 py-3 text-[15px] font-medium sm:p-3 sm:text-base md:w-48 md:flex-none">
                {periodOptions.map((option) => <option key={`${option.year}-${option.month}`} value={`${option.year}-${option.month}`}>{MONTH_LABELS[option.month - 1]} {option.year}</option>)}
              </select>
              <button type="button" onClick={() => shiftMonth(1)} aria-label="Bulan berikutnya" className="shrink-0 rounded-md bg-canvas p-2.5 text-grey-4 hover:bg-grey-1 sm:p-3"><ChevronRight size={18} /></button>
            </div>
          </div>
          <div className="min-w-0">
            <label htmlFor="stats-system" className="mb-2 block text-xs font-medium uppercase text-text2 font-mono">Sistem</label>
            <select id="stats-system" value={system} onChange={(e) => handleSystemChange(e.target.value as StatSystem)} className="w-full min-w-0 truncate rounded-md border-none bg-canvas p-3 pr-8 font-medium">
              <option value="all">Semua Sistem</option>
              <option value="cctv">CCTV</option>
              <option value="access">Access Control</option>
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="stats-building" className="mb-2 block text-xs font-medium uppercase text-text2 font-mono">Gedung</label>
            <select id="stats-building" value={building} onChange={(e) => setBuilding(e.target.value)} className="w-full min-w-0 truncate rounded-md border-none bg-canvas p-3 pr-8 font-medium">
              <option value="all">Semua Gedung</option>
              {buildingOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 xl:grid-cols-4">
        <div className="rounded-lg border border-line bg-white p-3 sm:p-4">
          <p className="text-[10px] font-medium uppercase tracking-wide text-meta sm:tracking-widest font-mono">Total Checklist</p>
          <p className="mt-1 whitespace-nowrap text-xl font-semibold text-ink sm:text-3xl">{result ? result.totalSubmissions : '–'}</p>
        </div>
        <div className="rounded-lg border border-line bg-white p-3 sm:p-4">
          <p className="text-[10px] font-medium uppercase tracking-wide text-meta sm:tracking-widest font-mono">Petugas Aktif</p>
          <p className="mt-1 whitespace-nowrap text-xl font-semibold text-ink sm:text-3xl">{result ? result.inspectors.length : '–'}</p>
        </div>
        <div className="rounded-lg border border-line bg-white p-3 sm:p-4">
          <p className="text-[10px] font-medium uppercase tracking-wide text-meta sm:tracking-widest font-mono">Hari Ada Checklist</p>
          <p className="mt-1 whitespace-nowrap text-xl font-semibold text-ink sm:text-3xl">{result ? <>{result.activeDays}<span className="text-sm text-meta sm:text-base"> / {daysInMonth}</span></> : '–'}</p>
        </div>
        <div className="col-span-3 rounded-lg border border-bdx-lime bg-bdx-lime/30 p-4 xl:col-span-1">
          <p className="text-[10px] font-medium uppercase tracking-wider text-ink font-mono">Paling Rajin</p>
          <p className="mt-1 flex items-center gap-2 truncate text-lg font-semibold text-ink"><Trophy size={18} className="shrink-0" /> <span className="truncate">{topInspector ? topInspector.name : '–'}</span></p>
          {topInspector && <p className="text-xs font-medium text-ink">{topInspector.submissions} checklist · {Object.keys(topInspector.perDay).length} hari</p>}
        </div>
      </div>

      <div className="rounded-lg border border-line bg-white p-5">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h4 className="flex items-center gap-2 font-semibold text-ink"><CalendarDays size={18} /> Peringkat {MONTH_LABELS[month - 1]} {year}</h4>
          <div className="flex rounded-md bg-grey-1 p-1 text-xs font-medium" role="group" aria-label="Urutkan peringkat">
            <button type="button" onClick={() => setSortKey('submissions')} aria-pressed={sortKey === 'submissions'} className={`rounded-md px-3 py-1.5 ${sortKey === 'submissions' ? 'bg-white text-ink ' : 'text-text2'}`}>Jumlah Checklist</button>
            <button type="button" onClick={() => setSortKey('days')} aria-pressed={sortKey === 'days'} className={`rounded-md px-3 py-1.5 ${sortKey === 'days' ? 'bg-white text-ink ' : 'text-text2'}`}>Hari Aktif</button>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 font-medium text-meta"><Loader2 className="animate-spin" size={20} /> Menghitung data checklist…</div>
        ) : loadError ? (
          <div className="rounded-lg border border-rose-100 bg-rose-50 p-5 text-sm font-medium text-rose-600">Gagal memuat data: {loadError}</div>
        ) : ranked.length === 0 ? (
          <div className="py-16 text-center font-medium text-meta">Belum ada checklist di {MONTH_LABELS[month - 1]} {year}.</div>
        ) : (
          <>
            {/* Laptop/PC: tabel ringkas, satu baris per petugas. */}
            <div className="hidden overflow-x-auto xl:block">
              <table className="w-full text-left text-sm">
                <thead className="whitespace-nowrap border-b border-line text-[10px] font-medium uppercase tracking-wider text-meta font-mono">
                  <tr>
                    <th className="w-10 px-2 py-2">#</th>
                    <th className="px-2 py-2">Petugas &middot; Tanggal 1&ndash;{daysInMonth}</th>
                    <th className={`px-2 py-2 text-right ${sortKey === 'submissions' ? 'text-ink' : ''}`}>Checklist</th>
                    {system === 'all' && <th className="px-2 py-2 text-right">CCTV / Access</th>}
                    <th className={`px-2 py-2 text-right ${sortKey === 'days' ? 'text-ink' : ''}`}>Hari Aktif</th>
                    <th className="px-2 py-2 text-right">Gedung</th>
                    <th className="px-2 py-2 text-right">Terakhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {ranked.map((stat, index) => {
                    const activeDayCount = Object.keys(stat.perDay).length;
                    return (
                      <tr key={stat.name} className="hover:bg-canvas">
                        <td className="px-2 py-2 align-top"><span className={`mt-0.5 flex h-6 w-6 items-center justify-center rounded-[3px] font-mono text-[11px] font-medium ${MEDAL_STYLES[index] || 'bg-grey-1 text-text2'}`}>{index + 1}</span></td>
                        <td className="px-2 py-2">
                          <p className="font-medium text-ink">{stat.name}</p>
                          {renderDayStrip(stat, 'table')}
                        </td>
                        <td className={`px-2 py-2 text-right tabular-nums ${sortKey === 'submissions' ? 'text-base font-semibold text-ink' : 'font-medium text-grey-4'}`}>{stat.submissions}</td>
                        {system === 'all' && <td className="whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums text-text2">{stat.cctv} / {stat.access}</td>}
                        <td className={`px-2 py-2 text-right tabular-nums ${sortKey === 'days' ? 'text-base font-semibold text-ink' : 'font-medium text-grey-4'}`}>{activeDayCount}</td>
                        <td className="px-2 py-2 text-right font-medium tabular-nums text-text2" title={stat.buildings.join(', ')}>{stat.buildings.length}</td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-medium text-text2">{formatShortDate(stat.lastDate)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* HP, tablet & laptop kecil: kartu kecil. */}
            <ol className="space-y-2 xl:hidden">
              {ranked.map((stat, index) => {
                const activeDayCount = Object.keys(stat.perDay).length;
                const value = sortKey === 'days' ? activeDayCount : stat.submissions;
                return (
                  <li key={stat.name} className="rounded-md border border-line p-3">
                    <div className="flex items-start gap-2.5">
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[3px] font-mono text-xs font-medium ${MEDAL_STYLES[index] || 'bg-grey-1 text-text2'}`}>{index + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <p className="min-w-0 break-words text-sm font-semibold text-ink">{stat.name}</p>
                          <p className="shrink-0 text-right">
                            <span className="text-lg font-semibold text-ink">{value}</span>
                            <span className="ml-1 text-[11px] font-medium text-meta">{sortKey === 'days' ? 'hari' : 'checklist'}</span>
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] font-medium text-text2">
                          {sortKey === 'days' ? <span>{stat.submissions} checklist</span> : <span>{activeDayCount} hari aktif</span>}
                          {system === 'all' && <span>CCTV {stat.cctv} · Access {stat.access}</span>}
                          <span title={stat.buildings.join(', ')}>{stat.buildings.length} gedung</span>
                          <span>Terakhir {formatShortDate(stat.lastDate)}</span>
                        </div>
                        {renderDayStrip(stat, 'card')}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}

        {!isLoading && !loadError && (
          <p className="mt-3 text-[11px] text-meta">1 checklist = 1 laporan gedung yang dikirim (per gedung, tanggal &amp; tiket harian). Kotak tanggal yang makin gelap berarti makin banyak checklist di hari itu; arahkan kursor ke kotak untuk melihat tanggalnya.</p>
        )}
      </div>

      {!isLoading && !loadError && inactiveUsers.length > 0 && (
        <div className="rounded-lg border border-rose-100 bg-white p-5">
          <h4 className="mb-3 flex items-center gap-2 font-semibold text-rose-600"><UserX size={18} /> Belum checklist di {MONTH_LABELS[month - 1]} {year}</h4>
          <div className="flex flex-wrap gap-2">
            {inactiveUsers.map((name) => <span key={name} className="rounded-md bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-600">{name}</span>)}
          </div>
          <p className="mt-3 text-[11px] text-meta">Daftar user non-admin yang namanya tidak muncul di {system === 'all' ? 'checklist mana pun' : `checklist ${SYSTEM_LABELS[system]}`}{building !== 'all' ? ` ${building}` : ''} bulan ini.</p>
        </div>
      )}
    </div>
  );
}
