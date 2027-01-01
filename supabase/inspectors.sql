-- Daftar nama inspector untuk dropdown "Inspector Name" di akun petugas (non-admin).
-- Akun petugas bisa dipakai banyak orang; tiap orang memilih namanya sendiri sebelum submit.
--
-- Cara pasang: Supabase Dashboard -> SQL Editor -> New query -> tempel seluruh isi file ini -> Run.
-- Aman dijalankan ulang. Tidak mengubah tabel lain.
-- Akun petugas tidak pernah memakai nama akun: selama daftar ini kosong, akun petugas belum bisa submit.
-- Pengaman tambahan di database (menolak laporan atas nama yang tidak ada di daftar): supabase/inspectors_guard.sql.

create table if not exists public.inspectors (
  id bigint generated always as identity primary key,
  name text not null check (length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

-- Nama tidak boleh dobel (tanpa membedakan huruf besar/kecil dan spasi di ujung).
create unique index if not exists inspectors_name_unique on public.inspectors (lower(btrim(name)));

-- Semua user yang login boleh membaca daftar. Tambah/hapus hanya lewat API admin (service role),
-- jadi tidak ada policy insert/update/delete untuk user biasa.
alter table public.inspectors enable row level security;
drop policy if exists inspectors_select_authenticated on public.inspectors;
create policy inspectors_select_authenticated on public.inspectors for select to authenticated using (true);

revoke all on public.inspectors from anon;
revoke insert, update, delete on public.inspectors from authenticated;
grant select on public.inspectors to authenticated;

-- Minta API Supabase membaca ulang daftar tabel.
notify pgrst, 'reload schema';
