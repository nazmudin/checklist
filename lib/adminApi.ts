import { supabase } from '@/lib/supabase';

// Panggil API admin (/api/...) dengan menyertakan token login,
// karena setiap API admin sekarang memverifikasi bahwa pemanggilnya admin.
export async function callAdminApi<T = { success: boolean; message?: string }>(path: string, body: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sesi login berakhir. Silakan login ulang.');

  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Permintaan gagal (${res.status}).`);
  return data as T;
}

// Password acak yang mudah dibacakan/diketik (tanpa huruf/angka yang mirip seperti 0/O, 1/l/I).
export function generateReadablePassword(length = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, v => chars[v % chars.length]).join('');
}
