'use client';
import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { Users, Settings, Database, Printer, Menu, X, Plus, Trash2, Search, Loader2, Shield, Upload, RotateCcw } from 'lucide-react';
// Import tipe data dari bapaknya (page.tsx)
import { ChecklistType, AppUser } from '@/app/page';
import DataManager from '@/components/DataManager';

interface AdminDashboardProps {
  currentUser: AppUser | null;
  checklistTypes: ChecklistType[];
}

const REPORT_LOGO_STORAGE_KEY = 'checklist-report-logo-data-url';
const REPORT_LOGO_NAME_STORAGE_KEY = 'checklist-report-logo-name';
const MAX_REPORT_LOGO_SIZE = 2 * 1024 * 1024;

const escapeHtmlAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const escapeHtmlText = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default function AdminDashboard({ currentUser, checklistTypes }: AdminDashboardProps) {
  const [adminView, setAdminView] = useState<'users' | 'items' | 'data' | 'reports'>('users');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [cctvBuildings, setCctvBuildings] = useState<string[]>([]);
  const [accessBuildings, setAccessBuildings] = useState<string[]>([]);
  const [reportLogoDataUrl, setReportLogoDataUrl] = useState('');
  const [reportLogoName, setReportLogoName] = useState('');

  // State untuk Loading PDF
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<'cctv' | 'access' | null>(null);
  
  // State Add User
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'staff'>('staff');
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  // State Purging Data
  const [delStartDate, setDelStartDate] = useState('');
  const [delEndDate, setDelEndDate] = useState('');
  const [delType, setDelType] = useState('all');
  const [isDeletingLogs, setIsDeletingLogs] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<{count: number, data: any[]} | null>(null);

  const loadAllUsers = useCallback(async () => {
    if (currentUser?.role !== 'admin') return;
    const { data, error } = await supabase.from('user_profiles').select('*');
    if (!error && data) setAllUsers(data);
  }, [currentUser]);

  useEffect(() => { loadAllUsers(); }, [loadAllUsers]);

  useEffect(() => {
    setReportLogoDataUrl(window.localStorage.getItem(REPORT_LOGO_STORAGE_KEY) || '');
    setReportLogoName(window.localStorage.getItem(REPORT_LOGO_NAME_STORAGE_KEY) || '');
  }, []);

  useEffect(() => {
    // Fungsi khusus buat narik nama gedung dari dua tabel berbeda
    const fetchDropdownBuildings = async () => {
      // 1. Tarik CCTV
      const { data: cctvData } = await supabase.from('assets').select('building');
      if (cctvData) {
        const uniqueCCTV = Array.from(new Set(cctvData.map(item => item.building))).filter(Boolean).sort();
        setCctvBuildings(uniqueCCTV as string[]);
      }

      // 2. Tarik Access Control
      const { data: accessData } = await supabase.from('assets_ac').select('building');
      if (accessData) {
        const uniqueAccess = Array.from(new Set(accessData.map(item => item.building))).filter(Boolean).sort();
        setAccessBuildings(uniqueAccess as string[]);
      }
    };

    fetchDropdownBuildings();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault(); setIsCreatingUser(true);
    try {
      const res = await fetch('/api/create-user', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: newUsername, fullName: newFullName, password: newPassword, role: newRole, allowedChecklists: ['access', 'cctv'] })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      alert(data.message); setShowAddUserModal(false);
      setNewUsername(''); setNewFullName(''); setNewPassword(''); setNewRole('staff'); loadAllUsers();
    } catch (err: any) { alert("Gagal menambahkan user: " + err.message); } finally { setIsCreatingUser(false); }
  };

  const handlePreviewLogs = async () => {
    if (!delStartDate || !delEndDate) { alert("Pilih tanggal!"); return; }
    setIsPreviewing(true); setPreviewResult(null);
    try {
      let totalCount = 0; let combinedData: any[] = [];
      const fetchLogsFromTable = async (tableName: string, typeLabel: string) => {
        const { data, count, error } = await supabase.from(tableName).select('id, submission_date, asset_name, status', { count: 'exact' })
          .gte('submission_date', delStartDate).lte('submission_date', delEndDate).limit(10000);
        if (error) throw error;
        if (data && count !== null) { totalCount += count; combinedData = [...combinedData, ...data.map(item => ({ ...item, checklist_type: typeLabel }))]; }
      };
      if (delType === 'access' || delType === 'all') await fetchLogsFromTable('logs_ac', 'access');
      if (delType === 'cctv' || delType === 'all') await fetchLogsFromTable('logs', 'cctv');
      setPreviewResult({ count: totalCount, data: combinedData });
    } catch (err: any) { alert("Gagal: " + err.message); } finally { setIsPreviewing(false); }
  };

  const handleDeleteLogs = async () => {
    if (!delStartDate || !delEndDate) return;
    if (!window.confirm("Yakin MENGHAPUS PERMANEN?")) return;
    setIsDeletingLogs(true);
    try {
      const res = await fetch('/api/delete-logs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ startDate: delStartDate, endDate: delEndDate, checklistType: delType })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      alert("SUKSES: " + data.message); setDelStartDate(''); setDelEndDate(''); setPreviewResult(null);
    } catch (err: any) { alert("Gagal: " + err.message); } finally { setIsDeletingLogs(false); }
  };

  const handleReportLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Pilih file gambar untuk logo.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_REPORT_LOGO_SIZE) {
      alert('Ukuran logo maksimal 2 MB.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;

      setReportLogoDataUrl(reader.result);
      setReportLogoName(file.name);
      try {
        window.localStorage.setItem(REPORT_LOGO_STORAGE_KEY, reader.result);
        window.localStorage.setItem(REPORT_LOGO_NAME_STORAGE_KEY, file.name);
      } catch {
        alert('Logo dipakai untuk sesi ini, tapi gagal disimpan di browser.');
      }
    };
    reader.onerror = () => alert('Gagal membaca file logo.');
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleResetReportLogo = () => {
    setReportLogoDataUrl('');
    setReportLogoName('');
    window.localStorage.removeItem(REPORT_LOGO_STORAGE_KEY);
    window.localStorage.removeItem(REPORT_LOGO_NAME_STORAGE_KEY);
  };

const generateMonthlyReport = async (month: number, year: number, type: 'cctv' | 'access', buildingFilter: string) => {
    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0).getDate(); 
    const endDate = `${year}-${String(month).padStart(2, '0')}-${lastDay}`;
    const tableName = type === 'cctv' ? 'logs' : 'logs_ac';

    let allData: any[] = []; let hasMore = true; let from = 0; const step = 1000;
    while (hasMore) {
      let query = supabase.from(tableName).select('*').gte('submission_date', startDate).lte('submission_date', endDate).order('asset_code', { ascending: true }).order('id', { ascending: true }).range(from, from + step - 1);
      if (buildingFilter !== 'all') query = query.eq('building', buildingFilter);
      const { data, error } = await query;
      if (error) { alert("Gagal narik data: " + error.message); return; }
      if (data && data.length > 0) { allData = [...allData, ...data]; from += step; if (data.length < step) hasMore = false; } else { hasMore = false; }
    }
    if (allData.length === 0) { alert(`Data kosong!`); return; }

    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const monthName = monthNames[month - 1];
    const printedBuildingText = buildingFilter === 'all' ? 'ALL BUILDINGS' : buildingFilter.toUpperCase();
    const reportDocumentTitle = `Laporan ${type.toUpperCase()} (${monthName}) (${printedBuildingText})`;
    const reportLogoHtml = reportLogoDataUrl
      ? `<img src="${escapeHtmlAttribute(reportLogoDataUrl)}" alt="Logo laporan" style="display: block; max-width: 100%; max-height: 48px; object-fit: contain;" />`
      : '<span class="text-4xl font-black text-blue-900 tracking-tighter">BDx</span>';
    const reportDays = Array.from({ length: lastDay }, (_, i) => i + 1);
    const dayColumnWidth = `${(70 / lastDay).toFixed(3)}%`;

    const assetsMap: Record<string, any> = {}; const allCheckpoints = new Set<string>(); const dailyInitials: Record<number, string> = {};
    allData.forEach(row => {
      const day = parseInt(row.submission_date.split('-')[2]); const key = `${row.asset_code}-${row.checkpoint}`;
      allCheckpoints.add(row.checkpoint);
      if (!dailyInitials[day] && row.inspector_name) dailyInitials[day] = row.inspector_name.substring(0, 3).toUpperCase();
      if (!assetsMap[key]) assetsMap[key] = { code: row.asset_code, name: row.asset_name, cp: row.checkpoint, days: {} };
      assetsMap[key].days[day] = row.status === 'OK' ? '✓' : (row.status === 'Issue' ? 'X' : '-');
    });

    const uniqueAssetCodes = Array.from(new Set(allData.map(r => r.asset_code)));
    const sortedCheckpoints = Array.from(allCheckpoints).sort();
 const chunkArray = (arr: any[], size: number) => Array.from({ length: Math.ceil(arr.length / size) }, (v, i) => arr.slice(i * size, i * size + size));
    
    // Tentukan jumlah aset per halaman berdasarkan tipenya
    const itemsPerPage = type === 'access' ? 21 : 10; 
    const assetChunks = chunkArray(uniqueAssetCodes, itemsPerPage);

    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>${escapeHtmlText(reportDocumentTitle)}</title>
          <script src="https://cdn.tailwindcss.com"></script>
         <style>
            @media print { 
              .no-print { display: none; } 
              @page { size: A4 landscape; margin: 0; } 
              body { -webkit-print-color-adjust: exact; margin: 0; padding: 0; }
              .page-container { 
                margin: 0 !important; 
                box-shadow: none !important; 
                border: none !important; 
                page-break-after: always; 
              }
              /* Mencegah halaman kosong di paling akhir */
              .page-container:last-child {
                page-break-after: auto;
              }
            } 
            body { font-family: Arial, sans-serif; background: #f3f4f6; margin: 0; padding: 0; } 
            table { border-collapse: collapse; width: 100%; table-layout: fixed; } 
           /* Style dasar untuk semua tabel */
td, th { 
  border: 1px solid black; 
  font-size: 7px; 
  text-align: center; 
  overflow: hidden; 
} 

/* Khusus untuk tabel Access: Kunci tinggi barisnya */
.table-access td, .table-access th {
  height: 24px;
  line-height: 1.1;
}
            .vertical-text { writing-mode: vertical-rl; transform: rotate(180deg); margin: auto; padding: 2px 0;} 
            .bg-header { background-color: #e5e7eb !important; } 
            .page-container { 
              background: white; 
              width: 297mm; 
              height: 209mm; /* Dikurangi 1mm biar aman dari tumpah */
              padding: 10mm; 
              margin: 10mm auto; 
              position: relative; 
              box-sizing: border-box; /* KUNCI RAHASIA: Memaksa padding tetap di dalam 209mm */
            } 
          </style>
        </head>
        <body>
          ${assetChunks.map((chunk, pageIdx) => `
            <div class="page-container page-break shadow-xl border border-gray-300">
              <div class="flex border border-black mb-1">
                <div class="w-[15%] p-2 flex items-center justify-center border-r border-black">${reportLogoHtml}</div>
                <div class="w-[65%] p-2 flex items-center justify-center font-bold text-lg border-r border-black uppercase text-center">Daily Checklist ${type.toUpperCase()}</div>
                <div class="w-[20%] flex flex-col text-[8px]">
                  <div class="flex flex-1 border-b border-black">
                    <div class="w-[35%] px-2 flex items-center font-bold border-r border-black">Location</div>
                    <div class="w-[65%] px-2 flex items-center">: CGK4</div>
                  </div>
                  <div class="flex flex-1 border-b border-black">
                    <div class="w-[35%] px-2 flex items-center font-bold border-r border-black">Date</div>
                    <div class="w-[65%] px-2 flex items-center">: ${monthName} ${year}</div>
                  </div>
                  <div class="px-2 flex items-center flex-1">Internal</div>
                </div>
              </div>
              <div class="text-[9px] mb-1 font-bold">Building : &nbsp;&nbsp;&nbsp;&nbsp;${printedBuildingText}</div>
              <table class="${type === 'access' ? 'table-access' : ''}">
                <thead>
                  <tr class="bg-header font-bold"><th rowspan="3" class="w-[8%]">Asset Code</th><th rowspan="3" class="w-[12%]">Asset Name</th><th rowspan="3" class="w-[10%]">Checkpoint</th><th colspan="${lastDay}" class="py-1">Date & Initial</th></tr>
                  <tr class="bg-header font-bold">${reportDays.map(day => `<th style="width: ${dayColumnWidth};">${String(day).padStart(2, '0')}</th>`).join('')}</tr>
                  <tr class="bg-header font-bold h-8">${reportDays.map(day => { const init = dailyInitials[day] || ''; return `<th><div class="vertical-text">${init}</div></th>`; }).join('')}</tr>
                </thead>
                <tbody>
                  ${chunk.map((code: any) => {
                    return sortedCheckpoints.map((cp, cpIdx) => {
                      const entry = assetsMap[`${code}-${cp}`] || { days: {} }; const isLast = cpIdx === sortedCheckpoints.length - 1; const rBorder = isLast ? 'border-b-1 border-black' : '';
                      return `<tr>${cpIdx === 0 ? `<td rowspan="${sortedCheckpoints.length}" class="font-bold border-b-1 border-black">${code}</td><td rowspan="${sortedCheckpoints.length}" class="text-left px-1 border-b-1 border-black font-medium">${entry.name || '---'}</td>` : ''}<td class="text-left px-1 ${rBorder}">${cp}</td>${reportDays.map(day => `<td class="${rBorder} font-bold text-gray-700">${entry.days[day] || '-'}</td>`).join('')}</tr>`;
                    }).join('');
                  }).join('')}
                </tbody>
              </table>
              <div style="position: absolute; bottom: 10mm; right: 10mm;" class="text-right text-[9px] font-bold">
  <p class="text-gray-400">Page ${pageIdx + 1} of ${assetChunks.length}</p>
</div>
            </div>
          `).join('')}
          <div class="fixed bottom-6 right-6 no-print"><button onclick="window.print()" class="bg-[#00005C] text-white px-10 py-4 rounded-2xl font-black shadow-2xl scale-110">CETAK PDF A4</button></div>
        </body>
      </html>
    `); printWindow.document.close();
  };
// Fungsi jembatan untuk handle tombol klik dan animasi loading
  const handleGeneratePdfClick = async (type: 'cctv' | 'access') => {
    setIsGeneratingPdf(type); // Nyalakan loading untuk tombol ini
    
    // Ambil nilai dari inputan HTML
    const month = parseInt((document.getElementById(`month-${type}`) as HTMLSelectElement).value);
    const year = parseInt((document.getElementById(`year-${type}`) as HTMLInputElement).value);
    const building = (document.getElementById(`bldg-${type}`) as HTMLSelectElement).value;

    // Tunggu proses narik data ribuan baris selesai
    await generateMonthlyReport(month, year, type, building);
    
    setIsGeneratingPdf(null); // Matikan loading
  };
  return (
    <div className="relative min-h-[80vh] flex flex-col md:flex-row bg-slate-50 rounded-3xl overflow-hidden shadow-xl border border-slate-100">
      <div className="md:hidden bg-[#00005C] text-white p-4 flex items-center justify-between z-20"><span className="font-bold">Panel Administrator</span><button onClick={() => setIsSidebarOpen(true)} className="p-2 bg-white/10 rounded-lg"><Menu size={24} /></button></div>
      <div className={`absolute md:relative z-30 inset-y-0 left-0 w-64 bg-[#00005C] text-white transform transition-transform duration-300 ease-in-out ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}>
        <div className="p-6">
          <div className="flex justify-between items-center mb-10"><h2 className="text-xl font-black tracking-widest uppercase">Admin Menu</h2><button onClick={() => setIsSidebarOpen(false)} className="md:hidden text-white/50 hover:text-white"><X size={24} /></button></div>
          <ul className="space-y-2">
            <li><button onClick={() => { setAdminView('users'); setIsSidebarOpen(false); }} className={`w-full flex items-center gap-3 p-4 rounded-xl font-bold transition-all ${adminView === 'users' ? 'bg-white text-[#00005C]' : 'hover:bg-white/10 text-slate-300'}`}><Users size={20} /> Pengguna</button></li>
            <li><button onClick={() => { setAdminView('items'); setIsSidebarOpen(false); }} className={`w-full flex items-center gap-3 p-4 rounded-xl font-bold transition-all ${adminView === 'items' ? 'bg-white text-[#00005C]' : 'hover:bg-white/10 text-slate-300'}`}><Settings size={20} /> Item</button></li>
            <li><button onClick={() => { setAdminView('data'); setIsSidebarOpen(false); }} className={`w-full flex items-center gap-3 p-4 rounded-xl font-bold transition-all ${adminView === 'data' ? 'bg-white text-[#00005C]' : 'hover:bg-white/10 text-slate-300'}`}><Database size={20} /> Data Purging</button></li>
            <li><button onClick={() => { setAdminView('reports'); setIsSidebarOpen(false); }} className={`w-full flex items-center gap-3 p-4 rounded-xl font-bold transition-all ${adminView === 'reports' ? 'bg-white text-[#00005C]' : 'hover:bg-white/10 text-slate-300'}`}><Printer size={20} /> Cetak Laporan</button></li>
          </ul>
        </div>
      </div>
      {isSidebarOpen && <div className="absolute inset-0 bg-black/60 z-20 md:hidden" onClick={() => setIsSidebarOpen(false)} />}
      
      <div className="flex-1 p-6 lg:p-10 overflow-y-auto">
        {/* USERS */}
        {adminView === 'users' && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex justify-between items-center"><h3 className="text-2xl font-black text-[#00005C]">Pengurusan Pengguna</h3><button onClick={() => setShowAddUserModal(true)} className="bg-[#00005C] text-white px-5 py-3 rounded-xl font-bold flex gap-2 hover:bg-blue-900"><Plus size={18} /> Tambah User</button></div>
            <div className="bg-white rounded-2xl p-6 shadow-sm overflow-x-auto">
              <table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-400 text-[10px] uppercase font-bold tracking-widest"><tr><th className="px-6 py-4">Nama</th><th className="px-6 py-4">Role</th><th className="px-6 py-4">Akses</th><th className="px-6 py-4 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-50">{allUsers.map((user) => (<tr key={user.id} className="hover:bg-slate-50/50"><td className="px-6 py-4 font-bold text-slate-800">{user.full_name}</td><td className="px-6 py-4"><span className={`px-2 py-1 rounded-lg text-xs font-bold uppercase ${user.role === 'admin' ? 'bg-amber-50 text-amber-600' : 'bg-blue-50 text-blue-600'}`}>{user.role}</span></td><td className="px-6 py-4 flex gap-2">{user.allowed_checklists?.map((cl: string) => <span key={cl} className="px-2 py-1 bg-slate-100 rounded text-[10px] font-bold uppercase">{cl}</span>)}</td><td className="px-6 py-4 text-right"><button className="text-rose-500"><Trash2 size={16} /></button></td></tr>))}</tbody></table>
            </div>
          </div>
        )}
{adminView === 'items' && (
          // HAPUS KODE LAMA YANG ADA DI SINI, LALU GANTI JADI:
          <DataManager />
        )}
        {/* DATA PURGING */}
        {adminView === 'data' && (
          <div className="space-y-6 animate-in fade-in duration-500">
            <h3 className="text-2xl font-black text-[#00005C]">Pengurusan Data</h3>
            <div className="bg-white rounded-3xl p-8 max-w-3xl shadow-sm border border-rose-100">
              <div className="grid grid-cols-2 gap-6 mb-6">
                <div><label className="text-xs font-bold text-slate-500 uppercase block mb-2">Dari</label><input type="date" value={delStartDate} onChange={(e) => { setDelStartDate(e.target.value); setPreviewResult(null); }} className="w-full bg-slate-50 rounded-xl p-4 font-bold border-none" /></div>
                <div><label className="text-xs font-bold text-slate-500 uppercase block mb-2">Sampai</label><input type="date" value={delEndDate} onChange={(e) => { setDelEndDate(e.target.value); setPreviewResult(null); }} className="w-full bg-slate-50 rounded-xl p-4 font-bold border-none" /></div>
              </div>
              <select value={delType} onChange={(e) => { setDelType(e.target.value); setPreviewResult(null); }} className="w-full bg-slate-50 rounded-xl p-4 font-bold border-none mb-4">
                <option value="all">Semua Kategori</option><option value="access">Access Control</option><option value="cctv">CCTV</option>
              </select>
              {!previewResult ? (
                <button onClick={handlePreviewLogs} disabled={isPreviewing} className="w-full bg-[#00005C] text-white p-5 rounded-2xl font-black flex justify-center gap-2">{isPreviewing ? <Loader2 className="animate-spin" /> : <Search size={24} />} SCAN DATA</button>
              ) : (
                <div className="mt-4 bg-slate-900 text-white rounded-3xl p-6 border-4 border-rose-500/30">
                  <p className="text-5xl font-black mb-6">{previewResult.count} Data Ditemukan</p>
                  <div className="flex gap-4"><button onClick={() => setPreviewResult(null)} className="flex-1 bg-slate-800 p-4 rounded-xl font-bold">BATAL</button><button onClick={handleDeleteLogs} disabled={isDeletingLogs || previewResult.count === 0} className="flex-[2] bg-rose-600 p-4 rounded-xl font-black">{isDeletingLogs ? <Loader2 className="animate-spin" /> : 'HAPUS PERMANEN'}</button></div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* REPORTS */}
        {adminView === 'reports' && (
          <div className="space-y-6 animate-in fade-in duration-500">
            <h3 className="text-2xl font-black text-[#00005C]">Eksport Laporan Bulanan</h3>
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm max-w-4xl">
              <div className="flex flex-col md:flex-row md:items-center gap-5">
                <div className="h-20 w-36 shrink-0 rounded-2xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-center overflow-hidden">
                  {reportLogoDataUrl ? (
                    <div
                      aria-label="Preview logo laporan"
                      role="img"
                      className="h-full w-full bg-contain bg-center bg-no-repeat"
                      style={{ backgroundImage: `url("${reportLogoDataUrl}")` }}
                    />
                  ) : (
                    <span className="text-3xl font-black text-blue-900 tracking-tighter">BDx</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-500 uppercase">Logo Laporan</p>
                  <p className="truncate font-black text-slate-900">{reportLogoDataUrl ? reportLogoName || 'Logo custom aktif' : 'Default: BDx'}</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <label className="cursor-pointer bg-[#00005C] text-white px-5 py-3 rounded-xl font-bold flex items-center gap-2 hover:bg-blue-900">
                    <Upload size={18} /> Ganti Logo
                    <input type="file" accept="image/*" onChange={handleReportLogoChange} className="sr-only" />
                  </label>
                  {reportLogoDataUrl && (
                    <button onClick={handleResetReportLogo} className="bg-slate-100 text-slate-700 px-5 py-3 rounded-xl font-bold flex items-center gap-2 hover:bg-slate-200">
                      <RotateCcw size={18} /> Reset
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl">
              {['cctv', 'access'].map(type => (
                <div key={type} className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
                  <div className="flex items-center gap-4"><div className={`p-3 rounded-2xl ${type==='cctv'?'bg-blue-50 text-blue-600':'bg-emerald-50 text-emerald-600'}`}>{type==='cctv'?<Database size={24}/>:<Shield size={24}/>}</div><h4 className="font-black text-lg uppercase">Laporan {type}</h4></div>
                  <select id={`bldg-${type}`} className="w-full bg-slate-50 p-3 rounded-xl font-bold outline-none">
  <option value="all">Semua Gedung</option>
  {/* LOGIKA SAKTI: Pilih array sesuai type! */}
  {(type === 'cctv' ? cctvBuildings : accessBuildings).map(b => (
    <option key={b} value={b}>{b}</option>
  ))}
</select>
                  <div className="flex gap-2"><select id={`month-${type}`} className="flex-1 bg-slate-50 p-3 rounded-xl font-bold">{['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select><input id={`year-${type}`} type="number" defaultValue="2026" className="w-24 bg-slate-50 p-3 rounded-xl font-bold" /></div>
<button 
  onClick={() => handleGeneratePdfClick(type as 'cctv' | 'access')} 
  disabled={isGeneratingPdf !== null}
  className={`w-full text-white p-4 rounded-xl font-bold flex justify-center items-center gap-2 transition-all ${
    isGeneratingPdf === type 
      ? 'bg-slate-400 cursor-wait' // Warna abu-abu saat tombol ini ditekan
      : isGeneratingPdf !== null
        ? 'bg-slate-200 opacity-50 cursor-not-allowed' // Tombol sebelahnya matiin juga
        : type === 'cctv' 
          ? 'bg-[#00005C] hover:scale-105 active:scale-95' 
          : 'bg-emerald-600 hover:scale-105 active:scale-95'
  }`}
>
  {isGeneratingPdf === type ? (
    <>
      <Loader2 size={20} className="animate-spin" /> 
      MENYIAPKAN DATA...
    </>
  ) : (
    <>
      <Printer size={20} /> 
      GENERATE PDF
    </>
  )}
</button>                </div>
              ))}
            </div>
          </div>
        )}

        {/* MODAL TAMBAH USER */}
        {showAddUserModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"><div className="bg-white rounded-3xl p-8 w-full max-w-md shadow-2xl relative"><button onClick={() => setShowAddUserModal(false)} className="absolute right-6 top-6 text-slate-400 hover:text-rose-500"><X size={24} /></button><h3 className="text-2xl font-black text-[#00005C] mb-6">Register Staff Baru</h3><form onSubmit={handleCreateUser} className="space-y-4"><div><label className="text-xs font-bold text-slate-500 uppercase">Nama Lengkap</label><input type="text" required value={newFullName} onChange={e => setNewFullName(e.target.value)} className="w-full mt-1 bg-slate-50 rounded-xl p-3 font-bold" /></div><div><label className="text-xs font-bold text-slate-500 uppercase">Username</label><input type="text" required value={newUsername} onChange={e => setNewUsername(e.target.value)} className="w-full mt-1 bg-slate-50 rounded-xl p-3 font-bold" /></div><div><label className="text-xs font-bold text-slate-500 uppercase">Kata Sandi</label><input type="password" required value={newPassword} onChange={e => setNewPassword(e.target.value)} className="w-full mt-1 bg-slate-50 rounded-xl p-3 font-bold" /></div><div><label className="text-xs font-bold text-slate-500 uppercase">Peran</label><select value={newRole} onChange={e => setNewRole(e.target.value as 'admin'|'staff')} className="w-full mt-1 bg-slate-50 rounded-xl p-3 font-bold"><option value="staff">Staff Operasional</option><option value="admin">Administrator</option></select></div><button type="submit" disabled={isCreatingUser} className="w-full bg-[#00005C] text-white p-4 rounded-xl font-bold flex justify-center mt-6">{isCreatingUser ? <Loader2 className="animate-spin" /> : 'SIMPAN STAFF'}</button></form></div></div>
        )}
      </div>
    </div>
  );
}
