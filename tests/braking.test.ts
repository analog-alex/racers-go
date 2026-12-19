import { expect, test } from "bun:test";
import { FormulaDynamics, type FormulaDynamicsInput } from "../src/core/FormulaDynamics";
import { DEFAULT_CONTROLS, DriverControls } from "../src/core/Input";
import { STEP, type AbsLevel } from "../src/core/WheelDynamics";

const throttle: FormulaDynamicsInput = { drive: 1, braking: 0, steering: 0, topSpeed: 94, dt: STEP, offroad: false };

function approach() {
  const car = new FormulaDynamics();
  for (let i = 0; i < 10 / STEP && car.result.speed < 200 / 3.6; i++) car.step(car.result.heading, throttle);
  expect(car.result.speed).toBeGreaterThanOrEqual(200 / 3.6);
  return car;
}

function stop(abs: AbsLevel, hz = 60, turn = false) {
  const car = approach();
  const input = { ...throttle, drive: 0, abs };
  const controls = new DriverControls();
  const keys = new Set(["Space"]);
  let distance = 0, peakSlip = 0, heading = 0, ticks = 0;
  for (let i = 0; i < 5 * hz; i++) {
    for (let n = car.beginFrame(1 / hz); n > 0; n--) {
      if (turn && ticks === 96) keys.add("KeyA");
      controls.keyboard(keys, DEFAULT_CONTROLS, STEP, car.result.speed);
      input.braking = controls.brake;
      input.steering += (controls.steering - input.steering) * (1 - Math.exp(-10 * STEP));
      const frame = car.step(car.result.heading, input);
      distance += frame.speed * STEP;
      if (frame.speed > 3) peakSlip = Math.max(peakSlip, frame.lockup);
      if (++ticks === 216) heading = frame.heading;
      if (frame.speed < 0.01) return { distance, peakSlip, heading, ticks };
    }
  }
  throw new Error("Car did not stop");
}

test("ABS levels limit slip progressively and preserve steering with the same keyboard pedal", () => {
  const off = stop("off"), low = stop("low"), medium = stop("medium"), high = stop("high");
  expect(off.peakSlip).toBeCloseTo(1);
  expect(low.peakSlip).toBeLessThan(0.2);
  expect(medium.peakSlip).toBeLessThan(low.peakSlip);
  expect(high.peakSlip).toBeLessThan(medium.peakSlip);
  expect(medium.distance).toBeLessThan(off.distance);
  expect(medium.distance).toBeCloseTo(62.56, 1);
  expect(stop("off", 60, true).heading).toBeLessThan(0.01);
  expect(stop("medium", 60, true).heading).toBeGreaterThan(0.2);
});

test("keyboard stops and braking into turns are identical across render rates", () => {
  for (const turn of [false, true]) {
    const reference = stop("medium", 60, turn);
    for (const hz of [30, 120, 144]) expect(stop("medium", hz, turn)).toEqual(reference);
  }
});

test("ABS modulates only the low-grip side, respects requested torque and clears on release", () => {
  const car = approach();
  const input = { ...throttle, drive: 0, braking: 0.45, abs: "medium" as const, grip: [0.42, 1, 0.42, 1] };
  for (let i = 0; i < 60; i++) car.step(car.result.heading, input);
  expect(car.result.absActive).toBeTrue();
  expect(car.result.brakePressure).toBe(0.45);
  expect(car.wheels.map(w => w.absActive)).toEqual([true, false, true, false]);
  for (const w of car.wheels) {
    expect(Math.abs(w.brakeTorque)).toBeLessThanOrEqual(w.brakeLimit + 1e-6);
    expect(w.brakeLimit).toBeLessThanOrEqual(w.brakeCapacity);
    expect(Math.hypot(w.contactForce, w.lateralForce)).toBeLessThanOrEqual(w.gripLimit + 1e-6);
  }
  const released = car.step(car.result.heading, { ...input, braking: 0 });
  expect(released.absActive).toBeFalse();
  expect(released.wheels.every(w => !w.absActive && w.brakeTorque === 0)).toBeTrue();
});

test("a locked tire has less grip than a rolling one and ABS can recover it mid-stop", () => {
  const car = approach();
  const input = { ...throttle, drive: 0, braking: 1 };
  const wheel = car.wheels[0];
  expect(wheel.gripLimit).toBeCloseTo(wheel.normalLoad * wheel.friction);
  for (let i = 0; i < 85; i++) car.step(car.result.heading, input);
  expect(wheel.omega).toBe(0);
  expect(wheel.gripLimit).toBeCloseTo(0.86 * wheel.normalLoad * wheel.friction);
  for (let i = 0; i < 60; i++) car.step(car.result.heading, { ...input, abs: "medium" });
  expect(wheel.slipRatio).toBeGreaterThan(-0.1);
  expect(wheel.gripLimit).toBeCloseTo(wheel.normalLoad * wheel.friction);
});

test("reverse ABS lets the car come to rest and hold without creeping", () => {
  const car = new FormulaDynamics();
  car.velocity.z = 10;
  for (const wheel of car.wheels) wheel.omega = -10 / wheel.hub.radius;
  const input = { ...throttle, drive: 0, braking: 1, abs: "high" as const };
  expect(car.step(0, input).absActive).toBeTrue();
  for (let i = 0; i < 240; i++) car.step(car.result.heading, input);
  expect(car.result.speed).toBeCloseTo(0, 7);
  expect(car.result.absActive).toBeFalse();
  expect(car.wheels.every(w => w.omega === 0)).toBeTrue();
});
