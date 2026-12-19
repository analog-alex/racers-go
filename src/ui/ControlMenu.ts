import { isSwitchPro } from "../core/Controller";
import { AID_KEYS, AID_LEVELS, type AidKey, type AidLevel } from "../core/DrivingAids";
import { DRIVING_PRESETS, drivingPreset, brakePressure, DEFAULT_CONTROLS, saveControls, type Input } from "../core/Input";

type Slider = "throttleMs" | "brakeMs" | "releaseMs" | "deadzone";
const AID_COPY: Record<AidKey, [string, string]> = {
  abs: ["Anti-lock brakes", "ABS eases brake pressure on individual wheels as they begin to lock."],
  corneringBrake: ["Cornering brake", "Eases brake pressure as you turn in, leaving more grip for steering."],
  tractionControl: ["Traction control", "TC cuts engine torque when either rear tire spins, then feeds power back in."],
  steeringAssist: ["Steering assist", "Softens key presses and limits large steering inputs at speed."],
  stabilityControl: ["Stability control", "ESC trims power and brakes the outside front wheel when the rear slides out."],
};

export class ControlMenu {
  readonly dialog = document.querySelector<HTMLDialogElement>("#control-settings")!;
  private readonly devices = this.dialog.querySelectorAll<HTMLButtonElement>("[data-device]");
  private readonly pages = this.dialog.querySelectorAll<HTMLButtonElement>(".settings-pages button");
  private readonly choices: NodeListOf<HTMLButtonElement>;
  private readonly help = this.dialog.querySelector<HTMLElement>("#aid-help")!;
  private readonly sliders = this.dialog.querySelectorAll<HTMLInputElement>("[data-setting]");
  private readonly labels = Array.from(document.querySelectorAll<HTMLElement>("[data-pad]"),
    element => ({ element, keyboard: element.textContent }));
  private readonly monitor = this.dialog.querySelector<HTMLElement>(".input-monitor")!;
  private readonly meters = Array.from(this.monitor.querySelectorAll("div"), row => ({
    bar: row.querySelector("b")!, value: row.querySelector("output")!,
  }));
  private readonly status = this.dialog.querySelector<HTMLElement>("#pad-status")!;
  private readonly connectSwitch = this.dialog.querySelector<HTMLButtonElement>("#connect-switch")!;
  private switchLayout = false;
  private animation = 0;
  private lastTime = 0;
  private previousButton = -1;
  private hadPad = false;

  constructor(private readonly input: Input) {
    this.dialog.querySelector("#aid-levels")!.innerHTML = AID_KEYS.map(key => `
      <div class="aid-row">
        <span id="label-${key}">${AID_COPY[key][0]}</span>
        <div class="aid-picker" role="group" aria-labelledby="label-${key}">
          ${AID_LEVELS.map(level =>
            `<button type="button" data-aid="${key}" data-level="${level}">${level}</button>`).join("")}
        </div>
      </div>`).join("");
    this.choices = this.dialog.querySelectorAll<HTMLButtonElement>(".aid-picker button");
    this.help.textContent = "Choose a preset or adjust each aid. Higher levels give more help.";
    document.querySelectorAll("[data-open-controls]").forEach(button => {
      button.addEventListener("click", () => this.open());
    });
    this.dialog.addEventListener("close", () => {
      this.input.active = false;
      this.input.clear();
    });
    this.connectSwitch.addEventListener("click", async () => {
      const controller = this.input.controller;
      if (controller.selected) controller.disconnect();
      else await controller.connect();
      if (this.dialog.open) this.monitor.focus({ preventScroll: true });
    });
    this.devices.forEach(button => button.addEventListener("click", () => {
      this.input.settings.device = button.dataset.device === "controller" ? "controller" : "keyboard";
      this.apply();
      this.monitor.focus({ preventScroll: true });
    }));
    this.pages.forEach(button => button.addEventListener("click", event => {
      this.showPage(button);
      if (event.detail) this.monitor.focus({ preventScroll: true });
    }));
    this.choices.forEach(button => {
      const { preset, aid, level, curve } = button.dataset;
      const explain = () => {
        if (aid) this.help.textContent = AID_COPY[aid as AidKey][1];
        if (preset) this.help.textContent = "Presets set all five aids and the keyboard brake response.";
        if (curve) this.help.textContent = "Progressive builds pressure faster on short taps. Linear builds evenly.";
      };
      button.addEventListener("focus", explain);
      button.addEventListener("pointerenter", explain);
      button.addEventListener("click", event => {
        explain();
        const settings = this.input.settings;
        if (preset) Object.assign(settings, DRIVING_PRESETS[preset as keyof typeof DRIVING_PRESETS]);
        if (aid) settings[aid as AidKey] = level as AidLevel;
        if (curve) settings.brakeCurve = curve as typeof settings.brakeCurve;
        this.input.clear();
        saveControls(settings);
        this.sync();
        if (event.detail) this.monitor.focus({ preventScroll: true });
      });
    });
    this.sliders.forEach(slider => slider.addEventListener("input", () => {
      const field = slider.dataset.setting as Slider;
      this.input.settings[field] = slider.valueAsNumber;
      this.showValue(slider);
      this.syncAids();
      saveControls(this.input.settings);
    }));
    this.dialog.querySelector("#reset-controls")!.addEventListener("click", () => {
      Object.assign(this.input.settings, DEFAULT_CONTROLS);
      this.apply();
    });
    this.sync();
    this.animation = requestAnimationFrame(this.pollMenu);
  }

  dispose(): void {
    cancelAnimationFrame(this.animation);
  }

  open(): void {
    if (this.dialog.open) return;
    this.input.clear();
    this.input.active = true;
    this.showPage(this.pages[0]);
    this.dialog.showModal();
    this.lastTime = performance.now();
    cancelAnimationFrame(this.animation);
    this.pollMenu(this.lastTime);
  }

  private showPage(button: HTMLButtonElement): void {
    for (const page of this.pages) {
      page.setAttribute("aria-pressed", String(page === button));
      document.getElementById(page.getAttribute("aria-controls")!)!.hidden = page !== button;
    }
  }

  private apply(): void {
    this.input.clear();
    if (this.input.settings.device === "keyboard") this.input.controller.disconnect();
    saveControls(this.input.settings);
    this.sync();
  }

  private sync(): void {
    const { device } = this.input.settings;
    const controller = device === "controller";
    this.devices.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.device === device)));
    document.querySelector<HTMLElement>("#keyboard-options")!.hidden = controller;
    document.querySelector<HTMLElement>("#controller-options")!.hidden = !controller;
    document.querySelector<HTMLElement>("#keyboard-brakes")!.hidden = controller;
    document.querySelector<HTMLElement>("#analog-help")!.hidden = !controller;
    this.syncAids();
    this.sliders.forEach(slider => {
      const field = slider.dataset.setting as Slider;
      slider.value = String(this.input.settings[field]);
      this.showValue(slider);
    });
    document.querySelectorAll("[data-device-label]").forEach(label => {
      label.textContent = controller ? "Controller" : "Keyboard";
    });
    this.updateLabels(controller, false);
  }

  private syncAids(): void {
    const settings = this.input.settings;
    const preset = drivingPreset(settings);
    for (const button of this.choices) {
      const d = button.dataset;
      const selected = d.aid ? settings[d.aid as AidKey] === d.level
        : d.preset === preset || d.curve === settings.brakeCurve;
      button.setAttribute("aria-pressed", String(selected));
    }
    this.dialog.querySelector("#preset-name")!.textContent = preset === "custom" ? "Custom" : "";
    const { brakeMs, releaseMs, brakeCurve } = settings;
    const point = (ms: number, t: number) =>
      `${5 + 110 * ms / (brakeMs + releaseMs)},${75 - 70 * brakePressure(t, brakeCurve)}`;
    const travel = [0, 0.2, 0.4, 0.7, 1];
    const points = travel.map(t => point(t * brakeMs, t));
    for (const t of travel.reverse()) points.push(point(brakeMs + (1 - t) * releaseMs, t));
    this.dialog.querySelector("#pressure-curve")!.setAttribute("points", points.join(" "));
  }

  private updateLabels(controller: boolean, switchLayout: boolean): void {
    this.switchLayout = switchLayout;
    for (const { element, keyboard } of this.labels) {
      const label = switchLayout ? element.dataset.switch ?? element.dataset.pad : element.dataset.pad;
      element.textContent = controller ? label! : keyboard;
    }
  }

  private showValue(slider: HTMLInputElement): void {
    const value = slider.value + (slider.dataset.setting === "deadzone" ? "%" : " ms");
    slider.nextElementSibling!.textContent = value;
    slider.setAttribute("aria-valuetext", value);
  }

  private readonly pollMenu = (time: number): void => {
    const controller = this.input.settings.device === "controller";
    if (!this.dialog.open && !controller) return;
    this.animation = requestAnimationFrame(this.pollMenu);
    if (!this.dialog.open && this.input.active) return; // Game owns the pad during a lap.
    const source = this.input.controller;
    const result = source.read();
    const pad = typeof result === "string" ? null : result;
    const switchLayout = controller && (source.selected || (!!pad && isSwitchPro(pad.id)));
    if (this.switchLayout !== switchLayout) this.updateLabels(controller, switchLayout);
    const button = pad ? pad.buttons.findIndex((b, i) => b.pressed && (i === 0 || i === 3 || (i >= 12 && i <= 15))) : -1;
    // A button press may expose the pad to the browser for the first time.
    // Don't let the connection gesture dismiss the live test panel.
    const pressed = button !== -1 && button !== this.previousButton && (this.hadPad || !this.dialog.open);
    this.previousButton = button;
    this.hadPad = !!pad;
    if (pressed) this.navigate(button);
    if (!this.dialog.open) return;
    if (controller) {
      this.connectSwitch.hidden = !source.canConnect || (!!pad && !switchLayout);
      this.connectSwitch.disabled = source.connecting;
      const action = source.selected ? "Disconnect Switch Pro" : "Connect Switch Pro";
      if (this.connectSwitch.textContent !== action) this.connectSwitch.textContent = action;
      const message = typeof result === "string" ? result : "Connected · " + result.id;
      if (this.status.textContent !== message) this.status.textContent = message;
      this.status.classList.toggle("connected", !!pad);
    }
    const { drive, brake, steering } = this.input.sample(Math.min(0.05, (time - this.lastTime) / 1000), 0, pad);
    this.lastTime = time;
    this.meter(0, Math.abs(drive));
    this.meter(1, brake);
    this.meter(2, -steering);
  };

  private navigate(button: number): void {
    const screen = this.dialog.open ? this.dialog : document.querySelector<HTMLElement>(".screen.visible:not(.leaving)");
    if (!screen) return;
    if (button === 3) {
      screen.querySelector<HTMLButtonElement>("#camera-button")?.click();
      return;
    }
    const items = Array.from(screen.querySelectorAll<HTMLElement>("button:enabled, summary, input[type=range]"))
      .filter(el => el.getClientRects().length > 0);
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const primary = screen.querySelector<HTMLElement>("#main-start-button, #start-button, .circuit-card, .car-card, .primary-button");
    if (button === 0) {
      (items[current] ?? primary ?? items[0]).click();
      return;
    }
    const target = items[current];
    const direction = button === 12 || button === 14 ? -1 : 1;
    if (target instanceof HTMLInputElement && button >= 14) {
      if (direction > 0) target.stepUp();
      else target.stepDown();
      target.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const next = current < 0 ? primary ?? items[0] : items[(current + direction + items.length) % items.length];
    next.focus();
    next.classList.add("pad-focus");
    next.addEventListener("blur", () => next.classList.remove("pad-focus"), { once: true });
  }

  private meter(i: number, amount: number): void {
    const { bar, value } = this.meters[i];
    const percent = Math.round(Math.abs(amount) * 100);
    const side = i === 2 && percent ? (amount < 0 ? "L " : "R ") : "";
    const text = side + percent + "%";
    if (value.value === text) return;
    value.value = text;
    bar.style.width = (i === 2 ? percent / 2 : percent) + "%";
    if (i === 2) bar.style.left = (amount < 0 ? 50 - percent / 2 : 50) + "%";
  }
}
