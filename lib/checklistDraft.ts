import type { ChecklistItem } from '@/app/page';

// Draft checklist disimpan di localStorage perangkat, per user + jenis checklist + tanggal + gedung,
// supaya isian tidak hilang saat halaman ter-refresh, koneksi putus, atau tidak sengaja keluar dari form.
const DRAFT_PREFIX = 'checklist-draft:v1:';
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type DraftItemState = Pick<ChecklistItem, 'status' | 'notes' | 'tickets' | 'masterTicket' | 'masterNote'>;

export interface ChecklistDraft {
  savedAt: number;
  ticket: string;
  items: Record<string, DraftItemState>;
}

export const getDraftKey = (userId: string, checklistId: string, date: string, building: string) =>
  `${DRAFT_PREFIX}${userId}:${checklistId}:${date}:${building}`;

export const itemHasContent = (item: DraftItemState) =>
  Object.values(item.status || {}).some(Boolean) ||
  Object.values(item.notes || {}).some(v => v && v.trim() !== '') ||
  Object.values(item.tickets || {}).some(v => v && v.trim() !== '') ||
  Boolean(item.masterTicket?.trim()) ||
  Boolean(item.masterNote?.trim());

export const readDraft = (key: string): ChecklistDraft | null => {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.items !== 'object') return null;
    return parsed as ChecklistDraft;
  } catch {
    return null;
  }
};

export const writeDraft = (key: string, draft: ChecklistDraft) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Penyimpanan browser penuh / diblokir: draft hanya hilang, form tetap jalan.
  }
};

export const removeDraft = (key: string) => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // abaikan
  }
};

// Bersihkan draft lama (> 7 hari) supaya localStorage tidak menumpuk.
export const pruneOldDrafts = () => {
  try {
    const now = Date.now();
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DRAFT_PREFIX)) continue;
      const draft = readDraft(key);
      if (!draft || typeof draft.savedAt !== 'number' || now - draft.savedAt > DRAFT_MAX_AGE_MS) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // abaikan
  }
};
