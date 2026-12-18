import { expect, test } from "bun:test";
import { FormulaDynamics, type FormulaDynamicsInput } from "../src/core/FormulaDynamics";
import { POWERTRAINS } from "../src/core/Powertrains";
import { STEP } from "../src/core/WheelDynamics";

const throttle: FormulaDynamicsInput = {
  drive: 1, braking: false, steering: 0, topSpeed: 94, offroad: false, dt: 1 / 60,
};
const brake = { ...throttle, drive: 0, braking: true };
const coast = { ...throttle, drive: 0 };

function run(car: FormulaDynamics, frames: number, input: FormulaDynamicsInput) {
  for (let i = 0; i < frames; i++) car.update(car.result.heading, input);
  return car.result;
}

test("grid revs are decoupled, then clutch reaction loads the crank and drives only the rear axle", () => {
  const car = new FormulaDynamics();
  const grid = run(car, 60, { ...throttle, started: false });
  expect(grid.drivetrain.gear).toBe(0);
  expect(grid.drivetrain.rpm).toBeGreaterThan(8000);
  expect(grid.speed).toBe(0);
  expect(grid.wheels.every(w => w.angle === 0)).toBe(true);
  const rpm = grid.drivetrain.rpm;
  const launch = run(car, 1, { ...throttle, dt: STEP });
  expect(launch.drivetrain.clutchTorque).toBeGreaterThan(0);
  expect(launch.drivetrain.rpm).toBeLessThan(rpm);
  expect(launch.wheels[0].driveTorque).toBe(0);
  expect(launch.wheels[2].driveTorque).toBeCloseTo(launch.drivetrain.axleTorque / 2);
  expect(launch.speed).toBeGreaterThan(0);
});

test("split grip at the rear allows different shaft speeds with equal torque", () => {
  const car = new FormulaDynamics();
  const { wheels, drivetrain, spin } = run(car, 60, { ...throttle, grip: [1, 1, 0.42, 1] });
  const [, , left, right] = wheels;
  expect(left.driveTorque).toBeCloseTo(right.driveTorque);
  expect(left.omega).toBeGreaterThan(right.omega * 2);
  expect(left.angle).toBeGreaterThan(right.angle);
  expect(drivetrain.carrierOmega).toBeCloseTo((left.omega + right.omega) / 2);
  expect(spin).toBeGreaterThan(5);
  expect(Math.abs(right.slipSpeed)).toBeLessThan(0.01);
});

test("heavier chassis accelerates more slowly and grass allows a return to tarmac", () => {
  const car = new FormulaDynamics();
  const normal = run(car, 120, throttle).speed;
  const heavy = run(new FormulaDynamics(POWERTRAINS.formula, 1200), 120, throttle).speed;
  expect(heavy).toBeLessThan(normal);
  const grass = new FormulaDynamics();
  const lowGrip = run(grass, 120, { ...throttle, offroad: true }).speed;
  expect(lowGrip).toBeGreaterThan(2);
  expect(lowGrip).toBeLessThan(normal);
  expect(run(grass, 120, throttle).speed).toBeGreaterThan(lowGrip + 15);
});

test("all five powertrains reach eighth, cut axle torque on shifts and brake on overrun", () => {
  for (const spec of Object.values(POWERTRAINS)) {
    const car = new FormulaDynamics(spec);
    const shifts = [];
    for (let i = 0; i < 15 * 60; i++) {
      const { drivetrain } = car.update(0, throttle);
      if (drivetrain.justUpshifted) {
        expect(drivetrain.axleTorque).toBe(0);
        shifts.push(drivetrain.gear);
      }
    }
    expect(shifts).toEqual([2, 3, 4, 5, 6, 7, 8]);
    const released = run(car, 30, coast);
    expect(released.drivetrain.overrun).toBe(true);
    expect(released.drivetrain.axleTorque).toBeLessThan(0);
  }
});

test("Space holds against throttle and blocks reverse, S brakes before backing up", () => {
  const car = new FormulaDynamics();
  expect(run(car, 60, { ...brake, drive: 1 }).speed).toBe(0);
  run(car, 150, throttle);
  const reverse = { ...throttle, drive: -1 };
  const slowing = run(car, 15, reverse);
  expect(slowing.braking).toBe(true);
  expect(slowing.speed).toBeGreaterThan(0);
  expect(slowing.drivetrain.gear).toBeGreaterThan(0);
  const stopped = run(car, 150, { ...reverse, braking: true });
  expect(stopped.speed).toBeCloseTo(0, 8);
  expect(stopped.drivetrain.gear).toBe(0);
  expect(run(car, 60, reverse).speed).toBeLessThan(-2);
  expect(car.result.drivetrain.gear).toBe(-1);
  expect(run(car, 90, brake).speed).toBeCloseTo(0, 8);
  run(car, 120, throttle);
  expect(run(car, 180, reverse).speed).toBeLessThan(-2);
});

test("bias and weight transfer affect individual wheels and front lock reduces steering", () => {
  const braking = new FormulaDynamics();
  const free = new FormulaDynamics();
  run(braking, 180, throttle);
  run(free, 180, throttle);
  const before = braking.wheels[0].normalLoad;
  const locked = run(braking, 20, { ...brake, steering: 1 });
  const rolling = run(free, 20, { ...coast, steering: 1 });
  expect(locked.wheels[0].brakeCapacity / locked.wheels[2].brakeCapacity).toBeCloseTo(56 / 44);
  expect(locked.wheels[0].normalLoad).toBeGreaterThan(before);
  expect(locked.lockup).toBeGreaterThan(0.9);
  expect(locked.heading).toBeLessThan(rolling.heading * 0.6);
  expect(run(braking, 20, coast).wheels[0].omega).toBeGreaterThan(0);
  braking.brakeBias = 1;
  run(braking, 1, brake);
  expect(Math.abs(braking.wheels[2].brakeTorque)).toBe(0);
});

test("fixed ticks give identical launch, stopping distance and shift counts across refresh rates", () => {
  function measure(hz: number) {
    const car = new FormulaDynamics();
    let elapsed = 0, distance = 0, crossing = 0, shifts = 0;
    for (let i = 0; i < hz * 10; i++) {
      const input = i < hz * 6 ? throttle : brake;
      for (let n = car.beginFrame(1 / hz); n > 0; n--) {
        const { speed } = car.step(0, input);
        elapsed += STEP;
        if (!crossing && speed >= 100 / 3.6) crossing = elapsed;
        if (input === brake) distance += speed * STEP;
      }
      if (car.result.drivetrain.justUpshifted) shifts++;
    }
    expect(car.result.speed).toBeCloseTo(0, 7);
    return { crossing, distance, shifts };
  }
  const reference = measure(60);
  expect(reference.crossing).toBeGreaterThan(2);
  expect(reference.crossing).toBeLessThan(2.6);
  expect(reference.distance).toBeGreaterThan(55);
  expect(reference.distance).toBeLessThan(75);
  expect(reference.shifts).toBe(5);
  expect(measure(30)).toEqual(reference);
  expect(measure(120)).toEqual(reference);
  expect(measure(144)).toEqual(reference);
});

test("long frame catch-up is bounded and pause discards fractional time", () => {
  const car = new FormulaDynamics();
  expect(car.beginFrame(10)).toBe(9);
  car.resetClock();
  expect(car.beginFrame(STEP / 2)).toBe(0);
  expect(car.beginFrame(STEP / 2)).toBe(1);
});
