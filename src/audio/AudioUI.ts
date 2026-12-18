import { getAudioEngine } from "./AudioEngine";
import type { AudioSettings } from "./AudioSettings";

const INTERACTIVE_SELECTOR = "input, textarea, select, [contenteditable], [role='slider']";

/**
 * Coordinates all mute toggle buttons, the global `M` shortcut, lazy gesture
 * unlocking, and polite screen-reader status announcements.
 */
export class AudioUI {
  private readonly audio = getAudioEngine();
  private readonly buttons: HTMLButtonElement[];
  private readonly liveRegion: HTMLElement | null;
  private readonly unsubscribe: () => void;
  private lastAnnouncedMuted: boolean | null = null;

  constructor() {
    this.buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-audio-toggle]"));
    this.liveRegion = document.querySelector<HTMLElement>("#audio-status");

    for (const button of this.buttons) {
      button.addEventListener("click", this.onToggleClick);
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
    // Keep HUD chip from stealing Space / arrow keys during a lap.
    if (button?.closest("#hud")) {
      button.blur();
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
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

    if (this.lastAnnouncedMuted !== null && this.lastAnnouncedMuted !== muted && this.liveRegion) {
      this.liveRegion.textContent = muted ? "Sound muted" : "Sound on";
    }
    this.lastAnnouncedMuted = muted;
  };

  dispose(): void {
    this.unsubscribe();
    for (const button of this.buttons) {
      button.removeEventListener("click", this.onToggleClick);
    }
    globalThis.removeEventListener("keydown", this.onKeyDown, true);
    globalThis.removeEventListener("pointerdown", this.onFirstGesture, true);
    globalThis.removeEventListener("keydown", this.onFirstGesture, true);
  }
}
