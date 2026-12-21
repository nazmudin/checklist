import { NextResponse } from 'next/server';
import { requireAdmin, supabaseAdmin } from '@/lib/server/supabaseAdmin';

const MIN_PASSWORD_LENGTH = 6;

// Admin mengganti password user lain (mis. staf lupa password).
// Tidak memakai email reset karena email login aplikasi ini adalah alamat buatan (username@gmail.com).
export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  try {
    const { userId, newPassword } = await request.json();

    if (typeof userId !== 'string' || userId.trim() === '') {
      return NextResponse.json({ success: false, error: 'User tidak valid.' }, { status: 400 });
    }
    if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json({ success: false, error: `Password minimal ${MIN_PASSWORD_LENGTH} karakter.` }, { status: 400 });
    }

    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password: newPassword });
    if (error) throw error;

    return NextResponse.json({ success: true, message: 'Password berhasil direset.' });
  } catch (error: unknown) {
    console.error('API Error:', error);
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
}
