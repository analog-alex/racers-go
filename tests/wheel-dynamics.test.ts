import { expect, test } from "bun:test";
import { createWheels, solveWheels, STEP } from "../src/core/WheelDynamics";

function rig(speed: number, load = 2000) {
  const wheels = createWheels();
  for (const w of wheels) {
    w.normalLoad = load;
    w.friction = 1.8;
    w.omega = speed / w.hub.radius;
  }
  return {
    wheels,
    get speed() { return speed; },
    tick(count = 1) {
      for (let i = 0; i < count; i++) speed = solveWheels(wheels, speed, 800, STEP);
    },
  };
}

test("contact spins up a free wheel, conserving linear and rotational impulse", () => {
  const car = rig(20);
  const wheel = car.wheels[0];
  wheel.omega = 0;
  car.tick();
  expect(wheel.omega * wheel.inertia).toBeCloseTo(-wheel.contactForce * STEP * wheel.hub.radius, 8);
  expect((car.speed - 20) * 800).toBeCloseTo(car.wheels.reduce((sum, w) => sum + w.contactForce * STEP, 0), 8);
  car.tick(60);
  expect(wheel.slipSpeed).toBeCloseTo(0, 6);
  expect(car.speed).toBeLessThan(20);
});

for (const direction of [1, -1]) {
  test("disc locks, releases, then stops without reversing in direction " + direction, () => {
    const car = rig(20 * direction);
    for (const w of car.wheels) w.brakeCapacity = 3200;
    car.tick(24);
    expect(car.speed * direction).toBeGreaterThan(15);
    expect(car.wheels.every(w => w.omega === 0)).toBe(true);
    for (const w of car.wheels) w.brakeCapacity = 0;
    car.tick(45);
    expect(car.wheels.every(w => Math.abs(w.slipSpeed) < 1e-6)).toBe(true);
    for (const w of car.wheels) w.brakeCapacity = 3200;
    car.tick(300);
    expect(car.speed).toBeCloseTo(0, 8);
    car.wheels[2].driveTorque = 200;
    car.tick(20);
    expect(car.wheels[2].omega).toBe(0);
    expect(car.wheels[2].brakeTorque).toBeCloseTo(-200);
    expect(car.speed).toBeCloseTo(0, 8);
  });
}

test("excess drive breaks through the brake and tire friction limits", () => {
  const car = rig(0);
  const w = car.wheels[2];
  w.driveTorque = 2500;
  w.brakeCapacity = 300;
  car.tick(10);
  expect(w.slipSpeed).toBeGreaterThan(1);
  expect(w.brakeTorque).toBeCloseTo(-300);
  expect(w.contactForce).toBeCloseTo(3600);
  expect(car.speed).toBeGreaterThan(0);
});

test("in the air neither drive nor brakes can accelerate the chassis", () => {
  const car = rig(15, 0);
  const wheel = car.wheels[2];
  wheel.driveTorque = 1500;
  car.tick(60);
  expect(wheel.omega).toBeGreaterThan(200);
  expect(car.speed).toBe(15);
  wheel.driveTorque = 0;
  wheel.brakeCapacity = 3000;
  car.tick(60);
  expect(wheel.omega).toBe(0);
  expect(car.speed).toBe(15);
});
