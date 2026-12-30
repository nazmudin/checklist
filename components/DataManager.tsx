'use client';

import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Search, Edit, Trash2, Plus, X, Loader2, Database, HardDrive, Calendar, ChevronLeft, ChevronRight, Filter, RefreshCw, AlertTriangle } from 'lucide-react';

const FETCH_LIMIT = 500;
const BULK_DELETE_CONFIRM_WORD = 'HAPUS';
const BULK_ID_PAGE_SIZE = 1000;
const BULK_DELETE_BATCH_SIZE = 150;

export default function DataManager() {
  const [activeTab, setActiveTab] = useState<'assets' | 'logs'>('assets');
  const [systemType, setSystemType] = useState<'cctv' | 'access'>('cctv');
  const [data, setData] = useState<any[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  // Hapus semua hasil filter
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [bulkDeleteConfirmText, setBulkDeleteConfirmText] = useState('');
  const [bulkDeleteProgress, setBulkDeleteProgress] = useState<{ stage: 'collect' | 'delete'; done: number; total: number } | null>(null);

  // --- STATE FILTER DINAMIS ---
  const [activeFilters, setActiveFilters] = useState<string[]>(['building', 'status']);
  const [filterValues, setFilterValues] = useState<Record<string, string>>({});
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Modal State (Create/Edit)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [formData, setFormData] = useState<any>({});
  const [isSaving, setIsSaving] = useState(false);

  // Modal State Bulk Replace
  const [isReplaceModalOpen, setIsReplaceModalOpen] = useState(false);
  const [oldTicket, setOldTicket] = useState('');
  const [newTicket, setNewTicket] = useState('');
  const [isReplacing, setIsReplacing] = useState(false);

  const TICKET_COLUMN = 'daily_ticket'; 

  // Kamus Kolom Database
  const FILTER_COLUMNS = [
    { id: 'building', label: 'Building', type: 'text' },
    { id: 'asset_code', label: 'Asset Code', type: 'text' },
    { id: 'asset_name', label: 'Asset Name', type: 'text' },
    { id: 'status', label: 'Status', type: 'select' },
    { id: 'daily_ticket', label: 'Daily Ticket', type: 'text' },
    { id: 'ticket_number', label: 'Incident Ticket', type: 'text' },
    { id: 'inspector_name', label: 'Inspector Name', type: 'text' },
    { id: 'submission_date', label: 'Date', type: 'date' },
    { id: 'checkpoint', label: 'Checkpoint', type: 'text' },
    { id: 'notes', label: 'Notes', type: 'text' }
  ];

  const toggleFilter = (colId: string) => {
    if (activeFilters.includes(colId)) {
      setActiveFilters(prev => prev.filter(id => id !== colId));
      const newValues = { ...filterValues };
      delete newValues[colId];
      setFilterValues(newValues);
    } else {
      setActiveFilters(prev => [...prev, colId]);
    }
    setIsFilterMenuOpen(false); 
  };

  const getTableName = () => {
    if (activeTab === 'assets') return systemType === 'cctv' ? 'assets' : 'assets_ac';
    return systemType === 'cctv' ? 'logs' : 'logs_ac';
  };

  // Filter yang benar-benar berlaku untuk tab aktif (isi tidak kosong & kolomnya ada di tabel).
  const getEffectiveFilters = () => {
    const validColumns = activeTab === 'assets' 
      ? ['asset_code', 'asset_name', 'building'] 
      : ['submission_date', 'inspector_name', 'building', 'asset_code', 'checkpoint', 'status', 'notes', 'ticket_number', TICKET_COLUMN];
    return Object.entries(filterValues).filter(([key, value]) => value && value.trim() !== '' && validColumns.includes(key));
  };

  // Operasi filter yang dipakai bersama oleh tampilan data dan "Hapus Semua" agar barisnya selalu sama.
  const getFilterOps = () => getEffectiveFilters().map(([column, value]) => (
    column === 'status' || column === 'submission_date'
      ? { op: 'eq' as const, column, value }
      : { op: 'ilike' as const, column, value: `%${value.trim()}%` }
  ));

  const fetchData = async () => {
    setIsLoading(true);
    const table = getTableName();
    
    let query = supabase.from(table).select('*', { count: 'exact' });
    for (const filter of getFilterOps()) query = filter.op === 'eq' ? query.eq(filter.column, filter.value) : query.ilike(filter.column, filter.value);

    const { data: result, error, count } = await query.order('id', { ascending: false }).limit(FETCH_LIMIT);
    if (!error && result) {
      setData(result);
      setTotalCount(count ?? result.length);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    const delaySearch = setTimeout(() => { fetchData(); }, 500);
    return () => clearTimeout(delaySearch);
  }, [activeTab, systemType, JSON.stringify(filterValues)]);

  useEffect(() => { setCurrentPage(1); }, [JSON.stringify(filterValues), activeTab, systemType]);

  const totalPages = Math.ceil(data.length / itemsPerPage);
  const paginatedData = data.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const openModal = (item: any | null = null) => {
    setEditingItem(item);
    if (item) {
      setFormData(item);
    } else {
      if (activeTab === 'assets') setFormData({ asset_code: '', asset_name: '', building: '' });
      else setFormData({ submission_date: '', inspector_name: '', building: '', asset_code: '', checkpoint: '', status: 'OK', notes: '', [TICKET_COLUMN]: '' });
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    const table = getTableName();

    if (editingItem && editingItem.id) {
      await supabase.from(table).update(formData).eq('id', editingItem.id);
    } else {
      const { id, created_at, ...insertData } = formData; 
      await supabase.from(table).insert([insertData]);
    }

    setIsSaving(false);
    setIsModalOpen(false);
    fetchData(); 
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Yakin ingin menghapus data ini secara permanen?")) return;
    const table = getTableName();
    await supabase.from(table).delete().eq('id', id);
    fetchData(); 
  };

  const effectiveFilters = getEffectiveFilters();
  const hasActiveFilter = effectiveFilters.length > 0;
  const tableLabel = `${activeTab === 'assets' ? 'Master Assets' : 'Data Logs'} ${systemType === 'cctv' ? 'CCTV' : 'Access Control'}`;
  const isBulkDeleting = bulkDeleteProgress !== null;

  const openBulkDelete = () => {
    if (!hasActiveFilter || totalCount === 0) return;
    setBulkDeleteConfirmText('');
    setIsBulkDeleteOpen(true);
  };

  const closeBulkDelete = () => {
    if (isBulkDeleting) return;
    setIsBulkDeleteOpen(false);
    setBulkDeleteConfirmText('');
  };

  const handleBulkDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasActiveFilter || bulkDeleteConfirmText.trim().toUpperCase() !== BULK_DELETE_CONFIRM_WORD) return;
    const table = getTableName();
    let deleted = 0;

    try {
      // 1. Kumpulkan semua id yang cocok dengan filter (bisa lebih dari 500 yang tampil di tabel).
      setBulkDeleteProgress({ stage: 'collect', done: 0, total: totalCount });
      const ids: Array<string | number> = [];
      for (let from = 0; ; from += BULK_ID_PAGE_SIZE) {
        let idQuery = supabase.from(table).select('id');
        for (const filter of getFilterOps()) idQuery = filter.op === 'eq' ? idQuery.eq(filter.column, filter.value) : idQuery.ilike(filter.column, filter.value);
        const { data: rows, error } = await idQuery.order('id', { ascending: true }).range(from, from + BULK_ID_PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        ids.push(...(rows || []).map(row => row.id));
        setBulkDeleteProgress({ stage: 'collect', done: ids.length, total: Math.max(totalCount, ids.length) });
        if (!rows || rows.length < BULK_ID_PAGE_SIZE) break;
      }

      // 2. Hapus per batch berdasarkan id, persis baris yang tadi dikonfirmasi.
      setBulkDeleteProgress({ stage: 'delete', done: 0, total: ids.length });
      for (let i = 0; i < ids.length; i += BULK_DELETE_BATCH_SIZE) {
        const batch = ids.slice(i, i + BULK_DELETE_BATCH_SIZE);
        const { error, count } = await supabase.from(table).delete({ count: 'exact' }).in('id', batch);
        if (error) throw new Error(error.message);
        deleted += count ?? batch.length;
        setBulkDeleteProgress({ stage: 'delete', done: i + batch.length, total: ids.length });
      }

      setIsBulkDeleteOpen(false);
      setBulkDeleteConfirmText('');
      alert(deleted === ids.length
        ? `${deleted.toLocaleString('id-ID')} data berhasil dihapus.`
        : `${deleted.toLocaleString('id-ID')} dari ${ids.length.toLocaleString('id-ID')} data terhapus. Sisanya ditolak database (cek izin akun).`);
    } catch (err: unknown) {
      alert(`Gagal menghapus${deleted > 0 ? ` (${deleted.toLocaleString('id-ID')} data sudah terhapus)` : ''}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBulkDeleteProgress(null);
      setCurrentPage(1);
      fetchData();
    }
  };

  const handleBulkReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldTicket || !newTicket) return;

    const cleanOld = oldTicket.trim().toLowerCase();
    const cleanNew = newTicket.trim();

    if (!window.confirm(`YAKIN? Ini akan mengganti SEMUA tiket "${oldTicket}" menjadi "${cleanNew}" secara permanen!`)) return;

    setIsReplacing(true);
    const table = getTableName();

    const { data: potentialRows, error: searchError } = await supabase
      .from(table)
      .select(`id, ${TICKET_COLUMN}`)
      .ilike(TICKET_COLUMN, `%${oldTicket.trim()}%`);

    if (searchError || !potentialRows || potentialRows.length === 0) {
      setIsReplacing(false);
      alert("Tiket lama tidak ditemukan di database! Pastikan nomornya benar.");
      return;
    }

    const idsToUpdate = potentialRows
      .filter(row => row[TICKET_COLUMN] && row[TICKET_COLUMN].trim().toLowerCase() === cleanOld)
      .map(row => row.id);

    if (idsToUpdate.length === 0) {
      setIsReplacing(false);
      alert("Tidak ada data yang persis cocok untuk diganti.");
      return;
    }

    const { error: updateError } = await supabase
      .from(table)
      .update({ [TICKET_COLUMN]: cleanNew })
      .in('id', idsToUpdate);

    setIsReplacing(false);

    if (updateError) {
      alert("Gagal replace data: " + updateError.message);
    } else {
      alert(`MISI BERHASIL! ${idsToUpdate.length} data tiket telah diganti ke ${cleanNew}.`);
      setIsReplaceModalOpen(false);
      setOldTicket('');
      setNewTicket('');
      fetchData(); 
    }
  };

  const formFields = activeTab === 'assets' 
    ? ['asset_code', 'asset_name', 'building'] 
    : ['submission_date', 'inspector_name', 'building', 'asset_code', 'checkpoint', 'status', 'notes', 'ticket_number', TICKET_COLUMN];

  return (
    <div className="bg-white rounded-[2rem] border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-500">
      
      {/* HEADER TABS */}
      <div className="bg-[#00005C] p-4 sm:p-6 text-white flex justify-between items-center relative z-30">
        <div className="flex gap-2 bg-white/10 p-1 rounded-2xl w-full max-w-fit">
          <button onClick={() => setActiveTab('assets')} className={`px-6 py-2 rounded-xl font-bold transition-all flex items-center gap-2 ${activeTab === 'assets' ? 'bg-white text-[#00005C] shadow-lg' : 'hover:bg-white/20'}`}><HardDrive size={18}/> Master Assets</button>
          <button onClick={() => setActiveTab('logs')} className={`px-6 py-2 rounded-xl font-bold transition-all flex items-center gap-2 ${activeTab === 'logs' ? 'bg-white text-[#00005C] shadow-lg' : 'hover:bg-white/20'}`}><Database size={18}/> Data Logs</button>
        </div>
      </div>

      {/* FILTER PANEL */}
      <div className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50 flex flex-col gap-5 relative z-20">
        
        {/* BARIS ATAS: Kumpulan Filter Dinamis */}
        <div className="flex flex-wrap items-center gap-3">
          
          {/* KAPSUL FILTER SISTEM (FIXED) */}
          <div className="flex items-center bg-white border border-blue-300 rounded-full overflow-hidden shadow-sm focus-within:ring-2 focus-within:ring-[#00005C]/30 focus-within:border-[#00005C] transition-all ring-2 ring-blue-500/10">
            <span className="px-4 py-2.5 bg-blue-50 border-r border-blue-200 text-[10px] font-black uppercase tracking-widest text-blue-700 whitespace-nowrap">
              SYSTEM:
            </span>
            <select
              value={systemType}
              onChange={(e) => setSystemType(e.target.value as 'cctv' | 'access')}
              className="px-3 py-2.5 text-sm font-black text-[#00005C] outline-none bg-transparent cursor-pointer min-w-[130px]"
            >
              <option value="cctv">CCTV System</option>
              <option value="access">Access Control</option>
            </select>
          </div>
          
          {/* TOMBOL ADD CRITERIA */}
          <div className="relative">
            <button onClick={() => setIsFilterMenuOpen(!isFilterMenuOpen)} className="flex items-center gap-2 px-5 py-2.5 bg-white border border-slate-300 rounded-full font-black text-slate-700 hover:bg-slate-100 hover:text-[#00005C] shadow-sm text-xs uppercase tracking-widest transition-all">
              <Plus size={16} strokeWidth={3} /> Add Criteria
            </button>

           {/* DROPDOWN MENU */}
            {isFilterMenuOpen && (
              <div className="absolute top-full left-0 mt-2 w-64 bg-white border border-slate-200 shadow-2xl rounded-xl p-2 z-50 max-h-[300px] overflow-y-auto animate-in fade-in slide-in-from-top-2">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-2 pt-2">Filter Columns</p>
                
                {/* LOGIKA PINTAR: Saring pilihan dropdown berdasarkan Tab yang aktif */}
                {FILTER_COLUMNS.filter(col => {
                  if (activeTab === 'assets') {
                    return ['asset_code', 'asset_name', 'building'].includes(col.id);
                  }
                  return true; // Kalau di tab Logs, tampilkan semua
                }).map(col => (
                  <label key={col.id} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors">
                    <input type="checkbox" checked={activeFilters.includes(col.id)} onChange={() => toggleFilter(col.id)} className="w-4 h-4 rounded border-slate-300 text-[#00005C] focus:ring-[#00005C]" />
                    <span className="text-sm font-bold text-slate-700">{col.label}</span>
                  </label>
                ))}

              </div>
            )}
          </div>

          {/* DERETAN ACTIVE FILTERS */}
          {activeFilters.map((colId, index) => {
            const colDef = FILTER_COLUMNS.find(c => c.id === colId);
            if (!colDef) return null;

            const isAssetTabAndInvalidCol = activeTab === 'assets' && !['asset_code', 'asset_name', 'building'].includes(colId);
            if (isAssetTabAndInvalidCol) return null;

            return (
              <React.Fragment key={colId}>
                {index > 0 && <span className="text-slate-400 font-black text-sm">&amp;</span>}
                <div className="flex items-center bg-white border border-slate-300 rounded-full overflow-hidden shadow-sm focus-within:ring-2 focus-within:ring-[#00005C]/30 focus-within:border-[#00005C] transition-all">
                  <span className="px-4 py-2.5 bg-slate-100 border-r border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-600 whitespace-nowrap">
                    {colDef.label}:
                  </span>

                  {colDef.type === 'select' ? (
                    <select
                      value={filterValues[colId] || ''}
                      onChange={(e) => setFilterValues({...filterValues, [colId]: e.target.value})}
                      className="px-3 py-2.5 text-sm font-bold text-[#00005C] outline-none bg-transparent cursor-pointer min-w-[100px]"
                    >
                      <option value="">Any</option>
                      <option value="OK">OK</option>
                      <option value="Issue">Issue</option>
                    </select>
                  ) : colDef.type === 'date' ? (
                    <input
                      type="date"
                      value={filterValues[colId] || ''}
                      onChange={(e) => setFilterValues({...filterValues, [colId]: e.target.value})}
                      className="px-3 py-2.5 text-sm font-bold text-[#00005C] outline-none bg-transparent"
                    />
                  ) : (
                    <input
                      type="text"
                      placeholder="Any..."
                      value={filterValues[colId] || ''}
                      onChange={(e) => setFilterValues({...filterValues, [colId]: e.target.value})}
                      className="px-3 py-2.5 text-sm font-bold text-[#00005C] outline-none bg-transparent w-28 focus:w-48 transition-all"
                    />
                  )}

                  <button onClick={() => toggleFilter(colId)} className="px-3 py-2.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 transition-colors border-l border-slate-100">
                    <X size={14} strokeWidth={3} />
                  </button>
                </div>
              </React.Fragment>
            );
          })}

          {/* TOMBOL CLEAR ALL */}
          {Object.keys(filterValues).length > 0 && (
            <button onClick={() => setFilterValues({})} className="p-2 text-slate-400 hover:text-[#00005C] transition-colors ml-2" title="Reset Filters">
              <RefreshCw size={18} />
            </button>
          )}
        </div>

        {/* BARIS BAWAH: Indikator Hasil & Tombol Aksi */}
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 pt-3 mt-2 border-t border-slate-200/60 relative z-10">
          <div className="flex items-center gap-3 self-start md:self-center">
            <div className="p-2 bg-[#00005C]/10 text-[#00005C] rounded-lg">
              {isLoading ? <Loader2 size={18} className="animate-spin" /> : <Database size={18} />}
            </div>
            <div className="text-sm font-bold text-slate-500">
              Ditemukan <span className="text-[#00005C] text-base font-black bg-white px-2 py-0.5 rounded-md border border-slate-200 shadow-sm mx-1">{totalCount.toLocaleString('id-ID')}</span> data
              {totalCount > data.length && (
                <span className="block text-xs font-medium text-slate-400">Tabel menampilkan {data.length.toLocaleString('id-ID')} data terbaru</span>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
            <button
              onClick={openBulkDelete}
              disabled={!hasActiveFilter || totalCount === 0 || isLoading}
              title={hasActiveFilter ? 'Hapus semua data yang cocok dengan filter' : 'Pasang filter dulu untuk memakai Hapus Semua'}
              className="w-full sm:w-auto bg-rose-600 hover:bg-rose-700 text-white px-6 h-12 rounded-xl font-black flex items-center justify-center gap-2 transition-all shadow-md active:scale-95 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none disabled:cursor-not-allowed disabled:active:scale-100"
            >
              <Trash2 size={18} /> HAPUS SEMUA{hasActiveFilter && totalCount > 0 ? ` (${totalCount.toLocaleString('id-ID')})` : ''}
            </button>
            {activeTab === 'logs' && (
              <button onClick={() => setIsReplaceModalOpen(true)} className="w-full sm:w-auto bg-amber-500 hover:bg-amber-600 text-white px-6 h-12 rounded-xl font-black flex items-center justify-center gap-2 transition-all shadow-md active:scale-95">
                <RefreshCw size={18} /> REPLACE TIKET
              </button>
            )}
            <button onClick={() => openModal()} className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white px-6 h-12 rounded-xl font-black flex items-center justify-center gap-2 transition-all shadow-md active:scale-95">
              <Plus size={18} /> TAMBAH DATA
            </button>
          </div>
        </div>
      </div>

           {/* TABEL DATA - VERSI RAPIH & ENTERPRISE */}
      <div className="overflow-x-auto min-h-[400px] relative z-10 border border-slate-200 rounded-2xl shadow-sm bg-white mx-3 mb-3 sm:mx-6 sm:mb-6">
        {isLoading ? (
          <div className="flex justify-center items-center h-64 text-[#00005C]"><Loader2 className="animate-spin" size={40} /></div>
        ) : data.length === 0 ? (
          <div className="flex flex-col justify-center items-center h-64 text-slate-400 space-y-2">
            <Filter size={48} strokeWidth={1} />
            <p className="font-bold italic">Tidak ada data yang cocok dengan kriteria filter.</p>
          </div>
        ) : (
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-[#00005C] text-white font-black uppercase tracking-widest text-[10px]">
              <tr>
                {formFields.map(field => (
                  <th 
                    key={field} 
                    className={`px-6 py-4 border-b border-[#00005C] ${field === 'notes' || field === 'asset_name' ? 'min-w-[250px]' : 'whitespace-nowrap'}`}
                  >
                    {field.replace('_', ' ')}
                  </th>
                ))}
                {/* Header Kolom Aksi (Sticky Right) */}
                <th className="px-6 py-4 text-center sticky right-0 bg-[#00005C] z-20 shadow-[-10px_0_15px_-3px_rgba(0,0,0,0.2)] border-b border-[#00005C]">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedData.map((item, idx) => (
                <tr key={idx} className="hover:bg-blue-50/50 transition-colors group">
                  {formFields.map(field => (
                    <td 
                      key={field} 
                      className={`px-6 py-4 text-xs text-slate-700 ${
                        field === 'notes' || field === 'asset_name' 
                          ? 'whitespace-normal min-w-[250px] leading-relaxed font-medium' // Catatan boleh turun baris
                          : field === 'asset_code' || field === 'ticket_number' || field === 'daily_ticket' 
                            ? 'whitespace-nowrap text-[#00005C] font-black' // Kode Aset & Tiket dibikin tebal & biru
                            : 'whitespace-nowrap font-bold' // Sisanya sebaris
                      }`}
                    >
                      {field === 'status' ? (
                        <span className={`px-3 py-1.5 rounded-md text-[10px] font-black uppercase tracking-wider shadow-sm border ${item[field] === 'OK' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>
                          {item[field]}
                        </span>
                      ) : (
                        item[field] || '-'
                      )}
                    </td>
                  ))}
                  {/* Sel Kolom Aksi (Sticky Right) */}
                  <td className="px-6 py-4 text-center sticky right-0 bg-white group-hover:bg-blue-50/50 transition-colors z-10 shadow-[-10px_0_15px_-3px_rgba(0,0,0,0.05)] border-l border-slate-100">
                    <div className="flex justify-center gap-2">
                      <button onClick={() => openModal(item)} aria-label={`Edit ${item.asset_code || 'data'}`} title="Edit" className="p-2 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded-lg transition-colors shadow-sm"><Edit size={16} /></button>
                      <button onClick={() => handleDelete(item.id)} aria-label={`Hapus ${item.asset_code || 'data'}`} title="Hapus" className="p-2 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white rounded-lg transition-colors shadow-sm"><Trash2 size={16} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* PAGINATION CONTROLS */}
      {!isLoading && totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between px-6 py-4 bg-slate-50 border-t border-slate-100 gap-4 relative z-10">
          <span className="text-sm font-bold text-slate-500">
            Menampilkan <span className="text-[#00005C]">{(currentPage - 1) * itemsPerPage + 1}</span> - <span className="text-[#00005C]">{Math.min(currentPage * itemsPerPage, data.length)}</span> dari <span className="text-[#00005C]">{data.length}</span> data
          </span>
          <div className="flex items-center gap-2">
            <button onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))} disabled={currentPage === 1} className="p-2 rounded-xl bg-white border border-slate-200 text-[#00005C] hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"><ChevronLeft size={20} /></button>
            <div className="flex gap-1"><span className="text-sm font-black bg-[#00005C] text-white px-3 py-1 rounded-lg">{currentPage}</span><span className="text-sm font-black text-[#00005C] px-2 py-1">/</span><span className="text-sm font-black text-slate-400 px-2 py-1">{totalPages}</span></div>
            <button onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))} disabled={currentPage === totalPages} className="p-2 rounded-xl bg-white border border-slate-200 text-[#00005C] hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"><ChevronRight size={20} /></button>
          </div>
        </div>
      )}

      {/* MODAL EDIT/CREATE */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-[#00005C]/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-300">
            <div className="bg-[#00005C] p-6 text-white flex justify-between items-center">
              <h3 className="font-black text-xl uppercase tracking-widest">{editingItem ? 'EDIT DATA' : 'TAMBAH DATA BARU'}</h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="hover:rotate-90 transition-transform"><X size={24} /></button>
            </div>
            <div className="p-8 grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto">
              {formFields.map(field => (
                <div key={field} className="space-y-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{field.replace('_', ' ')}</label>
                  {field === 'status' ? (
                    <select value={formData[field] || 'OK'} onChange={(e) => setFormData({...formData, [field]: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 font-bold text-[#00005C] outline-none"><option value="OK">OK</option><option value="Issue">Issue</option></select>
                  ) : (
                    <input type={field.includes('date') ? 'date' : 'text'} required={field !== 'notes' && field !== TICKET_COLUMN} value={formData[field] || ''} onChange={(e) => setFormData({...formData, [field]: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 font-bold text-[#00005C] focus:ring-2 focus:ring-[#00005C]/20 outline-none" />
                  )}
                </div>
              ))}
            </div>
            <div className="p-6 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 font-bold text-slate-500 hover:bg-slate-200 rounded-xl transition-colors">Batal</button>
              <button type="submit" disabled={isSaving} className="bg-[#00005C] hover:bg-blue-900 text-white px-8 py-3 rounded-xl font-black shadow-lg flex items-center gap-2 disabled:opacity-50">{isSaving ? <Loader2 className="animate-spin" size={20}/> : <Database size={20}/>}SIMPAN DATA</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL HAPUS SEMUA HASIL FILTER */}
      {isBulkDeleteOpen && (
        <div className="fixed inset-0 bg-rose-950/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={closeBulkDelete}>
          <form
            onSubmit={handleBulkDelete}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-delete-title"
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-300 border-4 border-rose-600"
          >
            <div className="bg-rose-600 p-6 text-white flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Trash2 size={24} />
                <h3 id="bulk-delete-title" className="font-black text-xl uppercase tracking-widest">HAPUS SEMUA</h3>
              </div>
              <button type="button" onClick={closeBulkDelete} disabled={isBulkDeleting} aria-label="Tutup" className="hover:rotate-90 transition-transform disabled:opacity-40"><X size={24} /></button>
            </div>

            <div className="p-8 space-y-5">
              <div className="flex gap-3 p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-bold leading-relaxed">
                <AlertTriangle size={18} className="shrink-0" />
                <span>
                  <span className="text-base font-black">{totalCount.toLocaleString('id-ID')}</span> data di <b>{tableLabel}</b> yang cocok dengan filter akan dihapus permanen dan tidak bisa dikembalikan.
                </span>
              </div>

              <div className="space-y-2">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Filter aktif</p>
                <div className="flex flex-wrap gap-2">
                  {effectiveFilters.map(([key, value]) => {
                    const label = FILTER_COLUMNS.find(col => col.id === key)?.label || key;
                    const isExact = key === 'status' || key === 'submission_date';
                    return (
                      <span key={key} className="px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-full text-xs font-bold text-slate-700">
                        {label} {isExact ? '=' : 'mengandung'} <span className="text-[#00005C] font-black">&quot;{value.trim()}&quot;</span>
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="bulk-delete-confirm" className="text-xs font-black text-slate-500 uppercase tracking-widest">
                  Ketik <span className="text-rose-600">{BULK_DELETE_CONFIRM_WORD}</span> untuk konfirmasi
                </label>
                <input
                  id="bulk-delete-confirm"
                  type="text"
                  autoComplete="off"
                  autoFocus
                  value={bulkDeleteConfirmText}
                  onChange={(e) => setBulkDeleteConfirmText(e.target.value)}
                  disabled={isBulkDeleting}
                  placeholder={BULK_DELETE_CONFIRM_WORD}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 font-black tracking-widest text-rose-700 focus:ring-2 focus:ring-rose-500/30 outline-none"
                />
              </div>

              {bulkDeleteProgress && (
                <div className="space-y-2" role="status">
                  <p className="text-xs font-bold text-slate-500">
                    {bulkDeleteProgress.stage === 'collect' ? 'Mengumpulkan data' : 'Menghapus'} {bulkDeleteProgress.done.toLocaleString('id-ID')} / {bulkDeleteProgress.total.toLocaleString('id-ID')}...
                  </p>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-rose-600 transition-all"
                      style={{ width: `${bulkDeleteProgress.stage === 'delete' && bulkDeleteProgress.total > 0 ? Math.round((bulkDeleteProgress.done / bulkDeleteProgress.total) * 100) : 5}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              <button type="button" onClick={closeBulkDelete} disabled={isBulkDeleting} className="px-6 py-3 font-bold text-slate-500 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-40">Batal</button>
              <button
                type="submit"
                disabled={isBulkDeleting || bulkDeleteConfirmText.trim().toUpperCase() !== BULK_DELETE_CONFIRM_WORD}
                className="bg-rose-600 hover:bg-rose-700 text-white px-6 py-3 rounded-xl font-black shadow-lg flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isBulkDeleting ? <Loader2 className="animate-spin" size={20} /> : <Trash2 size={20} />}
                HAPUS {totalCount.toLocaleString('id-ID')} DATA
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL BULK REPLACE TIKET */}
      {isReplaceModalOpen && (
        <div className="fixed inset-0 bg-amber-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleBulkReplace} className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-300 border-4 border-amber-500">
            <div className="bg-amber-500 p-6 text-white flex justify-between items-center">
              <div className="flex items-center gap-2">
                <RefreshCw size={24} />
                <h3 className="font-black text-xl uppercase tracking-widest">REPLACE TIKET</h3>
              </div>
              <button type="button" onClick={() => setIsReplaceModalOpen(false)} className="hover:rotate-90 transition-transform"><X size={24} /></button>
            </div>
            
            <div className="p-8 space-y-6">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-700 text-xs font-bold leading-relaxed">
                Fitur ini akan mencari semua baris dengan nomor tiket lama dan menimpanya dengan nomor tiket baru di database secara instan.
              </div>

              <div className="space-y-2">
                <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Nomor Tiket Lama (Salah)</label>
                <input 
                  type="text" required placeholder="Contoh: C-615986"
                  value={oldTicket} onChange={(e) => setOldTicket(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 font-bold text-slate-700 focus:ring-2 focus:ring-amber-500/20 outline-none"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-black text-amber-600 uppercase tracking-widest">Nomor Tiket Baru (Benar)</label>
                <input 
                  type="text" required placeholder="Contoh: C-615984"
                  value={newTicket} onChange={(e) => setNewTicket(e.target.value)}
                  className="w-full bg-amber-50 border border-amber-200 rounded-xl py-3 px-4 font-black text-amber-700 focus:ring-2 focus:ring-amber-500/50 outline-none"
                />
              </div>
            </div>

            <div className="p-6 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              <button type="button" onClick={() => setIsReplaceModalOpen(false)} className="px-6 py-3 font-bold text-slate-500 hover:bg-slate-200 rounded-xl transition-colors">Batal</button>
              <button type="submit" disabled={isReplacing} className="bg-amber-500 hover:bg-amber-600 text-white px-8 py-3 rounded-xl font-black shadow-lg flex items-center gap-2 disabled:opacity-50">
                {isReplacing ? <Loader2 className="animate-spin" size={20}/> : <RefreshCw size={20}/>}
                GANTI SEMUA
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}