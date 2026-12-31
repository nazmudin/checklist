'use client';
import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { Users, Settings, Database, Printer, Menu, X, Plus, Trash2, Search, Loader2, Upload, RotateCcw, KeyRound, Eye, EyeOff, WandSparkles, Files, PenLine, Trophy } from 'lucide-react';
// Import tipe data dari bapaknya (page.tsx)
import { ChecklistType, AppUser } from '@/app/page';
import DataManager from '@/components/DataManager';
import InspectorNamesManager from '@/components/InspectorNamesManager';
import { callAdminApi, generateReadablePassword } from '@/lib/adminApi';
import { isImageDataUrl, prepareUploadedSignature, readStoredSignature } from '@/lib/signatureImage';
import SignaturePadModal from '@/components/SignaturePadModal';
import InspectorStats from '@/components/InspectorStats';

interface AdminDashboardProps {
  currentUser: AppUser | null;
  checklistTypes: ChecklistType[];
}

const REPORT_LOGO_STORAGE_KEY = 'checklist-report-logo-data-url';
const REPORT_LOGO_NAME_STORAGE_KEY = 'checklist-report-logo-name';
const FINDING_STATUS_STORAGE_KEY = 'checklist-finding-status-map';
const REVIEWED_BY_NAME_STORAGE_KEY = 'checklist-reviewed-by-name';
const APPROVED_BY_NAME_STORAGE_KEY = 'checklist-approved-by-name';
const INCLUDE_FINDING_STORAGE_KEY = 'checklist-report-include-finding';
const SIGNATURE_STORAGE_KEYS = {
  reviewed: 'checklist-reviewed-by-signature',
  approved: 'checklist-approved-by-signature',
} as const;
type SignatureRole = keyof typeof SIGNATURE_STORAGE_KEYS;
const MAX_REPORT_LOGO_SIZE = 2 * 1024 * 1024;

type AdminView = 'users' | 'items' | 'data' | 'reports' | 'stats';
const ADMIN_NAV: { id: AdminView; label: string; icon: typeof Users }[] = [
  { id: 'users', label: 'Pengguna', icon: Users },
  { id: 'items', label: 'Item', icon: Settings },
  { id: 'data', label: 'Data Purging', icon: Database },
  { id: 'reports', label: 'Cetak Laporan', icon: Printer },
  { id: 'stats', label: 'Statistik Petugas', icon: Trophy },
];

const escapeHtmlAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const escapeHtmlText = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const REPORT_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const REPORT_MONTH_LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const FINDING_STATUS_OPTIONS = ['Pending', 'Closed'] as const;

type FindingSystemType = 'cctv' | 'access';
type FindingStatus = typeof FINDING_STATUS_OPTIONS[number];

interface FindingRow {
  id: number | string;
  system: FindingSystemType;
  submission_date: string;
  building: string;
  asset_code: string;
  asset_name: string;
  issue: string;
  ticket_number: string;
  notes: string;
  status_issue: FindingStatus;
}

interface FindingLogRow {
  id: number | string;
  submission_date?: string | null;
  building?: string | null;
  asset_code?: string | null;
  asset_name?: string | null;
  checkpoint?: string | null;
  status?: string | null;
  ticket_number?: string | null;
  notes?: string | null;
}

const getFindingStatusKey = (system: FindingSystemType, id: number | string) => `${system}:${id}`;
const getFindingTableName = (system: FindingSystemType) => system === 'cctv' ? 'logs' : 'logs_ac';
const getReportSystemLabel = (system: FindingSystemType) => system === 'cctv' ? 'CCTV' : 'Access Control';
const getPrintedBuildingText = (buildingFilter: string) => buildingFilter === 'all' ? 'ALL BUILDINGS' : buildingFilter.toUpperCase();
const getFindingBuildingName = (system: FindingSystemType, buildingText: string) => {
  const withoutSystemPrefix = system === 'cctv'
    ? buildingText.replace(/^cctv\s+/i, '')
    : buildingText.replace(/^access\s+control\s+/i, '').replace(/^access\s+/i, '');

  return withoutSystemPrefix.replace(/\bDRC\s+(\d+)\b/gi, 'DRC$1');
};
const getDailyChecklistTitle = (system: FindingSystemType, buildingText: string) => {
  const systemLabel = getReportSystemLabel(system);
  const buildingName = getFindingBuildingName(system, buildingText);

  return buildingName
    ? `Daily Checklist ${systemLabel} ${buildingName}`
    : `Daily Checklist ${systemLabel}`;
};
const getFindingLogKey = (row: FindingLogRow) => `${row.building || ''}|${row.asset_code || ''}|${row.checkpoint || ''}`;
const DEFAULT_FINDING_ISSUES: Record<FindingSystemType, string[]> = {
  cctv: ['Focus & Lens Clarity', 'Time Sync', 'Playback', 'Live View'],
  access: ['Connection'],
};
const getFindingGroupKey = (row: FindingLogRow) => [
  row.submission_date || '',
  row.building || '',
  row.asset_code || '',
  row.asset_name || '',
  row.ticket_number || '',
  row.notes || '',
].join('|');
const chunkItems = <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));
const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

const buildAutoFindingStatuses = (rows: FindingLogRow[]) => {
  const autoStatuses: Record<string, FindingStatus> = {};
  const lastIssueByAssetCheckpoint = new Map<string, number | string>();

  rows.forEach(row => {
    const rowId = row.id;
    const findingKey = getFindingLogKey(row);

    if (row.status === 'Issue') {
      autoStatuses[String(rowId)] = 'Pending';
      lastIssueByAssetCheckpoint.set(findingKey, rowId);
      return;
    }

    if (row.status === 'OK') {
      const lastIssueId = lastIssueByAssetCheckpoint.get(findingKey);
      if (lastIssueId !== undefined) {
        autoStatuses[String(lastIssueId)] = 'Closed';
        lastIssueByAssetCheckpoint.delete(findingKey);
      }
    }
  });

  return autoStatuses;
};

const formatFindingIssue = (
  system: FindingSystemType,
  checkpoints: string[],
  expectedCheckpoints: string[]
) => {
  const uniqueCheckpoints = Array.from(new Set(checkpoints.map(cp => cp.trim()).filter(Boolean)));
  const normalizedIssues = new Set(uniqueCheckpoints.map(cp => cp.toLowerCase()));
  const isCameraOffline = system === 'cctv'
    && expectedCheckpoints.length > 0
    && expectedCheckpoints.every(cp => normalizedIssues.has(cp.toLowerCase()));

  if (isCameraOffline) return 'Camera Offline';
  return uniqueCheckpoints.join(', ') || '-';
};

const buildFindingRows = (
  issueRows: FindingLogRow[],
  system: FindingSystemType,
  autoStatuses: Record<string, FindingStatus>,
  manualStatuses: Record<string, FindingStatus>,
  expectedCheckpoints: string[]
) => {
  const groupedFindings = new Map<string, { firstRow: FindingLogRow; statusIds: string[]; checkpoints: string[] }>();

  issueRows.forEach(row => {
    const groupKey = getFindingGroupKey(row);
    const currentGroup = groupedFindings.get(groupKey);

    if (currentGroup) {
      currentGroup.statusIds.push(String(row.id));
      if (row.checkpoint) currentGroup.checkpoints.push(row.checkpoint);
    } else {
      groupedFindings.set(groupKey, { firstRow: row, statusIds: [String(row.id)], checkpoints: row.checkpoint ? [row.checkpoint] : [] });
    }
  });

  return Array.from(groupedFindings.entries()).map(([groupKey, group]) => {
    const statusKey = getFindingStatusKey(system, groupKey);
    const autoStatus = group.statusIds.every(id => autoStatuses[id] === 'Closed') ? 'Closed' : 'Pending';
    const row = group.firstRow;

    return {
      id: groupKey,
      system,
      submission_date: row.submission_date || '',
      building: row.building || '',
      asset_code: row.asset_code || '',
      asset_name: row.asset_name || '',
      issue: formatFindingIssue(system, group.checkpoints, expectedCheckpoints),
      ticket_number: row.ticket_number || '',
      notes: row.notes || '',
      status_issue: manualStatuses[statusKey] || autoStatus,
    };
  });
};

const formatReportDate = (dateString: string) => {
  if (!dateString) return '-';
  const [year, month, day] = dateString.split('-');
  const monthName = REPORT_MONTH_NAMES[Number(month) - 1] || month;
  if (!year || !month || !day) return dateString;
  return `${day} ${monthName} ${year}`;
};

// ===================== Cetak laporan: model + renderer bersama =====================
// Markup halaman laporan bulanan & Finding Form dipakai bersama oleh cetak satuan dan
// export gabungan (laporan + Finding Form, per gedung), jadi tampilannya selalu identik.

interface MonthlyLogRow {
  id: number | string;
  submission_date: string;
  building?: string | null;
  asset_code: string;
  asset_name?: string | null;
  checkpoint: string;
  status?: string | null;
  inspector_name?: string | null;
  ticket_number?: string | null;
  notes?: string | null;
}

interface MonthlyAssetEntry {
  code: string;
  name?: string | null;
  cp: string;
  days: Record<number, string>;
}

interface MonthlyReportModel {
  type: FindingSystemType;
  year: number;
  monthName: string;
  lastDay: number;
  printedBuildingText: string;
  reportSystemLabel: string;
  reportDocumentTitle: string;
  reportLogoHtml: string;
  reportDays: number[];
  dayColumnWidth: string;
  assetsMap: Record<string, MonthlyAssetEntry>;
  dailyInitials: Record<number, string>;
  sortedCheckpoints: string[];
  assetChunks: string[][];
}

interface FindingReportModel {
  reportTitle: string;
  monthName: string;
  findingYear: number;
  printedBuildingText: string;
  dailyChecklistTitle: string;
  findingLogoHtml: string;
  reviewedByName: string;
  approvedByName: string;
  reviewedBySignatureHtml: string;
  approvedBySignatureHtml: string;
  rowChunks: FindingRow[][];
}

interface FindingSignatureSettings {
  logoDataUrl: string;
  reviewedByName: string;
  approvedByName: string;
  reviewedBySignature: string;
  approvedBySignature: string;
}

// Gambar tanda tangan mengisi area kosong di atas garis "____" (tinggi 22mm, lebar 48mm),
// rata bawah agar menempel di garis. Tanpa tanda tangan area tetap kosong seperti semula.
const renderSignatureImage = (dataUrl: string, label: string) => (isImageDataUrl(dataUrl)
  ? `<img src="${escapeHtmlAttribute(dataUrl)}" alt="${escapeHtmlAttribute(label)}" style="display:block;width:100%;height:100%;object-fit:contain;object-position:center bottom;" />`
  : '');

const fetchMonthlyLogs = async (
  type: FindingSystemType,
  month: number,
  year: number,
  buildingFilter: string,
  onProgress?: (rowCount: number) => void
) => {
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${String(month).padStart(2, '0')}-${lastDay}`;
  const tableName = type === 'cctv' ? 'logs' : 'logs_ac';

  let allData: MonthlyLogRow[] = []; let hasMore = true; let from = 0; const step = 1000;
  while (hasMore) {
    let query = supabase.from(tableName).select('*').gte('submission_date', startDate).lte('submission_date', endDate).order('asset_code', { ascending: true }).order('id', { ascending: true }).range(from, from + step - 1);
    if (buildingFilter !== 'all') query = query.eq('building', buildingFilter);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    if (data && data.length > 0) { allData = [...allData, ...data]; from += step; if (data.length < step) hasMore = false; } else { hasMore = false; }
    onProgress?.(allData.length);
  }
  return allData;
};

const MONTHLY_REPORT_HEAD_ASSETS = `<script src="https://cdn.tailwindcss.com"></script>
         <style>
            @media print { 
              .no-print { display: none; } 
              @page { size: A4 landscape; margin: 0; } 
              body { -webkit-print-color-adjust: exact; margin: 0; padding: 0; }
              .page-container { 
                margin: 0 !important; 
                box-shadow: none !important; 
                border: none !important; 
                page-break-after: always; 
              }
              /* Mencegah halaman kosong di paling akhir */
              .page-container:last-child {
                page-break-after: auto;
              }
            } 
            body { font-family: Arial, sans-serif; background: #f3f4f6; margin: 0; padding: 0; } 
            table { border-collapse: collapse; width: 100%; table-layout: fixed; } 
           /* Style dasar untuk semua tabel */
td, th { 
  border: 1px solid black; 
  font-size: 7px; 
  text-align: center; 
  overflow: hidden; 
} 

/* Khusus untuk tabel Access: Kunci tinggi barisnya */
.table-access td, .table-access th {
  height: 24px;
  line-height: 1.1;
}
            .vertical-text { writing-mode: vertical-rl; transform: rotate(180deg); margin: auto; padding: 2px 0;} 
            .bg-header { background-color: #e5e7eb !important; } 
            .page-container { 
              background: white; 
              width: 297mm; 
              height: 209mm; /* Dikurangi 1mm biar aman dari tumpah */
              padding: 10mm; 
              margin: 10mm auto; 
              position: relative; 
              box-sizing: border-box; /* KUNCI RAHASIA: Memaksa padding tetap di dalam 209mm */
            } 
          </style>`;

const buildMonthlyReportModel = (
  allData: MonthlyLogRow[],
  month: number,
  year: number,
  type: FindingSystemType,
  buildingFilter: string,
  logoDataUrl: string
): MonthlyReportModel => {
  const lastDay = new Date(year, month, 0).getDate();
  const monthName = REPORT_MONTH_NAMES[month - 1];
  const printedBuildingText = getPrintedBuildingText(buildingFilter);
  const reportSystemLabel = getReportSystemLabel(type);
  const reportDocumentTitle = `Laporan ${reportSystemLabel} (${monthName}) (${printedBuildingText})`;
  const reportLogoHtml = logoDataUrl
    ? `<img src="${escapeHtmlAttribute(logoDataUrl)}" alt="Logo laporan" style="display: block; max-width: 100%; max-height: 48px; object-fit: contain;" />`
    : '<span class="text-4xl font-black text-blue-900 tracking-tighter">BDx</span>';
  const reportDays = Array.from({ length: lastDay }, (_, i) => i + 1);
  const dayColumnWidth = `${(70 / lastDay).toFixed(3)}%`;

  const assetsMap: Record<string, MonthlyAssetEntry> = {}; const allCheckpoints = new Set<string>(); const dailyInitials: Record<number, string> = {};
  allData.forEach(row => {
    const day = parseInt(row.submission_date.split('-')[2]); const key = `${row.asset_code}-${row.checkpoint}`;
    allCheckpoints.add(row.checkpoint);
    if (!dailyInitials[day] && row.inspector_name) dailyInitials[day] = row.inspector_name.substring(0, 3).toUpperCase();
    if (!assetsMap[key]) assetsMap[key] = { code: row.asset_code, name: row.asset_name, cp: row.checkpoint, days: {} };
    assetsMap[key].days[day] = row.status === 'OK' ? '✓' : (row.status === 'Issue' ? 'X' : '-');
  });

  const uniqueAssetCodes = Array.from(new Set(allData.map(r => r.asset_code)));
  const sortedCheckpoints = Array.from(allCheckpoints).sort();
  // Jumlah aset per halaman berdasarkan tipenya
  const itemsPerPage = type === 'access' ? 21 : 10;
  const assetChunks = chunkItems(uniqueAssetCodes, itemsPerPage);

  return {
    type, year, monthName, lastDay, printedBuildingText, reportSystemLabel, reportDocumentTitle, reportLogoHtml,
    reportDays, dayColumnWidth, assetsMap, dailyInitials, sortedCheckpoints, assetChunks,
  };
};

// pageOffset/totalPages dipakai saat laporan digabung dengan Finding Form (nomor halaman berlanjut).
const renderMonthlyReportPages = (model: MonthlyReportModel, pageOffset = 0, totalPages = model.assetChunks.length) => {
  const {
    type, year, monthName, lastDay, printedBuildingText, reportSystemLabel, reportLogoHtml,
    reportDays, dayColumnWidth, assetsMap, dailyInitials, sortedCheckpoints, assetChunks,
  } = model;

  return assetChunks.map((chunk, pageIdx) => `
            <div class="page-container page-break shadow-xl border border-gray-300">
              <div class="flex border border-black mb-1">
                <div class="w-[15%] p-2 flex items-center justify-center border-r border-black">${reportLogoHtml}</div>
                <div class="w-[65%] p-2 flex items-center justify-center font-bold text-lg border-r border-black text-center">Daily Checklist ${escapeHtmlText(reportSystemLabel)}</div>
                <div class="w-[20%] flex flex-col text-[8px]">
                  <div class="flex flex-1 border-b border-black">
                    <div class="w-[35%] px-2 flex items-center font-bold border-r border-black">Location</div>
                    <div class="w-[65%] px-2 flex items-center">: CGK4</div>
                  </div>
                  <div class="flex flex-1 border-b border-black">
                    <div class="w-[35%] px-2 flex items-center font-bold border-r border-black">Date</div>
                    <div class="w-[65%] px-2 flex items-center">: ${monthName} ${year}</div>
                  </div>
                  <div class="px-2 flex items-center flex-1">Internal</div>
                </div>
              </div>
              <div class="text-[9px] mb-1 font-bold">Building : &nbsp;&nbsp;&nbsp;&nbsp;${printedBuildingText}</div>
              <table class="${type === 'access' ? 'table-access' : ''}">
                <thead>
                  <tr class="bg-header font-bold"><th rowspan="3" class="w-[8%]">Asset Code</th><th rowspan="3" class="w-[12%]">Asset Name</th><th rowspan="3" class="w-[10%]">Checkpoint</th><th colspan="${lastDay}" class="py-1">Date & Initial</th></tr>
                  <tr class="bg-header font-bold">${reportDays.map(day => `<th style="width: ${dayColumnWidth};">${String(day).padStart(2, '0')}</th>`).join('')}</tr>
                  <tr class="bg-header font-bold h-8">${reportDays.map(day => { const init = dailyInitials[day] || ''; return `<th><div class="vertical-text">${init}</div></th>`; }).join('')}</tr>
                </thead>
                <tbody>
                  ${chunk.map((code: string) => {
                    return sortedCheckpoints.map((cp, cpIdx) => {
                      const entry: Partial<MonthlyAssetEntry> & { days: Record<number, string> } = assetsMap[`${code}-${cp}`] || { days: {} }; const isLast = cpIdx === sortedCheckpoints.length - 1; const rBorder = isLast ? 'border-b-1 border-black' : '';
                      return `<tr>${cpIdx === 0 ? `<td rowspan="${sortedCheckpoints.length}" class="font-bold border-b-1 border-black">${code}</td><td rowspan="${sortedCheckpoints.length}" class="text-left px-1 border-b-1 border-black font-medium">${entry.name || '---'}</td>` : ''}<td class="text-left px-1 ${rBorder}">${cp}</td>${reportDays.map(day => `<td class="${rBorder} font-bold text-gray-700">${entry.days[day] || '-'}</td>`).join('')}</tr>`;
                    }).join('');
                  }).join('')}
                </tbody>
              </table>
              <div style="position: absolute; bottom: 10mm; right: 10mm;" class="text-right text-[9px] font-bold">
  <p class="text-gray-400">Page ${pageOffset + pageIdx + 1} of ${totalPages}</p>
</div>
            </div>
          `).join('');
};

const FINDING_REPORT_STYLE = `<style>
            @media print {
              .no-print { display: none; }
              @page { size: A4 landscape; margin: 0; }
              body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .page { margin: 0 !important; box-shadow: none !important; page-break-after: always; }
              .page:last-child { page-break-after: auto; }
            }
            body { margin: 0; padding: 0; background: #f3f4f6; font-family: Arial, sans-serif; color: #111827; }
            .page { width: 297mm; height: 209mm; padding: 10mm; margin: 10mm auto; background: white; box-sizing: border-box; position: relative; }
            .header { display: grid; grid-template-columns: 15% 65% 20%; border: 1px solid #111827; min-height: 16mm; }
            .logo { display: flex; align-items: center; justify-content: center; border-right: 1px solid #111827; padding: 2mm; }
            .logo-text { font-size: 30px; line-height: 1; font-weight: 900; color: #1f2a44; letter-spacing: -2px; }
            .title { display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 700; color: #111827; }
            .meta { border-left: 1px solid #111827; font-size: 7px; }
            .meta-row { display: grid; grid-template-columns: 35% 65%; min-height: 5.3mm; border-bottom: 1px solid #111827; }
            .meta-row:last-child { border-bottom: none; }
            .meta-row-full { display: flex; align-items: center; min-height: 5.3mm; border-bottom: none; }
            .meta-label { padding: 1mm; font-weight: 700; border-right: 1px solid #111827; }
            .meta-value { padding: 1mm; }
            .meta-label-full { padding: 1mm; font-weight: 700; }
            .subhead { display: grid; grid-template-columns: 74mm 1fr; column-gap: 5mm; margin: 2mm 0 2mm; align-items: center; }
            .info-grid { display: grid; grid-template-columns: 35mm 39mm; font-size: 8px; line-height: 1.2; border: 1px solid #111827; }
            .info-label { background: #e5e7eb; padding: 2mm; border-right: 1px solid #111827; border-bottom: 1px solid #111827; display: flex; align-items: center; }
            .info-value { padding: 2mm; border-bottom: 1px solid #111827; display: flex; align-items: center; }
            .info-grid div:nth-last-child(-n+2) { border-bottom: none; }
            .finding-title { font-size: 19px; color: #4b5563; font-weight: 500; text-align: left; }
            table { width: 100%; border-collapse: collapse; table-layout: fixed; }
            th, td { border: 1px solid #374151; padding: 1.2mm; font-size: 7px; line-height: 1.2; vertical-align: middle; overflow-wrap: anywhere; }
            th { background: #e5e7eb; text-align: left; font-weight: 500; }
            td { text-align: center; }
            .notes { text-align: center; }
            .signature-row { position: absolute; left: 24mm; right: 24mm; bottom: 10mm; display: flex; justify-content: space-between; font-size: 8px; }
            .signature-box { width: 48mm; text-align: center; }
            .signature-space { height: 22mm; }
            .signature-name { margin-top: 1.5mm; font-weight: 500; min-height: 4mm; }
            .page-no { position: absolute; right: 8mm; bottom: 5mm; color: #9ca3af; font-size: 7px; font-weight: 700; }
          </style>`;

const buildFindingReportModel = (
  rows: FindingRow[],
  system: FindingSystemType,
  month: number,
  year: number,
  buildingFilter: string,
  { logoDataUrl, reviewedByName, approvedByName, reviewedBySignature, approvedBySignature }: FindingSignatureSettings
): FindingReportModel => {
  const monthName = REPORT_MONTH_NAMES[month - 1];
  const printedBuildingText = getPrintedBuildingText(buildingFilter);
  const systemLabel = getReportSystemLabel(system);
  const dailyChecklistTitle = getDailyChecklistTitle(system, printedBuildingText);
  const reportTitle = `Finding Form ${systemLabel} (${monthName}) (${printedBuildingText})`;
  const findingLogoHtml = logoDataUrl
    ? `<img src="${escapeHtmlAttribute(logoDataUrl)}" alt="Logo laporan" style="display:block;max-width:100%;max-height:44px;object-fit:contain;" />`
    : '<span class="logo-text">BDx</span>';
  const rowChunks = rows.length > 0 ? chunkItems(rows, 18) : [[] as FindingRow[]];

  return {
    reportTitle, monthName, findingYear: year, printedBuildingText, dailyChecklistTitle, findingLogoHtml, reviewedByName, approvedByName,
    reviewedBySignatureHtml: renderSignatureImage(reviewedBySignature, 'Tanda tangan Reviewed by'),
    approvedBySignatureHtml: renderSignatureImage(approvedBySignature, 'Tanda tangan Approved by'),
    rowChunks,
  };
};

// Blok tanda tangan (Reviewed by / Approved by) hanya dicetak di halaman terakhir Finding Form.
const renderFindingReportPages = (model: FindingReportModel, pageOffset = 0, totalPages = model.rowChunks.length) => {
  const {
    monthName, findingYear, printedBuildingText, dailyChecklistTitle, findingLogoHtml, reviewedByName, approvedByName,
    reviewedBySignatureHtml, approvedBySignatureHtml, rowChunks,
  } = model;

  return rowChunks.map((chunk, pageIdx) => `
            <div class="page">
              <div class="header">
                <div class="logo">${findingLogoHtml}</div>
                <div class="title">${escapeHtmlText(dailyChecklistTitle)}</div>
                <div class="meta">
                  <div class="meta-row"><div class="meta-label">Location</div><div class="meta-value">: CGK4</div></div>
                  <div class="meta-row"><div class="meta-label">Date</div><div class="meta-value">: ${escapeHtmlText(monthName)} ${findingYear}</div></div>
                  <div class="meta-row-full"><div class="meta-label-full">Internal</div></div>
                </div>
              </div>
              <div class="subhead">
                <div class="info-grid">
                  <div class="info-label">building</div><div class="info-value">${escapeHtmlText(printedBuildingText)}</div>
                  <div class="info-label">status</div><div class="info-value">Issue</div>
                </div>
                <div class="finding-title">Finding Form</div>
              </div>
              <table>
                <thead>
                  <tr>
                    <th style="width: 11%;">Submission Date</th>
                    <th style="width: 13%;">Asset Code</th>
                    <th style="width: 17%;">Asset Name</th>
                    <th style="width: 13%;">Issue</th>
                    <th style="width: 11%;">Ticket Number</th>
                    <th style="width: 27%; text-align: center;">notes</th>
                    <th style="width: 8%; text-align: center;">Status Issue</th>
                  </tr>
                </thead>
                <tbody>
                  ${chunk.length === 0
                    ? '<tr><td colspan="7" style="height: 8mm; font-weight: 500;">There were no issues in this building during this period</td></tr>'
                    : chunk.map(row => `
                      <tr>
                        <td>${escapeHtmlText(formatReportDate(row.submission_date))}</td>
                        <td>${escapeHtmlText(row.asset_code || '-')}</td>
                        <td>${escapeHtmlText(row.asset_name || '-')}</td>
                        <td>${escapeHtmlText(row.issue || '-')}</td>
                        <td>${escapeHtmlText(row.ticket_number || '-')}</td>
                        <td class="notes">${escapeHtmlText(row.notes || '-')}</td>
                        <td>${escapeHtmlText(row.status_issue)}</td>
                      </tr>
                    `).join('')
                  }
                </tbody>
              </table>
              ${pageIdx === rowChunks.length - 1 ? `<div class="signature-row">
                <div class="signature-box">
                  <div>Reviewed by</div>
                  <div class="signature-space">${reviewedBySignatureHtml}</div>
                  <div>____________________</div>
                  <div class="signature-name">${escapeHtmlText(reviewedByName || '')}</div>
                </div>
                <div class="signature-box">
                  <div>Approved by</div>
                  <div class="signature-space">${approvedBySignatureHtml}</div>
                  <div>____________________</div>
                  <div class="signature-name">${escapeHtmlText(approvedByName || '')}</div>
                </div>
              </div>` : ''}
              <div class="page-no">Page ${pageOffset + pageIdx + 1} of ${totalPages}</div>
            </div>
          `).join('');
};

// Data laporan bulanan sudah diurutkan server per asset_code lalu id. Sort stabil per tanggal
// menghasilkan urutan (submission_date, asset_code, id) = urutan query "Muat Finding", sehingga
// status otomatis & urutan baris Finding Form sama persis dengan cetak Finding Form biasa.
const deriveFindingRowsFromLogs = (
  logs: MonthlyLogRow[],
  system: FindingSystemType,
  manualStatuses: Record<string, FindingStatus>,
  expectedCheckpoints: string[]
) => {
  const chronological = [...logs].sort((a, b) => (a.submission_date < b.submission_date ? -1 : a.submission_date > b.submission_date ? 1 : 0));
  return buildFindingRows(
    chronological.filter(row => row.status === 'Issue'),
    system,
    buildAutoFindingStatuses(chronological),
    manualStatuses,
    expectedCheckpoints
  );
};

interface ReportBundle {
  building: string;
  title: string;
  monthlyPagesHtml: string;
  monthlyPageCount: number;
  findingPagesHtml: string | null;
  findingPageCount: number;
}

const REPORT_LOADING_HTML = `<html><head><title>Menyiapkan laporan...</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f3f4f6;font-family:Arial,sans-serif;color:#0f172a;"><div style="background:#fff;border-radius:16px;padding:28px 40px;box-shadow:0 12px 32px rgba(15,23,42,.12);text-align:center;"><div style="font-size:18px;font-weight:900;color:#00005C;">Menyiapkan laporan...</div><div id="rb-progress" style="margin-top:8px;font-size:13px;color:#475569;">Mengambil data dari server</div></div></body></html>`;

// Finding Form punya CSS sendiri yang bentrok dengan Tailwind/CSS laporan bulanan. Halamannya
// dirender di dalam Shadow DOM supaya gayanya terisolasi dan hasil cetaknya sama dengan cetak satuan.
const FINDING_SHADOW_HOST_STYLE = '<style>:host { all: initial; display: block; font-family: Arial, sans-serif; color: #111827; } @media print { :host { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>';

const REPORT_BUNDLE_STYLE = `<style>
            .rb-toolbar { position: sticky; top: 0; z-index: 50; width: 297mm; margin: 0 auto; padding-top: 8mm; font-family: Arial, sans-serif; color: #0f172a; }
            .rb-panel { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14); padding: 16px 20px; }
            .rb-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
            .rb-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; }
            .rb-heading { margin-top: 2px; font-size: 18px; font-weight: 900; color: #00005C; }
            .rb-sub { margin-top: 2px; font-size: 12px; color: #475569; }
            .rb-btn { border: 0; border-radius: 12px; font-family: inherit; font-weight: 800; cursor: pointer; }
            .rb-btn:disabled { opacity: 0.5; cursor: wait; }
            .rb-btn-primary { background: #00005C; color: #ffffff; padding: 12px 20px; font-size: 13px; white-space: nowrap; }
            .rb-btn-small { background: #e0e7ff; color: #00005C; padding: 6px 12px; font-size: 12px; white-space: nowrap; }
            .rb-list { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; max-height: 92px; overflow-y: auto; }
            .rb-item { display: flex; align-items: center; gap: 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 4px 4px 4px 12px; font-size: 12px; }
            .rb-item-name { background: none; border: 0; padding: 0; font: inherit; font-weight: 700; color: #0f172a; cursor: pointer; }
            .rb-item-name:hover { text-decoration: underline; }
            .rb-item-pages { color: #64748b; }
            .rb-status { display: block; margin-top: 12px; font-size: 12px; color: #475569; }
            .rb-note { margin-top: 6px; font-size: 12px; color: #b45309; }
            .rb-bundle { scroll-margin-top: 190px; }
            .rb-bundle-label { width: 297mm; margin: 12mm auto 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-family: Arial, sans-serif; font-size: 13px; color: #0f172a; }
            .rb-bundle-index { display: inline-block; margin-right: 6px; padding: 2px 8px; border-radius: 999px; background: #00005C; color: #ffffff; font-size: 11px; font-weight: 800; }
            .rb-bundle-meta { margin-left: 6px; color: #64748b; }
            @media print {
              .rb-toolbar, .rb-bundle-label, .rb-print-hidden { display: none !important; }
              body:not(.rb-solo) .rb-bundle + .rb-bundle { break-before: page; }
            }
          </style>`;

// Skrip di jendela cetak: memasang Shadow DOM Finding Form, lalu tombol cetak per gedung.
// Saat satu gedung dicetak, gedung lain disembunyikan dan judul dokumen diganti sehingga
// "Save as PDF" otomatis memberi nama file sesuai gedung.
const REPORT_BUNDLE_SCRIPT = `<script>
(function () {
  var hosts = document.querySelectorAll('.rb-finding-host');
  for (var h = 0; h < hosts.length; h++) {
    var tpl = hosts[h].querySelector('template');
    if (tpl && !hosts[h].shadowRoot) hosts[h].attachShadow({ mode: 'open' }).appendChild(tpl.content.cloneNode(true));
  }
  var bundles = Array.prototype.slice.call(document.querySelectorAll('.rb-bundle'));
  var baseTitle = document.title;
  var busy = false;
  var statusEl = document.getElementById('rb-status');
  function setStatus(text) { if (statusEl) statusEl.textContent = text; }
  function setButtonsDisabled(disabled) {
    var buttons = document.querySelectorAll('[data-rb-print], [data-rb-print-all]');
    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = disabled;
  }
  function printBundle(index, done) {
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      window.removeEventListener('afterprint', finish);
      for (var i = 0; i < bundles.length; i++) bundles[i].classList.remove('rb-print-hidden');
      document.body.classList.remove('rb-solo');
      document.title = baseTitle;
      setTimeout(done, 400);
    }
    for (var i = 0; i < bundles.length; i++) bundles[i].classList.toggle('rb-print-hidden', i !== index);
    document.body.classList.add('rb-solo');
    document.title = bundles[index].getAttribute('data-rb-title') || baseTitle;
    window.addEventListener('afterprint', finish);
    window.print();
    setTimeout(finish, 1000);
  }
  function run(indexes) {
    if (busy || !indexes.length) return;
    busy = true;
    setButtonsDisabled(true);
    var position = 0;
    (function next() {
      if (position >= indexes.length) {
        busy = false;
        setButtonsDisabled(false);
        setStatus(indexes.length > 1 ? 'Selesai: dialog cetak sudah dibuka untuk ' + indexes.length + ' gedung.' : 'Selesai.');
        return;
      }
      var index = indexes[position++];
      setStatus('Mencetak ' + position + ' dari ' + indexes.length + ': ' + bundles[index].getAttribute('data-rb-building'));
      printBundle(index, next);
    })();
  }
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var jump = target.closest('[data-rb-jump]');
    if (jump) {
      var bundle = bundles[Number(jump.getAttribute('data-rb-jump'))];
      if (bundle) bundle.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    var single = target.closest('[data-rb-print]');
    if (single) { run([Number(single.getAttribute('data-rb-print'))]); return; }
    if (target.closest('[data-rb-print-all]')) run(bundles.map(function (_, i) { return i; }));
  });
})();
</script>`;

const describeBundlePages = (bundle: ReportBundle) => bundle.findingPagesHtml === null
  ? `${bundle.monthlyPageCount} hal.`
  : `${bundle.monthlyPageCount} hal. laporan + ${bundle.findingPageCount} hal. Finding Form`;

const buildReportBundleDocument = ({ documentTitle, heading, bundles, notes, includeFinding }: {
  documentTitle: string;
  heading: string;
  bundles: ReportBundle[];
  notes: string[];
  includeFinding: boolean;
}) => {
  const isMulti = bundles.length > 1;
  const toolbarHtml = isMulti ? `
          <div class="no-print rb-toolbar">
            <div class="rb-panel">
              <div class="rb-panel-head">
                <div>
                  <div class="rb-eyebrow">Export per gedung</div>
                  <div class="rb-heading">${escapeHtmlText(heading)}</div>
                  <div class="rb-sub">${bundles.length} gedung &middot; ${includeFinding ? 'Finding Form ada di akhir laporan setiap gedung' : 'Tanpa Finding Form'}</div>
                </div>
                <button type="button" class="rb-btn rb-btn-primary" data-rb-print-all>CETAK SEMUA GEDUNG (${bundles.length} PDF)</button>
              </div>
              <div class="rb-list">
                ${bundles.map((bundle, i) => `<div class="rb-item"><button type="button" class="rb-item-name" data-rb-jump="${i}">${escapeHtmlText(bundle.building)}</button><span class="rb-item-pages">${bundle.monthlyPageCount + bundle.findingPageCount} hal.</span><button type="button" class="rb-btn rb-btn-small" data-rb-print="${i}">Cetak</button></div>`).join('')}
              </div>
              <span id="rb-status" class="rb-status" role="status">Dialog cetak terbuka untuk tiap gedung secara berurutan. Pilih &quot;Save as PDF&quot;; nama file otomatis sesuai gedung.</span>
              ${notes.map(note => `<div class="rb-note">${escapeHtmlText(note)}</div>`).join('')}
            </div>
          </div>` : '';

  const bundlesHtml = bundles.map((bundle, i) => {
    const labelHtml = isMulti
      ? `<div class="no-print rb-bundle-label"><div><span class="rb-bundle-index">${i + 1}/${bundles.length}</span><b>${escapeHtmlText(bundle.building)}</b><span class="rb-bundle-meta">${describeBundlePages(bundle)}</span></div><button type="button" class="rb-btn rb-btn-small" data-rb-print="${i}">Cetak PDF gedung ini</button></div>`
      : '';
    const findingHtml = bundle.findingPagesHtml === null
      ? ''
      : `<div class="rb-finding-host"><template>${FINDING_SHADOW_HOST_STYLE}${FINDING_REPORT_STYLE}<div class="rb-finding-pages">${bundle.findingPagesHtml}</div></template></div>`;
    return `
          <section class="rb-bundle" id="rb-bundle-${i}" data-rb-title="${escapeHtmlAttribute(bundle.title)}" data-rb-building="${escapeHtmlAttribute(bundle.building)}">${labelHtml}${bundle.monthlyPagesHtml}${findingHtml}</section>`;
  }).join('');

  const singlePrintButton = isMulti
    ? ''
    : '<div class="fixed bottom-6 right-6 no-print"><button onclick="window.print()" class="bg-[#00005C] text-white px-10 py-4 rounded-2xl font-black shadow-2xl scale-110">CETAK PDF A4</button></div>';

  return `
      <html>
        <head>
          <title>${escapeHtmlText(documentTitle)}</title>
          ${MONTHLY_REPORT_HEAD_ASSETS}
          ${REPORT_BUNDLE_STYLE}
        </head>
        <body>${toolbarHtml}${bundlesHtml}
          ${singlePrintButton}
          ${REPORT_BUNDLE_SCRIPT}
        </body>
      </html>
    `;
};

export default function AdminDashboard({ currentUser, checklistTypes }: AdminDashboardProps) {
  const [adminView, setAdminView] = useState<AdminView>('users');
  const activeNavLabel = ADMIN_NAV.find((item) => item.id === adminView)?.label || '';
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [cctvBuildings, setCctvBuildings] = useState<string[]>([]);
  const [accessBuildings, setAccessBuildings] = useState<string[]>([]);
  const [reportLogoDataUrl, setReportLogoDataUrl] = useState('');
  const [reportLogoName, setReportLogoName] = useState('');
  const [reviewedByName, setReviewedByName] = useState('');
  const [approvedByName, setApprovedByName] = useState('');
  // Tanda tangan Reviewed by / Approved by (data URL PNG, disimpan di browser seperti logo & nama)
  const [signatures, setSignatures] = useState<Record<SignatureRole, string>>(() => ({
    reviewed: readStoredSignature(SIGNATURE_STORAGE_KEYS.reviewed),
    approved: readStoredSignature(SIGNATURE_STORAGE_KEYS.approved),
  }));
  const [signaturePadFor, setSignaturePadFor] = useState<SignatureRole | null>(null);
  const [findingType, setFindingType] = useState<FindingSystemType>('cctv');
  const [findingBuilding, setFindingBuilding] = useState('all');
  const [findingMonth, setFindingMonth] = useState(() => new Date().getMonth() + 1);
  const [findingYear, setFindingYear] = useState(() => new Date().getFullYear());
  const [findingRows, setFindingRows] = useState<FindingRow[]>([]);
  const [findingStatuses, setFindingStatuses] = useState<Record<string, FindingStatus>>({});
  const [isLoadingFindings, setIsLoadingFindings] = useState(false);
  const [hasLoadedFindings, setHasLoadedFindings] = useState(false);
  // Default pilihan laporan bulanan = bulan & tahun berjalan (sebelumnya selalu Januari 2026)
  const [defaultReportPeriod] = useState(() => {
    const now = new Date();
    return { month: now.getMonth() + 1, year: now.getFullYear() };
  });

  // State untuk Loading PDF
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<string | null>(null);
  // Gabungkan Finding Form di akhir laporan bulanan (default aktif, disimpan di browser)
  const [includeFindingInReport, setIncludeFindingInReport] = useState(() => (
    typeof window === 'undefined' || window.localStorage.getItem(INCLUDE_FINDING_STORAGE_KEY) !== '0'
  ));
  
  // State Add User
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'staff'>('staff');
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  // State Reset Password (admin mengganti password user yang lupa)
  const [resetTarget, setResetTarget] = useState<{ id: string; name: string } | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // State Purging Data
  const [delStartDate, setDelStartDate] = useState('');
  const [delEndDate, setDelEndDate] = useState('');
  const [delType, setDelType] = useState('all');
  const [isDeletingLogs, setIsDeletingLogs] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<{count: number, data: any[]} | null>(null);

  const loadAllUsers = useCallback(async () => {
    if (currentUser?.role !== 'admin') return;
    const { data, error } = await supabase.from('user_profiles').select('*');
    if (!error && data) setAllUsers(data);
  }, [currentUser]);

  useEffect(() => { loadAllUsers(); }, [loadAllUsers]);

  useEffect(() => {
    setReportLogoDataUrl(window.localStorage.getItem(REPORT_LOGO_STORAGE_KEY) || '');
    setReportLogoName(window.localStorage.getItem(REPORT_LOGO_NAME_STORAGE_KEY) || '');
    setReviewedByName(window.localStorage.getItem(REVIEWED_BY_NAME_STORAGE_KEY) || '');
    setApprovedByName(window.localStorage.getItem(APPROVED_BY_NAME_STORAGE_KEY) || '');
    const savedFindingStatuses = window.localStorage.getItem(FINDING_STATUS_STORAGE_KEY);
    if (savedFindingStatuses) {
      try {
        const parsedStatuses = JSON.parse(savedFindingStatuses);
        if (parsedStatuses && typeof parsedStatuses === 'object') {
          setFindingStatuses(parsedStatuses);
        }
      } catch {
        window.localStorage.removeItem(FINDING_STATUS_STORAGE_KEY);
      }
    }
  }, []);

  useEffect(() => {
    // Fungsi khusus buat narik nama gedung dari dua tabel berbeda
    const fetchDropdownBuildings = async () => {
      // 1. Tarik CCTV
      const { data: cctvData } = await supabase.from('assets').select('building');
      if (cctvData) {
        const uniqueCCTV = Array.from(new Set(cctvData.map(item => item.building))).filter(Boolean).sort();
        setCctvBuildings(uniqueCCTV as string[]);
      }

      // 2. Tarik Access Control
      const { data: accessData } = await supabase.from('assets_ac').select('building');
      if (accessData) {
        const uniqueAccess = Array.from(new Set(accessData.map(item => item.building))).filter(Boolean).sort();
        setAccessBuildings(uniqueAccess as string[]);
      }
    };

    fetchDropdownBuildings();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault(); setIsCreatingUser(true);
    try {
      const data = await callAdminApi('/api/create-user', { username: newUsername, fullName: newFullName, password: newPassword, role: newRole, allowedChecklists: ['access', 'cctv'] });
      alert(data.message); setShowAddUserModal(false);
      setNewUsername(''); setNewFullName(''); setNewPassword(''); setNewRole('staff'); loadAllUsers();
    } catch (err: any) { alert("Gagal menambahkan user: " + err.message); } finally { setIsCreatingUser(false); }
  };

  const handlePreviewLogs = async () => {
    if (!delStartDate || !delEndDate) { alert("Pilih tanggal!"); return; }
    setIsPreviewing(true); setPreviewResult(null);
    try {
      let totalCount = 0; let combinedData: any[] = [];
      const fetchLogsFromTable = async (tableName: string, typeLabel: string) => {
        const { data, count, error } = await supabase.from(tableName).select('id, submission_date, asset_name, status', { count: 'exact' })
          .gte('submission_date', delStartDate).lte('submission_date', delEndDate).limit(10000);
        if (error) throw error;
        if (data && count !== null) { totalCount += count; combinedData = [...combinedData, ...data.map(item => ({ ...item, checklist_type: typeLabel }))]; }
      };
      if (delType === 'access' || delType === 'all') await fetchLogsFromTable('logs_ac', 'access');
      if (delType === 'cctv' || delType === 'all') await fetchLogsFromTable('logs', 'cctv');
      setPreviewResult({ count: totalCount, data: combinedData });
    } catch (err: any) { alert("Gagal: " + err.message); } finally { setIsPreviewing(false); }
  };

  const handleDeleteLogs = async () => {
    if (!delStartDate || !delEndDate) return;
    if (!window.confirm("Yakin MENGHAPUS PERMANEN?")) return;
    setIsDeletingLogs(true);
    try {
      const data = await callAdminApi('/api/delete-logs', { startDate: delStartDate, endDate: delEndDate, checklistType: delType });
      alert("SUKSES: " + data.message); setDelStartDate(''); setDelEndDate(''); setPreviewResult(null);
    } catch (err: any) { alert("Gagal: " + err.message); } finally { setIsDeletingLogs(false); }
  };

  const openResetPassword = (user: { id: string; full_name?: string }) => {
    setResetTarget({ id: user.id, name: user.full_name || 'User' });
    setResetPasswordValue('');
    setResetPasswordConfirm('');
    setShowResetPassword(false);
  };

  const closeResetPassword = () => {
    if (isResettingPassword) return;
    setResetTarget(null);
    setResetPasswordValue('');
    setResetPasswordConfirm('');
  };

  const handleGenerateResetPassword = () => {
    const generated = generateReadablePassword();
    setResetPasswordValue(generated);
    setResetPasswordConfirm(generated);
    setShowResetPassword(true);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPasswordValue.length < 6) { alert('Password minimal 6 karakter.'); return; }
    if (resetPasswordValue !== resetPasswordConfirm) { alert('Konfirmasi password tidak sama.'); return; }

    setIsResettingPassword(true);
    try {
      await callAdminApi('/api/reset-password', { userId: resetTarget.id, newPassword: resetPasswordValue });
      alert(`Password ${resetTarget.name} berhasil direset.\n\nPassword baru: ${resetPasswordValue}\n\nBerikan password ini ke yang bersangkutan secara langsung.`);
      setResetTarget(null);
      setResetPasswordValue('');
      setResetPasswordConfirm('');
    } catch (err: unknown) {
      alert('Gagal reset password: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsResettingPassword(false);
    }
  };

  const handleReportLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Pilih file gambar untuk logo.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_REPORT_LOGO_SIZE) {
      alert('Ukuran logo maksimal 2 MB.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;

      setReportLogoDataUrl(reader.result);
      setReportLogoName(file.name);
      try {
        window.localStorage.setItem(REPORT_LOGO_STORAGE_KEY, reader.result);
        window.localStorage.setItem(REPORT_LOGO_NAME_STORAGE_KEY, file.name);
      } catch {
        alert('Logo dipakai untuk sesi ini, tapi gagal disimpan di browser.');
      }
    };
    reader.onerror = () => alert('Gagal membaca file logo.');
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleResetReportLogo = () => {
    setReportLogoDataUrl('');
    setReportLogoName('');
    window.localStorage.removeItem(REPORT_LOGO_STORAGE_KEY);
    window.localStorage.removeItem(REPORT_LOGO_NAME_STORAGE_KEY);
  };

  const handleReviewedByNameChange = (value: string) => {
    setReviewedByName(value);
    window.localStorage.setItem(REVIEWED_BY_NAME_STORAGE_KEY, value);
  };

  const handleApprovedByNameChange = (value: string) => {
    setApprovedByName(value);
    window.localStorage.setItem(APPROVED_BY_NAME_STORAGE_KEY, value);
  };

  const saveSignature = (role: SignatureRole, dataUrl: string) => {
    setSignatures(prev => ({ ...prev, [role]: dataUrl }));
    try {
      if (dataUrl) window.localStorage.setItem(SIGNATURE_STORAGE_KEYS[role], dataUrl);
      else window.localStorage.removeItem(SIGNATURE_STORAGE_KEYS[role]);
    } catch {
      alert('Tanda tangan dipakai untuk sesi ini, tapi gagal disimpan di browser.');
    }
  };

  const handleSignatureUpload = async (role: SignatureRole, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      saveSignature(role, await prepareUploadedSignature(file));
    } catch (err: unknown) {
      alert('Gagal memakai gambar tanda tangan: ' + getErrorMessage(err));
    }
  };

  const handleRemoveSignature = (role: SignatureRole) => {
    if (!window.confirm('Hapus tanda tangan ini dari laporan?')) return;
    saveSignature(role, '');
  };

  const findingPrintSettings: FindingSignatureSettings = {
    logoDataUrl: reportLogoDataUrl,
    reviewedByName,
    approvedByName,
    reviewedBySignature: signatures.reviewed,
    approvedBySignature: signatures.approved,
  };

  const resetFindingRows = () => {
    setFindingRows([]);
    setHasLoadedFindings(false);
  };

  const loadFindingRows = async () => {
    setIsLoadingFindings(true);
    setHasLoadedFindings(false);

    try {
      const startDate = `${findingYear}-${String(findingMonth).padStart(2, '0')}-01`;
      const lastDay = new Date(findingYear, findingMonth, 0).getDate();
      const endDate = `${findingYear}-${String(findingMonth).padStart(2, '0')}-${lastDay}`;
      const tableName = getFindingTableName(findingType);

      let allRows: FindingLogRow[] = [];
      let hasMore = true;
      let from = 0;
      const step = 1000;

      while (hasMore) {
        let query = supabase
          .from(tableName)
          .select('id, submission_date, building, asset_code, asset_name, checkpoint, ticket_number, notes, status')
          .gte('submission_date', startDate)
          .lte('submission_date', endDate)
          .order('submission_date', { ascending: true })
          .order('asset_code', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + step - 1);

        if (findingBuilding !== 'all') query = query.eq('building', findingBuilding);

        const { data, error } = await query;
        if (error) throw error;

        if (data && data.length > 0) {
          allRows = [...allRows, ...data];
          from += step;
          if (data.length < step) hasMore = false;
        } else {
          hasMore = false;
        }
      }

      const autoFindingStatuses = buildAutoFindingStatuses(allRows);
      const expectedIssueCheckpoints = checklistTypes.find(type => type.id === findingType)?.checkpoints || DEFAULT_FINDING_ISSUES[findingType];
      const mappedRows = buildFindingRows(
        allRows.filter(row => row.status === 'Issue'),
        findingType,
        autoFindingStatuses,
        findingStatuses,
        expectedIssueCheckpoints
      );

      setFindingRows(mappedRows);
      setHasLoadedFindings(true);
    } catch (err: unknown) {
      alert('Gagal mengambil data finding: ' + getErrorMessage(err));
    } finally {
      setIsLoadingFindings(false);
    }
  };

  const handleFindingStatusChange = (row: FindingRow, status: FindingStatus) => {
    const statusKey = getFindingStatusKey(row.system, row.id);
    const nextStatuses = { ...findingStatuses, [statusKey]: status };

    setFindingStatuses(nextStatuses);
    setFindingRows(prev => prev.map(item => (
      item.system === row.system && String(item.id) === String(row.id)
        ? { ...item, status_issue: status }
        : item
    )));

    try {
      window.localStorage.setItem(FINDING_STATUS_STORAGE_KEY, JSON.stringify(nextStatuses));
    } catch {
      alert('Status tersimpan untuk sesi ini, tapi gagal disimpan di browser.');
    }
  };

  const generateFindingReport = () => {
    if (!hasLoadedFindings) {
      alert('Muat data finding terlebih dahulu.');
      return;
    }

    const findingModel = buildFindingReportModel(findingRows, findingType, findingMonth, findingYear, findingBuilding, findingPrintSettings);

    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>${escapeHtmlText(findingModel.reportTitle)}</title>
          ${FINDING_REPORT_STYLE}
        </head>
        <body>
          ${renderFindingReportPages(findingModel)}
          <div class="no-print" style="position: fixed; right: 24px; bottom: 24px;">
            <button onclick="window.print()" style="background:#00005C;color:white;border:0;border-radius:14px;padding:16px 36px;font-weight:900;box-shadow:0 18px 45px rgba(15,23,42,.3);cursor:pointer;">CETAK PDF A4</button>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

const generateMonthlyReport = async (month: number, year: number, type: 'cctv' | 'access', buildingFilter: string) => {
    let allData: MonthlyLogRow[];
    try {
      allData = await fetchMonthlyLogs(type, month, year, buildingFilter);
    } catch (err: unknown) { alert("Gagal narik data: " + getErrorMessage(err)); return; }
    if (allData.length === 0) { alert(`Data kosong!`); return; }

    const monthlyModel = buildMonthlyReportModel(allData, month, year, type, buildingFilter, reportLogoDataUrl);

    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>${escapeHtmlText(monthlyModel.reportDocumentTitle)}</title>
          ${MONTHLY_REPORT_HEAD_ASSETS}
        </head>
        <body>
          ${renderMonthlyReportPages(monthlyModel)}
          <div class="fixed bottom-6 right-6 no-print"><button onclick="window.print()" class="bg-[#00005C] text-white px-10 py-4 rounded-2xl font-black shadow-2xl scale-110">CETAK PDF A4</button></div>
        </body>
      </html>
    `); printWindow.document.close();
  };

  // Laporan bulanan + Finding Form dalam 1 dokumen (Finding Form di halaman terakhir), bisa
  // untuk satu pilihan gedung atau semua gedung sekaligus dengan 1 PDF per gedung.
  const generateReportBundle = async ({ month, year, type, buildingFilter, perBuilding, includeFinding }: {
    month: number;
    year: number;
    type: FindingSystemType;
    buildingFilter: string;
    perBuilding: boolean;
    includeFinding: boolean;
  }) => {
    // Jendela dibuka langsung saat klik (sebelum menunggu data) agar tidak diblokir pop-up blocker.
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Pop-up diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.');
      return;
    }
    printWindow.document.write(REPORT_LOADING_HTML);
    printWindow.document.close();
    const showProgress = (text: string) => {
      if (printWindow.closed) return;
      const progressEl = printWindow.document.getElementById('rb-progress');
      if (progressEl) progressEl.textContent = text;
    };

    let allData: MonthlyLogRow[];
    try {
      allData = await fetchMonthlyLogs(type, month, year, buildingFilter, count => showProgress(`Mengambil data... ${count.toLocaleString('id-ID')} baris`));
    } catch (err: unknown) {
      printWindow.close();
      alert('Gagal narik data: ' + getErrorMessage(err));
      return;
    }
    if (printWindow.closed) return;
    if (allData.length === 0) {
      printWindow.close();
      alert('Data kosong!');
      return;
    }

    showProgress('Menyusun halaman...');
    const monthName = REPORT_MONTH_NAMES[month - 1];
    const systemLabel = getReportSystemLabel(type);
    const expectedIssueCheckpoints = checklistTypes.find(item => item.id === type)?.checkpoints || DEFAULT_FINDING_ISSUES[type];
    const groups: { building: string; rows: MonthlyLogRow[] }[] = [];
    const notes: string[] = [];

    if (perBuilding) {
      const rowsByBuilding = new Map<string, MonthlyLogRow[]>();
      let rowsWithoutBuilding = 0;
      allData.forEach(row => {
        if (!row.building) { rowsWithoutBuilding += 1; return; }
        const buildingRows = rowsByBuilding.get(row.building);
        if (buildingRows) buildingRows.push(row); else rowsByBuilding.set(row.building, [row]);
      });
      const knownBuildings = type === 'cctv' ? cctvBuildings : accessBuildings;
      const orderedBuildings = [
        ...knownBuildings.filter(b => rowsByBuilding.has(b)),
        ...Array.from(rowsByBuilding.keys()).filter(b => !knownBuildings.includes(b)).sort(),
      ];
      orderedBuildings.forEach(b => groups.push({ building: b, rows: rowsByBuilding.get(b) || [] }));

      const buildingsWithoutData = knownBuildings.filter(b => !rowsByBuilding.has(b));
      if (buildingsWithoutData.length > 0) notes.push(`Tidak ada data ${monthName} ${year}, tidak dicetak: ${buildingsWithoutData.join(', ')}`);
      if (rowsWithoutBuilding > 0) notes.push(`${rowsWithoutBuilding} baris data tanpa nama gedung tidak ikut dicetak.`);
    } else {
      groups.push({ building: buildingFilter, rows: allData });
    }

    if (groups.length === 0) {
      printWindow.close();
      alert('Data kosong!');
      return;
    }

    const bundles: ReportBundle[] = groups.map(group => {
      const monthlyModel = buildMonthlyReportModel(group.rows, month, year, type, group.building, reportLogoDataUrl);
      const findingModel = includeFinding
        ? buildFindingReportModel(
          deriveFindingRowsFromLogs(group.rows, type, findingStatuses, expectedIssueCheckpoints),
          type, month, year, group.building, findingPrintSettings
        )
        : null;
      const monthlyPageCount = monthlyModel.assetChunks.length;
      const findingPageCount = findingModel ? findingModel.rowChunks.length : 0;
      const totalPages = monthlyPageCount + findingPageCount;

      return {
        building: group.building === 'all' ? 'Semua Gedung' : group.building,
        title: includeFinding
          ? `Laporan & Finding Form ${systemLabel} (${monthName}) (${monthlyModel.printedBuildingText})`
          : monthlyModel.reportDocumentTitle,
        monthlyPagesHtml: renderMonthlyReportPages(monthlyModel, 0, totalPages),
        monthlyPageCount,
        findingPagesHtml: findingModel ? renderFindingReportPages(findingModel, monthlyPageCount, totalPages) : null,
        findingPageCount,
      };
    });

    const documentHtml = buildReportBundleDocument({
      documentTitle: bundles.length === 1 ? bundles[0].title : `Laporan ${systemLabel} (${monthName}) (Per Gedung)`,
      heading: `Laporan ${systemLabel} \u00b7 ${monthName} ${year}`,
      bundles,
      notes,
      includeFinding,
    });

    if (printWindow.closed) return;
    printWindow.document.open();
    printWindow.document.write(documentHtml);
    printWindow.document.close();
  };

// Fungsi jembatan untuk handle tombol klik dan animasi loading
  const handleGeneratePdfClick = async (type: 'cctv' | 'access', mode: 'selected' | 'per-building' = 'selected') => {
    // Ambil nilai dari inputan HTML
    const month = parseInt((document.getElementById(`month-${type}`) as HTMLSelectElement).value);
    const year = parseInt((document.getElementById(`year-${type}`) as HTMLInputElement).value);
    const building = (document.getElementById(`bldg-${type}`) as HTMLSelectElement).value;

    if (mode === 'selected' && !includeFindingInReport) {
      setIsGeneratingPdf(type); // Nyalakan loading untuk tombol ini
      // Tunggu proses narik data ribuan baris selesai
      await generateMonthlyReport(month, year, type, building);
      setIsGeneratingPdf(null); // Matikan loading
      return;
    }

    setIsGeneratingPdf(mode === 'per-building' ? `${type}:per-building` : type);
    try {
      await generateReportBundle({
        month,
        year,
        type,
        buildingFilter: mode === 'per-building' ? 'all' : building,
        perBuilding: mode === 'per-building',
        includeFinding: includeFindingInReport,
      });
    } finally {
      setIsGeneratingPdf(null);
    }
  };

  const handleIncludeFindingChange = (checked: boolean) => {
    setIncludeFindingInReport(checked);
    try {
      window.localStorage.setItem(INCLUDE_FINDING_STORAGE_KEY, checked ? '1' : '0');
    } catch {
      // Preferensi tetap berlaku untuk sesi ini.
    }
  };
  return (
    <div className="relative min-h-[80vh] flex flex-col md:flex-row bg-canvas rounded-lg overflow-hidden border border-line">
      <div className="md:hidden bg-white border-b border-line px-4 py-3 flex items-center justify-between gap-3 z-20">
        <div className="min-w-0">
          <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-bdx-blue">Panel Admin · {String(Math.max(1, ADMIN_NAV.findIndex(n => n.id === adminView) + 1)).padStart(2, '0')}</p>
          <p className="font-semibold text-ink truncate">{activeNavLabel}</p>
        </div>
        <button onClick={() => setIsSidebarOpen(true)} aria-label="Buka menu admin" aria-expanded={isSidebarOpen} className="p-2 border border-line rounded-md text-grey-4"><Menu size={22} strokeWidth={1.75} /></button>
      </div>
      <div className={`absolute md:relative z-40 inset-y-0 left-0 w-64 md:w-56 lg:w-64 shrink-0 bg-white border-r border-line transform transition-transform duration-300 ease-in-out ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}>
        <div className="p-4 lg:p-5">
          <div className="flex justify-between items-center mb-6 px-2"><h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-meta">Panel Admin</h2><button onClick={() => setIsSidebarOpen(false)} aria-label="Tutup menu admin" className="md:hidden p-1 text-grey-3 hover:text-ink"><X size={22} strokeWidth={1.75} /></button></div>
          <ul className="border-t border-line">
            {ADMIN_NAV.map(({ id, label, icon: Icon }, index) => (
              <li key={id} className="border-b border-line"><button onClick={() => { setAdminView(id); setIsSidebarOpen(false); }} aria-current={adminView === id ? 'page' : undefined} className={`group w-full flex items-center gap-3 px-2 py-3.5 text-left text-sm transition-colors ${adminView === id ? 'text-bdx-blue font-semibold' : 'text-grey-4 font-medium hover:text-ink'}`}><span aria-hidden="true" className={`font-mono text-[11px] ${adminView === id ? 'text-bdx-blue' : 'text-meta'}`}>{String(index + 1).padStart(2, '0')}</span><span className="flex-1">{label}</span><Icon size={18} strokeWidth={1.5} className={adminView === id ? 'text-bdx-blue' : 'text-grey-3 group-hover:text-grey-4'} /></button></li>
            ))}
          </ul>
        </div>
      </div>
      {isSidebarOpen && <div className="absolute inset-0 bg-black/40 z-[35] md:hidden" onClick={() => setIsSidebarOpen(false)} />}
      
      <div className="flex-1 min-w-0 p-4 sm:p-6 lg:p-10 overflow-y-auto">
        {/* USERS */}
        {adminView === 'users' && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="hidden md:block font-mono text-[11px] font-medium uppercase tracking-wider text-bdx-blue mb-1.5">Admin · 01</p><h3 className="text-2xl font-semibold tracking-tight text-ink">Kelola Pengguna</h3>
                <p className="text-sm text-text2">{allUsers.length} akun terdaftar. Tambah user baru atau reset password yang lupa.</p>
              </div>
              <button onClick={() => setShowAddUserModal(true)} className="self-start sm:self-auto bg-bdx-blue text-white px-5 py-3 rounded-md font-medium flex items-center gap-2 hover:bg-bdx-blue-hover whitespace-nowrap"><Plus size={18} /> Tambah User</button>
            </div>
            {/* Layar lebar: tabel */}
            <div className="hidden lg:block bg-white rounded-lg p-4 border border-line">
              <table className="w-full text-left text-sm"><thead className="text-grey-4 text-[10px] uppercase font-medium tracking-wider font-mono border-b border-ink"><tr><th className="px-5 py-3">Nama</th><th className="px-5 py-3">Role</th><th className="px-5 py-3">Akses</th><th className="px-5 py-3 text-right ">Aksi</th></tr></thead><tbody className="divide-y divide-line">{allUsers.map((user) => (<tr key={user.id} className="hover:bg-canvas/50"><td className="px-5 py-3.5 font-medium text-ink">{user.full_name}</td><td className="px-5 py-3.5"><span className={`px-2 py-1 rounded-md text-xs font-medium uppercase font-mono ${user.role === 'admin' ? 'bg-bdx-lime/30 text-ink' : 'bg-bdx-blue/5 text-bdx-blue'}`}>{user.role}</span></td><td className="px-5 py-3.5"><div className="flex flex-wrap gap-1.5">{user.allowed_checklists?.map((cl: string) => <span key={cl} className="px-2 py-1 bg-grey-1 rounded text-[10px] font-medium uppercase font-mono">{cl}</span>)}</div></td><td className="px-5 py-3.5 text-right"><button onClick={() => openResetPassword(user)} title="Reset password user ini" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white text-grey-4 border border-line-strong text-xs font-medium hover:border-bdx-blue hover:text-bdx-blue transition-colors"><KeyRound size={14} /> Reset Password</button></td></tr>))}</tbody></table>
            </div>
            {/* HP & tablet: kartu */}
            <ul className="lg:hidden space-y-2">
              {allUsers.map((user) => (
                <li key={user.id} className="bg-white rounded-lg border border-line p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink break-words">{user.full_name}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-medium uppercase font-mono ${user.role === 'admin' ? 'bg-bdx-lime/30 text-ink' : 'bg-bdx-blue/5 text-bdx-blue'}`}>{user.role}</span>
                        {user.allowed_checklists?.map((cl: string) => <span key={cl} className="px-2 py-0.5 bg-grey-1 rounded-md text-[10px] font-medium uppercase text-grey-4 font-mono">{cl}</span>)}
                      </div>
                    </div>
                    <button onClick={() => openResetPassword(user)} title="Reset password user ini" aria-label={`Reset password ${user.full_name || 'user'}`} className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-md bg-white text-grey-4 border border-line-strong text-xs font-medium hover:border-bdx-blue hover:text-bdx-blue transition-colors"><KeyRound size={14} /> Reset</button>
                  </div>
                </li>
              ))}
            </ul>

            {/* Nama untuk dropdown Inspector Name di akun petugas */}
            <InspectorNamesManager />
          </div>
        )}
{adminView === 'items' && (
          // HAPUS KODE LAMA YANG ADA DI SINI, LALU GANTI JADI:
          <DataManager />
        )}
        {/* DATA PURGING */}
        {adminView === 'data' && (
          <div className="space-y-6 animate-in fade-in duration-500">
            <div>
              <p className="hidden md:block font-mono text-[11px] font-medium uppercase tracking-wider text-bdx-blue mb-1.5">Admin · 03</p><h3 className="text-2xl font-semibold tracking-tight text-ink">Hapus Data Log</h3>
              <p className="text-sm text-text2">Bersihkan log checklist lama berdasarkan rentang tanggal. Klik Scan Data dulu untuk melihat jumlahnya sebelum dihapus permanen.</p>
            </div>
            <div className="bg-white rounded-lg p-5 sm:p-8 max-w-3xl border border-rose-100">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 mb-4 sm:mb-6">
                <div><label className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">Dari</label><input type="date" value={delStartDate} onChange={(e) => { setDelStartDate(e.target.value); setPreviewResult(null); }} className="w-full bg-canvas rounded-md p-4 font-medium border-none" /></div>
                <div><label className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">Sampai</label><input type="date" value={delEndDate} onChange={(e) => { setDelEndDate(e.target.value); setPreviewResult(null); }} className="w-full bg-canvas rounded-md p-4 font-medium border-none" /></div>
              </div>
              <label htmlFor="purge-category" className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">Kategori</label>
              <select id="purge-category" value={delType} onChange={(e) => { setDelType(e.target.value); setPreviewResult(null); }} className="w-full bg-canvas rounded-md p-4 font-medium border-none mb-4">
                <option value="all">Semua Kategori</option><option value="access">Access Control</option><option value="cctv">CCTV</option>
              </select>
              {!previewResult ? (
                <button onClick={handlePreviewLogs} disabled={isPreviewing} className="w-full bg-bdx-blue text-white p-5 rounded-lg font-semibold flex justify-center gap-2">{isPreviewing ? <Loader2 className="animate-spin" /> : <Search size={20} />} Scan Data</button>
              ) : (
                <div className="mt-4 bg-night text-white rounded-lg p-6 border-4 border-rose-500/30">
                  <p className="text-3xl sm:text-5xl font-semibold mb-6">{previewResult.count} Data Ditemukan</p>
                  <div className="flex gap-4"><button onClick={() => setPreviewResult(null)} className="flex-1 border border-grey-5 p-4 rounded-md font-medium hover:bg-grey-5">Batal</button><button onClick={handleDeleteLogs} disabled={isDeletingLogs || previewResult.count === 0} className="flex-[2] bg-rose-600 p-4 rounded-md font-semibold">{isDeletingLogs ? <Loader2 className="animate-spin" /> : 'Hapus Permanen'}</button></div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STATISTIK PETUGAS */}
        {adminView === 'stats' && (
          <InspectorStats cctvBuildings={cctvBuildings} accessBuildings={accessBuildings} users={allUsers} />
        )}

        {/* REPORTS */}
        {adminView === 'reports' && (
          <div className="space-y-6 animate-in fade-in duration-500">
            <div>
              <p className="hidden md:block font-mono text-[11px] font-medium uppercase tracking-wider text-bdx-blue mb-1.5">Admin · 04</p><h3 className="text-2xl font-semibold tracking-tight text-ink">Ekspor Laporan Bulanan</h3>
              <p className="text-sm text-text2">Atur logo &amp; tanda tangan, lalu cetak laporan bulanan tiap sistem dan Finding Form ke PDF.</p>
            </div>
            <div className="bg-white p-6 rounded-lg border border-line max-w-4xl">
              <div className="flex flex-col md:flex-row md:items-center gap-5">
                <div className="h-20 w-36 shrink-0 rounded-lg border border-line bg-canvas p-3 flex items-center justify-center overflow-hidden">
                  {reportLogoDataUrl ? (
                    <div
                      aria-label="Preview logo laporan"
                      role="img"
                      className="h-full w-full bg-contain bg-center bg-no-repeat"
                      style={{ backgroundImage: `url("${reportLogoDataUrl}")` }}
                    />
                  ) : (
                    <span className="text-3xl font-semibold text-bdx-blue tracking-tight">BDx</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-text2 uppercase font-mono">Logo Laporan</p>
                  <p className="truncate font-semibold text-ink">{reportLogoDataUrl ? reportLogoName || 'Logo custom aktif' : 'Default: BDx'}</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <label className="cursor-pointer bg-bdx-blue text-white px-5 py-3 rounded-md font-medium flex items-center gap-2 hover:bg-bdx-blue-hover">
                    <Upload size={18} /> Ganti Logo
                    <input type="file" accept="image/*" onChange={handleReportLogoChange} className="sr-only" />
                  </label>
                  {reportLogoDataUrl && (
                    <button onClick={handleResetReportLogo} className="bg-grey-1 text-grey-4 px-5 py-3 rounded-md font-medium flex items-center gap-2 hover:bg-grey-1">
                      <RotateCcw size={18} /> Reset
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-line pt-5">
                {([
                  { role: 'reviewed', label: 'Reviewed by', value: reviewedByName, onChange: handleReviewedByNameChange, placeholder: 'Nama reviewer' },
                  { role: 'approved', label: 'Approved by', value: approvedByName, onChange: handleApprovedByNameChange, placeholder: 'Nama approver' },
                ] as const).map(signer => {
                  const signature = signatures[signer.role];
                  return (
                    <div key={signer.role}>
                      <label htmlFor={`signer-name-${signer.role}`} className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">{signer.label}</label>
                      <input
                        id={`signer-name-${signer.role}`}
                        type="text"
                        value={signer.value}
                        onChange={(e) => signer.onChange(e.target.value)}
                        placeholder={signer.placeholder}
                        className="w-full bg-canvas p-3 rounded-md font-medium outline-none border border-line focus:border-bdx-blue"
                      />
                      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                        <div className="relative h-20 w-full shrink-0 overflow-hidden rounded-md border border-dashed border-line-strong bg-white sm:w-44">
                          {signature ? (
                            <div
                              role="img"
                              aria-label={`Tanda tangan ${signer.label}`}
                              className="absolute inset-x-3 top-2 bottom-3 bg-contain bg-bottom bg-no-repeat"
                              style={{ backgroundImage: `url("${signature}")` }}
                            />
                          ) : (
                            <span className="absolute inset-0 flex items-center justify-center text-xs font-medium text-grey-2">Belum ada tanda tangan</span>
                          )}
                          <div className="pointer-events-none absolute inset-x-4 bottom-2.5 border-b border-line-strong" />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setSignaturePadFor(signer.role)}
                            className="flex items-center gap-1.5 rounded-md bg-bdx-blue px-3 py-2 text-xs font-medium text-white hover:bg-bdx-blue-hover"
                          >
                            <PenLine size={15} /> {signature ? 'Gambar Ulang' : 'Gambar'}
                          </button>
                          <label className="flex cursor-pointer items-center gap-1.5 rounded-md bg-grey-1 px-3 py-2 text-xs font-medium text-grey-4 hover:bg-grey-1">
                            <Upload size={15} /> Upload
                            <input
                              type="file"
                              accept="image/*"
                              aria-label={`Upload tanda tangan ${signer.label}`}
                              onChange={(e) => handleSignatureUpload(signer.role, e)}
                              className="sr-only"
                            />
                          </label>
                          {signature && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSignature(signer.role)}
                              aria-label={`Hapus tanda tangan ${signer.label}`}
                              className="flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 size={15} /> Hapus
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-xs font-medium text-meta">Tanda tangan dicetak di Finding Form di atas garis Reviewed by / Approved by. Upload foto/scan tinta gelap di kertas putih; latar putih otomatis dihapus. Tersimpan di browser ini saja.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl">
              {['cctv', 'access'].map(type => (
                <div key={type} className="bg-white p-8 rounded-lg border border-line space-y-6">
                  <div className="flex items-center gap-4"><span className={`font-mono text-xs font-medium px-1.5 py-0.5 rounded-[3px] text-white ${type==='cctv'?'bg-bdx-blue':'bg-ink'}`}>{type==='cctv'?'01':'02'}</span><h4 className="font-semibold text-lg">Laporan {type === 'cctv' ? 'CCTV' : 'Access Control'}</h4></div>
                  <select id={`bldg-${type}`} className="w-full bg-canvas p-3 rounded-md font-medium outline-none">
  <option value="all">Semua Gedung</option>
  {/* LOGIKA SAKTI: Pilih array sesuai type! */}
  {(type === 'cctv' ? cctvBuildings : accessBuildings).map(b => (
    <option key={b} value={b}>{b}</option>
  ))}
</select>
                  <div className="flex gap-2"><select id={`month-${type}`} defaultValue={defaultReportPeriod.month} className="flex-1 bg-canvas p-3 rounded-md font-medium">{['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select><input id={`year-${type}`} type="number" defaultValue={defaultReportPeriod.year} className="w-24 bg-canvas p-3 rounded-md font-medium" /></div>
                  <label className="flex items-start gap-3 bg-canvas p-3 rounded-md cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeFindingInReport}
                      onChange={(e) => handleIncludeFindingChange(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#00005C]"
                    />
                    <span className="text-xs font-medium text-grey-4 leading-snug">
                      Gabungkan Finding Form di akhir laporan
                      <span className="block font-medium text-meta">Laporan + Finding Form dalam 1 PDF</span>
                    </span>
                  </label>
<button
  onClick={() => handleGeneratePdfClick(type as 'cctv' | 'access')} 
  disabled={isGeneratingPdf !== null}
  className={`w-full text-white p-4 rounded-md font-medium flex justify-center items-center gap-2 transition-all ${
    isGeneratingPdf === type 
      ? 'bg-grey-3 cursor-wait' // Warna abu-abu saat tombol ini ditekan
      : isGeneratingPdf !== null
        ? 'bg-grey-1 opacity-50 cursor-not-allowed' // Tombol sebelahnya matiin juga
        : type === 'cctv' 
          ? 'bg-bdx-blue hover:bg-bdx-blue-hover' 
          : 'bg-ink hover:bg-black'
  }`}
>
  {isGeneratingPdf === type ? (
    <>
      <Loader2 size={20} className="animate-spin" /> 
      Menyiapkan data...
    </>
  ) : (
    <>
      <Printer size={20} /> 
      Generate PDF
    </>
  )}
</button>
                  <button
                    onClick={() => handleGeneratePdfClick(type as 'cctv' | 'access', 'per-building')}
                    disabled={isGeneratingPdf !== null}
                    title="Export semua gedung sekaligus, hasilnya 1 PDF untuk setiap gedung"
                    className={`w-full p-3 rounded-md font-medium text-sm flex justify-center items-center gap-2 border transition-all ${
                      isGeneratingPdf === `${type}:per-building`
                        ? 'border-line-strong text-meta cursor-wait'
                        : isGeneratingPdf !== null
                          ? 'border-line text-grey-2 cursor-not-allowed'
                          : type === 'cctv'
                            ? 'border-bdx-blue text-bdx-blue hover:bg-bdx-blue/5'
                            : 'border-ink text-ink hover:bg-grey-1'
                    }`}
                  >
                    {isGeneratingPdf === `${type}:per-building` ? <Loader2 size={18} className="animate-spin" /> : <Files size={18} />}
                    {isGeneratingPdf === `${type}:per-building` ? 'Menyiapkan semua gedung...' : 'Semua gedung · PDF per gedung'}
                  </button>
                </div>
              ))}
            </div>
            <div className="bg-white p-8 rounded-lg border border-line space-y-6 max-w-6xl">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="p-3 rounded-lg bg-rose-50 text-rose-600"><Search size={24} /></div>
                  <div>
                    <h4 className="font-semibold text-lg">Finding Form</h4>
                    <p className="text-xs font-medium text-meta">Ambil semua data Issue, status otomatis mengikuti checklist berikutnya, lalu bisa disesuaikan admin.</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={loadFindingRows}
                    disabled={isLoadingFindings}
                    className="bg-bdx-blue text-white px-5 py-3 rounded-md font-medium flex items-center gap-2 hover:bg-bdx-blue-hover disabled:bg-grey-2 disabled:cursor-wait"
                  >
                    {isLoadingFindings ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
                    Muat Finding
                  </button>
                  <button
                    onClick={generateFindingReport}
                    disabled={!hasLoadedFindings}
                    className="bg-rose-600 text-white px-5 py-3 rounded-md font-medium flex items-center gap-2 hover:bg-rose-700 disabled:bg-grey-1 disabled:text-meta disabled:cursor-not-allowed"
                  >
                    <Printer size={18} />
                    Cetak Finding
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">System</label>
                  <select
                    value={findingType}
                    onChange={(e) => {
                      setFindingType(e.target.value as FindingSystemType);
                      setFindingBuilding('all');
                      resetFindingRows();
                    }}
                    className="w-full bg-canvas p-3 rounded-md font-medium outline-none"
                  >
                    <option value="cctv">CCTV System</option>
                    <option value="access">Access Control</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">Building</label>
                  <select
                    value={findingBuilding}
                    onChange={(e) => {
                      setFindingBuilding(e.target.value);
                      resetFindingRows();
                    }}
                    className="w-full bg-canvas p-3 rounded-md font-medium outline-none"
                  >
                    <option value="all">Semua Gedung</option>
                    {(findingType === 'cctv' ? cctvBuildings : accessBuildings).map(b => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">Bulan</label>
                  <select
                    value={findingMonth}
                    onChange={(e) => {
                      setFindingMonth(Number(e.target.value));
                      resetFindingRows();
                    }}
                    className="w-full bg-canvas p-3 rounded-md font-medium outline-none"
                  >
                    {REPORT_MONTH_LABELS.map((monthLabel, i) => (
                      <option key={monthLabel} value={i + 1}>{monthLabel}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-text2 uppercase block mb-2 font-mono">Tahun</label>
                  <input
                    type="number"
                    value={findingYear}
                    onChange={(e) => {
                      setFindingYear(Number(e.target.value));
                      resetFindingRows();
                    }}
                    className="w-full bg-canvas p-3 rounded-md font-medium outline-none"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-line overflow-hidden">
                <div className="bg-canvas px-5 py-3 flex items-center justify-between border-b border-line">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-ink">{findingRows.length} Finding Issue</p>
                    {hasLoadedFindings && findingRows.length > 0 && (
                      <>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-bdx-lime/30 text-ink border border-bdx-lime">{findingRows.filter(row => row.status_issue === 'Pending').length} Pending</span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">{findingRows.filter(row => row.status_issue === 'Closed').length} Closed</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs font-medium text-meta">Checkpoint CCTV pada tanggal dan asset yang sama digabung menjadi 1 finding.</p>
                </div>
                <div className="overflow-x-auto">
                  {isLoadingFindings ? (
                    <div className="h-44 flex items-center justify-center text-ink"><Loader2 className="animate-spin" size={34} /></div>
                  ) : hasLoadedFindings ? (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-white text-grey-4 text-[10px] font-medium uppercase tracking-wider font-mono border-b border-ink">
                        <tr>
                          <th className="px-4 py-3 whitespace-nowrap">Submission Date</th>
                          <th className="px-4 py-3 whitespace-nowrap">Asset Code</th>
                          <th className="px-4 py-3 min-w-[220px]">Asset Name</th>
                          <th className="px-4 py-3 min-w-[180px]">Issue</th>
                          <th className="px-4 py-3 whitespace-nowrap">Ticket Number</th>
                          <th className="px-4 py-3 min-w-[280px]">Notes</th>
                          <th className="px-4 py-3 whitespace-nowrap">Status Issue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {findingRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-4 text-center font-medium text-grey-4">
                              There were no issues in this building during this period
                            </td>
                          </tr>
                        ) : (
                          findingRows.map(row => (
                            <tr key={`${row.system}-${row.id}`} className="hover:bg-canvas">
                              <td className="px-4 py-3 font-medium whitespace-nowrap">{formatReportDate(row.submission_date)}</td>
                              <td className="px-4 py-3 font-semibold text-ink whitespace-nowrap">{row.asset_code || '-'}</td>
                              <td className="px-4 py-3 font-medium text-grey-4">{row.asset_name || '-'}</td>
                              <td className={`px-4 py-3 font-semibold ${row.issue === 'Camera Offline' ? 'text-rose-600' : 'text-grey-4'}`}>{row.issue || '-'}</td>
                              <td className="px-4 py-3 font-semibold text-rose-600 whitespace-nowrap">{row.ticket_number || '-'}</td>
                              <td className="px-4 py-3 text-grey-4">{row.notes || '-'}</td>
                              <td className="px-4 py-3">
                                <select
                                  value={row.status_issue}
                                  onChange={(e) => handleFindingStatusChange(row, e.target.value as FindingStatus)}
                                  className={`rounded-md px-3 py-2 font-semibold outline-none border ${
                                    row.status_issue === 'Closed'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-bdx-lime/30 text-ink border-bdx-lime'
                                  }`}
                                >
                                  {FINDING_STATUS_OPTIONS.map(status => (
                                    <option key={status} value={status}>{status}</option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  ) : (
                    <div className="h-44 flex items-center justify-center text-center px-4">
                      <p className="text-sm font-medium text-meta italic">
                        {hasLoadedFindings ? 'Tidak ada data Issue untuk filter ini.' : 'Pilih filter lalu klik Muat Finding.'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL RESET PASSWORD */}
        {signaturePadFor && (
          <SignaturePadModal
            roleLabel={signaturePadFor === 'reviewed' ? 'Reviewed by' : 'Approved by'}
            signerName={signaturePadFor === 'reviewed' ? reviewedByName : approvedByName}
            onCancel={() => setSignaturePadFor(null)}
            onSave={(dataUrl) => { saveSignature(signaturePadFor, dataUrl); setSignaturePadFor(null); }}
          />
        )}
        {resetTarget && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={closeResetPassword}>
            <div className="bg-white rounded-lg p-8 w-full max-w-md relative" onClick={e => e.stopPropagation()}>
              <button type="button" onClick={closeResetPassword} className="absolute right-6 top-6 text-meta hover:text-rose-500"><X size={24} /></button>
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2.5 rounded-md bg-bdx-lime/30 text-ink"><KeyRound size={22} /></div>
                <h3 className="text-2xl font-semibold tracking-tight text-ink">Reset Password</h3>
              </div>
              <p className="text-sm font-medium text-text2 mb-6">Atur password baru untuk <span className="text-ink">{resetTarget.name}</span>. Username tetap sama.</p>
              <form onSubmit={handleResetPassword} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-text2 uppercase font-mono">Password Baru</label>
                    <button type="button" onClick={handleGenerateResetPassword} className="text-xs font-medium text-bdx-blue hover:underline flex items-center gap-1"><WandSparkles size={14} /> Buat acak</button>
                  </div>
                  <div className="relative mt-1">
                    <input type={showResetPassword ? 'text' : 'password'} required minLength={6} autoComplete="new-password" value={resetPasswordValue} onChange={e => setResetPasswordValue(e.target.value)} placeholder="Minimal 6 karakter" className="w-full bg-canvas rounded-md p-3 pr-12 font-medium outline-none border border-line focus:border-bdx-blue" />
                    <button type="button" onClick={() => setShowResetPassword(v => !v)} aria-label={showResetPassword ? 'Sembunyikan password' : 'Tampilkan password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-meta hover:text-ink">{showResetPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-text2 uppercase font-mono">Ulangi Password Baru</label>
                  <input type={showResetPassword ? 'text' : 'password'} required autoComplete="new-password" value={resetPasswordConfirm} onChange={e => setResetPasswordConfirm(e.target.value)} className={`w-full mt-1 bg-canvas rounded-md p-3 font-medium outline-none border ${resetPasswordConfirm && resetPasswordConfirm !== resetPasswordValue ? 'border-rose-300 focus:border-rose-500' : 'border-line focus:border-bdx-blue'}`} />
                  {resetPasswordConfirm && resetPasswordConfirm !== resetPasswordValue && <p className="mt-1 text-xs font-medium text-rose-600">Password tidak sama.</p>}
                </div>
                <button type="submit" disabled={isResettingPassword} className="w-full bg-bdx-blue text-white p-4 rounded-md font-medium flex justify-center items-center gap-2 mt-6 disabled:opacity-50">{isResettingPassword ? <Loader2 className="animate-spin" /> : <><KeyRound size={18} /> Simpan Password Baru</>}</button>
              </form>
            </div>
          </div>
        )}

        {/* MODAL TAMBAH USER */}
        {showAddUserModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"><div className="bg-white rounded-lg p-8 w-full max-w-md relative"><button onClick={() => setShowAddUserModal(false)} className="absolute right-6 top-6 text-meta hover:text-rose-500"><X size={24} /></button><h3 className="text-2xl font-semibold text-ink mb-6">Register Staff Baru</h3><form onSubmit={handleCreateUser} className="space-y-4"><div><label className="text-xs font-medium text-text2 uppercase font-mono">Nama Lengkap</label><input type="text" required value={newFullName} onChange={e => setNewFullName(e.target.value)} className="w-full mt-1 bg-canvas rounded-md p-3 font-medium" /></div><div><label className="text-xs font-medium text-text2 uppercase font-mono">Username</label><input type="text" required value={newUsername} onChange={e => setNewUsername(e.target.value)} className="w-full mt-1 bg-canvas rounded-md p-3 font-medium" /></div><div><label className="text-xs font-medium text-text2 uppercase font-mono">Kata Sandi</label><input type="password" required value={newPassword} onChange={e => setNewPassword(e.target.value)} className="w-full mt-1 bg-canvas rounded-md p-3 font-medium" /></div><div><label className="text-xs font-medium text-text2 uppercase font-mono">Peran</label><select value={newRole} onChange={e => setNewRole(e.target.value as 'admin'|'staff')} className="w-full mt-1 bg-canvas rounded-md p-3 font-medium"><option value="staff">Staff Operasional</option><option value="admin">Administrator</option></select></div><button type="submit" disabled={isCreatingUser} className="w-full bg-bdx-blue text-white p-4 rounded-md font-medium flex justify-center mt-6">{isCreatingUser ? <Loader2 className="animate-spin" /> : 'Simpan Staff'}</button></form></div></div>
        )}
      </div>
    </div>
  );
}
