'use client';

import React from 'react';
import { Cctv, DoorOpen, ChevronRight } from 'lucide-react';

// --- DEFINISI TIPE (Biar TypeScript nggak ngamuk) ---
interface ChecklistType {
  id: string;
  name: string;
  description: string;
  checkpoints: string[];
}

interface AppUser {
  id: string;
  name: string;
  role: 'admin' | 'staff';
  allowedChecklists: string[];
}

interface SelectionScreenProps {
  currentUser: AppUser | null;
  checklistTypes: ChecklistType[];
  startChecklist: (type: ChecklistType) => void;
}

// --- KOMPONEN UTAMA ---
export default function SelectionScreen({
  currentUser,
  checklistTypes,
  startChecklist,
}: SelectionScreenProps) {
  const availableTypes = checklistTypes.filter(t => currentUser?.allowedChecklists?.includes(t.id));
  if (availableTypes.length === 0) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-slate-200 bg-white p-10 text-center text-slate-500 font-bold">
        Akun Anda belum punya akses checklist. Hubungi admin untuk diberi akses CCTV atau Access Control.
      </div>
    );
  }

  return (
    <div className="animate-in fade-in duration-500">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {availableTypes.map(type => (
            <button
              key={type.id}
              onClick={() => startChecklist(type)}
              className="bg-white p-6 sm:p-8 rounded-3xl border-2 border-slate-100 hover:border-[#00005C] hover:shadow-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 transition-all text-left group"
            >
              <div className="flex justify-between items-start mb-4">
                <div className="p-4 bg-slate-50 rounded-2xl group-hover:bg-[#00005C] group-hover:text-white transition-colors">
                  {type.id === 'cctv' ? <Cctv size={32} /> : <DoorOpen size={32} />}
                </div>
                <ChevronRight className="text-slate-300 group-hover:text-[#00005C]" />
              </div>
              <h3 className="text-2xl font-black text-[#00005C] mb-2">{type.name}</h3>
              <p className="text-slate-500 font-medium">{type.description}</p>
              <p className="mt-4 inline-flex rounded-lg bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-500">{type.checkpoints.length} checkpoint per aset</p>
            </button>
          ))}
      </div>
    </div>
  );
}