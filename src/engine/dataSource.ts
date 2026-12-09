import { DemoScenario, MIC_IDS, MIC_META, MicId, RawSample } from './types';

/**
 * High-precision 25 Hz multi-microphone acoustic simulator for DEMO MODE.
 * Includes RMS, ZCR, and microsecond TDOA propagation delays across the square array.
 */
export class DemoAcousticSimulator {
  private tick = 0;
  private scenario: DemoScenario = 'AUTO_CYCLE';
  private activeSourceX = -0.65;
  private activeSourceY = -0.55;
  private cyclePhase = 0;

  public setScenario(scenario: DemoScenario) {
    this.scenario = scenario;
    this.pickTargetForScenario(scenario);
  }

  public getScenario(): DemoScenario {
    return this.scenario;
  }

  private pickTargetForScenario(sc: DemoScenario) {
    if (sc === 'TAPPING') {
      this.activeSourceX = -0.7;
      this.activeSourceY = -0.65; // Near M1 (NW)
    } else if (sc === 'MOANING') {
      this.activeSourceX = 0.68;
      this.activeSourceY = -0.58; // Near M2 (NE)
    } else if (sc === 'BREATHING') {
      this.activeSourceX = -0.62;
      this.activeSourceY = 0.7; // Near M3 (SW)
    } else if (sc === 'VOICE') {
      this.activeSourceX = 0.72;
      this.activeSourceY = 0.65; // Near M4 (SE)
    }
  }

  public nextSample(): RawSample {
    this.tick++;
    const t = this.tick * 0.04; // 25 Hz sampling step

    let effective: Exclude<DemoScenario, 'AUTO_CYCLE'> = 'TAPPING';
    if (this.scenario === 'AUTO_CYCLE') {
      const slot = Math.floor(t / 6.5) % 5;
      if (slot !== this.cyclePhase) {
        this.cyclePhase = slot;
        const targets: Array<[number, number]> = [
          [-0.72, -0.64], // M1 NW - Tapping
          [0.0, 0.0], // External noise burst (uniform)
          [0.68, -0.6], // M2 NE - Moaning
          [-0.64, 0.68], // M3 SW - Breathing
          [0.7, 0.64], // M4 SE - Voice
        ];
        [this.activeSourceX, this.activeSourceY] = targets[slot];
      }
      const order: Array<Exclude<DemoScenario, 'AUTO_CYCLE'>> = [
        'TAPPING',
        'NOISE_REJECT',
        'MOANING',
        'BREATHING',
        'VOICE',
      ];
      effective = order[slot];
    } else {
      effective = this.scenario;
    }

    const ambientRumble =
      92 + Math.sin(t * 0.9) * 4 + Math.cos(t * 2.1) * 2.5;

    let sourceAmp = 0;
    let baseZcr = 4;
    let rmsRatio = 0.55;
    let isUniformNoise = false;

    if (effective === 'NOISE_REJECT') {
      sourceAmp = 17 + Math.sin(t * 3.2) * 6 + (Math.random() - 0.5) * 7;
      baseZcr = 3;
      rmsRatio = 0.72;
      isUniformNoise = true;
    } else if (effective === 'TAPPING') {
      const phase = t % 0.85;
      baseZcr = 18;
      rmsRatio = 0.34;
      if (phase < 0.07) {
        sourceAmp = 285 * Math.exp(-phase * 28);
      } else if (phase > 0.24 && phase < 0.31) {
        sourceAmp = 230 * Math.exp(-(phase - 0.24) * 30);
      }
    } else if (effective === 'MOANING') {
      const phase = t % 3.4;
      baseZcr = 7;
      rmsRatio = 0.68;
      if (phase > 0.35 && phase < 2.65) {
        const env = Math.sin(((phase - 0.35) / 2.3) * Math.PI);
        sourceAmp = 175 * Math.pow(env, 0.65) * (0.92 + 0.08 * Math.sin(t * 9));
      }
    } else if (effective === 'BREATHING') {
      const breathWave = Math.max(0, Math.sin(t * Math.PI * 0.95));
      sourceAmp = 118 * Math.pow(breathWave, 1.8);
      baseZcr = 10;
      rmsRatio = 0.58;
    } else if (effective === 'VOICE') {
      const phase = t % 2.4;
      baseZcr = 14;
      rmsRatio = 0.52;
      if (phase < 1.5) {
        const syllabic = 0.5 + 0.5 * Math.sin(t * 17);
        const wordEnv = Math.sin((phase / 1.5) * Math.PI);
        sourceAmp = 225 * wordEnv * (0.45 + 0.55 * syllabic);
      }
    }

    const values: Record<MicId, number> = { M1: 92, M2: 92, M3: 92, M4: 92 };
    const rms: Partial<Record<MicId, number>> = {};
    const zcr: Partial<Record<MicId, number>> = {};
    const onsetUs: Partial<Record<MicId, number>> = {};

    for (const id of MIC_IDS) {
      const meta = MIC_META[id];
      const jitter = (Math.random() - 0.5) * 7;

      if (isUniformNoise) {
        const v = Math.round(Math.max(0, Math.min(1023, ambientRumble + sourceAmp + jitter)));
        values[id] = v;
        rms[id] = Math.round(sourceAmp * rmsRatio);
        zcr[id] = baseZcr;
      } else {
        const dx = meta.x - this.activeSourceX;
        const dy = meta.y - this.activeSourceY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const attenuation = 1 / (0.62 + dist * 0.92);
        const signal = sourceAmp * attenuation;
        values[id] = Math.round(Math.max(0, Math.min(1023, ambientRumble + signal + jitter)));
        rms[id] = Math.round(signal * rmsRatio);
        zcr[id] = Math.max(1, Math.round(baseZcr * (0.85 + Math.random() * 0.3)));
        onsetUs[id] = Math.round(dist * 1450);
      }
    }

    return {
      timestamp: Date.now(),
      M1: values.M1,
      M2: values.M2,
      M3: values.M3,
      M4: values.M4,
      rms,
      zcr,
      onsetUs,
      adcBits: 12,
    };
  }
}

/**
 * Validate incoming JSON line from Arduino UNO Q (Serial or WebSocket).
 * Supports both 10-bit (0..1023) and 12-bit (0..4095) precision packets with optional RMS/ZCR/onsetUs.
 */
export function parseHardwarePacket(rawText: string): RawSample | null {
  try {
    const trimmed = rawText.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
    const obj = JSON.parse(trimmed);
    const m1 = Number(obj.M1);
    const m2 = Number(obj.M2);
    const m3 = Number(obj.M3);
    const m4 = Number(obj.M4);
    if ([m1, m2, m3, m4].some((v) => Number.isNaN(v) || v < 0 || v > 4095)) {
      return null;
    }

    const adcBits = Number(obj.adcBits) === 12 || Math.max(m1, m2, m3, m4) > 1023 ? 12 : 10;
    const scale = adcBits === 12 ? 1023 / 4095 : 1;

    const scaleMap = (src: unknown): Partial<Record<MicId, number>> | undefined => {
      if (!src || typeof src !== 'object') return undefined;
      const out: Partial<Record<MicId, number>> = {};
      for (const id of MIC_IDS) {
        const val = Number((src as Record<string, unknown>)[id]);
        if (!Number.isNaN(val) && val >= 0) {
          out[id] = Math.round(val * scale);
        }
      }
      return out;
    };

    return {
      timestamp: Date.now(),
      M1: Math.round(m1 * scale),
      M2: Math.round(m2 * scale),
      M3: Math.round(m3 * scale),
      M4: Math.round(m4 * scale),
      rms: scaleMap(obj.rms),
      zcr: obj.zcr && typeof obj.zcr === 'object' ? obj.zcr : undefined,
      onsetUs: obj.onsetUs && typeof obj.onsetUs === 'object' ? obj.onsetUs : undefined,
      adcBits,
    };
  } catch {
    return null;
  }
}
