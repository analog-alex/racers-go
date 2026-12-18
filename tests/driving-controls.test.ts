import { expect, test } from "bun:test";
import { DEFAULT_CONTROLS, DriverControls } from "../src/core/Input";
import { FormulaDynamics } from "../src/core/FormulaDynamics";
import { STEP } from "../src/core/WheelDynamics";

function pad(x: number, throttle: number, brake: number, reverse = false): Gamepad {
  return {
    axes: [x],
    buttons: Array.from({ length: 10 }, (_, i) => ({
      value: i === 6 ? brake : i === 7 ? throttle : 0,
      pressed: i === 1 && reverse,
    })),
  } as Gamepad;
}

test("keyboard pedals ramp independently over elapsed time and release on key-up", () => {
  for (const hz of [30, 60, 120, 240]) {
    const controls = new DriverControls();
    const keys = new Set(["ArrowUp", "Space", "KeyA"]);
    for (let i = 0; i < hz * 0.3; i++) controls.keyboard(keys, DEFAULT_CONTROLS, 1 / hz, 0);
    expect(controls.drive).toBeCloseTo(1);
    expect(controls.brake).toBeCloseTo(0.5);
    expect(controls.steering).toBe(1);
    keys.delete("ArrowUp");
    controls.keyboard(keys, DEFAULT_CONTROLS, 0.5, 0);
    expect(controls.drive).toBe(0);
    expect(controls.brake).toBe(1);
    keys.clear();
    controls.keyboard(keys, DEFAULT_CONTROLS, STEP, 0);
    expect(controls.brake).toBe(0);
    expect(controls.steering).toBe(0);
  }
});

test("configured response times also apply to braking into reverse", () => {
  const controls = new DriverControls();
  const settings = { ...DEFAULT_CONTROLS, brakeMs: 400, throttleMs: 200 };
  const keys = new Set(["KeyS"]);
  controls.keyboard(keys, settings, 0.1, 15);
  expect(controls.drive).toBe(0);
  expect(controls.brake).toBeCloseTo(0.25);
  controls.keyboard(keys, settings, 0.1, 0);
  expect(controls.drive).toBeCloseTo(-0.5);
  expect(controls.brake).toBe(0);
  keys.add("Space");
  controls.keyboard(keys, settings, 0.1, -3);
  expect(controls.drive).toBe(0);
  expect(controls.brake).toBeCloseTo(0.25);
});

test("controller uses independent trigger values, signed stick travel and a rescaled dead zone", () => {
  const controls = new DriverControls();
  controls.controller(pad(-0.55, 0.63, 0.24), DEFAULT_CONTROLS);
  expect(controls.steering).toBeCloseTo(0.5);
  expect(controls.drive).toBe(0.63);
  expect(controls.brake).toBe(0.24);
  controls.controller(pad(0.15, 0.3, 0, true), { ...DEFAULT_CONTROLS, deadzone: 20 });
  expect(controls.steering).toBe(0);
  expect(controls.drive).toBe(-0.3);
  controls.controller(pad(1, 0, 1), DEFAULT_CONTROLS);
  expect(controls.steering).toBe(-1);
  expect(controls.drive).toBe(0);
  expect(controls.brake).toBe(1);
  controls.controller(null, DEFAULT_CONTROLS);
  expect(controls).toEqual(new DriverControls());
});

test("partial pedal pressure slows rolling wheels while full pressure locks them", () => {
  function measure(pressure: number) {
    const car = new FormulaDynamics();
    // Accelerate through the gears so crank and axle are under the same load for both stops.
    const input = { drive: 1, braking: 0, steering: 0, topSpeed: 94, dt: 1 / 60, offroad: false };
    for (let i = 0; i < 150; i++) car.update(0, input);
    const before = car.result.speed;
    const controls = new DriverControls();
    controls.controller(pad(0, 0, pressure), DEFAULT_CONTROLS);
    input.drive = controls.drive;
    input.braking = controls.brake;
    for (let i = 0; i < 20; i++) car.update(0, input);
    expect(car.result.speed).toBeLessThan(before);
    return car.result;
  }
  const light = measure(0.2);
  const full = measure(1);
  expect(light.brakePressure).toBe(0.2);
  expect(light.wheels[0].brakeCapacity).toBeCloseTo(full.wheels[0].brakeCapacity * 0.2);
  expect(light.wheels[2].brakeCapacity).toBeCloseTo(full.wheels[2].brakeCapacity * 0.2);
  expect(light.lockup).toBeLessThan(0.01);
  expect(full.speed).toBeLessThan(light.speed);
  expect(full.lockup).toBeGreaterThan(0.99);
});
