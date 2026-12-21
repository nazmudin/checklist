import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

// Pakai service_role key (bypass RLS). HANYA boleh dipakai di server (route handler),
// dan setiap route wajib memanggil requireAdmin() dulu sebelum memakainya.
export const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

type AdminCheck =
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse };

const deny = (status: 401 | 403, error: string): AdminCheck => ({
  ok: false,
  response: NextResponse.json({ success: false, error }, { status }),
});

// Pastikan pemanggil API adalah user yang sedang login DAN ber-role admin.
// Token dikirim dari browser lewat header "Authorization: Bearer <access_token>"
// dan diverifikasi langsung ke Supabase Auth (bukan sekadar dibaca isinya).
export async function requireAdmin(request: Request): Promise<AdminCheck> {
  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) return deny(401, 'Sesi login tidak ditemukan. Silakan login ulang.');

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return deny(401, 'Sesi login tidak valid atau sudah kedaluwarsa. Silakan login ulang.');

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('user_profiles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (profileError || profile?.role !== 'admin') return deny(403, 'Akses ditolak: hanya Administrator yang boleh melakukan ini.');

  return { ok: true, userId: user.id };
}
