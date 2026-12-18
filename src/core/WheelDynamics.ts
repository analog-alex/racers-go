export const STEP = 1 / 240;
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
  driveTorque = 0;
  brakeCapacity = 0;
  brakeTorque = 0;
  contactForce = 0;
  slipSpeed = 0;
  // Speed along the tire = projection * chassis speed + yaw/lateral offset.
  projection = 1;
  offset = 0;
  impulse = 0;

  constructor(public hub: Hub, readonly inertia: number) {}
}

export function createWheels() {
  return DEFAULT_HUBS.map((hub, i) => new Wheel(hub, i < 2 ? 1.35 : 1.65));
}

/**
 * Solve longitudinal contact and disc friction together. For a given road
 * impulse p, the caliper removes up to B from angular momentum L - p*r.
 * Solve first for a stationary disc, then for a turning disc if the required
 * brake impulse exceeds B. Revisit the wheels as they share the chassis mass.
 */
export function solveWheels(wheels: Wheel[], speed: number, mass: number, dt: number): number {
  for (const w of wheels) w.impulse = 0;
  for (let pass = 0; pass < 4; pass++) {
    for (const w of wheels) {
      const r = w.hub.radius;
      const inverseMass = w.projection * w.projection / mass;
      const local = speed * w.projection + w.offset - w.impulse * inverseMass;
      const momentum = w.omega * w.inertia + w.driveTorque * dt;
      const brake = w.brakeCapacity * dt;
      // Steering is limited to 0.3 rad so the forward projection stays positive.
      let impulse = -local / inverseMass;
      const hold = momentum - impulse * r;
      if (Math.abs(hold) > brake) {
        const spinning = momentum - Math.sign(hold) * brake;
        impulse = (spinning * r - local * w.inertia) / (r * r + inverseMass * w.inertia);
      }
      impulse = limit(impulse, w.friction * w.normalLoad * dt);
      speed += (impulse - w.impulse) * w.projection / mass;
      w.impulse = impulse;
    }
  }

  for (const w of wheels) {
    const momentum = w.omega * w.inertia + w.driveTorque * dt - w.impulse * w.hub.radius;
    const brakeImpulse = limit(-momentum, w.brakeCapacity * dt);
    w.omega = (momentum + brakeImpulse) / w.inertia;
    w.angle += w.omega * dt;
    w.brakeTorque = brakeImpulse / dt;
    w.contactForce = w.impulse / dt;
    w.slipSpeed = w.omega * w.hub.radius - (speed * w.projection + w.offset);
  }
  return speed;
}
