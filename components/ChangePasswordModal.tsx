'use client';

import React, { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { KeyRound, Eye, EyeOff, Loader2, X } from 'lucide-react';

const MIN_PASSWORD_LENGTH = 6;

interface ChangePasswordModalProps {
  // 'change'  : user yang sedang login mengganti password sendiri (wajib isi password lama)
  // 'recovery': user masuk lewat link "reset password" dari email, langsung atur password baru
  mode: 'change' | 'recovery';
  email: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export default function ChangePasswordModal({ mode, email, onClose, onSuccess }: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const isRecovery = mode === 'recovery';
  const isMismatch = confirmPassword !== '' && confirmPassword !== newPassword;
  const inputType = showPasswords ? 'text' : 'password';

  const handleClose = () => { if (!isSaving) onClose(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < MIN_PASSWORD_LENGTH) { setError(`Password baru minimal ${MIN_PASSWORD_LENGTH} karakter.`); return; }
    if (newPassword !== confirmPassword) { setError('Konfirmasi password baru tidak sama.'); return; }
    if (!isRecovery && newPassword === currentPassword) { setError('Password baru harus berbeda dari password saat ini.'); return; }

    setIsSaving(true);
    try {
      if (!isRecovery) {
        // Pastikan yang mengganti benar-benar pemilik akun (bukan orang lain di perangkat yang masih login)
        const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: currentPassword });
        if (verifyError) { setError('Password saat ini salah.'); return; }
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) { setError(updateError.message); return; }
      onSuccess('Password berhasil diganti. Gunakan password baru saat login berikutnya.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const fieldClass = 'w-full mt-1 bg-slate-50 rounded-xl p-3 font-bold outline-none border border-slate-100 focus:border-[#00005C]';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={handleClose}>
      <div className="bg-white rounded-3xl p-8 w-full max-w-md shadow-2xl relative text-slate-900" onClick={e => e.stopPropagation()}>
        <button type="button" onClick={handleClose} aria-label="Tutup" className="absolute right-6 top-6 text-slate-400 hover:text-rose-500"><X size={24} /></button>
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2.5 rounded-xl bg-blue-50 text-[#00005C]"><KeyRound size={22} /></div>
          <h3 className="text-2xl font-black text-[#00005C]">{isRecovery ? 'Atur Password Baru' : 'Ganti Password'}</h3>
        </div>
        <p className="text-sm font-bold text-slate-500 mb-6">
          {isRecovery
            ? 'Anda masuk lewat link reset password. Buat password baru untuk akun ini.'
            : 'Masukkan password saat ini, lalu password baru Anda.'}
        </p>

        {error && <div className="mb-4 p-3 bg-rose-50 text-rose-700 rounded-xl text-sm font-bold border border-rose-200">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isRecovery && (
            <div>
              <label className="text-xs font-bold text-slate-500 uppercase">Password Saat Ini</label>
              <input type={inputType} required autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className={fieldClass} />
            </div>
          )}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-500 uppercase">Password Baru</label>
              <button type="button" onClick={() => setShowPasswords(v => !v)} className="text-xs font-bold text-blue-600 hover:underline flex items-center gap-1">
                {showPasswords ? <><EyeOff size={14} /> Sembunyikan</> : <><Eye size={14} /> Tampilkan</>}
              </button>
            </div>
            <input type={inputType} required minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password" placeholder={`Minimal ${MIN_PASSWORD_LENGTH} karakter`} value={newPassword} onChange={e => setNewPassword(e.target.value)} className={fieldClass} />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase">Ulangi Password Baru</label>
            <input type={inputType} required autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className={`${fieldClass} ${isMismatch ? '!border-rose-300' : ''}`} />
            {isMismatch && <p className="mt-1 text-xs font-bold text-rose-600">Password tidak sama.</p>}
          </div>
          <button type="submit" disabled={isSaving} className="w-full bg-[#00005C] text-white p-4 rounded-xl font-bold flex justify-center items-center gap-2 mt-6 disabled:opacity-50">
            {isSaving ? <Loader2 className="animate-spin" /> : <><KeyRound size={18} /> SIMPAN PASSWORD BARU</>}
          </button>
          {isRecovery && (
            <button type="button" onClick={handleClose} disabled={isSaving} className="w-full text-sm font-bold text-slate-400 hover:text-slate-600">Nanti saja</button>
          )}
        </form>
      </div>
    </div>
  );
}
