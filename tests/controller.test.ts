import { expect, test } from "bun:test";
import { browserPad, switchReport } from "../src/core/Controller";
import { DEFAULT_CONTROLS, DriverControls } from "../src/core/Input";

function pad(id: string, mapping = "", buttons = 16): Gamepad {
  return { id, mapping, connected: true, axes: [0], buttons: Array(buttons) } as Gamepad;
}

test("Switch and 8BitDo pads with no mapping work, with preference for standard pads", () => {
  for (const id of ["Pro Controller", "Nintendo Switch Pro Controller", "057e-2009", "8BitDo Pro 2"]) {
    const raw = pad(id);
    const standard = pad("Other", "standard");
    const slots = [null, { ...standard, connected: false }, raw];
    expect(browserPad({ getGamepads: () => slots })).toBe(raw);
    expect(browserPad({ getGamepads: () => [...slots, standard] })).toBe(standard);
  }
});

test("distinguish unavailable, blocked, absent and unsupported gamepads", () => {
  expect(browserPad({} as Navigator)).toContain("access");
  expect(browserPad({ getGamepads: () => { throw new Error(); } })).toContain("blocked");
  expect(browserPad({ getGamepads: () => [null] })).toContain("No gamepad");
  for (const device of [pad("Joystick"), pad("Pro Controller", "", 4)]) {
    expect(browserPad({ getGamepads: () => [device] })).toContain("unsupported");
  }
});

test("simple Bluetooth reports translate the stick, pedals, face buttons, + and hat", () => {
  const report = new DataView(new ArrayBuffer(11));
  report.setUint16(0, 0x02cb, true); // +, ZR, ZL, X, A, B
  report.setUint8(2, 7); // up-left
  report.setUint16(3, 0x4000, true);
  const pad = switchReport(0x3f, report, "Pro Controller")!;
  expect(pad.axes[0]).toBe(-0.5);
  expect(pad.buttons.flatMap((b, i) => b.pressed ? [i] : [])).toEqual([0, 1, 3, 6, 7, 9, 12, 14]);
  const controls = new DriverControls();
  controls.controller(pad, DEFAULT_CONTROLS);
  expect(controls.drive).toBe(-1);
  expect(controls.brake).toBe(1);
  report.setUint16(0, 0, true);
  report.setUint8(2, 8);
  report.setUint16(3, 0x8000, true);
  const released = switchReport(0x3f, report, "Pro Controller")!;
  expect(released.buttons.some(b => b.pressed)).toBeFalse();
  expect(released.axes[0]).toBe(0);
});

test("full Bluetooth reports decode independent triggers and mask the packed stick", () => {
  const report = new DataView(new ArrayBuffer(48));
  report.setUint8(2, 0x86); // ZR, B and X
  report.setUint8(3, 2); // +
  report.setUint8(4, 5); // down-right
  report.setUint16(5, 0xfc00, true);
  for (const mode of [0x30, 0x31, 0x21]) {
    const pad = switchReport(mode, report, "Pro Controller")!;
    expect(pad.axes[0]).toBe(0.5);
    expect(pad.buttons.flatMap((b, i) => b.pressed ? [i] : [])).toEqual([0, 3, 7, 9, 13, 15]);
  }
  report.setUint8(2, 0);
  report.setUint8(4, 0x80);
  const pad = switchReport(0x30, report, "Pro Controller")!;
  expect(pad.buttons[6].value).toBe(1);
  expect(pad.buttons[7].value).toBe(0);
  expect(switchReport(0x30, new DataView(new ArrayBuffer(4)), "Pro Controller")).toBeNull();
  expect(switchReport(0x40, report, "Pro Controller")).toBeNull();
});
