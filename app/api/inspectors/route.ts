import { NextResponse } from 'next/server';
import { requireAdmin, supabaseAdmin } from '@/lib/server/supabaseAdmin';

// Kelola daftar nama untuk dropdown "Inspector Name" (akun petugas). Hanya admin.
// Body: { action: 'add', name } atau { action: 'delete', id }
const MAX_NAME_LENGTH = 60;
const normalizeName = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();
const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === '42P01' || error.code === 'PGRST205' || /could not find the table/i.test(error.message || ''));
const MISSING_TABLE_MESSAGE = 'Tabel nama inspector belum dibuat. Jalankan file supabase/inspectors.sql di SQL Editor Supabase.';

export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));

    if (body?.action === 'add') {
      const name = normalizeName(body.name);
      if (!name) return NextResponse.json({ success: false, error: 'Nama tidak boleh kosong.' }, { status: 400 });
      if (name.length > MAX_NAME_LENGTH) return NextResponse.json({ success: false, error: `Nama maksimal ${MAX_NAME_LENGTH} karakter.` }, { status: 400 });

      const { data: existing, error: listError } = await supabaseAdmin.from('inspectors').select('id, name');
      if (listError) throw listError;
      if ((existing || []).some(row => normalizeName(row.name).toLowerCase() === name.toLowerCase())) {
        return NextResponse.json({ success: false, error: `Nama "${name}" sudah ada di daftar.` }, { status: 409 });
      }

      const { error } = await supabaseAdmin.from('inspectors').insert([{ name }]);
      if (error) {
        if (error.code === '23505') return NextResponse.json({ success: false, error: `Nama "${name}" sudah ada di daftar.` }, { status: 409 });
        throw error;
      }
      return NextResponse.json({ success: true, message: `"${name}" ditambahkan.` });
    }

    if (body?.action === 'delete') {
      const id = Number(body.id);
      if (!Number.isFinite(id)) return NextResponse.json({ success: false, error: 'ID nama tidak valid.' }, { status: 400 });
      const { error } = await supabaseAdmin.from('inspectors').delete().eq('id', id);
      if (error) throw error;
      return NextResponse.json({ success: true, message: 'Nama dihapus dari daftar.' });
    }

    return NextResponse.json({ success: false, error: 'Aksi tidak dikenal.' }, { status: 400 });
  } catch (error) {
    const err = error as { code?: string; message?: string };
    console.error('API inspectors error:', err);
    if (isMissingTable(err)) return NextResponse.json({ success: false, error: MISSING_TABLE_MESSAGE }, { status: 400 });
    return NextResponse.json({ success: false, error: err.message || 'Gagal menyimpan.' }, { status: 400 });
  }
}
