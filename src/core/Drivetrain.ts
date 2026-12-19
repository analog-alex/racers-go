import { MathUtils } from "three";
import type { PowertrainSpec } from "./Powertrains";
import { DEFAULT_HUBS } from "./WheelDynamics";

const RPM = 60 / (2 * Math.PI);
const GEAR_TORQUE = [Infinity, 258, 284, 322];
const CRANK_INERTIA = 0.075; // kg m²
const { clamp, smoothstep } = MathUtils;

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
  /** Signed torque at the differential carrier, before the equal split (Nm). */
  axleTorque: number;
  carrierOmega: number;
  clutchTorque: number;
}

/** One engine and gearbox for the simulation, instruments and audio. */
export class Drivetrain {
  readonly frame: DrivetrainFrame;
  private pedal = 0;
  private dwell = 0;
  private lifting = false;
  rearRadius = DEFAULT_HUBS[2].radius;

  constructor(readonly spec: PowertrainSpec) {
    this.frame = {
      gear: 0, gearLabel: "N", rpm: spec.idleRpm, rpmNorm: 0, crankHz: spec.idleRpm / 60,
      overallRatio: 0, load: 0, boost: 0, overrun: false, limiter: false,
      cutRemaining: 0, blipRemaining: 0, justUpshifted: false, justDownshifted: false,
      wastegateFlutter: false, axleTorque: 0, carrierOmega: 0, clutchTorque: 0,
    };
  }

  // An audio frame may span several physics ticks. Latch each edge until render.
  beginFrame(): void {
    this.frame.justUpshifted = this.frame.justDownshifted = this.frame.wastegateFlutter = false;
  }

  private ratio(gear: number): number {
    if (gear === 0) return 0;
    if (gear === -1) return -this.spec.redlineRpm / RPM * this.rearRadius / 12;
    return this.spec.gearRatios[gear - 1] * this.spec.finalDrive;
  }

  private selectGear(speed: number, drive: number, braking: boolean, started: boolean): number {
    const { frame: f, spec } = this;
    if (!started) return 0;
    if (speed < -0.05 || (speed <= 0.05 && drive < 0 && !braking)) return -1;
    if (speed < 0.05 && drive <= 0) return 0;
    if (f.gear < 1) return 1;
    if (this.dwell > 0) return f.gear;

    const shaftRpm = f.carrierOmega * RPM;
    const rpm = shaftRpm * this.ratio(f.gear);
    const downshift = spec.redlineRpm * spec.downshiftFraction * (braking ? spec.brakingDownshiftMultiplier : 1);
    // Don't chase a spinning axle up through all eight gears.
    if (drive > 0 && !braking && f.gear < 8 && rpm > spec.redlineRpm * spec.upshiftFraction
        && f.carrierOmega * this.rearRadius < speed + 4) {
      f.justUpshifted = true;
      f.cutRemaining = spec.cutDurationSec;
      this.dwell = spec.shiftDwellSec;
      return f.gear + 1;
    }
    // A locked axle can read zero while the car is still at racing speed.
    // Avoid selecting a gear that would over-rev when the tires grip again.
    const regripRpm = Math.max(shaftRpm, speed * RPM / this.rearRadius);
    if (f.gear > 1 && rpm < downshift && regripRpm * this.ratio(f.gear - 1) < spec.redlineRpm) {
      f.justDownshifted = true;
      f.blipRemaining = spec.blipDurationSec;
      this.dwell = spec.shiftDwellSec * (braking ? 0.72 : 1);
      return f.gear - 1;
    }
    return f.gear;
  }

  step(dt: number, speed: number, drive: number, braking: boolean, started: boolean,
       carrierOmega: number, rearInertia: number, torqueCut = 0): DrivetrainFrame {
    const { frame: f, spec } = this;
    f.carrierOmega = carrierOmega;
    this.dwell = Math.max(0, this.dwell - dt);
    f.cutRemaining = Math.max(0, f.cutRemaining - dt);
    f.blipRemaining = Math.max(0, f.blipRemaining - dt);
    f.gear = this.selectGear(speed, drive, braking, started);
    f.gearLabel = f.gear === -1 ? "R" : f.gear === 0 ? "N" : String(f.gear);
    const ratio = f.overallRatio = this.ratio(f.gear);
    const target = clamp(f.gear === -1 ? -drive : drive, 0, 1);
    const previous = this.pedal;
    this.pedal += (target - previous) * (1 - Math.exp(-dt / (target > previous ? 0.075 : 0.055)));
    f.load = Math.max(this.pedal * (1 - torqueCut), 0.9 * f.blipRemaining / spec.blipDurationSec);
    if (spec.hasTurbo) {
      const boost = f.load * Math.pow(f.rpmNorm, 0.75);
      const lift = (this.pedal - previous) / dt < -4.5;
      if (lift && !this.lifting && f.boost > 0.35) f.wastegateFlutter = true;
      this.lifting = lift;
      f.boost += (boost - f.boost) * (1 - Math.exp(-dt / (boost > f.boost ? 0.15 : 0.35)));
    }

    // Torque falls away above peak power. Lower gears limit output torque
    // mechanically, independently of surface grip or measured tire slip.
    const curve = 1 - 0.42 * (f.rpmNorm - 0.57) ** 2;
    const torqueLimit = f.gear < 0 ? 2600 : 4420;
    // Crank torque map in Nm. The first three gears and reverse use a
    // reduced map so a binary throttle still allows a controllable launch.
    const mappedTorque = f.gear === -1 ? 155 : GEAR_TORQUE[f.gear] ?? Infinity;
    const drag = 15 + 33 * f.rpmNorm;
    const peak = Math.min(spec.peakTorque * curve, mappedTorque);
    const fuel = f.cutRemaining > 0 || f.limiter ? 0 : f.load;
    const idle = (1 - smoothstep(f.rpm, spec.idleRpm, spec.idleRpm + 300)) * drag;
    const engineTorque = fuel * peak + idle - drag;
    const freeOmega = f.rpm / RPM + engineTorque * dt / CRANK_INERTIA;

    // Limit clutch impulse to what equalizes the free crank and reflected axle
    // velocities. Apply the reaction to the crank, and the geared torque to
    // both half-shafts. The clutch opens on shifts and softens near idle.
    const shifting = f.cutRemaining > 0 || f.blipRemaining > spec.blipDurationSec * 0.6;
    const engagement = Math.max(this.pedal, smoothstep(carrierOmega * ratio * RPM, spec.idleRpm, spec.idleRpm + 1200));
    const capacity = !ratio || shifting ? 0 : engagement * Math.min(520, torqueLimit / Math.abs(ratio));
    const inverseInertia = 1 / CRANK_INERTIA + ratio * ratio / rearInertia;
    const syncTorque = (freeOmega - carrierOmega * ratio) / (dt * inverseInertia);
    // Limit positive crank torque through the clutch as well as combustion.
    // A revving engine can still spin a tire on launch with the fuel cut.
    f.clutchTorque = clamp(syncTorque, -capacity, capacity * (1 - torqueCut));
    f.axleTorque = f.clutchTorque * ratio;

    const redline = started ? spec.redlineRpm : spec.idleRpm + (spec.redlineRpm - spec.idleRpm) * 0.42;
    f.rpm = clamp((freeOmega - f.clutchTorque * dt / CRANK_INERTIA) * RPM, spec.idleRpm, redline);
    f.limiter = f.rpm >= redline - (f.limiter ? 160 : 1) && this.pedal > 0.35;
    f.rpmNorm = (f.rpm - spec.idleRpm) / (spec.redlineRpm - spec.idleRpm);
    f.crankHz = f.rpm / 60;
    f.overrun = f.gear > 0 && f.load < 0.08 && f.rpmNorm > 0.32;
    return f;
  }
}
