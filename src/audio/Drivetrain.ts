import { Drivetrain as Powertrain, type DrivetrainFrame } from "../core/Drivetrain";
import { STEP } from "../core/WheelDynamics";
import { clamp } from "./params";

export type { DrivetrainFrame };

/** Speed-controlled test bench for tests/audio.html. In a race the actual
 * rear wheels supply shaft speed directly to the core drivetrain. */
export class Drivetrain extends Powertrain {
  update(rawSpeed: number, throttle: number, braking: boolean, started: boolean, rawDt: number): DrivetrainFrame {
    const speed = Number.isFinite(rawSpeed) ? rawSpeed : 0;
    const duration = clamp(rawDt, 0.0005, 0.05);
    const ticks = Math.ceil(duration / STEP);
    this.beginFrame();
    for (let i = 0; i < ticks; i++) {
      this.step(duration / ticks, speed, clamp(throttle, 0, 1), braking, started, speed / this.rearRadius, 3.3);
    }
    return this.frame;
  }
}
