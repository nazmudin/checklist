'use client';

import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Check, X, Loader2, ClipboardCheck, Info } from 'lucide-react';

interface ChecklistFormProps {
  activeChecklist: any;
  currentUser: any;
  date: string;
  setDate: (val: string) => void;
  building: string;
  setBuilding: (val: string) => void;
  ticket: string;
  setTicket: (val: string) => void;
  assets: any[];
  formItems: any[];
  setFormItems: React.Dispatch<React.SetStateAction<any[]>>;
  handleStatusChange: (code: string, checkpoint: string, status: 'OK' | 'Issue') => void;
  isSubmitting: boolean;
  handleSubmit: (e: React.FormEvent) => void;
  setView: (v: any) => void;
}

export default function ChecklistForm({
  activeChecklist, currentUser, date, setDate, building, setBuilding, ticket, setTicket,
  assets, formItems, setFormItems, handleStatusChange, isSubmitting, handleSubmit, setView
}: ChecklistFormProps) {
  
  const [todaySubmissions, setTodaySubmissions] = useState<any[]>([]);
  const [pendingIssues, setPendingIssues] = useState<any[]>([]);

  useEffect(() => {
    const fetchData = async () => {
      if (!activeChecklist || !building) return;
      const targetTable = activeChecklist.id === 'cctv' ? 'logs' : 'logs_ac';

      // 1. Ambil Submissions Hari Ini
      const { data: todayData } = await supabase
        .from(targetTable)
        .select('building, inspector_name, daily_ticket, submission_date')
        .eq('submission_date', date);
      
      if (todayData) {
        const uniqueSubs = Array.from(new Set(todayData.map(d => d.building)))
          .map(b => todayData.find(d => d.building === b));
        setTodaySubmissions(uniqueSubs);
      }

      // 2. Ambil PENDING ISSUES (LOGIKA ANTI-ZOMBIE & GROUPING)
      const { data: recentLogs } = await supabase
        .from(targetTable)
        .select('asset_code, asset_name, checkpoint, status, notes, daily_ticket, submission_date, ticket_number')
        .eq('building', building)
        .order('id', { ascending: false }) 
        .limit(300);

      if (recentLogs) {
        const latestStatusMap = new Map();

        recentLogs.forEach(log => {
          const uniqueKey = `${log.asset_code}-${log.checkpoint}`;
          if (!latestStatusMap.has(uniqueKey)) {
            latestStatusMap.set(uniqueKey, log);
          }
        });

        const realPendingIssues = Array.from(latestStatusMap.values())
          .filter(log => log.status === 'Issue');

        const groupedIssuesMap = new Map();
        realPendingIssues.forEach(log => {
          if (!groupedIssuesMap.has(log.asset_code)) {
            groupedIssuesMap.set(log.asset_code, {
              ...log,
              bad_checkpoints: [log.checkpoint] 
            });
          } else {
            groupedIssuesMap.get(log.asset_code).bad_checkpoints.push(log.checkpoint);
          }
        });

        const finalGroupedIssues = Array.from(groupedIssuesMap.values()).slice(0, 10);
        setPendingIssues(finalGroupedIssues);
      }
    };

    fetchData();
  }, [date, activeChecklist, building, isSubmitting]);

  if (!activeChecklist) return null;

  const submittedBuildings = todaySubmissions.map(sub => sub.building);
  const filteredItems = formItems.filter(item => item.building === building);

  // LOGIKA VALIDASI KETAT
  const isAllChecked = filteredItems.length > 0 && filteredItems.every(item => 
    activeChecklist.checkpoints.every((cp: string) => 
      item.status[cp] === 'OK' || item.status[cp] === 'Issue'
    )
  );

  const availableBuildings = [...new Set(assets.map(a => a.building))];
  const isAllBuildingsSubmitted = availableBuildings.length > 0 && availableBuildings.every(b => submittedBuildings.includes(b as string));
  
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
              value={building} onChange={e => setBuilding(e.target.value)} required
            >
              <option value="">-- Select a Building --</option>
              {availableBuildings.map(b => {
                const isSubmitted = submittedBuildings.includes(b);
                return (
                  <option key={b as string} value={b as string} disabled={isSubmitted} className={isSubmitted ? "text-slate-400 bg-slate-50" : ""}>
                    {b as string} {isSubmitted ? '(Sudah Submit)' : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="text-xs font-black text-slate-700 uppercase tracking-widest block mb-2">Daily Ticket Number <span className="text-red-500">*</span></label>
            <input type="text" placeholder="e.g. R-123456" className="w-full bg-white border border-slate-300 rounded-xl py-3 px-4 font-bold focus:ring-2 focus:ring-[#00005C]/20 outline-none" value={ticket} onChange={e => setTicket(e.target.value)} required />
          </div>
        </div>
      </div>

      {/* SECTION PENDING ISSUES */}
      {building && pendingIssues.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-3xl p-6 animate-in slide-in-from-top duration-500">
          <div className="flex items-center gap-2 text-rose-600 mb-4">
            <Info size={20} strokeWidth={2.5} />
            <h3 className="font-black text-sm uppercase tracking-widest text-rose-700">Pending Issues in {building}</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pendingIssues.map((issue, idx) => (
              <div key={idx} className="bg-white border border-rose-100 rounded-2xl p-4 shadow-sm">
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[10px] font-black bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md uppercase">
                    {issue.asset_code}
                  </span>
                  <span className="text-[9px] font-bold text-slate-400 italic">{issue.submission_date}</span>
                </div>
                <p className="text-xs font-black text-slate-800 mb-1">{issue.asset_name}</p>
                <div className="mb-3">
                  <div className="flex flex-wrap gap-1.5 mt-1">
                  {/* Logika Pintar: Ambil jumlah checkpoint dari sistem yang sedang aktif */}
                    {issue.bad_checkpoints.length >= activeChecklist.checkpoints.length ? (
                      <span className="text-[10px] font-black bg-rose-600 text-white px-2.5 py-1 rounded-md uppercase shadow-sm flex items-center gap-1">
                        {activeChecklist.id === 'cctv' ? 'CAMERA' : 'DEVICE'} OFFLINE
                      </span>
                    ) : (
                      issue.bad_checkpoints.map((cp: string, i: number) => (
                        <span key={i} className="text-[9px] font-black bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md border border-rose-200">
                          {cp}
                        </span>
                      ))
                    )}
                  </div>
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                  <p className="text-[9px] text-slate-500 font-medium leading-relaxed italic">
                    "{issue.notes || 'No notes provided'}"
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
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. TODAY'S SUBMISSIONS */}
      <div className="bg-slate-50 border border-slate-200 rounded-3xl p-6">
        <div className="flex items-center gap-2 mb-4 text-[#00005C]"><ClipboardCheck size={20} strokeWidth={2.5} /><h3 className="font-black text-sm uppercase tracking-widest">Today's Submissions</h3></div>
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
          <div className="overflow-x-auto min-h-[300px]">
            <table className="w-full text-left">
              <thead className="bg-[#00005C] text-white">
                <tr>
                  <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest w-[15%]">Asset Code</th>
                  <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest w-[25%]">Asset Name</th>
                  {activeChecklist.checkpoints.map((cp: string) => (<th key={cp} className="px-4 py-4 text-[10px] font-black uppercase tracking-widest text-center">{cp}</th>))}
                </tr>
              </thead>
              {!building ? (
                <tbody><tr><td colSpan={2 + activeChecklist.checkpoints.length} className="text-center py-20"><p className="text-slate-400 font-bold italic text-lg">Please select a building to show assets.</p></td></tr></tbody>
              ) : submittedBuildings.includes(building) ? (
                <tbody>
                  <tr>
                    <td colSpan={2 + activeChecklist.checkpoints.length} className="text-center py-24">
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
                  {filteredItems.map((item, idx) => {
                    
                    // ==========================================
                    // LOGIKA TOTAL FAILURE DETECTOR
                    // ==========================================
                    const totalCheckpoints = activeChecklist.checkpoints.length;
                    const isTotalFailure = 
  activeChecklist.id === 'cctv' && 
  totalCheckpoints > 0 && 
  activeChecklist.checkpoints.every((cp: string) => item.status[cp] === 'Issue');

                    return (
                      <React.Fragment key={`${item.assetCode}-${idx}`}>
                        {/* BARIS UTAMA (ASSET & TOMBOL) */}
                        <tr className="hover:bg-slate-50 transition-colors">
                          <td className="px-6 py-6 border-r border-slate-100"><p className="font-black text-[#00005C] text-sm">{item.assetCode}</p></td>
                          <td className="px-6 py-6 border-r border-slate-100"><p className="text-xs text-slate-500 font-bold">{item.assetName}</p></td>
                          {activeChecklist.checkpoints.map((cp: string) => (
                            <td key={cp} className="px-4 py-6 text-center border-r border-slate-100 align-top">
                              <div className="flex flex-col items-center gap-3">
                                <div className="flex gap-2 bg-slate-50 p-1 rounded-2xl border border-slate-200">
                                  <button type="button" onClick={() => handleStatusChange(item.assetCode, cp, 'OK')} className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${item.status[cp] === 'OK' ? 'bg-emerald-500 text-white shadow-md scale-105' : 'bg-white text-slate-300 hover:bg-slate-100'}`}><Check size={18} strokeWidth={3} /></button>
                                  <button type="button" onClick={() => handleStatusChange(item.assetCode, cp, 'Issue')} className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${item.status[cp] === 'Issue' ? 'bg-rose-500 text-white shadow-md scale-105' : 'bg-white text-slate-300 hover:bg-slate-100'}`}><X size={18} strokeWidth={3} /></button>
                                </div>
                                
                                {/* INPUT INDIVIDUAL: Hanya muncul kalau disilang TAPI belum Total Failure */}
                              {/* INPUT INDIVIDUAL (Akan otomatis dipakai oleh Access Control) */}
{item.status[cp] === 'Issue' && !isTotalFailure && (
  <div className="w-full min-w-[150px] space-y-2 animate-in zoom-in-95">
    <input 
      type="text" 
      placeholder="Ticket..." 
      className="w-full text-[10px] bg-rose-50 border border-rose-200 rounded-lg p-2 focus:ring-0 font-bold text-rose-700"
      // ... value & onChange tetap sama ...
    />
    <textarea 
      placeholder="Note..." 
      className="w-full text-[10px] bg-rose-50 border border-rose-200 rounded-lg p-2 focus:ring-0 font-bold h-12 text-rose-700"
      // ... value & onChange tetap sama ...
    />
  </div>
)}
                              </div>
                            </td>
                          ))}
                        </tr>

                        {/* BARIS MASTER (TOTAL FAILURE): Hanya muncul kalau SEMUA disilang */}
                        {isTotalFailure && (
                          <tr className="bg-rose-50/40">
                            <td colSpan={2 + totalCheckpoints} className="px-6 py-5 border-b border-rose-100">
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
                                      const d = [...formItems]; 
                                      const target = d.find(i => i.assetCode === item.assetCode);
                                      if (target) {
                                        target.masterTicket = val;
                                        if(!target.tickets) target.tickets={};
                                        // Otomatis sebar teks ke seluruh checkpoint di memori state!
                                        activeChecklist.checkpoints.forEach((cp: string) => target.tickets[cp] = val);
                                        setFormItems(d); 
                                      }
                                    }} 
                                  />
                                  <textarea 
                                    placeholder="Input 1 Notes/Catatan untuk semua checkpoint..." 
                                    className="w-full text-xs bg-white border border-rose-200 rounded-xl p-3.5 focus:ring-2 focus:ring-rose-500/30 font-bold h-12 text-rose-700 placeholder-rose-300 shadow-sm outline-none" 
                                    value={item.masterNote || ''} 
                                    onChange={e => { 
                                      const val = e.target.value;
                                      const d = [...formItems]; 
                                      const target = d.find(i => i.assetCode === item.assetCode);
                                      if (target) {
                                        target.masterNote = val;
                                        if(!target.notes) target.notes={};
                                        // Otomatis sebar teks ke seluruh checkpoint di memori state!
                                        activeChecklist.checkpoints.forEach((cp: string) => target.notes[cp] = val);
                                        setFormItems(d); 
                                      }
                                    }} 
                                  />
                                </div>
                              </div>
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

          {/* 4. FOOTER */}
          <div className="bg-slate-50 p-6 border-t border-slate-200 flex flex-col md:flex-row justify-between items-center gap-6">
            <div className="text-xs text-slate-500 font-medium space-y-1">
              <h4 className="font-black text-[#00005C] text-sm mb-2 flex items-center gap-2"><Info size={16}/> Catatan Penting</h4>
              <p>• Lengkapi semua kolom (Inspector, Date, Building, Ticket) sebelum submit.</p>
              <p>• Pilih status (✓ atau X) untuk semua item yang di cek.</p>
              <p className="text-rose-600">• Tombol submit tidak akan aktif sebelum semua item terisi 100%.</p>
            </div>
            
            <button 
              type="submit" 
              disabled={isSubmitting || !building || !isAllChecked} 
              className={`w-full md:w-auto text-white px-10 py-4 rounded-2xl font-black shadow-xl flex justify-center items-center gap-3 transition-all ${isSubmitting || !building || !isAllChecked ? 'bg-slate-300 cursor-not-allowed opacity-50' : 'bg-[#00005C] hover:scale-105 hover:bg-blue-900 active:scale-95'}`}
            >
              {isSubmitting ? <Loader2 className="animate-spin" /> : <Check size={20} strokeWidth={3} />} 
              {isAllChecked ? 'SUBMIT CHECKLIST SEKARANG' : 'LENGKAPI SEMUA ITEM'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}