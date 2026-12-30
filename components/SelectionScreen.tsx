'use client';

import React from 'react';
import { Cctv, DoorOpen, ChevronRight, ClipboardCheck } from 'lucide-react';

// Ikon per jenis checklist; jenis baru otomatis memakai ikon clipboard.
const TYPE_ICONS: Record<string, typeof Cctv> = { cctv: Cctv, access: DoorOpen };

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
      <div className="rounded-lg border border-dashed border-line-strong bg-white p-8 text-text2">
        Akun Anda belum punya akses checklist. Hubungi admin untuk diberi akses checklist.
      </div>
    );
  }

  return (
    <div className="animate-in fade-in duration-500">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {availableTypes.map((type, index) => (
          <button
            key={type.id}
            onClick={() => startChecklist(type)}
            className="group relative flex min-h-[220px] flex-col bg-white p-5 sm:p-6 rounded-lg border border-line hover:border-bdx-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bdx-blue/40 transition-colors text-left"
          >
            <div className="flex items-start justify-between gap-4">
              <span className="font-mono text-xs font-medium text-white bg-bdx-blue px-1.5 py-0.5 rounded-[3px]">{String(index + 1).padStart(2, '0')}</span>
              <span className="font-mono text-[11px] uppercase tracking-wider text-meta">{type.checkpoints.length} checkpoint / aset</span>
            </div>
            <h3 className="mt-6 text-2xl font-semibold tracking-tight text-ink">{type.name}</h3>
            <p className="mt-1.5 text-sm text-text2">{type.description}</p>
            <div className="mt-auto flex items-end justify-between pt-8">
              <span className="flex items-center gap-1.5 text-sm font-medium text-bdx-blue">Mulai checklist <ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5" /></span>
              {(() => { const Icon = TYPE_ICONS[type.id] || ClipboardCheck; return <Icon size={30} strokeWidth={1.25} className="text-grey-4" />; })()}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}