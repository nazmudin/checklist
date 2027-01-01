'use client';

import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { Check, X, Loader2, ClipboardCheck, Info, Search, CheckCheck, ArrowDownToLine, Eraser, Save, CornerDownRight } from 'lucide-react';
import type { ChecklistType, AppUser, ChecklistItem } from '@/app/page';
import { getDraftKey, itemHasContent, pruneOldDrafts, readDraft, removeDraft, writeDraft, type DraftItemState } from '@/lib/checklistDraft';
import MonthlyCoverage from '@/components/MonthlyCoverage';
import { fetchSubmissionSummary } from '@/lib/submissionSummary';
import { fetchInspectorNames, type InspectorList } from '@/lib/inspectors';
import { useStickyTableHead } from '@/lib/useStickyTableHead';

type CheckStatus = 'OK' | 'Issue';

interface AssetRow { building: string; }

interface Submission { building: string; inspector_name: string; daily_ticket: string; submission_date: string; }

interface PendingLog {
  asset_code: string;
  asset_name: string;
  checkpoint: string;
  status: string;
  notes: string | null;
  daily_ticket: string;
  submission_date: string;
  ticket_number: string | null;
}

interface PendingIssue {
  asset_code: string;
  asset_name: string;
  submission_date: string;
  daily_ticket: string;
  ticket_number: string;
  notes: string;
  bad_checkpoints: string[];
  details: Record<string, { ticket_number: string; notes: string }>;
}

interface ChecklistFormProps {
  activeChecklist: ChecklistType | null;
  currentUser: AppUser | null;
  date: string;
  setDate: (val: string) => void;
  building: string;
  setBuilding: (val: string) => void;
  ticket: string;
  setTicket: (val: string) => void;
  assets: AssetRow[];
  formItems: ChecklistItem[];
  setFormItems: React.Dispatch<React.SetStateAction<ChecklistItem[]>>;
  handleStatusChange: (code: string, checkpoint: string, status: CheckStatus) => void;
  isSubmitting: boolean;
  handleSubmit: (e: React.FormEvent) => void;
  setView: (v: 'selection' | 'form' | 'admin') => void;
  inspectorName: string; // nama yang dipilih di dropdown (akun petugas)
  setInspectorName: (val: string) => void;
}

const PENDING_PREVIEW_LIMIT = 10;
// Posisi toolbar sticky dari atas layar di tablet & desktop (sama dengan sm:top-[72px] pada toolbar).
const STICKY_TOOLBAR_TOP = 72;
const isFilled = (value: CheckStatus | null | undefined) => value === 'OK' || value === 'Issue';
const emptyEntries = (item: ChecklistItem): ChecklistItem => ({ ...item, status: {}, notes: {}, tickets: {}, masterTicket: '', masterNote: '' });

export default function ChecklistForm({
  activeChecklist, currentUser, date, setDate, building, setBuilding, ticket, setTicket,
  assets, formItems, setFormItems, handleStatusChange, isSubmitting, handleSubmit, inspectorName, setInspectorName
}: ChecklistFormProps) {
  // Akun petugas dipakai banyak orang: Inspector Name WAJIB dipilih dari daftar yang dikelola admin,
  // dan tidak pernah memakai nama akun. Daftar gagal dimuat / kosong -> submit ditahan dengan pesan + "Coba lagi".
  const isStaff = currentUser?.role !== 'admin';
  const [inspectorList, setInspectorList] = useState<InspectorList | null>(null);
  const [inspectorReload, setInspectorReload] = useState(0);
  useEffect(() => {
    if (!isStaff) return;
    let ignore = false;
    fetchInspectorNames().then(result => { if (!ignore) setInspectorList(result); });
    return () => { ignore = true; };
  }, [isStaff, inspectorReload]);
  const retryInspectors = () => { setInspectorList(null); setInspectorReload(n => n + 1); };
  const inspectorOptions = inspectorList?.status === 'ready' ? inspectorList.names.map(n => n.name) : [];
  const useInspectorDropdown = isStaff && inspectorOptions.length > 0;
  const isLoadingInspectors = isStaff && inspectorList === null;
  const inspectorUnavailable = isStaff && inspectorList !== null && !useInspectorDropdown;
  const inspectorUnavailableText = inspectorList?.status === 'error'
    ? 'Daftar nama inspector gagal dimuat. Periksa koneksi, lalu coba lagi.'
    : inspectorList?.status === 'missing'
      ? 'Daftar nama inspector belum disiapkan. Hubungi admin.'
      : 'Belum ada nama inspector. Minta admin menambahkan nama di Panel Admin, menu Pengguna.';
  const inspectorMissing = useInspectorDropdown && !inspectorName;
  const inspectorBlocksSubmit = inspectorMissing || isLoadingInspectors || inspectorUnavailable;
  // Nama yang sudah dipilih tapi kemudian dihapus admin tetap ditampilkan supaya pilihan tidak hilang diam-diam.
  const inspectorChoices = inspectorName && useInspectorDropdown && !inspectorOptions.includes(inspectorName) ? [inspectorName, ...inspectorOptions] : inspectorOptions;

  const [todaySubmissions, setTodaySubmissions] = useState<Submission[]>([]);
  // Pending issue disimpan bersama nama gedungnya supaya data gedung lama tidak sempat tampil saat ganti gedung.
  const [pendingState, setPendingState] = useState<{ building: string; issues: PendingIssue[] } | null>(null);
  const [showAllPending, setShowAllPending] = useState(false);
  const [search, setSearch] = useState('');
  const [highlightCode, setHighlightCode] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<{ building: string; savedAt: number; count: number } | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const cardRefs = useRef(new Map<string, HTMLLIElement>());

  const checkpoints = activeChecklist?.checkpoints ?? [];

  // Header tabel sticky di tablet & desktop (lihat lib/useStickyTableHead.ts).
  const {
    toolbarRef: stickyToolbarRef, tableRef: stickyTableRef, scrollRef: tableScrollRef,
    stickyHeadRef, syncScroll: syncStickyHead, toolbarHeight: stickyToolbarHeight, layout: headLayout,
  } = useStickyTableHead(checkpoints.join('|'));
  const submittedBuildings = todaySubmissions.map(sub => sub.building);
  const isSelectedBuildingSubmitted = Boolean(building) && submittedBuildings.includes(building);

  useEffect(() => { pruneOldDrafts(); }, []);

  // 1. Submissions pada tanggal terpilih (tidak perlu menunggu gedung dipilih, supaya dropdown langsung menandai gedung yang sudah submit)
  useEffect(() => {
    if (!activeChecklist) return;
    let ignore = false;
    const targetTable = activeChecklist.id === 'cctv' ? 'logs' : 'logs_ac';

    // Ringkasan per gedung (bukan semua baris aset x checkpoint) supaya cepat dan tidak terpotong di 1000 baris.
    fetchSubmissionSummary(targetTable, date, date)
      .then(summary => {
        if (ignore) return;
        const rows = summary as Submission[];
        const uniqueSubs = Array.from(new Set(rows.map(d => d.building)))
          .map(b => rows.find(d => d.building === b))
          .filter((row): row is Submission => Boolean(row));
        setTodaySubmissions(uniqueSubs);
      })
      .catch(() => { /* biarkan daftar sebelumnya */ });

    return () => { ignore = true; };
  }, [date, activeChecklist, isSubmitting]);

  // 2. PENDING ISSUES (LOGIKA ANTI-ZOMBIE & GROUPING)
  useEffect(() => {
    if (!activeChecklist || !building) return;
    let ignore = false;
    const targetTable = activeChecklist.id === 'cctv' ? 'logs' : 'logs_ac';

    const fetchPendingIssues = async () => {
      const { data: recentLogs } = await supabase
        .from(targetTable)
        .select('asset_code, asset_name, checkpoint, status, notes, daily_ticket, submission_date, ticket_number')
        .eq('building', building)
        .order('id', { ascending: false })
        .limit(300);

      if (ignore || !recentLogs) return;

      const latestStatusMap = new Map<string, PendingLog>();
      (recentLogs as PendingLog[]).forEach(log => {
        const uniqueKey = `${log.asset_code}-${log.checkpoint}`;
        if (!latestStatusMap.has(uniqueKey)) latestStatusMap.set(uniqueKey, log);
      });

      const groupedIssuesMap = new Map<string, PendingIssue>();
      Array.from(latestStatusMap.values())
        .filter(log => log.status === 'Issue')
        .forEach(log => {
          const detail = { ticket_number: log.ticket_number || '', notes: log.notes || '' };
          const existing = groupedIssuesMap.get(log.asset_code);
          if (existing) {
            existing.bad_checkpoints.push(log.checkpoint);
            existing.details[log.checkpoint] = detail;
          } else {
            groupedIssuesMap.set(log.asset_code, {
              asset_code: log.asset_code,
              asset_name: log.asset_name,
              submission_date: log.submission_date,
              daily_ticket: log.daily_ticket,
              ticket_number: detail.ticket_number,
              notes: detail.notes,
              bad_checkpoints: [log.checkpoint],
              details: { [log.checkpoint]: detail },
            });
          }
        });

      setPendingState({ building, issues: Array.from(groupedIssuesMap.values()) });
    };

    fetchPendingIssues();
    return () => { ignore = true; };
  }, [activeChecklist, building, isSubmitting]);

  // 3. AUTO-SAVE DRAFT ke perangkat setiap kali isian berubah
  useEffect(() => {
    if (!activeChecklist || !currentUser || !building || isSelectedBuildingSubmitted) return;
    const key = getDraftKey(currentUser.id, activeChecklist.id, date, building);
    const items: Record<string, DraftItemState> = {};
    formItems.forEach(item => {
      if (item.building !== building || !itemHasContent(item)) return;
      items[item.assetCode] = { status: item.status, notes: item.notes, tickets: item.tickets, masterTicket: item.masterTicket, masterNote: item.masterNote };
    });
    if (Object.keys(items).length === 0) { removeDraft(key); return; }
    writeDraft(key, { savedAt: Date.now(), ticket, items });
  }, [formItems, building, date, ticket, currentUser, activeChecklist, isSelectedBuildingSubmitted]);

  if (!activeChecklist) return null;

  const filteredItems = formItems.filter(item => item.building === building);
  const isItemComplete = (item: ChecklistItem) => checkpoints.every(cp => isFilled(item.status[cp]));

  // PROGRESS
  const totalCheckpointSlots = filteredItems.length * checkpoints.length;
  const filledCheckpointSlots = filteredItems.reduce((sum, item) => sum + checkpoints.filter(cp => isFilled(item.status[cp])).length, 0);
  const remainingCheckpointCount = totalCheckpointSlots - filledCheckpointSlots;
  const completeAssetCount = filteredItems.filter(isItemComplete).length;
  const issueAssetCount = filteredItems.filter(item => checkpoints.some(cp => item.status[cp] === 'Issue')).length;
  const progressPercent = totalCheckpointSlots > 0 ? Math.round((filledCheckpointSlots / totalCheckpointSlots) * 100) : 0;
  const hasAnyEntry = filteredItems.some(itemHasContent);

  // LOGIKA VALIDASI KETAT
  const isAllChecked = filteredItems.length > 0 && completeAssetCount === filteredItems.length;

  const availableBuildings = [...new Set(assets.map(a => a.building))];
  const isAllBuildingsSubmitted = availableBuildings.length > 0 && availableBuildings.every(b => submittedBuildings.includes(b));

  const searchQuery = search.trim().toLowerCase();
  const visibleItems = searchQuery
    ? filteredItems.filter(item => item.assetCode.toLowerCase().includes(searchQuery) || (item.assetName || '').toLowerCase().includes(searchQuery))
    : filteredItems;

  const pendingIssues = pendingState && pendingState.building === building ? pendingState.issues : [];
  const visiblePendingIssues = showAllPending ? pendingIssues : pendingIssues.slice(0, PENDING_PREVIEW_LIMIT);
  const recentDailyTickets = Array.from(new Set(todaySubmissions.map(sub => sub.daily_ticket).filter(Boolean))).slice(0, 3);
  const activeDraftNotice = draftNotice && draftNotice.building === building ? draftNotice : null;

  // --- HELPERS ---
  const updateItem = (code: string, updater: (item: ChecklistItem) => ChecklistItem) => {
    setFormItems(prev => prev.map(item => (item.assetCode === code && item.building === building ? updater(item) : item)));
  };

  const setRowStatus = (code: string, status: CheckStatus) => {
    updateItem(code, item => ({ ...item, status: { ...item.status, ...Object.fromEntries(checkpoints.map(cp => [cp, status])) } }));
  };

  const fillRemainingOk = () => {
    if (remainingCheckpointCount === 0) return;
    const confirmed = window.confirm(
      `Tandai ${remainingCheckpointCount} checkpoint yang belum diisi di ${building} sebagai OK?\n\nCheckpoint yang sudah diisi (✓ / X) tidak akan diubah.`
    );
    if (!confirmed) return;
    setFormItems(prev => prev.map(item => {
      if (item.building !== building) return item;
      const status = { ...item.status };
      checkpoints.forEach(cp => { if (!isFilled(status[cp])) status[cp] = 'OK'; });
      return { ...item, status };
    }));
  };

  const clearBuildingEntries = (confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setFormItems(prev => prev.map(item => (item.building === building ? emptyEntries(item) : item)));
    if (currentUser) removeDraft(getDraftKey(currentUser.id, activeChecklist.id, date, building));
    setDraftNotice(null);
  };

  const scrollToAsset = (code: string) => {
    const hiddenBySearch = Boolean(searchQuery) && !visibleItems.some(item => item.assetCode === code);
    if (hiddenBySearch) setSearch('');
    setHighlightCode(code);
    window.setTimeout(() => {
      // Tabel (desktop) dan kartu (HP) dirender bersamaan; gulir ke yang sedang tampil.
      const row = rowRefs.current.get(code);
      const card = cardRefs.current.get(code);
      if (row && row.offsetParent !== null) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, hiddenBySearch ? 60 : 0);
    window.setTimeout(() => setHighlightCode(current => (current === code ? null : current)), 2200);
  };

  const jumpToFirstIncomplete = () => {
    const target = filteredItems.find(item => !isItemComplete(item));
    if (target) scrollToAsset(target.assetCode);
  };

  const handleBuildingChange = (nextBuilding: string) => {
    setBuilding(nextBuilding);
    setSearch('');
    setShowAllPending(false);
    if (!nextBuilding || !currentUser) return;

    // Pulihkan draft hanya kalau isian gedung itu masih kosong di memori (mis. setelah refresh / keluar form).
    const alreadyHasEntries = formItems.some(item => item.building === nextBuilding && itemHasContent(item));
    if (alreadyHasEntries) return;
    const draft = readDraft(getDraftKey(currentUser.id, activeChecklist.id, date, nextBuilding));
    if (!draft) return;

    setFormItems(prev => prev.map(item => {
      const saved = item.building === nextBuilding ? draft.items[item.assetCode] : undefined;
      if (!saved) return item;
      return {
        ...item,
        status: saved.status || {},
        notes: saved.notes || {},
        tickets: saved.tickets || {},
        masterTicket: saved.masterTicket || '',
        masterNote: saved.masterNote || '',
      };
    }));
    if (!ticket.trim() && draft.ticket) setTicket(draft.ticket);
    setDraftNotice({ building: nextBuilding, savedAt: draft.savedAt, count: Object.keys(draft.items).length });
  };

  // Isi form dari pending issue: status Issue + tiket & catatan terakhir.
  // override=false hanya mengisi checkpoint yang masih kosong (tidak menimpa pilihan inspector).
  const applyPendingIssue = (item: ChecklistItem, issue: PendingIssue, override: boolean): ChecklistItem => {
    const status = { ...item.status };
    const tickets = { ...item.tickets };
    const notes = { ...item.notes };
    let changed = false;

    issue.bad_checkpoints.forEach(cp => {
      if (!checkpoints.includes(cp)) return;
      if (!override && isFilled(status[cp])) return;
      if (status[cp] !== 'Issue') { status[cp] = 'Issue'; changed = true; }
      const detail = issue.details[cp];
      if (detail?.ticket_number && !tickets[cp]?.trim()) { tickets[cp] = detail.ticket_number; changed = true; }
      if (detail?.notes && !notes[cp]?.trim()) { notes[cp] = detail.notes; changed = true; }
    });

    if (!changed) return item;
    const next: ChecklistItem = { ...item, status, tickets, notes };
    if (activeChecklist.id === 'cctv' && checkpoints.every(cp => status[cp] === 'Issue')) {
      if (!next.masterTicket?.trim()) next.masterTicket = tickets[checkpoints[0]] || '';
      if (!next.masterNote?.trim()) next.masterNote = notes[checkpoints[0]] || '';
    }
    return next;
  };

  const getPendingIssueState = (issue: PendingIssue): 'missing' | 'applied' | 'open' => {
    const item = filteredItems.find(i => i.assetCode === issue.asset_code);
    if (!item) return 'missing';
    const relevant = issue.bad_checkpoints.filter(cp => checkpoints.includes(cp));
    if (relevant.length === 0) return 'missing';
    return relevant.every(cp => item.status[cp] === 'Issue') ? 'applied' : 'open';
  };

  const applyablePendingCount = pendingIssues.filter(issue => {
    const item = filteredItems.find(i => i.assetCode === issue.asset_code);
    if (!item) return false;
    return issue.bad_checkpoints.some(cp => checkpoints.includes(cp) && !isFilled(item.status[cp]));
  }).length;

  const applyAllPendingIssues = () => {
    const issueByCode = new Map(pendingIssues.map(issue => [issue.asset_code, issue]));
    setFormItems(prev => prev.map(item => {
      const issue = item.building === building ? issueByCode.get(item.assetCode) : undefined;
      return issue ? applyPendingIssue(item, issue, false) : item;
    }));
  };

  const formatDraftTime = (timestamp: number) =>
    new Date(timestamp).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  // --- Potongan UI yang dipakai tabel (desktop) dan kartu (HP) ---
  const renderStatusToggle = (item: ChecklistItem, cp: string, stretch = false) => (
    <div className="flex gap-2 bg-canvas p-1 rounded-lg border border-line">
      <button type="button" onClick={() => handleStatusChange(item.assetCode, cp, 'OK')} aria-label={`${item.assetCode} ${cp}: OK`} aria-pressed={item.status[cp] === 'OK'} className={`${stretch ? 'flex-1' : 'w-10'} h-10 rounded-md flex items-center justify-center transition-all ${item.status[cp] === 'OK' ? 'bg-emerald-500 text-white  scale-105' : 'bg-white text-grey-2 hover:bg-grey-1'}`}><Check size={18} strokeWidth={3} /></button>
      <button type="button" onClick={() => handleStatusChange(item.assetCode, cp, 'Issue')} aria-label={`${item.assetCode} ${cp}: Issue`} aria-pressed={item.status[cp] === 'Issue'} className={`${stretch ? 'flex-1' : 'w-10'} h-10 rounded-md flex items-center justify-center transition-all ${item.status[cp] === 'Issue' ? 'bg-rose-500 text-white  scale-105' : 'bg-white text-grey-2 hover:bg-grey-1'}`}><X size={18} strokeWidth={3} /></button>
    </div>
  );

  const renderIssueInputs = (item: ChecklistItem, cp: string, variant: 'table' | 'card' = 'table') => (
    <div className={`w-full ${variant === 'table' ? 'min-w-[150px]' : 'min-w-0'} space-y-2 animate-in zoom-in-95`}>
      <input
        type="text"
        placeholder="Ticket..."
        className="w-full text-[10px] bg-rose-50 border border-rose-200 rounded-md p-2 focus:ring-0 font-medium text-rose-700"
        value={item.tickets?.[cp] || ''}
        onChange={e => {
          const val = e.target.value;
          updateItem(item.assetCode, it => ({ ...it, tickets: { ...it.tickets, [cp]: val } }));
        }}
      />
      <textarea
        placeholder="Note..."
        className="w-full text-[10px] bg-rose-50 border border-rose-200 rounded-md p-2 focus:ring-0 font-medium h-12 text-rose-700"
        value={item.notes?.[cp] || ''}
        onChange={e => {
          const val = e.target.value;
          updateItem(item.assetCode, it => ({ ...it, notes: { ...it.notes, [cp]: val } }));
        }}
      />
    </div>
  );

  const renderTotalFailureInputs = (item: ChecklistItem) => (
    <div className="flex flex-col lg:flex-row items-center gap-6 animate-in fade-in zoom-in-95 duration-300">
      <div className="bg-rose-600 text-white px-5 py-3.5 rounded-md font-semibold flex items-center gap-2 shrink-0">
        <Info size={20} /> CAMERA OFF
      </div>
      <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-2 gap-4">
        <input
          type="text"
          placeholder="Input 1 Incident Ticket untuk semua checkpoint..."
          className="w-full text-xs bg-white border border-rose-200 rounded-md p-3.5 focus:ring-2 focus:ring-rose-500/30 font-medium text-rose-700 placeholder-rose-300 outline-none"
          value={item.masterTicket || ''}
          onChange={e => {
            const val = e.target.value;
            // Otomatis sebar teks ke seluruh checkpoint
            updateItem(item.assetCode, it => ({
              ...it,
              masterTicket: val,
              tickets: { ...it.tickets, ...Object.fromEntries(checkpoints.map(c => [c, val])) },
            }));
          }}
        />
        <textarea
          placeholder="Input 1 Notes/Catatan untuk semua checkpoint..."
          className="w-full text-xs bg-white border border-rose-200 rounded-md p-3.5 focus:ring-2 focus:ring-rose-500/30 font-medium h-12 text-rose-700 placeholder-rose-300 outline-none"
          value={item.masterNote || ''}
          onChange={e => {
            const val = e.target.value;
            // Otomatis sebar teks ke seluruh checkpoint
            updateItem(item.assetCode, it => ({
              ...it,
              masterNote: val,
              notes: { ...it.notes, ...Object.fromEntries(checkpoints.map(c => [c, val])) },
            }));
          }}
        />
      </div>
    </div>
  );

  const renderRowStatusButtons = (item: ChecklistItem, size: 'table' | 'card') => (
    <div className={size === 'table' ? 'flex gap-1 mt-2' : 'flex gap-1.5'}>
      <button type="button" onClick={() => setRowStatus(item.assetCode, 'OK')} title="Tandai semua checkpoint aset ini OK" className={`whitespace-nowrap font-semibold rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-500 hover:text-white transition-colors ${size === 'table' ? 'text-[9px] px-2 py-1' : 'text-[11px] px-2.5 py-1.5'}`}>✓ Semua</button>
      <button type="button" onClick={() => setRowStatus(item.assetCode, 'Issue')} title={activeChecklist.id === 'cctv' ? 'Kamera mati: tandai semua checkpoint Issue' : 'Tandai semua checkpoint aset ini Issue'} className={`whitespace-nowrap font-semibold rounded-md bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-500 hover:text-white transition-colors ${size === 'table' ? 'text-[9px] px-2 py-1' : 'text-[11px] px-2.5 py-1.5'}`}>✗ Semua</button>
    </div>
  );

  const showWorkArea = Boolean(building) && !isSelectedBuildingSubmitted && !isAllBuildingsSubmitted;

  const renderHeaderCells = () => (
    <>
      <th className="px-6 py-4 text-[10px] font-medium uppercase tracking-wider w-[15%] font-mono">Asset Code</th>
      <th className="px-6 py-4 text-[10px] font-medium uppercase tracking-wider w-[25%] font-mono">Asset Name</th>
      {checkpoints.map(cp => (<th key={cp} className="px-4 py-4 text-[10px] font-medium uppercase tracking-wider text-center font-mono">{cp}</th>))}
    </>
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-700">

      {/* 1. KOTAK KONTROL ATAS */}
      <div className="bg-white p-6 rounded-lg border border-line">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <div>
            <label className="text-xs font-semibold text-grey-4 uppercase tracking-wider block mb-2 font-mono">Inspector Name <span className="text-red-500">*</span></label>
            {useInspectorDropdown ? (
              <>
                <select
                  aria-label="Inspector Name"
                  value={inspectorName}
                  onChange={e => setInspectorName(e.target.value)}
                  className={`w-full bg-white border rounded-md py-3 px-4 font-medium outline-none focus:ring-2 focus:ring-bdx-blue/20 ${inspectorMissing ? 'border-bdx-blue' : 'border-line-strong'}`}
                >
                  <option value="">-- Pilih nama Anda --</option>
                  {inspectorChoices.map(name => <option key={name} value={name}>{name}</option>)}
                </select>
                {inspectorMissing && <p className="mt-2 text-[11px] font-medium text-bdx-blue">Akun ini dipakai bersama: pilih nama Anda sebelum submit.</p>}
              </>
            ) : isLoadingInspectors ? (
              <select disabled aria-label="Inspector Name" className="w-full bg-grey-1 border border-line rounded-md py-3 px-4 font-medium text-text2"><option>Memuat nama...</option></select>
            ) : inspectorUnavailable ? (
              <>
                <select disabled aria-label="Inspector Name" className="w-full bg-grey-1 border border-rose-200 rounded-md py-3 px-4 font-medium text-text2"><option>Nama belum tersedia</option></select>
                <p role="alert" className="mt-2 text-[11px] font-medium text-rose-600">
                  {inspectorUnavailableText}{' '}
                  <button type="button" onClick={retryInspectors} className="font-semibold text-bdx-blue underline underline-offset-2">Coba lagi</button>
                </p>
              </>
            ) : (
              <input type="text" disabled value={currentUser?.name || ''} className="w-full bg-grey-1 border border-line rounded-md py-3 px-4 font-medium text-text2 cursor-not-allowed" />
            )}
          </div>
          <div>
            <label className="text-xs font-semibold text-grey-4 uppercase tracking-wider block mb-2 font-mono">Check Date <span className="text-red-500">*</span></label>
            <input type="date" required value={date} onChange={e => setDate(e.target.value)} className="w-full bg-white border border-line-strong rounded-md py-3 px-4 font-medium focus:ring-2 focus:ring-bdx-blue/20 outline-none" />
          </div>
          <div>
            <label className="text-xs font-semibold text-grey-4 uppercase tracking-wider block mb-2 font-mono">Select Building <span className="text-red-500">*</span></label>
            <select
              className="w-full bg-white border border-line-strong rounded-md py-3 px-4 font-medium focus:ring-2 focus:ring-bdx-blue/20 outline-none text-ink"
              value={building} onChange={e => handleBuildingChange(e.target.value)} required
            >
              <option value="">-- Select a Building --</option>
              {availableBuildings.map(b => {
                const isSubmitted = submittedBuildings.includes(b);
                return (
                  <option key={b} value={b} disabled={isSubmitted} className={isSubmitted ? "text-meta bg-canvas" : ""}>
                    {b} {isSubmitted ? '(Sudah Submit)' : ''}
                  </option>
                );
              })}
            </select>
            {availableBuildings.length > 0 && (
              <p className="mt-2 text-[11px] font-medium text-meta">
                {submittedBuildings.filter(b => availableBuildings.includes(b)).length} dari {availableBuildings.length} gedung sudah submit pada tanggal ini.
              </p>
            )}
          </div>
          <div>
            <label className="text-xs font-semibold text-grey-4 uppercase tracking-wider block mb-2 font-mono">Daily Ticket Number <span className="text-red-500">*</span></label>
            <input type="text" placeholder="e.g. R-123456" className="w-full bg-white border border-line-strong rounded-md py-3 px-4 font-medium focus:ring-2 focus:ring-bdx-blue/20 outline-none" value={ticket} onChange={e => setTicket(e.target.value)} required />
            {!ticket.trim() && recentDailyTickets.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-meta">Pakai tiket hari ini:</span>
                {recentDailyTickets.map(t => (
                  <button key={t} type="button" onClick={() => setTicket(t)} className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-bdx-blue/5 text-bdx-blue border border-bdx-blue/25 hover:bg-bdx-blue hover:text-white transition-colors">
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* DRAFT DIPULIHKAN */}
      {showWorkArea && activeDraftNotice && (
        <div className="bg-bdx-blue/5 border border-bdx-blue/25 rounded-lg px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-3 text-bdx-blue">
            <Save size={20} strokeWidth={2.5} />
            <p className="text-sm font-medium">
              Draft dipulihkan: isian {activeDraftNotice.count} aset dari {formatDraftTime(activeDraftNotice.savedAt)}. Periksa kembali sebelum submit.
            </p>
          </div>
          <button type="button" onClick={() => clearBuildingEntries(`Buang draft dan kosongkan semua isian untuk ${building}?`)} className="self-start md:self-auto text-xs font-semibold px-4 py-2 rounded-md bg-white text-rose-600 border border-rose-200 hover:bg-rose-600 hover:text-white transition-colors">
            Buang Draft
          </button>
        </div>
      )}

      {/* SECTION PENDING ISSUES */}
      {building && pendingIssues.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-6 animate-in slide-in-from-top duration-500">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 text-rose-600">
              <Info size={20} strokeWidth={2.5} />
              <h3 className="font-semibold text-sm text-rose-700">Pending Issues in {building} ({pendingIssues.length})</h3>
            </div>
            {showWorkArea && applyablePendingCount > 0 && (
              <button
                type="button"
                onClick={applyAllPendingIssues}
                title="Isi checkpoint yang masih kosong dengan status Issue beserta tiket & catatan sebelumnya"
                className="self-start md:self-auto text-xs font-semibold px-4 py-2 rounded-md bg-rose-600 text-white hover:bg-rose-700 flex items-center gap-2"
              >
                <CornerDownRight size={14} strokeWidth={3} /> Terapkan Semua ke Form ({applyablePendingCount})
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visiblePendingIssues.map(issue => {
              const issueState = getPendingIssueState(issue);
              return (
                <div key={issue.asset_code} className="bg-white border border-rose-100 rounded-lg p-4 flex flex-col">
                  <div className="flex justify-between items-start mb-2">
                    <button
                      type="button"
                      onClick={() => showWorkArea && issueState !== 'missing' && scrollToAsset(issue.asset_code)}
                      title={showWorkArea && issueState !== 'missing' ? 'Lompat ke aset ini di tabel' : undefined}
                      className={`text-[10px] font-semibold bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md uppercase font-mono ${showWorkArea && issueState !== 'missing' ? 'hover:bg-rose-600 hover:text-white cursor-pointer' : 'cursor-default'}`}
                    >
                      {issue.asset_code}
                    </button>
                    <span className="text-[9px] font-medium text-meta italic">{issue.submission_date}</span>
                  </div>
                  <p className="text-xs font-semibold text-ink mb-1">{issue.asset_name}</p>
                  <div className="mb-3">
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {/* Logika Pintar: Ambil jumlah checkpoint dari sistem yang sedang aktif */}
                      {issue.bad_checkpoints.length >= checkpoints.length ? (
                        <span className="text-[10px] font-semibold bg-rose-600 text-white px-2.5 py-1 rounded-md uppercase flex items-center gap-1 font-mono">
                          {activeChecklist.id === 'cctv' ? 'CAMERA' : 'DEVICE'} OFFLINE
                        </span>
                      ) : (
                        issue.bad_checkpoints.map(cp => (
                          <span key={cp} className="text-[9px] font-semibold bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md border border-rose-200">
                            {cp}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="bg-canvas p-2 rounded-md border border-line">
                    <p className="text-[9px] text-text2 font-medium leading-relaxed italic">
                      &ldquo;{issue.notes || 'No notes provided'}&rdquo;
                    </p>
                    <div className="flex flex-col gap-1 pt-2 border-t border-line border-dashed">
                      <p className="text-[10px] font-semibold text-rose-600 flex justify-between items-center">
                        <span>INCIDENT TICKET:</span>
                        <span className="bg-rose-100 px-2 py-0.5 rounded text-rose-800">
                          {issue.ticket_number || 'TIDAK ADA'}
                        </span>
                      </p>
                      <p className="text-[8px] font-medium text-meta text-right">
                        Daily Check: {issue.daily_ticket}
                      </p>
                    </div>
                  </div>
                  {showWorkArea && issueState !== 'missing' && (
                    <button
                      type="button"
                      disabled={issueState === 'applied'}
                      onClick={() => updateItem(issue.asset_code, item => applyPendingIssue(item, issue, true))}
                      className={`mt-3 w-full text-[10px] font-semibold uppercase tracking-wider px-3 py-2 rounded-md border transition-colors flex items-center justify-center gap-1.5 font-mono ${issueState === 'applied' ? 'bg-canvas text-meta border-line cursor-default' : 'bg-white text-rose-600 border-rose-200 hover:bg-rose-600 hover:text-white'}`}
                    >
                      {issueState === 'applied' ? <><Check size={12} strokeWidth={3} /> Sudah di Form</> : <><CornerDownRight size={12} strokeWidth={3} /> Terapkan ke Form</>}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {pendingIssues.length > PENDING_PREVIEW_LIMIT && (
            <button type="button" onClick={() => setShowAllPending(v => !v)} className="mt-4 text-xs font-semibold text-rose-700 hover:underline">
              {showAllPending ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${pendingIssues.length})`}
            </button>
          )}
        </div>
      )}

      {/* 2. TODAY'S SUBMISSIONS */}
      <div className="bg-canvas border border-line rounded-lg p-6">
        <div className="flex items-center gap-2 mb-4 text-ink"><ClipboardCheck size={20} strokeWidth={2.5} /><h3 className="font-semibold text-sm">Today&apos;s Submissions</h3></div>
        {todaySubmissions.length === 0 ? (
          <p className="text-sm font-medium text-text2 italic">No submissions yet for {date}.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {todaySubmissions.map((sub, idx) => (
              <div key={idx} className="bg-white border border-line rounded-lg p-4 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-emerald-600 border-b border-line pb-2"><Check size={18} strokeWidth={3} /><span className="font-semibold text-sm">{activeChecklist.id.toUpperCase()} {sub.building}</span></div>
                <div className="text-xs font-medium text-text2 space-y-1"><p><span className="text-meta inline-block w-12">Insp:</span> <span className="text-ink font-medium">{sub.inspector_name}</span></p><p><span className="text-meta inline-block w-12">Ticket:</span> <span className="text-bdx-blue font-medium">{sub.daily_ticket}</span></p><p><span className="text-meta inline-block w-12">Date:</span> <span>{sub.submission_date}</span></p></div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. REKAP BULANAN: tanggal kosong gedung terpilih di bulan tanggal terpilih */}
      <MonthlyCoverage
        table={activeChecklist.id === 'cctv' ? 'logs' : 'logs_ac'}
        systemName={activeChecklist.name}
        building={building}
        date={date}
        refreshToken={isSubmitting}
      />

      {/* TOOLBAR CEPAT (STICKY): progress, cari aset, isi sisa OK, lompat ke item kosong */}
      {showWorkArea && filteredItems.length > 0 && (
        <div ref={stickyToolbarRef} className="sticky top-[68px] sm:top-[72px] z-40 bg-white/95 backdrop-blur border border-line rounded-lg p-3 md:p-4 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-1.5 md:mb-2">
              <p className="text-sm font-semibold text-ink">
                {completeAssetCount}/{filteredItems.length} aset lengkap
                <span className="ml-2 text-xs font-medium text-meta">({progressPercent}%)</span>
              </p>
              <p className="text-[11px] font-medium text-meta flex items-center gap-3">
                {issueAssetCount > 0 && <span className="text-rose-600">{issueAssetCount} aset issue</span>}
                {hasAnyEntry && <span className="flex items-center gap-1"><Save size={12} /> Draft tersimpan otomatis</span>}
              </p>
            </div>
            <div className="h-2 w-full bg-grey-1 rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all duration-300 ${isAllChecked ? 'bg-emerald-500' : 'bg-bdx-blue'}`} style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
          <div className="flex items-center gap-2 lg:shrink-0">
            <div className="relative flex-1 min-w-0 lg:flex-none">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-meta" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari aset..."
                title="Cari berdasarkan kode atau nama aset"
                className="w-full lg:w-56 bg-canvas border border-line rounded-md py-2.5 pl-9 pr-3 text-sm font-medium outline-none focus:ring-2 focus:ring-bdx-blue/20"
              />
            </div>
            <button
              type="button"
              onClick={fillRemainingOk}
              disabled={remainingCheckpointCount === 0}
              aria-label={`Isi Sisa OK${remainingCheckpointCount > 0 ? ` (${remainingCheckpointCount})` : ''}`}
              title="Tandai semua checkpoint yang belum diisi sebagai OK"
              className="shrink-0 px-3 sm:px-4 py-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 sm:gap-2 bg-emerald-500 text-white hover:bg-emerald-600 disabled:bg-grey-1 disabled:text-meta disabled:cursor-not-allowed transition-colors"
            >
              <CheckCheck size={16} strokeWidth={3} />
              <span className="hidden sm:inline">Isi Sisa OK</span>
              <span className="sm:hidden">OK</span>
              {remainingCheckpointCount > 0 && <span>({remainingCheckpointCount})</span>}
            </button>
            <button
              type="button"
              onClick={jumpToFirstIncomplete}
              disabled={isAllChecked}
              aria-label="Belum Diisi"
              title="Lompat ke aset pertama yang belum lengkap"
              className="shrink-0 px-3 sm:px-4 py-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-2 bg-white text-ink border border-line hover:bg-canvas disabled:text-grey-2 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowDownToLine size={16} strokeWidth={3} /> <span className="hidden sm:inline">Belum Diisi</span>
            </button>
            <button
              type="button"
              onClick={() => clearBuildingEntries(`Kosongkan semua isian untuk ${building}?`)}
              disabled={!hasAnyEntry}
              aria-label="Kosongkan"
              title="Kosongkan semua isian gedung ini"
              className="shrink-0 px-3 py-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-2 bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 disabled:text-grey-2 disabled:border-line disabled:cursor-not-allowed transition-colors"
            >
              <Eraser size={16} strokeWidth={2.5} /> <span className="hidden sm:inline">Kosongkan</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. AREA TABEL ATAU BANNER KEMENANGAN */}
      {isAllBuildingsSubmitted ? (
        <div className="mt-6 rounded-lg bg-gradient-to-b from-black from-60% to-bdx-navy p-8 sm:p-12 text-white animate-in zoom-in-95 duration-700">
          <div className="flex items-start justify-between gap-6">
            <span className="bg-bdx-lime px-1.5 py-0.5 font-mono text-[11px] font-medium text-black">{activeChecklist.id.toUpperCase()} · 100%</span>
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-grey-5 text-bdx-lime"><Check size={26} strokeWidth={1.75} /></span>
          </div>
          <h2 className="mt-8 text-3xl md:text-[40px] md:leading-[1.05] font-semibold tracking-tight">
            100% Checklist Completed
          </h2>
          <p className="mt-3 max-w-xl text-grey-2">
            The <span className="font-mono text-white">{activeChecklist.id.toUpperCase()}</span> building checklist has been completed.
          </p>
        </div>
      ) : (
        <form onSubmit={e => { if (inspectorBlocksSubmit) { e.preventDefault(); return; } handleSubmit(e); }} className="bg-white rounded-lg border border-line overflow-clip">
          {/* Salinan header yang menempel di bawah toolbar saat digulir; saat tidak digulir menutupi header asli persis. */}
          {headLayout && headLayout.height > 0 && (
            <div
              aria-hidden="true"
              data-sticky-head
              className="hidden md:block sticky z-30 overflow-hidden bg-white pointer-events-none"
              style={{ top: STICKY_TOOLBAR_TOP + stickyToolbarHeight, height: headLayout.height, marginBottom: -headLayout.height }}
            >
              <table ref={stickyHeadRef} className="text-left table-fixed" style={{ width: headLayout.width }}>
                <colgroup>{headLayout.widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
                <thead className="bg-white text-grey-4 border-b border-ink"><tr>{renderHeaderCells()}</tr></thead>
              </table>
            </div>
          )}
          <div ref={tableScrollRef} onScroll={syncStickyHead} className="hidden md:block overflow-x-auto min-h-[300px]">
            <table ref={stickyTableRef} className="w-full text-left">
              <thead className="bg-white text-grey-4 border-b border-ink">
                <tr>{renderHeaderCells()}</tr>
              </thead>
              {!building ? (
                <tbody><tr><td colSpan={2 + checkpoints.length} className="text-center py-20"><p className="text-meta font-medium italic text-lg">Please select a building to show assets.</p></td></tr></tbody>
              ) : isSelectedBuildingSubmitted ? (
                <tbody>
                  <tr>
                    <td colSpan={2 + checkpoints.length} className="text-center py-24">
                      <div className="flex flex-col items-center justify-center gap-3 animate-in zoom-in-95 duration-500">
                        <div className="w-20 h-20 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mb-2">
                          <Check size={40} strokeWidth={4} />
                        </div>
                        <h3 className="text-xl font-semibold text-emerald-600">INSPEKSI SELESAI</h3>
                        <p className="text-text2 font-medium">Gedung <span className="text-ink">{building}</span> sudah disubmit untuk hari ini. Silakan pilih gedung lain.</p>
                      </div>
                    </td>
                  </tr>
                </tbody>
              ) : (
                <tbody className="divide-y divide-line">
                  {visibleItems.length === 0 && (
                    <tr><td colSpan={2 + checkpoints.length} className="text-center py-16"><p className="text-meta font-medium italic">Tidak ada aset yang cocok dengan &ldquo;{search}&rdquo;.</p></td></tr>
                  )}
                  {visibleItems.map((item, idx) => {

                    // ==========================================
                    // LOGIKA TOTAL FAILURE DETECTOR
                    // ==========================================
                    const totalCheckpoints = checkpoints.length;
                    const isTotalFailure =
                      activeChecklist.id === 'cctv' &&
                      totalCheckpoints > 0 &&
                      checkpoints.every(cp => item.status[cp] === 'Issue');
                    const isHighlighted = highlightCode === item.assetCode;

                    return (
                      <React.Fragment key={`${item.assetCode}-${idx}`}>
                        {/* BARIS UTAMA (ASSET & TOMBOL) */}
                        <tr
                          ref={el => { if (el) rowRefs.current.set(item.assetCode, el); else rowRefs.current.delete(item.assetCode); }}
                          className={`transition-colors duration-500 ${isHighlighted ? 'bg-bdx-lime/30' : 'hover:bg-canvas'}`}
                        >
                          <td className="px-6 py-6 border-r border-line">
                            <p className="font-semibold text-ink text-sm">{item.assetCode}</p>
                            {totalCheckpoints > 1 && renderRowStatusButtons(item, 'table')}
                          </td>
                          <td className="px-6 py-6 border-r border-line"><p className="text-xs text-text2 font-medium">{item.assetName}</p></td>
                          {checkpoints.map(cp => (
                            <td key={cp} className="px-4 py-6 text-center border-r border-line align-top">
                              <div className="flex flex-col items-center gap-3">
                                {renderStatusToggle(item, cp)}

                                {/* INPUT INDIVIDUAL: muncul kalau disilang TAPI belum Total Failure (dipakai juga oleh Access Control) */}
                                {item.status[cp] === 'Issue' && !isTotalFailure && renderIssueInputs(item, cp)}
                              </div>
                            </td>
                          ))}
                        </tr>

                        {/* BARIS MASTER (TOTAL FAILURE): Hanya muncul kalau SEMUA disilang */}
                        {isTotalFailure && (
                          <tr className="bg-rose-50/40">
                            <td colSpan={2 + totalCheckpoints} className="px-6 py-5 border-b border-rose-100">
                              {renderTotalFailureInputs(item)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              )}
            </table>
          </div>

          {/* HP: satu kartu per aset, tanpa geser ke samping. */}
          <div className="md:hidden min-h-[200px]">
            {!building ? (
              <p className="text-center py-16 px-6 text-meta font-medium italic">Pilih gedung dulu untuk menampilkan aset.</p>
            ) : isSelectedBuildingSubmitted ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16 px-6 text-center animate-in zoom-in-95 duration-500">
                <div className="w-16 h-16 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mb-1">
                  <Check size={32} strokeWidth={4} />
                </div>
                <h3 className="text-lg font-semibold text-emerald-600">INSPEKSI SELESAI</h3>
                <p className="text-sm text-text2 font-medium">Gedung <span className="text-ink">{building}</span> sudah disubmit untuk hari ini. Silakan pilih gedung lain.</p>
              </div>
            ) : visibleItems.length === 0 ? (
              <p className="text-center py-16 px-6 text-meta font-medium italic">Tidak ada aset yang cocok dengan &ldquo;{search}&rdquo;.</p>
            ) : (
              <ul className="divide-y divide-line">
                {visibleItems.map((item, idx) => {
                  const totalCheckpoints = checkpoints.length;
                  const isTotalFailure =
                    activeChecklist.id === 'cctv' &&
                    totalCheckpoints > 0 &&
                    checkpoints.every(cp => item.status[cp] === 'Issue');
                  const isHighlighted = highlightCode === item.assetCode;
                  const isComplete = isItemComplete(item);
                  return (
                    <li
                      key={`${item.assetCode}-${idx}`}
                      ref={el => { if (el) cardRefs.current.set(item.assetCode, el); else cardRefs.current.delete(item.assetCode); }}
                      className={`scroll-mt-[216px] px-4 py-4 transition-colors duration-500 ${isHighlighted ? 'bg-bdx-lime/30' : isTotalFailure ? 'bg-rose-50/40' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink text-sm">{item.assetCode}</p>
                          <p className="text-xs text-text2 font-medium break-words">{item.assetName}</p>
                        </div>
                        {isComplete && (
                          <span className="shrink-0 flex items-center gap-1 rounded-[3px] bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-600"><Check size={12} strokeWidth={3} /> Lengkap</span>
                        )}
                      </div>
                      {totalCheckpoints > 1 && <div className="mt-2">{renderRowStatusButtons(item, 'card')}</div>}
                      <div className={`mt-3 grid items-start gap-2 ${totalCheckpoints > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        {checkpoints.map(cp => (
                          <div key={cp} className={`min-w-0 rounded-md border p-2 ${item.status[cp] === 'Issue' ? 'border-rose-200 bg-rose-50/50' : item.status[cp] === 'OK' ? 'border-emerald-200 bg-emerald-50/40' : 'border-line'}`}>
                            <div className={totalCheckpoints > 1 ? 'space-y-1.5' : 'flex items-center justify-between gap-3'}>
                              <span className="block text-[11px] font-medium leading-tight text-grey-4">{cp}</span>
                              {renderStatusToggle(item, cp, totalCheckpoints > 1)}
                            </div>
                            {item.status[cp] === 'Issue' && !isTotalFailure && <div className="mt-2">{renderIssueInputs(item, cp, 'card')}</div>}
                          </div>
                        ))}
                      </div>
                      {isTotalFailure && <div className="mt-3">{renderTotalFailureInputs(item)}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* 4. FOOTER */}
          <div className="bg-canvas p-6 border-t border-line flex flex-col md:flex-row justify-between items-center gap-6">
            <div className="text-xs text-text2 font-medium space-y-1">
              <h4 className="font-semibold text-ink text-sm mb-2 flex items-center gap-2"><Info size={16}/> Catatan Penting</h4>
              <p>• Lengkapi semua kolom (Inspector, Date, Building, Ticket) sebelum submit.</p>
              <p>• Pilih status (✓ atau X) untuk semua item yang di cek. Gunakan <b>Isi Sisa OK</b> untuk mengisi sisa item sekaligus.</p>
              <p>• Isian tersimpan otomatis sebagai draft di perangkat ini sampai berhasil disubmit.</p>
              <p className="text-rose-600">• Tombol submit tidak akan aktif sebelum semua item terisi 100%.</p>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !building || !isAllChecked || inspectorBlocksSubmit}
              className={`w-full md:w-auto text-white px-10 py-4 rounded-lg font-semibold  flex justify-center items-center gap-3 transition-all ${isSubmitting || !building || !isAllChecked || inspectorBlocksSubmit ? 'bg-grey-2 cursor-not-allowed opacity-50' : 'bg-bdx-blue hover:scale-105 hover:bg-bdx-blue-hover active:scale-95'}`}
            >
              {isSubmitting ? <Loader2 className="animate-spin" /> : <Check size={20} strokeWidth={3} />}
              {isAllChecked ? (inspectorUnavailable ? 'Inspector Name belum tersedia' : inspectorMissing ? 'Pilih Inspector Name dulu' : 'Submit checklist sekarang') : building && remainingCheckpointCount > 0 ? `Lengkapi ${remainingCheckpointCount} checkpoint lagi` : 'Lengkapi semua item'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
