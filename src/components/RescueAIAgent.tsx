import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ChannelTelemetry,
  DISTRESS_META,
  DistressEvent,
  HardwareStatus,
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
  hardware: HardwareStatus;
  onCalibrateFloor: () => void;
  onExportPNG: () => void;
}

interface AgentMessage {
  id: string;
  role: 'agent' | 'operator';
  text: string;
  time: string;
}

function nowTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

export const RescueAIAgent: React.FC<Props> = ({
  channels,
  spatial,
  ai,
  events,
  hardware,
  onCalibrateFloor,
  onExportPNG,
}) => {
  const [input, setInput] = useState('');
  const [voiceBrief, setVoiceBrief] = useState(false);
  const [messages, setMessages] = useState<AgentMessage[]>([
    {
      id: 'init-1',
      role: 'agent',
      time: nowTime(),
      text: 'RUBBLEEAR AI COPILOT ONLINE. Monitoring M1–M4 continuously. Ask where to focus, check mic clarity, calibrate floor, or export a plot map.',
    },
  ]);

  const listRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenRef = useRef<number>(0);

  // Live autonomous tactical brief derived from real-time array state
  const liveBrief = useMemo(() => {
    const activeMics = MIC_IDS.filter((id) => channels[id].active);
    if (ai.isCalibrating) {
      return `CALIBRATING: Sampling ambient site noise across M1–M4 (${ai.calibrationProgress}%). Hold silence.`;
    }
    if (spatial.valid && activeMics.length > 0) {
      const cls = DISTRESS_META[ai.classification].label;
      const best = channels[spatial.clearestMic];
      return `ACTION: ${cls} detected on ${activeMics.join(', ')}. Concentrate in ${spatial.sector} near ${spatial.clearestMic} (${MIC_META[spatial.clearestMic].pin})${
        spatial.bearingDeg !== null ? ` · bearing ${String(spatial.bearingDeg).padStart(3, '0')}°` : ''
      } · SNR ${best.snrDb.toFixed(1)} dB.`;
    }
    if (events.length > 0) {
      const latest = events[0];
      return `STANDBY: Listening on all 4 mics. Last confirmed pickup was ${DISTRESS_META[latest.classification].shortTag} in ${latest.sector} (${latest.clearestMic}).`;
    }
    return `SCANNING: All 4 channels nominal (floor ${ai.ambientFloorAvg} ± ${ai.ambientSigmaAvg.toFixed(1)}, gate +${ai.noiseGateThreshold}). Waiting for vocal or impact signal.`;
  }, [channels, spatial, ai, events]);

  // Optional Web Speech API voice alert on new high-priority distress events
  useEffect(() => {
    if (!voiceBrief || events.length === 0) return;
    const latest = events[0];
    if (latest.timestamp <= lastSpokenRef.current) return;
    if (Date.now() - lastSpokenRef.current < 4500) return;
    lastSpokenRef.current = latest.timestamp;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(
          `${DISTRESS_META[latest.classification].shortTag} detected in ${latest.sector}, clearest on ${latest.clearestMic}.`
        );
        utter.rate = 1.08;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore browser speech restrictions
      }
    }
  }, [events, voiceBrief]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  const buildReply = (queryRaw: string): string => {
    const q = queryRaw.toLowerCase().trim();

    if (q.includes('calibrat')) {
      onCalibrateFloor();
      return 'Started 3-second site floor calibration across M1–M4. Keep the array steady while μ ± σ locks in.';
    }

    if (q.includes('plot') || q.includes('export') || q.includes('map') || q.includes('download')) {
      onExportPNG();
      return `Exported high-resolution Tactical Plot Map (.PNG) with ${events.length} logged distress pin(s) and 4-channel waveforms.`;
    }

    if (q.includes('where') || q.includes('focus') || q.includes('sector') || q.includes('concentrat')) {
      if (spatial.valid) {
        return `Focus on ${spatial.sector} near ${spatial.clearestMic} (${MIC_META[spatial.clearestMic].pin}), experimental bearing ${
          spatial.bearingDeg !== null ? `${String(spatial.bearingDeg).padStart(3, '0')}°` : 'N/A'
        }. Signal classified as ${DISTRESS_META[ai.classification].label} (${ai.confidence}% exp.).`;
      }
      if (events.length > 0) {
        const counts: Record<string, number> = {};
        for (const ev of events.slice(0, 20)) {
          counts[ev.sector] = (counts[ev.sector] || 0) + 1;
        }
        const topSector = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
        return `No active burst right this millisecond, but recent hotspot is ${topSector[0]} (${topSector[1]} of last ${Math.min(20, events.length)} detections).`;
      }
      return 'No distress cluster yet—keep scanning all 4 quadrants or lower the threshold slider if signals are faint.';
    }

    if (q.includes('mic') || q.includes('clear') || q.includes('status') || q.includes('channel')) {
      const ranked = [...MIC_IDS]
        .sort((a, b) => channels[b].clarityScore - channels[a].clarityScore)
        .map(
          (id) =>
            `${id}(${MIC_META[id].pin}): ${channels[id].enabled ? `${channels[id].clarityScore}% clarity, ${channels[id].processed}Δ, ${channels[id].snrDb.toFixed(1)}dB` : 'MUTED'}`
        )
        .join(' | ');
      return `Live channel ranking — ${ranked}.`;
    }

    if (q.includes('event') || q.includes('last') || q.includes('log') || q.includes('summary')) {
      if (events.length === 0) {
        return `0 distress events logged so far (${ai.suppressedNoiseCount} sub-gate samples ignored).`;
      }
      const tally: Record<string, number> = {};
      for (const ev of events) {
        const tag = DISTRESS_META[ev.classification].shortTag;
        tally[tag] = (tally[tag] || 0) + 1;
      }
      const breakdown = Object.entries(tally)
        .map(([k, v]) => `${k}:${v}`)
        .join(', ');
      const latest = events[0];
      return `${events.length} total detections (${breakdown}). Latest: ${DISTRESS_META[latest.classification].label} on ${latest.clearestMic} in ${latest.sector} (peak ${latest.peakAmplitude}).`;
    }

    if (q.includes('hardware') || q.includes('arduino') || q.includes('uno') || q.includes('wire') || q.includes('pin')) {
      return `Hardware: Arduino UNO Q — M1→A0, M2→A1, M3→A2, M4→A3 (common GND + regulated 3.3V buck; power UNO Q via USB/VIN). Link: ${hardware.mode} (${hardware.connected ? 'CONNECTED' : 'NOT CONNECTED'}). Flash firmware/rubbleear_unoq.ino at 115200 baud.`;
    }

    return `${liveBrief} (Commands: "where to focus", "mic status", "last events", "calibrate", "export plot", "hardware help".)`;
  };

  const handleSend = (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text) return;
    const opMsg: AgentMessage = {
      id: `op-${Date.now()}`,
      role: 'operator',
      time: nowTime(),
      text,
    };
    const replyMsg: AgentMessage = {
      id: `ag-${Date.now() + 1}`,
      role: 'agent',
      time: nowTime(),
      text: buildReply(text),
    };
    setMessages((prev) => [...prev.slice(-18), opMsg, replyMsg]);
    if (!overrideText) setInput('');
  };

  return (
    <section className="tac-panel flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#273127] bg-[#141a14] px-4 py-2">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[#4ade80]" />
          <h2 className="font-mono-tech text-xs font-bold tracking-[0.14em] text-[#d5ddd3] uppercase">
            AI RESCUE COPILOT // LIVE FIELD AGENT
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setVoiceBrief((v) => !v)}
          className={`flex items-center gap-1 border px-2 py-0.5 font-mono-tech text-[10px] font-semibold cursor-pointer ${
            voiceBrief
              ? 'border-[#4ade80] bg-[#4ade80]/15 text-[#4ade80]'
              : 'border-[#2d3b2d] bg-[#0c100c] text-[#8b9c89] hover:text-[#d5ddd3]'
          }`}
          title="Toggle spoken voice alerts for new distress detections"
        >
          {voiceBrief ? (
            <>
              <Volume2 className="h-3 w-3" /> VOICE BRIEF: ON
            </>
          ) : (
            <>
              <VolumeX className="h-3 w-3" /> VOICE BRIEF: OFF
            </>
          )}
        </button>
      </div>

      {/* Live Autonomous Tactical Recommendation */}
      <div className="border-b border-[#273127] bg-[#0e140e] px-3.5 py-2.5 font-mono-tech text-[11px]">
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-[#4ade80] uppercase">
          <Sparkles className="h-3 w-3" /> AUTONOMOUS TACTICAL BRIEF
        </div>
        <div className="leading-relaxed text-[#d5ddd3]">{liveBrief}</div>
      </div>

      {/* Quick Action Chips */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#222b22] bg-[#0b0e0b] px-3 py-2 font-mono-tech text-[10px]">
        {[
          { label: 'WHERE TO FOCUS?', cmd: 'where to focus' },
          { label: 'MIC STATUS', cmd: 'mic status' },
          { label: 'LAST EVENTS', cmd: 'last events' },
          { label: 'CALIBRATE', cmd: 'calibrate' },
          { label: 'EXPORT PLOT', cmd: 'export plot' },
          { label: 'UNO Q PINS', cmd: 'hardware help' },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => handleSend(item.cmd)}
            className="border border-[#2b382b] bg-[#111611] px-2 py-1 font-semibold text-[#9eb09c] hover:border-[#4ade80] hover:text-[#4ade80] cursor-pointer"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Conversation Feed */}
      <div
        ref={listRef}
        className="flex max-h-[165px] flex-col gap-2 overflow-y-auto bg-[#090c09] p-3 font-mono-tech text-[11px]"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={`border px-2.5 py-1.5 ${
              m.role === 'agent'
                ? 'border-[#253325] bg-[#101610] text-[#d5ddd3]'
                : 'ml-6 border-[#3b4730] bg-[#171d14] text-[#eab308]'
            }`}
          >
            <div className="mb-0.5 flex items-center justify-between text-[9px] text-[#6d7d6c]">
              <span className="font-bold uppercase">
                {m.role === 'agent' ? 'RUBBLEEAR AI' : 'OPERATOR'}
              </span>
              <span>{m.time}</span>
            </div>
            <div className="leading-snug">{m.text}</div>
          </div>
        ))}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="flex items-center gap-1.5 border-t border-[#273127] bg-[#0e130e] p-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask AI agent (e.g. where to focus, mic status, calibrate)..."
          className="flex-1 border border-[#273127] bg-[#090c09] px-2.5 py-1.5 font-mono-tech text-[11px] text-[#d5ddd3] placeholder:text-[#5d6c5c] focus:border-[#4ade80] focus:outline-none"
        />
        <button
          type="submit"
          className="flex items-center gap-1 border border-[#4ade80]/60 bg-[#4ade80]/15 px-3 py-1.5 font-mono-tech text-[11px] font-bold text-[#4ade80] hover:bg-[#4ade80]/25 cursor-pointer"
        >
          <Send className="h-3 w-3" /> ASK
        </button>
      </form>
    </section>
  );
};
