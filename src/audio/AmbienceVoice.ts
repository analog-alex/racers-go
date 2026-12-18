import type { CircuitId } from "../core/Circuit";
import type { AmbienceFrame } from "./ambience";
import { getNoiseBank } from "./Noise";
import { clamp } from "./params";

/**
 * Procedural circuit-specific ambient beds and Suzuka crossover concrete echo.
 *
 * - Silverstone: wide, breezy Northamptonshire airfield, sparse distant
 *   grandstand murmur, open-sky sub-air, grass rustle, and subtle pit buzz.
 * - Suzuka GP: denser humid air, two-layer populated grandstand swell, distant
 *   Ferris wheel hum (panned left), and dynamic concrete crossover echo + pass
 *   whoosh that also reverberates the live car bus when driving over/under the
 *   figure-eight bridge!
 */
export class AmbienceVoice {
  private readonly bedSum: GainNode;
  private readonly occlusionLp: BiquadFilterNode;
  private readonly speedDuckGain: GainNode;
  private readonly crossoverBusIn: GainNode;
  private readonly carEchoSend: GainNode;
  private readonly bedEchoSend: GainNode;
  private readonly output: GainNode;

  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private disposed = false;

  constructor(
    private readonly ctx: AudioContext,
    circuitId: CircuitId,
    destination: AudioNode,
    carExteriorFeed: AudioNode | null,
    lowPower: boolean,
  ) {
    const now = ctx.currentTime;

    this.output = ctx.createGain();
    this.output.gain.setValueAtTime(0.0001, now);
    this.output.gain.setTargetAtTime(1, now, 0.25);
    this.output.connect(destination);

    this.speedDuckGain = ctx.createGain();
    this.speedDuckGain.gain.setValueAtTime(1, now);
    this.speedDuckGain.connect(this.output);

    this.occlusionLp = ctx.createBiquadFilter();
    this.occlusionLp.type = "lowpass";
    this.occlusionLp.frequency.setValueAtTime(8000, now);
    this.occlusionLp.Q.setValueAtTime(0.7, now);
    this.occlusionLp.connect(this.speedDuckGain);

    this.bedSum = ctx.createGain();
    this.bedSum.gain.setValueAtTime(1, now);
    this.bedSum.connect(this.occlusionLp);

    // Concrete crossover reverb / dual-delay return
    this.crossoverBusIn = ctx.createGain();
    this.crossoverBusIn.gain.setValueAtTime(1, now);

    this.bedEchoSend = ctx.createGain();
    this.bedEchoSend.gain.setValueAtTime(0.0001, now);
    this.bedSum.connect(this.bedEchoSend).connect(this.crossoverBusIn);

    this.carEchoSend = ctx.createGain();
    this.carEchoSend.gain.setValueAtTime(0.0001, now);
    if (carExteriorFeed) {
      carExteriorFeed.connect(this.carEchoSend);
      this.carEchoSend.connect(this.crossoverBusIn);
    }

    this.buildCrossoverEchoChain(lowPower);
    this.nodes.push(
      this.output,
      this.speedDuckGain,
      this.occlusionLp,
      this.bedSum,
      this.crossoverBusIn,
      this.bedEchoSend,
      this.carEchoSend,
    );

    if (circuitId === "suzuka") {
      this.buildSuzukaBed();
    } else {
      this.buildSilverstoneBed();
    }

    for (const src of this.sources) {
      if (src instanceof OscillatorNode) {
        src.start(now);
      }
    }
  }

  private buildCrossoverEchoChain(lowPower: boolean): void {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = "lowpass";
    echoLp.frequency.setValueAtTime(2600, now);
    echoLp.Q.setValueAtTime(0.7, now);

    const echoReturn = ctx.createGain();
    echoReturn.gain.setValueAtTime(0.32, now);
    echoLp.connect(echoReturn).connect(this.output);
    this.nodes.push(echoLp, echoReturn);

    if (!lowPower) {
      const convolver = ctx.createConvolver();
      convolver.buffer = createConcreteEchoIR(ctx);
      this.crossoverBusIn.connect(convolver).connect(echoLp);
      this.nodes.push(convolver);
    } else {
      // Lightweight dual feedback delay fallback for mobile / low-core CPUs.
      for (const delaySec of [0.073, 0.113]) {
        const delay = ctx.createDelay(0.25);
        delay.delayTime.setValueAtTime(delaySec, now);
        const fb = ctx.createGain();
        fb.gain.setValueAtTime(0.34, now);
        this.crossoverBusIn.connect(delay);
        delay.connect(fb).connect(delay);
        delay.connect(echoLp);
        this.nodes.push(delay, fb);
      }
    }
  }

  private buildSilverstoneBed(): void {
    const ctx = this.ctx;
    const noise = getNoiseBank(ctx);
    const now = ctx.currentTime;

    // 1. Open breezy Northamptonshire airfield wind (dual-LFO modulated BP 420 Hz)
    const windSrc = this.makeLoop(noise.white, 0.17);
    const windBp = ctx.createBiquadFilter();
    windBp.type = "bandpass";
    windBp.frequency.setValueAtTime(420, now);
    windBp.Q.setValueAtTime(0.6, now);
    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.022, now);

    const lfoA = ctx.createOscillator();
    lfoA.type = "sine";
    lfoA.frequency.setValueAtTime(0.07, now);
    const lfoADepth = ctx.createGain();
    lfoADepth.gain.setValueAtTime(0.01, now);
    lfoA.connect(lfoADepth).connect(windGain.gain);

    const lfoB = ctx.createOscillator();
    lfoB.type = "sine";
    lfoB.frequency.setValueAtTime(0.19, now);
    const lfoBDepth = ctx.createGain();
    lfoBDepth.gain.setValueAtTime(0.005, now);
    lfoB.connect(lfoBDepth).connect(windGain.gain);

    windSrc.connect(windBp).connect(windGain).connect(this.bedSum);
    this.sources.push(lfoA, lfoB);
    this.nodes.push(windBp, windGain, lfoADepth, lfoBDepth);

    // 2. Open-sky airfield sub rumble
    const skySrc = this.makeLoop(noise.brown, 0.63);
    const skyLp = ctx.createBiquadFilter();
    skyLp.type = "lowpass";
    skyLp.frequency.setValueAtTime(120, now);
    const skyGain = ctx.createGain();
    skyGain.gain.setValueAtTime(0.014, now);
    skySrc.connect(skyLp).connect(skyGain).connect(this.bedSum);
    this.nodes.push(skyLp, skyGain);

    // 3. Grass / tree shimmer
    const rustleSrc = this.makeLoop(noise.pink, 1.13);
    const rustleHp = ctx.createBiquadFilter();
    rustleHp.type = "highpass";
    rustleHp.frequency.setValueAtTime(2600, now);
    const rustleGain = ctx.createGain();
    rustleGain.gain.setValueAtTime(0.008, now);
    const rustleLfo = ctx.createOscillator();
    rustleLfo.type = "sine";
    rustleLfo.frequency.setValueAtTime(0.31, now);
    const rustleDepth = ctx.createGain();
    rustleDepth.gain.setValueAtTime(0.003, now);
    rustleLfo.connect(rustleDepth).connect(rustleGain.gain);
    rustleSrc.connect(rustleHp).connect(rustleGain).connect(this.bedSum);
    this.sources.push(rustleLfo);
    this.nodes.push(rustleHp, rustleGain, rustleDepth);

    // 4. Distant grandstand murmur
    const crowdSrc = this.makeLoop(noise.pink, 1.49);
    const crowdLp = ctx.createBiquadFilter();
    crowdLp.type = "lowpass";
    crowdLp.frequency.setValueAtTime(1100, now);
    const crowdBp = ctx.createBiquadFilter();
    crowdBp.type = "bandpass";
    crowdBp.frequency.setValueAtTime(780, now);
    crowdBp.Q.setValueAtTime(0.85, now);
    const crowdGain = ctx.createGain();
    crowdGain.gain.setValueAtTime(0.014, now);
    crowdSrc.connect(crowdLp).connect(crowdBp).connect(crowdGain).connect(this.bedSum);
    this.nodes.push(crowdLp, crowdBp, crowdGain);

    // 5. Subtle pit-lane electrical/generator hum
    const pitOscA = ctx.createOscillator();
    pitOscA.type = "sawtooth";
    pitOscA.frequency.setValueAtTime(110, now);
    const pitOscB = ctx.createOscillator();
    pitOscB.type = "sawtooth";
    pitOscB.frequency.setValueAtTime(165, now);
    const pitLp = ctx.createBiquadFilter();
    pitLp.type = "lowpass";
    pitLp.frequency.setValueAtTime(300, now);
    const pitGain = ctx.createGain();
    pitGain.gain.setValueAtTime(0.004, now);
    pitOscA.connect(pitLp);
    pitOscB.connect(pitLp);
    pitLp.connect(pitGain).connect(this.bedSum);
    this.sources.push(pitOscA, pitOscB);
    this.nodes.push(pitLp, pitGain);
  }

  private buildSuzukaBed(): void {
    const ctx = this.ctx;
    const noise = getNoiseBank(ctx);
    const now = ctx.currentTime;

    // 1. Denser, warmer Mie coastal air
    const airSrc = this.makeLoop(noise.pink, 0.29);
    const airBp = ctx.createBiquadFilter();
    airBp.type = "bandpass";
    airBp.frequency.setValueAtTime(260, now);
    airBp.Q.setValueAtTime(0.55, now);
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.02, now);
    const airLfo = ctx.createOscillator();
    airLfo.type = "sine";
    airLfo.frequency.setValueAtTime(0.06, now);
    const airDepth = ctx.createGain();
    airDepth.gain.setValueAtTime(0.006, now);
    airLfo.connect(airDepth).connect(airGain.gain);
    airSrc.connect(airBp).connect(airGain).connect(this.bedSum);
    this.sources.push(airLfo);
    this.nodes.push(airBp, airGain, airDepth);

    // 2. Populated two-layer grandstand swell
    const crowdLowSrc = this.makeLoop(noise.pink, 0.83);
    const crowdLowLp = ctx.createBiquadFilter();
    crowdLowLp.type = "lowpass";
    crowdLowLp.frequency.setValueAtTime(1550, now);
    const crowdLowGain = ctx.createGain();
    crowdLowGain.gain.setValueAtTime(0.02, now);

    const crowdHiSrc = this.makeLoop(noise.pink, 1.31);
    const crowdHiBp = ctx.createBiquadFilter();
    crowdHiBp.type = "bandpass";
    crowdHiBp.frequency.setValueAtTime(1950, now);
    crowdHiBp.Q.setValueAtTime(0.9, now);
    const crowdHiGain = ctx.createGain();
    crowdHiGain.gain.setValueAtTime(0.009, now);

    const swellLfo = ctx.createOscillator();
    swellLfo.type = "sine";
    swellLfo.frequency.setValueAtTime(0.04, now);
    const swellDepth = ctx.createGain();
    swellDepth.gain.setValueAtTime(0.006, now);
    swellLfo.connect(swellDepth).connect(crowdLowGain.gain);

    crowdLowSrc.connect(crowdLowLp).connect(crowdLowGain).connect(this.bedSum);
    crowdHiSrc.connect(crowdHiBp).connect(crowdHiGain).connect(this.bedSum);
    this.sources.push(swellLfo);
    this.nodes.push(crowdLowLp, crowdLowGain, crowdHiBp, crowdHiGain, swellDepth);

    // 3. Distant Suzuka Ferris wheel low mechanical hum (panned left)
    const wheelA = ctx.createOscillator();
    wheelA.type = "sawtooth";
    wheelA.frequency.setValueAtTime(48, now);
    const wheelB = ctx.createOscillator();
    wheelB.type = "sawtooth";
    wheelB.frequency.setValueAtTime(96, now);
    const wheelLp = ctx.createBiquadFilter();
    wheelLp.type = "lowpass";
    wheelLp.frequency.setValueAtTime(190, now);
    const wheelGain = ctx.createGain();
    wheelGain.gain.setValueAtTime(0.005, now);

    const wheelAm = ctx.createOscillator();
    wheelAm.type = "sine";
    wheelAm.frequency.setValueAtTime(1.05, now);
    const wheelAmDepth = ctx.createGain();
    wheelAmDepth.gain.setValueAtTime(0.0018, now);
    wheelAm.connect(wheelAmDepth).connect(wheelGain.gain);

    wheelA.connect(wheelLp);
    wheelB.connect(wheelLp);
    wheelLp.connect(wheelGain);
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(-0.55, now);
      wheelGain.connect(panner).connect(this.bedSum);
      this.nodes.push(panner);
    } else {
      wheelGain.connect(this.bedSum);
    }
    this.sources.push(wheelA, wheelB, wheelAm);
    this.nodes.push(wheelLp, wheelGain, wheelAmDepth);
  }

  private makeLoop(buffer: AudioBuffer, offsetSec: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(this.ctx.currentTime, offsetSec % Math.max(0.1, buffer.duration));
    this.sources.push(src);
    return src;
  }

  update(frame: AmbienceFrame, absSpeed: number): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;

    this.speedDuckGain.gain.setTargetAtTime(frame.speedDuck, now, 0.12);
    this.occlusionLp.frequency.setTargetAtTime(frame.occlusionLpHz, now, 0.09);
    this.bedEchoSend.gain.setTargetAtTime(frame.reverbSend, now, 0.08);
    // Feed the live car exterior sound into the concrete bridge echo!
    this.carEchoSend.gain.setTargetAtTime(frame.reverbSend * 0.42, now, 0.08);

    if (frame.justEnteredCrossover && absSpeed > 14) {
      this.triggerConcretePass(now, frame.crossoverPan, frame.underDeck, clamp(absSpeed / 94, 0.25, 1));
    }
  }

  private triggerConcretePass(now: number, pan: number, underDeck: boolean, speedScale: number): void {
    const ctx = this.ctx;
    const noise = getNoiseBank(ctx);

    // Sweeping concrete structure reflection whoosh
    const src = ctx.createBufferSource();
    src.buffer = noise.pink;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(300, now);
    bp.frequency.exponentialRampToValueAtTime(underDeck ? 1150 : 880, now + 0.22);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.62);
    bp.Q.setValueAtTime(1.3, now);

    const gain = ctx.createGain();
    const peak = (underDeck ? 0.14 : 0.085) * speedScale;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);

    const panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    src.connect(bp).connect(gain);
    if (panner) {
      panner.pan.setValueAtTime(clamp(pan, -0.7, 0.7), now);
      gain.connect(panner).connect(this.output);
    } else {
      gain.connect(this.output);
    }
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      gain.disconnect();
      panner?.disconnect();
    };
    src.start(now, 0.35, 0.72);

    // Extra 70 Hz concrete compression thump when diving underneath the bridge deck
    if (underDeck) {
      const thump = ctx.createOscillator();
      thump.type = "sine";
      thump.frequency.setValueAtTime(76, now);
      thump.frequency.exponentialRampToValueAtTime(42, now + 0.16);
      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(0.0001, now);
      tGain.gain.linearRampToValueAtTime(0.11 * speedScale, now + 0.015);
      tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      thump.connect(tGain).connect(this.output);
      thump.onended = () => {
        thump.disconnect();
        tGain.disconnect();
      };
      thump.start(now);
      thump.stop(now + 0.2);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const now = this.ctx.currentTime;
    for (const src of this.sources) {
      try {
        src.stop(now);
      } catch {
        // Already stopped.
      }
      src.disconnect();
    }
    this.sources.length = 0;
    for (const node of this.nodes) {
      node.disconnect();
    }
    this.nodes.length = 0;
  }
}

/** Synthesizes a 1.25 s concrete underpass/bridge echo impulse response. */
function createConcreteEchoIR(ctx: AudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.round(rate * 1.25);
  const preDelay = Math.round(rate * 0.024);
  const buffer = ctx.createBuffer(2, length, rate);
  let state = 0x91e10da5;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = preDelay; i < length; i += 1) {
      const t = (i - preDelay) / rate;
      const env = Math.exp(-3.4 * t);
      lp += 0.24 * (next() - lp);
      data[i] = lp * env * 0.65;
    }
  }
  return buffer;
}
