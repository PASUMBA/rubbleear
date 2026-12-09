import React from 'react';
import {
  Activity,
  Cpu,
  Crosshair,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DemoScenario,
  DISTRESS_META,
  PhysicalAIState,
  SystemMode,
} from '../engine/types';

interface Props {
  ai: PhysicalAIState;
  mode: SystemMode;
  scenario: DemoScenario;
  onScenarioChange: (sc: DemoScenario) => void;
  onGateChange: (margin: number) => void;
  onCalibrateFloor: () => void;
}

const SCENARIO_BUTTONS: Array<{ id: DemoScenario; label: string }> = [
  { id: 'AUTO_CYCLE', label: 'AUTO' },
  { id: 'TAPPING', label: 'TAPPING' },
  { id: 'MOANING', label: 'MOANING' },
  { id: 'BREATHING', label: 'BREATHING' },
  { id: 'VOICE', label: 'VOICE' },
  { id: 'NOISE_REJECT', label: 'EXT NOISE' },
];

export const PhysicalAIPanel: React.FC<Props> = ({
  ai,
  mode,
  scenario,
  onScenarioChange,
  onGateChange,
  onCalibrateFloor,
}) => {
  const meta = DISTRESS_META[ai.classification];

  return (
    <section className="tac-panel flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#273127] bg-[#141a14] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#4ade80]" />
          <h2 className="font-mono-tech text-xs font-bold tracking-[0.14em] text-[#d5ddd3] uppercase">
            ACOUSTICS // PHYSICAL-AI DISTRESS CLASSIFIER
          </h2>
        </div>
        <span className="font-mono-tech text-[10px] text-[#4ade80]">
          PRECISION DSP · 25Hz
        </span>
      </div>

      {/* Classification Readout */}
      <div className="border-b border-[#273127] bg-[#0c100c] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
              CLASSIFIED ACOUSTIC SIGNATURE
            </div>
            <div
              className="mt-1 font-mono-tech text-base font-bold tracking-wide"
              style={{ color: meta.color }}
            >
              {ai.isCalibrating
                ? `CALIBRATING FLOOR (${ai.calibrationProgress}%)`
                : meta.label}
            </div>
          </div>
          <div className="border border-[#273127] bg-[#111511] px-2.5 py-1.5 text-right font-mono-tech">
            <div className="text-[9px] text-[#7c8a7b]">EXP. CONF</div>
            <div className="text-sm font-bold text-[#d5ddd3]">
              {ai.confidence}%
            </div>
          </div>
        </div>

        <p className="mt-1.5 font-mono-tech text-[11px] text-[#8b9c89]">
          {ai.reason}
        </p>

        {/* Physical feature chips */}
        <div className="mt-3 grid grid-cols-3 gap-2 font-mono-tech text-[10px]">
          <div className="border border-[#222b22] bg-[#111511] px-2.5 py-1.5">
            <div className="text-[#6d7d6c]">CREST FACTOR</div>
            <div className="mt-0.5 text-xs font-bold text-[#d5ddd3]">
              {ai.crestFactor.toFixed(2)}
            </div>
          </div>
          <div className="border border-[#222b22] bg-[#111511] px-2.5 py-1.5">
            <div className="text-[#6d7d6c]">MODULATION</div>
            <div className="mt-0.5 text-xs font-bold text-[#d5ddd3]">
              {ai.modulationHz.toFixed(2)} Hz
            </div>
          </div>
          <div className="border border-[#222b22] bg-[#111511] px-2.5 py-1.5">
            <div className="text-[#6d7d6c]">FLOOR μ ± σ</div>
            <div className="mt-0.5 text-xs font-bold text-[#4ade80]">
              {ai.ambientFloorAvg} ± {ai.ambientSigmaAvg.toFixed(1)}
            </div>
          </div>
        </div>
      </div>

      {/* Adaptive Noise Gate & 1-Click Site Calibration */}
      <div className="border-b border-[#273127] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold text-[#d5ddd3]">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#eab308]" />
            VARIANCE-AWARE NOISE GATE
          </span>
          <button
            type="button"
            onClick={onCalibrateFloor}
            disabled={ai.isCalibrating}
            className={`flex items-center gap-1 border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
              ai.isCalibrating
                ? 'border-[#4ade80] bg-[#4ade80]/20 text-[#4ade80]'
                : 'border-[#334233] bg-[#0c100c] text-[#9eb09c] hover:border-[#4ade80] hover:text-[#4ade80]'
            }`}
          >
            <Crosshair className="h-3 w-3" />
            {ai.isCalibrating
              ? `SAMPLING ${ai.calibrationProgress}%`
              : 'CALIBRATE FLOOR (3s)'}
          </button>
        </div>

        <div className="mt-1.5 flex items-center justify-between font-mono-tech text-[10px] text-[#eab308]">
          <span>ALL-MIC VOICE THRESHOLD: +{ai.noiseGateThreshold} ΔADC</span>
          <span>MEDIAN-3 FILTER: ON</span>
        </div>

        <input
          type="range"
          min={2}
          max={120}
          step={1}
          value={ai.noiseGateThreshold}
          onChange={(e) => onGateChange(Number(e.target.value))}
          className="mt-1.5 w-full accent-[#4ade80] cursor-pointer"
        />

        <div className="mt-2 grid grid-cols-2 gap-2 font-mono-tech text-[10px]">
          <div className="flex items-center justify-between border border-[#222b22] bg-[#0c100c] px-2.5 py-1.5">
            <span className="flex items-center gap-1 text-[#7c8a7b]">
              <Activity className="h-3 w-3 text-[#4ade80]" /> USEFUL DETECTIONS
            </span>
            <span className="font-bold text-[#4ade80]">
              {ai.usefulEventCount}
            </span>
          </div>
          <div className="flex items-center justify-between border border-[#222b22] bg-[#0c100c] px-2.5 py-1.5">
            <span className="flex items-center gap-1 text-[#7c8a7b]">
              <ShieldCheck className="h-3 w-3 text-[#eab308]" /> NOISE IGNORED
            </span>
            <span className="font-bold text-[#eab308]">
              {ai.suppressedNoiseCount}
            </span>
          </div>
        </div>
      </div>

      {/* Demo Scenario Selector (only in Demo Mode) */}
      {mode === 'DEMO' && (
        <div className="bg-[#0e130e] p-3">
          <div className="mb-2 font-mono-tech text-[10px] tracking-wider text-[#7c8a7b] uppercase">
            SIMULATED ACOUSTIC TEST FEED (DEMO MODE)
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {SCENARIO_BUTTONS.map((btn) => {
              const active = scenario === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => onScenarioChange(btn.id)}
                  className={`border px-2 py-1.5 font-mono-tech text-[10px] font-semibold tracking-wider transition-colors cursor-pointer ${
                    active
                      ? 'border-[#4ade80] bg-[#4ade80]/15 text-[#4ade80]'
                      : 'border-[#273127] bg-[#111511] text-[#8b9c89] hover:border-[#3d4f3d] hover:text-[#d5ddd3]'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
