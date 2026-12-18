import { test, expect } from "bun:test";
import { CARS, displayGear, getCar } from "../src/core/Cars";
import { FormulaDynamics } from "../src/core/FormulaDynamics";

test("the garage offers five single-seaters and old links use the default car", () => {
  expect(Object.keys(CARS)).toEqual(["formula", "retro-force", "rosso-corsa", "silver-arc", "blue-shift"]);
  for (const car of Object.values(CARS)) expect(getCar(car.id)).toBe(car);
  expect(getCar("model-y")).toBe(CARS.formula);
  expect(getCar(null)).toBe(CARS.formula);
});

test("the steering wheel and chase HUD use the same eight-speed gear display", () => {
  expect([-5, 0, 1, 12, 12.1, 94].map(displayGear)).toEqual(["R", "N", "1", "1", "2", "8"]);
});

test("full throttle approaches the Formula speed limit without exceeding it", () => {
  const dynamics = new FormulaDynamics();
  const input = { dt: 1 / 60, drive: 1, steering: 0, braking: false, offroad: false, topSpeed: 94 };
  for (let frame = 0; frame < 120 * 60; frame++) dynamics.update(0, input);
  expect(dynamics.result.speed).toBeGreaterThan(92);
  expect(dynamics.result.speed).toBeLessThanOrEqual(input.topSpeed);
});

test("aero load increases braking force at high speed", () => {
  const brake = (speed: number) => {
    const dynamics = new FormulaDynamics();
    dynamics.velocity.set(0, 0, -speed);
    const input = { dt: 1 / 60, drive: 0, steering: 0, braking: true, offroad: false, topSpeed: 94 };
    return speed - dynamics.update(0, input).speed;
  };
  expect(brake(90)).toBeGreaterThan(brake(30));
});
