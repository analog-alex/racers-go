import { getNoiseBank } from "./Noise";
import { clamp } from "./params";
import {
  KERB_STRIPE_M,
  kerbPulseHarmonics,
  WHEELBASE_M,
  type SurfaceFrame,
} from "./surfaces";

const MAX_SURFACE_TRANSIENTS = 12;

export interface SurfaceDestinations {
  readonly chase: AudioNode;
  readonly tcam: AudioNode;
  readonly chassis: AudioNode;
}

/**
 * Procedural Web Audio synthesizer for asphalt tyre scrub, speed-invariant
 * cornering squeal, carbon-ceramic brake whine, lockup judder, speed-locked
 * two-axle kerb rumble, and grass/runoff/debris off-road textures.
 */
export class SurfaceVoice {
  private readonly exteriorOut: GainNode;
  private readonly exteriorTcamLp: BiquadFilterNode;
  private readonly exteriorTcamGain: GainNode;
  private readonly kerbChaseGain: GainNode;
  private readonly kerbChassisGain: GainNode;

  // Tyre scrub
  private readonly scrubBrownFilter: BiquadFilterNode;
  private readonly scrubGain: GainNode;

  // Cornering squeal (3 formants + wheel-rotation grain AM)
  private readonly squealFormantA: BiquadFilterNode;
  private readonly squealFormantB: BiquadFilterNode;
  private readonly squealBody: BiquadFilterNode;
  private readonly squealGrainOsc: OscillatorNode;
  private readonly squealGrainDepth: GainNode;
  private readonly squealGain: GainNode;
  private readonly squealPanner: StereoPannerNode | null;

  // Carbon-ceramic brake whine
  private readonly brakeOscA: OscillatorNode;
  private readonly brakeOscB: OscillatorNode;
  private readonly brakeOscC: OscillatorNode;
  private readonly brakeAirFilter: BiquadFilterNode;
  private readonly brakeGain: GainNode;

  // Lockup / flat-spot judder
  private readonly lockupJudderOsc: OscillatorNode;
  private readonly lockupGain: GainNode;

  // Speed-locked two-axle kerb rumble
  private readonly kerbFrontPulse: OscillatorNode;
  private readonly kerbRearPulse: OscillatorNode;
  private readonly kerbPulseMix: GainNode;
  private readonly kerbBedGain: GainNode;
  private readonly kerbPanner: StereoPannerNode | null;

  // Grass & runoff beds
  private readonly grassGain: GainNode;
  private readonly runoffGain: GainNode;

  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private activeTransients = 0;
  private gravelAcc = 0;
  private debrisAcc = 0;
  private randState = 0x7f4a7c15;
  private disposed = false;

  constructor(
    private readonly ctx: AudioContext,
    destinations: SurfaceDestinations,
  ) {
    const noise = getNoiseBank(ctx);
    const now = ctx.currentTime;

    // Exterior surface bus -> Chase (open) & T-Cam (helmet-filtered)
    this.exteriorOut = ctx.createGain();
    this.exteriorOut.gain.setValueAtTime(1, now);
    this.exteriorOut.connect(destinations.chase);

    this.exteriorTcamLp = ctx.createBiquadFilter();
    this.exteriorTcamLp.type = "lowpass";
    this.exteriorTcamLp.frequency.setValueAtTime(2200, now);
    this.exteriorTcamLp.Q.setValueAtTime(0.7, now);
    this.exteriorTcamGain = ctx.createGain();
    this.exteriorTcamGain.gain.setValueAtTime(0.45, now);
    this.exteriorOut.connect(this.exteriorTcamLp).connect(this.exteriorTcamGain).connect(destinations.tcam);

    // Kerb bus -> Chase (softer/dispersed) & Chassis (hard rigid-mount T-Cam conduction)
    this.kerbChaseGain = ctx.createGain();
    this.kerbChaseGain.gain.setValueAtTime(0.65, now);
    this.kerbChaseGain.connect(destinations.chase);

    this.kerbChassisGain = ctx.createGain();
    this.kerbChassisGain.gain.setValueAtTime(1.15, now);
    this.kerbChassisGain.connect(destinations.chassis);

    this.nodes.push(
      this.exteriorOut,
      this.exteriorTcamLp,
      this.exteriorTcamGain,
      this.kerbChaseGain,
      this.kerbChassisGain,
    );

    // 1. Asphalt tyre scrub
    const scrubBrown = this.makeLoop(noise.brown, 0.13);
    this.scrubBrownFilter = ctx.createBiquadFilter();
    this.scrubBrownFilter.type = "bandpass";
    this.scrubBrownFilter.frequency.setValueAtTime(170, now);
    this.scrubBrownFilter.Q.setValueAtTime(0.8, now);

    const scrubPink = this.makeLoop(noise.pink, 0.47);
    const scrubPinkFilter = ctx.createBiquadFilter();
    scrubPinkFilter.type = "bandpass";
    scrubPinkFilter.frequency.setValueAtTime(1250, now);
    scrubPinkFilter.Q.setValueAtTime(1.1, now);
    const scrubPinkMix = ctx.createGain();
    scrubPinkMix.gain.setValueAtTime(0.25, now);

    this.scrubGain = ctx.createGain();
    this.scrubGain.gain.setValueAtTime(0.0001, now);
    scrubBrown.connect(this.scrubBrownFilter).connect(this.scrubGain);
    scrubPink.connect(scrubPinkFilter).connect(scrubPinkMix).connect(this.scrubGain);
    this.scrubGain.connect(this.exteriorOut);
    this.nodes.push(this.scrubBrownFilter, scrubPinkFilter, scrubPinkMix, this.scrubGain);

    // 2. Cornering squeal (3 resonant formants + wheel-rotation grain AM)
    const squealNoise = this.makeLoop(noise.pink, 0.89);
    this.squealFormantA = ctx.createBiquadFilter();
    this.squealFormantA.type = "bandpass";
    this.squealFormantA.frequency.setValueAtTime(950, now);
    this.squealFormantA.Q.setValueAtTime(9, now);

    this.squealFormantB = ctx.createBiquadFilter();
    this.squealFormantB.type = "bandpass";
    this.squealFormantB.frequency.setValueAtTime(1760, now);
    this.squealFormantB.Q.setValueAtTime(15, now);
    const squealBMix = ctx.createGain();
    squealBMix.gain.setValueAtTime(0.45, now);

    this.squealBody = ctx.createBiquadFilter();
    this.squealBody.type = "bandpass";
    this.squealBody.frequency.setValueAtTime(500, now);
    this.squealBody.Q.setValueAtTime(7, now);
    const squealBodyMix = ctx.createGain();
    squealBodyMix.gain.setValueAtTime(0.3, now);

    const squealGrainBus = ctx.createGain();
    squealGrainBus.gain.setValueAtTime(0.85, now);
    this.squealGrainOsc = ctx.createOscillator();
    this.squealGrainOsc.type = "sine";
    this.squealGrainOsc.frequency.setValueAtTime(8, now);
    this.squealGrainDepth = ctx.createGain();
    this.squealGrainDepth.gain.setValueAtTime(0.15, now);
    this.squealGrainOsc.connect(this.squealGrainDepth).connect(squealGrainBus.gain);

    this.squealGain = ctx.createGain();
    this.squealGain.gain.setValueAtTime(0.0001, now);
    this.squealPanner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;

    squealNoise.connect(this.squealFormantA).connect(squealGrainBus);
    squealNoise.connect(this.squealFormantB).connect(squealBMix).connect(squealGrainBus);
    squealNoise.connect(this.squealBody).connect(squealBodyMix).connect(squealGrainBus);
    squealGrainBus.connect(this.squealGain);
    if (this.squealPanner) {
      this.squealGain.connect(this.squealPanner).connect(this.exteriorOut);
      this.nodes.push(this.squealPanner);
    } else {
      this.squealGain.connect(this.exteriorOut);
    }
    this.sources.push(this.squealGrainOsc);
    this.nodes.push(
      this.squealFormantA,
      this.squealFormantB,
      squealBMix,
      this.squealBody,
      squealBodyMix,
      squealGrainBus,
      this.squealGrainDepth,
      this.squealGain,
    );

    // 3. Carbon-ceramic brake whine
    this.brakeOscA = ctx.createOscillator();
    this.brakeOscA.type = "sine";
    this.brakeOscA.frequency.setValueAtTime(1400, now);

    this.brakeOscB = ctx.createOscillator();
    this.brakeOscB.type = "sine";
    this.brakeOscB.frequency.setValueAtTime(2100, now);
    const brakeBMix = ctx.createGain();
    brakeBMix.gain.setValueAtTime(0.3, now);

    this.brakeOscC = ctx.createOscillator();
    this.brakeOscC.type = "triangle";
    this.brakeOscC.frequency.setValueAtTime(700, now);
    const brakeCMix = ctx.createGain();
    brakeCMix.gain.setValueAtTime(0.12, now);

    const brakeAir = this.makeLoop(noise.pink, 1.11);
    this.brakeAirFilter = ctx.createBiquadFilter();
    this.brakeAirFilter.type = "bandpass";
    this.brakeAirFilter.frequency.setValueAtTime(2940, now);
    this.brakeAirFilter.Q.setValueAtTime(26, now);
    const brakeAirMix = ctx.createGain();
    brakeAirMix.gain.setValueAtTime(0.12, now);

    this.brakeGain = ctx.createGain();
    this.brakeGain.gain.setValueAtTime(0.0001, now);
    this.brakeOscA.connect(this.brakeGain);
    this.brakeOscB.connect(brakeBMix).connect(this.brakeGain);
    this.brakeOscC.connect(brakeCMix).connect(this.brakeGain);
    brakeAir.connect(this.brakeAirFilter).connect(brakeAirMix).connect(this.brakeGain);
    this.brakeGain.connect(this.exteriorOut);
    this.sources.push(this.brakeOscA, this.brakeOscB, this.brakeOscC);
    this.nodes.push(brakeBMix, brakeCMix, this.brakeAirFilter, brakeAirMix, this.brakeGain);

    // 4. Lockup / flat-spot scrub with wheel-frequency judder
    const lockBrown = this.makeLoop(noise.brown, 0.37);
    const lockLow = ctx.createBiquadFilter();
    lockLow.type = "bandpass";
    lockLow.frequency.setValueAtTime(420, now);
    lockLow.Q.setValueAtTime(2.2, now);

    const lockPink = this.makeLoop(noise.pink, 1.37);
    const lockHi = ctx.createBiquadFilter();
    lockHi.type = "bandpass";
    lockHi.frequency.setValueAtTime(1500, now);
    lockHi.Q.setValueAtTime(5, now);
    const lockHiMix = ctx.createGain();
    lockHiMix.gain.setValueAtTime(0.3, now);

    const lockJudderBus = ctx.createGain();
    lockJudderBus.gain.setValueAtTime(0.65, now);
    this.lockupJudderOsc = ctx.createOscillator();
    this.lockupJudderOsc.type = "sine";
    this.lockupJudderOsc.frequency.setValueAtTime(10, now);
    const lockJudderDepth = ctx.createGain();
    lockJudderDepth.gain.setValueAtTime(0.35, now);
    this.lockupJudderOsc.connect(lockJudderDepth).connect(lockJudderBus.gain);

    this.lockupGain = ctx.createGain();
    this.lockupGain.gain.setValueAtTime(0.0001, now);
    lockBrown.connect(lockLow).connect(lockJudderBus);
    lockPink.connect(lockHi).connect(lockHiMix).connect(lockJudderBus);
    lockJudderBus.connect(this.lockupGain).connect(this.exteriorOut);
    this.sources.push(this.lockupJudderOsc);
    this.nodes.push(lockLow, lockHi, lockHiMix, lockJudderBus, lockJudderDepth, this.lockupGain);

    // 5. Speed-locked two-axle kerb rumble (front + phase-rotated rear PeriodicWave)
    const kerbBrown = this.makeLoop(noise.brown, 0.71);
    const kerbLow = ctx.createBiquadFilter();
    kerbLow.type = "bandpass";
    kerbLow.frequency.setValueAtTime(95, now);
    kerbLow.Q.setValueAtTime(1.1, now);

    const kerbHollow = ctx.createBiquadFilter();
    kerbHollow.type = "bandpass";
    kerbHollow.frequency.setValueAtTime(470, now);
    kerbHollow.Q.setValueAtTime(5, now);
    const kerbHollowMix = ctx.createGain();
    kerbHollowMix.gain.setValueAtTime(0.28, now);

    const kerbPink = this.makeLoop(noise.pink, 0.23);
    const kerbEdge = ctx.createBiquadFilter();
    kerbEdge.type = "bandpass";
    kerbEdge.frequency.setValueAtTime(2400, now);
    kerbEdge.Q.setValueAtTime(2.5, now);
    const kerbEdgeMix = ctx.createGain();
    kerbEdgeMix.gain.setValueAtTime(0.1, now);

    this.kerbPulseMix = ctx.createGain();
    this.kerbPulseMix.gain.setValueAtTime(0.55, now);

    const frontTable = kerbPulseHarmonics(0, 12);
    const rearPhase = (2 * Math.PI * WHEELBASE_M) / KERB_STRIPE_M;
    const rearTable = kerbPulseHarmonics(rearPhase, 12);
    const frontWave = new PeriodicWave(ctx, { real: frontTable.real, imag: frontTable.imag });
    const rearWave = new PeriodicWave(ctx, { real: rearTable.real, imag: rearTable.imag });

    this.kerbFrontPulse = ctx.createOscillator();
    this.kerbFrontPulse.setPeriodicWave(frontWave);
    this.kerbFrontPulse.frequency.setValueAtTime(4, now);
    const frontDepth = ctx.createGain();
    frontDepth.gain.setValueAtTime(0.45, now);
    this.kerbFrontPulse.connect(frontDepth).connect(this.kerbPulseMix.gain);

    this.kerbRearPulse = ctx.createOscillator();
    this.kerbRearPulse.setPeriodicWave(rearWave);
    this.kerbRearPulse.frequency.setValueAtTime(4, now);
    const rearDepth = ctx.createGain();
    rearDepth.gain.setValueAtTime(0.32, now);
    this.kerbRearPulse.connect(rearDepth).connect(this.kerbPulseMix.gain);

    this.kerbBedGain = ctx.createGain();
    this.kerbBedGain.gain.setValueAtTime(0.0001, now);
    this.kerbPanner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;

    kerbBrown.connect(kerbLow).connect(this.kerbPulseMix);
    kerbBrown.connect(kerbHollow).connect(kerbHollowMix).connect(this.kerbPulseMix);
    kerbPink.connect(kerbEdge).connect(kerbEdgeMix).connect(this.kerbPulseMix);
    this.kerbPulseMix.connect(this.kerbBedGain);

    if (this.kerbPanner) {
      this.kerbBedGain.connect(this.kerbPanner);
      this.kerbPanner.connect(this.kerbChaseGain);
      this.kerbPanner.connect(this.kerbChassisGain);
      this.nodes.push(this.kerbPanner);
    } else {
      this.kerbBedGain.connect(this.kerbChaseGain);
      this.kerbBedGain.connect(this.kerbChassisGain);
    }
    this.sources.push(this.kerbFrontPulse, this.kerbRearPulse);
    this.nodes.push(
      kerbLow,
      kerbHollow,
      kerbHollowMix,
      kerbEdge,
      kerbEdgeMix,
      this.kerbPulseMix,
      frontDepth,
      rearDepth,
      this.kerbBedGain,
    );

    // 6. Grass bed (brown LP + pink BP + 9 Hz clump modulation)
    const grassBrown = this.makeLoop(noise.brown, 1.53);
    const grassLow = ctx.createBiquadFilter();
    grassLow.type = "lowpass";
    grassLow.frequency.setValueAtTime(210, now);
    grassLow.Q.setValueAtTime(0.7, now);

    const grassPink = this.makeLoop(noise.pink, 0.61);
    const grassHigh = ctx.createBiquadFilter();
    grassHigh.type = "bandpass";
    grassHigh.frequency.setValueAtTime(1900, now);
    grassHigh.Q.setValueAtTime(0.9, now);
    const grassHighMix = ctx.createGain();
    grassHighMix.gain.setValueAtTime(0.35, now);

    const grassClumpBus = ctx.createGain();
    grassClumpBus.gain.setValueAtTime(0.8, now);
    const grassLfo = ctx.createOscillator();
    grassLfo.type = "sine";
    grassLfo.frequency.setValueAtTime(9, now);
    const grassLfoDepth = ctx.createGain();
    grassLfoDepth.gain.setValueAtTime(0.2, now);
    grassLfo.connect(grassLfoDepth).connect(grassClumpBus.gain);

    this.grassGain = ctx.createGain();
    this.grassGain.gain.setValueAtTime(0.0001, now);
    grassBrown.connect(grassLow).connect(grassClumpBus);
    grassPink.connect(grassHigh).connect(grassHighMix).connect(grassClumpBus);
    grassClumpBus.connect(this.grassGain).connect(this.exteriorOut);
    this.sources.push(grassLfo);
    this.nodes.push(grassLow, grassHigh, grassHighMix, grassClumpBus, grassLfoDepth, this.grassGain);

    // 7. Runoff paint / gravel bed
    const runoffNoise = this.makeLoop(noise.brown, 1.79);
    const runoffFilter = ctx.createBiquadFilter();
    runoffFilter.type = "bandpass";
    runoffFilter.frequency.setValueAtTime(640, now);
    runoffFilter.Q.setValueAtTime(1.4, now);
    this.runoffGain = ctx.createGain();
    this.runoffGain.gain.setValueAtTime(0.0001, now);
    runoffNoise.connect(runoffFilter).connect(this.runoffGain).connect(this.exteriorOut);
    this.nodes.push(runoffFilter, this.runoffGain);

    for (const src of this.sources) {
      if (src instanceof OscillatorNode) {
        src.start(now);
      }
    }
  }

  private makeLoop(buffer: AudioBuffer, offsetSec: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const offset = offsetSec % Math.max(0.1, buffer.duration);
    src.start(this.ctx.currentTime, offset);
    this.sources.push(src);
    return src;
  }

  private nextRand(): number {
    this.randState = (Math.imul(this.randState, 1664525) + 1013904223) >>> 0;
    return this.randState / 4294967296;
  }

  update(frame: SurfaceFrame, dt: number): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;

    // Asphalt scrub
    this.scrubBrownFilter.frequency.setTargetAtTime(frame.scrubHz, now, 0.04);
    this.scrubGain.gain.setTargetAtTime(frame.scrubGain, now, 0.04);

    // Cornering squeal
    const sqTau = frame.squealGain > 0.005 ? 0.025 : 0.055;
    this.squealFormantA.frequency.setTargetAtTime(frame.squealHz, now, 0.035);
    this.squealFormantB.frequency.setTargetAtTime(frame.squealHz * 1.86, now, 0.035);
    this.squealBody.frequency.setTargetAtTime(frame.squealHz * 0.52, now, 0.035);
    this.squealGrainOsc.frequency.setTargetAtTime(Math.max(3, frame.wheelHz), now, 0.04);
    this.squealGain.gain.setTargetAtTime(frame.squealGain, now, sqTau);
    this.squealPanner?.pan.setTargetAtTime(frame.squealPan, now, 0.04);

    // Carbon-ceramic brake whine
    this.brakeOscA.frequency.setTargetAtTime(frame.brakeWhineHz, now, 0.035);
    this.brakeOscB.frequency.setTargetAtTime(frame.brakeWhineHz * 1.5, now, 0.035);
    this.brakeOscC.frequency.setTargetAtTime(frame.brakeWhineHz * 0.5, now, 0.035);
    this.brakeAirFilter.frequency.setTargetAtTime(clamp(frame.brakeWhineHz * 2.1, 600, 7200), now, 0.035);
    this.brakeGain.gain.setTargetAtTime(frame.brakeWhineGain, now, 0.025);

    // Lockup judder
    this.lockupJudderOsc.frequency.setTargetAtTime(Math.max(6, frame.wheelHz * 0.5), now, 0.03);
    this.lockupGain.gain.setTargetAtTime(frame.lockupGain, now, 0.03);

    // Speed-locked kerb pulse train
    this.kerbFrontPulse.frequency.setTargetAtTime(frame.stripeHz, now, 0.02);
    this.kerbRearPulse.frequency.setTargetAtTime(frame.stripeHz, now, 0.02);
    this.kerbBedGain.gain.setTargetAtTime(frame.kerbBedGain, now, 0.015);
    this.kerbPanner?.pan.setTargetAtTime(frame.surfacePan, now, 0.03);

    // Grass & runoff beds
    this.grassGain.gain.setTargetAtTime(frame.grassGain, now, 0.045);
    this.runoffGain.gain.setTargetAtTime(frame.runoffGain, now, 0.045);

    // Discrete surface impacts
    if (frame.kerbEnter) {
      this.triggerKerbThud(now, 0.16 * Math.max(0.5, frame.kerbCoverage), frame.surfacePan);
    } else if (frame.kerbExit) {
      this.triggerKerbThud(now, 0.08, frame.surfacePan);
    }
    if (frame.offroadEnter) {
      this.triggerOffroadThud(now, frame.surfacePan);
    }

    // Poisson granular gravel ticks on runoff
    if (frame.gravelRate > 0) {
      this.gravelAcc += dt * frame.gravelRate;
      if (this.gravelAcc >= 1) {
        this.gravelAcc -= Math.floor(this.gravelAcc);
        this.triggerGravelGrain(now, (this.nextRand() * 2 - 1) * 0.45);
      }
    } else {
      this.gravelAcc = 0;
    }

    // Outward-thrown off-road debris scatter
    if (frame.debrisRate > 0) {
      this.debrisAcc += dt * frame.debrisRate;
      if (this.debrisAcc >= 1) {
        this.debrisAcc -= Math.floor(this.debrisAcc);
        const outwardPan = -Math.sign(frame.surfacePan || 1) * (0.2 + this.nextRand() * 0.4);
        this.triggerDebrisBurst(now, outwardPan);
      }
    } else {
      this.debrisAcc = 0;
    }
  }

  private triggerKerbThud(now: number, level: number, pan: number): void {
    if (this.activeTransients >= MAX_SURFACE_TRANSIENTS) return;
    this.activeTransients += 1;

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.07);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    const panner = typeof this.ctx.createStereoPanner === "function" ? this.ctx.createStereoPanner() : null;
    osc.connect(gain);
    if (panner) {
      panner.pan.setValueAtTime(clamp(pan, -0.7, 0.7), now);
      gain.connect(panner);
      panner.connect(this.kerbChaseGain);
      panner.connect(this.kerbChassisGain);
    } else {
      gain.connect(this.kerbChaseGain);
      gain.connect(this.kerbChassisGain);
    }

    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      panner?.disconnect();
      this.activeTransients = Math.max(0, this.activeTransients - 1);
    };
    osc.start(now);
    osc.stop(now + 0.095);
  }

  private triggerOffroadThud(now: number, pan: number): void {
    if (this.activeTransients >= MAX_SURFACE_TRANSIENTS) return;
    this.activeTransients += 1;

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(72, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    const panner = typeof this.ctx.createStereoPanner === "function" ? this.ctx.createStereoPanner() : null;
    osc.connect(gain);
    if (panner) {
      panner.pan.setValueAtTime(clamp(pan, -0.6, 0.6), now);
      gain.connect(panner).connect(this.kerbChassisGain);
    } else {
      gain.connect(this.kerbChassisGain);
    }
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      panner?.disconnect();
      this.activeTransients = Math.max(0, this.activeTransients - 1);
    };
    osc.start(now);
    osc.stop(now + 0.12);
  }

  private triggerGravelGrain(now: number, pan: number): void {
    if (this.activeTransients >= MAX_SURFACE_TRANSIENTS) return;
    this.activeTransients += 1;

    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBank(this.ctx).brown;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1800 + this.nextRand() * 2400, now);
    filter.Q.setValueAtTime(2.0, now);

    const dur = 0.006 + this.nextRand() * 0.008;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.02 + this.nextRand() * 0.03, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const panner = typeof this.ctx.createStereoPanner === "function" ? this.ctx.createStereoPanner() : null;
    src.connect(filter).connect(gain);
    if (panner) {
      panner.pan.setValueAtTime(clamp(pan, -0.6, 0.6), now);
      gain.connect(panner).connect(this.exteriorOut);
    } else {
      gain.connect(this.exteriorOut);
    }
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      panner?.disconnect();
      this.activeTransients = Math.max(0, this.activeTransients - 1);
    };
    src.start(now, this.nextRand() * 1.6, dur + 0.008);
  }

  private triggerDebrisBurst(now: number, pan: number): void {
    if (this.activeTransients >= MAX_SURFACE_TRANSIENTS) return;
    this.activeTransients += 1;

    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBank(this.ctx).brown;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(340 + this.nextRand() * 540, now);
    filter.Q.setValueAtTime(1.6, now);

    const dur = 0.075 + this.nextRand() * 0.07;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.035 + this.nextRand() * 0.045, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const panner = typeof this.ctx.createStereoPanner === "function" ? this.ctx.createStereoPanner() : null;
    src.connect(filter).connect(gain);
    if (panner) {
      panner.pan.setValueAtTime(clamp(pan, -0.7, 0.7), now);
      gain.connect(panner).connect(this.exteriorOut);
    } else {
      gain.connect(this.exteriorOut);
    }
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      panner?.disconnect();
      this.activeTransients = Math.max(0, this.activeTransients - 1);
    };
    src.start(now, this.nextRand() * 1.4, dur + 0.01);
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
