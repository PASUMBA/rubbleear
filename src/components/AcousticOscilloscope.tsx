import React, { useEffect, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import {
  DISTRESS_META,
  MIC_IDS,
  MIC_META,
  WaveformPoint,
} from '../engine/types';

interface Props {
  waveform: WaveformPoint[];
  noiseGateThreshold: number;
}

export const AcousticOscilloscope: React.FC<Props> = ({
  waveform,
  noiseGateThreshold,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewMode, setViewMode] = useState<'PROCESSED' | 'RAW'>('PROCESSED');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(280, Math.floor(rect.width * dpr));
    const targetH = Math.max(160, Math.floor(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const W = rect.width;
    const H = rect.height;

    ctx.fillStyle = '#090c09';
    ctx.fillRect(0, 0, W, H);

    const padL = 34;
    const padR = 10;
    const padT = 12;
    const padB = 18;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxY = viewMode === 'PROCESSED' ? 340 : 600;

    // Horizontal grid lines
    ctx.font = '500 9px "IBM Plex Mono", monospace';
    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH * i) / 4;
      const val = Math.round(maxY * (1 - i / 4));
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#627361';
      ctx.fillText(String(val), 4, y + 3);
    }

    // Vertical time divisions
    for (let i = 1; i < 6; i++) {
      const x = padL + (plotW * i) / 6;
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.05)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
    }

    const pts = waveform.slice(-90);

    // Draw Noise Gate Line
    const gateVal =
      viewMode === 'PROCESSED'
        ? noiseGateThreshold * 0.55
        : pts.length
        ? pts[pts.length - 1].gateLine
        : 125;
    const gateY = padT + plotH * (1 - Math.min(1, gateVal / maxY));
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, gateY);
    ctx.lineTo(padL + plotW, gateY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#ef4444';
    ctx.font = '600 9px "IBM Plex Mono", monospace';
    ctx.fillText('AI NOISE GATE', padL + 6, Math.max(padT + 9, gateY - 4));

    if (pts.length > 1) {
      // Draw event markers along top
      pts.forEach((p, idx) => {
        if (!p.eventClass) return;
        const x = padL + (idx / (pts.length - 1)) * plotW;
        const col = DISTRESS_META[p.eventClass].color;
        ctx.strokeStyle = col + '55';
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
      });

      // Draw M1-M4 traces
      for (const id of MIC_IDS) {
        ctx.strokeStyle = MIC_META[id].color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const x = padL + (idx / (pts.length - 1)) * plotW;
          const v = viewMode === 'PROCESSED' ? p.processed[id] : p.raw[id];
          const y = padT + plotH * (1 - Math.min(1, v / maxY));
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
    }

    ctx.restore();
  }, [waveform, viewMode, noiseGateThreshold]);

  return (
    <section className="tac-panel flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#273127] bg-[#141a14] px-4 py-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[#d6c38b]" />
          <h2 className="font-mono-tech text-xs font-bold tracking-[0.14em] text-[#d5ddd3] uppercase">
            4-CH ACOUSTIC OSCILLOSCOPE
          </h2>
        </div>

        <div className="flex items-center border border-[#2d3b2d] bg-[#0b0e0b] font-mono-tech text-[10px]">
          <button
            type="button"
            onClick={() => setViewMode('PROCESSED')}
            className={`px-2 py-0.5 cursor-pointer ${
              viewMode === 'PROCESSED'
                ? 'bg-[#4ade80]/20 text-[#4ade80] font-bold'
                : 'text-[#7c8a7b] hover:text-[#d5ddd3]'
            }`}
          >
            GATED
          </button>
          <button
            type="button"
            onClick={() => setViewMode('RAW')}
            className={`px-2 py-0.5 cursor-pointer ${
              viewMode === 'RAW'
                ? 'bg-[#eab308]/20 text-[#eab308] font-bold'
                : 'text-[#7c8a7b] hover:text-[#d5ddd3]'
            }`}
          >
            RAW ADC
          </button>
        </div>
      </div>

      <div className="h-[195px] w-full bg-[#090c09]">
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#273127] bg-[#0e130e] px-3.5 py-1.5 font-mono-tech text-[10px]">
        <div className="flex items-center gap-3">
          {MIC_IDS.map((id) => (
            <span key={id} className="flex items-center gap-1 text-[#9eb09c]">
              <span
                className="inline-block h-1.5 w-3"
                style={{ backgroundColor: MIC_META[id].color }}
              />
              {id}
            </span>
          ))}
        </div>
        <span className="text-[#6d7d6c]">
          {viewMode === 'PROCESSED' ? 'NOISE-GATED ΔADC' : 'RAW 10-BIT ADC (0–1023)'}
        </span>
      </div>
    </section>
  );
};
