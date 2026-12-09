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
  floor: number; // rolling mean (mu)
  variance: number; // rolling variance (sigma^2)
  peak: number;
  lastOnsetAt: number;
  wasActive: boolean;
  medBuf: [number, number, number]; // 3-sample median spike filter
  history: number[]; // processed values (sliding window ~2.4s @ 25Hz = 60 samples)
  rawHistory: number[];
  calSamples: number[];
}

export interface AnalysisResult {
  channels: Record<MicId, ChannelTelemetry>;
  spatial: SpatialEstimate;
  ai: PhysicalAIState;
  waveformPoint: WaveformPoint;
  newEvent: DistressEvent | null;
}

function median3(a: number, b: number, c: number): number {
  if (a > b) [a, b] = [b, a];
  if (b > c) [b, c] = [c, b];
  if (a > b) [a, b] = [b, a];
  return b;
}

/**
 * High-Precision Physical-AI Acoustic Edge Classifier & Variance-Aware Noise Gate
 *
 * - Per-channel 3-sample median spike filter (rejects breadboard electrical glitches)
 * - Per-channel adaptive baseline mean (mu) & std-dev (sigma) with 3s site calibration
 * - Hybrid Peak + RMS + ZCR + microsecond TDOA onset weighting
 * - Adaptive EMA spatial bearing smoothing (eliminates target reticle jitter)
 */
export class PhysicalAIEngine {
  private buffers: Record<MicId, ChannelBuffer>;
  private gateMargin: number = 28; // ADC units above mu + 2.5*sigma
  private suppressedNoiseCount = 0;
  private usefulEventCount = 0;
  private lastEventEmitAt = 0;
  private lastNoiseCountAt = 0;
  private activeSustainStart: number | null = null;
  private eventCounter = 0;

  // Calibration state (75 samples @ 25Hz = 3 seconds)
  private isCalibrating = false;
  private calibrationTarget = 75;
  private calibrationCount = 0;

  // Smoothed spatial vector
  private smoothX = 0;
  private smoothY = 0;
  private hasSmoothVector = false;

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
      floor: 92,
      variance: 16,
      peak: 0,
      lastOnsetAt: 0,
      wasActive: false,
      medBuf: [92, 92, 92],
      history: new Array(60).fill(0),
      rawHistory: new Array(60).fill(92),
      calSamples: [],
    };
  }

  public startCalibration() {
    this.isCalibrating = true;
    this.calibrationCount = 0;
    for (const id of MIC_IDS) {
      this.buffers[id].calSamples = [];
    }
  }

  public setGateMargin(margin: number) {
    this.gateMargin = Math.max(10, Math.min(160, margin));
  }

  public getGateMargin(): number {
    return this.gateMargin;
  }

  public resetStats() {
    this.suppressedNoiseCount = 0;
    this.usefulEventCount = 0;
    this.activeSustainStart = null;
    this.hasSmoothVector = false;
    for (const id of MIC_IDS) {
      this.buffers[id].peak = 0;
    }
  }

  public process(
    sample: RawSample,
    enabledMics: Record<MicId, boolean>,
    sampleRateHz = 25
  ): AnalysisResult {
    const now = sample.timestamp;
    const processedMap: Record<MicId, number> = { M1: 0, M2: 0, M3: 0, M4: 0 };
    const rawMap: Record<MicId, number> = {
      M1: enabledMics.M1 ? sample.M1 : 0,
      M2: enabledMics.M2 ? sample.M2 : 0,
      M3: enabledMics.M3 ? sample.M3 : 0,
      M4: enabledMics.M4 ? sample.M4 : 0,
    };

    // Handle active 3-second site floor calibration
    if (this.isCalibrating) {
      this.calibrationCount++;
      for (const id of MIC_IDS) {
        if (enabledMics[id]) {
          this.buffers[id].calSamples.push(sample[id]);
        }
      }
      if (this.calibrationCount >= this.calibrationTarget) {
        for (const id of MIC_IDS) {
          const arr = this.buffers[id].calSamples;
          if (arr.length > 5) {
            const mu = arr.reduce((a, b) => a + b, 0) / arr.length;
            const variance =
              arr.reduce((a, b) => a + (b - mu) * (b - mu), 0) / arr.length;
            this.buffers[id].floor = mu;
            this.buffers[id].variance = Math.max(4, Math.min(400, variance));
          }
          this.buffers[id].calSamples = [];
        }
        this.isCalibrating = false;
      }
    }

    let floorSum = 0;
    let sigmaSum = 0;
    let enabledCount = 0;

    // 1. Per-Channel Median Spike Filter + Variance-Aware Adaptive Noise Gate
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
      const rawClamped = Math.max(0, Math.min(1023, sample[id]));
      buf.medBuf = [buf.medBuf[1], buf.medBuf[2], rawClamped];
      const filteredRaw = median3(buf.medBuf[0], buf.medBuf[1], buf.medBuf[2]);

      const sigma = Math.sqrt(Math.max(4, buf.variance));
      // Effective per-channel gate combines user margin + 2.2 * ambient sigma
      const channelGate = this.gateMargin + sigma * 1.4;
      const delta = filteredRaw - buf.floor;

      // Adapt rolling mean (mu) & variance (sigma^2) only during quiet/ambient frames
      if (!this.isCalibrating) {
        if (delta < channelGate * 0.9) {
          buf.floor = buf.floor * 0.95 + filteredRaw * 0.05;
          const diff = filteredRaw - buf.floor;
          buf.variance = Math.max(
            4,
            Math.min(450, buf.variance * 0.94 + diff * diff * 0.06)
          );
        } else {
          buf.floor = buf.floor * 0.997 + filteredRaw * 0.003;
        }
      }

      floorSum += buf.floor;
      sigmaSum += Math.sqrt(Math.max(4, buf.variance));

      // Blend RMS if provided by precision firmware for smoother true acoustic energy
      const rmsHint = sample.rms && typeof sample.rms[id] === 'number' ? sample.rms[id]! : null;
      const aboveFloor = Math.max(0, filteredRaw - buf.floor);
      const effectiveEnergy =
        rmsHint !== null ? Math.max(aboveFloor, aboveFloor * 0.7 + rmsHint * 0.45) : aboveFloor;

      // Precision soft-knee noise gate
      const gated =
        effectiveEnergy > channelGate
          ? effectiveEnergy - channelGate * 0.42
          : effectiveEnergy > channelGate * 0.65
          ? (effectiveEnergy - channelGate * 0.65) * 0.22
          : 0;

      processedMap[id] = Math.round(gated);
      buf.peak = Math.max(processedMap[id], buf.peak * 0.975);

      const isActive = effectiveEnergy > channelGate;
      if (isActive && !buf.wasActive) {
        buf.lastOnsetAt = now;
      }
      buf.wasActive = isActive;

      buf.history.push(processedMap[id]);
      if (buf.history.length > 60) buf.history.shift();
      buf.rawHistory.push(filteredRaw);
      if (buf.rawHistory.length > 60) buf.rawHistory.shift();
    }

    const ambientFloorAvg = enabledCount > 0 ? floorSum / enabledCount : 0;
    const ambientSigmaAvg = enabledCount > 0 ? sigmaSum / enabledCount : 0;

    // 2. Determine Clearest Mic & First Responder (preferring microsecond hardware onsetUs)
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

    let firstResponder: MicId | null = null;
    let earliestOnset = Infinity;
    for (const id of MIC_IDS) {
      if (!enabledMics[id]) continue;
      if (sample.onsetUs && typeof sample.onsetUs[id] === 'number' && processedMap[id] > 8) {
        if ((sample.onsetUs[id] as number) < earliestOnset) {
          earliestOnset = sample.onsetUs[id] as number;
          firstResponder = id;
        }
      } else if (this.buffers[id].wasActive && now - this.buffers[id].lastOnsetAt < 1000) {
        if (this.buffers[id].lastOnsetAt < earliestOnset) {
          earliestOnset = this.buffers[id].lastOnsetAt;
          firstResponder = id;
        }
      }
    }
    if (!firstResponder && maxProcessed > 8) {
      firstResponder = clearestMic;
    }

    // 3. Precision Physical-AI Feature Extraction on Clearest Channel
    const win = this.buffers[clearestMic].history;
    const recentWin = win.slice(-45); // ~1.8s @ 25Hz
    const peakWin = Math.max(...recentWin, 0);
    const rmsWin = Math.sqrt(
      recentWin.reduce((a, b) => a + b * b, 0) / recentWin.length
    );
    const crestFactor = rmsWin > 1 ? peakWin / rmsWin : 0;

    let localPeaks = 0;
    let aboveHalfCount = 0;
    const halfPeak = Math.max(12, peakWin * 0.45);
    for (let i = 1; i < recentWin.length - 1; i++) {
      if (recentWin[i] > halfPeak) aboveHalfCount++;
      if (
        recentWin[i] > recentWin[i - 1] &&
        recentWin[i] >= recentWin[i + 1] &&
        recentWin[i] > Math.max(16, peakWin * 0.5)
      ) {
        localPeaks++;
      }
    }
    const windowSec = recentWin.length / Math.max(5, sampleRateHz);
    const modulationHz = localPeaks / windowSec;

    if (maxProcessed > 10) {
      if (this.activeSustainStart === null) this.activeSustainStart = now;
    } else {
      this.activeSustainStart = null;
    }
    const sustainMs = this.activeSustainStart ? now - this.activeSustainStart : 0;

    const activeVals = MIC_IDS.filter((id) => enabledMics[id]).map((id) => processedMap[id]);
    const minActive = activeVals.length ? Math.min(...activeVals) : 0;
    const spatialContrast =
      maxProcessed > 1 ? (maxProcessed - minActive) / maxProcessed : 0;

    const zcrVal =
      sample.zcr && typeof sample.zcr[clearestMic] === 'number'
        ? sample.zcr[clearestMic]!
        : null;

    // 4. Precision Classification Decision Tree
    let classification: DistressClass = 'QUIET';
    let confidence = 0;
    let reason = this.isCalibrating
      ? 'Calibrating per-channel ambient noise floor (μ ± σ)...'
      : 'Acoustic floor nominal — scanning 4-mic array';

    const effectiveGateAvg = this.gateMargin + ambientSigmaAvg * 1.4;
    const hasSubGateNoise =
      maxRawAboveFloor > Math.max(8, ambientSigmaAvg * 2) &&
      maxRawAboveFloor <= effectiveGateAvg * 1.05;

    if (this.isCalibrating) {
      classification = 'QUIET';
      confidence = 100;
    } else if (maxProcessed < 10) {
      if (hasSubGateNoise) {
        classification = 'AMBIENT_IGNORED';
        confidence = Math.min(97, Math.round(66 + (maxRawAboveFloor / effectiveGateAvg) * 28));
        reason = `Sub-gate external sound (${Math.round(maxRawAboveFloor)} ΔADC < ${Math.round(effectiveGateAvg)} μ+σ gate) ignored`;
        if (now - this.lastNoiseCountAt > 1400) {
          this.suppressedNoiseCount++;
          this.lastNoiseCountAt = now;
        }
      } else {
        classification = 'QUIET';
        confidence = 96;
      }
    } else if (spatialContrast < 0.15 && crestFactor < 1.55 && maxProcessed < 78) {
      classification = 'AMBIENT_IGNORED';
      confidence = 85;
      reason = 'Uniform non-localized external noise across all 4 mics — suppressed';
      if (now - this.lastNoiseCountAt > 1400) {
        this.suppressedNoiseCount++;
        this.lastNoiseCountAt = now;
      }
    } else {
      const dutyCycle = aboveHalfCount / recentWin.length;

      if (crestFactor >= 2.2 && dutyCycle < 0.3) {
        classification = 'TAPPING';
        const zcrBonus = zcrVal !== null && zcrVal >= 12 ? 4 : 0;
        confidence = Math.min(98, Math.round(70 + (crestFactor - 2.0) * 18 + zcrBonus));
        reason = `Sharp percussive impulse (crest ${crestFactor.toFixed(2)}${zcrVal !== null ? `, ZCR ${zcrVal}` : ''})`;
      } else if (
        modulationHz >= 0.2 &&
        modulationHz <= 1.3 &&
        peakWin < 175 &&
        crestFactor >= 1.4 &&
        crestFactor < 2.25 &&
        dutyCycle >= 0.2 &&
        dutyCycle <= 0.6
      ) {
        classification = 'BREATHING';
        confidence = Math.min(95, Math.round(66 + (1 - Math.abs(modulationHz - 0.55)) * 24));
        reason = `Periodic respiratory cadence (${modulationHz.toFixed(2)} Hz) above calibrated floor`;
      } else if (dutyCycle >= 0.4 && crestFactor < 1.92 && sustainMs >= 320) {
        classification = 'MOANING';
        const zcrBonus = zcrVal !== null && zcrVal <= 10 ? 4 : 0;
        confidence = Math.min(96, Math.round(68 + dutyCycle * 30 + zcrBonus));
        reason = `Sustained vocal resonance (${Math.round(sustainMs)} ms, duty ${Math.round(dutyCycle * 100)}%)`;
      } else {
        classification = 'VOICE';
        confidence = Math.min(96, Math.round(67 + spatialContrast * 25));
        reason = `Modulated speech-band burst (${modulationHz.toFixed(1)} Hz, crest ${crestFactor.toFixed(2)})`;
      }
    }

    // 5. Hybrid Precision Spatial Localization (Amplitude + TDOA Onset Weighting + EMA Smoothing)
    const isUsefulSignal =
      classification === 'TAPPING' ||
      classification === 'MOANING' ||
      classification === 'BREATHING' ||
      classification === 'VOICE';

    let spatialX = 0;
    let spatialY = 0;
    let bearingDeg: number | null = null;
    let spatialValid = false;

    if (isUsefulSignal && totalProcessed > 18) {
      let wx = 0;
      let wy = 0;
      let wSum = 0;
      for (const id of MIC_IDS) {
        if (!enabledMics[id]) continue;
        // Energy weight + TDOA first-arrival timing weight when onsetUs is present
        let w = Math.pow(processedMap[id], 1.5);
        if (sample.onsetUs && typeof sample.onsetUs[id] === 'number') {
          const delayMs = (sample.onsetUs[id] as number) / 1000;
          const tdoaBoost = 1 / (0.85 + delayMs * 0.28);
          w *= tdoaBoost;
        }
        wx += MIC_META[id].x * w;
        wy += MIC_META[id].y * w;
        wSum += w;
      }
      if (wSum > 0) {
        const rawX = Math.max(-0.92, Math.min(0.92, wx / wSum));
        const rawY = Math.max(-0.92, Math.min(0.92, wy / wSum));
        // Adaptive EMA smoothing: fast snap on transients, steady hold on continuous sounds
        const alpha = classification === 'TAPPING' ? 0.55 : 0.28;
        if (!this.hasSmoothVector) {
          this.smoothX = rawX;
          this.smoothY = rawY;
          this.hasSmoothVector = true;
        } else {
          this.smoothX = this.smoothX * (1 - alpha) + rawX * alpha;
          this.smoothY = this.smoothY * (1 - alpha) + rawY * alpha;
        }
        spatialX = this.smoothX;
        spatialY = this.smoothY;
        const rad = Math.atan2(spatialX, -spatialY);
        bearingDeg = Math.round(((rad * 180) / Math.PI + 360) % 360);
        spatialValid = true;
      }
    } else if (!isUsefulSignal) {
      this.hasSmoothVector = false;
    }

    const sector = spatialValid ? MIC_META[clearestMic].sectorName : 'STANDBY — ALL SECTORS';
    const concentrationLabel = this.isCalibrating
      ? `CALIBRATING AMBIENT FLOOR (${Math.round((this.calibrationCount / this.calibrationTarget) * 100)}%)...`
      : spatialValid
      ? `CONCENTRATE ${MIC_META[clearestMic].sectorName} (${clearestMic} / ${MIC_META[clearestMic].pin})`
      : classification === 'AMBIENT_IGNORED'
      ? 'EXTERNAL NOISE SUPPRESSED — HOLD SECTOR'
      : 'MONITORING ALL 4 QUADRANTS';

    // 6. Per-Channel Telemetry + 10-band EQ
    const channels = {} as Record<MicId, ChannelTelemetry>;
    for (const id of MIC_IDS) {
      const buf = this.buffers[id];
      const enabled = enabledMics[id];
      const proc = processedMap[id];
      const sigma = Math.sqrt(Math.max(4, buf.variance));
      const snr =
        enabled && proc > 1
          ? Math.max(
              0,
              Math.round(20 * Math.log10((proc + sigma) / Math.max(4, sigma * 1.5)) * 10) / 10
            )
          : 0;
      const clarityScore =
        enabled && totalProcessed > 5
          ? Math.round((proc / totalProcessed) * 100)
          : enabled
          ? 25
          : 0;

      const eqBands: number[] = [];
      const normEnergy = Math.min(1, proc / 250);
      for (let b = 0; b < 10; b++) {
        const histIdx = Math.max(0, buf.history.length - 1 - b * 2);
        const hNorm = Math.min(1, buf.history[histIdx] / 250);
        let profile = 0.65;
        if (classification === 'TAPPING') profile = b >= 5 ? 1.15 : 0.6;
        else if (classification === 'MOANING') profile = b <= 4 ? 1.15 : 0.45;
        else if (classification === 'BREATHING') profile = b >= 2 && b <= 6 ? 1.0 : 0.35;
        else if (classification === 'VOICE') profile = b >= 3 && b <= 7 ? 1.1 : 0.55;
        const val = enabled
          ? Math.min(1, Math.max(0.05, (normEnergy * 0.55 + hNorm * 0.45) * profile))
          : 0.04;
        eqBands.push(val);
      }

      channels[id] = {
        id,
        enabled,
        raw: Math.round(rawMap[id]),
        noiseFloor: Math.round(buf.floor),
        noiseSigma: Number(sigma.toFixed(1)),
        processed: proc,
        peak: Math.round(buf.peak),
        snrDb: snr,
        clarityScore,
        active: enabled && proc > 10,
        eqBands,
      };
    }

    // 7. Emit Distress Event
    let newEvent: DistressEvent | null = null;
    if (isUsefulSignal && spatialValid && now - this.lastEventEmitAt > 2000) {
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
      confidence: spatialValid ? Math.min(94, Math.round(confidence * 0.92)) : 0,
    };

    const ai: PhysicalAIState = {
      classification,
      confidence,
      crestFactor: Number(crestFactor.toFixed(2)),
      sustainMs: Math.round(sustainMs),
      modulationHz: Number(modulationHz.toFixed(2)),
      noiseGateThreshold: this.gateMargin,
      ambientFloorAvg: Math.round(ambientFloorAvg),
      ambientSigmaAvg: Number(ambientSigmaAvg.toFixed(1)),
      isCalibrating: this.isCalibrating,
      calibrationProgress: this.isCalibrating
        ? Math.min(100, Math.round((this.calibrationCount / this.calibrationTarget) * 100))
        : 100,
      suppressedNoiseCount: this.suppressedNoiseCount,
      usefulEventCount: this.usefulEventCount,
      reason,
    };

    const waveformPoint: WaveformPoint = {
      timestamp: now,
      raw: rawMap,
      processed: processedMap,
      gateLine: Math.round(ambientFloorAvg + effectiveGateAvg),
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
