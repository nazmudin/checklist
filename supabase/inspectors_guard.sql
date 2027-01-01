-- Pengaman Inspector Name di database.
-- Laporan dari akun petugas (non-admin) hanya bisa tersimpan atas nama yang ada di daftar "Nama inspector"
-- (tabel inspectors, dikelola admin). Ini juga menolak kiriman dari halaman versi lama yang belum dimuat ulang,
-- yang masih memakai nama akun (mis. "soc.cgk4"). Petugas mendapat pesan untuk memuat ulang halaman;
-- isian checklist tetap tersimpan sebagai draft di perangkatnya.
--
-- Cara pasang: Supabase Dashboard -> SQL Editor -> New query -> tempel seluruh isi file ini -> Run.
-- Jalankan SETELAH supabase/inspectors.sql. Aman dijalankan ulang.
-- Tidak mengubah atau menghapus data yang sudah ada: hanya memeriksa laporan BARU yang masuk ke logs dan logs_ac.
-- Akun admin dan proses server / SQL Editor tidak dibatasi.

create or replace function public.check_inspector_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  -- Tanpa user login (service role, SQL Editor): tidak dibatasi.
  if v_uid is null then
    return new;
  end if;

  select role into v_role from public.user_profiles where id = v_uid;
  if v_role = 'admin' then
    return new;
  end if;

  if not exists (
    select 1 from public.inspectors i
    where lower(btrim(i.name)) = lower(btrim(coalesce(new.inspector_name, '')))
  ) then
    raise exception 'Inspector Name "%" tidak ada di daftar nama inspector. Muat ulang halaman, pilih nama Anda, lalu submit lagi.',
      coalesce(new.inspector_name, '')
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace trigger logs_check_inspector_name
  before insert on public.logs
  for each row execute function public.check_inspector_name();

create or replace trigger logs_ac_check_inspector_name
  before insert on public.logs_ac
  for each row execute function public.check_inspector_name();
