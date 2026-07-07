'use client';
import React from 'react';
import { Shield, Lock, Loader2, X } from 'lucide-react';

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
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
      <div className="bg-white p-10 rounded-[2rem] shadow-2xl w-full max-w-md border border-slate-100">
        <div className="flex justify-center mb-6">
          <div className="bg-[#00005C] p-4 rounded-2xl text-white">
            <Shield size={40} strokeWidth={2} />
          </div>
        </div>
        <h1 className="text-3xl font-black text-center text-[#00005C] mb-2 tracking-tight">SECURE<span className="text-blue-500">CHECK</span></h1>
        <p className="text-center text-slate-500 font-medium mb-8">Data Center Operations Portal</p>
        
        {msg && (
          <div className="mb-6 p-4 bg-rose-50 text-rose-700 rounded-xl text-sm font-bold flex items-center gap-2 border border-rose-200">
            <X size={16} /> {msg.text}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-5">
          <input 
            type="text" 
            required 
            value={username} 
            onChange={e => setUsername(e.target.value)} 
            className="w-full bg-slate-50 border-none rounded-xl p-4 font-bold focus:ring-2 focus:ring-[#00005C]/10 outline-none" 
            placeholder="User Name" 
          />
          <input 
            type="password" 
            required 
            value={password} 
            onChange={e => setPassword(e.target.value)} 
            className="w-full bg-slate-50 border-none rounded-xl p-4 font-bold focus:ring-2 focus:ring-[#00005C]/10 outline-none" 
            placeholder="Password" 
          />
          <button 
            type="submit" 
            disabled={isLoggingIn} 
            className="w-full bg-[#00005C] text-white p-4 rounded-xl font-bold flex justify-center items-center gap-2 hover:bg-blue-950 disabled:opacity-50 transition-colors"
          >
            {isLoggingIn ? <Loader2 className="animate-spin" /> : <Lock size={20} />} 
            {isLoggingIn ? 'OTENTIKASI...' : 'Log In'}
          </button>
        </form>
      </div>
    </div>
  );
}