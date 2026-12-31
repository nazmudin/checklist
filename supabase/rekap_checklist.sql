-- Mempercepat "Today's Submissions" dan "Rekap bulanan" di halaman checklist.
--
-- Setiap submit menyimpan satu baris per aset x checkpoint, jadi satu bulan bisa puluhan ribu baris.
-- Fungsi ini mengembalikan ringkasan saja: satu baris per (gedung, tanggal, petugas, tiket),
-- sehingga halaman cukup mengambil beberapa ratus baris dalam 1 request.
--
-- Cara pasang: Supabase Dashboard -> SQL Editor -> New query -> tempel seluruh isi file ini -> Run.
-- Aman dijalankan ulang. Tidak mengubah atau menghapus data.
-- Selama fungsi ini belum dipasang, aplikasi tetap jalan dengan cara lama (lebih lambat).

create or replace function public.rekap_checklist(p_table text, p_start text, p_end text)
returns table (building text, submission_date text, inspector_name text, daily_ticket text)
language plpgsql
stable
security invoker -- tetap mengikuti Row Level Security tabel log, sama seperti query biasa
set search_path = public
as $$
declare
  v_type text;
begin
  -- Hanya tabel log checklist (logs, logs_ac, dan sistem baru dengan pola logs_xxx).
  if p_table !~ '^logs(_[a-z0-9_]+)?$' then
    raise exception 'Tabel tidak diizinkan: %', p_table;
  end if;

  -- Ikuti tipe kolom submission_date (date / text / timestamp) supaya index tetap terpakai.
  select format_type(a.atttypid, a.atttypmod) into v_type
  from pg_attribute a
  where a.attrelid = to_regclass('public.' || p_table)
    and a.attname = 'submission_date'
    and not a.attisdropped;
  if v_type is null then
    raise exception 'Tabel % tidak ditemukan', p_table;
  end if;

  return query execute format(
    'select distinct l.building::text, l.submission_date::text, l.inspector_name::text, l.daily_ticket::text
       from public.%I l
      where l.submission_date >= $1::%s
        and l.submission_date <= $2::%s',
    p_table, v_type, v_type)
  using p_start, p_end;
end;
$$;

revoke all on function public.rekap_checklist(text, text, text) from public, anon;
grant execute on function public.rekap_checklist(text, text, text) to authenticated;

-- Index tanggal supaya pencarian per bulan / per hari tidak membaca seluruh tabel.
create index if not exists logs_submission_date_idx on public.logs (submission_date);
create index if not exists logs_ac_submission_date_idx on public.logs_ac (submission_date);

-- Minta API Supabase membaca ulang daftar fungsi.
notify pgrst, 'reload schema';
