import { expect, test } from "bun:test";
import { assistedSteering, NO_AIDS, steeringRate, type AidLevel } from "../src/core/DrivingAids";
import { FormulaDynamics, type FormulaDynamicsInput } from "../src/core/FormulaDynamics";
import { DRIVING_PRESETS, drivingPreset, parseControls } from "../src/core/Input";
import { POWERTRAINS } from "../src/core/Powertrains";
import { STEP } from "../src/core/WheelDynamics";

const throttle: FormulaDynamicsInput = {
  drive: 1, steering: 0, braking: 0, dt: STEP, offroad: false, topSpeed: 94,
};

function run(car: FormulaDynamics, ticks: number, patch: Partial<FormulaDynamicsInput> = {}) {
  const input = { ...throttle, ...patch };
  let spin = 0, slip = 0, yaw = 0, correction = 0, cut = 0, lock = 0;
  for (let i = 0; i < ticks; i++) {
    const f = car.step(car.result.heading, input);
    spin = Math.max(spin, f.spin);
    cut = Math.max(cut, f.tractionCut);
    slip = Math.max(slip, Math.abs(f.slipAngle));
    yaw = Math.max(yaw, Math.abs(f.yawRate));
    lock = Math.max(lock, f.lockup);
    correction = Math.max(correction, Math.abs(f.stabilityCorrection));
  }
  return { spin, slip, yaw, correction, cut, lock, speed: car.result.speed, heading: car.result.heading };
}

test("all presets round-trip and saved brake settings migrate without enabling aids for custom profiles", () => {
  for (const [name, settings] of Object.entries(DRIVING_PRESETS)) {
    expect(drivingPreset(parseControls(settings))).toBe(name);
    const { abs, brakeCurve, brakeMs, releaseMs } = settings;
    expect(drivingPreset(parseControls({ abs, brakeCurve, brakeMs, releaseMs }))).toBe(name);
  }
  const custom = parseControls({ abs: "high", brakeMs: 750, throttleMs: 400, device: "controller" });
  expect(custom).toMatchObject({ ...NO_AIDS, abs: "high", brakeMs: 750, throttleMs: 400, device: "controller" });
  expect(drivingPreset(custom)).toBe("custom");
  expect(drivingPreset(parseControls({}))).toBe("balanced");
  expect(drivingPreset(parseControls({ ...DRIVING_PRESETS.balanced, stabilityControl: "low" }))).toBe("custom");
});

test("TC controls either spinning rear tire without bypassing the open differential", () => {
  for (const grip of [[1, 1, 0.42, 1], [1, 1, 1, 0.42]]) {
    const launch = (tractionControl: AidLevel) => run(new FormulaDynamics(), 240, { grip, tractionControl });
    const off = launch("off"), low = launch("low"), medium = launch("medium"), high = launch("high");
    expect(off.cut).toBe(0);
    expect(low.spin).toBeLessThan(off.spin * 0.25);
    expect(medium.spin).toBeLessThan(low.spin);
    expect(high.spin).toBeLessThan(medium.spin);
    expect(high.speed).toBeGreaterThan(4);
    const car = new FormulaDynamics();
    run(car, 120, { grip, tractionControl: "medium" });
    expect(car.result.tractionCut).toBeGreaterThan(0);
    expect(car.wheels[2].driveTorque).toEqual(car.wheels[3].driveTorque);
    expect(car.wheels[2].driveTorque * 2).toEqual(car.drivetrain.frame.axleTorque);
    expect(run(car, 1, { drive: 0, tractionControl: "medium" }).cut).toBe(0);
  }
});

test("TC permits grid revving, reduces launch spin and restores full power on all five cars", () => {
  for (const spec of Object.values(POWERTRAINS)) {
    const car = new FormulaDynamics(spec), manual = new FormulaDynamics(spec);
    run(manual, 240, { started: false });
    run(car, 240, { started: false, ...DRIVING_PRESETS.balanced });
    expect(car.drivetrain.frame.rpm).toBe(manual.drivetrain.frame.rpm);
    const launch = run(car, 240, DRIVING_PRESETS.balanced);
    const baseline = run(manual, 240);
    expect(launch.spin).toBeLessThan(baseline.spin / 2);
    expect(launch.speed).toBeGreaterThan(baseline.speed);
    run(car, 240 * 13, DRIVING_PRESETS.balanced);
    expect(car.result.tractionCut).toBe(0);
    expect(car.drivetrain.frame.gear).toBe(8);
  }
});

test("steering assist softens keyboard turn-in, keeps centering quick and preserves slow turns", () => {
  const rate = (current: number, target: number, pad = false) => steeringRate(current, target, 65, false, pad, "high");
  expect(rate(0, 1)).toBeLessThan(rate(1, 0));
  expect(rate(1, -1)).toBe(rate(1, 0));
  expect(rate(0, 1, true)).toBe(24);
  expect(assistedSteering(-1, 8, "high")).toBe(-1);
  expect(assistedSteering(1, 75, "high")).toBeLessThan(assistedSteering(1, 75, "low"));
  expect(assistedSteering(-1, 75, "high")).toBe(-assistedSteering(1, 75, "high"));
  expect(assistedSteering(0.1, 75, "medium")).toBeCloseTo(0.1, 2);
});

test("cornering brake assist reduces caliper demand without ABS and leaves straight stops unchanged", () => {
  const stop = (steering: number, corneringBrake: AidLevel) => {
    const car = new FormulaDynamics();
    run(car, 1200);
    const result = run(car, 150, { drive: 0, braking: 1, steering, corneringBrake });
    expect(car.result.absActive).toBeFalse();
    expect(car.result.brakePressure).toBe(1);
    return result;
  };
  expect(stop(0, "high")).toEqual(stop(0, "off"));
  const off = stop(1, "off"), high = stop(1, "high");
  expect(off.lock).toBeGreaterThan(0.9);
  expect(high.lock).toBeLessThan(0.2);
  expect(high.heading).toBeGreaterThan(off.heading);
  expect(high.speed).toBeGreaterThan(off.speed);
});

test("stability control brakes the outside front and counters oversteer in either direction", () => {
  const turn = (steering: number, stabilityControl: AidLevel, grip = 0.65) => {
    const car = new FormulaDynamics();
    run(car, 750);
    const result = run(car, 210, { drive: 0.4, steering, stabilityControl, grip: [1, 1, grip, grip] });
    if (result.correction > 0) {
      expect(car.wheels[steering > 0 ? 1 : 0].brakeTorque).toBeLessThan(0);
      expect(Math.abs(car.wheels[steering > 0 ? 0 : 1].brakeTorque)).toBe(0);
      expect(car.result.brakePressure).toBe(0);
    }
    return result;
  };
  for (const steer of [0.3, -0.3]) {
    const off = turn(steer, "off"), medium = turn(steer, "medium");
    expect(turn(steer, "medium", 1).correction).toBe(0);
    expect(medium.correction).toBeGreaterThan(0.5);
    expect(medium.slip).toBeLessThan(off.slip * 0.5);
    expect(medium.yaw).toBeLessThan(off.yaw * 0.5);
  }
});

test("mixed launch, oversteer and braking are render-independent, with a fully unassisted Simulation preset", () => {
  function measure(hz: number, aids: Partial<FormulaDynamicsInput>) {
    const car = new FormulaDynamics();
    const results = [];
    for (const patch of [{}, { drive: 0.4, steering: 0.3, grip: [1, 1, 0.65, 0.65] },
      { drive: 0, steering: 0.4, braking: 0.75 }]) {
      const input = { ...throttle, ...aids, ...patch, dt: 1 / hz };
      for (let i = 0; i < hz * (patch.steering ? 1 : 3); i++) car.update(car.result.heading, input);
      const f = car.result;
      results.push([f.heading, f.speed, f.yawRate, f.steering, f.tractionCut, f.stabilityCorrection, f.cornerBrakeReduction]);
    }
    return results;
  }
  expect(measure(60, DRIVING_PRESETS.simulation)).toEqual(measure(60, {}));
  const reference = measure(60, DRIVING_PRESETS.beginner);
  for (const hz of [30, 120, 144]) expect(measure(hz, DRIVING_PRESETS.beginner)).toEqual(reference);
});
