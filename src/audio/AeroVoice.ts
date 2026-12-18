import type { AeroFrame } from "./aero";
import { getNoiseBank } from "./Noise";
import { clamp } from "./params";

export interface AeroDestinations {
  readonly chase: AudioNode;
  readonly tcam: AudioNode;
  readonly chassis: AudioNode;
  readonly sfx: AudioNode;
}

/**
 * Procedural aerodynamic wind rush (decorrelated stereo Chase vs. helmet-muffled
 * mono T-Cam), buffeting, 232 Hz Venturi floor resonance with 200 km/h porpoising
 * envelope, ERS harvest/deploy whine, and DRS armed/disarmed cues.
 */
export class AeroVoice {
  // Wind gains
  private readonly windLowGain: GainNode;
  private readonly windMidGainL: GainNode;
  private readonly windMidGainR: GainNode;
  private readonly windHighGainL: GainNode;
  private readonly windHighGainR: GainNode;
  private readonly windMidPanL: StereoPannerNode | null;
  private readonly windMidPanR: StereoPannerNode | null;
  private readonly windHighPanL: StereoPannerNode | null;
  private readonly windHighPanR: StereoPannerNode | null;

  // T-Cam helmet wind + low buffet
  private readonly tcamWindGain: GainNode;
  private readonly tcamBuffetGain: GainNode;

  // Exterior buffeting + floor Venturi + porpoising AM
  private readonly buffetGain: GainNode;
  private readonly venturiFilter: BiquadFilterNode;
  private readonly venturiGain: GainNode;
  private readonly porpoiseOsc: OscillatorNode;
  private readonly porpoiseDepth: GainNode;

  // ERS harvest & deploy
  private readonly harvestOscA: OscillatorNode;
  private readonly harvestOscB: OscillatorNode;
  private readonly harvestGain: GainNode;
  private readonly deployOsc: OscillatorNode;
  private readonly deployGain: GainNode;

  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private readonly sfxBus: AudioNode;
  private disposed = false;

  constructor(
    private readonly ctx: AudioContext,
    destinations: AeroDestinations,
  ) {
    this.sfxBus = destinations.sfx;
    const noise = getNoiseBank(ctx);
    const now = ctx.currentTime;

    // 1. Sub-floor brown wind (mono centred, feeds both perspectives via chassis)
    const windLowSrc = this.makeLoop(noise.brown, 0.05);
    const windLowLp = ctx.createBiquadFilter();
    windLowLp.type = "lowpass";
    windLowLp.frequency.setValueAtTime(190, now);
    windLowLp.Q.setValueAtTime(0.7, now);
    const porpoiseBus = ctx.createGain();
    porpoiseBus.gain.setValueAtTime(1, now);
    this.windLowGain = ctx.createGain();
    this.windLowGain.gain.setValueAtTime(0.0001, now);
    windLowSrc.connect(windLowLp).connect(this.windLowGain).connect(porpoiseBus).connect(destinations.chassis);
    this.nodes.push(windLowLp, this.windLowGain, porpoiseBus);

    // 2. Chase wide stereo mid wind (decorrelated L/R pink loops)
    const midL = this.makeStereoWindBand(noise.pink, 0.21, "bandpass", 720, 0.75, 2300, 5, destinations.chase);
    const midR = this.makeStereoWindBand(noise.pink, 1.19, "bandpass", 720, 0.75, 2300, 5, destinations.chase);
    this.windMidGainL = midL.gain;
    this.windMidGainR = midR.gain;
    this.windMidPanL = midL.panner;
    this.windMidPanR = midR.panner;

    // 3. Chase wide stereo high wind hiss (decorrelated L/R white loops)
    const hiL = this.makeStereoWindBand(noise.white, 0.43, "highpass", 4500, 0.7, 8000, 3, destinations.chase);
    const hiR = this.makeStereoWindBand(noise.white, 1.41, "highpass", 4500, 0.7, 8000, 3, destinations.chase);
    this.windHighGainL = hiL.gain;
    this.windHighGainR = hiR.gain;
    this.windHighPanL = hiL.panner;
    this.windHighPanR = hiR.panner;

    // 4. T-Cam helmet-muffled mono wind + low-end shell buffet
    const tcamWindSrc = this.makeLoop(noise.pink, 0.77);
    const tcamWindLp = ctx.createBiquadFilter();
    tcamWindLp.type = "lowpass";
    tcamWindLp.frequency.setValueAtTime(1950, now);
    tcamWindLp.Q.setValueAtTime(0.7, now);
    this.tcamWindGain = ctx.createGain();
    this.tcamWindGain.gain.setValueAtTime(0.0001, now);
    tcamWindSrc.connect(tcamWindLp).connect(this.tcamWindGain).connect(destinations.tcam);

    const tcamBuffetSrc = this.makeLoop(noise.brown, 1.07);
    const tcamBuffetBp = ctx.createBiquadFilter();
    tcamBuffetBp.type = "bandpass";
    tcamBuffetBp.frequency.setValueAtTime(55, now);
    tcamBuffetBp.Q.setValueAtTime(1.4, now);
    this.tcamBuffetGain = ctx.createGain();
    this.tcamBuffetGain.gain.setValueAtTime(0.0001, now);
    tcamBuffetSrc.connect(tcamBuffetBp).connect(this.tcamBuffetGain).connect(destinations.tcam);
    this.nodes.push(tcamWindLp, this.tcamWindGain, tcamBuffetBp, this.tcamBuffetGain);

    // 5. Exterior aero buffeting
    const buffetSrc = this.makeLoop(noise.pink, 1.63);
    const buffetBp = ctx.createBiquadFilter();
    buffetBp.type = "bandpass";
    buffetBp.frequency.setValueAtTime(420, now);
    buffetBp.Q.setValueAtTime(1.4, now);
    this.buffetGain = ctx.createGain();
    this.buffetGain.gain.setValueAtTime(0.0001, now);
    buffetSrc.connect(buffetBp).connect(this.buffetGain).connect(destinations.chase);
    this.nodes.push(buffetBp, this.buffetGain);

    // 6. Venturi floor airflow + 232 Hz chassis mode + porpoising AM LFO
    const venturiSrc = this.makeLoop(noise.pink, 0.93);
    this.venturiFilter = ctx.createBiquadFilter();
    this.venturiFilter.type = "bandpass";
    this.venturiFilter.frequency.setValueAtTime(180, now);
    this.venturiFilter.Q.setValueAtTime(4.5, now);

    const chassisMode = ctx.createBiquadFilter();
    chassisMode.type = "peaking";
    chassisMode.frequency.setValueAtTime(232, now);
    chassisMode.Q.setValueAtTime(8, now);
    chassisMode.gain.setValueAtTime(6, now);

    this.venturiGain = ctx.createGain();
    this.venturiGain.gain.setValueAtTime(0.0001, now);

    this.porpoiseOsc = ctx.createOscillator();
    this.porpoiseOsc.type = "sine";
    this.porpoiseOsc.frequency.setValueAtTime(2.2, now);
    this.porpoiseDepth = ctx.createGain();
    this.porpoiseDepth.gain.setValueAtTime(0.0001, now);
    this.porpoiseOsc.connect(this.porpoiseDepth).connect(porpoiseBus.gain);

    venturiSrc.connect(this.venturiFilter).connect(chassisMode).connect(this.venturiGain).connect(porpoiseBus);
    this.sources.push(this.porpoiseOsc);
    this.nodes.push(this.venturiFilter, chassisMode, this.venturiGain, this.porpoiseDepth);

    // 7. ERS harvest (braking regen whine) + deploy (electric whine)
    this.harvestOscA = ctx.createOscillator();
    this.harvestOscA.type = "sawtooth";
    this.harvestOscA.frequency.setValueAtTime(600, now);
    this.harvestOscB = ctx.createOscillator();
    this.harvestOscB.type = "sawtooth";
    this.harvestOscB.frequency.setValueAtTime(600 * 1.0024, now);
    const harvestBp = ctx.createBiquadFilter();
    harvestBp.type = "bandpass";
    harvestBp.frequency.setValueAtTime(2400, now);
    harvestBp.Q.setValueAtTime(1.3, now);
    this.harvestGain = ctx.createGain();
    this.harvestGain.gain.setValueAtTime(0.0001, now);
    this.harvestOscA.connect(harvestBp);
    this.harvestOscB.connect(harvestBp);
    harvestBp.connect(this.harvestGain).connect(destinations.chassis);

    this.deployOsc = ctx.createOscillator();
    this.deployOsc.type = "sawtooth";
    this.deployOsc.frequency.setValueAtTime(2200, now);
    const deployBp = ctx.createBiquadFilter();
    deployBp.type = "bandpass";
    deployBp.frequency.setValueAtTime(3200, now);
    deployBp.Q.setValueAtTime(2.5, now);
    this.deployGain = ctx.createGain();
    this.deployGain.gain.setValueAtTime(0.0001, now);
    this.deployOsc.connect(deployBp).connect(this.deployGain).connect(destinations.chassis);

    this.sources.push(this.harvestOscA, this.harvestOscB, this.deployOsc);
    this.nodes.push(harvestBp, this.harvestGain, deployBp, this.deployGain);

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
    src.start(this.ctx.currentTime, offsetSec % Math.max(0.1, buffer.duration));
    this.sources.push(src);
    return src;
  }

  private makeStereoWindBand(
    buffer: AudioBuffer,
    offsetSec: number,
    primaryType: BiquadFilterType,
    primaryHz: number,
    primaryQ: number,
    accentHz: number,
    accentGainDb: number,
    destination: AudioNode,
  ): { gain: GainNode; panner: StereoPannerNode | null } {
    const now = this.ctx.currentTime;
    const src = this.makeLoop(buffer, offsetSec);
    const primary = this.ctx.createBiquadFilter();
    primary.type = primaryType;
    primary.frequency.setValueAtTime(primaryHz, now);
    primary.Q.setValueAtTime(primaryQ, now);

    const accent = this.ctx.createBiquadFilter();
    accent.type = primaryType === "highpass" ? "highshelf" : "peaking";
    accent.frequency.setValueAtTime(accentHz, now);
    accent.gain.setValueAtTime(accentGainDb, now);
    if (accent.type === "peaking") accent.Q.setValueAtTime(1.1, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);

    const panner = typeof this.ctx.createStereoPanner === "function" ? this.ctx.createStereoPanner() : null;
    src.connect(primary).connect(accent).connect(gain);
    if (panner) {
      gain.connect(panner).connect(destination);
      this.nodes.push(panner);
    } else {
      gain.connect(destination);
    }
    this.nodes.push(primary, accent, gain);
    return { gain, panner };
  }

  update(frame: AeroFrame): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;

    // 3-band wind + stereo pan
    this.windLowGain.gain.setTargetAtTime(frame.windLowGain, now, 0.05);
    const midPerCh = frame.windMidGain * 0.72;
    const hiPerCh = frame.windHighGain * 0.72;
    this.windMidGainL.gain.setTargetAtTime(midPerCh, now, 0.05);
    this.windMidGainR.gain.setTargetAtTime(midPerCh, now, 0.05);
    this.windHighGainL.gain.setTargetAtTime(hiPerCh, now, 0.05);
    this.windHighGainR.gain.setTargetAtTime(hiPerCh, now, 0.05);

    this.windMidPanL?.pan.setTargetAtTime(frame.panL, now, 0.04);
    this.windMidPanR?.pan.setTargetAtTime(frame.panR, now, 0.04);
    this.windHighPanL?.pan.setTargetAtTime(frame.panL, now, 0.04);
    this.windHighPanR?.pan.setTargetAtTime(frame.panR, now, 0.04);

    // T-Cam helmet wind & shell buffet
    this.tcamWindGain.gain.setTargetAtTime(frame.windMidGain * 0.65, now, 0.05);
    this.tcamBuffetGain.gain.setTargetAtTime(frame.buffetGain * 1.45, now, 0.05);

    // Exterior buffeting & floor resonance + porpoising AM
    this.buffetGain.gain.setTargetAtTime(frame.buffetGain, now, 0.04);
    this.venturiFilter.frequency.setTargetAtTime(frame.venturiHz, now, 0.05);
    this.venturiGain.gain.setTargetAtTime(frame.venturiGain, now, 0.05);
    this.porpoiseOsc.frequency.setTargetAtTime(frame.porpoiseRateHz, now, 0.06);
    this.porpoiseDepth.gain.setTargetAtTime(frame.porpoiseDepth * 0.45, now, 0.06);

    // ERS harvest & deploy
    this.harvestOscA.frequency.setTargetAtTime(frame.ersHarvestHz, now, 0.04);
    this.harvestOscB.frequency.setTargetAtTime(frame.ersHarvestHz * 1.0024, now, 0.04);
    this.harvestGain.gain.setTargetAtTime(frame.ersHarvestGain, now, 0.04);

    this.deployOsc.frequency.setTargetAtTime(frame.ersDeployHz, now, 0.05);
    this.deployGain.gain.setTargetAtTime(frame.ersDeployGain, now, 0.05);

    // DRS armed / disarmed edge cues
    if (frame.drsEdge === "armed") {
      this.playDrsCue(now, true);
    } else if (frame.drsEdge === "disarmed") {
      this.playDrsCue(now, false);
    }
  }

  private playDrsCue(now: number, armed: boolean): void {
    const scale = armed ? 1.0 : 0.7;
    const firstHz = armed ? 740 : 1110;
    const secondHz = armed ? 1110 : 740;

    // Aero flap air-burst
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = getNoiseBank(this.ctx).pink;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1600, now);
    bp.Q.setValueAtTime(2.0, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.08 * scale, now + 0.004);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    noiseSrc.connect(bp).connect(nGain).connect(this.sfxBus);
    noiseSrc.onended = () => {
      noiseSrc.disconnect();
      bp.disconnect();
      nGain.disconnect();
    };
    noiseSrc.start(now, 0.2, 0.07);

    // Two-note rising (armed) or falling (disarmed) telemetry chirp
    for (const [offset, hz] of [
      [0, firstHz],
      [0.045, secondHz],
    ] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(clamp(hz, 200, 4000), now + offset);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.075 * scale, now + offset + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.06);
      osc.connect(gain).connect(this.sfxBus);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now + offset);
      osc.stop(now + offset + 0.07);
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
