import type { CarId } from "../core/Cars";
import { loadAudioSettings, saveAudioSettings, type AudioSettings } from "./AudioSettings";
import type { DrivetrainFrame } from "./Drivetrain";
import { EngineVoice } from "./EngineVoice";
import { EventVoice } from "./EventVoice";
import { AudioLifecycle } from "./lifecycle";
import { clamp, ENGINE_SPECS } from "./params";

type SettingsListener = (settings: Readonly<AudioSettings>) => void;

/**
 * Module-level singleton Web Audio engine.
 *
 * Keeps a single AudioContext alive across stage reloads/transitions, unlocks
 * lazily on the first user gesture (Safari/iOS safe), enforces anti-clipping
 * dynamics compression, and suspends automatically when paused or backgrounded.
 */
export class AudioEngine {
  private readonly lifecycle = new AudioLifecycle();
  private readonly listeners = new Set<SettingsListener>();
  private settings: AudioSettings = loadAudioSettings();

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterDuck: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private pauseFilter: BiquadFilterNode | null = null;
  private engineVoice: EngineVoice | null = null;
  private eventVoice: EventVoice | null = null;

  private activeCarId: CarId | null = null;
  private activeOnboard = false;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private unlockedOnce = false;
  private visibilityBound = false;

  get currentSettings(): Readonly<AudioSettings> {
    return this.settings;
  }

  get isMuted(): boolean {
    return this.settings.muted;
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    listener(this.settings);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.settings);
    }
  }

  /**
   * Must be called synchronously inside a real user gesture (click / keydown /
   * pointerdown) so Chrome, Firefox, and Safari unlock the AudioContext.
   */
  unlock(): void {
    if (this.lifecycle.current === "disposed") return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const state = ctx.state as string;
    if (state === "suspended" || state === "interrupted") {
      void ctx.resume().catch(() => {});
    }

    if (!this.unlockedOnce) {
      this.unlockedOnce = true;
      // Play a 1-frame silent buffer to reliably unlock iOS Safari audio.
      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
        src.onended = () => src.disconnect();
      } catch {
        // Ignore if context is unavailable.
      }
      // Gentle first-run ramp so sound never startles on first click.
      if (this.masterGain) {
        const now = ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(0.0001, now);
        const target = this.settings.muted ? 0 : this.settings.master;
        this.masterGain.gain.setTargetAtTime(target, now, 0.22);
      }
    }

    // If a race was attached before the gesture, spin up its voice now.
    if (this.activeCarId && !this.engineVoice && this.lifecycle.current === "running") {
      this.buildEngineVoice(this.activeCarId, this.activeOnboard);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.settings.muted);
    return this.settings.muted;
  }

  setMuted(muted: boolean): void {
    if (this.settings.muted === muted) return;
    this.settings = { ...this.settings, muted };
    saveAudioSettings(this.settings);
    this.applyBusVolumes(0.025);
    this.notify();
  }

  setVolume(bus: "master" | "engine" | "sfx" | "ui", value: number): void {
    const next = clamp(value, 0, 1);
    if (this.settings[bus] === next) return;
    this.settings = { ...this.settings, [bus]: next };
    saveAudioSettings(this.settings);
    this.applyBusVolumes(0.03);
    this.notify();
  }

  attachRace(carId: CarId, onboard: boolean): void {
    this.clearSuspendTimer();
    this.activeCarId = carId;
    this.activeOnboard = onboard;
    this.lifecycle.attach();

    if (!this.ctx) return;
    const state = this.ctx.state as string;
    if (state === "suspended" || state === "interrupted") {
      void this.ctx.resume().catch(() => {});
    }

    this.buildEngineVoice(carId, onboard);
    this.applyDuck(1, 0.08);
    if (this.pauseFilter) {
      this.pauseFilter.frequency.setTargetAtTime(20000, this.ctx.currentTime, 0.05);
    }
  }

  detachRace(): void {
    this.clearSuspendTimer();
    this.activeCarId = null;
    this.lifecycle.detach();
    this.disposeEngineVoice();
  }

  update(frame: DrivetrainFrame, absSpeed: number, braking: boolean, dt: number): void {
    if (!this.ctx || !this.engineVoice) return;
    if (!this.lifecycle.isAudible) return;
    this.engineVoice.update(frame, absSpeed, braking, dt);
  }

  setOnboard(onboard: boolean, cue = false): void {
    this.activeOnboard = onboard;
    this.engineVoice?.setOnboard(onboard);
    if (cue && this.eventVoice && !this.settings.muted) {
      this.eventVoice.camera(onboard);
    }
  }

  setPaused(paused: boolean): void {
    const prev = this.lifecycle.isPaused;
    this.lifecycle.setPaused(paused);
    if (!this.ctx) return;

    if (paused !== prev && this.eventVoice && !this.settings.muted) {
      this.eventVoice.pause(paused);
    }

    const now = this.ctx.currentTime;
    if (paused) {
      this.applyEngineDuck(0.0001, 0.06);
      this.pauseFilter?.frequency.setTargetAtTime(600, now, 0.04);
      this.scheduleSuspend(1200);
    } else {
      this.clearSuspendTimer();
      const state = this.ctx.state as string;
      if (state === "suspended" || state === "interrupted") {
        void this.ctx.resume().catch(() => {});
      }
      this.pauseFilter?.frequency.setTargetAtTime(20000, now, 0.05);
      this.applyEngineDuck(this.settings.engine, 0.08);
    }
  }

  /** Fade continuous engine down cleanly on race finish or failure while letting stingers ring. */
  hush(): void {
    this.clearSuspendTimer();
    this.lifecycle.hush();
    if (!this.ctx) return;
    this.applyEngineDuck(0.0001, 0.12);
    const voiceToStop = this.engineVoice;
    this.engineVoice = null;
    if (voiceToStop) {
      globalThis.setTimeout(() => voiceToStop.dispose(), 450);
    }
  }

  // Event cue dispatchers
  startLight(index: number): void {
    this.eventVoice?.startLight(index);
  }

  lightsOut(): void {
    this.eventVoice?.lightsOut();
  }

  launch(): void {
    this.eventVoice?.launch();
  }

  split(checkpoint: number): void {
    this.eventVoice?.split(checkpoint);
  }

  sector(): void {
    this.eventVoice?.sector();
  }

  finish(isBest: boolean, isFirstRun: boolean): void {
    this.eventVoice?.finish(isBest, isFirstRun);
  }

  offCoursePulse(urgency: number): void {
    this.eventVoice?.offCoursePulse(urgency);
  }

  offCourseClear(): void {
    this.eventVoice?.offCourseClear();
  }

  fail(): void {
    this.eventVoice?.fail();
  }

  uiSelect(): void {
    this.eventVoice?.uiSelect();
  }

  shutdown(): void {
    this.clearSuspendTimer();
    this.lifecycle.dispose();
    this.disposeEngineVoice();
    if (this.visibilityBound) {
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
      this.visibilityBound = false;
    }
    if (this.ctx) {
      const closing = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.masterDuck = null;
      this.engineBus = null;
      this.sfxBus = null;
      this.uiBus = null;
      this.pauseFilter = null;
      this.eventVoice = null;
      void closing.close().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      globalThis.AudioContext ??
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx({ latencyHint: "interactive" });
    this.ctx = ctx;

    const now = ctx.currentTime;

    // Master chain: BusSum (masterDuck) -> pauseFilter -> HPF 35Hz -> HighShelf -4dB@4.5k -> Glue Comp -> Limiter -> MasterGain -> destination
    const masterDuck = ctx.createGain();
    masterDuck.gain.setValueAtTime(1, now);

    const pauseFilter = ctx.createBiquadFilter();
    pauseFilter.type = "lowpass";
    pauseFilter.frequency.setValueAtTime(20000, now);
    pauseFilter.Q.setValueAtTime(0.7, now);

    const subHp = ctx.createBiquadFilter();
    subHp.type = "highpass";
    subHp.frequency.setValueAtTime(35, now);
    subHp.Q.setValueAtTime(0.7, now);

    const fatigueShelf = ctx.createBiquadFilter();
    fatigueShelf.type = "highshelf";
    fatigueShelf.frequency.setValueAtTime(4500, now);
    fatigueShelf.gain.setValueAtTime(-4, now);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, now);
    compressor.knee.setValueAtTime(8, now);
    compressor.ratio.setValueAtTime(4, now);
    compressor.attack.setValueAtTime(0.004, now);
    compressor.release.setValueAtTime(0.22, now);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2, now);
    limiter.knee.setValueAtTime(0, now);
    limiter.ratio.setValueAtTime(20, now);
    limiter.attack.setValueAtTime(0.001, now);
    limiter.release.setValueAtTime(0.06, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(this.settings.muted ? 0 : this.settings.master, now);

    masterDuck
      .connect(pauseFilter)
      .connect(subHp)
      .connect(fatigueShelf)
      .connect(compressor)
      .connect(limiter)
      .connect(masterGain)
      .connect(ctx.destination);

    const engineBus = ctx.createGain();
    engineBus.gain.setValueAtTime(this.settings.engine, now);
    engineBus.connect(masterDuck);

    const sfxBus = ctx.createGain();
    sfxBus.gain.setValueAtTime(this.settings.sfx, now);
    sfxBus.connect(masterDuck);

    const uiBus = ctx.createGain();
    uiBus.gain.setValueAtTime(this.settings.ui, now);
    uiBus.connect(masterDuck);

    this.masterDuck = masterDuck;
    this.pauseFilter = pauseFilter;
    this.masterGain = masterGain;
    this.engineBus = engineBus;
    this.sfxBus = sfxBus;
    this.uiBus = uiBus;
    this.eventVoice = new EventVoice(ctx, sfxBus, uiBus);

    if (!this.visibilityBound && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityChange);
      this.visibilityBound = true;
    }

    return ctx;
  }

  private buildEngineVoice(carId: CarId, onboard: boolean): void {
    if (!this.ctx || !this.engineBus) return;
    this.disposeEngineVoice();
    const spec = ENGINE_SPECS[carId] ?? ENGINE_SPECS.formula;
    this.engineBus.gain.setTargetAtTime(this.settings.engine, this.ctx.currentTime, 0.04);
    this.engineVoice = new EngineVoice(this.ctx, spec, this.engineBus, onboard);
  }

  private disposeEngineVoice(): void {
    if (!this.engineVoice) return;
    this.engineVoice.dispose();
    this.engineVoice = null;
  }

  private applyBusVolumes(tau: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const masterTarget = this.settings.muted ? 0 : this.settings.master;
    this.masterGain?.gain.setTargetAtTime(masterTarget, now, tau);
    if (this.lifecycle.isAudible) {
      this.engineBus?.gain.setTargetAtTime(this.settings.engine, now, tau);
    }
    this.sfxBus?.gain.setTargetAtTime(this.settings.sfx, now, tau);
    this.uiBus?.gain.setTargetAtTime(this.settings.ui, now, tau);
  }

  private applyDuck(level: number, tau: number): void {
    if (!this.ctx || !this.masterDuck) return;
    this.masterDuck.gain.setTargetAtTime(level, this.ctx.currentTime, tau);
  }

  private applyEngineDuck(level: number, tau: number): void {
    if (!this.ctx || !this.engineBus) return;
    this.engineBus.gain.setTargetAtTime(level, this.ctx.currentTime, tau);
  }

  private scheduleSuspend(delayMs: number): void {
    this.clearSuspendTimer();
    this.suspendTimer = globalThis.setTimeout(() => {
      this.suspendTimer = null;
      if (this.ctx && this.ctx.state === "running" && !this.lifecycle.isAudible) {
        void this.ctx.suspend().catch(() => {});
      }
    }, delayMs);
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null) {
      globalThis.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private readonly onVisibilityChange = (): void => {
    const hidden = document.visibilityState === "hidden";
    this.lifecycle.setHidden(hidden);
    if (!this.ctx) return;
    if (hidden) {
      this.applyDuck(0.0001, 0.04);
      this.scheduleSuspend(180);
    } else {
      this.clearSuspendTimer();
      if (this.lifecycle.isAudible) {
        void this.ctx.resume().catch(() => {});
        this.applyDuck(1, 0.08);
      }
    }
  };
}

let singleton: AudioEngine | null = null;

export function getAudioEngine(): AudioEngine {
  singleton ??= new AudioEngine();
  return singleton;
}
