import type { CarId } from "../core/Cars";
import type { CircuitId } from "../core/Circuit";
import type { AeroFrame } from "./aero";
import { AeroVoice } from "./AeroVoice";
import type { AmbienceFrame } from "./ambience";
import { AmbienceVoice } from "./AmbienceVoice";
import { loadAudioSettings, saveAudioSettings, type AudioSettings } from "./AudioSettings";
import { CrowdVoice, preloadCrowdBuffers } from "./CrowdVoice";
import type { DrivetrainFrame } from "./Drivetrain";
import { EngineVoice } from "./EngineVoice";
import { EventVoice } from "./EventVoice";
import { AudioLifecycle } from "./lifecycle";
import { clamp, ENGINE_SPECS } from "./params";
import type { SurfaceFrame } from "./surfaces";
import { SurfaceVoice } from "./SurfaceVoice";

type SettingsListener = (settings: Readonly<AudioSettings>) => void;

const CAMERA_CROSSFADE_SEC = 0.12;

/**
 * Module-level singleton Web Audio engine.
 *
 * Owns one AudioContext across stage transitions, dual Chase / T-Cam perspective
 * buses with a click-free 120 ms linear crossfade, optional synthetic asphalt
 * reflection convolver, anti-clipping limiter, and automatic pause/tab suspend.
 */
export class AudioEngine {
  private readonly lifecycle = new AudioLifecycle();
  private readonly listeners = new Set<SettingsListener>();
  private settings: AudioSettings = loadAudioSettings();

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterDuck: GainNode | null = null;
  private pauseFilter: BiquadFilterNode | null = null;

  // Dual perspective crossfade buses
  private chaseMaster: GainNode | null = null;
  private chaseSend: GainNode | null = null;
  private tcamMaster: GainNode | null = null;

  // Category buses (scaled by user settings & ducked on pause/finish)
  private engineChaseBus: GainNode | null = null;
  private engineTcamBus: GainNode | null = null;
  private fxChaseBus: GainNode | null = null;
  private fxTcamBus: GainNode | null = null;
  private fxChassisBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;

  private engineVoice: EngineVoice | null = null;
  private surfaceVoice: SurfaceVoice | null = null;
  private aeroVoice: AeroVoice | null = null;
  private ambienceVoice: AmbienceVoice | null = null;
  private crowdVoice: CrowdVoice | null = null;
  private eventVoice: EventVoice | null = null;

  private activeCarId: CarId | null = null;
  private activeCircuitId: CircuitId = "silverstone";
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
   * Must be called synchronously inside a user gesture so Chrome, Firefox, and
   * Safari unlock the AudioContext.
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
      if (this.masterGain) {
        const now = ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(0.0001, now);
        const target = this.settings.muted ? 0 : this.settings.master;
        this.masterGain.gain.setTargetAtTime(target, now, 0.22);
      }
    }

    if (this.activeCarId && !this.engineVoice && this.lifecycle.current === "running") {
      this.buildRaceVoices(this.activeCarId, this.activeCircuitId, this.activeOnboard);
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

  attachRace(carId: CarId, circuitId: CircuitId, onboard: boolean): void {
    this.clearSuspendTimer();
    this.activeCarId = carId;
    this.activeCircuitId = circuitId;
    this.activeOnboard = onboard;
    this.lifecycle.attach();

    if (!this.ctx) return;
    const state = this.ctx.state as string;
    if (state === "suspended" || state === "interrupted") {
      void this.ctx.resume().catch(() => {});
    }

    this.buildRaceVoices(carId, circuitId, onboard);
    this.applyPerspective(onboard, true);
    this.applyDuck(1, 0.08);
    if (this.pauseFilter) {
      this.pauseFilter.frequency.setTargetAtTime(20000, this.ctx.currentTime, 0.05);
    }
  }

  detachRace(): void {
    this.clearSuspendTimer();
    this.activeCarId = null;
    this.lifecycle.detach();
    this.disposeRaceVoices();
  }

  update(
    drivetrain: DrivetrainFrame,
    surface: SurfaceFrame,
    aero: AeroFrame,
    ambience: AmbienceFrame,
    absSpeed: number,
    braking: boolean,
    dt: number,
  ): void {
    if (!this.ctx || !this.lifecycle.isAudible) return;
    this.engineVoice?.update(drivetrain, absSpeed, braking, dt);
    this.surfaceVoice?.update(surface, dt);
    this.aeroVoice?.update(aero);
    this.ambienceVoice?.update(ambience, absSpeed);
    this.crowdVoice?.update(ambience);
  }

  /**
   * 120 ms linear crossfade between Chase and T-Cam buses using
   * cancelAndHoldAtTime so rapid C toggling mid-lap or while paused never clicks.
   */
  setOnboard(onboard: boolean, cue = false): void {
    const changed = this.activeOnboard !== onboard;
    this.activeOnboard = onboard;
    if (this.ctx && changed) {
      this.applyPerspective(onboard, false);
    }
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
      this.applyContinuousDuck(0.0001, 0.06);
      this.pauseFilter?.frequency.setTargetAtTime(600, now, 0.04);
      this.scheduleSuspend(1200);
    } else {
      this.clearSuspendTimer();
      const state = this.ctx.state as string;
      if (state === "suspended" || state === "interrupted") {
        void this.ctx.resume().catch(() => {});
      }
      this.pauseFilter?.frequency.setTargetAtTime(20000, now, 0.05);
      this.applyContinuousDuck(1, 0.08);
    }
  }

  /** Fade continuous race voices down on finish/fail while letting stingers ring. */
  hush(): void {
    this.clearSuspendTimer();
    this.lifecycle.hush();
    if (!this.ctx) return;
    this.applyContinuousDuck(0.0001, 0.12);

    const engine = this.engineVoice;
    const surface = this.surfaceVoice;
    const aero = this.aeroVoice;
    const ambience = this.ambienceVoice;
    const crowd = this.crowdVoice;
    this.engineVoice = null;
    this.surfaceVoice = null;
    this.aeroVoice = null;
    this.ambienceVoice = null;
    this.crowdVoice = null;
    if (engine || surface || aero || ambience || crowd) {
      globalThis.setTimeout(() => {
        engine?.dispose();
        surface?.dispose();
        aero?.dispose();
        ambience?.dispose();
        crowd?.dispose();
      }, 450);
    }
  }

  // Event cue dispatchers
  startLight(index: number): void {
    this.eventVoice?.startLight(index);
  }

  lightsOut(): void {
    this.eventVoice?.lightsOut();
    this.crowdVoice?.cheer(0.65, 2.6);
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
    this.playCrowdCheer(isBest ? (isFirstRun ? 0.95 : 1.2) : 0.8, 5.4);
  }

  playCrowdCheer(intensity = 1.0, maxDurationSec = 5.4): void {
    if (this.crowdVoice) {
      this.crowdVoice.cheer(intensity, maxDurationSec);
      return;
    }
    if (!this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const sfxBus = this.sfxBus;
    void preloadCrowdBuffers(ctx).then((buffers) => {
      if (!buffers.cheer || this.ctx !== ctx) return;
      const now = ctx.currentTime + 0.01;
      const src = ctx.createBufferSource();
      src.buffer = buffers.cheer;
      const gain = ctx.createGain();
      const dur = Math.min(buffers.cheer.duration, Math.max(0.8, maxDurationSec));
      const peak = 0.42 * clamp(intensity, 0.1, 1.4);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.16);
      gain.gain.setValueAtTime(peak, now + Math.max(0.25, dur - 0.9));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(gain).connect(sfxBus);
      src.onended = () => {
        src.disconnect();
        gain.disconnect();
      };
      src.start(now, 0, dur + 0.02);
    });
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

  uiBack(): void {
    this.eventVoice?.uiBack();
  }

  uiLaunch(): void {
    this.eventVoice?.uiLaunch();
  }

  uiReset(): void {
    this.eventVoice?.uiReset();
  }

  garagePreview(): void {
    this.eventVoice?.garagePreview();
  }

  shutdown(): void {
    this.clearSuspendTimer();
    this.lifecycle.dispose();
    this.disposeRaceVoices();
    if (this.visibilityBound) {
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
      this.visibilityBound = false;
    }
    if (this.ctx) {
      const closing = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.masterDuck = null;
      this.pauseFilter = null;
      this.chaseMaster = null;
      this.chaseSend = null;
      this.tcamMaster = null;
      this.engineChaseBus = null;
      this.engineTcamBus = null;
      this.fxChaseBus = null;
      this.fxTcamBus = null;
      this.fxChassisBus = null;
      this.ambienceBus = null;
      this.sfxBus = null;
      this.uiBus = null;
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

    // Master chain: masterDuck -> pauseFilter -> HPF 35Hz -> HighShelf -4dB@4.5k -> Glue Comp -> Limiter -> MasterGain -> destination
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

    // Perspective buses
    const chaseMaster = ctx.createGain();
    chaseMaster.gain.setValueAtTime(this.activeOnboard ? 0 : 1, now);
    chaseMaster.connect(masterDuck);

    const tcamMaster = ctx.createGain();
    tcamMaster.gain.setValueAtTime(this.activeOnboard ? 1 : 0, now);
    // Subtle +0.08 pan reflects the left-offset roll-hoop T-cam mount relative to centerline.
    if (typeof ctx.createStereoPanner === "function") {
      const tcamPan = ctx.createStereoPanner();
      tcamPan.pan.setValueAtTime(0.08, now);
      tcamMaster.connect(tcamPan).connect(masterDuck);
    } else {
      tcamMaster.connect(masterDuck);
    }

    // Optional synthetic exterior asphalt reflection send on Chase (desktop only)
    const chaseSend = ctx.createGain();
    chaseSend.gain.setValueAtTime(1, now);
    chaseSend.connect(chaseMaster);
    if (!isLowPowerDevice()) {
      const convolver = ctx.createConvolver();
      convolver.buffer = createAsphaltReflectionIR(ctx);
      const wetLp = ctx.createBiquadFilter();
      wetLp.type = "lowpass";
      wetLp.frequency.setValueAtTime(5200, now);
      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(0.11, now);
      chaseSend.connect(convolver).connect(wetLp).connect(wetGain).connect(chaseMaster);
    }

    // Engine buses (scaled by settings.engine)
    const engineChaseBus = ctx.createGain();
    engineChaseBus.gain.setValueAtTime(this.settings.engine, now);
    engineChaseBus.connect(chaseSend);

    const engineTcamBus = ctx.createGain();
    engineTcamBus.gain.setValueAtTime(this.settings.engine, now);
    engineTcamBus.connect(tcamMaster);

    // Continuous FX buses (tyres, kerbs, brakes, wind, aero — scaled by settings.sfx)
    const fxChaseBus = ctx.createGain();
    fxChaseBus.gain.setValueAtTime(this.settings.sfx, now);
    fxChaseBus.connect(chaseSend);

    const fxTcamBus = ctx.createGain();
    fxTcamBus.gain.setValueAtTime(this.settings.sfx, now);
    fxTcamBus.connect(tcamMaster);

    // Direct chassis conduction (stronger in T-Cam rigid mount, softer in Chase)
    const fxChassisBus = ctx.createGain();
    fxChassisBus.gain.setValueAtTime(this.settings.sfx, now);
    const chassisChaseSend = ctx.createGain();
    chassisChaseSend.gain.setValueAtTime(0.55, now);
    const chassisTcamSend = ctx.createGain();
    chassisTcamSend.gain.setValueAtTime(1.1, now);
    fxChassisBus.connect(chassisChaseSend).connect(chaseMaster);
    fxChassisBus.connect(chassisTcamSend).connect(tcamMaster);

    // Dry race-event SFX, ambience & UI buses
    const ambienceBus = ctx.createGain();
    ambienceBus.gain.setValueAtTime(this.settings.sfx, now);
    ambienceBus.connect(masterDuck);

    const sfxBus = ctx.createGain();
    sfxBus.gain.setValueAtTime(this.settings.sfx, now);
    sfxBus.connect(masterDuck);

    const uiBus = ctx.createGain();
    uiBus.gain.setValueAtTime(this.settings.ui, now);
    uiBus.connect(masterDuck);

    this.masterDuck = masterDuck;
    this.pauseFilter = pauseFilter;
    this.masterGain = masterGain;
    this.chaseMaster = chaseMaster;
    this.chaseSend = chaseSend;
    this.tcamMaster = tcamMaster;
    this.engineChaseBus = engineChaseBus;
    this.engineTcamBus = engineTcamBus;
    this.fxChaseBus = fxChaseBus;
    this.fxTcamBus = fxTcamBus;
    this.fxChassisBus = fxChassisBus;
    this.ambienceBus = ambienceBus;
    this.sfxBus = sfxBus;
    this.uiBus = uiBus;
    this.eventVoice = new EventVoice(ctx, sfxBus, uiBus);
    // Warm up the CC0 start/finish grandstand crowd buffers in the background.
    void preloadCrowdBuffers(ctx);

    if (!this.visibilityBound && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityChange);
      this.visibilityBound = true;
    }

    return ctx;
  }

  private buildRaceVoices(carId: CarId, circuitId: CircuitId, onboard: boolean): void {
    if (
      !this.ctx ||
      !this.engineChaseBus ||
      !this.engineTcamBus ||
      !this.fxChaseBus ||
      !this.fxTcamBus ||
      !this.fxChassisBus ||
      !this.ambienceBus ||
      !this.sfxBus
    ) {
      return;
    }
    this.disposeRaceVoices();
    const spec = ENGINE_SPECS[carId] ?? ENGINE_SPECS.formula;
    this.applyContinuousDuck(1, 0.04);
    this.applyPerspective(onboard, true);

    this.engineVoice = new EngineVoice(this.ctx, spec, {
      chase: this.engineChaseBus,
      tcam: this.engineTcamBus,
    });
    this.surfaceVoice = new SurfaceVoice(this.ctx, {
      chase: this.fxChaseBus,
      tcam: this.fxTcamBus,
      chassis: this.fxChassisBus,
    });
    this.aeroVoice = new AeroVoice(this.ctx, {
      chase: this.fxChaseBus,
      tcam: this.fxTcamBus,
      chassis: this.fxChassisBus,
      sfx: this.sfxBus,
    });
    this.ambienceVoice = new AmbienceVoice(
      this.ctx,
      circuitId,
      this.ambienceBus,
      this.chaseSend,
      isLowPowerDevice(),
    );
    this.crowdVoice = new CrowdVoice(this.ctx, {
      chase: this.fxChaseBus,
      tcam: this.fxTcamBus,
      sfx: this.sfxBus,
    });
  }

  private disposeRaceVoices(): void {
    this.engineVoice?.dispose();
    this.surfaceVoice?.dispose();
    this.aeroVoice?.dispose();
    this.ambienceVoice?.dispose();
    this.crowdVoice?.dispose();
    this.engineVoice = null;
    this.surfaceVoice = null;
    this.aeroVoice = null;
    this.ambienceVoice = null;
    this.crowdVoice = null;
  }

  private applyPerspective(onboard: boolean, immediate: boolean): void {
    if (!this.ctx || !this.chaseMaster || !this.tcamMaster) return;
    const dur = immediate ? 0 : CAMERA_CROSSFADE_SEC;
    this.rampGainLinear(this.chaseMaster, onboard ? 0 : 1, dur);
    this.rampGainLinear(this.tcamMaster, onboard ? 1 : 0, dur);
  }

  private rampGainLinear(node: GainNode, target: number, duration: number): void {
    if (!this.ctx) return;
    const param = node.gain;
    const now = this.ctx.currentTime;
    if (duration <= 0) {
      param.cancelScheduledValues(now);
      param.setValueAtTime(target, now);
      return;
    }
    if (typeof param.cancelAndHoldAtTime === "function") {
      param.cancelAndHoldAtTime(now);
    } else {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
    }
    param.linearRampToValueAtTime(target, now + duration);
  }

  private applyBusVolumes(tau: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const masterTarget = this.settings.muted ? 0 : this.settings.master;
    this.masterGain?.gain.setTargetAtTime(masterTarget, now, tau);
    if (this.lifecycle.isAudible) {
      this.engineChaseBus?.gain.setTargetAtTime(this.settings.engine, now, tau);
      this.engineTcamBus?.gain.setTargetAtTime(this.settings.engine, now, tau);
      this.fxChaseBus?.gain.setTargetAtTime(this.settings.sfx, now, tau);
      this.fxTcamBus?.gain.setTargetAtTime(this.settings.sfx, now, tau);
      this.fxChassisBus?.gain.setTargetAtTime(this.settings.sfx, now, tau);
      this.ambienceBus?.gain.setTargetAtTime(this.settings.sfx, now, tau);
    }
    this.sfxBus?.gain.setTargetAtTime(this.settings.sfx, now, tau);
    this.uiBus?.gain.setTargetAtTime(this.settings.ui, now, tau);
  }

  private applyDuck(level: number, tau: number): void {
    if (!this.ctx || !this.masterDuck) return;
    this.masterDuck.gain.setTargetAtTime(level, this.ctx.currentTime, tau);
  }

  private applyContinuousDuck(scale: number, tau: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const eng = Math.max(0.0001, this.settings.engine * scale);
    const fx = Math.max(0.0001, this.settings.sfx * scale);
    this.engineChaseBus?.gain.setTargetAtTime(eng, now, tau);
    this.engineTcamBus?.gain.setTargetAtTime(eng, now, tau);
    this.fxChaseBus?.gain.setTargetAtTime(fx, now, tau);
    this.fxTcamBus?.gain.setTargetAtTime(fx, now, tau);
    this.fxChassisBus?.gain.setTargetAtTime(fx, now, tau);
    this.ambienceBus?.gain.setTargetAtTime(fx, now, tau);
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

function isLowPowerDevice(): boolean {
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const cores = typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
    ? navigator.hardwareConcurrency
    : 8;
  return coarse || cores <= 4;
}

/** Synthesizes a 0.65 s stereo open-asphalt early reflection impulse response. */
function createAsphaltReflectionIR(ctx: AudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.round(rate * 0.65);
  const preDelay = Math.round(rate * 0.012);
  const buffer = ctx.createBuffer(2, length, rate);
  let state = 0x3c6ef372;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = preDelay; i < length; i += 1) {
      const t = (i - preDelay) / rate;
      const env = Math.exp(-5.5 * t);
      lp += 0.35 * (next() - lp);
      data[i] = lp * env * 0.55;
    }
  }
  return buffer;
}

let singleton: AudioEngine | null = null;

export function getAudioEngine(): AudioEngine {
  singleton ??= new AudioEngine();
  return singleton;
}
