import { expect, test } from "bun:test";
import { OffCourseDirector, StartLightDirector, type StartCue } from "../src/audio/events";

test("StartLightDirector emits exactly 5 start lights, lights-out, and launch across frame rates", () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 144, 0.04]) {
    const director = new StartLightDirector();
    const buffer: StartCue[] = [];
    const seen: { type: string; index?: number; t: number }[] = [];

    let countdown = 3.8;
    let raceStarted = false;
    let elapsed = 0;
    for (let step = 0; step < Math.ceil(5 / dt); step += 1) {
      if (countdown > 0) {
        countdown -= dt;
        if (countdown <= 0) raceStarted = true;
      }
      elapsed += dt;
      const cues = director.update(countdown, raceStarted, 5, buffer);
      for (const cue of cues) {
        seen.push(cue.type === "start-light" ? { type: cue.type, index: cue.index, t: elapsed } : { type: cue.type, t: elapsed });
      }
    }

    expect(seen.map((c) => (c.index !== undefined ? `${c.type}:${c.index}` : c.type))).toEqual([
      "start-light:0",
      "start-light:1",
      "start-light:2",
      "start-light:3",
      "start-light:4",
      "lights-out",
      "launch",
    ]);

    // Lights out near 3.00s, launch near 3.80s within 2 frame intervals.
    const lightsOut = seen.find((c) => c.type === "lights-out")!;
    const launch = seen.find((c) => c.type === "launch")!;
    expect(Math.abs(lightsOut.t - 3.0)).toBeLessThanOrEqual(dt * 2);
    expect(Math.abs(launch.t - 3.8)).toBeLessThanOrEqual(dt * 2);
  }
});

test("OffCourseDirector accelerates warning cadence with urgency and emits clear on recovery", () => {
  const director = new OffCourseDirector();
  const pulseTimes: number[] = [];
  let cleared = false;

  let elapsed = 10;
  let offCourseTime = 0;
  const dt = 0.02;

  for (let i = 0; i < 120; i += 1) {
    elapsed += dt;
    offCourseTime += dt;
    const cue = director.update(offCourseTime, elapsed);
    if (cue?.type === "pulse") pulseTimes.push(elapsed);
  }

  expect(pulseTimes.length).toBeGreaterThanOrEqual(4);
  const firstGap = pulseTimes[1] - pulseTimes[0];
  const lastGap = pulseTimes[pulseTimes.length - 1] - pulseTimes[pulseTimes.length - 2];
  expect(lastGap).toBeLessThan(firstGap);

  // Return to track until offCourseTime decays to 0
  for (let i = 0; i < 80; i += 1) {
    elapsed += dt;
    offCourseTime = Math.max(0, offCourseTime - dt * 2);
    const cue = director.update(offCourseTime, elapsed);
    if (cue?.type === "clear") cleared = true;
  }
  expect(cleared).toBe(true);
});
