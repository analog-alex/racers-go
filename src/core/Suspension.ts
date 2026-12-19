import type { Aerodynamics } from "./Aerodynamics";
import { STEP, type Wheel } from "./WheelDynamics";

const GRAVITY = 9.81;
const CG_HEIGHT = 0.25;
const TIRE_RATE = 340000; // N/m
const TIRE_DAMPING = 850; // N s/m
const FRONT_WEIGHT = 0.45;
const FRONT_CLEARANCE = 0.060;
const REAR_CLEARANCE = 0.080;

/**
 * Small-angle sprung body over four independent vertical wheel masses.
 * Heights are measured from the level grid, with static tire deflection and
 * spring preload already included. Positive pitch raises the nose. Positive
 * roll raises the right side. Each tire can push up but cannot pull down.
 */
export class Suspension {
  frontClearance = FRONT_CLEARANCE;
  rearClearance = REAR_CLEARANCE;
  height = 0;
  pitch = 0;
  roll = 0;
  centerZ = 0;
  private rise = 0;
  private pitchRate = 0;
  private rollRate = 0;
  private readonly hubRates = [0, 0, 0, 0];
  private readonly ground = [0, 0, 0, 0];

  constructor(private readonly mass: number) {}

  step(wheels: Wheel[], road: readonly number[] | undefined, aero: Aerodynamics,
       forwardAcceleration: number, rightAcceleration: number): void {
    // Repositioning between track sections (e.g. Suzuka's two decks) can
    // change the height datum by metres in one tick. Keep the existing
    // suspension deflections through that translation.
    const shift = (road?.[0] ?? 0) - this.ground[0];
    if (Math.abs(shift) > 1 && this.ground.every((h, i) => Math.abs((road?.[i] ?? 0) - h - shift) < 0.5)) {
      this.height += shift;
      for (let i = 0; i < wheels.length; i++) {
        wheels[i].height += shift;
        this.ground[i] += shift;
      }
    }
    const wheelbase = wheels[2].hub.z - wheels[0].hub.z;
    this.centerZ = wheels[2].hub.z - FRONT_WEIGHT * wheelbase;
    const hubMass = 20;
    const sprungMass = this.mass - 4 * hubMass;
    // Static weight and spring preload cancel. Integrate their deviations.
    // Equivalent axle loads give the pitch moment about the center of mass.
    // The drag and side pressure centers sit 80 and 120 mm above it.
    let lift = -aero.downforce;
    let pitchTorque = this.mass * forwardAcceleration * CG_HEIGHT
      - (aero.frontLoad - FRONT_WEIGHT * aero.downforce) * wheelbase - 0.08 * aero.axialForce;
    let rollTorque = this.mass * rightAcceleration * CG_HEIGHT - 0.12 * aero.sideForce;

    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      const front = i < 2;
      const x = w.hub.x, z = w.hub.z - this.centerZ;
      const staticLoad = this.mass * GRAVITY * (front ? FRONT_WEIGHT : 1 - FRONT_WEIGHT) / 2;
      const body = this.height - z * this.pitch + x * this.roll;
      const bodyRate = this.rise - z * this.pitchRate + x * this.rollRate;
      const compression = w.height - body;
      const spring = (front ? 125000 : 140000) * compression;
      const damper = (front ? 4900 : 5400) * (this.hubRates[i] - bodyRate);
      // Progressive stops at 50 mm bump and 45 mm droop.
      const stop = Math.max(0, compression - 0.05) + Math.min(0, compression + 0.045);
      const support = spring + damper + 12000000 * stop * Math.min(0.04, Math.abs(stop));
      lift += support;
      pitchTorque -= z * support;
      rollTorque += x * support;

      const ground = road?.[i] ?? 0;
      const groundRate = (ground - this.ground[i]) / STEP;
      this.ground[i] = ground;
      const deflection = staticLoad / TIRE_RATE + ground - w.height;
      w.normalLoad = deflection > 0
        ? Math.max(0, TIRE_RATE * deflection + TIRE_DAMPING * (groundRate - this.hubRates[i])) : 0;
      this.hubRates[i] += (w.normalLoad - staticLoad - support) * STEP / hubMass;
      w.height += this.hubRates[i] * STEP;
    }

    this.rise += lift * STEP / sprungMass;
    this.pitchRate += pitchTorque * STEP / (sprungMass * 1.65);
    this.rollRate += rollTorque * STEP / (sprungMass * 0.36);
    this.height += this.rise * STEP;
    this.pitch += this.pitchRate * STEP;
    this.roll += this.rollRate * STEP;
    // Feed the next aero tick with body-to-road gaps. A hill changes the
    // world heights of the road and car together, leaving these gaps intact.
    this.frontClearance = FRONT_CLEARANCE + this.height + (1 - FRONT_WEIGHT) * wheelbase * this.pitch
      - (this.ground[0] + this.ground[1]) / 2;
    this.rearClearance = REAR_CLEARANCE + this.height - FRONT_WEIGHT * wheelbase * this.pitch
      - (this.ground[2] + this.ground[3]) / 2;
    for (const w of wheels) {
      w.travel = w.height - this.height + (w.hub.z - this.centerZ) * this.pitch - w.hub.x * this.roll;
    }
  }
}
