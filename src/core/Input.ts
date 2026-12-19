import { Controller, type Pad } from "./Controller";

export interface ControlSettings {
  device: "keyboard" | "controller";
  throttleMs: number;
  brakeMs: number;
  deadzone: number;
}

export const DEFAULT_CONTROLS: ControlSettings = {
  device: "keyboard", throttleMs: 300, brakeMs: 600, deadzone: 10,
};

const STORAGE_KEY = "racers-go:controls:v1";
const KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyW", "KeyA", "KeyS", "KeyD", "KeyE"]);

function bounded(value: number, min: number, max: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function loadControls(): ControlSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return {
      device: raw.device === "controller" ? "controller" : "keyboard",
      throttleMs: bounded(raw.throttleMs, 100, 1000, DEFAULT_CONTROLS.throttleMs),
      brakeMs: bounded(raw.brakeMs, 100, 1000, DEFAULT_CONTROLS.brakeMs),
      deadzone: bounded(raw.deadzone, 0, 30, DEFAULT_CONTROLS.deadzone),
    };
  } catch {
    return { ...DEFAULT_CONTROLS };
  }
}

export function saveControls(settings: ControlSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The active selection still works when storage is disabled.
  }
}

/** Signed drive and steering, independent brake pressure. Positive steering turns left. */
export class DriverControls {
  drive = 0;
  steering = 0;
  brake = 0;
  drs = false;

  reset(): void {
    this.drive = this.steering = this.brake = 0;
    this.drs = false;
  }

  keyboard(keys: ReadonlySet<string>, settings: ControlSettings, dt: number, speed: number): void {
    this.drs = keys.has("KeyE");
    const forward = keys.has("KeyW") || keys.has("ArrowUp");
    const back = keys.has("KeyS") || keys.has("ArrowDown");
    const direction = Number(forward) - Number(back);
    const changingDirection = direction * speed < -0.001;
    const brake = keys.has("Space") || changingDirection;
    const accelerating = !changingDirection && direction !== 0 && !(back && brake);
    const previous = Math.sign(this.drive) === direction ? Math.abs(this.drive) : 0;
    this.drive = accelerating ? direction * Math.min(1, previous + dt * 1000 / settings.throttleMs) : 0;
    this.brake = brake ? Math.min(1, this.brake + dt * 1000 / settings.brakeMs) : 0;
    this.steering = Number(keys.has("KeyA") || keys.has("ArrowLeft"))
      - Number(keys.has("KeyD") || keys.has("ArrowRight"));
  }

  controller(pad: Pad | null, settings: ControlSettings): void {
    if (!pad) return this.reset();
    this.drs = pad.buttons[5]?.pressed ?? false;
    const x = bounded(pad.axes[0], -1, 1);
    const deadzone = settings.deadzone / 100;
    this.steering = Math.abs(x) <= deadzone ? 0 : -Math.sign(x) * (Math.abs(x) - deadzone) / (1 - deadzone);
    this.brake = bounded(pad.buttons[6]?.value, 0, 1);
    const throttle = bounded(pad.buttons[7]?.value, 0, 1);
    this.drive = pad.buttons[1]?.pressed ? -throttle : throttle;
  }
}

export class Input {
  readonly settings = loadControls();
  readonly controls = new DriverControls();
  readonly controller = new Controller();
  private readonly held = new Set<string>();
  active = false;

  constructor() {
    if (this.settings.device === "controller") this.controller.restore();
    globalThis.addEventListener("keydown", this.onKeyDown);
    globalThis.addEventListener("keyup", this.onKeyUp);
    globalThis.addEventListener("blur", this.clear);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || this.settings.device !== "keyboard" || !KEYS.has(event.code)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input[type=range]") && event.code.startsWith("Arrow")) return;
    if (target?.closest("input:not([type=range]), textarea, select, [contenteditable]")) return;
    if (event.code === "Space" && target?.closest("button")) return;
    event.preventDefault();
    if (!event.repeat) this.held.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.held.delete(event.code);
  };

  sample(dt: number, speed: number, pad: Pad | null): DriverControls {
    if (this.settings.device === "controller") this.controls.controller(pad, this.settings);
    else this.controls.keyboard(this.held, this.settings, dt, speed);
    return this.controls;
  }

  readonly clear = (): void => {
    this.held.clear();
    this.controls.reset();
  };

  dispose(): void {
    this.controller.dispose();
    globalThis.removeEventListener("keydown", this.onKeyDown);
    globalThis.removeEventListener("keyup", this.onKeyUp);
    globalThis.removeEventListener("blur", this.clear);
    this.clear();
  }
}
