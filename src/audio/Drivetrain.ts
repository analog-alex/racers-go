import {
  clamp,
  smoothstep,
  TYRE_CIRCUMFERENCE_M,
  type EngineSpec,
} from "./params";

export interface DrivetrainFrame {
  /** -1 = reverse, 0 = neutral, 1..8 = forward gears */
  gear: number;
  gearLabel: string;
  rpm: number;
  /** 0 at idle, 1 at redline */
  rpmNorm: number;
  /** Crank frequency in Hz (rpm / 60) */
  crankHz: number;
  /** Current overall gear ratio (gearRatio * finalDrive) */
  overallRatio: number;
  /** Smoothed throttle load 0..1 */
  load: number;
  /** Smoothed turbo boost 0..1 (0 for naturally aspirated engines) */
  boost: number;
  /** True when coasting/braking at elevated RPM */
  overrun: boolean;
  /** True when pinned on the rev limiter */
  limiter: boolean;
  /** Remaining upshift ignition cut duration in seconds */
  cutRemaining: number;
  /** Remaining downshift throttle blip duration in seconds */
  blipRemaining: number;
  /** Edge flag: upshift occurred on this step */
  justUpshifted: boolean;
  /** Edge flag: downshift occurred on this step */
  justDownshifted: boolean;
  /** Edge flag: sharp throttle lift while boosted (wastegate flutter) */
  wastegateFlutter: boolean;
  /** 0..1 drive multiplier (1 normally; kept cosmetic unless opted into physics) */
  driveScale: number;
}

/**
 * Pure 8-speed F1 drivetrain model. Converts vehicle speed, binary keyboard
 * throttle, and braking state into realistic per-gear RPM curves, smoothed
 * pedal load, turbo boost lag, upshift cuts, downshift blips, and limiter state.
 */
export class Drivetrain {
  readonly frame: DrivetrainFrame;
  private gear = 0;
  private rpm: number;
  private load = 0;
  private prevLoad = 0;
  private boost = 0;
  private dwell = 0;
  private cutRemaining = 0;
  private blipRemaining = 0;

  constructor(readonly spec: EngineSpec) {
    this.rpm = spec.idleRpm;
    this.frame = {
      gear: 0,
      gearLabel: "N",
      rpm: spec.idleRpm,
      rpmNorm: 0,
      crankHz: spec.idleRpm / 60,
      overallRatio: spec.gearRatios[0] * spec.finalDrive,
      load: 0,
      boost: 0,
      overrun: false,
      limiter: false,
      cutRemaining: 0,
      blipRemaining: 0,
      justUpshifted: false,
      justDownshifted: false,
      wastegateFlutter: false,
      driveScale: 1,
    };
  }

  private overall(gear: number): number {
    const idx = clamp(gear, 1, 8) - 1;
    return this.spec.gearRatios[idx] * this.spec.finalDrive;
  }

  private wheelRpmForGear(absSpeed: number, gear: number): number {
    return Math.max(0, (absSpeed * 60 * this.overall(gear)) / TYRE_CIRCUMFERENCE_M);
  }

  update(
    rawSpeed: number,
    rawThrottle: number,
    braking: boolean,
    raceStarted: boolean,
    rawDt: number,
  ): DrivetrainFrame {
    const dt = clamp(rawDt, 0.0005, 0.05);
    const speed = Number.isFinite(rawSpeed) ? rawSpeed : 0;
    const absSpeed = Math.abs(speed);
    const pedalTarget = clamp(rawThrottle, 0, 1);

    // Smooth binary keyboard throttle into an analog pedal/load envelope.
    const pedalTau = pedalTarget > this.load ? 0.075 : 0.055;
    this.prevLoad = this.load;
    this.load += (pedalTarget - this.load) * (1 - Math.exp(-dt / pedalTau));

    this.dwell = Math.max(0, this.dwell - dt);
    this.cutRemaining = Math.max(0, this.cutRemaining - dt);
    this.blipRemaining = Math.max(0, this.blipRemaining - dt);

    let justUpshifted = false;
    let justDownshifted = false;

    const { spec } = this;
    const upshiftRpm = spec.redlineRpm * spec.upshiftFraction;
    const downshiftRpm = spec.redlineRpm * spec.downshiftFraction;

    if (!raceStarted) {
      // Allow crisp revving on the grid during the 5-light start countdown.
      this.gear = 0;
      const gridTarget = spec.idleRpm + (spec.redlineRpm - spec.idleRpm) * 0.42 * this.load;
      const slew = gridTarget > this.rpm ? 24000 : 14000;
      const maxDelta = slew * dt;
      this.rpm += clamp(gridTarget - this.rpm, -maxDelta, maxDelta);
    } else if (speed < -0.5) {
      this.gear = -1;
      const revTarget = clamp(spec.idleRpm + absSpeed * 440, spec.idleRpm, spec.redlineRpm * 0.85);
      this.rpm += (revTarget - this.rpm) * (1 - Math.exp(-dt / 0.04));
    } else if (absSpeed < 0.8 && pedalTarget < 0.05) {
      this.gear = 0;
      this.rpm += (spec.idleRpm - this.rpm) * (1 - Math.exp(-dt / 0.09));
    } else {
      if (this.gear < 1) this.gear = 1;

      // Upshift when above shift threshold under load.
      if (this.dwell <= 0 && this.load > 0.15) {
        while (this.gear < 8 && this.wheelRpmForGear(absSpeed, this.gear) > upshiftRpm) {
          this.gear += 1;
          this.dwell = spec.shiftDwellSec;
          this.cutRemaining = spec.cutDurationSec;
          justUpshifted = true;
          break;
        }
      }

      // Braking-aware downshifts (allows snappy cascade under heavy braking).
      const effectiveDownshift = downshiftRpm * (braking ? spec.brakingDownshiftMultiplier : 1);
      if (this.dwell <= 0 && !justUpshifted) {
        while (this.gear > 1 && this.wheelRpmForGear(absSpeed, this.gear) < effectiveDownshift) {
          const nextRpm = this.wheelRpmForGear(absSpeed, this.gear - 1);
          if (nextRpm > spec.redlineRpm * 1.02) break;
          this.gear -= 1;
          this.dwell = braking ? spec.shiftDwellSec * 0.72 : spec.shiftDwellSec;
          this.blipRemaining = spec.blipDurationSec;
          justDownshifted = true;
          break;
        }
      }

      // Clutch slip at low speed so launch smoothly climbs from idle.
      const clutchLock = smoothstep(absSpeed, 1.0, 10.0);
      const rawGearRpm = this.wheelRpmForGear(absSpeed, this.gear);
      const launchRpm = spec.idleRpm + this.load * 2400 * (1 - clutchLock);
      const targetRpm = clamp(
        launchRpm + Math.max(0, rawGearRpm - spec.idleRpm) * clutchLock,
        spec.idleRpm,
        spec.redlineRpm,
      );

      // Asymmetric RPM slew sells fast downshift blips and decisive upshift drops.
      const upRate = this.blipRemaining > 0 ? 160000 : 75000;
      const downRate = this.cutRemaining > 0 ? 68000 : 48000;
      const delta = targetRpm - this.rpm;
      const maxStep = (delta >= 0 ? upRate : downRate) * dt;
      this.rpm = clamp(this.rpm + clamp(delta, -maxStep, maxStep), spec.idleRpm, spec.redlineRpm);
    }

    const rpmSpan = Math.max(1, spec.redlineRpm - spec.idleRpm);
    const rpmNorm = clamp((this.rpm - spec.idleRpm) / rpmSpan, 0, 1);

    // Effective load includes downshift throttle blip pulse.
    const blipLoad = this.blipRemaining > 0 ? 0.9 * (this.blipRemaining / spec.blipDurationSec) : 0;
    const effectiveLoad = clamp(Math.max(this.load, blipLoad), 0, 1);

    // Turbo spool lag (only on turbocharged specs).
    let wastegateFlutter = false;
    if (spec.hasTurbo) {
      const boostTarget = effectiveLoad * Math.pow(rpmNorm, 0.75);
      const boostTau = boostTarget > this.boost ? 0.15 : 0.35;
      const prevBoost = this.boost;
      this.boost += (boostTarget - this.boost) * (1 - Math.exp(-dt / boostTau));
      const loadDropRate = (this.load - this.prevLoad) / dt;
      if (loadDropRate < -4.5 && prevBoost > 0.35) {
        wastegateFlutter = true;
      }
    } else {
      this.boost = 0;
    }

    const limiter = raceStarted && this.gear >= 1 && this.rpm >= spec.redlineRpm - 80 && this.load > 0.35;
    const overrun = raceStarted && this.gear >= 1 && effectiveLoad < 0.08 && rpmNorm > 0.32;

    const f = this.frame;
    f.gear = this.gear;
    f.gearLabel = this.gear < 0 ? "R" : this.gear === 0 ? "N" : String(this.gear);
    f.rpm = this.rpm;
    f.rpmNorm = rpmNorm;
    f.crankHz = this.rpm / 60;
    f.overallRatio = this.overall(Math.max(1, this.gear));
    f.load = effectiveLoad;
    f.boost = this.boost;
    f.overrun = overrun;
    f.limiter = limiter;
    f.cutRemaining = this.cutRemaining;
    f.blipRemaining = this.blipRemaining;
    f.justUpshifted = justUpshifted;
    f.justDownshifted = justDownshifted;
    f.wastegateFlutter = wastegateFlutter;
    f.driveScale = this.cutRemaining > 0 ? 0 : 1;
    return f;
  }

  reset(): void {
    this.gear = 0;
    this.rpm = this.spec.idleRpm;
    this.load = 0;
    this.prevLoad = 0;
    this.boost = 0;
    this.dwell = 0;
    this.cutRemaining = 0;
    this.blipRemaining = 0;
    const f = this.frame;
    f.gear = 0;
    f.gearLabel = "N";
    f.rpm = this.spec.idleRpm;
    f.rpmNorm = 0;
    f.crankHz = this.spec.idleRpm / 60;
    f.overallRatio = this.overall(1);
    f.load = 0;
    f.boost = 0;
    f.overrun = false;
    f.limiter = false;
    f.cutRemaining = 0;
    f.blipRemaining = 0;
    f.justUpshifted = false;
    f.justDownshifted = false;
    f.wastegateFlutter = false;
    f.driveScale = 1;
  }
}
