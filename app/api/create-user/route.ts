import { NextResponse } from 'next/server';
import { requireAdmin, supabaseAdmin } from '@/lib/server/supabaseAdmin';

export async function POST(request: Request) {
  // Hanya admin yang sedang login boleh mendaftarkan user baru
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  try {
    const { username, fullName, password, role, allowedChecklists } = await request.json();

    // Trik Sulap: Tambahkan domain internal secara otomatis
    const dummyEmail = `${username}@gmail.com`;

    // 1. Bikin User di sistem Auth inti Supabase
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: dummyEmail,
      password: password,
      email_confirm: true, // Langsung sah, gak perlu klik link email
    });

    if (authError) throw authError;

    // 2. Tulis profil KTP-nya ke tabel user_profiles
    if (authData.user) {
      const { error: profileError } = await supabaseAdmin
        .from('user_profiles')
        .insert([
          {
            id: authData.user.id,
            full_name: fullName,
            role: role,
            allowed_checklists: allowedChecklists || []
          }
        ]);

      if (profileError) throw profileError;
    }

    return NextResponse.json({ success: true, message: 'Karyawan berhasil didaftarkan!' });

  } catch (error: any) {
    console.error("API Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}