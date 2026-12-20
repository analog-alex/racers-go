import { Controller, type Pad } from "./Controller";
import { AID_KEYS, AID_LEVELS, NO_AIDS, type DrivingAids } from "./DrivingAids";

interface DrivingSettings extends DrivingAids {
  brakeMs: number;
  releaseMs: number;
  brakeCurve: "linear" | "progressive";
}

export const DRIVING_PRESETS = {
  simulation: {
    brakeMs: 600, releaseMs: 0, brakeCurve: "linear", ...NO_AIDS,
  },
  sport: {
    brakeMs: 300, releaseMs: 75, brakeCurve: "progressive", abs: "low", corneringBrake: "off",
    tractionControl: "low", steeringAssist: "off", stabilityControl: "off",
  },
  balanced: {
    brakeMs: 350, releaseMs: 150, brakeCurve: "progressive", abs: "medium", corneringBrake: "low",
    tractionControl: "medium", steeringAssist: "low", stabilityControl: "off",
  },
  beginner: {
    brakeMs: 500, releaseMs: 200, brakeCurve: "progressive", abs: "high", corneringBrake: "high",
    tractionControl: "high", steeringAssist: "medium", stabilityControl: "medium",
  },
} as const satisfies Record<string, DrivingSettings>;

export function drivingPreset(settings: DrivingSettings): string {
  return Object.entries(DRIVING_PRESETS).find(([, p]) =>
    AID_KEYS.every(key => p[key] === settings[key]) && p.brakeCurve === settings.brakeCurve &&
    p.brakeMs === settings.brakeMs && p.releaseMs === settings.releaseMs)?.[0] ?? "custom";
}

export interface ControlSettings extends DrivingSettings {
  device: "keyboard" | "controller";
  throttleMs: number;
  deadzone: number;
}

export const DEFAULT_CONTROLS: ControlSettings = {
  device: "keyboard", throttleMs: 300, deadzone: 10, ...DRIVING_PRESETS.balanced,
};

const STORAGE_KEY = "racers-go:controls:v1";
const KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ShiftLeft", "ShiftRight"]);

function bounded(value: number, min: number, max: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function parseControls(raw: Partial<ControlSettings>): ControlSettings {
  const { throttleMs, brakeMs, releaseMs, deadzone } = DEFAULT_CONTROLS;
  const settings: ControlSettings = {
    ...DEFAULT_CONTROLS,
    device: raw.device === "controller" ? "controller" : "keyboard",
    throttleMs: bounded(raw.throttleMs ?? throttleMs, 100, 1000, throttleMs),
    brakeMs: bounded(raw.brakeMs ?? brakeMs, 100, 1000, brakeMs),
    releaseMs: bounded(raw.releaseMs ?? releaseMs, 0, 300, releaseMs),
    brakeCurve: raw.brakeCurve === "linear" ? "linear" : "progressive",
    deadzone: bounded(raw.deadzone ?? deadzone, 0, 30, deadzone),
  };
  // Carry phase-one presets forward. A custom setup keeps its original
  // brake response and gets no additional intervention until opted in.
  const previous = Object.values(DRIVING_PRESETS).find(p => p.abs === raw.abs &&
    p.brakeMs === settings.brakeMs && p.releaseMs === settings.releaseMs && p.brakeCurve === settings.brakeCurve);
  for (const key of AID_KEYS) {
    const level = raw[key];
    if (level && AID_LEVELS.includes(level)) settings[key] = level;
    else if (raw.abs && key !== "abs") settings[key] = previous?.[key] ?? "off";
  }
  return settings;
}

export function loadControls(): ControlSettings {
  try {
    return parseControls(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));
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

// At 20%, 40% and 70% travel, request 40%, 70% and 90% pressure.
export function brakePressure(t: number, curve: DrivingSettings["brakeCurve"]): number {
  return curve === "linear" ? t
    : Math.min(2 * t, 0.4 + (t - 0.2) * 1.5, 0.7 + (t - 0.4) * 2 / 3, 0.9 + (t - 0.7) / 3);
}

// Positive yaw turns left around the car's up axis.
function lookYaw(left: boolean, right: boolean): number {
  if (left && right) return Math.PI;
  return (Number(left) - Number(right)) * Math.PI / 2;
}

/** Signed drive and steering, independent brake pressure. Positive steering turns left. */
export class DriverControls {
  private brakeTravel = 0;
  drive = 0;
  steering = 0;
  brake = 0;
  drs = false;
  lookYaw = 0;

  reset(): void {
    this.drive = this.steering = this.brake = this.brakeTravel = 0;
    this.drs = false;
    this.lookYaw = 0;
  }

  keyboard(keys: ReadonlySet<string>, settings: ControlSettings, dt: number, speed: number): void {
    this.lookYaw = lookYaw(keys.has("KeyQ"), keys.has("KeyE"));
    this.drs = keys.has("ShiftLeft") || keys.has("ShiftRight");
    const forward = keys.has("KeyW") || keys.has("ArrowUp");
    const back = keys.has("KeyS") || keys.has("ArrowDown");
    const direction = Number(forward) - Number(back);
    const changingDirection = direction * speed < -0.001;
    const brake = keys.has("Space") || changingDirection;
    const accelerating = !changingDirection && direction !== 0 && !(back && brake);
    const previous = Math.sign(this.drive) === direction ? Math.abs(this.drive) : 0;
    this.drive = accelerating ? direction * Math.min(1, previous + dt * 1000 / settings.throttleMs) : 0;
    // Keep pedal travel continuous through repeated taps. Release completely
    // at a direction change so residual pressure cannot block reverse.
    if (brake) this.brakeTravel = Math.min(1, this.brakeTravel + dt * 1000 / settings.brakeMs);
    else if (!settings.releaseMs || (direction && Math.abs(speed) <= 0.001)) this.brakeTravel = 0;
    else this.brakeTravel = Math.max(0, this.brakeTravel - dt * 1000 / settings.releaseMs);
    this.brake = brakePressure(this.brakeTravel, settings.brakeCurve);
    this.steering = Number(keys.has("KeyA") || keys.has("ArrowLeft"))
      - Number(keys.has("KeyD") || keys.has("ArrowRight"));
  }

  controller(pad: Pad | null, settings: ControlSettings): void {
    if (!pad) return this.reset();
    this.lookYaw = lookYaw(!!pad.buttons[4]?.pressed, !!pad.buttons[5]?.pressed);
    this.drs = pad.buttons[2]?.pressed ?? false;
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
