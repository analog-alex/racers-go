import { clamp } from "./params";

export type StartCue =
  | { readonly type: "start-light"; readonly index: number }
  | { readonly type: "lights-out" }
  | { readonly type: "launch" };

/**
 * Pure, frame-rate-independent F1 5-light start sequence director.
 * Mirrors the exact lamp predicate in Game.ts so audio can never desync
 * from the visible gantry lights or the raceStarted unlock at countdown <= 0.
 */
export class StartLightDirector {
  private litLights = 0;
  private lightsOutFired = false;
  private launchFired = false;

  update(countdown: number, raceStarted: boolean, lightCount = 5, out: StartCue[] = []): StartCue[] {
    out.length = 0;

    if (countdown > 0) {
      let lit = 0;
      for (let i = 0; i < lightCount; i += 1) {
        if (countdown > 0.8 && countdown <= 3.8 - i * 0.57) {
          lit += 1;
        }
      }
      if (lit > this.litLights) {
        for (let i = this.litLights; i < lit; i += 1) {
          out.push({ type: "start-light", index: i });
        }
      } else if (lit === 0 && this.litLights > 0 && !this.lightsOutFired) {
        this.lightsOutFired = true;
        out.push({ type: "lights-out" });
      }
      this.litLights = lit;
    } else if (!this.lightsOutFired && this.litLights > 0) {
      this.lightsOutFired = true;
      this.litLights = 0;
      out.push({ type: "lights-out" });
    }

    if (raceStarted && !this.launchFired) {
      this.launchFired = true;
      out.push({ type: "launch" });
    }

    return out;
  }

  reset(): void {
    this.litLights = 0;
    this.lightsOutFired = false;
    this.launchFired = false;
  }
}

export type OffCourseCue =
  | { readonly type: "pulse"; readonly urgency: number }
  | { readonly type: "clear" };

/**
 * Pure off-course warning cadence director. Accelerates from 620 ms down to
 * 260 ms as offCourseTime approaches the 2.8 s retirement limit.
 */
export class OffCourseDirector {
  private nextPulseAt = 0;
  private active = false;

  update(offCourseTime: number, elapsed: number): OffCourseCue | null {
    if (offCourseTime > 0.25) {
      this.active = true;
      if (elapsed >= this.nextPulseAt) {
        const urgency = clamp(offCourseTime / 2.8, 0, 1);
        this.nextPulseAt = elapsed + (0.62 - urgency * 0.36);
        return { type: "pulse", urgency };
      }
      return null;
    }

    this.nextPulseAt = 0;
    if (this.active && offCourseTime <= 0.001) {
      this.active = false;
      return { type: "clear" };
    }
    return null;
  }

  reset(): void {
    this.nextPulseAt = 0;
    this.active = false;
  }
}
