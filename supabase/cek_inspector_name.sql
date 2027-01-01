-- Cek laporan yang tersimpan atas nama AKUN petugas (mis. "soc.cgk4"), bukan nama orang.
-- Hanya membaca data (SELECT); tidak mengubah apa pun. Jalankan di Supabase: SQL Editor -> New query -> Run.
--
-- Catatan: sebelum dropdown Inspector Name aktif (31 Des 2026), SEMUA laporan memang tersimpan atas nama akun.
-- Jadi yang perlu diperhatikan hanya laporan yang MASUK sejak tanggal itu.
--
-- Kalau muncul error "column created_at does not exist", pakai kueri B di bawah (hapus tanda -- di depannya).

-- A. Berdasarkan waktu laporan masuk (kolom created_at)
select 'CCTV' as sistem, submission_date, building, daily_ticket, inspector_name,
       count(*) as jumlah_baris, min(created_at) as waktu_submit
from public.logs
where inspector_name in (select full_name from public.user_profiles where role is distinct from 'admin')
  and created_at >= '2026-12-31'
group by submission_date, building, daily_ticket, inspector_name
union all
select 'Access', submission_date, building, daily_ticket, inspector_name,
       count(*), min(created_at)
from public.logs_ac
where inspector_name in (select full_name from public.user_profiles where role is distinct from 'admin')
  and created_at >= '2026-12-31'
group by submission_date, building, daily_ticket, inspector_name
order by waktu_submit desc;

-- B. Tanpa kolom created_at: berdasarkan tanggal checklist (laporan susulan untuk tanggal lama tidak tercakup)
-- select 'CCTV' as sistem, submission_date, building, daily_ticket, inspector_name, count(*) as jumlah_baris
-- from public.logs
-- where inspector_name in (select full_name from public.user_profiles where role is distinct from 'admin')
--   and submission_date >= '2026-12-31'
-- group by submission_date, building, daily_ticket, inspector_name
-- union all
-- select 'Access', submission_date, building, daily_ticket, inspector_name, count(*)
-- from public.logs_ac
-- where inspector_name in (select full_name from public.user_profiles where role is distinct from 'admin')
--   and submission_date >= '2026-12-31'
-- group by submission_date, building, daily_ticket, inspector_name
-- order by submission_date desc;

-- C. Mengoreksi nama pada SATU laporan (isi sesuai hasil kueri di atas; satu laporan = satu gedung + tanggal + tiket).
--    Untuk Access ganti public.logs menjadi public.logs_ac. Hapus tanda -- lalu Run.
-- update public.logs
-- set inspector_name = 'Nama Petugas Sebenarnya'
-- where inspector_name = 'soc.cgk4'
--   and building = 'CCTV DRC 1'
--   and submission_date = '2027-01-01'
--   and daily_ticket = 'R-123456';
