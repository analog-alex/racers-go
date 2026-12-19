import { expect, test } from "bun:test";
import { FormulaDynamics, type FormulaDynamicsInput } from "../src/core/FormulaDynamics";
import { STEP } from "../src/core/WheelDynamics";

const coast: FormulaDynamicsInput = {
  dt: STEP, topSpeed: 94, drive: 0, steering: 0, braking: 0, offroad: false,
};

function run(car: FormulaDynamics, ticks: number, patch: Partial<FormulaDynamicsInput>) {
  const input = { ...coast, ...patch };
  for (let i = 0; i < ticks; i++) car.step(car.result.heading, input);
  return car.result;
}

// Approach at speed in gear, with settled downforce and all four tires rolling.
function approach(speed = 35) {
  const car = new FormulaDynamics();
  const throttle = { ...coast, drive: 1 };
  for (let i = 0; i < 20 / STEP && car.result.speed < speed; i++) car.step(car.result.heading, throttle);
  expect(car.result.speed).toBeGreaterThanOrEqual(speed);
  return car;
}

test("every tire shares one friction circle between braking and cornering", () => {
  const free = run(approach(), 120, { steering: 0.35 });
  const braking = run(approach(), 120, { steering: 0.35, braking: 0.5 });
  const locked = run(approach(), 120, { steering: 0.35, braking: 1 });
  expect(free.lateralG).toBeGreaterThan(1);
  expect(braking.lateralG).toBeLessThan(free.lateralG);
  expect(Math.abs(locked.yawRate)).toBeLessThan(0.1);
  expect(locked.wheels[0].slipRatio).toBeCloseTo(-1);
  for (const frame of [free, braking, locked]) {
    for (const w of frame.wheels) {
      expect(Math.hypot(w.contactForce, w.lateralForce)).toBeLessThanOrEqual(w.normalLoad * w.friction + 1e-6);
    }
  }
});

test("losing front grip produces understeer while losing rear grip produces oversteer", () => {
  const corner = (grip: number[]) => run(approach(), 120, { drive: 0.4, steering: 0.25, grip });
  const even = corner([1, 1, 1, 1]);
  const front = corner([0.42, 0.42, 1, 1]);
  const rear = corner([1, 1, 0.42, 0.42]);
  expect(front.yawRate).toBeLessThan(even.yawRate);
  expect(rear.yawRate).toBeGreaterThan(even.yawRate);
  expect(rear.slipAngle).toBeGreaterThan(even.slipAngle);
});

test("tire and aerodynamic moments account for the change in yaw momentum", () => {
  const car = approach();
  for (let i = 0; i < 100; i++) {
    const before = car.result.yawRate;
    const frame = run(car, 1, { steering: 0.3, braking: 0.2 });
    const torque = frame.wheels.reduce((sum, w) => sum + w.forwardArm * w.contactForce
      + w.sideArm * w.lateralForce, 0);
    expect((frame.yawRate - before) * car.yawInertia).toBeCloseTo((torque + frame.aero.yawMoment) * STEP, 8);
  }
});

test("straight braking pulls toward the high-grip side and mirrors across the car", () => {
  const stop = (grip: number[]) => run(approach(), 120, { braking: 1, grip });
  const left = stop([1, 0.42, 1, 0.42]);
  const right = stop([0.42, 1, 0.42, 1]);
  const even = stop([1, 1, 1, 1]);
  expect(left.heading).toBeGreaterThan(0.1);
  expect(left.heading).toBeCloseTo(-right.heading, 5);
  expect(left.yawRate).toBeCloseTo(-right.yawRate, 5);
  expect(even.heading).toBeCloseTo(0, 7);
  expect(even.pitch).toBeLessThan(0);
  expect(even.wheels[0].normalLoad).toBeGreaterThan(even.wheels[2].normalLoad);
});

test("the outside suspension compresses in a turn and the car settles after steering release", () => {
  const car = approach(75);
  const turn = run(car, 360, { drive: 0.7, steering: 0.6 });
  expect(turn.yawRate).toBeGreaterThan(0);
  expect(turn.roll).toBeLessThan(0);
  expect(Math.abs(turn.slipAngle)).toBeLessThan(0.15);
  for (const i of [0, 2]) {
    expect(turn.wheels[i + 1].normalLoad).toBeGreaterThan(turn.wheels[i].normalLoad);
    expect(turn.wheels[i + 1].travel).toBeGreaterThan(turn.wheels[i].travel);
  }
  const straight = run(car, 480, { drive: 0.7 });
  expect(Math.abs(straight.roll)).toBeLessThan(0.001);
  expect(Math.abs(straight.yawRate)).toBeLessThan(0.01);
});

test("an unloaded hub loses both forces and returns to static ride height after landing", () => {
  const car = new FormulaDynamics();
  const level = run(car, 1, {});
  const load = level.wheels[0].normalLoad;
  expect(level.wheels.reduce((sum, w) => sum + w.normalLoad, 0)).toBeCloseTo(car.mass * 9.81);
  car.velocity.z = -5;
  const airborne = run(car, 1, { roadHeights: [-0.08, 0, 0, 0], steering: 1, braking: 1 });
  const wheel = airborne.wheels[0];
  expect(wheel.normalLoad).toBe(0);
  expect(wheel.contactForce).toBe(0);
  expect(wheel.lateralForce).toBe(0);
  expect(wheel.travel).toBeLessThan(0);
  run(car, 720, { braking: 1 });
  expect(wheel.normalLoad).toBeCloseTo(load, 2);
  expect(wheel.travel).toBeCloseTo(0, 5);
});

test("a kerb moves the wheel before the body, then the dampers settle the car", () => {
  const car = new FormulaDynamics();
  const bump = run(car, 3, { roadHeights: [0.04, 0, 0, 0] });
  expect(bump.wheels[0].height).toBeGreaterThan(bump.bodyHeight);
  expect(bump.wheels[0].travel).toBeGreaterThan(0.005);
  expect(bump.pitch).toBeGreaterThan(0);
  expect(bump.roll).toBeLessThan(0);
  const settled = run(car, 480, {});
  expect(settled.bodyHeight).toBeCloseTo(0, 5);
  expect(settled.pitch).toBeCloseTo(0, 5);
  expect(settled.roll).toBeCloseTo(0, 5);
});

test("changing track decks preserves suspension travel and load", () => {
  const car = new FormulaDynamics();
  for (const height of [0, 7.4, 0]) {
    const frame = run(car, 10, { roadHeights: Array(4).fill(height) });
    expect(frame.bodyHeight).toBeCloseTo(height, 6);
    expect(frame.wheels[0].travel).toBeCloseTo(0, 6);
    expect(frame.wheels[0].normalLoad).toBeCloseTo(800 * 9.81 * 0.45 / 2, 4);
  }
});

test("cornering, yaw and suspension are independent of render frequency", () => {
  const measure = (hz: number) => {
    const car = approach();
    for (let i = 0; i < hz; i++) {
      car.update(car.result.heading, { ...coast, steering: 0.15, drive: 0.4, dt: 1 / hz });
    }
    const { heading, speed, yawRate, roll, wheels } = car.result;
    return [heading, speed, yawRate, roll, ...wheels.map(w => w.travel)];
  };
  const expected = measure(60);
  for (const hz of [30, 120, 144]) expect(measure(hz)).toEqual(expected);
});
