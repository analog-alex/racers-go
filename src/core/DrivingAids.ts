import { MathUtils } from "three";
import { STEP, type Wheel } from "./WheelDynamics";

export const AID_LEVELS = ["off", "low", "medium", "high"] as const;
export type AidLevel = typeof AID_LEVELS[number];
export const AID_KEYS = ["abs", "corneringBrake", "tractionControl", "steeringAssist", "stabilityControl"] as const;
export type AidKey = typeof AID_KEYS[number];
export type DrivingAids = Record<AidKey, AidLevel>;
export const NO_AIDS: DrivingAids = {
  abs: "off", corneringBrake: "off", tractionControl: "off", steeringAssist: "off", stabilityControl: "off",
};

const { smoothstep } = MathUtils;
const strength = { off: 0, low: 0.35, medium: 0.68, high: 1 };

// Keep quick centering and countersteering. Soften the initial key press
// at racing speed, without adding any delay to analog stick commands.
export function steeringRate(current: number, target: number, speed: number,
                             braking: boolean, pad: boolean, level: AidLevel): number {
  if (pad) return 24;
  const rate = braking ? 10 : 8.5;
  if (!target || target * current < 0) return rate;
  return rate * (1 - 0.48 * strength[level] * smoothstep(speed, 10, 55));
}

// Limit large demands while leaving small corrections and hairpins available.
export function assistedSteering(request: number, speed: number, level: AidLevel = "off"): number {
  const scale = 0.42 * strength[level] * smoothstep(speed, 12, 52);
  return request * (1 - scale * Math.abs(request));
}

export function cornerBrakeReduction(steering: number, speed: number, level: AidLevel = "off"): number {
  return 0.65 * strength[level] * smoothstep(speed, 4, 18) * smoothstep(Math.abs(steering), 0.03, 0.9);
}

// Use the faster spinning rear tire, not the carrier average. At launch
// allow a small absolute speed difference before switching to slip ratio.
export function tractionCut(wheels: readonly Wheel[], previous: number, drive: number,
                            level: AidLevel = "off"): number {
  if (!drive || level === "off") return 0;
  const target = 0.24 - 0.19 * strength[level];
  let cut = 0;
  for (let i = 2; i < 4; i++) {
    const w = wheels[i];
    const road = w.omega * w.hub.radius - w.slipSpeed;
    const excess = Math.sign(drive) * w.slipSpeed - target * Math.max(8, Math.abs(road));
    cut = Math.max(cut, smoothstep(excess, 0, 3.2 - 2 * strength[level]));
  }
  // Take torque out quickly. Restore progressively as the tire hooks up.
  return Math.max(cut, previous - STEP * 3);
}

// A positive rear slip angle with positive yaw means the tail is moving
// right in a left turn. Brake the right front to oppose that yaw, mirrored
// for right turns. Stop correcting as soon as the car starts to recover.
export function stabilityCorrection(wheels: readonly Wheel[], speed: number, yaw: number,
                                    level: AidLevel = "off"): number {
  if (level === "off" || speed < 6) return 0;
  const rearSlip = (wheels[2].slipAngle + wheels[3].slipAngle) * 0.5;
  const threshold = 0.15 - 0.1 * strength[level];
  return Math.sign(yaw) * smoothstep(rearSlip * Math.sign(yaw), threshold, threshold + 0.10)
    * smoothstep(Math.abs(yaw), 0.08, 0.45) * smoothstep(speed, 6, 14) * strength[level];
}
