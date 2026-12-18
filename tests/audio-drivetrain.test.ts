import { expect, test } from "bun:test";
import { CARS, type CarId } from "../src/core/Cars";
import { Drivetrain } from "../src/audio/Drivetrain";
import { ENGINE_SPECS, makeSaturationCurve, pulseHarmonics } from "../src/audio/params";

test("every car in the garage has an engine spec whose label matches Cars.ts", () => {
  const carIds = Object.keys(CARS) as CarId[];
  expect(Object.keys(ENGINE_SPECS)).toEqual(carIds);
  for (const id of carIds) {
    expect(ENGINE_SPECS[id].id).toBe(id);
    expect(ENGINE_SPECS[id].label).toBe(CARS[id].name);
  }
});

test("full-throttle acceleration shifts cleanly through all 8 gears and contrasts V6 vs V12 top-end", () => {
  const v6 = new Drivetrain(ENGINE_SPECS.formula);
  const v12 = new Drivetrain(ENGINE_SPECS["retro-force"]);

  let v6Upshifts = 0;
  let v12Upshifts = 0;
  const dt = 1 / 60;
  for (let i = 0; i <= 14 * 60; i += 1) {
    const speed = Math.min(94, (i / (10 * 60)) * 94);
    const f6 = v6.update(speed, 1, false, true, dt);
    const f12 = v12.update(speed, 1, false, true, dt);
    if (f6.justUpshifted) v6Upshifts += 1;
    if (f12.justUpshifted) v12Upshifts += 1;
    expect(f6.rpm).toBeGreaterThanOrEqual(ENGINE_SPECS.formula.idleRpm);
    expect(f6.rpm).toBeLessThanOrEqual(ENGINE_SPECS.formula.redlineRpm);
    expect(f12.rpm).toBeGreaterThanOrEqual(ENGINE_SPECS["retro-force"].idleRpm);
    expect(f12.rpm).toBeLessThanOrEqual(ENGINE_SPECS["retro-force"].redlineRpm);
  }

  expect(v6.frame.gear).toBe(8);
  expect(v12.frame.gear).toBe(8);
  expect(v6Upshifts).toBe(7);
  expect(v12Upshifts).toBe(7);
  // With the GLB's 374 mm rolling radius both are below redline at 94 m/s.
  expect(v12.frame.rpm).toBeGreaterThan(v6.frame.rpm);
  expect(v12.frame.limiter).toBe(false);
  expect(v6.frame.limiter).toBe(false);
  const ratio = v12.spec.gearRatios[7] * v12.spec.finalDrive;
  const redlineSpeed = v12.spec.redlineRpm * 2 * Math.PI * 0.374 / (60 * ratio);
  for (let i = 0; i < 30; i++) v12.update(redlineSpeed + 0.5, 1, false, true, dt);
  expect(v12.frame.limiter).toBe(true);
});

test("heavy braking from top speed cascades downshifts with throttle blips", () => {
  const dt = 1 / 60;
  const drive = new Drivetrain(ENGINE_SPECS.formula);
  for (let i = 0; i < 6 * 60; i += 1) {
    drive.update(Math.min(94, (i / (4 * 60)) * 94), 1, false, true, dt);
  }
  expect(drive.frame.gear).toBe(8);

  let downshifts = 0;
  let blipped = false;
  for (let i = 0; i < 2 * 60; i += 1) {
    const speed = Math.max(18, 94 - (i / (1.8 * 60)) * 76);
    const frame = drive.update(speed, 0, true, true, dt);
    if (frame.justDownshifted) downshifts += 1;
    if (frame.blipRemaining > 0) blipped = true;
  }

  expect(downshifts).toBeGreaterThanOrEqual(4);
  expect(drive.frame.gear).toBeLessThanOrEqual(3);
  expect(blipped).toBe(true);
});

test("grid countdown allows revving in neutral and edge inputs never produce NaN", () => {
  const drive = new Drivetrain(ENGINE_SPECS["rosso-corsa"]);
  for (let i = 0; i < 30; i += 1) {
    drive.update(0, 1, false, false, 1 / 60);
  }
  expect(drive.frame.gearLabel).toBe("N");
  expect(drive.frame.rpm).toBeGreaterThan(ENGINE_SPECS["rosso-corsa"].idleRpm + 2000);

  for (const bad of [NaN, Infinity, -Infinity, -10, 0, 150]) {
    const frame = drive.update(bad, bad, false, true, bad);
    expect(Number.isFinite(frame.rpm)).toBe(true);
    expect(Number.isFinite(frame.rpmNorm)).toBe(true);
    expect(Number.isFinite(frame.load)).toBe(true);
    expect(Number.isFinite(frame.crankHz)).toBe(true);
  }
});

test("pulseHarmonics normalizes RMS and distinguishes V6 from V12 firing orders", () => {
  const v6 = pulseHarmonics(36, 1.15, 3, 20, ENGINE_SPECS.formula.waveSeed);
  const v12 = pulseHarmonics(36, 1.08, 6, 24, ENGINE_SPECS["retro-force"].waveSeed);

  const rms = (r: Float32Array, im: Float32Array) => {
    let e = 0;
    for (let i = 1; i < r.length; i += 1) e += 0.5 * (r[i] * r[i] + im[i] * im[i]);
    return Math.sqrt(e);
  };
  expect(rms(v6.real, v6.imag)).toBeCloseTo(0.5, 4);
  expect(rms(v12.real, v12.imag)).toBeCloseTo(0.5, 4);

  // V6 has a stronger 3rd harmonic (firing fundamental) than V12 whose firing fundamental is 6th.
  const mag = (t: { real: Float32Array; imag: Float32Array }, n: number) => Math.hypot(t.real[n], t.imag[n]);
  expect(mag(v6, 3)).toBeGreaterThan(mag(v12, 3));

  const curve = makeSaturationCurve(4);
  expect(curve.length).toBe(256);
  for (let i = 0; i < curve.length; i += 1) {
    expect(Number.isFinite(curve[i])).toBe(true);
    expect(Math.abs(curve[i])).toBeLessThanOrEqual(1);
  }
});
