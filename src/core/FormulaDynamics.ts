import { MathUtils, Vector3 } from "three";
import { Drivetrain, type DrivetrainFrame } from "./Drivetrain";
import { POWERTRAINS, type PowertrainSpec } from "./Powertrains";
import { createWheels, solveWheels, STEP, type Hub, type Wheel } from "./WheelDynamics";

export interface FormulaDynamicsInput {
  dt: number;
  drive: number;
  steering: number;
  /** Normalized pedal travel. Boolean commands request zero or full braking. */
  braking: number | boolean;
  offroad: boolean;
  topSpeed: number;
  started?: boolean;
  grip?: readonly number[];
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
  steeringAngle: number;
  braking: boolean;
  brakePressure: number;
  lockup: number;
  spin: number;
  wheels: readonly Wheel[];
  drivetrain: DrivetrainFrame;
}

/** Four longitudinal tire contacts coupled to the existing planar steering model. */
export class FormulaDynamics {
  readonly velocity = new Vector3();
  readonly wheels = createWheels();
  readonly drivetrain: Drivetrain;
  readonly result: VehicleFrame;
  brakeBias = 0.56;
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private yawRate = 0;
  private frontLock = 0;
  private acceleration = 0;
  private remainder = 0;

  constructor(spec: PowertrainSpec = POWERTRAINS.formula, readonly mass = 800) {
    this.drivetrain = new Drivetrain(spec);
    this.result = {
      heading: 0, speed: 0, aeroLoad: 0, longitudinalG: 0, lateralG: 0, slipAngle: 0,
      steeringAngle: 0, braking: false, brakePressure: 0, lockup: 0, spin: 0,
      wheels: this.wheels, drivetrain: this.drivetrain.frame,
    };
  }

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
    const speed = Math.abs(initial);
    const aeroLoad = MathUtils.clamp(speed / input.topSpeed, 0, 1) ** 2;
    const { wheels, mass, result } = this;
    const wheelbase = wheels[2].hub.z - wheels[0].hub.z;
    const steeringBlend = MathUtils.smoothstep(speed, 12, input.topSpeed);
    const steeringAngle = input.steering * MathUtils.lerp(0.3, 0.072, steeringBlend);
    const lateralLimit = input.offroad ? 7.5 : 13 + aeroLoad * 34;
    const rawYawRate = initial / wheelbase * Math.tan(steeringAngle);
    const yawLimit = lateralLimit / Math.max(6, speed);
    const targetYawRate = MathUtils.clamp(rawYawRate, -yawLimit, yawLimit)
      * (input.offroad ? 0.52 : 1) * (1 - 0.9 * this.frontLock);
    const yawResponse = input.offroad ? 2.6 : 6.5 + aeroLoad * 5.5;
    this.yawRate += (targetYawRate - this.yawRate) * (1 - Math.exp(-yawResponse * STEP));
    if (speed < 0.35) this.yawRate *= Math.exp(-10 * STEP);
    heading += this.yawRate * STEP;
    this.setAxes(heading);
    let longitudinal = this.velocity.dot(this.forward);
    let lateral = this.velocity.dot(this.right);

    const started = input.started ?? true;
    const reversingDirection = (input.drive < 0 && initial > 0.001) || (input.drive > 0 && initial < -0.001);
    const pressure = started ? MathUtils.clamp(Math.max(Number(input.braking),
      reversingDirection ? Math.abs(input.drive) : 0), 0, 1) : 0;
    const braking = pressure > 0;
    // S/Down requests reverse only after stopping. W and Space may overlap.
    const drive = braking && (input.drive < 0 || initial < -0.001) ? 0 : input.drive;
    const left = wheels[2], right = wheels[3];
    const gearbox = this.drivetrain.step(STEP, initial, drive, braking, started,
      (left.omega + right.omega) / 2, left.inertia + right.inertia);

    // Static weight, aerodynamic downforce and pitch transfer at 0.25 m CG height.
    const weight = mass * 9.81;
    const downforce = 10000 * aeroLoad;
    const frontLoad = MathUtils.clamp(weight * 0.45 + downforce * 0.47
      - mass * this.acceleration * 0.25 / wheelbase, 0, weight + downforce);
    const brakeTorque = 13500 * pressure;
    const bias = MathUtils.clamp(this.brakeBias, 0, 1);
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      const front = i < 2;
      w.normalLoad = (front ? frontLoad : weight + downforce - frontLoad) / 2;
      w.friction = 2.15 * (input.grip?.[i] ?? (input.offroad ? 0.42 : 1));
      w.driveTorque = front ? 0 : gearbox.axleTorque / 2;
      w.brakeCapacity = brakeTorque * (front ? bias : 1 - bias) / 2;
      // +X right, -Z forward. Positive yaw turns left.
      w.projection = front ? Math.cos(steeringAngle) : 1;
      w.offset = this.yawRate * w.hub.x * w.projection;
      if (front) w.offset -= Math.sin(steeringAngle) * (lateral + this.yawRate * w.hub.z);
    }

    const resistance = 128 + 0.52 * speed * speed + (input.offroad ? 2150 + 65 * speed : 0);
    longitudinal -= Math.sign(longitudinal) * Math.min(Math.abs(longitudinal), resistance * STEP / mass);
    longitudinal = solveWheels(wheels, longitudinal, mass, STEP);
    gearbox.carrierOmega = (left.omega + right.omega) / 2;
    result.lockup = result.spin = this.frontLock = 0;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      const hubSpeed = longitudinal * w.projection + w.offset;
      const slip = w.slipSpeed * Math.sign(hubSpeed) / Math.max(1, Math.abs(hubSpeed));
      const lock = braking ? MathUtils.clamp(-slip, 0, 1) : 0;
      if (i < 2) this.frontLock += lock / 2;
      result.lockup = Math.max(result.lockup, lock);
      if (i >= 2) result.spin = Math.max(result.spin, Math.abs(w.omega * w.hub.radius) - Math.abs(hubSpeed));
    }

    const corneringResponse = input.offroad ? 2.1 : 5.5 + aeroLoad * 10;
    lateral *= Math.exp(-corneringResponse * STEP);
    const maximumSlipSpeed = input.offroad
      ? Math.abs(longitudinal) * 0.34 + 1.5
      : Math.abs(longitudinal) * MathUtils.lerp(0.13, 0.045, aeroLoad) + 0.35;
    lateral = MathUtils.clamp(lateral, -maximumSlipSpeed, maximumSlipSpeed);
    this.velocity.copy(this.forward).multiplyScalar(longitudinal).addScaledVector(this.right, lateral);
    const acceleration = (longitudinal - initial) / STEP;
    this.acceleration += (acceleration - this.acceleration) * (1 - Math.exp(-STEP / 0.055));
    result.heading = heading;
    result.speed = longitudinal;
    result.aeroLoad = aeroLoad;
    result.longitudinalG = MathUtils.clamp(acceleration / 9.81, -5.2, 1.6);
    result.lateralG = MathUtils.clamp(longitudinal * this.yawRate / 9.81, -5.2, 5.2);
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
