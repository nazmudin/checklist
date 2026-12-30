'use client';
import React, { useState } from 'react';
import { Shield, Lock, Loader2, X, Eye, EyeOff, Check } from 'lucide-react';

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
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="bg-white p-7 sm:p-10 rounded-[2rem] shadow-2xl w-full max-w-md border border-slate-100">
        <div className="flex justify-center mb-6">
          <div className="bg-[#00005C] p-4 rounded-2xl text-white">
            <Shield size={40} strokeWidth={2} />
          </div>
        </div>
        <h1 className="text-3xl font-black text-center text-[#00005C] mb-2 tracking-tight">SECURE<span className="text-blue-500">CHECK</span></h1>
        <p className="text-center text-slate-500 font-medium mb-8">Checklist harian CCTV &amp; Access Control</p>
        
        {msg && (
          <div role="alert" className={`mb-6 p-4 rounded-xl text-sm font-bold flex items-start gap-2 border ${msg.t === 's' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>
            {msg.t === 's' ? <Check size={16} className="mt-0.5 shrink-0" /> : <X size={16} className="mt-0.5 shrink-0" />} <span>{msg.text}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label htmlFor="login-username" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Username</label>
            <input
              id="login-username"
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={e => setUsername(e.target.value)}
              className="w-full bg-slate-50 border border-slate-100 rounded-xl p-4 font-bold focus:ring-2 focus:ring-[#00005C]/20 focus:border-[#00005C]/30 outline-none"
              placeholder="User Name"
            />
          </div>
          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Password</label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-100 rounded-xl p-4 pr-12 font-bold focus:ring-2 focus:ring-[#00005C]/20 focus:border-[#00005C]/30 outline-none"
                placeholder="Password"
              />
              <button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <button 
            type="submit" 
            disabled={isLoggingIn} 
            className="w-full bg-[#00005C] text-white p-4 rounded-xl font-bold flex justify-center items-center gap-2 hover:bg-blue-950 disabled:opacity-50 transition-colors"
          >
            {isLoggingIn ? <Loader2 className="animate-spin" /> : <Lock size={20} />} 
            {isLoggingIn ? 'Memeriksa...' : 'Log In'}
          </button>
        </form>
        <p className="mt-6 text-center text-xs text-slate-400">Lupa password? Hubungi admin untuk reset.</p>
      </div>
    </div>
  );
}