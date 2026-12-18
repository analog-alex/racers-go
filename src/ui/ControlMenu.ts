import { connectedPad, DEFAULT_CONTROLS, saveControls, type Input } from "../core/Input";

export class ControlMenu {
  readonly dialog = document.querySelector<HTMLDialogElement>("#control-settings")!;
  private readonly devices = this.dialog.querySelectorAll<HTMLButtonElement>("[data-device]");
  private readonly sliders = this.dialog.querySelectorAll<HTMLInputElement>("[data-setting]");
  private readonly labels = Array.from(document.querySelectorAll<HTMLElement>("[data-pad]"),
    element => ({ element, keyboard: element.textContent }));
  private readonly monitor = this.dialog.querySelector<HTMLElement>(".input-monitor")!;
  private readonly meters = Array.from(this.monitor.querySelectorAll("div"), row => ({
    bar: row.querySelector("b")!, value: row.querySelector("output")!,
  }));
  private readonly status = this.dialog.querySelector<HTMLElement>("#pad-status")!;
  private animation = 0;
  private lastTime = 0;
  private previousButton = -1;
  private hadPad = false;

  constructor(private readonly input: Input) {
    document.querySelectorAll("[data-open-controls]").forEach(button => {
      button.addEventListener("click", () => this.open());
    });
    this.dialog.addEventListener("close", () => {
      this.input.active = false;
      this.input.clear();
    });
    this.devices.forEach(button => button.addEventListener("click", () => {
      this.input.settings.device = button.dataset.device === "controller" ? "controller" : "keyboard";
      this.apply();
      this.monitor.focus({ preventScroll: true });
    }));
    this.sliders.forEach(slider => slider.addEventListener("input", () => {
      const field = slider.dataset.setting as "throttleMs" | "brakeMs" | "deadzone";
      this.input.settings[field] = slider.valueAsNumber;
      this.showValue(slider);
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
    this.dialog.showModal();
    this.lastTime = performance.now();
    cancelAnimationFrame(this.animation);
    this.pollMenu(this.lastTime);
  }

  private apply(): void {
    this.input.clear();
    saveControls(this.input.settings);
    this.sync();
  }

  private sync(): void {
    const { device } = this.input.settings;
    const controller = device === "controller";
    this.devices.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.device === device)));
    document.querySelector<HTMLElement>("#keyboard-options")!.hidden = controller;
    document.querySelector<HTMLElement>("#controller-options")!.hidden = !controller;
    this.sliders.forEach(slider => {
      const field = slider.dataset.setting as "throttleMs" | "brakeMs" | "deadzone";
      slider.value = String(this.input.settings[field]);
      this.showValue(slider);
    });
    document.querySelectorAll("[data-device-label]").forEach(label => {
      label.textContent = controller ? "Controller" : "Keyboard";
    });
    for (const { element, keyboard } of this.labels) {
      element.textContent = controller ? element.dataset.pad! : keyboard;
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
    const pad = connectedPad();
    const button = pad ? pad.buttons.findIndex((b, i) => b.pressed && (i === 0 || i === 3 || (i >= 12 && i <= 15))) : -1;
    // A button press may expose the pad to the browser for the first time.
    // Don't let the connection gesture dismiss the live test panel.
    const pressed = button !== -1 && button !== this.previousButton && (this.hadPad || !this.dialog.open);
    this.previousButton = button;
    this.hadPad = !!pad;
    if (pressed) this.navigate(button);
    if (!this.dialog.open) return;
    if (controller) {
      const message = pad ? "Connected · " + pad.id : "Connect a standard controller and press a button, or choose Keyboard.";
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
