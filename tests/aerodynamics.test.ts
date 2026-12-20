import { expect, test } from "bun:test";
import { Aerodynamics } from "../src/core/Aerodynamics";
import { FormulaDynamics } from "../src/core/FormulaDynamics";
import { DEFAULT_CONTROLS, DriverControls } from "../src/core/Input";
import { switchReport } from "../src/core/Controller";
import { STEP } from "../src/core/WheelDynamics";

const platform = { frontClearance: 0.034, rearClearance: 0.054, roll: 0 };
function measure(speed: number, side = 0, setup = platform) {
  const aero = new Aerodynamics();
  aero.step(speed, side, 0, setup, true, false);
  return aero;
}

test("dynamic pressure scales with speed squared, including above the nominal top speed", () => {
  const half = measure(50), full = measure(100);
  expect(full.axialForce).toBeCloseTo(4 * half.axialForce);
  expect(full.downforce).toBeCloseTo(4 * half.downforce);
  expect(full.downforce).toBeGreaterThan(10000);
  expect(full.downforce).toBeCloseTo(full.frontWing + full.floor + full.rearWing);
  expect(full.frontLoad / full.downforce).toBeCloseTo(0.47, 2);
  expect(measure(0).downforce).toBe(0);
  expect(measure(-25).axialForce).toBeGreaterThan(0);
  expect(measure(-25).downforce).toBe(0);
});

test("raised floor, restricted inlet, body roll and sideslip reduce ground effect", () => {
  const reference = measure(80);
  const raised = measure(80, 0, { ...platform, rearClearance: 0.105 });
  const choked = measure(80, 0, { ...platform, frontClearance: 0.005 });
  expect(raised.floor).toBeLessThan(reference.floor);
  expect(choked.floor).toBeLessThan(reference.floor);
  expect(choked.frontWing).toBe(reference.frontWing);
  expect(choked.frontLoad / choked.downforce).toBeLessThan(reference.frontLoad / reference.downforce);
  expect(measure(80, 0, { ...platform, roll: 0.04 }).floor).toBeLessThan(reference.floor);
  const slide = measure(80, 30);
  expect(slide.floor).toBeLessThan(reference.floor);
  expect(slide.sideForce).toBeLessThan(0);
  expect(slide.yawMoment).toBeCloseTo(-measure(80, -30).yawMoment);
  expect(slide.axialForce).toBeLessThan(reference.axialForce);
});

test("DRS opens progressively, unloads the rear and closes on loss of eligibility", () => {
  const aero = new Aerodynamics();
  const closed = measure(80);
  aero.step(55, 0, 0, platform, true, true);
  expect(aero.drsArmed).toBeFalse();
  aero.step(80, 0, 0, platform, true, true);
  expect(aero.flap).toBeGreaterThan(0);
  expect(aero.flap).toBeLessThan(0.1);
  for (let i = 0; i < 48; i++) aero.step(80, 0, 0, platform, true, true);
  expect(aero.flap).toBe(1);
  expect(aero.frontWing).toBe(closed.frontWing);
  expect(aero.rearWing).toBeLessThan(closed.rearWing);
  expect(aero.axialForce).toBeGreaterThan(closed.axialForce);
  expect(aero.frontLoad / aero.downforce).toBeGreaterThan(closed.frontLoad / closed.downforce);
  aero.step(55, 0, 0, platform, true, true);
  expect(aero.drsArmed).toBeTrue();
  aero.step(52, 0, 0, platform, true, true);
  expect(aero.drsArmed).toBeFalse();
  expect(aero.flap).toBeLessThan(1);
  for (let i = 0; i < 25; i++) aero.step(80, 0, 0, platform, false, true);
  expect(aero.flap).toBe(0);
});

const throttle = { dt: STEP, topSpeed: 94, drive: 1, steering: 0, braking: 0, offroad: false, drs: true };
function accelerate(drs: boolean, hz = 60) {
  const car = new FormulaDynamics();
  const input = { ...throttle, dt: 1 / hz, drs };
  for (let i = 0; i < hz * 10; i++) car.update(car.result.heading, input);
  return car;
}

test("the moving flap changes acceleration, axle loads and ride height at 240 Hz", () => {
  const closed = accelerate(false).result;
  const open = accelerate(true).result;
  expect(open.speed).toBeGreaterThan(closed.speed + 1);
  expect(open.wheels[2].normalLoad).toBeLessThan(closed.wheels[2].normalLoad);
  expect(open.rearClearance).toBeGreaterThan(closed.rearClearance);
  for (const hz of [30, 120, 144]) {
    const frame = accelerate(true, hz).result;
    expect(frame.speed).toBe(open.speed);
    expect(frame.aero.downforce).toBe(open.aero.downforce);
  }
});

test("braking, going off track, pre-start and releasing the control retract the rear flap", () => {
  const car = accelerate(true);
  for (const stop of [{ braking: 0.1 }, { offroad: true }, { started: false }, { drs: false }]) {
    for (let i = 0; i < 50; i++) car.step(0, throttle);
    expect(car.result.aero.flap).toBe(1);
    for (let i = 0; i < 25; i++) car.step(0, { ...throttle, ...stop });
    expect(car.result.aero.flap).toBe(0);
  }
});

test("Shift and the Y button on both Switch report formats request DRS", () => {
  const controls = new DriverControls();
  controls.keyboard(new Set(["ShiftLeft"]), DEFAULT_CONTROLS, STEP, 60);
  expect(controls.drs).toBeTrue();
  controls.reset();
  expect(controls.drs).toBeFalse();
  for (const mode of [0x30, 0x3f]) {
    const data = new DataView(new ArrayBuffer(11));
    data.setUint8(mode === 0x30 ? 2 : 0, mode === 0x30 ? 1 : 4);
    controls.controller(switchReport(mode, data, "Pro Controller"), DEFAULT_CONTROLS);
    expect(controls.drs).toBeTrue();
    controls.controller(null, DEFAULT_CONTROLS);
    expect(controls.drs).toBeFalse();
  }
});
