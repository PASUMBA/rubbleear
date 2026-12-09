import {
  ChannelTelemetry,
  DistressClass,
  DistressEvent,
  MIC_IDS,
  MIC_META,
  MicId,
  PhysicalAIState,
  RawSample,
  SpatialEstimate,
  WaveformPoint,
} from './types';

interface ChannelBuffer {
  floor: number;
  peak: number;
  lastOnsetAt: number;
  wasActive: boolean;
  history: number[]; // processed values (sliding window ~2.5s @ 20Hz = 50 samples)
  rawHistory: number[];
}

export interface AnalysisResult {
  channels: Record<MicId, ChannelTelemetry>;
  spatial: SpatialEstimate;
  ai: PhysicalAIState;
  waveformPoint: WaveformPoint;
  newEvent: DistressEvent | null;
}

/**
 * Physical-AI Acoustic Edge Classifier & Adaptive Noise Gate
 *
 * Uses physics-based temporal/envelope features (crest factor, envelope sustain,
 * zero-crossing / modulation cadence, SNR above adaptive floor) to suppress
 * low-level external ambient noise and classify rescue-relevant human distress
 * sounds: TAPPING, MOANING, BREATHING, and VOICE.
 */
export class PhysicalAIEngine {
  private buffers: Record<MicId, ChannelBuffer>;
  private gateMargin: number = 34; // ADC units above adaptive floor
  private suppressedNoiseCount = 0;
  private usefulEventCount = 0;
  private lastEventEmitAt = 0;
  private lastNoiseCountAt = 0;
  private activeSustainStart: number | null = null;
  private eventCounter = 0;

  constructor() {
    this.buffers = {
      M1: this.createBuffer(),
      M2: this.createBuffer(),
      M3: this.createBuffer(),
      M4: this.createBuffer(),
    };
  }

  private createBuffer(): ChannelBuffer {
    return {
      floor: 95,
      peak: 0,
      lastOnsetAt: 0,
      wasActive: false,
      history: new Array(60).fill(0),
      rawHistory: new Array(60).fill(95),
    };
  }

  public setGateMargin(margin: number) {
    this.gateMargin = Math.max(12, Math.min(180, margin));
  }

  public getGateMargin(): number {
    return this.gateMargin;
  }

  public resetStats() {
    this.suppressedNoiseCount = 0;
    this.usefulEventCount = 0;
    this.activeSustainStart = null;
    for (const id of MIC_IDS) {
      this.buffers[id].peak = 0;
    }
  }

  public process(
    sample: RawSample,
    enabledMics: Record<MicId, boolean>,
    sampleRateHz = 20
  ): AnalysisResult {
    const now = sample.timestamp;
    const processedMap: Record<MicId, number> = { M1: 0, M2: 0, M3: 0, M4: 0 };
    const rawMap: Record<MicId, number> = {
      M1: enabledMics.M1 ? sample.M1 : 0,
      M2: enabledMics.M2 ? sample.M2 : 0,
      M3: enabledMics.M3 ? sample.M3 : 0,
      M4: enabledMics.M4 ? sample.M4 : 0,
    };

    let floorSum = 0;
    let enabledCount = 0;

    // 1. Adaptive Noise Floor Tracking & Noise Gate
    for (const id of MIC_IDS) {
      const buf = this.buffers[id];
      const enabled = enabledMics[id];
      if (!enabled) {
        buf.history.push(0);
        if (buf.history.length > 60) buf.history.shift();
        buf.rawHistory.push(0);
        if (buf.rawHistory.length > 60) buf.rawHistory.shift();
        buf.peak *= 0.94;
        buf.wasActive = false;
        continue;
      }

      enabledCount++;
      const rawVal = Math.max(0, Math.min(1023, sample[id]));
      const delta = rawVal - buf.floor;

      // Adapt noise floor slowly upward when signal is small/ambient, faster downward
      if (delta < this.gateMargin * 0.95) {
        buf.floor = buf.floor * 0.94 + rawVal * 0.06;
      } else {
        // Very slow upward drift during sustained loud signal
        buf.floor = buf.floor * 0.996 + rawVal * 0.004;
      }
      floorSum += buf.floor;

      // Apply soft-knee Physical-AI noise gate: suppress anything below gateMargin
      const aboveFloor = Math.max(0, rawVal - buf.floor);
      const gated =
        aboveFloor > this.gateMargin
          ? aboveFloor - this.gateMargin * 0.45
          : aboveFloor > this.gateMargin * 0.6
          ? (aboveFloor - this.gateMargin * 0.6) * 0.25
          : 0;

      processedMap[id] = Math.round(gated);
      buf.peak = Math.max(processedMap[id], buf.peak * 0.975);

      const isActive = aboveFloor > this.gateMargin;
      if (isActive && !buf.wasActive) {
        buf.lastOnsetAt = now;
      }
      buf.wasActive = isActive;

      buf.history.push(processedMap[id]);
      if (buf.history.length > 60) buf.history.shift();
      buf.rawHistory.push(rawVal);
      if (buf.rawHistory.length > 60) buf.rawHistory.shift();
    }

    const ambientFloorAvg = enabledCount > 0 ? floorSum / enabledCount : 0;

    // 2. Determine Clearest Mic, Clarity Share, and First Responder
    const totalProcessed = MIC_IDS.reduce((acc, id) => acc + processedMap[id], 0);
    let clearestMic: MicId = 'M1';
    let maxProcessed = -1;
    let maxRawAboveFloor = 0;

    for (const id of MIC_IDS) {
      if (!enabledMics[id]) continue;
      if (processedMap[id] > maxProcessed) {
        maxProcessed = processedMap[id];
        clearestMic = id;
      }
      const delta = Math.max(0, rawMap[id] - this.buffers[id].floor);
      if (delta > maxRawAboveFloor) maxRawAboveFloor = delta;
    }

    // First responder: earliest recent onset (within 350ms window) among active mics
    let firstResponder: MicId | null = null;
    let earliestOnset = Infinity;
    for (const id of MIC_IDS) {
      if (!enabledMics[id]) continue;
      if (sample.onsetUs && typeof sample.onsetUs[id] === 'number' && processedMap[id] > 8) {
        if ((sample.onsetUs[id] as number) < earliestOnset) {
          earliestOnset = sample.onsetUs[id] as number;
          firstResponder = id;
        }
      } else if (this.buffers[id].wasActive && now - this.buffers[id].lastOnsetAt < 1200) {
        if (this.buffers[id].lastOnsetAt < earliestOnset) {
          earliestOnset = this.buffers[id].lastOnsetAt;
          firstResponder = id;
        }
      }
    }
    if (!firstResponder && maxProcessed > 8) {
      firstResponder = clearestMic;
    }

    // 3. Physical-AI Feature Extraction on Clearest Channel's Sliding Window
    const win = this.buffers[clearestMic].history; // 60 samples (~3s @ 20Hz)
    const recentWin = win.slice(-40); // last ~2s
    const peakWin = Math.max(...recentWin, 0);
    const meanWin = recentWin.reduce((a, b) => a + b, 0) / recentWin.length;
    const rmsWin = Math.sqrt(
      recentWin.reduce((a, b) => a + b * b, 0) / recentWin.length
    );
    const crestFactor = rmsWin > 1 ? peakWin / rmsWin : 0;

    // Count envelope peaks & oscillation rate (for breathing vs tapping vs voice)
    let localPeaks = 0;
    let aboveHalfCount = 0;
    const halfPeak = Math.max(12, peakWin * 0.45);
    for (let i = 1; i < recentWin.length - 1; i++) {
      if (recentWin[i] > halfPeak) aboveHalfCount++;
      if (
        recentWin[i] > recentWin[i - 1] &&
        recentWin[i] >= recentWin[i + 1] &&
        recentWin[i] > Math.max(18, peakWin * 0.52)
      ) {
        localPeaks++;
      }
    }
    const windowSec = recentWin.length / Math.max(5, sampleRateHz);
    const modulationHz = localPeaks / windowSec;

    // Active sustain duration
    if (maxProcessed > 12) {
      if (this.activeSustainStart === null) this.activeSustainStart = now;
    } else {
      this.activeSustainStart = null;
    }
    const sustainMs = this.activeSustainStart ? now - this.activeSustainStart : 0;

    // Check spatial coherence (is sound localized to a sector vs uniform external rumble?)
    const activeVals = MIC_IDS.filter((id) => enabledMics[id]).map((id) => processedMap[id]);
    const minActive = activeVals.length ? Math.min(...activeVals) : 0;
    const spatialContrast =
      maxProcessed > 1 ? (maxProcessed - minActive) / maxProcessed : 0;

    // 4. Physical-AI Classification Decision Tree
    let classification: DistressClass = 'QUIET';
    let confidence = 0;
    let reason = 'Acoustic floor nominal — scanning 4-mic array';

    const hasSubGateNoise =
      maxRawAboveFloor > 10 && maxRawAboveFloor <= this.gateMargin * 1.05;

    if (maxProcessed < 12) {
      if (hasSubGateNoise) {
        classification = 'AMBIENT_IGNORED';
        confidence = Math.min(96, Math.round(62 + (maxRawAboveFloor / this.gateMargin) * 30));
        reason = `Low-level external sound (${Math.round(maxRawAboveFloor)} ΔADC < ${this.gateMargin} gate) suppressed`;
        if (now - this.lastNoiseCountAt > 1400) {
          this.suppressedNoiseCount++;
          this.lastNoiseCountAt = now;
        }
      } else {
        classification = 'QUIET';
        confidence = 95;
      }
    } else if (spatialContrast < 0.14 && crestFactor < 1.55 && maxProcessed < 75) {
      // Uniform low-contrast broadband rumble across all 4 mics = external machinery/wind
      classification = 'AMBIENT_IGNORED';
      confidence = 82;
      reason = 'Uniform non-localized external rumble across all 4 channels — ignored';
      if (now - this.lastNoiseCountAt > 1400) {
        this.suppressedNoiseCount++;
        this.lastNoiseCountAt = now;
      }
    } else {
      // Useful rescue signal above gate! Classify by physical envelope signature:
      const dutyCycle = aboveHalfCount / recentWin.length;

      if (crestFactor >= 2.25 && dutyCycle < 0.28) {
        classification = 'TAPPING';
        confidence = Math.min(97, Math.round(68 + (crestFactor - 2.0) * 18));
        reason = `High crest factor (${crestFactor.toFixed(2)}) sharp percussive transient`;
      } else if (
        modulationHz >= 0.2 &&
        modulationHz <= 1.25 &&
        peakWin < 175 &&
        crestFactor >= 1.45 &&
        crestFactor < 2.25 &&
        dutyCycle >= 0.22 &&
        dutyCycle <= 0.58
      ) {
        classification = 'BREATHING';
        confidence = Math.min(94, Math.round(64 + (1 - Math.abs(modulationHz - 0.55)) * 24));
        reason = `Periodic respiratory cadence (${modulationHz.toFixed(2)} Hz) above noise floor`;
      } else if (dutyCycle >= 0.42 && crestFactor < 1.9 && sustainMs >= 350) {
        classification = 'MOANING';
        confidence = Math.min(95, Math.round(66 + dutyCycle * 32));
        reason = `Sustained vocal resonance (${Math.round(sustainMs)} ms, duty ${Math.round(dutyCycle * 100)}%)`;
      } else {
        classification = 'VOICE';
        confidence = Math.min(95, Math.round(65 + spatialContrast * 25));
        reason = `Modulated speech-band burst (${modulationHz.toFixed(1)} Hz, crest ${crestFactor.toFixed(2)})`;
      }
    }

    // 5. Experimental Spatial Direction & Concentration Area
    // Only estimate direction when signal is useful & above noise gate
    const isUsefulSignal =
      classification === 'TAPPING' ||
      classification === 'MOANING' ||
      classification === 'BREATHING' ||
      classification === 'VOICE';

    let spatialX = 0;
    let spatialY = 0;
    let bearingDeg: number | null = null;
    let spatialValid = false;

    if (isUsefulSignal && totalProcessed > 22) {
      let wx = 0;
      let wy = 0;
      let wSum = 0;
      for (const id of MIC_IDS) {
        if (!enabledMics[id]) continue;
        // Weight by squared processed energy to focus on dominant acoustic gradient
        const w = Math.pow(processedMap[id], 1.45);
        wx += MIC_META[id].x * w;
        wy += MIC_META[id].y * w;
        wSum += w;
      }
      if (wSum > 0) {
        spatialX = Math.max(-0.92, Math.min(0.92, wx / wSum));
        spatialY = Math.max(-0.92, Math.min(0.92, wy / wSum));
        // Convert to compass bearing: 0° = North (0, -1), 90° = East (1, 0)
        const rad = Math.atan2(spatialX, -spatialY);
        bearingDeg = Math.round(((rad * 180) / Math.PI + 360) % 360);
        spatialValid = true;
      }
    }

    const sector = spatialValid ? MIC_META[clearestMic].sectorName : 'STANDBY — ALL SECTORS';
    const concentrationLabel = spatialValid
      ? `CONCENTRATE ${MIC_META[clearestMic].sectorName} (${clearestMic} / ${MIC_META[clearestMic].pin})`
      : classification === 'AMBIENT_IGNORED'
      ? 'EXTERNAL NOISE SUPPRESSED — HOLD SECTOR'
      : 'MONITORING ALL 4 QUADRANTS';

    // 6. Build Per-Channel Telemetry + Creative 10-band EQ
    const channels = {} as Record<MicId, ChannelTelemetry>;
    for (const id of MIC_IDS) {
      const buf = this.buffers[id];
      const enabled = enabledMics[id];
      const proc = processedMap[id];
      const snr =
        enabled && proc > 1
          ? Math.max(0, Math.round(20 * Math.log10((proc + 12) / Math.max(10, this.gateMargin * 0.45)) * 10) / 10)
          : 0;
      const clarityScore =
        enabled && totalProcessed > 6
          ? Math.round((proc / totalProcessed) * 100)
          : enabled
          ? 25
          : 0;

      // Derive 10-band live visual equalizer from recent window energy + class profile
      const eqBands: number[] = [];
      const normEnergy = Math.min(1, proc / 260);
      for (let b = 0; b < 10; b++) {
        const histIdx = Math.max(0, buf.history.length - 1 - b * 2);
        const hNorm = Math.min(1, buf.history[histIdx] / 260);
        let profile = 0.65;
        if (classification === 'TAPPING') profile = b >= 5 ? 1.15 : 0.6;
        else if (classification === 'MOANING') profile = b <= 4 ? 1.15 : 0.45;
        else if (classification === 'BREATHING') profile = b >= 2 && b <= 6 ? 1.0 : 0.35;
        else if (classification === 'VOICE') profile = b >= 3 && b <= 7 ? 1.1 : 0.55;
        const val = enabled ? Math.min(1, Math.max(0.05, (normEnergy * 0.55 + hNorm * 0.45) * profile)) : 0.04;
        eqBands.push(val);
      }

      channels[id] = {
        id,
        enabled,
        raw: Math.round(rawMap[id]),
        noiseFloor: Math.round(buf.floor),
        processed: proc,
        peak: Math.round(buf.peak),
        snrDb: snr,
        clarityScore,
        active: enabled && proc > 12,
        eqBands,
      };
    }

    // 7. Emit Distress Event (rate-limited so log & plot map stay clean and readable)
    let newEvent: DistressEvent | null = null;
    if (isUsefulSignal && spatialValid && now - this.lastEventEmitAt > 2200) {
      this.lastEventEmitAt = now;
      this.usefulEventCount++;
      this.eventCounter++;
      const ratios: Record<MicId, number> = {
        M1: totalProcessed > 0 ? Math.round((processedMap.M1 / totalProcessed) * 100) : 0,
        M2: totalProcessed > 0 ? Math.round((processedMap.M2 / totalProcessed) * 100) : 0,
        M3: totalProcessed > 0 ? Math.round((processedMap.M3 / totalProcessed) * 100) : 0,
        M4: totalProcessed > 0 ? Math.round((processedMap.M4 / totalProcessed) * 100) : 0,
      };

      newEvent = {
        id: `EVT-${String(this.eventCounter).padStart(3, '0')}`,
        timestamp: now,
        classification,
        confidence,
        clearestMic,
        firstResponder: firstResponder ?? clearestMic,
        peakAmplitude: maxProcessed,
        snrDb: channels[clearestMic].snrDb,
        x: spatialX,
        y: spatialY,
        bearingDeg,
        sector,
        ratios,
        suppressed: false,
      };
    }

    const spatial: SpatialEstimate = {
      valid: spatialValid,
      x: spatialX,
      y: spatialY,
      bearingDeg,
      sector,
      clearestMic,
      firstResponder,
      concentrationLabel,
      confidence: spatialValid ? Math.min(92, Math.round(confidence * 0.9)) : 0,
    };

    const ai: PhysicalAIState = {
      classification,
      confidence,
      crestFactor: Number(crestFactor.toFixed(2)),
      sustainMs: Math.round(sustainMs),
      modulationHz: Number(modulationHz.toFixed(2)),
      noiseGateThreshold: this.gateMargin,
      ambientFloorAvg: Math.round(ambientFloorAvg),
      suppressedNoiseCount: this.suppressedNoiseCount,
      usefulEventCount: this.usefulEventCount,
      reason,
    };

    const waveformPoint: WaveformPoint = {
      timestamp: now,
      raw: rawMap,
      processed: processedMap,
      gateLine: Math.round(ambientFloorAvg + this.gateMargin),
      eventClass: newEvent ? newEvent.classification : undefined,
    };

    return {
      channels,
      spatial,
      ai,
      waveformPoint,
      newEvent,
    };
  }
}
