'use client';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase, consumeAuthRedirect, clearAuthRedirectFromUrl } from '@/lib/supabase';
import { Check, X, LayoutDashboard, Loader2, ChevronRight, LogOut, KeyRound, ClipboardCheck } from 'lucide-react';
import LoginForm from '@/components/LoginForm';
import SelectionScreen from '@/components/SelectionScreen';
import ChecklistForm from '@/components/ChecklistForm';
import AdminDashboard from '@/components/AdminDashboard';
import ChangePasswordModal from '@/components/ChangePasswordModal';
import BrandMark from '@/components/BrandMark';
import { getDraftKey, removeDraft } from '@/lib/checklistDraft';
import { useIdleLogout, markLoginActivity, clearLastActivity } from '@/lib/useIdleLogout';
import IdleWarning from '@/components/IdleWarning';

// Auto logout setelah tidak ada aktivitas (sentuh/klik/ketik/scroll) selama ini. Peringatan muncul 60 detik sebelumnya.
const IDLE_LOGOUT_MINUTES = 30;
const IDLE_WARNING_SECONDS = 60;

// --- TIPE DATA & DATA STATIS ---
export interface ChecklistType { id: string; name: string; description: string; checkpoints: string[]; }
export interface AppUser { id: string; name: string; role: 'admin' | 'staff'; allowedChecklists: string[]; }
export interface ChecklistItem { assetCode: string; assetName: string; building: string; status: Record<string, 'OK' | 'Issue' | null>; notes: Record<string, string>; tickets: Record<string, string>; masterTicket?: string; masterNote?: string; }

export const checklistTypes: ChecklistType[] = [
  { id: 'access', name: 'Access Control', description: 'Pemeriksaan sistem pintu & gate', checkpoints: ['Connection'] },
  { id: 'cctv', name: 'CCTV System', description: 'Pemeriksaan kamera & NVR', checkpoints: ['Focus & Lens Clarity', 'Time Sync', 'Playback', 'Live View'] }
];

export default function App() {
  // --- AUTH & CORE STATE ---
  const [session, setSession] = useState<any>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [msg, setMsg] = useState<{t: 's' | 'e' | 'i', text: string} | null>(null);
  const lastUserIdRef = useRef<string | null>(null);

  const [view, setView] = useState<'selection' | 'form' | 'admin'>('selection');
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [passwordModal, setPasswordModal] = useState<'change' | 'recovery' | null>(null);

  // --- FORM STATE ---
  const [activeChecklist, setActiveChecklist] = useState<ChecklistType | null>(null);
  const [building, setBuilding] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [ticket, setTicket] = useState('');
  const [assets, setAssets] = useState<any[]>([]);
  const [formItems, setFormItems] = useState<ChecklistItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Akun petugas dipakai bersama: nama yang dipilih di dropdown Inspector Name. Dikosongkan tiap logout.
  const [inspectorName, setInspectorName] = useState('');

  // --- CEK SESSION & FETCH PROFIL DB ---
  useEffect(() => {
    const fetchUserProfile = async (userId: string) => {
      const { data, error } = await supabase.from('user_profiles').select('*').eq('id', userId).single();
      if (data && !error) {
        // Login lagi sebagai orang yang sama (mis. setelah auto logout): lanjutkan form yang terakhir dibuka.
        // Orang lain: mulai dari awal supaya isian petugas sebelumnya tidak terlihat.
        if (lastUserIdRef.current && lastUserIdRef.current !== data.id) {
          setView('selection'); setActiveChecklist(null); setBuilding(''); setTicket(''); setAssets([]); setFormItems([]);
        }
        lastUserIdRef.current = data.id;
        setCurrentUser({ id: data.id, name: data.full_name, role: data.role, allowedChecklists: data.allowed_checklists || [] });
      }
    };
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user) fetchUserProfile(session.user.id);
      else clearLastActivity();

      // Dibuka dari link email Supabase (reset password / magic link)?
      const redirect = consumeAuthRedirect();
      if (redirect.error) setMsg({ t: 'e', text: 'Link login / reset password tidak valid atau sudah kedaluwarsa. Silakan minta link baru.' });
      if (session?.user && redirect.isRecovery) setPasswordModal('recovery');
      if (redirect.hasToken || redirect.error) clearAuthRedirectFromUrl();
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      if (event === 'PASSWORD_RECOVERY') setPasswordModal('recovery');
      if (session?.user) { fetchUserProfile(session.user.id); setMsg(m => (m?.t === 'i' ? null : m)); }
      else { setCurrentUser(null); setPasswordModal(null); clearLastActivity(); }
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (view === 'admin' && currentUser?.role !== 'admin') {
      alert("Akses Ditolak: Anda bukan Administrator!");
      setView('selection'); 
    }
  }, [view, currentUser]);

  // --- HANDLERS ---
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true); setMsg(null);
    const loginEmail = username.includes('@') ? username.trim() : `${username.trim()}@gmail.com`;
    markLoginActivity(); // mulai hitung waktu tidak aktif dari saat login
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail, password: password.trim() });
    if (error) { clearLastActivity(); setMsg({ t: 'e', text: error.message.includes('Email') ? 'Username/Sandi tidak valid.' : error.message }); }
    else setPassword(''); // jangan tinggalkan password di form login setelah logout
    setIsLoggingIn(false);
  };

  const handleLogout = async () => { setPassword(''); setInspectorName(''); await supabase.auth.signOut(); setView('selection'); };

  // Auto logout: hanya perangkat ini (scope local). Halaman & isian form tidak direset, draft tetap di perangkat,
  // jadi setelah login lagi petugas kembali ke form yang sama.
  const handleIdleLogout = async () => {
    setPassword('');
    setInspectorName(''); // akun bisa dipakai orang lain: nama harus dipilih lagi setelah login
    setMsg({ t: 'i', text: `Anda keluar otomatis karena tidak ada aktivitas selama ${IDLE_LOGOUT_MINUTES} menit. Masuk lagi untuk melanjutkan; isian checklist tidak hilang.` });
    await supabase.auth.signOut({ scope: 'local' });
  };

  const idle = useIdleLogout({
    enabled: Boolean(session && currentUser),
    idleMs: IDLE_LOGOUT_MINUTES * 60_000,
    warnMs: IDLE_WARNING_SECONDS * 1000,
    busy: isSubmitting,
    onTimeout: handleIdleLogout,
  });

  const loadAssets = useCallback(async (typeId: string) => {
    const tableName = typeId === 'cctv' ? 'assets' : 'assets_ac';
    const { data, error } = await supabase.from(tableName).select('*');
    let fetchedAssets = data || [];
    setAssets(fetchedAssets);
    setFormItems(fetchedAssets.map((a: any) => ({ 
      assetCode: a.asset_code, assetName: a.asset_name, building: a.building, status: {}, notes: {}, tickets: {} 
    })));
  }, []);

  const startChecklist = (type: ChecklistType) => { 
    setActiveChecklist(type); setBuilding(''); setTicket(''); loadAssets(type.id); setView('form'); 
  };
  
  const handleStatusChange = (code: string, cp: string, status: 'OK' | 'Issue') => {
    setFormItems(prev => prev.map(item => item.assetCode === code ? { ...item, status: { ...item.status, [cp]: status } } : item));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!building || !ticket || !activeChecklist || !currentUser) return;
    // Admin: nama akunnya. Petugas (akun dipakai bersama): WAJIB nama dari dropdown, tidak pernah nama akun.
    const inspectorForSubmit = currentUser.role === 'admin' ? currentUser.name : inspectorName.trim();
    if (!inspectorForSubmit) { setMsg({ t: 'e', text: 'Pilih Inspector Name dulu sebelum submit.' }); return; }
    setIsSubmitting(true);
    const records: any[] = [];
    const targetTable = activeChecklist.id === 'cctv' ? 'logs' : 'logs_ac';
    
    formItems.filter(item => item.building === building).forEach(item => {
      activeChecklist.checkpoints.forEach(cp => {
        records.push({
          building, inspector_name: inspectorForSubmit, submission_date: date, daily_ticket: ticket,
          asset_code: item.assetCode, asset_name: item.assetName, checkpoint: cp,
          status: item.status[cp] || 'N/A', notes: item.notes[cp] || '', ticket_number: item.tickets[cp] || ''
        });
      });
    });

    const { error } = await supabase.from(targetTable).insert(records);
    if (!error) {
      // Tetap di form supaya inspector bisa langsung lanjut ke gedung berikutnya.
      const successText = `Laporan ${building} Berhasil Disimpan! Silakan pilih gedung berikutnya.`;
      removeDraft(getDraftKey(currentUser.id, activeChecklist.id, date, building));
      setFormItems(prev => prev.map(item => item.building === building ? { ...item, status: {}, notes: {}, tickets: {}, masterTicket: '', masterNote: '' } : item));
      setBuilding(''); setTicket('');
      setMsg({ t: 's', text: successText });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => setMsg(current => current?.text === successText ? null : current), 4000);
    } else { setMsg({ t: 'e', text: error.message }); }
    setIsSubmitting(false);
  };

  // ==========================================
  // RENDER UTAMA
  // ==========================================
  if (!session) return <LoginForm username={username} setUsername={setUsername} password={password} setPassword={setPassword} isLoggingIn={isLoggingIn} msg={msg} handleLogin={handleLogin} />;
  if (session && !currentUser) return <div className="min-h-screen flex flex-col items-center justify-center bg-canvas"><Loader2 className="animate-spin mb-4 text-ink" size={48} /><h2 className="text-xl font-medium">Memuat Profil...</h2></div>;

  return (
    <div className="min-h-screen bg-canvas text-ink font-sans">
      <nav className="bg-white border-b border-line px-4 sm:px-6 h-16 sm:h-[68px] flex items-center sticky top-0 z-50">
        <div className="w-full max-w-7xl mx-auto flex justify-between items-center gap-3">
          <button type="button" className="min-w-0" onClick={() => setView('selection')} aria-label="Ke halaman pilih checklist">
            <BrandMark />
          </button>
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {currentUser?.role === 'admin' && (
              <div className="flex items-center rounded-md border border-line p-0.5" role="group" aria-label="Pindah halaman">
                <button type="button" onClick={() => setView('selection')} title="Checklist" aria-label="Checklist" aria-pressed={view !== 'admin'} className={`flex items-center gap-2 rounded-[5px] px-2 sm:px-3 py-1.5 text-sm font-medium transition-colors ${view !== 'admin' ? 'bg-bdx-blue text-white' : 'text-grey-4 hover:bg-grey-1'}`}><ClipboardCheck size={17} strokeWidth={1.75} /> <span className="hidden sm:inline">Checklist</span></button>
                <button type="button" onClick={() => setView('admin')} title="Panel Admin" aria-label="Panel Admin" aria-pressed={view === 'admin'} className={`flex items-center gap-2 rounded-[5px] px-2 sm:px-3 py-1.5 text-sm font-medium transition-colors ${view === 'admin' ? 'bg-bdx-blue text-white' : 'text-grey-4 hover:bg-grey-1'}`}><LayoutDashboard size={17} strokeWidth={1.75} /> <span className="hidden sm:inline">Admin</span></button>
              </div>
            )}
            <div className="hidden md:flex flex-col text-right pl-3 ml-1 border-l border-line"><span className="font-mono text-[10px] font-medium uppercase tracking-wider text-bdx-blue">{currentUser?.role === 'admin' ? 'Admin' : 'Petugas'}</span><span className="text-xs font-medium text-ink max-w-[12rem] truncate">{currentUser?.name}</span></div>
            {/* Ganti password hanya untuk admin; password petugas diatur admin lewat Panel Admin > Pengguna > Reset. */}
            {currentUser?.role === 'admin' && (
              <button onClick={() => setPasswordModal('change')} title="Ganti Password" aria-label="Ganti Password" className="p-2 text-grey-4 hover:bg-grey-1 rounded-md transition-colors"><KeyRound size={19} strokeWidth={1.75} /></button>
            )}
            <button onClick={handleLogout} title="Logout" aria-label="Logout" className="p-2 text-grey-4 hover:bg-rose-50 hover:text-rose-600 rounded-md transition-colors"><LogOut size={19} strokeWidth={1.75} /></button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-6 sm:p-6 md:p-12">
        <div className="mb-8">
          {view === 'selection' && (
            <div>
              <p className="font-mono text-xs font-medium uppercase tracking-wider text-bdx-blue mb-3">Checklist harian · {new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
              <h1 className="text-3xl md:text-[40px] md:leading-[1.05] font-semibold tracking-tight text-ink mb-3">Halo, {currentUser?.name?.split(' ')[0] || 'Petugas'}.</h1>
              <p className="text-text2">Pilih jenis checklist yang akan dikerjakan hari ini.</p>
            </div>
          )}
          {view === 'form' && activeChecklist && (
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6">
              <div><button onClick={() => setView('selection')} className="text-bdx-blue text-sm font-medium flex items-center gap-1.5 mb-3 hover:underline"><ChevronRight size={16} className="rotate-180" /> Kembali</button><p className="font-mono text-xs font-medium uppercase tracking-wider text-bdx-blue mb-2">Checklist harian</p><h1 className="text-3xl md:text-[40px] md:leading-[1.05] font-semibold tracking-tight text-ink">{activeChecklist.name}</h1></div>
            </div>
          )}
        </div>

        {msg && <div role="status" className={`mb-8 p-4 rounded-lg flex items-center gap-3 border ${msg.t === 's' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}><div className={`p-1.5 rounded-md shrink-0 ${msg.t === 's' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>{msg.t === 's' ? <Check size={18} /> : <X size={18} />}</div><span className="font-medium">{msg.text}</span></div>}

        {view === 'selection' && <SelectionScreen currentUser={currentUser} checklistTypes={checklistTypes} startChecklist={startChecklist} />}
        
        {view === 'form' && activeChecklist && (
          <ChecklistForm 
            activeChecklist={activeChecklist} currentUser={currentUser} 
            date={date} setDate={setDate} building={building} setBuilding={setBuilding} 
            ticket={ticket} setTicket={setTicket} assets={assets} 
            formItems={formItems} setFormItems={setFormItems} 
            handleStatusChange={handleStatusChange} isSubmitting={isSubmitting} 
            handleSubmit={handleSubmit} setView={setView}
            inspectorName={inspectorName} setInspectorName={setInspectorName}
          />
        )}
        
        {view === 'admin' && <AdminDashboard currentUser={currentUser} checklistTypes={checklistTypes} />}
      </main>

      <footer className="max-w-7xl mx-auto px-4 sm:px-6 md:px-12 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line pt-4 text-[11px] text-meta">
          <span className="font-medium text-bdx-navy">BDx Data Centers <span className="text-meta font-normal">· General Inspections</span></span>
          <span className="font-mono">Private &amp; Confidential</span>
        </div>
      </footer>

      {idle.secondsLeft !== null && (
        <IdleWarning secondsLeft={idle.secondsLeft} onStay={idle.stayActive} onLogout={handleLogout} />
      )}

      {passwordModal && currentUser?.role === 'admin' && session?.user?.email && (
        <ChangePasswordModal
          mode={passwordModal}
          email={session.user.email}
          onClose={() => setPasswordModal(null)}
          onSuccess={(text) => {
            setPasswordModal(null);
            setMsg({ t: 's', text });
            window.scrollTo({ top: 0, behavior: 'smooth' });
            setTimeout(() => setMsg(current => current?.text === text ? null : current), 5000);
          }}
        />
      )}
    </div>
  );
}