import { expect, test } from "bun:test";
import { Group } from "three";
import { FormulaDynamics } from "../src/core/FormulaDynamics";
import { CARS, type CarId } from "../src/core/Cars";
import { ChaseEffects } from "../src/scene/ChaseEffects";

function setup(id: CarId = "formula") {
  const car = { chassis: new Group(), roadPlane: new Group() };
  const effects = new ChaseEffects(car, id);
  const motion = new FormulaDynamics().result;
  motion.speed = 55;
  const tick = (dt = 1 / 60, kerb = false, offroad = false) => effects.update(dt, motion, kerb, offroad);
  return { car, effects, motion, tick, jets: car.chassis.children[0], sparks: car.roadPlane.children[0] };
}

test("all cars mount their own exhaust layout and release both effects", () => {
  for (const { id } of Object.values(CARS)) {
    const { car, effects, jets, sparks } = setup(id);
    expect(jets.children.length).toBe(id === "formula" ? 2 : id === "rosso-corsa" ? 3 : 1);
    expect(jets.visible || sparks.visible).toBeFalse();
    effects.dispose();
    expect(car.roadPlane.children.length + car.chassis.children.length).toBe(0);
  }
});

test("shifts and a sustained lift give brief exhaust flashes without repeated firing", () => {
  const { motion, jets, tick, effects } = setup();
  for (const event of ["justUpshifted", "justDownshifted", "wastegateFlutter", "overrun"] as const) {
    motion.drivetrain[event] = true;
    tick();
    expect(jets.visible).toBeTrue();
    if (event !== "overrun") motion.drivetrain[event] = false;
    for (let i = 0; i < 16; i++) tick();
    expect(jets.visible).toBeFalse();
  }
  effects.dispose();
});

test("kerbs and suspension compression produce a short shower, with no replay on camera changes", () => {
  const { effects, motion, sparks, tick, jets } = setup();
  tick(1 / 60, true);
  expect(sparks.visible).toBeTrue();
  for (let i = 0; i < 15; i++) tick();
  expect(sparks.visible).toBeFalse();
  motion.frontClearance = 0.03;
  motion.drivetrain.overrun = true;
  tick();
  expect(sparks.visible && jets.visible).toBeTrue();
  effects.reset(motion);
  tick();
  expect(sparks.visible || jets.visible).toBeFalse();
  effects.dispose();
});

test("aero scrapes follow distance under load at different refresh rates", () => {
  for (const fps of [30, 60, 120]) {
    const { effects, motion, sparks, tick } = setup();
    motion.speed = 85;
    for (let i = 0; i < fps; i++) tick(1 / fps);
    expect(sparks.visible).toBeFalse();
    motion.aeroLoad = 0.8;
    for (let i = 0; i < fps; i++) tick(1 / fps, false, true);
    expect(sparks.visible).toBeFalse();
    for (let i = 0; i < fps / 3; i++) tick(1 / fps);
    expect(sparks.visible).toBeTrue();
    effects.dispose();
  }
});
