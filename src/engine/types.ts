export type MicId = 'M1' | 'M2' | 'M3' | 'M4';

export const MIC_IDS: MicId[] = ['M1', 'M2', 'M3', 'M4'];

export interface MicMeta {
  id: MicId;
  pin: string;
  label: string;
  corner: 'NW' | 'NE' | 'SW' | 'SE';
  cornerLabel: string;
  x: number; // -1..1
  y: number; // -1..1 (top is -1)
  color: string;
  sectorName: string;
}

export const MIC_META: Record<MicId, MicMeta> = {
  M1: {
    id: 'M1',
    pin: 'A0',
    label: 'MIC 01',
    corner: 'NW',
    cornerLabel: 'TOP-LEFT (NW)',
    x: -1,
    y: -1,
    color: '#4ade80', // Phosphor radar green
    sectorName: 'SECTOR NW-Q1',
  },
  M2: {
    id: 'M2',
    pin: 'A1',
    label: 'MIC 02',
    corner: 'NE',
    cornerLabel: 'TOP-RIGHT (NE)',
    x: 1,
    y: -1,
    color: '#eab308', // Tactical amber
    sectorName: 'SECTOR NE-Q2',
  },
  M3: {
    id: 'M3',
    pin: 'A2',
    label: 'MIC 03',
    corner: 'SW',
    cornerLabel: 'BOTTOM-LEFT (SW)',
    x: -1,
    y: 1,
    color: '#d6c38b', // Desert khaki
    sectorName: 'SECTOR SW-Q3',
  },
  M4: {
    id: 'M4',
    pin: 'A3',
    label: 'MIC 04',
    corner: 'SE',
    cornerLabel: 'BOTTOM-RIGHT (SE)',
    x: 1,
    y: 1,
    color: '#f97316', // Field signal orange
    sectorName: 'SECTOR SE-Q4',
  },
};

export type DistressClass =
  | 'TAPPING'
  | 'MOANING'
  | 'BREATHING'
  | 'VOICE'
  | 'AMBIENT_IGNORED'
  | 'QUIET';

export interface DistressClassMeta {
  id: DistressClass;
  label: string;
  shortTag: string;
  pinChar: string;
  color: string;
  isUseful: boolean;
  description: string;
}

export const DISTRESS_META: Record<DistressClass, DistressClassMeta> = {
  TAPPING: {
    id: 'TAPPING',
    label: 'TAPPING / KNOCKING',
    shortTag: 'TAP',
    pinChar: 'T',
    color: '#ef4444',
    isUseful: true,
    description: 'Sharp percussive transient impulse on rubble or pipes',
  },
  MOANING: {
    id: 'MOANING',
    label: 'MOANING / GROANING',
    shortTag: 'MOAN',
    pinChar: 'M',
    color: '#f97316',
    isUseful: true,
    description: 'Sustained low-mid vocal distress resonance',
  },
  BREATHING: {
    id: 'BREATHING',
    label: 'BREATHING / GASPING',
    shortTag: 'BREATH',
    pinChar: 'B',
    color: '#4ade80',
    isUseful: true,
    description: 'Periodic slow respiratory envelope above noise floor',
  },
  VOICE: {
    id: 'VOICE',
    label: 'VOICE / HELP CALL',
    shortTag: 'VOICE',
    pinChar: 'V',
    color: '#eab308',
    isUseful: true,
    description: 'Modulated speech-band acoustic burst',
  },
  AMBIENT_IGNORED: {
    id: 'AMBIENT_IGNORED',
    label: 'EXTERNAL NOISE (IGNORED)',
    shortTag: 'NOISE',
    pinChar: 'X',
    color: '#64748b',
    isUseful: false,
    description: 'Low-level ambient/external sound suppressed by Physical-AI gate',
  },
  QUIET: {
    id: 'QUIET',
    label: 'BASELINE MONITORING',
    shortTag: 'IDLE',
    pinChar: '·',
    color: '#475569',
    isUseful: false,
    description: 'Acoustic floor nominal — scanning all 4 channels',
  },
};

export type SystemMode = 'DEMO' | 'LIVE_SERIAL' | 'LIVE_WS';

export type DemoScenario =
  | 'AUTO_CYCLE'
  | 'TAPPING'
  | 'MOANING'
  | 'BREATHING'
  | 'VOICE'
  | 'NOISE_REJECT';

export interface RawSample {
  timestamp: number; // ms epoch
  M1: number; // normalized 0..1023
  M2: number;
  M3: number;
  M4: number;
  rms?: Partial<Record<MicId, number>>;
  zcr?: Partial<Record<MicId, number>>;
  onsetUs?: Partial<Record<MicId, number>>;
  adcBits?: number;
}

export interface ChannelTelemetry {
  id: MicId;
  enabled: boolean;
  raw: number; // 0..1023
  noiseFloor: number; // adaptive rolling baseline (mu)
  noiseSigma: number; // adaptive noise std-dev (sigma)
  processed: number; // median-filtered noise-gated signal above floor
  peak: number; // recent peak
  snrDb: number;
  clarityScore: number; // 0..100 relative clarity share
  active: boolean;
  eqBands: number[]; // 10 normalized bars 0..1
}

export interface SpatialEstimate {
  valid: boolean;
  x: number; // -1..1
  y: number; // -1..1
  bearingDeg: number | null; // 0..359 (0 = North/Top)
  sector: string;
  clearestMic: MicId;
  firstResponder: MicId | null;
  concentrationLabel: string;
  confidence: number; // 0..100 experimental
}

export interface PhysicalAIState {
  classification: DistressClass;
  confidence: number; // 0..100
  crestFactor: number;
  sustainMs: number;
  modulationHz: number;
  noiseGateThreshold: number; // ADC delta above floor
  ambientFloorAvg: number;
  ambientSigmaAvg: number;
  isCalibrating: boolean;
  calibrationProgress: number; // 0..100
  suppressedNoiseCount: number;
  usefulEventCount: number;
  reason: string;
}

export interface DistressEvent {
  id: string;
  timestamp: number;
  classification: DistressClass;
  confidence: number;
  clearestMic: MicId;
  firstResponder: MicId;
  peakAmplitude: number;
  snrDb: number;
  x: number;
  y: number;
  bearingDeg: number | null;
  sector: string;
  ratios: Record<MicId, number>;
  suppressed: boolean;
}

export interface WaveformPoint {
  timestamp: number;
  raw: Record<MicId, number>;
  processed: Record<MicId, number>;
  gateLine: number;
  eventClass?: DistressClass;
}

export interface HardwareStatus {
  mode: SystemMode;
  connected: boolean;
  portLabel: string;
  sampleRateHz: number;
  packetsReceived: number;
  lastPacketAt: number | null;
  error: string | null;
}
