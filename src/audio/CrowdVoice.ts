import crowdBedOpus from "../assets/audio/crowd-bed.opus?url";
import crowdBedM4a from "../assets/audio/crowd-bed.m4a?url";
import crowdCheerOpus from "../assets/audio/crowd-cheer.opus?url";
import crowdCheerM4a from "../assets/audio/crowd-cheer.m4a?url";
import type { AmbienceFrame } from "./ambience";
import { getNoiseBank } from "./Noise";
import { clamp } from "./params";

interface CrowdBuffers {
  bed: AudioBuffer | null;
  cheer: AudioBuffer | null;
}

const bufferCache = new WeakMap<BaseAudioContext, Promise<CrowdBuffers>>();

function supportsOggOpus(): boolean {
  if (typeof document === "undefined") return true;
  try {
    const audio = document.createElement("audio");
    const can = audio.canPlayType('audio/ogg; codecs="opus"');
    return can === "probably" || can === "maybe";
  } catch {
    return false;
  }
}

async function fetchAndDecode(ctx: BaseAudioContext, primary: string, fallback: string): Promise<AudioBuffer | null> {
  const candidates = supportsOggOpus() ? [primary, fallback] : [fallback, primary];
  for (const url of candidates) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const data = await response.arrayBuffer();
      return await ctx.decodeAudioData(data);
    } catch {
      // Try next codec candidate or fall back cleanly to procedural swell.
    }
  }
  return null;
}

export function preloadCrowdBuffers(ctx: BaseAudioContext): Promise<CrowdBuffers> {
  const existing = bufferCache.get(ctx);
  if (existing) return existing;
  const promise = Promise.all([
    fetchAndDecode(ctx, crowdBedOpus, crowdBedM4a),
    fetchAndDecode(ctx, crowdCheerOpus, crowdCheerM4a),
  ]).then(([bed, cheer]) => ({ bed, cheer }));
  bufferCache.set(ctx, promise);
  return promise;
}

export interface CrowdDestinations {
  readonly chase: AudioNode;
  readonly tcam: AudioNode;
  /** Dry post-perspective bus so finish/record cheers ring clearly on the finish screen */
  readonly sfx: AudioNode;
}

/**
 * Start/finish grandstand crowd voice backed by verified CC0/PD recordings
 * (Ogg Opus with AAC/M4A fallback), with automatic procedural fallback if
 * assets cannot be decoded.
 *
 * - Continuous proximity-driven crowd bed: strong on the grid & start straight,
 *   fading out through the lap, rising again toward the finish grandstands.
 * - Cheer swells on start lights-out and crossing the checkered flag (extra
 *   loud on a new personal best!).
 */
export class CrowdVoice {
  private readonly bedGain: GainNode;
  private readonly bedChaseSend: GainNode;
  private readonly bedTcamLp: BiquadFilterNode;
  private readonly bedTcamSend: GainNode;
  private readonly sfxBus: AudioNode;

  private bedSource: AudioBufferSourceNode | null = null;
  private cheerBuffer: AudioBuffer | null = null;
  private disposed = false;

  constructor(
    private readonly ctx: AudioContext,
    destinations: CrowdDestinations,
  ) {
    this.sfxBus = destinations.sfx;
    const now = ctx.currentTime;

    this.bedGain = ctx.createGain();
    this.bedGain.gain.setValueAtTime(0.0001, now);

    this.bedChaseSend = ctx.createGain();
    this.bedChaseSend.gain.setValueAtTime(0.28, now);
    this.bedGain.connect(this.bedChaseSend).connect(destinations.chase);

    // Inside T-Cam helmet, exterior grandstands sound slightly muffled & quieter.
    this.bedTcamLp = ctx.createBiquadFilter();
    this.bedTcamLp.type = "lowpass";
    this.bedTcamLp.frequency.setValueAtTime(2600, now);
    this.bedTcamLp.Q.setValueAtTime(0.7, now);
    this.bedTcamSend = ctx.createGain();
    this.bedTcamSend.gain.setValueAtTime(0.14, now);
    this.bedGain.connect(this.bedTcamLp).connect(this.bedTcamSend).connect(destinations.tcam);

    void preloadCrowdBuffers(ctx).then((buffers) => {
      if (this.disposed) return;
      this.cheerBuffer = buffers.cheer;
      if (buffers.bed) {
        this.startBedLoop(buffers.bed);
      }
    });
  }

  private startBedLoop(buffer: AudioBuffer): void {
    if (this.disposed || this.bedSource) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(this.bedGain);
    src.start(now);
    this.bedSource = src;
  }

  update(frame: AmbienceFrame): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const target = clamp(frame.crowdBedGain, 0, 1);
    this.bedGain.gain.setTargetAtTime(Math.max(0.0001, target), now, 0.16);
  }

  /**
   * Triggers a grandstand cheer roar (used at lights-out and on crossing the
   * checkered flag). Falls back to a synthesized vocal-formant swell if the
   * sample hasn't finished decoding.
   */
  cheer(intensity = 1.0, maxDurationSec = 5.4): void {
    const level = clamp(intensity, 0.1, 1.4);
    const now = this.ctx.currentTime + 0.01;

    if (this.cheerBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.cheerBuffer;
      const gain = this.ctx.createGain();
      const dur = Math.min(this.cheerBuffer.duration, Math.max(0.8, maxDurationSec));
      const peak = 0.42 * level;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.16);
      gain.gain.setValueAtTime(peak, now + Math.max(0.25, dur - 0.9));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(gain).connect(this.sfxBus);
      src.onended = () => {
        src.disconnect();
        gain.disconnect();
      };
      src.start(now, 0, dur + 0.02);
      return;
    }

    // Procedural fallback: vocal-formant grandstand roar
    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBank(this.ctx).pink;
    src.loop = true;
    const formant = this.ctx.createBiquadFilter();
    formant.type = "bandpass";
    formant.frequency.setValueAtTime(1050, now);
    formant.Q.setValueAtTime(1.2, now);
    const gain = this.ctx.createGain();
    const dur = Math.min(3.2, Math.max(1.0, maxDurationSec));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18 * level, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(formant).connect(gain).connect(this.sfxBus);
    src.onended = () => {
      src.disconnect();
      formant.disconnect();
      gain.disconnect();
    };
    src.start(now);
    src.stop(now + dur + 0.05);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const now = this.ctx.currentTime;
    if (this.bedSource) {
      try {
        this.bedSource.stop(now);
      } catch {
        // Already stopped.
      }
      this.bedSource.disconnect();
      this.bedSource = null;
    }
    this.bedGain.disconnect();
    this.bedChaseSend.disconnect();
    this.bedTcamLp.disconnect();
    this.bedTcamSend.disconnect();
  }
}
