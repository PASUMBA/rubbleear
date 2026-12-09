import React, { useState } from 'react';
import { Cable, Radio, Trash2, Usb, Wifi } from 'lucide-react';
import {
  DISTRESS_META,
  DistressEvent,
  HardwareStatus,
  MIC_META,
} from '../engine/types';

interface Props {
  events: DistressEvent[];
  hardware: HardwareStatus;
  uptimeSec: number;
  onClearEvents: () => void;
  onConnectSerial: () => void;
  onConnectWs: (url: string) => void;
  onSwitchDemo: () => void;
}

function formatUptime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const EventLogAndStatus: React.FC<Props> = ({
  events,
  hardware,
  uptimeSec,
  onClearEvents,
  onConnectSerial,
  onConnectWs,
  onSwitchDemo,
}) => {
  const [wsUrl, setWsUrl] = useState('ws://localhost:8765');

  return (
    <div className="flex flex-col gap-3.5">
      {/* Chronological Distress Event Log */}
      <section className="tac-panel flex flex-col">
        <div className="flex items-center justify-between border-b border-[#273127] bg-[#141a14] px-4 py-2">
          <div className="flex items-center gap-2">
            <Radio className="h-3.5 w-3.5 text-[#f97316]" />
            <h2 className="font-mono-tech text-xs font-bold tracking-[0.14em] text-[#d5ddd3] uppercase">
              DISTRESS EVENT LOG ({events.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClearEvents}
            className="flex items-center gap-1 border border-[#2d3b2d] bg-[#0c100c] px-2 py-0.5 font-mono-tech text-[10px] text-[#8b9c89] hover:border-[#ef4444] hover:text-[#ef4444] cursor-pointer"
          >
            <Trash2 className="h-3 w-3" /> CLEAR
          </button>
        </div>

        <div className="max-h-[190px] overflow-y-auto bg-[#0b0e0b] font-mono-tech text-[11px]">
          {events.length === 0 ? (
            <div className="px-4 py-6 text-center text-[#6d7d6c]">
              Listening above adaptive noise gate — useful distress signatures will appear here.
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 bg-[#121712] text-[10px] text-[#7c8a7b]">
                <tr className="border-b border-[#222b22]">
                  <th className="px-3 py-1.5">TIME</th>
                  <th className="px-2 py-1.5">CLASS</th>
                  <th className="px-2 py-1.5">MIC/1ST</th>
                  <th className="px-2 py-1.5">PEAK</th>
                  <th className="px-2 py-1.5">SECTOR</th>
                </tr>
              </thead>
              <tbody>
                {events.slice(0, 25).map((ev) => {
                  const m = DISTRESS_META[ev.classification];
                  return (
                    <tr
                      key={ev.id}
                      className="border-b border-[#192019] hover:bg-[#131913]"
                    >
                      <td className="px-3 py-1.5 text-[#8b9c89]">
                        {new Date(ev.timestamp).toLocaleTimeString('en-GB', {
                          hour12: false,
                        })}
                      </td>
                      <td
                        className="px-2 py-1.5 font-bold"
                        style={{ color: m.color }}
                      >
                        {m.shortTag} ({ev.confidence}%)
                      </td>
                      <td className="px-2 py-1.5">
                        <span style={{ color: MIC_META[ev.clearestMic].color }}>
                          {ev.clearestMic}
                        </span>
                        <span className="text-[#6d7d6c]">/{ev.firstResponder}</span>
                      </td>
                      <td className="px-2 py-1.5 text-[#d5ddd3]">
                        {ev.peakAmplitude}
                      </td>
                      <td className="px-2 py-1.5 text-[#9eb09c]">
                        {ev.sector.replace('SECTOR ', '')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Hardware Connection & Arduino UNO Q Telemetry */}
      <section className="tac-panel flex flex-col">
        <div className="flex items-center justify-between border-b border-[#273127] bg-[#141a14] px-4 py-2">
          <div className="flex items-center gap-2">
            <Cable className="h-3.5 w-3.5 text-[#4ade80]" />
            <h2 className="font-mono-tech text-xs font-bold tracking-[0.14em] text-[#d5ddd3] uppercase">
              ARDUINO UNO Q // HARDWARE LINK
            </h2>
          </div>
          <span
            className={`font-mono-tech text-[10px] font-bold ${
              hardware.mode === 'DEMO'
                ? 'text-[#eab308]'
                : hardware.connected
                ? 'text-[#4ade80]'
                : 'text-[#ef4444]'
            }`}
          >
            {hardware.mode === 'DEMO'
              ? 'SIMULATED (NO HW)'
              : hardware.connected
              ? 'UNO Q VERIFIED'
              : 'DISCONNECTED'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-px border-b border-[#273127] bg-[#273127] font-mono-tech text-[10px]">
          <div className="bg-[#0e130e] px-3 py-2">
            <div className="text-[#6d7d6c]">LINK SOURCE</div>
            <div className="mt-0.5 font-semibold text-[#d5ddd3] truncate">
              {hardware.portLabel}
            </div>
          </div>
          <div className="bg-[#0e130e] px-3 py-2">
            <div className="text-[#6d7d6c]">PACKETS / RATE</div>
            <div className="mt-0.5 font-semibold text-[#d5ddd3]">
              {hardware.packetsReceived} ({hardware.sampleRateHz}Hz)
            </div>
          </div>
          <div className="bg-[#0e130e] px-3 py-2">
            <div className="text-[#6d7d6c]">UPTIME</div>
            <div className="mt-0.5 font-semibold text-[#4ade80]">
              {formatUptime(uptimeSec)}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 p-3 font-mono-tech text-[10px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onSwitchDemo}
              className={`border px-2.5 py-1.5 font-semibold cursor-pointer ${
                hardware.mode === 'DEMO'
                  ? 'border-[#eab308] bg-[#eab308]/15 text-[#eab308]'
                  : 'border-[#2d3b2d] bg-[#0c100c] text-[#8b9c89] hover:text-[#d5ddd3]'
              }`}
            >
              DEMO SIM
            </button>
            <button
              type="button"
              onClick={onConnectSerial}
              className={`flex items-center gap-1 border px-2.5 py-1.5 font-semibold cursor-pointer ${
                hardware.mode === 'LIVE_SERIAL' && hardware.connected
                  ? 'border-[#4ade80] bg-[#4ade80]/15 text-[#4ade80]'
                  : 'border-[#2d3b2d] bg-[#0c100c] text-[#9eb09c] hover:border-[#4ade80] hover:text-[#4ade80]'
              }`}
            >
              <Usb className="h-3 w-3" /> USB SERIAL (115200)
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={wsUrl}
              onChange={(e) => setWsUrl(e.target.value)}
              placeholder="ws://localhost:8765"
              className="flex-1 border border-[#273127] bg-[#090c09] px-2 py-1 text-[10px] text-[#d5ddd3] focus:border-[#4ade80] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onConnectWs(wsUrl)}
              className="flex items-center gap-1 border border-[#2d3b2d] bg-[#0c100c] px-2.5 py-1 font-semibold text-[#9eb09c] hover:border-[#4ade80] hover:text-[#4ade80] cursor-pointer"
            >
              <Wifi className="h-3 w-3" /> WS LINK
            </button>
          </div>

          {hardware.error && (
            <div className="border border-[#ef4444]/50 bg-[#ef4444]/10 px-2.5 py-1.5 text-[#fca5a5]">
              {hardware.error}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
