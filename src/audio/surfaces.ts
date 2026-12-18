import { clamp, lerp, smoothstep } from "./params";

export const KERB_INNER_M = 14.0;
export const KERB_OUTER_M = 16.15;
export const KERB_STRIPE_M = 4.0;
export const WHEELBASE_M = 3.55;
export const TYRE_HALF_TRACK_M = 0.799;
export const TYRE_HALF_WIDTH_M = 0.2025;
export const REAR_TYRE_CIRCUMFERENCE_M = 2.35;

export interface TrackSurface {
  readonly sampleCount: number;
  /** [sampleIndex * 2 + (side > 0 ? 1 : 0)] -> fraction 0..1 of kerb actually drawn */
  readonly kerb: Float32Array;
  /** [sampleIndex * 2 + (side > 0 ? 1 : 0)] -> outer |side| of runoff band in metres */
  readonly runoffOuter: Float32Array;
  /** Length of each gameplay sample segment in metres */
  readonly segmentLengths: Float32Array;
  /** Sub-sample interpolated kerb presence (0..1) at (index, along, side). */
  kerbAt(index: number, along: number, side: number): number;
  /** Outer |side| boundary of the runoff band at (index, side). */
  runoffOuterAt(index: number, side: number): number;
}

/**
 * Builds the precomputed TrackSurface kerb and runoff masks using the exact
 * same vergeLimits omission check as Stage.buildFormulaDetails so audio never
 * rumbles over omitted tight-corner kerb runs.
 */
export function buildTrackSurface(
  sampleCount: number,
  segmentLengths: Float32Array,
  vergeLimits: ReadonlyArray<readonly [number, number]>,
  kerbRuns: ReadonlyArray<readonly [number, number, -1 | 1]>,
  roadWidth: number,
  isSuzuka: boolean,
): TrackSurface {
  const kerb = new Float32Array(sampleCount * 2);
  const runoffOuter = new Float32Array(sampleCount * 2);
  const defaultShoulderOuter = roadWidth + 3.0;
  const runoffExtent = roadWidth + (isSuzuka ? 5.0 : 7.5);
  const runoffInnerRequired = roadWidth + 2.15;

  runoffOuter.fill(defaultShoulderOuter);

  const maxRenderIndex = vergeLimits.length - 1;
  for (let r = 0; r < kerbRuns.length; r += 1) {
    const [start, end, sideSign] = kerbRuns[r];
    const dir = sideSign > 0 ? 1 : 0;
    const clampedStart = Math.max(0, start);
    const clampedEnd = Math.min(sampleCount - 1, end);

    for (let sample = clampedStart; sample < clampedEnd; sample += 1) {
      let kerbDrawn = 0;
      let runoffDrawn = 0;
      const baseRender = sample * 4;
      for (let sub = 0; sub < 4; sub += 1) {
        const idx = baseRender + sub;
        if (idx >= maxRenderIndex) break;
        const minLim = Math.min(vergeLimits[idx][dir], vergeLimits[idx + 1][dir]);
        if (minLim >= roadWidth) kerbDrawn += 1;
        if (minLim >= runoffInnerRequired) runoffDrawn += 1;
      }
      const slot = sample * 2 + dir;
      const frac = kerbDrawn / 4;
      if (frac > kerb[slot]) kerb[slot] = frac;
      if (runoffDrawn > 0) {
        runoffOuter[slot] = Math.max(runoffOuter[slot], runoffExtent);
      }
    }
  }

  return {
    sampleCount,
    kerb,
    runoffOuter,
    segmentLengths,
    kerbAt(index: number, along: number, side: number): number {
      if (sampleCount <= 1) return 0;
      const dir = side > 0 ? 1 : 0;
      const i0 = clamp(Math.floor(index), 0, sampleCount - 1);
      const i1 = i0 + 1 < sampleCount ? i0 + 1 : 0;
      const segLen = segmentLengths[i0] > 0.01 ? segmentLengths[i0] : 5.0;
      const t = clamp(along / segLen, 0, 1);
      return lerp(kerb[i0 * 2 + dir], kerb[i1 * 2 + dir], t);
    },
    runoffOuterAt(index: number, side: number): number {
      if (sampleCount <= 0) return defaultShoulderOuter;
      const dir = side > 0 ? 1 : 0;
      const i0 = clamp(Math.floor(index), 0, sampleCount - 1);
      return runoffOuter[i0 * 2 + dir];
    },
  };
}

/**
 * Generates Fourier coefficients for a narrow kerb stripe pulse train.
 * Rotating phase by `phaseRad = 2π * wheelbase / stripeLength` produces
 * the rear-axle flam relative to the front axle at any speed.
 */
export function kerbPulseHarmonics(phaseRad = 0, harmonics = 12): { real: Float32Array; imag: Float32Array } {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n += 1) {
    const amp = 1 / Math.pow(n, 0.6);
    const angle = n * phaseRad;
    real[n] = amp * Math.cos(angle);
    imag[n] = -amp * Math.sin(angle);
  }
  return { real, imag };
}

export interface SurfaceInput {
  /** Excess tread speed (m/s), braking slip fraction, and rear carrier Hz. */
  spin?: number;
  lockup?: number;
  wheelHz?: number;
  speed: number;
  topSpeed: number;
  steering: number;
  braking: boolean;
  aeroLoad: number;
  lateralG: number;
  longitudinalG: number;
  slipAngle: number;
  index: number;
  side: number;
  along: number;
  dt: number;
}

export interface SurfaceFrame {
  speedRatio: number;
  slipUtil: number;
  latUtil: number;
  wheelHz: number;
  kerbCoverage: number;
  stripeHz: number;
  kerbBedGain: number;
  kerbEnter: boolean;
  kerbExit: boolean;
  asphaltMix: number;
  runoffMix: number;
  grassMix: number;
  offroadMix: number;
  offroadEnter: boolean;
  scrubGain: number;
  scrubHz: number;
  squealGain: number;
  squealHz: number;
  squealPan: number;
  brakeWhineGain: number;
  brakeWhineHz: number;
  lockupGain: number;
  grassGain: number;
  runoffGain: number;
  gravelRate: number;
  debrisRate: number;
  surfacePan: number;
}

/**
 * Pure tyre, brake, kerb, and off-road surface telemetry classifier.
 * Preallocates its output frame for zero-GC updates inside Game.update().
 */
export class SurfaceState {
  readonly frame: SurfaceFrame = {
    speedRatio: 0,
    slipUtil: 0,
    latUtil: 0,
    wheelHz: 0,
    kerbCoverage: 0,
    stripeHz: 0.35,
    kerbBedGain: 0,
    kerbEnter: false,
    kerbExit: false,
    asphaltMix: 1,
    runoffMix: 0,
    grassMix: 0,
    offroadMix: 0,
    offroadEnter: false,
    scrubGain: 0,
    scrubHz: 170,
    squealGain: 0,
    squealHz: 700,
    squealPan: 0,
    brakeWhineGain: 0,
    brakeWhineHz: 1180,
    lockupGain: 0,
    grassGain: 0,
    runoffGain: 0,
    gravelRate: 0,
    debrisRate: 0,
    surfacePan: 0,
  };

  private onKerb = false;
  private kerbSmooth = 0;
  private prevKerbThreshold = false;
  private audioOffroad = false;
  private offroadSmooth = 0;
  private brakeGate = 0;

  constructor(private readonly surface: TrackSurface) {}

  reset(): void {
    this.onKerb = false;
    this.kerbSmooth = 0;
    this.prevKerbThreshold = false;
    this.audioOffroad = false;
    this.offroadSmooth = 0;
    this.brakeGate = 0;
  }

  update(input: SurfaceInput): SurfaceFrame {
    const dt = clamp(input.dt, 0.0005, 0.05);
    const v = Math.abs(Number.isFinite(input.speed) ? input.speed : 0);
    const top = Math.max(1, input.topSpeed);
    const speedRatio = clamp(v / top, 0, 1);
    const aeroLoad = clamp(input.aeroLoad, 0, 1);

    // Speed-invariant slip & lateral utilization mirroring FormulaDynamics.ts.
    const maxSlipSpeed = v * lerp(0.13, 0.045, aeroLoad) + 0.35;
    const maxSlipAngle = Math.atan2(maxSlipSpeed, Math.max(0.1, v));
    const slipUtil = clamp(Math.abs(input.slipAngle) / Math.max(1e-4, maxSlipAngle), 0, 1);
    const latLimitG = (13 + aeroLoad * 34) / 9.81;
    const latUtil = clamp(Math.abs(input.lateralG) / latLimitG, 0, 1);
    const wheelHz = input.wheelHz ?? v / REAR_TYRE_CIRCUMFERENCE_M;

    // Exact kerb tyre overlap multiplied by the precomputed drawn-kerb mask.
    const absSide = Math.abs(input.side);
    const tyreInner = absSide + (TYRE_HALF_TRACK_M - TYRE_HALF_WIDTH_M);
    const tyreOuter = absSide + (TYRE_HALF_TRACK_M + TYRE_HALF_WIDTH_M);
    const overlap = Math.min(tyreOuter, KERB_OUTER_M) - Math.max(tyreInner, KERB_INNER_M);
    const rawOverlap = clamp(overlap / (TYRE_HALF_WIDTH_M * 2), 0, 1);
    const mask = this.surface.kerbAt(input.index, input.along, input.side);
    const rawKerb = rawOverlap * mask;

    if (this.onKerb) {
      if (rawKerb < 0.02) this.onKerb = false;
    } else if (rawKerb > 0.05) {
      this.onKerb = true;
    }

    const kerbTarget = this.onKerb ? rawKerb : 0;
    const kerbTau = kerbTarget > this.kerbSmooth ? 0.012 : 0.06;
    this.kerbSmooth += (kerbTarget - this.kerbSmooth) * (1 - Math.exp(-dt / kerbTau));
    const kerbCoverage = clamp(this.kerbSmooth, 0, 1);

    const aboveKerbEdge = kerbCoverage > 0.35 && v > 6;
    const kerbEnter = aboveKerbEdge && !this.prevKerbThreshold;
    const kerbExit = !aboveKerbEdge && this.prevKerbThreshold && v > 6;
    this.prevKerbThreshold = aboveKerbEdge;

    // Audio-side off-road hysteresis (separate from gameplay 13.3 threshold so kerbs don't trigger grass).
    const wasOffroad = this.audioOffroad;
    if (this.audioOffroad) {
      if (absSide < 13.4) this.audioOffroad = false;
    } else if (absSide > 14.0 && kerbCoverage < 0.5) {
      this.audioOffroad = true;
    }
    const offroadEnter = this.audioOffroad && !wasOffroad && v > 6;

    const rawOffroadTarget = this.audioOffroad ? 1 - kerbCoverage : 0;
    const offTau = rawOffroadTarget > this.offroadSmooth ? 0.055 : 0.24;
    this.offroadSmooth += (rawOffroadTarget - this.offroadSmooth) * (1 - Math.exp(-dt / offTau));
    const offroadMix = clamp(this.offroadSmooth, 0, 1);

    // Runoff vs grass split beyond the kerb outer edge using exact circuit runoff boundary.
    const runoffOuter = this.surface.runoffOuterAt(input.index, input.side);
    const beyondKerb = smoothstep(absSide, 15.85, 16.35);
    const toGrass = smoothstep(absSide, runoffOuter - 0.5, runoffOuter + 0.5);
    const runoffMix = clamp(offroadMix * beyondKerb * (1 - toGrass), 0, 1);
    const grassMix = clamp(offroadMix * (1 - beyondKerb * (1 - toGrass)), 0, 1);
    const asphaltMix = clamp(1 - offroadMix * 0.85, 0.15, 1);

    // Tyre scrub (continuous asphalt roll) — ducks 4 dB while on kerbs.
    const kerbScrubDuck = lerp(1, 0.63, smoothstep(kerbCoverage, 0.25, 0.6));
    const scrubGain =
      (0.04 + 0.11 * Math.pow(speedRatio, 0.85)) *
      smoothstep(v, 1.5, 8) *
      (1 - 0.8 * offroadMix) *
      kerbScrubDuck;
    const scrubHz = 170 + 125 * speedRatio;

    // Cornering squeal — speed-invariant via slipUtil, ducks 6 dB on apex kerbs.
    const kerbSquealDuck = lerp(1, 0.5, smoothstep(kerbCoverage, 0.25, 0.6));
    const squealDrive =
      smoothstep(slipUtil, 0.62, 0.94) *
      (0.35 + 0.65 * smoothstep(latUtil, 0.5, 0.95)) *
      smoothstep(v, 9, 20) *
      (1 - 0.85 * offroadMix) *
      kerbSquealDuck;
    const spin = smoothstep(input.spin ?? 0, 0.8, 6);
    const brakeEngaged = input.braking && Math.abs(input.longitudinalG) > 1.0;
    const brakeChatterBoost = brakeEngaged && latUtil > 0.8 ? 1.15 : 1.0;
    const squealGain = clamp(0.115 * Math.max(squealDrive, spin * asphaltMix) * brakeChatterBoost, 0, 0.13);
    const squealHz = 700 + 1100 * Math.max(slipUtil, spin);
    const squealPan = clamp(input.lateralG / 5, -0.6, 0.6);

    // Carbon-ceramic brake whine (asymmetric gate avoids pedal-release clicks).
    const brakeTarget = brakeEngaged ? 1 : 0;
    const brakeTau = brakeTarget > this.brakeGate ? 0.025 : 0.22;
    this.brakeGate += (brakeTarget - this.brakeGate) * (1 - Math.exp(-dt / brakeTau));
    const brakeWhineGain =
      0.045 * this.brakeGate * smoothstep(v, 4, 30) * (0.55 + 0.45 * aeroLoad);
    const brakeWhineHz = 1180 + 1520 * Math.pow(speedRatio, 0.85);

    // Lockup / flat-spot scrub under heavy braking + slip.
    const lockupAmount = input.braking ? smoothstep(input.lockup ?? 0, 0.12, 0.95) : 0;
    const lockupGain = 0.075 * lockupAmount * smoothstep(v, 2, 16) * (1 - 0.7 * offroadMix);

    // Speed-locked kerb rumble bed.
    const stripeHz = clamp(v / KERB_STRIPE_M, 0.35, 40);
    const kerbBedGain =
      0.16 * kerbCoverage * smoothstep(v, 1.5, 8) * (0.3 + 0.7 * smoothstep(v, 5, 60));

    // Off-road beds + Poisson granular burst rates.
    const speedFloor = smoothstep(v, 1.5, 8) * (0.35 + 0.65 * speedRatio);
    const grassGain = 0.13 * grassMix * speedFloor;
    const runoffGain = 0.1 * runoffMix * speedFloor;
    const gravelRate = runoffMix > 0.15 && v > 5 ? (12 + 52 * speedRatio) * runoffMix : 0;
    const debrisRate =
      offroadMix > 0.45 && v > 16
        ? (2.5 + 5.5 * clamp(Math.abs(input.lateralG) / 3, 0, 1) + 3 * clamp((v - 16) / 60, 0, 1)) * offroadMix
        : 0;
    const surfacePan = clamp(input.side / 16, -0.6, 0.6);

    const f = this.frame;
    f.speedRatio = speedRatio;
    f.slipUtil = slipUtil;
    f.latUtil = latUtil;
    f.wheelHz = wheelHz;
    f.kerbCoverage = kerbCoverage;
    f.stripeHz = stripeHz;
    f.kerbBedGain = kerbBedGain;
    f.kerbEnter = kerbEnter;
    f.kerbExit = kerbExit;
    f.asphaltMix = asphaltMix;
    f.runoffMix = runoffMix;
    f.grassMix = grassMix;
    f.offroadMix = offroadMix;
    f.offroadEnter = offroadEnter;
    f.scrubGain = scrubGain;
    f.scrubHz = scrubHz;
    f.squealGain = squealGain;
    f.squealHz = squealHz;
    f.squealPan = squealPan;
    f.brakeWhineGain = brakeWhineGain;
    f.brakeWhineHz = brakeWhineHz;
    f.lockupGain = lockupGain;
    f.grassGain = grassGain;
    f.runoffGain = runoffGain;
    f.gravelRate = gravelRate;
    f.debrisRate = debrisRate;
    f.surfacePan = surfacePan;
    return f;
  }
}
