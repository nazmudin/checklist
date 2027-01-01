'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, UserRound, AlertTriangle } from 'lucide-react';
import { callAdminApi } from '@/lib/adminApi';
import { fetchInspectorNames, type InspectorList } from '@/lib/inspectors';

// Admin · Pengguna: daftar nama yang muncul di dropdown "Inspector Name" untuk akun petugas (non-admin).
export default function InspectorNamesManager() {
  const [list, setList] = useState<InspectorList | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState<'add' | number | null>(null);
  const [notice, setNotice] = useState<{ t: 's' | 'e'; text: string } | null>(null);

  const reload = useCallback(() => fetchInspectorNames().then(setList), []);
  useEffect(() => {
    let ignore = false;
    fetchInspectorNames().then(result => { if (!ignore) setList(result); });
    return () => { ignore = true; };
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.replace(/\s+/g, ' ').trim();
    if (!name) return;
    setBusy('add'); setNotice(null);
    try {
      const res = await callAdminApi<{ success: boolean; message?: string }>('/api/inspectors', { action: 'add', name });
      setNewName('');
      setNotice({ t: 's', text: res.message || `"${name}" ditambahkan.` });
      await reload();
    } catch (err) {
      setNotice({ t: 'e', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Hapus "${name}" dari dropdown Inspector Name?\n\nData checklist yang sudah tersimpan atas nama ini tidak berubah.`)) return;
    setBusy(id); setNotice(null);
    try {
      await callAdminApi('/api/inspectors', { action: 'delete', id });
      setNotice({ t: 's', text: `"${name}" dihapus dari daftar.` });
      await reload();
    } catch (err) {
      setNotice({ t: 'e', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const names = list?.status === 'ready' ? list.names : [];

  return (
    <section className="bg-white rounded-lg border border-line p-4 sm:p-6" aria-labelledby="inspector-names-title">
      <div className="mb-4">
        <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-bdx-blue mb-1.5">Dropdown Inspector Name</p>
        <h4 id="inspector-names-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
          <UserRound size={18} strokeWidth={1.75} className="text-grey-4" /> Nama inspector
          {list?.status === 'ready' && <span className="font-mono text-xs font-medium text-meta">{names.length}</span>}
        </h4>
        <p className="mt-1 text-sm text-text2">
          Akun petugas (non-admin) memilih nama dari daftar ini sebelum submit, karena satu akun bisa dipakai banyak orang.
          Akun admin tetap memakai nama akunnya.
        </p>
      </div>

      {list?.status === 'missing' ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            Tabel nama inspector belum dibuat. Jalankan sekali file <span className="font-mono">supabase/inspectors.sql</span> di
            Supabase (SQL Editor, New query, tempel, Run), lalu muat ulang halaman ini. Sampai saat itu, akun petugas belum bisa submit checklist.
          </span>
        </div>
      ) : (
        <>
          <form onSubmit={handleAdd} className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="new-inspector-name" className="sr-only">Nama inspector baru</label>
            <input
              id="new-inspector-name"
              type="text"
              value={newName}
              maxLength={60}
              onChange={e => setNewName(e.target.value)}
              placeholder="Nama lengkap, mis. Irwan Herdiansyah"
              className="min-w-0 flex-1 rounded-md border border-line-strong bg-white px-4 py-3 font-medium outline-none focus:ring-2 focus:ring-bdx-blue/20"
              disabled={list === null || busy !== null}
            />
            <button
              type="submit"
              disabled={!newName.trim() || busy !== null}
              className="flex items-center justify-center gap-2 rounded-md bg-bdx-blue px-5 py-3 font-medium text-white hover:bg-bdx-blue-hover disabled:opacity-50"
            >
              {busy === 'add' ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Tambah nama
            </button>
          </form>

          {notice && (
            <p role="status" className={`mt-3 text-sm font-medium ${notice.t === 's' ? 'text-emerald-700' : 'text-rose-600'}`}>{notice.text}</p>
          )}

          <div className="mt-4">
            {list === null ? (
              <p className="flex items-center gap-2 text-sm text-text2"><Loader2 size={14} className="animate-spin" /> Memuat daftar...</p>
            ) : list.status === 'error' ? (
              <p className="text-sm text-rose-600">Gagal memuat daftar: {list.message}</p>
            ) : names.length === 0 ? (
              <p className="rounded-md border border-dashed border-line-strong p-4 text-sm text-text2">
                Belum ada nama. Selama daftar kosong, akun petugas belum bisa submit checklist.
              </p>
            ) : (
              <ul className="divide-y divide-line border-y border-line" aria-label="Daftar nama inspector">
                {names.map((row, index) => (
                  <li key={row.id} className="flex items-center gap-3 py-2.5">
                    <span className="w-7 shrink-0 font-mono text-[11px] text-meta" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                    <span className="min-w-0 flex-1 break-words font-medium text-ink">{row.name}</span>
                    <button
                      type="button"
                      onClick={() => handleDelete(row.id, row.name)}
                      disabled={busy !== null}
                      aria-label={`Hapus ${row.name}`}
                      title="Hapus dari daftar"
                      className="shrink-0 rounded-md p-2 text-grey-4 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                    >
                      {busy === row.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} strokeWidth={1.75} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
