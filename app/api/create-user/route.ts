import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';


const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

// Pakai service_role key biar punya akses dewa (bisa bikin user tanpa login ulang)
// Bypasses semua aturan RLS!
const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

export async function POST(request: Request) {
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