import { getAudioEngine } from "./AudioEngine";
import type { AudioSettings } from "./AudioSettings";

const INTERACTIVE_SELECTOR = "input, textarea, select, [contenteditable], [role='slider']";
type BusKey = "master" | "engine" | "sfx" | "ui";

const BUS_LABELS: Record<BusKey, string> = {
  master: "Master",
  engine: "Engine",
  sfx: "Effects",
  ui: "UI",
};

/**
 * Coordinates mute toggle buttons, pause-menu volume sliders, the global `M`
 * shortcut, Escape-closes-mixer handling, lazy gesture unlocking, and polite
 * screen-reader status announcements.
 */
export class AudioUI {
  private readonly audio = getAudioEngine();
  private readonly buttons: HTMLButtonElement[];
  private readonly sliders: HTMLInputElement[];
  private readonly panel: HTMLDetailsElement | null;
  private readonly summaryValue: HTMLElement | null;
  private readonly liveRegion: HTMLElement | null;
  private readonly unsubscribe: () => void;
  private lastAnnouncedMuted: boolean | null = null;
  private announceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-audio-toggle]"));
    this.sliders = Array.from(document.querySelectorAll<HTMLInputElement>("[data-audio-bus]"));
    this.panel = document.querySelector<HTMLDetailsElement>("#audio-panel");
    this.summaryValue = document.querySelector<HTMLElement>("[data-audio-summary]");
    this.liveRegion = document.querySelector<HTMLElement>("#audio-status");

    for (const button of this.buttons) {
      button.addEventListener("click", this.onToggleClick);
    }
    for (const slider of this.sliders) {
      slider.addEventListener("input", this.onSliderInput);
    }

    globalThis.addEventListener("keydown", this.onKeyDown, true);
    globalThis.addEventListener("pointerdown", this.onFirstGesture, { capture: true, passive: true });
    globalThis.addEventListener("keydown", this.onFirstGesture, { capture: true, passive: true });

    this.unsubscribe = this.audio.subscribe(this.sync);
  }

  private readonly onFirstGesture = (): void => {
    this.audio.unlock();
    globalThis.removeEventListener("pointerdown", this.onFirstGesture, true);
    globalThis.removeEventListener("keydown", this.onFirstGesture, true);
  };

  private readonly onToggleClick = (event: MouseEvent): void => {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    if (!muted) this.audio.uiSelect();
    const button = event.currentTarget as HTMLButtonElement | null;
    if (button?.closest("#hud")) {
      button.blur();
    }
  };

  private readonly onSliderInput = (event: Event): void => {
    const input = event.currentTarget as HTMLInputElement | null;
    const bus = input?.dataset.audioBus as BusKey | undefined;
    if (!input || !bus || !(bus in BUS_LABELS)) return;
    this.audio.unlock();
    const pct = Math.max(0, Math.min(100, Math.round(Number(input.value))));
    if (bus === "master" && pct > 0 && this.audio.isMuted) {
      this.audio.setMuted(false);
    }
    this.audio.setVolume(bus, pct / 100);
    this.announceDebounced(`${BUS_LABELS[bus]} ${pct} percent`);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;

    // Close an open pause-menu mixer on Escape without unpausing the stage.
    if (event.code === "Escape" && this.panel?.open) {
      const target = event.target as HTMLElement | null;
      if (target && this.panel.contains(target)) {
        event.preventDefault();
        event.stopPropagation();
        this.panel.open = false;
        this.panel.querySelector("summary")?.focus();
        return;
      }
    }

    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code !== "KeyM") return;
    const target = event.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    event.preventDefault();
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    if (!muted) this.audio.uiSelect();
  };

  private readonly sync = (settings: Readonly<AudioSettings>): void => {
    const muted = settings.muted;
    for (const button of this.buttons) {
      button.setAttribute("aria-pressed", String(muted));
      button.setAttribute("aria-label", muted ? "Unmute sound (M)" : "Mute sound (M)");
      button.title = muted ? "Sound muted (M)" : "Sound on (M)";
      button.classList.toggle("is-muted", muted);
      const label = button.querySelector<HTMLElement>("[data-audio-label]");
      if (label) {
        label.textContent = muted ? "Muted" : "On";
      }
    }

    for (const slider of this.sliders) {
      const bus = slider.dataset.audioBus as BusKey | undefined;
      if (!bus || !(bus in BUS_LABELS)) continue;
      const pct = Math.round(settings[bus] * 100);
      if (slider.value !== String(pct)) slider.value = String(pct);
      slider.setAttribute("aria-valuetext", `${pct} percent`);
      const output = slider.parentElement?.querySelector<HTMLOutputElement>("output");
      if (output) output.textContent = `${pct}%`;
    }

    if (this.summaryValue) {
      const masterPct = Math.round(settings.master * 100);
      this.summaryValue.textContent = muted ? "Muted" : `On · ${masterPct}%`;
    }

    if (this.lastAnnouncedMuted !== null && this.lastAnnouncedMuted !== muted && this.liveRegion) {
      this.liveRegion.textContent = muted ? "Sound muted" : "Sound on";
    }
    this.lastAnnouncedMuted = muted;
  };

  private announceDebounced(message: string): void {
    if (!this.liveRegion) return;
    if (this.announceTimer !== null) globalThis.clearTimeout(this.announceTimer);
    this.announceTimer = globalThis.setTimeout(() => {
      this.announceTimer = null;
      if (this.liveRegion) this.liveRegion.textContent = message;
    }, 350);
  }

  dispose(): void {
    if (this.announceTimer !== null) {
      globalThis.clearTimeout(this.announceTimer);
      this.announceTimer = null;
    }
    this.unsubscribe();
    for (const button of this.buttons) {
      button.removeEventListener("click", this.onToggleClick);
    }
    for (const slider of this.sliders) {
      slider.removeEventListener("input", this.onSliderInput);
    }
    globalThis.removeEventListener("keydown", this.onKeyDown, true);
    globalThis.removeEventListener("pointerdown", this.onFirstGesture, true);
    globalThis.removeEventListener("keydown", this.onFirstGesture, true);
  }
}
