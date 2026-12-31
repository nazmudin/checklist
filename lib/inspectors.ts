import { supabase } from '@/lib/supabase';

// Daftar nama untuk dropdown "Inspector Name" (akun petugas). Dibaca langsung (RLS: semua user login boleh baca);
// tambah/hapus lewat /api/inspectors (admin).
export interface InspectorName { id: number; name: string; }

export type InspectorList =
  | { status: 'ready'; names: InspectorName[] }
  | { status: 'missing' } // tabel belum dibuat (SQL belum dijalankan)
  | { status: 'error'; message: string };

const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === '42P01' || error.code === 'PGRST205' || /could not find the table/i.test(error.message || ''));

export const fetchInspectorNames = async (): Promise<InspectorList> => {
  const { data, error } = await supabase.from('inspectors').select('id, name').order('name', { ascending: true });
  if (error) return isMissingTable(error) ? { status: 'missing' } : { status: 'error', message: error.message };
  const names = ((data || []) as InspectorName[])
    .filter(row => row.name?.trim())
    .sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));
  return { status: 'ready', names };
};
