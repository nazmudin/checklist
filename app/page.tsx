'use client';
import React, { useState, useEffect, useCallback } from 'react';
import { supabase, consumeAuthRedirect, clearAuthRedirectFromUrl } from '@/lib/supabase';
import { Check, X, LayoutDashboard, Loader2, ChevronRight, LogOut, Shield, KeyRound } from 'lucide-react';
import LoginForm from '@/components/LoginForm';
import SelectionScreen from '@/components/SelectionScreen';
import ChecklistForm from '@/components/ChecklistForm';
import AdminDashboard from '@/components/AdminDashboard';
import ChangePasswordModal from '@/components/ChangePasswordModal';
import { getDraftKey, removeDraft } from '@/lib/checklistDraft';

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
  const [msg, setMsg] = useState<{t: 's' | 'e', text: string} | null>(null);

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

  // --- CEK SESSION & FETCH PROFIL DB ---
  useEffect(() => {
    const fetchUserProfile = async (userId: string) => {
      const { data, error } = await supabase.from('user_profiles').select('*').eq('id', userId).single();
      if (data && !error) {
        setCurrentUser({ id: data.id, name: data.full_name, role: data.role, allowedChecklists: data.allowed_checklists || [] });
      }
    };
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user) fetchUserProfile(session.user.id);

      // Dibuka dari link email Supabase (reset password / magic link)?
      const redirect = consumeAuthRedirect();
      if (redirect.error) setMsg({ t: 'e', text: 'Link login / reset password tidak valid atau sudah kedaluwarsa. Silakan minta link baru.' });
      if (session?.user && redirect.isRecovery) setPasswordModal('recovery');
      if (redirect.hasToken || redirect.error) clearAuthRedirectFromUrl();
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      if (event === 'PASSWORD_RECOVERY') setPasswordModal('recovery');
      if (session?.user) fetchUserProfile(session.user.id);
      else { setCurrentUser(null); setPasswordModal(null); }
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
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail, password: password.trim() });
    if (error) setMsg({ t: 'e', text: error.message.includes('Email') ? 'Username/Sandi tidak valid.' : error.message });
    setIsLoggingIn(false);
  };

  const handleLogout = async () => { await supabase.auth.signOut(); setView('selection'); };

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
    setIsSubmitting(true);
    const records: any[] = [];
    const targetTable = activeChecklist.id === 'cctv' ? 'logs' : 'logs_ac';
    
    formItems.filter(item => item.building === building).forEach(item => {
      activeChecklist.checkpoints.forEach(cp => {
        records.push({
          building, inspector_name: currentUser?.name, submission_date: date, daily_ticket: ticket,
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
  if (session && !currentUser) return <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC]"><Loader2 className="animate-spin mb-4 text-[#00005C]" size={48} /><h2 className="text-xl font-bold">Memuat Profil...</h2></div>;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans">
      <nav className="bg-[#00005C] text-white px-6 py-4 sticky top-0 z-50 shadow-2xl">
        <div className="max-w-7xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => setView('selection')}>
            <div className="bg-white p-1.5 rounded-xl"><Shield className="text-[#00005C]" size={24} strokeWidth={3} /></div>
            <span className="text-xl font-black tracking-tighter">SECURE<span className="text-blue-400">CHECK</span></span>
          </div>
          <div className="flex items-center gap-6">
            <div className="hidden md:flex flex-col text-right"><span className="text-[10px] font-black uppercase text-blue-400 tracking-widest">Logged In</span><span className="text-xs font-bold">{currentUser?.name}</span></div>
            <div className="h-8 w-[1px] bg-white/10 mx-2"></div>
            {currentUser?.role === 'admin' && (
              <button onClick={() => setView('admin')} className={`p-2 rounded-xl transition-all ${view === 'admin' ? 'bg-white text-[#00005C]' : 'hover:bg-white/10'}`}><LayoutDashboard size={20} /></button>
            )}
            <button onClick={() => setPasswordModal('change')} title="Ganti Password" aria-label="Ganti Password" className="p-2 hover:bg-white/10 rounded-xl transition-all"><KeyRound size={20} /></button>
            <button onClick={handleLogout} title="Logout" aria-label="Logout" className="p-2 hover:bg-rose-500/20 text-rose-300 rounded-xl transition-all"><LogOut size={20} /></button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto p-6 md:p-12">
        <div className="mb-8">
          {view === 'selection' && <div className="text-center md:text-left"><h1 className="text-4xl md:text-6xl font-black text-[#00005C] mb-4">Pilih Tugasan Hari Ini.</h1><p className="text-slate-500">Pilih jenis senarai semak berdasarkan akses anda.</p></div>}
          {view === 'form' && activeChecklist && (
            <div className="flex flex-col md:flex-row justify-between items-center gap-6">
              <div><button onClick={() => setView('selection')} className="text-[#00005C] font-bold flex items-center gap-2 mb-2"><ChevronRight size={16} className="rotate-180" /> Kembali</button><h1 className="text-4xl font-black text-[#00005C] uppercase">{activeChecklist.name}</h1></div>
            </div>
          )}
        </div>

        {msg && <div className={`mb-8 p-5 rounded-3xl flex items-center gap-4 border shadow-xl ${msg.t === 's' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}><div className={`p-2 rounded-full ${msg.t === 's' ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'}`}>{msg.t === 's' ? <Check size={20} /> : <X size={20} />}</div><span className="font-bold">{msg.text}</span></div>}

        {view === 'selection' && <SelectionScreen currentUser={currentUser} checklistTypes={checklistTypes} startChecklist={startChecklist} />}
        
        {view === 'form' && activeChecklist && (
          <ChecklistForm 
            activeChecklist={activeChecklist} currentUser={currentUser} 
            date={date} setDate={setDate} building={building} setBuilding={setBuilding} 
            ticket={ticket} setTicket={setTicket} assets={assets} 
            formItems={formItems} setFormItems={setFormItems} 
            handleStatusChange={handleStatusChange} isSubmitting={isSubmitting} 
            handleSubmit={handleSubmit} setView={setView} 
          />
        )}
        
        {view === 'admin' && <AdminDashboard currentUser={currentUser} checklistTypes={checklistTypes} />}
      </main>

      {passwordModal && session?.user?.email && (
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