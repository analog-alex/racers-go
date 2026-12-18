import { getNoiseBank } from "./Noise";
import { clamp } from "./params";

const MAX_CONCURRENT_CUES = 8;

/**
 * Procedural one-shot race event and UI sound generator.
 * Every voice disconnects itself on ended and respects a hard polyphony cap.
 */
export class EventVoice {
  private active = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly sfxBus: AudioNode,
    private readonly uiBus: AudioNode,
  ) {}

  private acquire(): boolean {
    if (this.active >= MAX_CONCURRENT_CUES) return false;
    this.active += 1;
    return true;
  }

  private readonly release = (): void => {
    this.active = Math.max(0, this.active - 1);
  };

  /** F1 gantry red light illumination (index 0..4, panned left -> right). */
  startLight(index: number): void {
    const i = clamp(Math.round(index), 0, 4);
    const now = this.ctx.currentTime + 0.005;
    const pitchMul = [1.0, 1.0, 1.02, 1.02, 1.05][i];
    const gainMul = [0.78, 0.86, 0.94, 1.0, 1.08][i];
    const pan = ((i - 2) / 2) * 0.45;

    this.playTone({
      bus: this.sfxBus,
      type: "sine",
      startHz: 240 * pitchMul,
      endHz: 165 * pitchMul,
      peakGain: 0.2 * gainMul,
      attack: 0.004,
      duration: 0.11,
      when: now,
      pan,
    });

    this.playNoiseBurst({
      bus: this.uiBus,
      filterType: "bandpass",
      frequency: 2300,
      q: 1.4,
      peakGain: 0.11 * gainMul,
      duration: 0.016,
      when: now,
      pan,
    });
  }

  /** All 5 gantry lights extinguish — "GO!" visual beat at 3.00 s. */
  lightsOut(): void {
    const now = this.ctx.currentTime + 0.005;
    // Deep sub thump
    this.playTone({
      bus: this.sfxBus,
      type: "sine",
      startHz: 130,
      endHz: 46,
      peakGain: 0.4,
      attack: 0.004,
      duration: 0.24,
      when: now,
      lowpassHz: 420,
    });
    // Bright race-control GO accent
    this.playTone({
      bus: this.sfxBus,
      type: "square",
      startHz: 880,
      endHz: 880,
      peakGain: 0.11,
      attack: 0.004,
      duration: 0.08,
      when: now + 0.018,
      highpassHz: 600,
      lowpassHz: 2800,
    });
    this.playTone({
      bus: this.sfxBus,
      type: "triangle",
      startHz: 1320,
      endHz: 1320,
      peakGain: 0.12,
      attack: 0.004,
      duration: 0.14,
      when: now + 0.055,
      highpassHz: 700,
    });
  }

  /** Controls unlock (`raceStarted = true` at 3.80 s). */
  launch(): void {
    const now = this.ctx.currentTime + 0.005;
    this.playTone({
      bus: this.sfxBus,
      type: "triangle",
      startHz: 440,
      endHz: 880,
      peakGain: 0.1,
      attack: 0.004,
      duration: 0.09,
      when: now,
      highpassHz: 300,
    });
  }

  /** Split / checkpoint gate chime (1..4; suppressed on final finish gate). */
  split(checkpoint: number): void {
    const step = clamp(Math.round(checkpoint) - 1, 0, 4);
    const ladder = [1.0, 1.06, 1.12, 1.19, 1.26];
    const base = 880 * ladder[step];
    const now = this.ctx.currentTime + 0.005;

    this.playTone({
      bus: this.sfxBus,
      type: "triangle",
      startHz: base,
      endHz: base,
      peakGain: 0.1,
      attack: 0.004,
      duration: 0.055,
      when: now,
      highpassHz: 700,
    });
    this.playTone({
      bus: this.sfxBus,
      type: "triangle",
      startHz: base * 1.25,
      endHz: base * 1.25,
      peakGain: 0.11,
      attack: 0.004,
      duration: 0.085,
      when: now + 0.05,
      highpassHz: 700,
    });
  }

  /** Subtle sector transition (S1 -> S2 -> S3). */
  sector(): void {
    const now = this.ctx.currentTime + 0.005;
    this.playTone({
      bus: this.sfxBus,
      type: "triangle",
      startHz: 660,
      endHz: 660,
      peakGain: 0.065,
      attack: 0.004,
      duration: 0.055,
      when: now,
      highpassHz: 550,
    });
  }

  /** Finish / New Personal Best fanfare (<= 1.1 s). */
  finish(isBest: boolean, isFirstRun: boolean): void {
    const now = this.ctx.currentTime + 0.01;
    if (isBest) {
      const scale = isFirstRun ? 0.82 : 1.0;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      for (let i = 0; i < notes.length; i += 1) {
        const t = now + i * 0.085;
        this.playTone({
          bus: this.sfxBus,
          type: "triangle",
          startHz: notes[i],
          endHz: notes[i],
          peakGain: 0.15 * scale,
          attack: 0.006,
          duration: i === notes.length - 1 ? 0.58 : 0.16,
          when: t,
          lowpassHz: 4200,
        });
      }
      // Subtle high bell shimmer on final tonic
      this.playTone({
        bus: this.sfxBus,
        type: "sine",
        startHz: 2093,
        endHz: 2093,
        peakGain: 0.055 * scale,
        attack: 0.008,
        duration: 0.72,
        when: now + 0.255,
      });
    } else {
      // Resolving cadence for completed lap without new record
      const notes = [783.99, 659.25, 523.25];
      for (let i = 0; i < notes.length; i += 1) {
        this.playTone({
          bus: this.sfxBus,
          type: "triangle",
          startHz: notes[i],
          endHz: notes[i],
          peakGain: 0.12,
          attack: 0.005,
          duration: i === notes.length - 1 ? 0.34 : 0.11,
          when: now + i * 0.1,
          lowpassHz: 3600,
        });
      }
    }
  }

  /** Accelerating off-course recovery warning pulse. */
  offCoursePulse(urgency: number): void {
    const u = clamp(urgency, 0, 1);
    const now = this.ctx.currentTime + 0.004;
    const level = 0.055 + u * 0.055;
    this.playTone({
      bus: this.sfxBus,
      type: "square",
      startHz: 1046.5,
      endHz: 1046.5,
      peakGain: level,
      attack: 0.003,
      duration: 0.032,
      when: now,
      highpassHz: 800,
      lowpassHz: 3200,
    });
    this.playTone({
      bus: this.sfxBus,
      type: "square",
      startHz: 1046.5,
      endHz: 1046.5,
      peakGain: level,
      attack: 0.003,
      duration: 0.032,
      when: now + 0.075,
      highpassHz: 800,
      lowpassHz: 3200,
    });
  }

  /** Soft confirmation tone when back inside course recovery limits. */
  offCourseClear(): void {
    const now = this.ctx.currentTime + 0.004;
    this.playTone({
      bus: this.sfxBus,
      type: "triangle",
      startHz: 784,
      endHz: 784,
      peakGain: 0.05,
      attack: 0.004,
      duration: 0.055,
      when: now,
      highpassHz: 600,
    });
  }

  /** Stage retired / failure sting. */
  fail(): void {
    const now = this.ctx.currentTime + 0.01;
    this.playTone({
      bus: this.sfxBus,
      type: "sawtooth",
      startHz: 330,
      endHz: 247,
      peakGain: 0.14,
      attack: 0.006,
      duration: 0.24,
      when: now,
      lowpassHz: 850,
    });
    this.playTone({
      bus: this.sfxBus,
      type: "sawtooth",
      startHz: 247,
      endHz: 165,
      peakGain: 0.13,
      attack: 0.006,
      duration: 0.36,
      when: now + 0.21,
      lowpassHz: 620,
    });
    this.playTone({
      bus: this.sfxBus,
      type: "sine",
      startHz: 68,
      endHz: 36,
      peakGain: 0.2,
      attack: 0.008,
      duration: 0.45,
      when: now + 0.18,
    });
  }

  /** Directional Chase <-> T-cam hardware click. */
  camera(onboard: boolean): void {
    const now = this.ctx.currentTime + 0.003;
    this.playTone({
      bus: this.uiBus,
      type: "sine",
      startHz: onboard ? 1150 : 880,
      endHz: onboard ? 880 : 1150,
      peakGain: 0.08,
      attack: 0.003,
      duration: 0.032,
      when: now,
      highpassHz: 500,
    });
    this.playNoiseBurst({
      bus: this.uiBus,
      filterType: "bandpass",
      frequency: 3100,
      q: 2.2,
      peakGain: 0.06,
      duration: 0.01,
      when: now,
    });
  }

  /** Pause / resume tactile switchgear cue. */
  pause(paused: boolean): void {
    const now = this.ctx.currentTime + 0.003;
    this.playTone({
      bus: this.uiBus,
      type: "sine",
      startHz: paused ? 420 : 300,
      endHz: paused ? 260 : 460,
      peakGain: 0.09,
      attack: 0.004,
      duration: 0.075,
      when: now,
    });
  }

  /** Restrained motorsport UI confirmation latch. */
  uiSelect(): void {
    const now = this.ctx.currentTime + 0.003;
    this.playTone({
      bus: this.uiBus,
      type: "sine",
      startHz: 260,
      endHz: 180,
      peakGain: 0.1,
      attack: 0.003,
      duration: 0.065,
      when: now,
    });
    this.playNoiseBurst({
      bus: this.uiBus,
      filterType: "bandpass",
      frequency: 2600,
      q: 3.5,
      peakGain: 0.07,
      duration: 0.014,
      when: now,
    });
  }

  /** Downward back/navigation switchgear click. */
  uiBack(): void {
    const now = this.ctx.currentTime + 0.003;
    this.playTone({
      bus: this.uiBus,
      type: "sine",
      startHz: 300,
      endHz: 190,
      peakGain: 0.09,
      attack: 0.003,
      duration: 0.075,
      when: now,
    });
  }

  /** Pneumatic jack-release cue for "Start stage". */
  uiLaunch(): void {
    const now = this.ctx.currentTime + 0.004;
    this.playTone({
      bus: this.uiBus,
      type: "sine",
      startHz: 92,
      endHz: 48,
      peakGain: 0.2,
      attack: 0.005,
      duration: 0.26,
      when: now,
    });
    this.playNoiseBurst({
      bus: this.uiBus,
      filterType: "bandpass",
      frequency: 1200,
      q: 1.2,
      peakGain: 0.12,
      duration: 0.28,
      when: now + 0.01,
    });
  }

  /** Double-tick re-arm cue for stage reset / retry. */
  uiReset(): void {
    const now = this.ctx.currentTime + 0.003;
    this.playTone({
      bus: this.uiBus,
      type: "sine",
      startHz: 340,
      endHz: 210,
      peakGain: 0.1,
      attack: 0.003,
      duration: 0.12,
      when: now,
    });
    this.playNoiseBurst({
      bus: this.uiBus,
      filterType: "bandpass",
      frequency: 2400,
      q: 3,
      peakGain: 0.06,
      duration: 0.014,
      when: now,
    });
    this.playNoiseBurst({
      bus: this.uiBus,
      filterType: "bandpass",
      frequency: 2800,
      q: 3,
      peakGain: 0.06,
      duration: 0.014,
      when: now + 0.032,
    });
  }

  /** Subtle garage preview room-tone entry cue when opening car selection. */
  garagePreview(): void {
    const now = this.ctx.currentTime + 0.005;
    this.playTone({
      bus: this.uiBus,
      type: "sine",
      startHz: 58,
      endHz: 55,
      peakGain: 0.075,
      attack: 0.08,
      duration: 0.42,
      when: now,
    });
    this.playTone({
      bus: this.uiBus,
      type: "triangle",
      startHz: 520,
      endHz: 620,
      peakGain: 0.045,
      attack: 0.005,
      duration: 0.08,
      when: now + 0.02,
      highpassHz: 400,
    });
  }

  private playTone(opts: {
    bus: AudioNode;
    type: OscillatorType;
    startHz: number;
    endHz: number;
    peakGain: number;
    attack: number;
    duration: number;
    when: number;
    highpassHz?: number;
    lowpassHz?: number;
    pan?: number;
  }): void {
    if (!this.acquire()) return;
    const osc = this.ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.startHz, opts.when);
    if (opts.endHz !== opts.startHz) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endHz), opts.when + opts.duration);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, opts.when);
    gain.gain.linearRampToValueAtTime(opts.peakGain, opts.when + opts.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, opts.when + opts.duration);

    const chain: AudioNode[] = [osc];
    if (opts.highpassHz) {
      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(opts.highpassHz, opts.when);
      chain.push(hp);
    }
    if (opts.lowpassHz) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(opts.lowpassHz, opts.when);
      chain.push(lp);
    }
    chain.push(gain);
    if (opts.pan && typeof this.ctx.createStereoPanner === "function") {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(clamp(opts.pan, -1, 1), opts.when);
      chain.push(panner);
    }

    for (let i = 0; i < chain.length - 1; i += 1) {
      chain[i].connect(chain[i + 1]);
    }
    chain[chain.length - 1].connect(opts.bus);

    osc.onended = () => {
      for (const node of chain) node.disconnect();
      this.release();
    };
    osc.start(opts.when);
    osc.stop(opts.when + opts.duration + 0.015);
  }

  private playNoiseBurst(opts: {
    bus: AudioNode;
    filterType: BiquadFilterType;
    frequency: number;
    q: number;
    peakGain: number;
    duration: number;
    when: number;
    pan?: number;
  }): void {
    if (!this.acquire()) return;
    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBank(this.ctx).white;
    const filter = this.ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(opts.frequency, opts.when);
    filter.Q.setValueAtTime(opts.q, opts.when);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, opts.when);
    gain.gain.linearRampToValueAtTime(opts.peakGain, opts.when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, opts.when + opts.duration);

    const chain: AudioNode[] = [src, filter, gain];
    if (opts.pan && typeof this.ctx.createStereoPanner === "function") {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(clamp(opts.pan, -1, 1), opts.when);
      chain.push(panner);
    }
    for (let i = 0; i < chain.length - 1; i += 1) {
      chain[i].connect(chain[i + 1]);
    }
    chain[chain.length - 1].connect(opts.bus);

    src.onended = () => {
      for (const node of chain) node.disconnect();
      this.release();
    };
    src.start(opts.when, 0.1, opts.duration + 0.01);
  }
}
