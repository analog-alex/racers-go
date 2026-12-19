import type { AidLevel } from "./DrivingAids";

export const STEP = 1 / 240;
export type AbsLevel = AidLevel;
const ABS_TARGET = { low: 0.16, medium: 0.08, high: 0.04 };
export const HUBS = ["FrontL", "FrontR", "RearL", "RearR"] as const;

export interface Hub {
  x: number;
  z: number;
  radius: number;
}

// Default geometry for the standalone simulation. The race uses the loaded GLB.
export const DEFAULT_HUBS: Hub[] = [
  { x: -0.835, z: -1.52, radius: 0.354 },
  { x:  0.835, z: -1.52, radius: 0.354 },
  { x: -0.799, z:  1.61, radius: 0.374 },
  { x:  0.799, z:  1.61, radius: 0.374 },
];

function limit(value: number, capacity: number): number {
  return Math.max(-capacity, Math.min(capacity, value));
}

/** Hub revolute joint. Positive angular velocity rolls forward, in rad/s. */
export class Wheel {
  angle = 0;
  omega = 0;
  normalLoad = 0;
  friction = 0;
  gripLimit = 0;
  driveTorque = 0;
  brakeCapacity = 0;
  brakeLimit = 0;
  absActive = false;
  brakeTorque = 0;
  contactForce = 0;
  lateralForce = 0;
  slipSpeed = 0;
  slipRatio = 0;
  slipAngle = 0;
  travel = 0;
  height = 0;
  // Tire axes in the (forward, right) frame and lever arms about the CG.
  cos = 1;
  sin = 0;
  forwardArm = 0;
  sideArm = 0;
  impulse = 0;
  sideImpulse = 0;

  steer(angle: number, centerZ: number): void {
    this.cos = Math.cos(angle);
    this.sin = Math.sin(angle);
    const z = this.hub.z - centerZ;
    this.forwardArm = this.hub.x * this.cos - z * this.sin;
    this.sideArm = this.hub.x * this.sin + z * this.cos;
  }

  constructor(public hub: Hub, readonly inertia: number, readonly front: boolean) {}
}

export function createWheels() {
  return DEFAULT_HUBS.map((hub, i) => new Wheel(hub, i < 2 ? 1.35 : 1.65, i < 2));
}

export interface ChassisMotion {
  rightSpeed: number;
  yawRate: number;
  yawInertia: number;
}

// Keep the rolling constraint at low speeds. Beyond peak slip the tread
// slides, losing up to 14% of its grip at full lock or heavy wheelspin.
function slidingGrip(slip: number, speed: number): number {
  const excess = Math.max(0, Math.min(1, (Math.abs(slip) - 0.10) / 0.90));
  return 1 - 0.14 * excess * (2 - excess) * Math.min(1, Math.max(0, speed - 1) / 2);
}

/** Limit the caliper torque, never the wheel speed. The road and drivetrain
 * supply the reaction torque. Feed back tread speed error to let each disc
 * recover independently as grip and vertical load change. */
function regulatedTorque(w: Wheel, level: AbsLevel, along: number, across: number): number {
  const speed = Math.abs(along);
  // Let the brakes stop and hold the car at walking speed.
  if (level === "off" || !w.brakeCapacity || !w.normalLoad || speed < 2) return w.brakeCapacity;
  const direction = Math.sign(along);
  const r = w.hub.radius;
  const tread = w.omega * r * direction;
  const error = tread - speed * (1 - ABS_TARGET[level]);
  // A tire sliding sideways cannot supply its entire grip longitudinally.
  const reaction = w.gripLimit * r / Math.hypot(1, across / (speed * Math.max(0.07, ABS_TARGET[level])));
  const limit = Math.max(0, reaction + direction * w.driveTorque + w.inertia * error / (r * 0.018));
  return Math.min(w.brakeCapacity, limit);
}

/**
 * Each contact sees translation and rotation of the chassis. Revisit all
 * four contacts as their impulses change those shared velocities. The
 * straight-line test rig constrains lateral and angular motion.
 */
export function solveWheels(wheels: Wheel[], speed: number, mass: number, dt: number,
                            chassis?: ChassisMotion, abs: AbsLevel = "off"): number {
  let side = chassis?.rightSpeed ?? 0;
  let yaw = chassis?.yawRate ?? 0;
  const invYaw = chassis ? 1 / chassis.yawInertia : 0;
  for (const w of wheels) {
    w.impulse = w.sideImpulse = 0;
    const along = speed * w.cos - side * w.sin + yaw * w.forwardArm;
    w.gripLimit = w.friction * w.normalLoad * slidingGrip(w.slipRatio, Math.abs(along));
    w.brakeLimit = regulatedTorque(w, abs, along, speed * w.sin + side * w.cos + yaw * w.sideArm);
    w.absActive = w.brakeLimit < w.brakeCapacity;
  }

  for (let pass = 0; pass < 8; pass++) {
    for (const w of wheels) {
      const capacity = w.gripLimit * dt;
      if (capacity <= 0) continue;
      const { cos, sin, forwardArm, sideArm } = w;
      const r = w.hub.radius;
      const inverseMass = 1 / mass + forwardArm * forwardArm * invYaw;
      const inverseSideMass = 1 / mass + sideArm * sideArm * invYaw;
      const local = speed * cos - side * sin + yaw * forwardArm - w.impulse * inverseMass;
      const across = speed * sin + side * cos + yaw * sideArm - w.sideImpulse * inverseSideMass;
      const momentum = w.omega * w.inertia + w.driveTorque * dt;
      const brake = w.brakeLimit * dt;

      // Try a stationary disc first. If the caliper cannot hold it,
      // solve the rolling constraint with the brake at its torque limit.
      let impulse = -local / inverseMass;
      const hold = momentum - impulse * r;
      if (Math.abs(hold) > brake) {
        const spinning = momentum - Math.sign(hold) * brake;
        impulse = (spinning * r - local * w.inertia) / (r * r + inverseMass * w.inertia);
      }
      impulse = limit(impulse, capacity);
      let lateral = 0;
      if (chassis && across !== 0) {
        // Rolling tires build lateral force with slip angle. The remaining
        // friction circle shrinks as drive or brake demand rises.
        const remaining = Math.sqrt(Math.max(0, capacity * capacity - impulse * impulse));
        const angle = Math.atan2(across, Math.max(2, Math.abs(local)));
        // The narrower front tires reach their lateral limit first.
        lateral = -remaining * (w.front ? 0.84 * Math.tanh(11 * angle) : Math.tanh(14 * angle));

        // A sliding patch resists its actual motion. In particular a locked
        // tire slides along the road velocity regardless of steering angle.
        const angular = momentum - impulse * r;
        const slip = (angular + limit(-angular, brake)) * r / w.inertia - local - impulse * inverseMass;
        const slide = Math.min(1, Math.abs(slip) / Math.max(1, Math.abs(local) * 0.18));
        if (slide > 0) {
          const magnitude = Math.hypot(slip, across);
          lateral += (-capacity * across / magnitude - lateral) * slide;
          impulse += (capacity * slip / magnitude - impulse) * slide;
        }
        // Avoid reversing the entire contact velocity in one tick near rest.
        lateral = limit(lateral, Math.abs(across) / inverseSideMass);
      }
      const dx = impulse - w.impulse, dy = lateral - w.sideImpulse;
      speed += (cos * dx + sin * dy) / mass;
      side += (cos * dy - sin * dx) / mass;
      yaw += (forwardArm * dx + sideArm * dy) * invYaw;
      w.impulse = impulse;
      w.sideImpulse = lateral;
    }
  }

  for (const w of wheels) {
    const momentum = w.omega * w.inertia + w.driveTorque * dt - w.impulse * w.hub.radius;
    const brakeImpulse = limit(-momentum, w.brakeLimit * dt);
    w.omega = (momentum + brakeImpulse) / w.inertia;
    w.angle += w.omega * dt;
    w.brakeTorque = brakeImpulse / dt;
    w.contactForce = w.impulse / dt;
    w.lateralForce = w.sideImpulse / dt;
    const along = speed * w.cos - side * w.sin + yaw * w.forwardArm;
    const across = speed * w.sin + side * w.cos + yaw * w.sideArm;
    w.slipSpeed = w.omega * w.hub.radius - along;
    w.slipRatio = w.slipSpeed * Math.sign(along) / Math.max(1, Math.abs(along));
    w.slipAngle = Math.atan2(across, Math.max(0.1, Math.abs(along)));
  }
  if (chassis) {
    chassis.rightSpeed = side;
    chassis.yawRate = yaw;
  }
  return speed;
}
