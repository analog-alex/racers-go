import { STEP } from "./WheelDynamics";

const DENSITY = 1.225; // kg/m³, still air
const SIDE_CENTER = 0.42; // metres behind the center of mass
export const DRS_ARM_SPEED_MPS = 56.5;
export const DRS_DISARM_SPEED_MPS = 53.5;

export function drsAvailable(armed: boolean, speed: number, allowed: boolean): boolean {
  return allowed && (armed ? speed > DRS_DISARM_SPEED_MPS : speed >= DRS_ARM_SPEED_MPS);
}

export interface Platform {
  frontClearance: number;
  rearClearance: number;
  roll: number;
}

// Relative throat efficiency. The floor loses suction at excessive ride
// height and stalls again if either end gets too close to the track.
function floorFlow(gap: number, optimum: number): number {
  const ratio = gap / optimum;
  const squeeze = Math.min(1, Math.max(0, ratio));
  const lift = Math.max(0, ratio - 1);
  return squeeze * (2 - squeeze) / (1 + 0.24 * lift * lift);
}

/** Coefficient-area model in car coordinates. Forces in N, moments in N·m.
 * Positive axial force drives forward, positive side force pushes right.
 * The same state drives suspension, sound, telemetry and the rear flap.
 */
export class Aerodynamics {
  frontWing = 0;
  rearWing = 0;
  floor = 0;
  downforce = 0;
  frontLoad = 0;
  axialForce = 0;
  sideForce = 0;
  yawMoment = 0;
  drsArmed = false;
  flap = 0;

  step(forward: number, side: number, yawRate: number, platform: Platform,
       allowed: boolean, requested: boolean): void {
    this.drsArmed = drsAvailable(this.drsArmed, forward, allowed);
    this.flap = this.drsArmed && requested
      ? Math.min(1, this.flap + STEP / 0.18)
      : Math.max(0, this.flap - STEP / 0.10);

    const airspeed = Math.hypot(forward, side);
    const crossflow = side / Math.max(airspeed, 0.01);
    const yawLoss = crossflow * crossflow;
    const q = 0.5 * DENSITY * Math.max(0, forward) ** 2;
    const inlet = floorFlow(platform.frontClearance, 0.034);
    const diffuser = floorFlow(platform.rearClearance, 0.054);
    const sealing = Math.max(0.55, 1 - 95 * platform.roll ** 2);
    const flow = inlet * diffuser * sealing * (1 - 0.85 * yawLoss);

    // Effective areas in m². Closed at design clearance, the three surfaces
    // sum to roughly 10 kN at 94 m/s. Only the rear element changes with DRS.
    this.frontWing = q * 0.35 * (1 - 0.35 * yawLoss);
    this.rearWing = q * 0.45 * (1 - 0.65 * yawLoss) * (1 - 0.40 * this.flap);
    this.floor = q * 1.05 * flow;
    this.downforce = this.frontWing + this.floor + this.rearWing;
    // Resolve each pressure center into equivalent axle loads. Both wings
    // overhang the axles, so unloading the rear also loads the front.
    const floorBalance = 0.52 + 0.12 * (inlet - diffuser);
    this.frontLoad = 1.17 * this.frontWing + floorBalance * this.floor - 0.20 * this.rearWing;

    const dragArea = 0.79 + 0.059 * flow + 0.26 * yawLoss - 0.13 * this.flap;
    this.axialForce = -0.5 * DENSITY * dragArea * airspeed * forward;
    const localSide = side + SIDE_CENTER * yawRate;
    this.sideForce = -0.5 * DENSITY * 1.8 * Math.hypot(forward, localSide) * localSide;
    this.yawMoment = SIDE_CENTER * this.sideForce;
  }
}
