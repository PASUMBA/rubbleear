import React, { useEffect, useRef } from 'react';
import { Crosshair, Radio, ShieldAlert } from 'lucide-react';
import {
  ChannelTelemetry,
  DISTRESS_META,
  DistressEvent,
  MIC_IDS,
  MIC_META,
  MicId,
  PhysicalAIState,
  SpatialEstimate,
} from '../engine/types';

interface Props {
  channels: Record<MicId, ChannelTelemetry>;
  spatial: SpatialEstimate;
  ai: PhysicalAIState;
  events: DistressEvent[];
}

export const TacticalArrayScope: React.FC<Props> = ({
  channels,
  spatial,
  ai,
  events,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pulseRef = useRef<number>(0);

  useEffect(() => {
    let rafId = 0;
    const render = () => {
      pulseRef.current = (pulseRef.current + 0.025) % 1;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(320, Math.floor(rect.width * dpr));
      const targetH = Math.max(320, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const W = rect.width;
      const H = rect.height;
      const cx = W / 2;
      const cy = H / 2;
      const radius = Math.min(W, H) * 0.41;
      const sqHalf = radius * 0.78;

      // Matte dark tactical scope field
      ctx.fillStyle = '#090c09';
      ctx.fillRect(0, 0, W, H);

      // Fine coordinate grid
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.05)';
      ctx.lineWidth = 1;
      const step = 28;
      for (let x = cx % step; x < W; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = cy % step; y < H; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      // Concentric range rings
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.16)';
      ctx.lineWidth = 1;
      for (const frac of [0.33, 0.66, 1.0]) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Subtle radar sweep sector line
      const sweepAngle = pulseRef.current * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.14)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweepAngle) * radius, cy + Math.sin(sweepAngle) * radius);
      ctx.stroke();

      // Primary N-S / E-W crosshairs
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.2)';
      ctx.beginPath();
      ctx.moveTo(cx - radius - 14, cy);
      ctx.lineTo(cx + radius + 14, cy);
      ctx.moveTo(cx, cy - radius - 14);
      ctx.lineTo(cx, cy + radius + 14);
      ctx.stroke();

      // Compass ticks around outer ring
      ctx.strokeStyle = 'rgba(139, 156, 137, 0.35)';
      for (let deg = 0; deg < 360; deg += 15) {
        const rad = ((deg - 90) * Math.PI) / 180;
        const len = deg % 45 === 0 ? 8 : 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * (radius - len), cy + Math.sin(rad) * (radius - len));
        ctx.lineTo(cx + Math.cos(rad) * radius, cy + Math.sin(rad) * radius);
        ctx.stroke();
      }

      // Compass cardinal labels
      ctx.fillStyle = '#7c8a7b';
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('000° N', cx, cy - radius - 10);
      ctx.fillText('180° S', cx, cy + radius + 18);
      ctx.textAlign = 'left';
      ctx.fillText('090° E', cx + radius + 8, cy + 4);
      ctx.textAlign = 'right';
      ctx.fillText('270° W', cx - radius - 8, cy + 4);
      ctx.textAlign = 'left';

      // Quadrant labels
      ctx.fillStyle = 'rgba(124, 138, 123, 0.45)';
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillText('NW-Q1', cx - sqHalf + 8, cy - sqHalf + 16);
      ctx.textAlign = 'right';
      ctx.fillText('NE-Q2', cx + sqHalf - 8, cy - sqHalf + 16);
      ctx.textAlign = 'left';
      ctx.fillText('SW-Q3', cx - sqHalf + 8, cy + sqHalf - 8);
      ctx.textAlign = 'right';
      ctx.fillText('SE-Q4', cx + sqHalf - 8, cy + sqHalf - 8);
      ctx.textAlign = 'left';

      // Square microphone perimeter
      ctx.strokeStyle = '#334233';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(cx - sqHalf, cy - sqHalf, sqHalf * 2, sqHalf * 2);
      ctx.setLineDash([]);

      // Acoustic energy heat glow per active microphone
      for (const id of MIC_IDS) {
        const ch = channels[id];
        if (!ch.enabled || ch.processed < 6) continue;
        const m = MIC_META[id];
        const mx = cx + m.x * sqHalf;
        const my = cy + m.y * sqHalf;
        const intensity = Math.min(1, ch.processed / 240);

        const grad = ctx.createRadialGradient(mx, my, 4, mx, my, 44 + intensity * 86);
        grad.addColorStop(0, m.color + '40');
        grad.addColorStop(0.55, m.color + '16');
        grad.addColorStop(1, m.color + '00');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mx, my, 44 + intensity * 86, 0, Math.PI * 2);
        ctx.fill();

        // Expanding wavefront ring when active
        if (ch.active) {
          const waveR = 18 + ((pulseRef.current * 1.4) % 1) * (58 + intensity * 40);
          const alpha = Math.max(0.05, 1 - waveR / 116);
          ctx.strokeStyle = m.color + Math.round(alpha * 180).toString(16).padStart(2, '0');
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(mx, my, waveR, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Plot historical distress event pins on the array map
      for (const ev of events.slice(0, 18)) {
        const ex = cx + ev.x * sqHalf * 0.9;
        const ey = cy + ev.y * sqHalf * 0.9;
        const meta = DISTRESS_META[ev.classification];
        ctx.fillStyle = '#0b0e0b';
        ctx.strokeStyle = meta.color + 'cc';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ex, ey, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = meta.color;
        ctx.font = '700 10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(meta.pinChar, ex, ey + 3.5);
      }
      ctx.textAlign = 'left';

      // Active Concentration Target Lock (ONLY when spatial estimate is valid & above noise gate)
      if (spatial.valid) {
        const tx = cx + spatial.x * sqHalf * 0.92;
        const ty = cy + spatial.y * sqHalf * 0.92;
        const classColor = DISTRESS_META[ai.classification].color;

        // Bearing vector line from array center
        ctx.strokeStyle = classColor + 'aa';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);

        // Tactical square bracket lock reticle
        const r = 18 + Math.sin(pulseRef.current * Math.PI * 2) * 2.5;
        ctx.strokeStyle = classColor;
        ctx.lineWidth = 2;
        const corner = 7;
        // Top-left
        ctx.beginPath();
        ctx.moveTo(tx - r, ty - r + corner);
        ctx.lineTo(tx - r, ty - r);
        ctx.lineTo(tx - r + corner, ty - r);
        // Top-right
        ctx.moveTo(tx + r - corner, ty - r);
        ctx.lineTo(tx + r, ty - r);
        ctx.lineTo(tx + r, ty - r + corner);
        // Bottom-right
        ctx.moveTo(tx + r, ty + r - corner);
        ctx.lineTo(tx + r, ty + r);
        ctx.lineTo(tx + r - corner, ty + r);
        // Bottom-left
        ctx.moveTo(tx - r + corner, ty + r);
        ctx.lineTo(tx - r, ty + r);
        ctx.lineTo(tx - r, ty + r - corner);
        ctx.stroke();

        // Center dot
        ctx.fillStyle = classColor;
        ctx.beginPath();
        ctx.arc(tx, ty, 3.5, 0, Math.PI * 2);
        ctx.fill();

        // Tag next to reticle
        ctx.fillStyle = '#0b0e0b';
        ctx.fillRect(tx + 22, ty - 14, 96, 20);
        ctx.strokeStyle = classColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(tx + 22, ty - 14, 96, 20);
        ctx.fillStyle = classColor;
        ctx.font = '700 10px "IBM Plex Mono", monospace';
        ctx.fillText(
          `${DISTRESS_META[ai.classification].shortTag} ${spatial.bearingDeg !== null ? `${String(spatial.bearingDeg).padStart(3, '0')}°` : ''}`,
          tx + 27,
          ty - 1
        );
      }

      // Draw 4 corner microphone hardware nodes
      for (const id of MIC_IDS) {
        const m = MIC_META[id];
        const ch = channels[id];
        const mx = cx + m.x * sqHalf;
        const my = cy + m.y * sqHalf;
        const isClearest = spatial.valid && spatial.clearestMic === id;
        const isFirst = spatial.valid && spatial.firstResponder === id;

        ctx.fillStyle = ch.enabled ? '#111611' : '#0d0f0d';
        ctx.strokeStyle = !ch.enabled
          ? '#2a302a'
          : isClearest
          ? m.color
          : m.color + '88';
        ctx.lineWidth = isClearest ? 2.5 : 1.5;

        const bw = 66;
        const bh = 38;
        ctx.fillRect(mx - bw / 2, my - bh / 2, bw, bh);
        ctx.strokeRect(mx - bw / 2, my - bh / 2, bw, bh);

        ctx.fillStyle = ch.enabled ? m.color : '#525e52';
        ctx.font = '700 12px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${id}·${m.pin}`, mx, my - 2);

        ctx.fillStyle = ch.enabled ? '#d5ddd3' : '#525e52';
        ctx.font = '500 10px "IBM Plex Mono", monospace';
        ctx.fillText(ch.enabled ? `${ch.processed} Δ` : 'MUTED', mx, my + 12);

        if (isFirst && ch.enabled) {
          ctx.fillStyle = '#eab308';
          ctx.fillRect(mx - bw / 2, my - bh / 2 - 13, bw, 12);
          ctx.fillStyle = '#0b0e0b';
          ctx.font = '700 9px "IBM Plex Mono", monospace';
          ctx.fillText('1ST HIT', mx, my - bh / 2 - 4);
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [channels, spatial, ai, events]);

  const classMeta = DISTRESS_META[ai.classification];

  return (
    <section className="tac-panel flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#273127] bg-[#141a14] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Crosshair className="h-4 w-4 text-[#4ade80]" />
          <h2 className="font-mono-tech text-xs font-bold tracking-[0.14em] text-[#d5ddd3] uppercase">
            PRIMARY // 2D TACTICAL ACOUSTIC ARRAY SCOPE (M1–M4 SQUARE)
          </h2>
        </div>
        <div className="flex items-center gap-2 font-mono-tech text-[11px]">
          <span className="border border-[#334233] bg-[#0c100c] px-2 py-0.5 text-[#8b9c89]">
            EXPERIMENTAL BEARING
          </span>
          <span
            className="border px-2 py-0.5 font-semibold"
            style={{
              borderColor: classMeta.color + '77',
              backgroundColor: classMeta.color + '18',
              color: classMeta.color,
            }}
          >
            {classMeta.label}
          </span>
        </div>
      </div>

      {/* Concentration Area Lock Bar */}
      <div className="grid grid-cols-2 gap-px border-b border-[#273127] bg-[#273127] sm:grid-cols-4">
        <div className="bg-[#0e130e] px-3.5 py-2">
          <div className="font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
            CONCENTRATION AREA
          </div>
          <div className="mt-0.5 font-mono-tech text-xs font-bold text-[#4ade80]">
            {spatial.sector}
          </div>
        </div>
        <div className="bg-[#0e130e] px-3.5 py-2">
          <div className="font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
            EXP. BEARING
          </div>
          <div className="mt-0.5 font-mono-tech text-xs font-bold text-[#eab308]">
            {spatial.bearingDeg !== null
              ? `${String(spatial.bearingDeg).padStart(3, '0')}° AZIMUTH`
              : '--- STANDBY'}
          </div>
        </div>
        <div className="bg-[#0e130e] px-3.5 py-2">
          <div className="font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
            CLEAREST / 1ST HIT
          </div>
          <div className="mt-0.5 font-mono-tech text-xs font-bold text-[#d5ddd3]">
            {spatial.valid
              ? `${spatial.clearestMic} / ${spatial.firstResponder ?? spatial.clearestMic}`
              : 'SCANNING'}
          </div>
        </div>
        <div className="bg-[#0e130e] px-3.5 py-2">
          <div className="font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
            PLOT PINS LOGGED
          </div>
          <div className="mt-0.5 font-mono-tech text-xs font-bold text-[#d6c38b]">
            {events.length} DISTRESS
          </div>
        </div>
      </div>

      {/* Canvas Scope */}
      <div className="relative h-[430px] w-full bg-[#090c09] sm:h-[480px]">
        <canvas ref={canvasRef} className="h-full w-full block" />

        {/* Subtle corner legend overlay */}
        <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[10px]">
          <div className="flex flex-wrap items-center gap-3 border border-[#243024] bg-[#0b0e0b]/90 px-2.5 py-1 text-[#9eb09c]">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 bg-[#ef4444]" /> [T] TAP
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 bg-[#f97316]" /> [M] MOAN
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 bg-[#4ade80]" /> [B] BREATH
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 bg-[#eab308]" /> [V] VOICE
            </span>
          </div>
          <div className="flex items-center gap-1.5 border border-[#243024] bg-[#0b0e0b]/90 px-2.5 py-1 text-[#7c8a7b]">
            {ai.classification === 'AMBIENT_IGNORED' ? (
              <>
                <ShieldAlert className="h-3 w-3 text-[#eab308]" />
                <span className="text-[#eab308]">EXT. NOISE SUPPRESSED</span>
              </>
            ) : (
              <>
                <Radio className="h-3 w-3 text-[#4ade80]" />
                <span>ESTIMATE ONLY — NOT CONFIRMED HUMAN</span>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
