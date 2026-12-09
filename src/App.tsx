import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileCode2,
  ImageDown,
  Pause,
  Play,
  Radar,
  Shield,
} from 'lucide-react';
import { AcousticOscilloscope } from './components/AcousticOscilloscope';
import { EventLogAndStatus } from './components/EventLogAndStatus';
import { PhysicalAIPanel } from './components/PhysicalAIPanel';
import { RescueAIAgent } from './components/RescueAIAgent';
import { TacticalArrayScope } from './components/TacticalArrayScope';
import { VoiceClarityDeck } from './components/VoiceClarityDeck';
import { DemoAcousticSimulator, parseHardwarePacket } from './engine/dataSource';
import { PhysicalAIEngine } from './engine/physicalAI';
import {
  downloadInteractivePlotHTML,
  downloadPlotMapPNG,
} from './engine/plotExporter';
import {
  ChannelTelemetry,
  DemoScenario,
  DistressEvent,
  HardwareStatus,
  MicId,
  PhysicalAIState,
  RawSample,
  SpatialEstimate,
  SystemMode,
  WaveformPoint,
} from './engine/types';

function createInitialChannels(): Record<MicId, ChannelTelemetry> {
  const mk = (id: MicId): ChannelTelemetry => ({
    id,
    enabled: true,
    raw: 92,
    noiseFloor: 92,
    noiseSigma: 4.0,
    processed: 0,
    peak: 0,
    snrDb: 0,
    clarityScore: 25,
    active: false,
    eqBands: new Array(10).fill(0.08),
  });
  return { M1: mk('M1'), M2: mk('M2'), M3: mk('M3'), M4: mk('M4') };
}

const INITIAL_SPATIAL: SpatialEstimate = {
  valid: false,
  x: 0,
  y: 0,
  bearingDeg: null,
  sector: 'STANDBY — ALL SECTORS',
  clearestMic: 'M1',
  firstResponder: null,
  concentrationLabel: 'AUTO-ACQUIRING 4-MIC WAVEFORM STREAM...',
  confidence: 0,
};

const INITIAL_AI: PhysicalAIState = {
  classification: 'QUIET',
  confidence: 95,
  crestFactor: 0,
  sustainMs: 0,
  modulationHz: 0,
  noiseGateThreshold: 8,
  ambientFloorAvg: 92,
  ambientSigmaAvg: 4.0,
  isCalibrating: false,
  calibrationProgress: 100,
  suppressedNoiseCount: 0,
  usefulEventCount: 0,
  reason: 'Initializing variance-aware Physical-AI noise floor...',
};

export function App() {
  const [isMonitoring, setIsMonitoring] = useState(true);
  const [mode, setMode] = useState<SystemMode>('DEMO');
  const [scenario, setScenario] = useState<DemoScenario>('AUTO_CYCLE');
  const [enabledMics, setEnabledMics] = useState<Record<MicId, boolean>>({
    M1: true,
    M2: true,
    M3: true,
    M4: true,
  });

  const [channels, setChannels] = useState<Record<MicId, ChannelTelemetry>>(
    createInitialChannels
  );
  const [spatial, setSpatial] = useState<SpatialEstimate>(INITIAL_SPATIAL);
  const [ai, setAi] = useState<PhysicalAIState>(INITIAL_AI);
  const [waveform, setWaveform] = useState<WaveformPoint[]>([]);
  const [events, setEvents] = useState<DistressEvent[]>([]);
  const [uptimeSec, setUptimeSec] = useState(0);
  const [hardware, setHardware] = useState<HardwareStatus>({
    mode: 'DEMO',
    connected: false,
    portLabel: 'DEMO SIMULATOR',
    sampleRateHz: 25,
    packetsReceived: 0,
    lastPacketAt: null,
    error: null,
  });

  const engineRef = useRef<PhysicalAIEngine>(new PhysicalAIEngine());
  const simRef = useRef<DemoAcousticSimulator>(new DemoAcousticSimulator());
  const enabledRef = useRef(enabledMics);
  const monitoringRef = useRef(isMonitoring);
  const wsRef = useRef<WebSocket | null>(null);
  const serialAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    enabledRef.current = enabledMics;
  }, [enabledMics]);

  useEffect(() => {
    monitoringRef.current = isMonitoring;
  }, [isMonitoring]);

  const ingestSample = useCallback((sample: RawSample, rateHz = 25) => {
    if (!monitoringRef.current) return;
    const res = engineRef.current.process(sample, enabledRef.current, rateHz);
    setChannels(res.channels);
    setSpatial(res.spatial);
    setAi(res.ai);
    setWaveform((prev) => {
      const next = [...prev, res.waveformPoint];
      return next.length > 150 ? next.slice(-150) : next;
    });
    if (res.newEvent) {
      setEvents((prev) => [res.newEvent!, ...prev].slice(0, 60));
    }
    setHardware((prev) => ({
      ...prev,
      packetsReceived: prev.packetsReceived + 1,
      lastPacketAt: sample.timestamp,
    }));
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (monitoringRef.current) {
        setUptimeSec((s) => s + 1);
      }
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Automatic 25 Hz Demo Wave Stream (starts immediately on load)
  useEffect(() => {
    if (mode !== 'DEMO') return;
    const id = window.setInterval(() => {
      if (!monitoringRef.current) return;
      const sample = simRef.current.nextSample();
      ingestSample(sample, 25);
    }, 40);
    return () => clearInterval(id);
  }, [mode, ingestSample]);

  const cleanupHardware = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (serialAbortRef.current) {
      serialAbortRef.current.abort();
      serialAbortRef.current = null;
    }
  }, []);

  useEffect(() => cleanupHardware, [cleanupHardware]);

  const handleSwitchDemo = () => {
    cleanupHardware();
    setMode('DEMO');
    setHardware({
      mode: 'DEMO',
      connected: false,
      portLabel: 'DEMO SIMULATOR',
      sampleRateHz: 25,
      packetsReceived: 0,
      lastPacketAt: null,
      error: null,
    });
  };

  const handleConnectSerial = async () => {
    cleanupHardware();
    const nav = navigator as Navigator & {
      serial?: {
        requestPort: () => Promise<{
          open: (opts: { baudRate: number }) => Promise<void>;
          readable: ReadableStream<Uint8Array> | null;
          close: () => Promise<void>;
        }>;
      };
    };

    if (!nav.serial) {
      setHardware((prev) => ({
        ...prev,
        error:
          'Web Serial API requires Chrome/Edge over HTTPS or localhost. Staying in Demo Mode.',
      }));
      return;
    }

    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      setMode('LIVE_SERIAL');
      setHardware({
        mode: 'LIVE_SERIAL',
        connected: true,
        portLabel: 'UNO Q USB @ 115200',
        sampleRateHz: 25,
        packetsReceived: 0,
        lastPacketAt: null,
        error: null,
      });

      const abort = new AbortController();
      serialAbortRef.current = abort;
      const decoder = new TextDecoder();
      let buffer = '';

      if (port.readable) {
        const reader = port.readable.getReader();
        try {
          while (!abort.signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              const pkt = parseHardwarePacket(line);
              if (pkt) ingestSample(pkt, 25);
            }
          }
        } finally {
          reader.releaseLock();
          await port.close().catch(() => {});
        }
      }
    } catch (err) {
      setHardware((prev) => ({
        ...prev,
        connected: false,
        error: err instanceof Error ? err.message : 'USB Serial connection failed.',
      }));
    }
  };

  const handleConnectWs = (url: string) => {
    cleanupHardware();
    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;
      setMode('LIVE_WS');
      setHardware({
        mode: 'LIVE_WS',
        connected: false,
        portLabel: url,
        sampleRateHz: 25,
        packetsReceived: 0,
        lastPacketAt: null,
        error: null,
      });

      ws.onopen = () => {
        setHardware((prev) => ({ ...prev, connected: true, error: null }));
      };
      ws.onmessage = (ev) => {
        const pkt = parseHardwarePacket(String(ev.data));
        if (pkt) ingestSample(pkt, 25);
      };
      ws.onerror = () => {
        setHardware((prev) => ({
          ...prev,
          connected: false,
          error: `WebSocket error connecting to ${url}`,
        }));
      };
      ws.onclose = () => {
        setHardware((prev) => ({ ...prev, connected: false }));
      };
    } catch (err) {
      setHardware((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Invalid WebSocket URL',
      }));
    }
  };

  const handleScenarioChange = (sc: DemoScenario) => {
    setScenario(sc);
    simRef.current.setScenario(sc);
  };

  const handleGateChange = (margin: number) => {
    engineRef.current.setGateMargin(margin);
    setAi((prev) => ({ ...prev, noiseGateThreshold: margin }));
  };

  const handleCalibrateFloor = () => {
    engineRef.current.startCalibration();
  };

  const handleToggleMic = (id: MicId) => {
    setEnabledMics((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleClearEvents = () => {
    setEvents([]);
    engineRef.current.resetStats();
  };

  const handleExportPNG = () => {
    downloadPlotMapPNG({ mode, channels, spatial, ai, events, waveform });
  };

  const handleExportHTML = () => {
    downloadInteractivePlotHTML({ mode, channels, spatial, ai, events, waveform });
  };

  return (
    <div className="min-h-screen bg-[#0b0e0b] text-[#d5ddd3]">
      {/* Top Military-Tactical Command Header */}
      <header className="sticky top-0 z-30 border-b border-[#273127] bg-[#0e130e]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center border border-[#4ade80]/60 bg-[#131b13]">
              <Radar className="h-5 w-5 text-[#4ade80]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-mono-tech text-base font-bold tracking-[0.18em] text-[#d5ddd3]">
                  RUBBLEEAR
                </h1>
                <span className="border border-[#334233] bg-[#161e16] px-1.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#4ade80]">
                  TACTICAL MK-II
                </span>
              </div>
              <p className="font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
                MULTI-MICROPHONE ARRAY &amp; PHYSICAL-AI DISTRESS DETECTION CONSOLE
              </p>
            </div>
          </div>

          {/* Center Status Badges */}
          <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px]">
            <span
              className={`flex items-center gap-1.5 border px-2.5 py-1 font-semibold ${
                isMonitoring
                  ? 'border-[#4ade80]/50 bg-[#4ade80]/10 text-[#4ade80]'
                  : 'border-[#eab308]/50 bg-[#eab308]/10 text-[#eab308]'
              }`}
            >
              <span
                className={`h-2 w-2 ${
                  isMonitoring ? 'bg-[#4ade80] animate-pulse' : 'bg-[#eab308]'
                }`}
              />
              {isMonitoring ? 'AUTO-SCANNING' : 'PAUSED'}
            </span>

            <span
              className={`flex items-center gap-1.5 border px-2.5 py-1 font-semibold ${
                mode === 'DEMO'
                  ? 'border-[#eab308]/50 bg-[#eab308]/10 text-[#eab308]'
                  : hardware.connected
                  ? 'border-[#4ade80]/50 bg-[#4ade80]/10 text-[#4ade80]'
                  : 'border-[#ef4444]/50 bg-[#ef4444]/10 text-[#ef4444]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              {mode === 'DEMO'
                ? 'DEMO MODE (SIMULATED)'
                : hardware.connected
                ? 'LIVE HARDWARE (UNO Q)'
                : 'HW OFFLINE'}
            </span>
          </div>

          {/* Right Controls */}
          <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px]">
            <button
              type="button"
              onClick={() => setIsMonitoring((v) => !v)}
              className="flex items-center gap-1.5 border border-[#334233] bg-[#141a14] px-3 py-1.5 font-semibold text-[#d5ddd3] hover:border-[#4ade80] hover:text-[#4ade80] cursor-pointer"
            >
              {isMonitoring ? (
                <>
                  <Pause className="h-3.5 w-3.5" /> PAUSE
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" /> RESUME
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportPNG}
              className="flex items-center gap-1.5 border border-[#4ade80]/60 bg-[#4ade80]/15 px-3 py-1.5 font-bold text-[#4ade80] hover:bg-[#4ade80]/25 cursor-pointer"
              title="Download high-res 2D Array + Waveform Plot Map PNG"
            >
              <ImageDown className="h-3.5 w-3.5" /> EXPORT PLOT MAP (.PNG)
            </button>

            <button
              type="button"
              onClick={handleExportHTML}
              className="flex items-center gap-1.5 border border-[#d6c38b]/60 bg-[#d6c38b]/10 px-3 py-1.5 font-semibold text-[#d6c38b] hover:bg-[#d6c38b]/20 cursor-pointer"
              title="Download standalone interactive HTML Plot Map Report"
            >
              <FileCode2 className="h-3.5 w-3.5" /> PLOT REPORT (.HTML)
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1640px] p-3.5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border border-[#2d3c2d] bg-[#121812] px-4 py-2 font-mono-tech text-xs">
          <div className="flex items-center gap-2.5">
            <span className="bg-[#4ade80] px-1.5 py-0.5 text-[10px] font-bold text-[#090c09]">
              FOCUS LOCK
            </span>
            <span className="font-bold tracking-wide text-[#d5ddd3]">
              {spatial.concentrationLabel}
            </span>
          </div>
          <div className="text-[11px] text-[#8b9c89]">
            PRECISION GATE: FLOOR {ai.ambientFloorAvg} ± {ai.ambientSigmaAvg.toFixed(1)}σ (+
            {ai.noiseGateThreshold} ΔADC) · MEDIAN-3 FILTER ON
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
          <div className="flex flex-col gap-3.5 lg:col-span-7">
            <TacticalArrayScope
              channels={channels}
              spatial={spatial}
              ai={ai}
              events={events}
            />
            <VoiceClarityDeck
              channels={channels}
              spatial={spatial}
              onToggleMic={handleToggleMic}
            />
          </div>

          <div className="flex flex-col gap-3.5 lg:col-span-5">
            <RescueAIAgent
              channels={channels}
              spatial={spatial}
              ai={ai}
              events={events}
              hardware={hardware}
              onCalibrateFloor={handleCalibrateFloor}
              onExportPNG={handleExportPNG}
            />
            <PhysicalAIPanel
              ai={ai}
              mode={mode}
              scenario={scenario}
              onScenarioChange={handleScenarioChange}
              onGateChange={handleGateChange}
              onCalibrateFloor={handleCalibrateFloor}
            />
            <AcousticOscilloscope
              waveform={waveform}
              noiseGateThreshold={ai.noiseGateThreshold}
            />
            <EventLogAndStatus
              events={events}
              hardware={hardware}
              uptimeSec={uptimeSec}
              onClearEvents={handleClearEvents}
              onConnectSerial={handleConnectSerial}
              onConnectWs={handleConnectWs}
              onSwitchDemo={handleSwitchDemo}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
