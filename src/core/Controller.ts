/** The subset of a standard gamepad used by the menus and driving controls. */
export interface Pad {
  id: string;
  axes: readonly number[];
  buttons: readonly Pick<GamepadButton, "pressed" | "value">[];
}

export function isSwitchPro(id: string): boolean {
  return /\b(?:switch pro|pro controller)\b|\b0?57e\b.*\b2009\b/i.test(id);
}

export function browserPad(browser: Pick<Navigator, "getGamepads"> = navigator): Pad | string {
  if (!browser.getGamepads) {
    return globalThis.isSecureContext === false
      ? "Open the game over HTTPS or on localhost to use a controller."
      : "This browser doesn’t offer gamepad access.";
  }

  let fallback: Gamepad | undefined;
  let unsupported: Gamepad | undefined;
  try {
    for (const pad of browser.getGamepads()) {
      if (!pad?.connected) continue;
      if (pad.mapping === "standard") return pad;
      // Some browsers expose the Switch button layout without a mapping tag.
      if (!pad.mapping && (isSwitchPro(pad.id) || /8bitdo/i.test(pad.id))
        && pad.axes.length && pad.buttons.length >= 10) {
        fallback ??= pad;
      } else {
        unsupported ??= pad;
      }
    }
  } catch {
    return "Gamepad access is blocked. Open the game in its own tab and check site permissions.";
  }
  if (fallback) return fallback;
  if (unsupported) return `Detected ${unsupported.id || "controller"} with an unsupported button layout.`;
  return "No gamepad reported. Focus the game and press a controller button.";
}

// WebHID is optional and isn't in this project's TypeScript DOM library.
interface SwitchDevice extends EventTarget {
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  open(): Promise<void>;
  close(): Promise<void>;
}
interface Hid extends EventTarget {
  getDevices(): Promise<SwitchDevice[]>;
  requestDevice(options: { filters: { vendorId: number; productId: number }[] }): Promise<SwitchDevice[]>;
}

const SWITCH_PRO = { vendorId: 0x057e, productId: 0x2009 };
const SESSION_KEY = "racers-go:switch-pro";

/** Decode the Bluetooth Pro Controller reports, with the report ID removed by WebHID. */
export function switchReport(reportId: number, data: DataView, id: string): Pad | null {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  const set = (index: number, mask: number) => {
    if (mask) buttons[index] = { pressed: true, value: 1 };
  };
  let x: number;
  if (reportId === 0x3f && data.byteLength >= 11) {
    // Simple HID mode. The D-pad is a hat with eight directions and 8 for neutral.
    const bits = data.getUint16(0, true);
    for (let i = 0; i < 12; i++) set(i, bits & (1 << i));
    const hat = data.getUint8(2) & 15;
    if (hat < 8) {
      set(12, Number(hat === 7 || hat <= 1));
      set(13, Number(hat >= 3 && hat <= 5));
      set(14, Number(hat >= 5));
      set(15, Number(hat >= 1 && hat <= 3));
    }
    x = (data.getUint16(3, true) - 32768) / 32768;
  } else if ((reportId === 0x30 || reportId === 0x31 || reportId === 0x21) && data.byteLength >= 11) {
    // Full reports pack both sticks into 12-bit fields and split the buttons by side.
    const right = data.getUint8(2), shared = data.getUint8(3), left = data.getUint8(4);
    set(0, right & 4); set(1, right & 8); // B, A
    set(2, right & 1); // Y
    set(3, right & 2); // X
    set(4, left & 64); // L
    set(5, right & 64); // R
    set(6, left & 128); set(7, right & 128); // ZL, ZR
    set(9, shared & 2); // +
    set(12, left & 2); set(13, left & 1); set(14, left & 8); set(15, left & 4);
    x = ((data.getUint16(5, true) & 0xfff) - 2048) / 2048;
  } else {
    return null;
  }
  return { id, axes: [x], buttons };
}

/** A read-only, user-selected fallback for Switch pads missing from the Gamepad API. */
export class Controller {
  private readonly hid = (navigator as Navigator & { hid?: Hid }).hid;
  private device?: SwitchDevice;
  private direct: Pad | null = null;
  private error = "";
  private generation = 0;
  connecting = false;

  get canConnect(): boolean { return !!this.hid; }
  get selected(): boolean { return !!this.device; }

  read(): Pad | string {
    if (this.device) return this.direct ?? "Waiting for Switch input. Move the left stick or press a button.";
    const pad = browserPad();
    return typeof pad === "string" && this.error ? this.error : pad;
  }

  current(): Pad | null {
    const pad = this.read();
    return typeof pad === "string" ? null : pad;
  }

  restore(): void {
    try {
      if (sessionStorage.getItem(SESSION_KEY)) void this.connect(true);
    } catch {
      // Private browsing may disable storage.
    }
  }

  async connect(restore = false): Promise<void> {
    if (!this.hid || this.connecting || this.device) return;
    const generation = ++this.generation;
    this.connecting = true;
    this.error = "";
    try {
      const devices = restore
        ? (await this.hid.getDevices()).filter(d => d.vendorId === SWITCH_PRO.vendorId && d.productId === SWITCH_PRO.productId)
        : await this.hid.requestDevice({ filters: [SWITCH_PRO] });
      // Leave selection to the player when multiple approved pads match.
      const device = devices.length === 1 ? devices[0] : undefined;
      if (!device || generation !== this.generation) return;
      await device.open();
      if (generation !== this.generation) {
        await device.close();
        return;
      }
      this.device = device;
      device.addEventListener("inputreport", this.onReport);
      this.hid.addEventListener("disconnect", this.onDisconnect);
      try { sessionStorage.setItem(SESSION_KEY, "1"); } catch { /* Optional across restarts. */ }
    } catch {
      if (generation === this.generation) this.error = "Couldn’t open the Pro Controller. Check Bluetooth and site permissions, then try again.";
    } finally {
      this.connecting = false;
    }
  }

  private readonly onReport = (event: Event): void => {
    const { reportId, data } = event as Event & { reportId: number; data: DataView };
    const pad = switchReport(reportId, data, this.device!.productName || "Pro Controller");
    if (pad) this.direct = pad;
  };

  private readonly onDisconnect = (event: Event): void => {
    if ((event as Event & { device: SwitchDevice }).device === this.device) this.disconnect();
  };

  disconnect(): void {
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Storage unavailable. */ }
    this.dispose();
  }

  dispose(): void {
    this.generation++;
    this.error = "";
    this.direct = null;
    this.hid?.removeEventListener("disconnect", this.onDisconnect);
    this.device?.removeEventListener("inputreport", this.onReport);
    void this.device?.close().catch(() => {});
    this.device = undefined;
  }
}
