'use client';

import { useCallback, useRef, useState } from 'react';

// Header tabel yang tetap terlihat saat halaman digulir, walaupun tabelnya ada di dalam area gulir horizontal.
// position: sticky pada <thead> tidak berfungsi di dalam overflow-x-auto, jadi komponen merender salinan header
// (aria-hidden) di luar area gulir. Hook ini mengukur lebar kolom tabel asli, tinggi toolbar sticky di atasnya,
// dan menggeser salinan header mengikuti gulir horizontal tabel.
export interface StickyHeadLayout { widths: number[]; height: number; width: number; }

const sameLayout = (a: StickyHeadLayout, b: StickyHeadLayout) =>
  a.height === b.height && a.width === b.width && a.widths.length === b.widths.length && a.widths.every((w, i) => w === b.widths[i]);

export function useStickyTableHead(columnsKey: string) {
  const [toolbarHeight, setToolbarHeight] = useState(0);
  const [layout, setLayout] = useState<StickyHeadLayout | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headRef = useRef<HTMLTableElement | null>(null);

  // Toolbar sticky di atas tabel: tingginya bisa berubah (lebar layar, isi), jadi diukur terus.
  const toolbarRef = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const observer = new ResizeObserver(() => setToolbarHeight(el.getBoundingClientRect().height));
    observer.observe(el);
    return () => { observer.disconnect(); setToolbarHeight(0); };
  }, []);

  // Tabel asli: ukur ulang setiap kali tabel atau salah satu kolom header berubah ukuran.
  // columnsKey berubah (mis. pindah CCTV <-> Access) -> pasang ulang observer untuk kolom yang baru.
  const tableRef = useCallback((table: HTMLTableElement | null) => {
    if (!table) return;
    const cells = () => Array.from(table.tHead?.rows[0]?.cells ?? []);
    const measure = () => {
      const next: StickyHeadLayout = {
        widths: cells().map(cell => cell.getBoundingClientRect().width),
        height: table.tHead?.getBoundingClientRect().height ?? 0,
        width: table.getBoundingClientRect().width,
      };
      setLayout(prev => (prev && sameLayout(prev, next) ? prev : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    cells().forEach(cell => observer.observe(cell));
    return () => { observer.disconnect(); setLayout(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnsKey]);

  // Samakan posisi horizontal salinan header dengan gulir tabel.
  const syncScroll = useCallback(() => {
    const head = headRef.current, scroller = scrollRef.current;
    if (head && scroller) head.style.transform = `translateX(${-scroller.scrollLeft}px)`;
  }, []);

  const stickyHeadRef = useCallback((el: HTMLTableElement | null) => {
    headRef.current = el;
    syncScroll();
  }, [syncScroll]);

  return { toolbarRef, tableRef, scrollRef, stickyHeadRef, syncScroll, toolbarHeight, layout };
}
