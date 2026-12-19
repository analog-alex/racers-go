import { MathUtils, Vector3 } from "three";
import { Aerodynamics } from "./Aerodynamics";
import { assistedSteering, cornerBrakeReduction, stabilityCorrection, tractionCut, type DrivingAids } from "./DrivingAids";
import { Drivetrain, type DrivetrainFrame } from "./Drivetrain";
import { POWERTRAINS, type PowertrainSpec } from "./Powertrains";
import { Suspension } from "./Suspension";
import { createWheels, solveWheels, STEP, type Hub, type Wheel } from "./WheelDynamics";

export interface FormulaDynamicsInput extends Partial<DrivingAids> {
  dt: number;
  drive: number;
  steering: number;
  /** Normalized pedal travel. Boolean commands request zero or full braking. */
  braking: number | boolean;
  offroad: boolean;
  topSpeed: number;
  started?: boolean;
  drs?: boolean;
  grip?: readonly number[];
  /** Height of each tire's contact surface in metres above the level grid. */
  roadHeights?: readonly number[];
}

export interface FormulaDynamicsResult {
  heading: number;
  speed: number;
  aeroLoad: number;
  longitudinalG: number;
  lateralG: number;
  slipAngle: number;
}

export interface VehicleFrame extends FormulaDynamicsResult {
  aero: Aerodynamics;
  frontClearance: number;
  rearClearance: number;
  yawRate: number;
  pitch: number;
  roll: number;
  bodyHeight: number;
  steeringAngle: number;
  braking: boolean;
  brakePressure: number;
  absActive: boolean;
  tractionCut: number;
  stabilityCorrection: number;
  cornerBrakeReduction: number;
  steeringReduction: number;
  steering: number;
  lockup: number;
  spin: number;
  wheels: readonly Wheel[];
  drivetrain: DrivetrainFrame;
}

/** Planar rigid body coupled to the sprung chassis through the four tire loads. */
export class FormulaDynamics {
  readonly velocity = new Vector3();
  readonly wheels = createWheels();
  readonly drivetrain: Drivetrain;
  readonly result: VehicleFrame;
  brakeBias = 0.56;
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly motion;
  private readonly suspension;
  private forwardAcceleration = 0;
  private rightAcceleration = 0;
  private remainder = 0;

  constructor(spec: PowertrainSpec = POWERTRAINS.formula, readonly mass = 800) {
    this.drivetrain = new Drivetrain(spec);
    this.motion = { yawRate: 0, rightSpeed: 0, yawInertia: mass * 1.85 };
    this.suspension = new Suspension(mass);
    this.result = {
      heading: 0, speed: 0, aeroLoad: 0, longitudinalG: 0, lateralG: 0, slipAngle: 0,
      aero: new Aerodynamics(), frontClearance: this.suspension.frontClearance, rearClearance: this.suspension.rearClearance,
      yawRate: 0, pitch: 0, roll: 0, bodyHeight: 0,
      steeringAngle: 0, braking: false, brakePressure: 0, absActive: false, lockup: 0, spin: 0,
      tractionCut: 0, stabilityCorrection: 0, cornerBrakeReduction: 0, steeringReduction: 0, steering: 0,
      wheels: this.wheels, drivetrain: this.drivetrain.frame,
    };
  }

  get centerZ(): number { return this.suspension.centerZ; }
  get yawInertia(): number { return this.motion.yawInertia; }

  configureHubs(hubs: readonly Hub[]): void {
    this.wheels.forEach((wheel, i) => { wheel.hub = hubs[i]; });
    this.drivetrain.rearRadius = (hubs[2].radius + hubs[3].radius) / 2;
  }

  resetClock(): void {
    this.remainder = 0;
  }

  beginFrame(dt: number): number {
    this.drivetrain.beginFrame();
    this.remainder += MathUtils.clamp(dt, 0, 0.04);
    const ticks = Math.floor((this.remainder + 1e-10) / STEP);
    this.remainder -= ticks * STEP;
    return ticks;
  }

  // Standalone simulation. Game also advances position and samples the track per tick.
  update(heading: number, input: FormulaDynamicsInput) {
    for (let ticks = this.beginFrame(input.dt); ticks > 0; ticks--) {
      heading = this.step(heading, input).heading;
    }
    return this.result;
  }

  step(heading: number, input: FormulaDynamicsInput) {
    this.setAxes(heading);
    const initial = this.velocity.dot(this.forward);
    const initialSide = this.velocity.dot(this.right);
    const speed = Math.abs(initial);
    const { wheels, mass, result } = this;
    const steeringBlend = MathUtils.smoothstep(speed, 12, input.topSpeed);
    result.steering = assistedSteering(input.steering, initial, input.steeringAssist);
    result.steeringReduction = input.steering ? 1 - result.steering / input.steering : 0;
    const steeringAngle = result.steering * MathUtils.lerp(0.3, 0.072, steeringBlend);
    const started = input.started ?? true;
    const reversingDirection = (input.drive < 0 && initial > 0.001) || (input.drive > 0 && initial < -0.001);
    const pressure = started ? MathUtils.clamp(Math.max(Number(input.braking),
      reversingDirection ? Math.abs(input.drive) : 0), 0, 1) : 0;
    const pedal = pressure > 0;
    result.cornerBrakeReduction = pedal ? cornerBrakeReduction(result.steering, initial, input.corneringBrake) : 0;
    const correction = result.stabilityCorrection = started
      ? stabilityCorrection(wheels, initial, this.motion.yawRate, input.stabilityControl) : 0;
    const braking = pedal || correction !== 0;
    // S/Down requests reverse only after stopping. W and Space may overlap.
    const drive = pedal && (input.drive < 0 || initial < -0.001) ? 0 : input.drive;
    result.tractionCut = started && !reversingDirection
      ? tractionCut(wheels, result.tractionCut, drive, input.tractionControl) : 0;
    const torqueCut = Math.max(result.tractionCut, drive > 0 ? 0.85 * Math.abs(correction) : 0);
    const left = wheels[2], right = wheels[3];
    const gearbox = this.drivetrain.step(STEP, initial, drive, pedal, started,
      (left.omega + right.omega) / 2, left.inertia + right.inertia, torqueCut);

    const suspension = this.suspension;
    const { aero } = result;
    aero.step(initial, initialSide, this.motion.yawRate, suspension,
      started && !input.offroad && !braking, input.drs === true);
    suspension.step(wheels, input.roadHeights, aero, this.forwardAcceleration, this.rightAcceleration);
    result.frontClearance = suspension.frontClearance;
    result.rearClearance = suspension.rearClearance;
    result.pitch = suspension.pitch;
    result.roll = suspension.roll;
    result.bodyHeight = suspension.height + suspension.centerZ * suspension.pitch;
    const brakeTorque = 13500 * pressure * (1 - result.cornerBrakeReduction);
    const bias = MathUtils.clamp(this.brakeBias, 0, 1);
    let contacts = 0;
    result.absActive = false;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      if (w.normalLoad > 0) contacts++;
      w.friction = 2.15 * (input.grip?.[i] ?? (input.offroad ? 0.42 : 1));
      w.driveTorque = w.front ? 0 : gearbox.axleTorque / 2;
      w.brakeCapacity = brakeTorque * (w.front ? bias : 1 - bias) / 2;
      if (correction && i === (correction > 0 ? 1 : 0)) {
        const available = w.normalLoad * w.friction * w.hub.radius;
        const extra = Math.max(0, Math.min(3780, 0.85 * available) - w.brakeCapacity);
        w.brakeCapacity += extra * Math.abs(correction);
      }
      w.steer(w.front ? steeringAngle : 0, suspension.centerZ);
    }

    // Work in the current body frame, then keep world velocity fixed as
    // the chassis rotates. Apply air forces before solving tire impulses.
    const rolling = 128 + (input.offroad ? 2150 + 65 * speed : 0);
    const resistance = Math.abs(aero.axialForce) + rolling * contacts / wheels.length;
    const coasting = initial - Math.sign(initial) * Math.min(speed, resistance * STEP / mass);
    const motion = this.motion;
    const freeSide = initialSide + aero.sideForce * STEP / mass;
    motion.rightSpeed = freeSide;
    motion.yawRate += aero.yawMoment * STEP / motion.yawInertia;
    const forwardSpeed = solveWheels(wheels, coasting, mass, STEP, motion, input.abs);
    this.forwardAcceleration = (forwardSpeed - coasting) / STEP;
    this.rightAcceleration = (motion.rightSpeed - freeSide) / STEP;
    this.velocity.copy(this.forward).multiplyScalar(forwardSpeed).addScaledVector(this.right, motion.rightSpeed);
    heading += motion.yawRate * STEP;
    this.setAxes(heading);
    const longitudinal = this.velocity.dot(this.forward);
    const lateral = this.velocity.dot(this.right);

    gearbox.carrierOmega = (left.omega + right.omega) / 2;
    result.lockup = result.spin = 0;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      if (w.absActive) result.absActive = true;
      if (braking) result.lockup = Math.max(result.lockup, Math.min(1, -w.slipRatio));
      if (i >= 2) {
        const tread = w.omega * w.hub.radius;
        result.spin = Math.max(result.spin, Math.abs(tread) - Math.abs(tread - w.slipSpeed));
      }
    }
    result.heading = heading;
    result.yawRate = motion.yawRate;
    result.speed = longitudinal;
    result.aeroLoad = Math.min(1, aero.downforce / 10000);
    result.longitudinalG = (forwardSpeed - initial) / (STEP * 9.81);
    result.lateralG = (initialSide - motion.rightSpeed) / (STEP * 9.81);
    result.slipAngle = Math.atan2(lateral, Math.max(0.1, Math.abs(longitudinal)));
    result.steeringAngle = steeringAngle;
    result.braking = braking;
    result.brakePressure = pressure;
    return result;
  }

  private setAxes(heading: number): void {
    this.forward.set(-Math.sin(heading), 0, -Math.cos(heading));
    this.right.set(-this.forward.z, 0, this.forward.x);
  }
}
