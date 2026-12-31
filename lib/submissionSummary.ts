import { supabase } from '@/lib/supabase';

// Ringkasan submission: satu baris per (gedung, tanggal, petugas, tiket), bukan satu baris per aset x checkpoint.
// Dipakai "Today's Submissions" dan "Rekap bulanan" di form checklist.
//
// Jalur cepat: fungsi database `rekap_checklist` (lihat supabase/rekap_checklist.sql) -> 1 request kecil.
// Kalau fungsi itu belum dipasang, jatuh ke jalur lama (ambil baris log), tapi halaman diambil paralel.

export interface SubmissionSummary {
  building: string;
  submission_date: string;
  inspector_name: string | null;
  daily_ticket: string | null;
}

type LogTable = 'logs' | 'logs_ac';

const PAGE_SIZE = 1000;
const PARALLEL_PAGES = 6;
const SUMMARY_COLUMNS = 'building, submission_date, inspector_name, daily_ticket';

// Diingat per sesi supaya tidak mencoba fungsi yang belum ada di setiap pemanggilan.
let rpcUnavailable = false;

// Hasil terakhir per (tabel, rentang, gedung): ditampilkan langsung saat dibuka lagi, lalu diperbarui di belakang.
const cache = new Map<string, SubmissionSummary[]>();
const cacheKey = (table: LogTable, start: string, end: string, building = '') => `${table}|${start}|${end}|${building}`;
export const peekSubmissionSummary = (table: LogTable, start: string, end: string, building?: string) => {
  const exact = cache.get(cacheKey(table, start, end, building));
  if (exact || !building) return exact;
  const all = cache.get(cacheKey(table, start, end));
  if (!all) return undefined;
  const filtered = all.filter(row => row.building === building);
  cache.set(cacheKey(table, start, end, building), filtered);
  return filtered;
};

const isMissingFunction = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || ''));

const dedupe = (rows: SubmissionSummary[]) => {
  const seen = new Map<string, SubmissionSummary>();
  for (const row of rows) {
    const key = `${row.building}|${row.submission_date}|${row.inspector_name ?? ''}|${row.daily_ticket ?? ''}`;
    if (!seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()];
};

const fetchViaRpc = async (table: LogTable, start: string, end: string) => {
  const rows: SubmissionSummary[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .rpc('rekap_checklist', { p_table: table, p_start: start, p_end: end })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { rows: null, error };
    rows.push(...((data || []) as SubmissionSummary[]));
    if (!data || data.length < PAGE_SIZE) return { rows, error: null };
  }
};

const fetchViaLogs = async (table: LogTable, start: string, end: string, building?: string) => {
  const page = (index: number, withCount = false) => {
    let query = supabase
      .from(table)
      .select(SUMMARY_COLUMNS, withCount ? { count: 'exact' } : undefined)
      .gte('submission_date', start)
      .lte('submission_date', end);
    if (building) query = query.eq('building', building);
    return query.order('id', { ascending: true }).range(index * PAGE_SIZE, index * PAGE_SIZE + PAGE_SIZE - 1);
  };

  // Halaman pertama sekalian menghitung total, sisanya diambil paralel.
  const first = await page(0, true);
  if (first.error) throw new Error(first.error.message);
  const rows = [...((first.data || []) as SubmissionSummary[])];
  const totalPages = Math.ceil((first.count ?? rows.length) / PAGE_SIZE);
  let lastFull = rows.length === PAGE_SIZE;

  for (let start = 1; start < totalPages; start += PARALLEL_PAGES) {
    const batch = Array.from({ length: Math.min(PARALLEL_PAGES, totalPages - start) }, (_, i) => page(start + i));
    const results = await Promise.all(batch);
    for (const result of results) {
      if (result.error) throw new Error(result.error.message);
      rows.push(...((result.data || []) as SubmissionSummary[]));
      lastFull = (result.data || []).length === PAGE_SIZE;
    }
  }
  // Baris yang masuk setelah total dihitung: lanjutkan sampai halaman tidak penuh.
  for (let index = Math.max(totalPages, 1); lastFull; index++) {
    const result = await page(index);
    if (result.error) throw new Error(result.error.message);
    rows.push(...((result.data || []) as SubmissionSummary[]));
    lastFull = (result.data || []).length === PAGE_SIZE;
  }
  return dedupe(rows);
};

// building diisi: hanya ringkasan gedung itu (jalur lama juga hanya mengambil baris gedung itu).
export const fetchSubmissionSummary = async (table: LogTable, start: string, end: string, building?: string) => {
  if (!rpcUnavailable) {
    const result = await fetchViaRpc(table, start, end);
    if (result.rows) {
      const all = dedupe(result.rows); // ringkasan semua gedung sudah kecil, jadi disaring di sini
      cache.set(cacheKey(table, start, end), all);
      if (!building) return all;
      const filtered = all.filter(row => row.building === building);
      cache.set(cacheKey(table, start, end, building), filtered);
      return filtered;
    }
    if (isMissingFunction(result.error)) rpcUnavailable = true;
  }
  const rows = await fetchViaLogs(table, start, end, building);
  cache.set(cacheKey(table, start, end, building), rows);
  return rows;
};
