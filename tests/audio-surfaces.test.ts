import { expect, test } from "bun:test";
import {
  buildTrackSurface,
  kerbPulseHarmonics,
  SurfaceState,
  type SurfaceInput,
} from "../src/audio/surfaces";

function makeSyntheticSurface(vergeLimit = 32, isSuzuka = false) {
  const sampleCount = 20;
  const segs = new Float32Array(sampleCount).fill(5.0);
  const vergeLimits: [number, number][] = Array.from({ length: sampleCount * 4 + 1 }, () => [vergeLimit, vergeLimit]);
  const kerbRuns: readonly [number, number, -1 | 1][] = [[4, 10, 1]];
  return buildTrackSurface(sampleCount, segs, vergeLimits, kerbRuns, 14, isSuzuka);
}

function baseInput(overrides: Partial<SurfaceInput> = {}): SurfaceInput {
  return {
    speed: 60,
    topSpeed: 94,
    steering: 0,
    braking: false,
    aeroLoad: (60 / 94) ** 2,
    lateralG: 0,
    longitudinalG: 0,
    slipAngle: 0,
    index: 6,
    side: 0,
    along: 0,
    dt: 1 / 60,
    ...overrides,
  };
}

test("buildTrackSurface omits kerb samples where vergeLimits fall below roadWidth", () => {
  const full = makeSyntheticSurface(32, false);
  expect(full.kerbAt(6, 0, 14.5)).toBe(1);
  // Opposite side of a right-side-only run has zero kerb.
  expect(full.kerbAt(6, 0, -14.5)).toBe(0);
  // Outside the run has zero kerb.
  expect(full.kerbAt(1, 0, 14.5)).toBe(0);
  // Runoff boundary expands inside kerb runs (21.5 Silverstone, 19.0 Suzuka).
  expect(full.runoffOuterAt(6, 14.5)).toBe(21.5);
  expect(full.runoffOuterAt(1, 14.5)).toBe(17);

  const suzuka = makeSyntheticSurface(32, true);
  expect(suzuka.runoffOuterAt(6, 14.5)).toBe(19.0);

  // Tight hairpin where vergeLimits < 14 -> kerb is omitted just like Stage.buildDetailStrip.
  const omitted = makeSyntheticSurface(12.5, true);
  expect(omitted.kerbAt(6, 0, 14.5)).toBe(0);
});

test("SurfaceState tracks exact rear-tyre kerb overlap, speed-locked stripeHz, and ducks squeal on kerbs", () => {
  const state = new SurfaceState(makeSyntheticSurface());

  // On asphalt centre: zero kerb.
  for (let i = 0; i < 20; i += 1) state.update(baseInput({ side: 12.9 }));
  expect(state.frame.kerbCoverage).toBe(0);

  // Driving directly on kerb flat top (side = 14.5) at 94 m/s -> full coverage & 23.5 Hz stripeHz.
  let entered = false;
  for (let i = 0; i < 20; i += 1) {
    const f = state.update(baseInput({ speed: 94, aeroLoad: 1, side: 14.5 }));
    if (f.kerbEnter) entered = true;
  }
  expect(entered).toBe(true);
  expect(state.frame.kerbCoverage).toBeGreaterThan(0.95);
  expect(state.frame.stripeHz).toBeCloseTo(23.5, 3);
  // Kerb takes precedence over offroad grass.
  expect(state.frame.offroadMix).toBeLessThan(0.15);

  // Beyond outer bevel (side = 17.5 -> runoff, side = 24 -> grass) -> kerb drops to 0.
  for (let i = 0; i < 40; i += 1) state.update(baseInput({ side: 17.5 }));
  expect(state.frame.kerbCoverage).toBeLessThan(0.05);
  expect(state.frame.runoffMix).toBeGreaterThan(0.7);

  for (let i = 0; i < 40; i += 1) state.update(baseInput({ side: 24 }));
  expect(state.frame.grassMix).toBeGreaterThan(0.8);
});

test("slipUtil is speed-invariant and brake whine fades out cleanly at standstill", () => {
  const state = new SurfaceState(makeSyntheticSurface());
  const highSpeed = state.update(baseInput({ speed: 94, aeroLoad: 1, slipAngle: 0.0487, lateralG: 4.2 }));
  const lowSpeed = state.update(baseInput({ speed: 20, aeroLoad: (20 / 94) ** 2, slipAngle: 0.146, lateralG: 1.4 }));
  expect(highSpeed.slipUtil).toBeGreaterThan(0.95);
  expect(lowSpeed.slipUtil).toBeGreaterThan(0.95);
  expect(highSpeed.squealGain).toBeGreaterThan(0.05);

  // Hard braking at high speed engages carbon brake whine; standstill silences it.
  for (let i = 0; i < 15; i += 1) {
    state.update(baseInput({ speed: 80, aeroLoad: (80 / 94) ** 2, braking: true, longitudinalG: -4.1 }));
  }
  expect(state.frame.brakeWhineGain).toBeGreaterThan(0.025);

  for (let i = 0; i < 10; i += 1) {
    state.update(baseInput({ speed: 0, aeroLoad: 0, braking: true, longitudinalG: 0 }));
  }
  expect(state.frame.brakeWhineGain).toBeLessThan(0.001);
});

test("kerbPulseHarmonics rotates rear-axle phase cleanly without NaNs", () => {
  const front = kerbPulseHarmonics(0, 12);
  const rear = kerbPulseHarmonics((2 * Math.PI * 3.55) / 4.0, 12);
  expect(front.real.length).toBe(13);
  expect(rear.real.length).toBe(13);
  for (let n = 1; n <= 12; n += 1) {
    const fMag = Math.hypot(front.real[n], front.imag[n]);
    const rMag = Math.hypot(rear.real[n], rear.imag[n]);
    expect(rMag).toBeCloseTo(fMag, 5);
  }
  expect(rear.imag[1]).not.toBeCloseTo(front.imag[1], 3);
});

test("wheelspin squeals at low road speed and lockup follows measured slip", () => {
  const state = new SurfaceState(makeSyntheticSurface());
  const spin = state.update(baseInput({ speed: 1, spin: 8, wheelHz: 17 }));
  expect(spin.squealGain).toBeGreaterThan(0.1);
  expect(spin.wheelHz).toBe(17);
  const brake = baseInput({ braking: true, longitudinalG: -2, slipAngle: 0, lockup: 1, wheelHz: 0 });
  expect(state.update(brake).lockupGain).toBeGreaterThan(0.05);
  expect(state.frame.wheelHz).toBe(0);
  expect(state.update({ ...brake, slipAngle: 0.25, lockup: 0 }).lockupGain).toBe(0);
});
