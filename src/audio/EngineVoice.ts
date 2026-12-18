import type { DrivetrainFrame } from "./Drivetrain";
import { getNoiseBank } from "./Noise";
import { clamp, lerp, makeSaturationCurve, pulseHarmonics, type EngineSpec } from "./params";

const MAX_TRANSIENTS = 6;
const LIMITER_CURVE_SAMPLES = 256;
const LIMITER_WINDOW_SEC = 0.24;

/**
 * Procedural F1 powertrain synthesizer.
 *
 * Uses firing-order-weighted, random-phase PeriodicWave oscillators with a
 * detuned second bank, asymmetric exhaust saturation, dynamic highpass,
 * resonant exhaust formants, load-dependent lowpass (overrun vs full load),
 * straight-cut gearbox whine, intake/combustion grit, and per-car turbo/ERS
 * or classic GP velocity-stack honk.
 */
export class EngineVoice {
  private readonly output: GainNode;
  private readonly exhaustBodyGain: GainNode;
  private readonly engineGateGain: GainNode;
  private readonly limiterGain: GainNode;
  private readonly perspectiveFilter: BiquadFilterNode;
  private readonly dynamicHp: BiquadFilterNode;
  private readonly loadLp: BiquadFilterNode;
  private readonly shaper: WaveShaperNode;
  private readonly driveGain: GainNode;

  private readonly oscDark: OscillatorNode;
  private readonly oscMid: OscillatorNode;
  private readonly oscBright: OscillatorNode;
  private readonly oscDetune: OscillatorNode;
  private readonly gainDark: GainNode;
  private readonly gainMid: GainNode;
  private readonly gainBright: GainNode;
  private readonly gainDetune: GainNode;

  private readonly intakeNoise: AudioBufferSourceNode;
  private readonly intakeFilter: BiquadFilterNode;
  private readonly intakeGain: GainNode;

  private readonly gritNoise: AudioBufferSourceNode;
  private readonly gritFilter: BiquadFilterNode;
  private readonly gritGain: GainNode;

  private readonly gearOsc: OscillatorNode;
  private readonly gearFilter: BiquadFilterNode;
  private readonly gearGain: GainNode;

  private readonly turboOscA?: OscillatorNode;
  private readonly turboOscB?: OscillatorNode;
  private readonly turboFilter?: BiquadFilterNode;
  private readonly turboGain?: GainNode;

  private readonly ersOsc?: OscillatorNode;
  private readonly ersFilter?: BiquadFilterNode;
  private readonly ersGain?: GainNode;

  private readonly honkOsc?: OscillatorNode;
  private readonly honkFilter?: BiquadFilterNode;
  private readonly honkGain?: GainNode;

  private readonly limiterCurve = new Float32Array(LIMITER_CURVE_SAMPLES);
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private activeTransients = 0;
  private nextLimiterSchedule = 0;
  private limiterActive = false;
  private crackleAccumulator = 0;
  private randState: number;
  private onboard = false;
  private disposed = false;

  constructor(
    private readonly ctx: AudioContext,
    private readonly spec: EngineSpec,
    destination: AudioNode,
    onboard: boolean,
  ) {
    this.onboard = onboard;
    this.randState = spec.waveSeed ^ 0x9e3779b9;
    const noise = getNoiseBank(ctx);
    const now = ctx.currentTime;
    const baseHz = spec.idleRpm / 60;
    const firingOrder = spec.cylinders / 2;
    const harmonics = 36;

    // Master engine output chain
    this.output = ctx.createGain();
    this.output.gain.setValueAtTime(1, now);
    this.output.connect(destination);

    this.perspectiveFilter = ctx.createBiquadFilter();
    this.perspectiveFilter.type = "lowpass";
    this.perspectiveFilter.frequency.setValueAtTime(onboard ? 6200 : 11500, now);
    this.perspectiveFilter.Q.setValueAtTime(0.7, now);
    this.perspectiveFilter.connect(this.output);

    this.exhaustBodyGain = ctx.createGain();
    this.exhaustBodyGain.gain.setValueAtTime(onboard ? 0.72 : 1.0, now);
    this.exhaustBodyGain.connect(this.perspectiveFilter);

    this.limiterGain = ctx.createGain();
    this.limiterGain.gain.setValueAtTime(1, now);
    this.limiterGain.connect(this.exhaustBodyGain);

    this.engineGateGain = ctx.createGain();
    this.engineGateGain.gain.setValueAtTime(0.28, now);
    this.engineGateGain.connect(this.limiterGain);

    this.loadLp = ctx.createBiquadFilter();
    this.loadLp.type = "lowpass";
    this.loadLp.frequency.setValueAtTime(1400, now);
    this.loadLp.Q.setValueAtTime(0.9, now);
    this.loadLp.connect(this.engineGateGain);

    // Exhaust formant chain (peaking filters in series for resonant pipe character)
    let formantHead: AudioNode = this.loadLp;
    for (let i = spec.formants.length - 1; i >= 0; i -= 1) {
      const f = spec.formants[i];
      const filter = ctx.createBiquadFilter();
      filter.type = "peaking";
      filter.frequency.setValueAtTime(f.frequency, now);
      filter.Q.setValueAtTime(f.q, now);
      filter.gain.setValueAtTime(f.gainDb, now);
      filter.connect(formantHead);
      formantHead = filter;
      this.nodes.push(filter);
    }

    this.dynamicHp = ctx.createBiquadFilter();
    this.dynamicHp.type = "highpass";
    this.dynamicHp.frequency.setValueAtTime(55, now);
    this.dynamicHp.Q.setValueAtTime(0.7, now);
    this.dynamicHp.connect(formantHead);

    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = makeSaturationCurve(spec.saturationBase + spec.saturationLoad * 0.5);
    this.shaper.oversample = "2x";
    this.shaper.connect(this.dynamicHp);

    this.driveGain = ctx.createGain();
    this.driveGain.gain.setValueAtTime(0.65, now);
    this.driveGain.connect(this.shaper);

    // 3 load-tilted PeriodicWave oscillators + detuned multi-cylinder partner
    const darkTable = pulseHarmonics(harmonics, spec.waveTiltDark, firingOrder, spec.waveSpreadDark, spec.waveSeed);
    const midTable = pulseHarmonics(harmonics, spec.waveTiltMid, firingOrder, spec.waveSpreadMid, spec.waveSeed + 17);
    const brightTable = pulseHarmonics(harmonics, spec.waveTiltBright, firingOrder, spec.waveSpreadBright, spec.waveSeed + 41);

    const waveDark = new PeriodicWave(ctx, { real: darkTable.real, imag: darkTable.imag, disableNormalization: true });
    const waveMid = new PeriodicWave(ctx, { real: midTable.real, imag: midTable.imag, disableNormalization: true });
    const waveBright = new PeriodicWave(ctx, { real: brightTable.real, imag: brightTable.imag, disableNormalization: true });

    this.oscDark = ctx.createOscillator();
    this.oscDark.setPeriodicWave(waveDark);
    this.oscDark.frequency.setValueAtTime(baseHz, now);
    this.gainDark = ctx.createGain();
    this.gainDark.gain.setValueAtTime(0.65, now);
    this.oscDark.connect(this.gainDark).connect(this.driveGain);

    this.oscMid = ctx.createOscillator();
    this.oscMid.setPeriodicWave(waveMid);
    this.oscMid.frequency.setValueAtTime(baseHz, now);
    this.gainMid = ctx.createGain();
    this.gainMid.gain.setValueAtTime(0.45, now);
    this.oscMid.connect(this.gainMid).connect(this.driveGain);

    this.oscBright = ctx.createOscillator();
    this.oscBright.setPeriodicWave(waveBright);
    this.oscBright.frequency.setValueAtTime(baseHz, now);
    this.gainBright = ctx.createGain();
    this.gainBright.gain.setValueAtTime(0.05, now);
    this.oscBright.connect(this.gainBright).connect(this.driveGain);

    this.oscDetune = ctx.createOscillator();
    this.oscDetune.setPeriodicWave(waveMid);
    this.oscDetune.frequency.setValueAtTime(baseHz * spec.detuneRatio, now);
    this.gainDetune = ctx.createGain();
    this.gainDetune.gain.setValueAtTime(0.32, now);
    this.oscDetune.connect(this.gainDetune).connect(this.driveGain);

    // Intake / airbox roar (louder in T-cam)
    this.intakeNoise = ctx.createBufferSource();
    this.intakeNoise.buffer = noise.pink;
    this.intakeNoise.loop = true;
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = "bandpass";
    this.intakeFilter.frequency.setValueAtTime(spec.intakeBaseHz, now);
    this.intakeFilter.Q.setValueAtTime(1.1, now);
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.setValueAtTime(0.04, now);
    this.intakeNoise.connect(this.intakeFilter).connect(this.intakeGain).connect(this.output);

    // Combustion grit tied to firing fundamental
    this.gritNoise = ctx.createBufferSource();
    this.gritNoise.buffer = noise.white;
    this.gritNoise.loop = true;
    this.gritFilter = ctx.createBiquadFilter();
    this.gritFilter.type = "bandpass";
    this.gritFilter.frequency.setValueAtTime(baseHz * firingOrder, now);
    this.gritFilter.Q.setValueAtTime(2.0, now);
    this.gritGain = ctx.createGain();
    this.gritGain.gain.setValueAtTime(0.01, now);
    this.gritNoise.connect(this.gritFilter).connect(this.gritGain).connect(this.engineGateGain);

    // Straight-cut gearbox whine (pitch tracks wheel/output shaft speed)
    this.gearOsc = ctx.createOscillator();
    this.gearOsc.type = "sawtooth";
    this.gearOsc.frequency.setValueAtTime(420, now);
    this.gearFilter = ctx.createBiquadFilter();
    this.gearFilter.type = "bandpass";
    this.gearFilter.frequency.setValueAtTime(1800, now);
    this.gearFilter.Q.setValueAtTime(9.5, now);
    this.gearGain = ctx.createGain();
    this.gearGain.gain.setValueAtTime(0.001, now);
    this.gearOsc.connect(this.gearFilter).connect(this.gearGain).connect(this.output);

    this.sources.push(
      this.oscDark,
      this.oscMid,
      this.oscBright,
      this.oscDetune,
      this.intakeNoise,
      this.gritNoise,
      this.gearOsc,
    );

    // Turbo spool whistle (V6 turbo-hybrids)
    if (spec.hasTurbo && spec.turboGain > 0) {
      this.turboOscA = ctx.createOscillator();
      this.turboOscA.type = "sine";
      this.turboOscA.frequency.setValueAtTime(spec.turboBaseHz, now);
      this.turboOscB = ctx.createOscillator();
      this.turboOscB.type = "sine";
      this.turboOscB.frequency.setValueAtTime(spec.turboBaseHz * 1.0042, now);
      this.turboFilter = ctx.createBiquadFilter();
      this.turboFilter.type = "bandpass";
      this.turboFilter.frequency.setValueAtTime(spec.turboBaseHz, now);
      this.turboFilter.Q.setValueAtTime(5.5, now);
      this.turboGain = ctx.createGain();
      this.turboGain.gain.setValueAtTime(0.001, now);
      this.turboOscA.connect(this.turboFilter);
      this.turboOscB.connect(this.turboFilter);
      this.turboFilter.connect(this.turboGain).connect(this.output);
      this.sources.push(this.turboOscA, this.turboOscB);
    }

    // MGU-K / ERS electric whine
    if (spec.hasErs && spec.ersGain > 0) {
      this.ersOsc = ctx.createOscillator();
      this.ersOsc.type = "sine";
      this.ersOsc.frequency.setValueAtTime(baseHz * spec.ersOrder, now);
      this.ersFilter = ctx.createBiquadFilter();
      this.ersFilter.type = "bandpass";
      this.ersFilter.frequency.setValueAtTime(baseHz * spec.ersOrder, now);
      this.ersFilter.Q.setValueAtTime(6.0, now);
      this.ersGain = ctx.createGain();
      this.ersGain.gain.setValueAtTime(0.001, now);
      this.ersOsc.connect(this.ersFilter).connect(this.ersGain).connect(this.output);
      this.sources.push(this.ersOsc);
    }

    // Classic GP velocity-stack induction honk (naturally aspirated V10/V12)
    if (spec.velocityStackHonkGain > 0) {
      this.honkOsc = ctx.createOscillator();
      this.honkOsc.type = "sawtooth";
      this.honkOsc.frequency.setValueAtTime(baseHz * 2, now);
      this.honkFilter = ctx.createBiquadFilter();
      this.honkFilter.type = "bandpass";
      this.honkFilter.frequency.setValueAtTime(baseHz * 2.3, now);
      this.honkFilter.Q.setValueAtTime(11, now);
      this.honkGain = ctx.createGain();
      this.honkGain.gain.setValueAtTime(0.001, now);
      this.honkOsc.connect(this.honkFilter).connect(this.honkGain).connect(this.output);
      this.sources.push(this.honkOsc);
    }

    for (const source of this.sources) {
      source.start(now);
    }
  }

  private nextRand(): number {
    this.randState = (Math.imul(this.randState, 1664525) + 1013904223) >>> 0;
    return this.randState / 4294967296;
  }

  setOnboard(onboard: boolean, immediate = false): void {
    if (this.disposed) return;
    if (this.onboard === onboard && !immediate) return;
    this.onboard = onboard;
    const now = this.ctx.currentTime;
    const targetCutoff = onboard ? 6200 : 11500;
    const targetBody = onboard ? 0.72 : 1.0;
    if (immediate) {
      this.perspectiveFilter.frequency.setValueAtTime(targetCutoff, now);
      this.exhaustBodyGain.gain.setValueAtTime(targetBody, now);
    } else {
      this.perspectiveFilter.frequency.setTargetAtTime(targetCutoff, now, 0.04);
      this.exhaustBodyGain.gain.setTargetAtTime(targetBody, now, 0.04);
    }
  }

  update(frame: DrivetrainFrame, absSpeed: number, braking: boolean, dt: number): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const { spec } = this;
    const firingOrder = spec.cylinders / 2;

    // Slight pitch flutter while pinned on the rev limiter.
    const flutter = frame.limiter ? 1 + (this.nextRand() * 2 - 1) * 0.007 : 1;
    const crankHz = Math.max(20, frame.crankHz * flutter);

    this.oscDark.frequency.setTargetAtTime(crankHz, now, 0.018);
    this.oscMid.frequency.setTargetAtTime(crankHz, now, 0.018);
    this.oscBright.frequency.setTargetAtTime(crankHz, now, 0.018);
    this.oscDetune.frequency.setTargetAtTime(crankHz * spec.detuneRatio, now, 0.018);

    // Load-tilted harmonic blend: dark on overrun, bright under full power.
    const load = frame.load;
    const rpmNorm = frame.rpmNorm;
    this.gainDark.gain.setTargetAtTime(lerp(0.75, 0.22, load), now, 0.025);
    this.gainMid.gain.setTargetAtTime(lerp(0.35, 0.55, load), now, 0.025);
    this.gainBright.gain.setTargetAtTime(lerp(0.04, 0.72, load * (0.35 + 0.65 * rpmNorm)), now, 0.025);
    this.gainDetune.gain.setTargetAtTime(lerp(0.24, 0.42, load), now, 0.025);

    // Saturation drive scales with throttle load.
    this.driveGain.gain.setTargetAtTime(lerp(0.55, 1.35, load), now, 0.03);

    // Dynamic highpass keeps the fundamental from booming at high RPM.
    this.dynamicHp.frequency.setTargetAtTime(42 + 210 * rpmNorm * rpmNorm, now, 0.035);

    // Load-dependent lowpass: 1.1 kHz overrun -> 6.2 kHz full load.
    const lpTarget = frame.overrun
      ? lerp(1050, 1550, rpmNorm)
      : lerp(1350, 6400, clamp(load * 0.75 + rpmNorm * 0.35, 0, 1));
    this.loadLp.frequency.setTargetAtTime(lpTarget, now, 0.03);

    // Main engine body level with upshift ignition cut.
    const baseBodyGain = lerp(0.18, 0.42, clamp(0.25 + load * 0.55 + rpmNorm * 0.2, 0, 1));
    const overrunScale = frame.overrun ? 0.76 : 1.0;
    const targetGate = frame.cutRemaining > 0 ? baseBodyGain * spec.cutFloor : baseBodyGain * overrunScale;
    const gateTau = frame.cutRemaining > 0 ? 0.005 : 0.022;
    this.engineGateGain.gain.setTargetAtTime(targetGate, now, gateTau);

    // Irregular cylinder-cut rev limiter stutter.
    if (frame.limiter) {
      if (!this.limiterActive || now >= this.nextLimiterSchedule - 0.03) {
        this.scheduleLimiterWindow(now);
        this.limiterActive = true;
      }
    } else if (this.limiterActive) {
      this.limiterActive = false;
      this.limiterGain.gain.cancelScheduledValues(now);
      this.limiterGain.gain.setTargetAtTime(1, now, 0.02);
    }

    // Airbox / intake noise (stronger inside T-cam right beside the airbox).
    const intakePerspective = this.onboard ? 1.55 : 0.8;
    const intakeDriver = spec.hasTurbo ? frame.boost : load;
    const intakeHz = spec.intakeBaseHz * (0.65 + 0.8 * intakeDriver + 0.25 * rpmNorm);
    this.intakeFilter.frequency.setTargetAtTime(clamp(intakeHz, 280, 5800), now, 0.035);
    this.intakeGain.gain.setTargetAtTime(
      (0.025 + spec.intakeGain * intakeDriver * (0.35 + 0.65 * rpmNorm)) * intakePerspective,
      now,
      0.035,
    );

    // Combustion grit noise
    this.gritFilter.frequency.setTargetAtTime(clamp(crankHz * firingOrder, 120, 4200), now, 0.03);
    this.gritGain.gain.setTargetAtTime(frame.overrun ? 0.008 : 0.015 + load * 0.085 * rpmNorm, now, 0.03);

    // Straight-cut gearbox whine (stronger in T-cam)
    const speedNorm = clamp(absSpeed / 94, 0, 1);
    const meshHz = clamp((crankHz / Math.max(1, frame.overallRatio)) * 22 * 4 + 260, 260, 6800);
    const gearPerspective = this.onboard ? 2.1 : 0.75;
    this.gearOsc.frequency.setTargetAtTime(meshHz, now, 0.03);
    this.gearFilter.frequency.setTargetAtTime(meshHz, now, 0.03);
    this.gearGain.gain.setTargetAtTime(
      spec.gearWhineGain * speedNorm * (0.4 + 0.6 * load) * gearPerspective,
      now,
      0.04,
    );

    // Turbo spool whistle
    if (this.turboOscA && this.turboOscB && this.turboFilter && this.turboGain) {
      const boostPow = Math.pow(frame.boost, 0.75);
      const turboHz = spec.turboBaseHz + spec.turboSpanHz * boostPow;
      this.turboOscA.frequency.setTargetAtTime(turboHz, now, 0.04);
      this.turboOscB.frequency.setTargetAtTime(turboHz * 1.0042, now, 0.04);
      this.turboFilter.frequency.setTargetAtTime(turboHz, now, 0.04);
      this.turboGain.gain.setTargetAtTime(
        (0.004 + spec.turboGain * Math.pow(frame.boost, 1.35)) * (this.onboard ? 1.25 : 0.9),
        now,
        0.04,
      );
    }

    // MGU-K / ERS whine (deploy under power, regen glide under braking)
    if (this.ersOsc && this.ersFilter && this.ersGain) {
      const ersHz = clamp(crankHz * spec.ersOrder, 320, 6200);
      const ersDriver = braking && absSpeed > 15 ? 0.95 * speedNorm : load * (1 - 0.55 * speedNorm * speedNorm);
      this.ersOsc.frequency.setTargetAtTime(ersHz, now, 0.035);
      this.ersFilter.frequency.setTargetAtTime(ersHz, now, 0.035);
      this.ersGain.gain.setTargetAtTime(
        spec.ersGain * clamp(ersDriver, 0, 1) * (this.onboard ? 1.45 : 0.8),
        now,
        0.04,
      );
    }

    // Classic GP velocity-stack induction honk
    if (this.honkOsc && this.honkFilter && this.honkGain) {
      const honkHz = clamp(crankHz * 2.3, 180, 3200);
      this.honkOsc.frequency.setTargetAtTime(crankHz * 2, now, 0.025);
      this.honkFilter.frequency.setTargetAtTime(honkHz, now, 0.025);
      this.honkGain.gain.setTargetAtTime(
        spec.velocityStackHonkGain * load * (0.35 + 0.65 * rpmNorm) * (this.onboard ? 1.35 : 0.95),
        now,
        0.03,
      );
    }

    // Discrete transients
    if (frame.justUpshifted) {
      this.triggerUpshiftThump(now);
    }
    if (frame.justDownshifted) {
      this.triggerCrackle(now + 0.015, 0.12);
      if (spec.crackleRate > 2.5) {
        this.triggerCrackle(now + 0.055, 0.1);
      }
    }
    if (frame.wastegateFlutter && spec.hasTurbo) {
      this.triggerWastegate(now);
    }

    // Overrun / limiter exhaust crackle pops
    if ((frame.overrun || (frame.limiter && spec.crackleRate > 2.5)) && absSpeed > 12) {
      const rate = spec.crackleRate * (0.4 + 0.8 * rpmNorm);
      this.crackleAccumulator += dt * rate;
      if (this.crackleAccumulator >= 1) {
        this.crackleAccumulator -= 1;
        if (this.nextRand() < 0.75) {
          this.triggerCrackle(now, 0.06 + this.nextRand() * 0.06);
        }
      }
    } else {
      this.crackleAccumulator = Math.min(this.crackleAccumulator, 0.5);
    }
  }

  private scheduleLimiterWindow(now: number): void {
    const start = Math.max(now, this.nextLimiterSchedule);
    const { limiterRateMinHz, limiterRateMaxHz, limiterFloor } = this.spec;
    const curve = this.limiterCurve;
    let i = 0;
    while (i < curve.length) {
      const rate = lerp(limiterRateMinHz, limiterRateMaxHz, this.nextRand());
      const samplesPerCycle = Math.max(
        4,
        Math.round((curve.length / LIMITER_WINDOW_SEC) / rate),
      );
      const cutFraction = lerp(0.32, 0.58, this.nextRand());
      const cutSamples = Math.max(2, Math.round(samplesPerCycle * cutFraction));
      const depth = lerp(limiterFloor, Math.min(0.65, limiterFloor + 0.35), this.nextRand());
      for (let k = 0; k < samplesPerCycle && i < curve.length; k += 1, i += 1) {
        curve[i] = k < cutSamples ? depth : 1.0;
      }
    }
    this.limiterGain.gain.cancelScheduledValues(start);
    this.limiterGain.gain.setValueCurveAtTime(curve, start, LIMITER_WINDOW_SEC);
    this.nextLimiterSchedule = start + LIMITER_WINDOW_SEC;
  }

  private triggerUpshiftThump(now: number): void {
    if (this.activeTransients >= MAX_TRANSIENTS) return;
    this.activeTransients += 1;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    const startHz = this.spec.cylinders >= 10 ? 64 : 74;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(this.spec.cylinders >= 10 ? 0.24 : 0.18, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

    osc.connect(gain).connect(this.output);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      this.activeTransients = Math.max(0, this.activeTransients - 1);
    };
    osc.start(now);
    osc.stop(now + 0.11);

    // Subtle post-shift exhaust bark crack
    this.triggerCrackle(now + this.spec.cutDurationSec * 0.75, 0.09);
  }

  private triggerCrackle(when: number, level: number): void {
    if (this.activeTransients >= MAX_TRANSIENTS) return;
    this.activeTransients += 1;

    const noise = getNoiseBank(this.ctx).white;
    const src = this.ctx.createBufferSource();
    src.buffer = noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(lerp(950, 2200, this.nextRand()), when);
    filter.Q.setValueAtTime(1.4, when);

    const gain = this.ctx.createGain();
    const dur = lerp(0.018, 0.04, this.nextRand());
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    src.connect(filter).connect(gain).connect(this.output);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      this.activeTransients = Math.max(0, this.activeTransients - 1);
    };
    src.start(when, this.nextRand() * 1.5, dur + 0.01);
  }

  private triggerWastegate(now: number): void {
    if (this.activeTransients >= MAX_TRANSIENTS) return;
    this.activeTransients += 1;

    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBank(this.ctx).white;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(3600, now);
    filter.frequency.exponentialRampToValueAtTime(1900, now + 0.12);
    filter.Q.setValueAtTime(3.2, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    src.connect(filter).connect(gain).connect(this.output);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      this.activeTransients = Math.max(0, this.activeTransients - 1);
    };
    src.start(now, this.nextRand() * 1.2, 0.14);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const now = this.ctx.currentTime;
    for (const source of this.sources) {
      try {
        source.stop(now);
      } catch {
        // Source may already be stopped.
      }
      source.disconnect();
    }
    this.sources.length = 0;
    for (const node of this.nodes) {
      node.disconnect();
    }
    this.nodes.length = 0;
    this.output.disconnect();
    this.perspectiveFilter.disconnect();
    this.exhaustBodyGain.disconnect();
    this.limiterGain.disconnect();
    this.engineGateGain.disconnect();
    this.loadLp.disconnect();
    this.dynamicHp.disconnect();
    this.shaper.disconnect();
    this.driveGain.disconnect();
    this.gainDark.disconnect();
    this.gainMid.disconnect();
    this.gainBright.disconnect();
    this.gainDetune.disconnect();
    this.intakeFilter.disconnect();
    this.intakeGain.disconnect();
    this.gritFilter.disconnect();
    this.gritGain.disconnect();
    this.gearFilter.disconnect();
    this.gearGain.disconnect();
    this.turboFilter?.disconnect();
    this.turboGain?.disconnect();
    this.ersFilter?.disconnect();
    this.ersGain?.disconnect();
    this.honkFilter?.disconnect();
    this.honkGain?.disconnect();
  }
}
