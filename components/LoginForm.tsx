'use client';
import React, { useState } from 'react';
import { Lock, Loader2, X, Eye, EyeOff, Check } from 'lucide-react';
import BrandMark from '@/components/BrandMark';

// Ini "Kabel Penghubung" (Props) biar file ini bisa ngobrol sama page.tsx
interface LoginFormProps {
  username: string;
  setUsername: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  isLoggingIn: boolean;
  msg: { t: 's' | 'e'; text: string } | null;
  handleLogin: (e: React.FormEvent) => void;
}

export default function LoginForm({
  username,
  setUsername,
  password,
  setPassword,
  isLoggingIn,
  msg,
  handleLogin,
}: LoginFormProps) {
  const [showPassword, setShowPassword] = useState(false);
  return (
    <div className="min-h-screen bg-canvas p-3 sm:p-4 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-3">
      {/* Panel gelap (gradasi hitam ke navy BDx) — hanya di layar lebar. */}
      <aside className="hidden lg:flex flex-col justify-between rounded-lg bg-gradient-to-b from-black from-60% to-bdx-navy p-10 text-white">
        <span className="flex flex-col leading-none">
          <span className="text-[28px] font-semibold tracking-tight">BDx</span>
          <span className="font-mono text-[8px] font-medium tracking-[0.2em] mt-1">DATA CENTERS</span>
        </span>
        <div>
          <span className="inline-block bg-bdx-lime px-1.5 py-0.5 font-mono text-[11px] font-medium text-black">General Inspections</span>
          <h2 className="mt-5 max-w-md text-[40px] font-semibold leading-[1.05] tracking-tight">Semua checklist inspeksi harian dalam satu tempat.</h2>
          <p className="mt-4 max-w-md text-grey-2">Isi checklist per gedung, catat finding secara otomatis, dan cetak laporan bulanan ke PDF.</p>
          <div className="mt-10 grid max-w-md grid-cols-3 gap-4 border-t border-grey-5 pt-5 font-mono text-[11px] uppercase tracking-wider text-grey-2">
            <span><span className="block text-lg font-semibold normal-case tracking-normal text-white font-sans">Per gedung</span>Inspeksi harian</span>
            <span><span className="block text-lg font-semibold normal-case tracking-normal text-white font-sans">Otomatis</span>Finding form</span>
            <span><span className="block text-lg font-semibold normal-case tracking-normal text-white font-sans">PDF</span>Laporan bulanan</span>
          </div>
        </div>
        <span className="font-mono text-[11px] text-grey-3">Private &amp; Confidential</span>
      </aside>

      <div className="flex min-h-[calc(100vh-1.5rem)] items-center justify-center lg:min-h-0">
      <div className="bg-white p-7 sm:p-10 rounded-lg w-full max-w-md border border-line">
        <div className="mb-8 lg:hidden"><BrandMark /></div>
        <p className="font-mono text-xs font-medium uppercase tracking-wider text-bdx-blue mb-2">Masuk</p>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-ink mb-1.5">Selamat datang kembali</h1>
        <p className="text-sm text-text2 mb-8">Masuk dengan akun yang diberikan admin.</p>
        
        {msg && (
          <div role="alert" className={`mb-6 p-4 rounded-md text-sm font-medium flex items-start gap-2 border ${msg.t === 's' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>
            {msg.t === 's' ? <Check size={16} className="mt-0.5 shrink-0" /> : <X size={16} className="mt-0.5 shrink-0" />} <span>{msg.text}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label htmlFor="login-username" className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-text2 font-mono">Username</label>
            <input
              id="login-username"
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={e => setUsername(e.target.value)}
              className="w-full bg-white border border-line-strong rounded-md px-4 py-3.5 text-ink focus:ring-2 focus:ring-bdx-blue/20 focus:border-bdx-blue outline-none"
              placeholder="User Name"
            />
          </div>
          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-text2 font-mono">Password</label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full bg-white border border-line-strong rounded-md px-4 py-3.5 pr-12 text-ink focus:ring-2 focus:ring-bdx-blue/20 focus:border-bdx-blue outline-none"
                placeholder="Password"
              />
              <button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-meta hover:bg-grey-1 hover:text-grey-4">
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <button 
            type="submit" 
            disabled={isLoggingIn} 
            className="w-full bg-bdx-blue text-white px-4 py-3.5 rounded-md font-medium flex justify-center items-center gap-2 hover:bg-bdx-blue-hover disabled:opacity-50 transition-colors"
          >
            {isLoggingIn ? <Loader2 className="animate-spin" /> : <Lock size={20} />} 
            {isLoggingIn ? 'Memeriksa...' : 'Log In'}
          </button>
        </form>
        <p className="mt-6 text-xs text-meta">Lupa password? Hubungi admin untuk reset.</p>
      </div>
      </div>
    </div>
  );
}