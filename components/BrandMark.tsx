import React from 'react';

// Wordmark BDx Data Centers + nama aplikasi, mengikuti BDx design system (navy di latar terang).
export default function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5 sm:gap-3 min-w-0">
      <span className="flex flex-col leading-none text-bdx-navy shrink-0">
        <span className="text-[22px] font-semibold tracking-tight">BDx</span>
        <span className="font-mono text-[6.5px] font-medium tracking-[0.2em] mt-0.5">DATA CENTERS</span>
      </span>
      <span className="h-7 w-px bg-line shrink-0" aria-hidden="true" />
      <span className={`font-semibold text-ink leading-tight ${compact ? 'text-sm' : 'text-[13px] sm:text-base'}`}>General<br className="sm:hidden" /> Inspections</span>
    </span>
  );
}
