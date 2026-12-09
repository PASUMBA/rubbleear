import {
  ChannelTelemetry,
  DISTRESS_META,
  DistressEvent,
  MIC_IDS,
  MIC_META,
  MicId,
  PhysicalAIState,
  SpatialEstimate,
  SystemMode,
  WaveformPoint,
} from './types';

export interface PlotExportPayload {
  mode: SystemMode;
  channels: Record<MicId, ChannelTelemetry>;
  spatial: SpatialEstimate;
  ai: PhysicalAIState;
  events: DistressEvent[];
  waveform: WaveformPoint[];
}

/**
 * Renders a high-resolution (1600x1000) military-tactical Acoustic Plot Map
 * to an offscreen canvas so operators can download a visual PNG plot or
 * self-contained HTML plot report instead of raw CSV.
 */
export function renderPlotMapCanvas(payload: PlotExportPayload): HTMLCanvasElement {
  const W = 1600;
  const H = 1000;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Matte olive-charcoal background
  ctx.fillStyle = '#0b0e0b';
  ctx.fillRect(0, 0, W, H);

  // Subtle tactical grid
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Header strip
  ctx.fillStyle = '#111511';
  ctx.fillRect(28, 24, W - 56, 78);
  ctx.strokeStyle = '#2e3c2e';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(28, 24, W - 56, 78);

  ctx.fillStyle = '#4ade80';
  ctx.font = '700 26px "IBM Plex Mono", monospace';
  ctx.fillText('RUBBLEEAR // TACTICAL ACOUSTIC PLOT MAP', 48, 60);

  ctx.fillStyle = '#8b9c89';
  ctx.font = '500 14px "IBM Plex Mono", monospace';
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  ctx.fillText(
    `MODE: ${payload.mode}  |  GENERATED: ${ts}  |  NOISE GATE: +${payload.ai.noiseGateThreshold} ΔADC  |  USEFUL EVENTS: ${payload.events.length}  |  SUPPRESSED NOISE: ${payload.ai.suppressedNoiseCount}`,
    48,
    86
  );

  // LEFT PANEL: 2D Spatial Array Map & Distress Event Plot (660 x 640)
  const mapX = 28;
  const mapY = 122;
  const mapW = 680;
  const mapH = 650;

  ctx.fillStyle = '#111511';
  ctx.fillRect(mapX, mapY, mapW, mapH);
  ctx.strokeStyle = '#2e3c2e';
  ctx.strokeRect(mapX, mapY, mapW, mapH);

  ctx.fillStyle = '#d5ddd3';
  ctx.font = '600 15px "IBM Plex Mono", monospace';
  ctx.fillText('01 // 2D SQUARE ARRAY CONCENTRATION & EVENT MAP (EXPERIMENTAL)', mapX + 18, mapY + 30);

  // Scope center
  const cx = mapX + mapW / 2;
  const cy = mapY + 345;
  const half = 225;

  // Scope background
  ctx.fillStyle = '#090c09';
  ctx.fillRect(cx - half - 28, cy - half - 28, (half + 28) * 2, (half + 28) * 2);
  ctx.strokeStyle = '#253125';
  ctx.strokeRect(cx - half - 28, cy - half - 28, (half + 28) * 2, (half + 28) * 2);

  // Range rings & crosshairs
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.16)';
  for (const r of [75, 150, 225]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - half - 20, cy);
  ctx.lineTo(cx + half + 20, cy);
  ctx.moveTo(cx, cy - half - 20);
  ctx.lineTo(cx, cy + half + 20);
  ctx.stroke();

  // Compass markings
  ctx.fillStyle = '#6b7e6a';
  ctx.font = '600 12px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('000° N', cx, cy - half - 10);
  ctx.fillText('180° S', cx, cy + half + 20);
  ctx.textAlign = 'left';
  ctx.fillText('090° E', cx + half - 14, cy - 8);
  ctx.fillText('270° W', cx - half - 22, cy - 8);

  // Square perimeter connecting M1-M2-M4-M3
  ctx.strokeStyle = '#3b4e3b';
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(cx - half + 25, cy - half + 25, (half - 25) * 2, (half - 25) * 2);
  ctx.setLineDash([]);

  // Plot heat blobs for recorded useful events
  for (const ev of payload.events) {
    const px = cx + ev.x * (half - 35);
    const py = cy + ev.y * (half - 35);
    const meta = DISTRESS_META[ev.classification];
    const grad = ctx.createRadialGradient(px, py, 2, px, py, 42);
    grad.addColorStop(0, meta.color + '55');
    grad.addColorStop(1, meta.color + '00');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, 42, 0, Math.PI * 2);
    ctx.fill();
  }

  // Plot individual event pins
  for (const ev of payload.events.slice(0, 30)) {
    const px = cx + ev.x * (half - 35);
    const py = cy + ev.y * (half - 35);
    const meta = DISTRESS_META[ev.classification];
    ctx.fillStyle = '#0b0e0b';
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = meta.color;
    ctx.font = '700 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(meta.pinChar, px, py + 4);
  }
  ctx.textAlign = 'left';

  // Draw 4 corner mic markers
  for (const id of MIC_IDS) {
    const m = MIC_META[id];
    const ch = payload.channels[id];
    const mx = cx + m.x * (half - 25);
    const my = cy + m.y * (half - 25);

    ctx.fillStyle = '#111511';
    ctx.strokeStyle = m.color;
    ctx.lineWidth = 2.5;
    ctx.fillRect(mx - 28, my - 18, 56, 36);
    ctx.strokeRect(mx - 28, my - 18, 56, 36);

    ctx.fillStyle = m.color;
    ctx.font = '700 13px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${id} ${m.pin}`, mx, my - 2);
    ctx.fillStyle = '#d5ddd3';
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillText(`${ch.clarityScore}%`, mx, my + 12);
  }
  ctx.textAlign = 'left';

  // Legend below scope
  const legendItems: Array<[string, string]> = [
    ['[T] TAPPING', DISTRESS_META.TAPPING.color],
    ['[M] MOANING', DISTRESS_META.MOANING.color],
    ['[B] BREATHING', DISTRESS_META.BREATHING.color],
    ['[V] VOICE', DISTRESS_META.VOICE.color],
  ];
  let lx = mapX + 24;
  for (const [txt, col] of legendItems) {
    ctx.fillStyle = col;
    ctx.fillRect(lx, mapY + mapH - 28, 10, 10);
    ctx.fillStyle = '#c5cfc3';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(txt, lx + 16, mapY + mapH - 19);
    lx += 160;
  }

  // RIGHT PANEL TOP: 4-Channel Acoustic Waveform Plot (844 x 390)
  const waveX = 728;
  const waveY = 122;
  const waveW = W - waveX - 28;
  const waveH = 400;

  ctx.fillStyle = '#111511';
  ctx.fillRect(waveX, waveY, waveW, waveH);
  ctx.strokeStyle = '#2e3c2e';
  ctx.strokeRect(waveX, waveY, waveW, waveH);

  ctx.fillStyle = '#d5ddd3';
  ctx.font = '600 15px "IBM Plex Mono", monospace';
  ctx.fillText('02 // 4-CHANNEL ACOUSTIC WAVEFORM & NOISE GATE PLOT', waveX + 18, waveY + 30);

  const plotLeft = waveX + 54;
  const plotTop = waveY + 52;
  const plotW = waveW - 76;
  const plotH = waveH - 96;

  ctx.fillStyle = '#090c09';
  ctx.fillRect(plotLeft, plotTop, plotW, plotH);
  ctx.strokeStyle = '#243024';
  ctx.strokeRect(plotLeft, plotTop, plotW, plotH);

  // Horizontal grid lines
  ctx.font = '500 11px "IBM Plex Mono", monospace';
  for (let i = 0; i <= 4; i++) {
    const gy = plotTop + (plotH * i) / 4;
    const val = Math.round(400 - i * 100);
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.08)';
    ctx.beginPath();
    ctx.moveTo(plotLeft, gy);
    ctx.lineTo(plotLeft + plotW, gy);
    ctx.stroke();
    ctx.fillStyle = '#6f816e';
    ctx.fillText(String(val), plotLeft - 36, gy + 4);
  }

  // Adaptive Noise Gate Line
  const gateNorm = Math.min(1, payload.ai.noiseGateThreshold / 400);
  const gateY = plotTop + plotH * (1 - gateNorm);
  ctx.strokeStyle = '#ef4444';
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(plotLeft, gateY);
  ctx.lineTo(plotLeft + plotW, gateY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ef4444';
  ctx.fillText(`AI NOISE GATE (+${payload.ai.noiseGateThreshold})`, plotLeft + 10, gateY - 6);

  // Plot M1-M4 processed traces
  const pts = payload.waveform.slice(-120);
  if (pts.length > 1) {
    for (const id of MIC_IDS) {
      ctx.strokeStyle = MIC_META[id].color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const px = plotLeft + (idx / (pts.length - 1)) * plotW;
        const norm = Math.min(1, p.processed[id] / 400);
        const py = plotTop + plotH * (1 - norm);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
  }

  // Channel legend
  let cxLeg = plotLeft;
  for (const id of MIC_IDS) {
    ctx.fillStyle = MIC_META[id].color;
    ctx.fillRect(cxLeg, waveY + waveH - 28, 14, 4);
    ctx.fillStyle = '#d5ddd3';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(`${id} (${MIC_META[id].pin})`, cxLeg + 20, waveY + waveH - 22);
    cxLeg += 140;
  }

  // RIGHT PANEL BOTTOM: Physical-AI Summary & Recent Distress Events
  const sumY = 540;
  const sumH = 232;
  ctx.fillStyle = '#111511';
  ctx.fillRect(waveX, sumY, waveW, sumH);
  ctx.strokeStyle = '#2e3c2e';
  ctx.strokeRect(waveX, sumY, waveW, sumH);

  ctx.fillStyle = '#d5ddd3';
  ctx.font = '600 15px "IBM Plex Mono", monospace';
  ctx.fillText('03 // PHYSICAL-AI DISTRESS CLASSIFICATION LOG', waveX + 18, sumY + 28);

  ctx.fillStyle = '#8b9c89';
  ctx.font = '500 12px "IBM Plex Mono", monospace';
  ctx.fillText('ID       TIME       CLASS               MIC   PEAK   SECTOR', waveX + 18, sumY + 56);

  const recentEvs = payload.events.slice(0, 6);
  if (recentEvs.length === 0) {
    ctx.fillStyle = '#6f816e';
    ctx.fillText('No distress events logged yet above adaptive noise gate.', waveX + 18, sumY + 88);
  } else {
    recentEvs.forEach((ev, idx) => {
      const ry = sumY + 82 + idx * 24;
      const tStr = new Date(ev.timestamp).toLocaleTimeString('en-GB', { hour12: false });
      const meta = DISTRESS_META[ev.classification];
      ctx.fillStyle = meta.color;
      ctx.fillText(
        `${ev.id.padEnd(8)} ${tStr.padEnd(10)} ${meta.label.slice(0, 18).padEnd(19)} ${ev.clearestMic.padEnd(5)} ${String(ev.peakAmplitude).padEnd(6)} ${ev.sector}`,
        waveX + 18,
        ry
      );
    });
  }

  // BOTTOM FULL-WIDTH SUMMARY BAR
  const footY = 792;
  const footH = 180;
  ctx.fillStyle = '#111511';
  ctx.fillRect(28, footY, W - 56, footH);
  ctx.strokeStyle = '#2e3c2e';
  ctx.strokeRect(28, footY, W - 56, footH);

  ctx.fillStyle = '#d5ddd3';
  ctx.font = '600 15px "IBM Plex Mono", monospace';
  ctx.fillText('04 // CONCENTRATION SECTOR & VOICE CLARITY BREAKDOWN', 46, footY + 30);

  ctx.fillStyle = '#4ade80';
  ctx.font = '700 20px "IBM Plex Mono", monospace';
  ctx.fillText(payload.spatial.concentrationLabel, 46, footY + 66);

  ctx.fillStyle = '#8b9c89';
  ctx.font = '500 13px "IBM Plex Mono", monospace';
  ctx.fillText(
    `CURRENT AI CLASS: ${DISTRESS_META[payload.ai.classification].label} (${payload.ai.confidence}% EXP.)  |  CLEAREST MIC: ${payload.spatial.clearestMic}  |  BEARING: ${payload.spatial.bearingDeg !== null ? `${String(payload.spatial.bearingDeg).padStart(3, '0')}°` : 'N/A'}`,
    46,
    footY + 94
  );

  // 4 mic clarity cards in footer
  MIC_IDS.forEach((id, i) => {
    const bx = 46 + i * 380;
    const by = footY + 112;
    const ch = payload.channels[id];
    const m = MIC_META[id];
    ctx.fillStyle = '#0c100c';
    ctx.fillRect(bx, by, 356, 52);
    ctx.strokeStyle = m.color + '88';
    ctx.strokeRect(bx, by, 356, 52);

    ctx.fillStyle = m.color;
    ctx.font = '700 14px "IBM Plex Mono", monospace';
    ctx.fillText(`${id} (${m.pin}) — ${m.corner}`, bx + 12, by + 22);
    ctx.fillStyle = '#d5ddd3';
    ctx.font = '500 12px "IBM Plex Mono", monospace';
    ctx.fillText(
      `CLARITY: ${ch.clarityScore}%  |  PEAK: ${ch.peak}  |  SNR: ${ch.snrDb.toFixed(1)} dB`,
      bx + 12,
      by + 42
    );
  });

  return canvas;
}

export function downloadPlotMapPNG(payload: PlotExportPayload) {
  const canvas = renderPlotMapCanvas(payload);
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `rubbleear-plot-map-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  a.click();
}

export function downloadInteractivePlotHTML(payload: PlotExportPayload) {
  const canvas = renderPlotMapCanvas(payload);
  const imgData = canvas.toDataURL('image/png');
  const rows = payload.events
    .map((ev) => {
      const m = DISTRESS_META[ev.classification];
      return `<tr>
        <td>${ev.id}</td>
        <td>${new Date(ev.timestamp).toLocaleTimeString('en-GB', { hour12: false })}</td>
        <td style="color:${m.color};font-weight:700">${m.label}</td>
        <td>${ev.confidence}%</td>
        <td>${ev.clearestMic}</td>
        <td>${ev.firstResponder}</td>
        <td>${ev.peakAmplitude}</td>
        <td>${ev.bearingDeg !== null ? `${String(ev.bearingDeg).padStart(3, '0')}°` : 'N/A'}</td>
        <td>${ev.sector}</td>
      </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>RubbleEar Tactical Plot Map Report</title>
<style>
  body { margin: 0; padding: 24px; background: #0b0e0b; color: #d5ddd3; font-family: "IBM Plex Mono", monospace; }
  .wrap { max-width: 1280px; margin: 0 auto; }
  h1 { color: #4ade80; font-size: 20px; margin: 0 0 8px; }
  p.meta { color: #8b9c89; font-size: 13px; margin: 0 0 18px; }
  img { width: 100%; border: 1px solid #2e3c2e; display: block; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; background: #111511; border: 1px solid #2e3c2e; font-size: 13px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #222b22; text-align: left; }
  th { background: #161c16; color: #9eb09c; }
</style>
</head>
<body>
  <div class="wrap">
    <h1>RUBBLEEAR // ACOUSTIC PLOT MAP REPORT</h1>
    <p class="meta">Mode: ${payload.mode} | Noise Gate: +${payload.ai.noiseGateThreshold} ΔADC | Useful Events: ${payload.events.length} | External Noise Suppressed: ${payload.ai.suppressedNoiseCount}</p>
    <img src="${imgData}" alt="RubbleEar Acoustic Plot Map" />
    <table>
      <thead>
        <tr><th>ID</th><th>Time</th><th>Physical-AI Class</th><th>Conf. (Exp)</th><th>Clearest Mic</th><th>First Resp.</th><th>Peak</th><th>Bearing</th><th>Sector</th></tr>
      </thead>
      <tbody>
        ${rows || '<tr><td colspan="9">No distress events recorded yet.</td></tr>'}
      </tbody>
    </table>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rubbleear-plot-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
