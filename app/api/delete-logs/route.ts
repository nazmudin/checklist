import { NextResponse } from 'next/server';
import { requireAdmin, supabaseAdmin } from '@/lib/server/supabaseAdmin';

export async function POST(request: Request) {
  // Hanya admin yang sedang login boleh menghapus data log
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  try {
    const { startDate, endDate, checklistType } = await request.json();

    if (!startDate || !endDate) {
      return NextResponse.json({ success: false, error: "Tanggal mulai dan akhir wajib diisi!" }, { status: 400 });
    }

    // Fungsi bantuan untuk menghapus data dari tabel spesifik
    const deleteFromTable = async (tableName: string) => {
      const { error } = await supabaseAdmin
        .from(tableName)
        .delete()
        .gte('submission_date', startDate)
        .lte('submission_date', endDate);
      
      if (error) throw error;
    };

    // Eksekusi penghapusan sesuai target
    if (checklistType === 'access') {
      await deleteFromTable('logs_ac');
    } else if (checklistType === 'cctv') {
      await deleteFromTable('logs');
    } else if (checklistType === 'all') {
      await deleteFromTable('logs_ac');
      await deleteFromTable('logs');
    }

    return NextResponse.json({ 
      success: true, 
      message: `Proses sapu bersih data dari ${startDate} hingga ${endDate} berhasil dieksekusi di database!` 
    });

  } catch (error: any) {
    console.error("API Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}