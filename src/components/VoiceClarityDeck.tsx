import React from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import {
  ChannelTelemetry,
  MIC_IDS,
  MIC_META,
  MicId,
  SpatialEstimate,
} from '../engine/types';

interface Props {
  channels: Record<MicId, ChannelTelemetry>;
  spatial: SpatialEstimate;
  onToggleMic: (id: MicId) => void;
}

export const VoiceClarityDeck: React.FC<Props> = ({
  channels,
  spatial,
  onToggleMic,
}) => {
  return (
    <section className="tac-panel flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#273127] bg-[#141a14] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-[#eab308]" />
          <h2 className="font-mono-tech text-xs font-bold tracking-[0.14em] text-[#d5ddd3] uppercase">
            VOICE CLARITY DECK // M1–M4 CHANNEL DOMINANCE &amp; LIVE EQUALIZER
          </h2>
        </div>
        <div className="font-mono-tech text-[11px] text-[#9eb09c]">
          CLEAREST LOCK:{' '}
          <span
            className="font-bold"
            style={{ color: MIC_META[spatial.clearestMic].color }}
          >
            {spatial.clearestMic} ({MIC_META[spatial.clearestMic].pin})
          </span>
        </div>
      </div>

      {/* Creative Clarity Dominance Ribbon */}
      <div className="border-b border-[#273127] bg-[#0c100c] px-4 py-3">
        <div className="mb-1.5 flex items-center justify-between font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
          <span>RELATIVE VOICE CLARITY DOMINANCE RIBBON</span>
          <span>100% NORMALIZED</span>
        </div>
        <div className="flex h-5 w-full overflow-hidden border border-[#2d3a2d] bg-[#080b08]">
          {MIC_IDS.map((id) => {
            const ch = channels[id];
            const m = MIC_META[id];
            const widthPct = ch.enabled ? Math.max(4, ch.clarityScore) : 0;
            return (
              <div
                key={id}
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: m.color + (spatial.clearestMic === id ? 'cc' : '55'),
                }}
                className="flex items-center justify-center border-r border-[#0b0e0b] font-mono-tech text-[10px] font-bold text-[#090c09] transition-all duration-150"
                title={`${id} (${m.pin}): ${ch.clarityScore}% clarity`}
              >
                {ch.enabled && ch.clarityScore >= 14 ? `${id} ${ch.clarityScore}%` : ''}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4 Creative Tactical Mic Pods */}
      <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {MIC_IDS.map((id) => {
          const ch = channels[id];
          const m = MIC_META[id];
          const isClearest = spatial.valid && spatial.clearestMic === id && ch.enabled;
          const circumference = 2 * Math.PI * 24;
          const dashOffset = circumference * (1 - ch.clarityScore / 100);

          return (
            <div
              key={id}
              className="tac-inset flex flex-col justify-between p-3 transition-colors"
              style={{
                borderColor: isClearest ? m.color : ch.enabled ? '#263226' : '#1b211b',
                opacity: ch.enabled ? 1 : 0.55,
              }}
            >
              {/* Top row: Mic ID + Toggle */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2"
                      style={{ backgroundColor: ch.enabled ? m.color : '#475569' }}
                    />
                    <span className="font-mono-tech text-xs font-bold text-[#d5ddd3]">
                      {m.label}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#7c8a7b]">
                      {m.pin}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono-tech text-[10px] text-[#6d7d6c]">
                    {m.cornerLabel}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleMic(id)}
                  className="flex items-center gap-1 border border-[#2d3b2d] bg-[#131913] px-1.5 py-1 font-mono-tech text-[10px] text-[#9eb09c] hover:border-[#4ade80] hover:text-[#d5ddd3] cursor-pointer"
                  title={ch.enabled ? `Mute ${id}` : `Enable ${id}`}
                >
                  {ch.enabled ? (
                    <>
                      <Mic className="h-3 w-3 text-[#4ade80]" /> ON
                    </>
                  ) : (
                    <>
                      <MicOff className="h-3 w-3 text-[#ef4444]" /> OFF
                    </>
                  )}
                </button>
              </div>

              {/* Clearest / Per-Mic Voice Detected Badge */}
              <div className="mt-2 h-5">
                {isClearest ? (
                  <span
                    className="inline-block px-1.5 py-0.5 font-mono-tech text-[10px] font-bold tracking-wider uppercase"
                    style={{ backgroundColor: m.color, color: '#090c09' }}
                  >
                    #1 CLEAREST · VOICE
                  </span>
                ) : ch.active ? (
                  <span
                    className="inline-block border px-1.5 py-0.5 font-mono-tech text-[10px] font-bold tracking-wider uppercase"
                    style={{
                      borderColor: m.color,
                      backgroundColor: m.color + '20',
                      color: m.color,
                    }}
                  >
                    VOICE DETECTED
                  </span>
                ) : (
                  <span className="font-mono-tech text-[10px] text-[#5e6e5d]">
                    LISTENING
                  </span>
                )}
              </div>

              {/* Middle: Radial Clarity Ring + 10-band Live Equalizer */}
              <div className="my-2.5 flex items-center justify-between gap-2">
                <div className="relative h-14 w-14 shrink-0">
                  <svg className="h-14 w-14 -rotate-90" viewBox="0 0 60 60">
                    <circle
                      cx="30"
                      cy="30"
                      r="24"
                      fill="none"
                      stroke="#1d261d"
                      strokeWidth="5"
                    />
                    <circle
                      cx="30"
                      cy="30"
                      r="24"
                      fill="none"
                      stroke={ch.enabled ? m.color : '#334155'}
                      strokeWidth="5"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      className="transition-all duration-150"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center font-mono-tech">
                    <span className="text-xs font-bold text-[#d5ddd3]">
                      {ch.clarityScore}%
                    </span>
                  </div>
                </div>

                {/* 10-band tactical equalizer */}
                <div className="flex h-12 flex-1 items-end gap-[3px] border border-[#1d261d] bg-[#080b08] p-1.5">
                  {ch.eqBands.map((band, idx) => (
                    <div
                      key={idx}
                      className="flex-1 transition-all duration-100"
                      style={{
                        height: `${Math.round(band * 100)}%`,
                        backgroundColor: ch.enabled ? m.color : '#334155',
                        opacity: 0.45 + band * 0.55,
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Bottom metrics: Raw vs Processed, Peak, SNR */}
              <div className="grid grid-cols-3 gap-1 border-t border-[#1e271e] pt-2 font-mono-tech text-[10px]">
                <div>
                  <div className="text-[#6d7d6c]">RAW/PROC</div>
                  <div className="font-semibold text-[#d5ddd3]">
                    {ch.raw}/{ch.processed}
                  </div>
                </div>
                <div>
                  <div className="text-[#6d7d6c]">PEAK</div>
                  <div className="font-semibold text-[#eab308]">{ch.peak}</div>
                </div>
                <div>
                  <div className="text-[#6d7d6c]">SNR</div>
                  <div className="font-semibold text-[#4ade80]">
                    {ch.snrDb.toFixed(1)}dB
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
