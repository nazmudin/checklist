'use client';

import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { Check, X, Loader2, ClipboardCheck, Info, Search, CheckCheck, ArrowDownToLine, Eraser, Save, CornerDownRight } from 'lucide-react';
import type { ChecklistType, AppUser, ChecklistItem } from '@/app/page';
import { getDraftKey, itemHasContent, pruneOldDrafts, readDraft, removeDraft, writeDraft, type DraftItemState } from '@/lib/checklistDraft';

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
}

const PENDING_PREVIEW_LIMIT = 10;
const isFilled = (value: CheckStatus | null | undefined) => value === 'OK' || value === 'Issue';
const emptyEntries = (item: ChecklistItem): ChecklistItem => ({ ...item, status: {}, notes: {}, tickets: {}, masterTicket: '', masterNote: '' });

export default function ChecklistForm({
  activeChecklist, currentUser, date, setDate, building, setBuilding, ticket, setTicket,
  assets, formItems, setFormItems, handleStatusChange, isSubmitting, handleSubmit
}: ChecklistFormProps) {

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
  const submittedBuildings = todaySubmissions.map(sub => sub.building);
  const isSelectedBuildingSubmitted = Boolean(building) && submittedBuildings.includes(building);

  useEffect(() => { pruneOldDrafts(); }, []);

  // 1. Submissions pada tanggal terpilih (tidak perlu menunggu gedung dipilih, supaya dropdown langsung menandai gedung yang sudah submit)
  useEffect(() => {
    if (!activeChecklist) return;
    let ignore = false;
    const targetTable = activeChecklist.id === 'cctv' ? 'logs' : 'logs_ac';

    supabase
      .from(targetTable)
      .select('building, inspector_name, daily_ticket, submission_date')
      .eq('submission_date', date)
      .then(({ data }) => {
        if (ignore || !data) return;
        const rows = data as Submission[];
        const uniqueSubs = Array.from(new Set(rows.map(d => d.building)))
          .map(b => rows.find(d => d.building === b))
          .filter((row): row is Submission => Boolean(row));
        setTodaySubmissions(uniqueSubs);
      });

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
    <div className="flex gap-2 bg-slate-50 p-1 rounded-2xl border border-slate-200">
      <button type="button" onClick={() => handleStatusChange(item.assetCode, cp, 'OK')} aria-label={`${item.assetCode} ${cp}: OK`} aria-pressed={item.status[cp] === 'OK'} className={`${stretch ? 'flex-1' : 'w-10'} h-10 rounded-xl flex items-center justify-center transition-all ${item.status[cp] === 'OK' ? 'bg-emerald-500 text-white shadow-md scale-105' : 'bg-white text-slate-300 hover:bg-slate-100'}`}><Check size={18} strokeWidth={3} /></button>
      <button type="button" onClick={() => handleStatusChange(item.assetCode, cp, 'Issue')} aria-label={`${item.assetCode} ${cp}: Issue`} aria-pressed={item.status[cp] === 'Issue'} className={`${stretch ? 'flex-1' : 'w-10'} h-10 rounded-xl flex items-center justify-center transition-all ${item.status[cp] === 'Issue' ? 'bg-rose-500 text-white shadow-md scale-105' : 'bg-white text-slate-300 hover:bg-slate-100'}`}><X size={18} strokeWidth={3} /></button>
    </div>
  );

  const renderIssueInputs = (item: ChecklistItem, cp: string, variant: 'table' | 'card' = 'table') => (
    <div className={`w-full ${variant === 'table' ? 'min-w-[150px]' : 'min-w-0'} space-y-2 animate-in zoom-in-95`}>
      <input
        type="text"
        placeholder="Ticket..."
        className="w-full text-[10px] bg-rose-50 border border-rose-200 rounded-lg p-2 focus:ring-0 font-bold text-rose-700"
        value={item.tickets?.[cp] || ''}
        onChange={e => {
          const val = e.target.value;
          updateItem(item.assetCode, it => ({ ...it, tickets: { ...it.tickets, [cp]: val } }));
        }}
      />
      <textarea
        placeholder="Note..."
        className="w-full text-[10px] bg-rose-50 border border-rose-200 rounded-lg p-2 focus:ring-0 font-bold h-12 text-rose-700"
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
      <div className="bg-rose-600 text-white px-5 py-3.5 rounded-xl font-black flex items-center gap-2 shadow-lg shrink-0">
        <Info size={20} /> CAMERA OFF
      </div>
      <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-2 gap-4">
        <input
          type="text"
          placeholder="Input 1 Incident Ticket untuk semua checkpoint..."
          className="w-full text-xs bg-white border border-rose-200 rounded-xl p-3.5 focus:ring-2 focus:ring-rose-500/30 font-bold text-rose-700 placeholder-rose-300 shadow-sm outline-none"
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
          className="w-full text-xs bg-white border border-rose-200 rounded-xl p-3.5 focus:ring-2 focus:ring-rose-500/30 font-bold h-12 text-rose-700 placeholder-rose-300 shadow-sm outline-none"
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
      <button type="button" onClick={() => setRowStatus(item.assetCode, 'OK')} title="Tandai semua checkpoint aset ini OK" className={`whitespace-nowrap font-black rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-500 hover:text-white transition-colors ${size === 'table' ? 'text-[9px] px-2 py-1' : 'text-[11px] px-2.5 py-1.5'}`}>✓ Semua</button>
      <button type="button" onClick={() => setRowStatus(item.assetCode, 'Issue')} title={activeChecklist.id === 'cctv' ? 'Kamera mati: tandai semua checkpoint Issue' : 'Tandai semua checkpoint aset ini Issue'} className={`whitespace-nowrap font-black rounded-md bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-500 hover:text-white transition-colors ${size === 'table' ? 'text-[9px] px-2 py-1' : 'text-[11px] px-2.5 py-1.5'}`}>✗ Semua</button>
    </div>
  );

  const showWorkArea = Boolean(building) && !isSelectedBuildingSubmitted && !isAllBuildingsSubmitted;

  return (
    <div className="space-y-6 animate-in fade-in duration-700">

      {/* 1. KOTAK KONTROL ATAS */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <div>
            <label className="text-xs font-black text-slate-700 uppercase tracking-widest block mb-2">Inspector Name <span className="text-red-500">*</span></label>
            <input type="text" disabled value={currentUser?.name || ''} className="w-full bg-slate-100 border border-slate-200 rounded-xl py-3 px-4 font-bold text-slate-500 cursor-not-allowed" />
          </div>
          <div>
            <label className="text-xs font-black text-slate-700 uppercase tracking-widest block mb-2">Check Date <span className="text-red-500">*</span></label>
            <input type="date" required value={date} onChange={e => setDate(e.target.value)} className="w-full bg-white border border-slate-300 rounded-xl py-3 px-4 font-bold focus:ring-2 focus:ring-[#00005C]/20 outline-none" />
          </div>
          <div>
            <label className="text-xs font-black text-slate-700 uppercase tracking-widest block mb-2">Select Building <span className="text-red-500">*</span></label>
            <select
              className="w-full bg-white border border-slate-300 rounded-xl py-3 px-4 font-bold focus:ring-2 focus:ring-[#00005C]/20 outline-none text-[#00005C]"
              value={building} onChange={e => handleBuildingChange(e.target.value)} required
            >
              <option value="">-- Select a Building --</option>
              {availableBuildings.map(b => {
                const isSubmitted = submittedBuildings.includes(b);
                return (
                  <option key={b} value={b} disabled={isSubmitted} className={isSubmitted ? "text-slate-400 bg-slate-50" : ""}>
                    {b} {isSubmitted ? '(Sudah Submit)' : ''}
                  </option>
                );
              })}
            </select>
            {availableBuildings.length > 0 && (
              <p className="mt-2 text-[11px] font-bold text-slate-400">
                {submittedBuildings.filter(b => availableBuildings.includes(b)).length} dari {availableBuildings.length} gedung sudah submit pada tanggal ini.
              </p>
            )}
          </div>
          <div>
            <label className="text-xs font-black text-slate-700 uppercase tracking-widest block mb-2">Daily Ticket Number <span className="text-red-500">*</span></label>
            <input type="text" placeholder="e.g. R-123456" className="w-full bg-white border border-slate-300 rounded-xl py-3 px-4 font-bold focus:ring-2 focus:ring-[#00005C]/20 outline-none" value={ticket} onChange={e => setTicket(e.target.value)} required />
            {!ticket.trim() && recentDailyTickets.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-slate-400">Pakai tiket hari ini:</span>
                {recentDailyTickets.map(t => (
                  <button key={t} type="button" onClick={() => setTicket(t)} className="text-[11px] font-black px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-600 hover:text-white transition-colors">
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
        <div className="bg-blue-50 border border-blue-200 rounded-3xl px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-3 text-blue-800">
            <Save size={20} strokeWidth={2.5} />
            <p className="text-sm font-bold">
              Draft dipulihkan: isian {activeDraftNotice.count} aset dari {formatDraftTime(activeDraftNotice.savedAt)}. Periksa kembali sebelum submit.
            </p>
          </div>
          <button type="button" onClick={() => clearBuildingEntries(`Buang draft dan kosongkan semua isian untuk ${building}?`)} className="self-start md:self-auto text-xs font-black px-4 py-2 rounded-xl bg-white text-rose-600 border border-rose-200 hover:bg-rose-600 hover:text-white transition-colors">
            Buang Draft
          </button>
        </div>
      )}

      {/* SECTION PENDING ISSUES */}
      {building && pendingIssues.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-3xl p-6 animate-in slide-in-from-top duration-500">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 text-rose-600">
              <Info size={20} strokeWidth={2.5} />
              <h3 className="font-black text-sm uppercase tracking-widest text-rose-700">Pending Issues in {building} ({pendingIssues.length})</h3>
            </div>
            {showWorkArea && applyablePendingCount > 0 && (
              <button
                type="button"
                onClick={applyAllPendingIssues}
                title="Isi checkpoint yang masih kosong dengan status Issue beserta tiket & catatan sebelumnya"
                className="self-start md:self-auto text-xs font-black px-4 py-2 rounded-xl bg-rose-600 text-white hover:bg-rose-700 shadow-sm flex items-center gap-2"
              >
                <CornerDownRight size={14} strokeWidth={3} /> Terapkan Semua ke Form ({applyablePendingCount})
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visiblePendingIssues.map(issue => {
              const issueState = getPendingIssueState(issue);
              return (
                <div key={issue.asset_code} className="bg-white border border-rose-100 rounded-2xl p-4 shadow-sm flex flex-col">
                  <div className="flex justify-between items-start mb-2">
                    <button
                      type="button"
                      onClick={() => showWorkArea && issueState !== 'missing' && scrollToAsset(issue.asset_code)}
                      title={showWorkArea && issueState !== 'missing' ? 'Lompat ke aset ini di tabel' : undefined}
                      className={`text-[10px] font-black bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md uppercase ${showWorkArea && issueState !== 'missing' ? 'hover:bg-rose-600 hover:text-white cursor-pointer' : 'cursor-default'}`}
                    >
                      {issue.asset_code}
                    </button>
                    <span className="text-[9px] font-bold text-slate-400 italic">{issue.submission_date}</span>
                  </div>
                  <p className="text-xs font-black text-slate-800 mb-1">{issue.asset_name}</p>
                  <div className="mb-3">
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {/* Logika Pintar: Ambil jumlah checkpoint dari sistem yang sedang aktif */}
                      {issue.bad_checkpoints.length >= checkpoints.length ? (
                        <span className="text-[10px] font-black bg-rose-600 text-white px-2.5 py-1 rounded-md uppercase shadow-sm flex items-center gap-1">
                          {activeChecklist.id === 'cctv' ? 'CAMERA' : 'DEVICE'} OFFLINE
                        </span>
                      ) : (
                        issue.bad_checkpoints.map(cp => (
                          <span key={cp} className="text-[9px] font-black bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md border border-rose-200">
                            {cp}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                    <p className="text-[9px] text-slate-500 font-medium leading-relaxed italic">
                      &ldquo;{issue.notes || 'No notes provided'}&rdquo;
                    </p>
                    <div className="flex flex-col gap-1 pt-2 border-t border-slate-200 border-dashed">
                      <p className="text-[10px] font-black text-rose-600 flex justify-between items-center">
                        <span>INCIDENT TICKET:</span>
                        <span className="bg-rose-100 px-2 py-0.5 rounded text-rose-800">
                          {issue.ticket_number || 'TIDAK ADA'}
                        </span>
                      </p>
                      <p className="text-[8px] font-bold text-slate-400 text-right">
                        Daily Check: {issue.daily_ticket}
                      </p>
                    </div>
                  </div>
                  {showWorkArea && issueState !== 'missing' && (
                    <button
                      type="button"
                      disabled={issueState === 'applied'}
                      onClick={() => updateItem(issue.asset_code, item => applyPendingIssue(item, issue, true))}
                      className={`mt-3 w-full text-[10px] font-black uppercase tracking-widest px-3 py-2 rounded-lg border transition-colors flex items-center justify-center gap-1.5 ${issueState === 'applied' ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-default' : 'bg-white text-rose-600 border-rose-200 hover:bg-rose-600 hover:text-white'}`}
                    >
                      {issueState === 'applied' ? <><Check size={12} strokeWidth={3} /> Sudah di Form</> : <><CornerDownRight size={12} strokeWidth={3} /> Terapkan ke Form</>}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {pendingIssues.length > PENDING_PREVIEW_LIMIT && (
            <button type="button" onClick={() => setShowAllPending(v => !v)} className="mt-4 text-xs font-black text-rose-700 hover:underline">
              {showAllPending ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${pendingIssues.length})`}
            </button>
          )}
        </div>
      )}

      {/* 2. TODAY'S SUBMISSIONS */}
      <div className="bg-slate-50 border border-slate-200 rounded-3xl p-6">
        <div className="flex items-center gap-2 mb-4 text-[#00005C]"><ClipboardCheck size={20} strokeWidth={2.5} /><h3 className="font-black text-sm uppercase tracking-widest">Today&apos;s Submissions</h3></div>
        {todaySubmissions.length === 0 ? (
          <p className="text-sm font-medium text-slate-500 italic">No submissions yet for {date}.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {todaySubmissions.map((sub, idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col gap-2">
                <div className="flex items-center gap-2 text-emerald-600 border-b border-slate-100 pb-2"><Check size={18} strokeWidth={3} /><span className="font-black uppercase text-sm">{activeChecklist.id.toUpperCase()} {sub.building}</span></div>
                <div className="text-xs font-medium text-slate-500 space-y-1"><p><span className="text-slate-400 inline-block w-12">Insp:</span> <span className="text-slate-800 font-bold">{sub.inspector_name}</span></p><p><span className="text-slate-400 inline-block w-12">Ticket:</span> <span className="text-blue-600 font-bold">{sub.daily_ticket}</span></p><p><span className="text-slate-400 inline-block w-12">Date:</span> <span>{sub.submission_date}</span></p></div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TOOLBAR CEPAT (STICKY): progress, cari aset, isi sisa OK, lompat ke item kosong */}
      {showWorkArea && filteredItems.length > 0 && (
        <div className="sticky top-[68px] sm:top-[72px] z-40 bg-white/95 backdrop-blur border border-slate-200 rounded-3xl shadow-lg p-3 md:p-4 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-1.5 md:mb-2">
              <p className="text-sm font-black text-[#00005C]">
                {completeAssetCount}/{filteredItems.length} aset lengkap
                <span className="ml-2 text-xs font-bold text-slate-400">({progressPercent}%)</span>
              </p>
              <p className="text-[11px] font-bold text-slate-400 flex items-center gap-3">
                {issueAssetCount > 0 && <span className="text-rose-600">{issueAssetCount} aset issue</span>}
                {hasAnyEntry && <span className="flex items-center gap-1"><Save size={12} /> Draft tersimpan otomatis</span>}
              </p>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all duration-300 ${isAllChecked ? 'bg-emerald-500' : 'bg-[#00005C]'}`} style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
          <div className="flex items-center gap-2 lg:shrink-0">
            <div className="relative flex-1 min-w-0 lg:flex-none">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari aset..."
                title="Cari berdasarkan kode atau nama aset"
                className="w-full lg:w-56 bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-9 pr-3 text-sm font-bold outline-none focus:ring-2 focus:ring-[#00005C]/20"
              />
            </div>
            <button
              type="button"
              onClick={fillRemainingOk}
              disabled={remainingCheckpointCount === 0}
              aria-label={`Isi Sisa OK${remainingCheckpointCount > 0 ? ` (${remainingCheckpointCount})` : ''}`}
              title="Tandai semua checkpoint yang belum diisi sebagai OK"
              className="shrink-0 px-3 sm:px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 sm:gap-2 bg-emerald-500 text-white hover:bg-emerald-600 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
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
              className="shrink-0 px-3 sm:px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 bg-white text-[#00005C] border border-slate-200 hover:bg-slate-50 disabled:text-slate-300 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowDownToLine size={16} strokeWidth={3} /> <span className="hidden sm:inline">Belum Diisi</span>
            </button>
            <button
              type="button"
              onClick={() => clearBuildingEntries(`Kosongkan semua isian untuk ${building}?`)}
              disabled={!hasAnyEntry}
              aria-label="Kosongkan"
              title="Kosongkan semua isian gedung ini"
              className="shrink-0 px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 disabled:text-slate-300 disabled:border-slate-200 disabled:cursor-not-allowed transition-colors"
            >
              <Eraser size={16} strokeWidth={2.5} /> <span className="hidden sm:inline">Kosongkan</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. AREA TABEL ATAU BANNER KEMENANGAN */}
      {isAllBuildingsSubmitted ? (
        <div className="bg-gradient-to-br from-emerald-500 to-emerald-700 rounded-[2rem] border border-emerald-400 p-12 text-center shadow-xl animate-in zoom-in-95 duration-700 mt-6 relative overflow-hidden">
          {/* Efek kilauan background */}
          <div className="absolute top-0 left-0 w-full h-full bg-[url('https://www.transparenttextures.com/patterns/stardust.png')] opacity-30"></div>

          <div className="relative z-10">
            <div className="w-24 h-24 bg-white text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6 shadow-2xl scale-110">
              <Check size={50} strokeWidth={4} />
            </div>
            <h2 className="text-3xl md:text-4xl font-black text-white uppercase tracking-widest mb-4 drop-shadow-md">
              100% Checklist Completed
            </h2>
            <p className="text-emerald-50 text-lg font-bold max-w-xl mx-auto">
              The <span className="text-white px-2 py-0.5 bg-emerald-800/50 rounded-lg ml-1">{activeChecklist.id.toUpperCase()}</span> building checklist has been completed.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="bg-white rounded-[2rem] border border-slate-200 shadow-xl overflow-hidden">
          <div className="hidden md:block overflow-x-auto min-h-[300px]">
            <table className="w-full text-left">
              <thead className="bg-[#00005C] text-white">
                <tr>
                  <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest w-[15%]">Asset Code</th>
                  <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest w-[25%]">Asset Name</th>
                  {checkpoints.map(cp => (<th key={cp} className="px-4 py-4 text-[10px] font-black uppercase tracking-widest text-center">{cp}</th>))}
                </tr>
              </thead>
              {!building ? (
                <tbody><tr><td colSpan={2 + checkpoints.length} className="text-center py-20"><p className="text-slate-400 font-bold italic text-lg">Please select a building to show assets.</p></td></tr></tbody>
              ) : isSelectedBuildingSubmitted ? (
                <tbody>
                  <tr>
                    <td colSpan={2 + checkpoints.length} className="text-center py-24">
                      <div className="flex flex-col items-center justify-center gap-3 animate-in zoom-in-95 duration-500">
                        <div className="w-20 h-20 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mb-2">
                          <Check size={40} strokeWidth={4} />
                        </div>
                        <h3 className="text-xl font-black text-emerald-600 uppercase tracking-widest">INSPEKSI SELESAI</h3>
                        <p className="text-slate-500 font-bold">Gedung <span className="text-[#00005C]">{building}</span> sudah disubmit untuk hari ini. Silakan pilih gedung lain.</p>
                      </div>
                    </td>
                  </tr>
                </tbody>
              ) : (
                <tbody className="divide-y divide-slate-100">
                  {visibleItems.length === 0 && (
                    <tr><td colSpan={2 + checkpoints.length} className="text-center py-16"><p className="text-slate-400 font-bold italic">Tidak ada aset yang cocok dengan &ldquo;{search}&rdquo;.</p></td></tr>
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
                          className={`transition-colors duration-500 ${isHighlighted ? 'bg-amber-100' : 'hover:bg-slate-50'}`}
                        >
                          <td className="px-6 py-6 border-r border-slate-100">
                            <p className="font-black text-[#00005C] text-sm">{item.assetCode}</p>
                            {totalCheckpoints > 1 && renderRowStatusButtons(item, 'table')}
                          </td>
                          <td className="px-6 py-6 border-r border-slate-100"><p className="text-xs text-slate-500 font-bold">{item.assetName}</p></td>
                          {checkpoints.map(cp => (
                            <td key={cp} className="px-4 py-6 text-center border-r border-slate-100 align-top">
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
              <p className="text-center py-16 px-6 text-slate-400 font-bold italic">Pilih gedung dulu untuk menampilkan aset.</p>
            ) : isSelectedBuildingSubmitted ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16 px-6 text-center animate-in zoom-in-95 duration-500">
                <div className="w-16 h-16 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mb-1">
                  <Check size={32} strokeWidth={4} />
                </div>
                <h3 className="text-lg font-black text-emerald-600 uppercase tracking-widest">INSPEKSI SELESAI</h3>
                <p className="text-sm text-slate-500 font-bold">Gedung <span className="text-[#00005C]">{building}</span> sudah disubmit untuk hari ini. Silakan pilih gedung lain.</p>
              </div>
            ) : visibleItems.length === 0 ? (
              <p className="text-center py-16 px-6 text-slate-400 font-bold italic">Tidak ada aset yang cocok dengan &ldquo;{search}&rdquo;.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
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
                      className={`scroll-mt-[216px] px-4 py-4 transition-colors duration-500 ${isHighlighted ? 'bg-amber-100' : isTotalFailure ? 'bg-rose-50/40' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-black text-[#00005C] text-sm">{item.assetCode}</p>
                          <p className="text-xs text-slate-500 font-bold break-words">{item.assetName}</p>
                        </div>
                        {isComplete && (
                          <span className="shrink-0 flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-black text-emerald-600"><Check size={12} strokeWidth={3} /> Lengkap</span>
                        )}
                      </div>
                      {totalCheckpoints > 1 && <div className="mt-2">{renderRowStatusButtons(item, 'card')}</div>}
                      <div className={`mt-3 grid items-start gap-2 ${totalCheckpoints > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        {checkpoints.map(cp => (
                          <div key={cp} className={`min-w-0 rounded-xl border p-2 ${item.status[cp] === 'Issue' ? 'border-rose-200 bg-rose-50/50' : item.status[cp] === 'OK' ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-100'}`}>
                            <div className={totalCheckpoints > 1 ? 'space-y-1.5' : 'flex items-center justify-between gap-3'}>
                              <span className="block text-[11px] font-bold leading-tight text-slate-600">{cp}</span>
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
          <div className="bg-slate-50 p-6 border-t border-slate-200 flex flex-col md:flex-row justify-between items-center gap-6">
            <div className="text-xs text-slate-500 font-medium space-y-1">
              <h4 className="font-black text-[#00005C] text-sm mb-2 flex items-center gap-2"><Info size={16}/> Catatan Penting</h4>
              <p>• Lengkapi semua kolom (Inspector, Date, Building, Ticket) sebelum submit.</p>
              <p>• Pilih status (✓ atau X) untuk semua item yang di cek. Gunakan <b>Isi Sisa OK</b> untuk mengisi sisa item sekaligus.</p>
              <p>• Isian tersimpan otomatis sebagai draft di perangkat ini sampai berhasil disubmit.</p>
              <p className="text-rose-600">• Tombol submit tidak akan aktif sebelum semua item terisi 100%.</p>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !building || !isAllChecked}
              className={`w-full md:w-auto text-white px-10 py-4 rounded-2xl font-black shadow-xl flex justify-center items-center gap-3 transition-all ${isSubmitting || !building || !isAllChecked ? 'bg-slate-300 cursor-not-allowed opacity-50' : 'bg-[#00005C] hover:scale-105 hover:bg-blue-900 active:scale-95'}`}
            >
              {isSubmitting ? <Loader2 className="animate-spin" /> : <Check size={20} strokeWidth={3} />}
              {isAllChecked ? 'SUBMIT CHECKLIST SEKARANG' : building && remainingCheckpointCount > 0 ? `LENGKAPI ${remainingCheckpointCount} CHECKPOINT LAGI` : 'LENGKAPI SEMUA ITEM'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
