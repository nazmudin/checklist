'use client';

import React from 'react';
import { Shield, Database, ChevronRight } from 'lucide-react';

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
  return (
    <div className="animate-in fade-in duration-500">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {checklistTypes
          .filter(t => currentUser?.allowedChecklists?.includes(t.id))
          .map(type => (
            <button
              key={type.id}
              onClick={() => startChecklist(type)}
              className="bg-white p-8 rounded-3xl border-2 border-slate-100 hover:border-[#00005C] hover:shadow-2xl transition-all text-left group"
            >
              <div className="flex justify-between items-start mb-4">
                <div className="p-4 bg-slate-50 rounded-2xl group-hover:bg-[#00005C] group-hover:text-white transition-colors">
                  {type.id === 'cctv' ? <Database size={32} /> : <Shield size={32} />}
                </div>
                <ChevronRight className="text-slate-300 group-hover:text-[#00005C]" />
              </div>
              <h3 className="text-2xl font-black text-[#00005C] mb-2">{type.name}</h3>
              <p className="text-slate-500 font-medium">{type.description}</p>
            </button>
          ))}
      </div>
    </div>
  );
}