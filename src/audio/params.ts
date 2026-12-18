import { POWERTRAINS, type PowertrainSpec } from "../core/Powertrains";
import type { CarId } from "../core/Cars";

export interface FormantBand {
  readonly frequency: number;
  readonly q: number;
  readonly gainDb: number;
}

export interface EngineSpec extends PowertrainSpec {
  readonly id: CarId;
  readonly label: string;
  readonly cylinders: number;
  readonly cutFloor: number;
  readonly limiterFloor: number;
  readonly limiterRateMinHz: number;
  readonly limiterRateMaxHz: number;
  readonly waveTiltDark: number;
  readonly waveTiltMid: number;
  readonly waveTiltBright: number;
  readonly waveSpreadDark: number;
  readonly waveSpreadMid: number;
  readonly waveSpreadBright: number;
  readonly detuneRatio: number;
  readonly saturationBase: number;
  readonly saturationLoad: number;
  readonly formants: readonly FormantBand[];
  readonly turboGain: number;
  readonly turboBaseHz: number;
  readonly turboSpanHz: number;
  readonly hasErs: boolean;
  readonly ersOrder: number;
  readonly ersGain: number;
  readonly velocityStackHonkGain: number;
  readonly gearWhineGain: number;
  readonly intakeBaseHz: number;
  readonly intakeGain: number;
  readonly crackleRate: number;
  readonly waveSeed: number;
}

export const ENGINE_SPECS: Record<CarId, EngineSpec> = {
  // CarId "formula" is named "Retro Force" — Modern V6 turbo-hybrid
  formula: {
    ...POWERTRAINS["formula"],
    id: "formula",
    label: "Retro Force",
    cylinders: 6,
    cutFloor: 0.06,
    limiterFloor: 0.18,
    limiterRateMinHz: 22,
    limiterRateMaxHz: 38,
    waveTiltDark: 1.7,
    waveTiltMid: 1.15,
    waveTiltBright: 0.8,
    waveSpreadDark: 9,
    waveSpreadMid: 20,
    waveSpreadBright: 40,
    detuneRatio: 1.0015,
    saturationBase: 2.0,
    saturationLoad: 5.8,
    formants: [
      { frequency: 180, q: 1.6, gainDb: 7 },
      { frequency: 620, q: 2.4, gainDb: 9 },
      { frequency: 1900, q: 1.1, gainDb: 4 },
    ],
    turboGain: 0.085,
    turboBaseHz: 950,
    turboSpanHz: 1450,
    hasErs: true,
    ersOrder: 11.5,
    ersGain: 0.045,
    velocityStackHonkGain: 0,
    gearWhineGain: 0.013,
    intakeBaseHz: 1100,
    intakeGain: 0.2,
    crackleRate: 1.4,
    waveSeed: 1013904223,
  },

  // CarId "retro-force" is named "E-Modern" — Classic GP V12 with modern edge
  "retro-force": {
    ...POWERTRAINS["retro-force"],
    id: "retro-force",
    label: "E-Modern",
    cylinders: 12,
    cutFloor: 0.02,
    limiterFloor: 0.04,
    limiterRateMinHz: 18,
    limiterRateMaxHz: 28,
    waveTiltDark: 1.65,
    waveTiltMid: 1.08,
    waveTiltBright: 0.72,
    waveSpreadDark: 10,
    waveSpreadMid: 24,
    waveSpreadBright: 44,
    detuneRatio: 1.0019,
    saturationBase: 1.6,
    saturationLoad: 2.8,
    formants: [
      { frequency: 260, q: 1.4, gainDb: 8 },
      { frequency: 880, q: 3.0, gainDb: 10 },
      { frequency: 2600, q: 1.4, gainDb: 6 },
      { frequency: 5200, q: 0.9, gainDb: 3 },
    ],
    turboGain: 0,
    turboBaseHz: 0,
    turboSpanHz: 0,
    hasErs: false,
    ersOrder: 0,
    ersGain: 0,
    velocityStackHonkGain: 0.055,
    gearWhineGain: 0.019,
    intakeBaseHz: 2400,
    intakeGain: 0.14,
    crackleRate: 5.5,
    waveSeed: 2654435761,
  },

  // Italian Grand Prix — screaming high-revving V10 soprano
  "rosso-corsa": {
    ...POWERTRAINS["rosso-corsa"],
    id: "rosso-corsa",
    label: "Rosso Corsa",
    cylinders: 10,
    cutFloor: 0.04,
    limiterFloor: 0.08,
    limiterRateMinHz: 20,
    limiterRateMaxHz: 32,
    waveTiltDark: 1.6,
    waveTiltMid: 1.05,
    waveTiltBright: 0.74,
    waveSpreadDark: 10,
    waveSpreadMid: 24,
    waveSpreadBright: 42,
    detuneRatio: 1.0017,
    saturationBase: 1.8,
    saturationLoad: 3.8,
    formants: [
      { frequency: 230, q: 1.5, gainDb: 7 },
      { frequency: 790, q: 2.8, gainDb: 10 },
      { frequency: 2350, q: 1.4, gainDb: 6 },
      { frequency: 4700, q: 1.0, gainDb: 3 },
    ],
    turboGain: 0,
    turboBaseHz: 0,
    turboSpanHz: 0,
    hasErs: true,
    ersOrder: 12.2,
    ersGain: 0.02,
    velocityStackHonkGain: 0.032,
    gearWhineGain: 0.016,
    intakeBaseHz: 2050,
    intakeGain: 0.16,
    crackleRate: 3.8,
    waveSeed: 374761393,
  },

  // Silver Arc — punchy low-mid V6 hybrid with prominent electric ERS whistle
  "silver-arc": {
    ...POWERTRAINS["silver-arc"],
    id: "silver-arc",
    label: "Silver Arc",
    cylinders: 6,
    cutFloor: 0.07,
    limiterFloor: 0.2,
    limiterRateMinHz: 24,
    limiterRateMaxHz: 40,
    waveTiltDark: 1.75,
    waveTiltMid: 1.18,
    waveTiltBright: 0.84,
    waveSpreadDark: 9,
    waveSpreadMid: 19,
    waveSpreadBright: 38,
    detuneRatio: 1.0013,
    saturationBase: 2.2,
    saturationLoad: 5.2,
    formants: [
      { frequency: 165, q: 1.7, gainDb: 8 },
      { frequency: 560, q: 2.3, gainDb: 8 },
      { frequency: 1750, q: 1.2, gainDb: 4 },
    ],
    turboGain: 0.075,
    turboBaseHz: 1050,
    turboSpanHz: 1550,
    hasErs: true,
    ersOrder: 12.8,
    ersGain: 0.062,
    velocityStackHonkGain: 0,
    gearWhineGain: 0.015,
    intakeBaseHz: 1050,
    intakeGain: 0.19,
    crackleRate: 1.2,
    waveSeed: 668265263,
  },

  // Blue Shift — sharp, aggressive V6 hybrid with louder turbo spool & wastegate
  "blue-shift": {
    ...POWERTRAINS["blue-shift"],
    id: "blue-shift",
    label: "Blue Shift",
    cylinders: 6,
    cutFloor: 0.05,
    limiterFloor: 0.16,
    limiterRateMinHz: 23,
    limiterRateMaxHz: 39,
    waveTiltDark: 1.68,
    waveTiltMid: 1.12,
    waveTiltBright: 0.78,
    waveSpreadDark: 9,
    waveSpreadMid: 21,
    waveSpreadBright: 41,
    detuneRatio: 1.0016,
    saturationBase: 2.1,
    saturationLoad: 6.2,
    formants: [
      { frequency: 195, q: 1.6, gainDb: 7 },
      { frequency: 680, q: 2.5, gainDb: 9 },
      { frequency: 2100, q: 1.2, gainDb: 5 },
    ],
    turboGain: 0.11,
    turboBaseHz: 900,
    turboSpanHz: 1800,
    hasErs: true,
    ersOrder: 11.0,
    ersGain: 0.04,
    velocityStackHonkGain: 0,
    gearWhineGain: 0.014,
    intakeBaseHz: 1220,
    intakeGain: 0.22,
    crackleRate: 2.1,
    waveSeed: 2246822519,
  },
};

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(value: number, edge0: number, edge1: number): number {
  if (edge1 === edge0) return value < edge0 ? 0 : 1;
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Generates deterministic, firing-order-weighted harmonic tables with random
 * per-harmonic phase and RMS normalization so crossfading between dark/mid/bright
 * PeriodicWaves stays level-matched and sounds multi-cylinder rather than buzzsaw.
 */
export function pulseHarmonics(
  harmonics: number,
  tilt: number,
  firingOrder: number,
  spread: number,
  seed: number,
): { real: Float32Array; imag: Float32Array } {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  let state = seed >>> 0;
  const nextRand = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  let energy = 0;
  const fire = Math.max(1, Math.round(firingOrder));
  for (let n = 1; n <= harmonics; n += 1) {
    const isFire = n % fire === 0 ? 1 : 0;
    const amp = ((0.3 + 0.7 * isFire) / Math.pow(n, tilt)) * Math.exp(-n / spread);
    const phase = nextRand() * Math.PI * 2;
    const r = amp * Math.cos(phase);
    const im = amp * Math.sin(phase);
    real[n] = r;
    imag[n] = im;
    energy += 0.5 * (r * r + im * im);
  }

  const rms = Math.sqrt(Math.max(energy, 1e-8));
  const scale = 0.5 / rms;
  for (let n = 1; n <= harmonics; n += 1) {
    real[n] *= scale;
    imag[n] *= scale;
  }
  return { real, imag };
}

/**
 * Asymmetric soft-clip curve: adds even harmonics for exhaust "bark" instead
 * of the hollow odd-only clip of symmetric tanh.
 */
export function makeSaturationCurve(drive: number, samples = 256): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT));
  const k = Math.max(0.5, drive);
  const bias = 0.22 * k;
  const offset = Math.tanh(bias);
  const norm = Math.max(0.25, Math.tanh(k + bias) - offset);
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = clamp((Math.tanh(k * x + bias) - offset) / norm, -1, 1);
  }
  return curve;
}
