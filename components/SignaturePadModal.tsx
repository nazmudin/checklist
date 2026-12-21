'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Save, X } from 'lucide-react';
import { trimCanvasToDataUrl } from '@/lib/signatureImage';

const INK_COLORS = [
  { label: 'Hitam', value: '#111827' },
  { label: 'Biru', value: '#1e3a8a' },
];

interface Point { x: number; y: number }

interface SignaturePadModalProps {
  roleLabel: string;
  signerName: string;
  onCancel: () => void;
  onSave: (dataUrl: string) => void;
}

// Kotak untuk menggambar tanda tangan dengan mouse, jari, atau stylus.
export default function SignaturePadModal({ roleLabel, signerName, onCancel, onSave }: SignaturePadModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokeRef = useRef<{ last: Point; lastMid: Point } | null>(null);
  const [inkColor, setInkColor] = useState(INK_COLORS[0].value);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onCancel]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement> | PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const getLineWidth = (e: React.PointerEvent<HTMLCanvasElement> | PointerEvent) =>
    e.pointerType === 'pen' && e.pressure > 0 ? 1.4 + e.pressure * 2.6 : 2.6;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    e.preventDefault();
    canvasRef.current!.setPointerCapture(e.pointerId);
    const point = getPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.fillStyle = inkColor;
    ctx.lineWidth = getLineWidth(e);
    ctx.beginPath();
    ctx.arc(point.x, point.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    strokeRef.current = { last: point, lastMid: point };
    setHasInk(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    const stroke = strokeRef.current;
    if (!ctx || !stroke) return;
    const events = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
    for (const pointerEvent of events.length > 0 ? events : [e.nativeEvent]) {
      const point = getPoint(pointerEvent);
      const mid = { x: (stroke.last.x + point.x) / 2, y: (stroke.last.y + point.y) / 2 };
      ctx.lineWidth = getLineWidth(pointerEvent);
      ctx.beginPath();
      ctx.moveTo(stroke.lastMid.x, stroke.lastMid.y);
      ctx.quadraticCurveTo(stroke.last.x, stroke.last.y, mid.x, mid.y);
      ctx.stroke();
      stroke.last = point;
      stroke.lastMid = mid;
    }
  };

  const handlePointerUp = () => {
    const ctx = canvasRef.current?.getContext('2d');
    const stroke = strokeRef.current;
    if (ctx && stroke) {
      ctx.beginPath();
      ctx.moveTo(stroke.lastMid.x, stroke.lastMid.y);
      ctx.lineTo(stroke.last.x, stroke.last.y);
      ctx.stroke();
    }
    strokeRef.current = null;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    setHasInk(false);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = trimCanvasToDataUrl(canvas, Math.round(12 * Math.max(1, window.devicePixelRatio || 1)));
    if (!dataUrl) { setHasInk(false); return; }
    onSave(dataUrl);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signature-pad-title"
        className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-xl shadow-2xl relative text-slate-900"
        onClick={e => e.stopPropagation()}
      >
        <button type="button" onClick={onCancel} aria-label="Tutup" className="absolute top-5 right-5 text-slate-400 hover:text-slate-700"><X size={22} /></button>
        <h3 id="signature-pad-title" className="text-2xl font-black text-[#00005C]">Tanda Tangan</h3>
        <p className="text-sm font-bold text-slate-400">{roleLabel}{signerName ? ` · ${signerName}` : ''}</p>

        <div className="relative mt-5 rounded-2xl border-2 border-dashed border-slate-200 bg-white">
          <canvas
            ref={canvasRef}
            aria-label={`Area tanda tangan ${roleLabel}`}
            className="block h-56 w-full cursor-crosshair touch-none rounded-2xl"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
          <div className="pointer-events-none absolute left-8 right-8 bottom-12 border-b border-slate-300" />
          {!hasInk && (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-bold text-slate-300">
              Tanda tangan di sini (mouse, jari, atau stylus)
            </p>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2" role="radiogroup" aria-label="Warna tinta">
            {INK_COLORS.map(color => (
              <button
                key={color.value}
                type="button"
                role="radio"
                aria-checked={inkColor === color.value}
                onClick={() => setInkColor(color.value)}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold ${inkColor === color.value ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:text-slate-700'}`}
              >
                <span className="h-4 w-4 rounded-full" style={{ backgroundColor: color.value }} />
                {color.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={handleClear} disabled={!hasInk} className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 disabled:opacity-40">
            <Eraser size={16} /> Ulangi
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button type="button" onClick={onCancel} className="rounded-xl bg-slate-100 p-4 font-bold text-slate-700 hover:bg-slate-200">Batal</button>
          <button type="button" onClick={handleSave} disabled={!hasInk} className="flex items-center justify-center gap-2 rounded-xl bg-[#00005C] p-4 font-bold text-white disabled:opacity-40">
            <Save size={18} /> Simpan
          </button>
        </div>
      </div>
    </div>
  );
}
