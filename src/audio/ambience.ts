import { clamp, lerp, smoothstep } from "./params";

export interface PointLike {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CrossoverZone {
  readonly centerX: number;
  readonly centerZ: number;
  readonly radius: number;
  readonly deckMaxY: number;
  readonly axisX: number;
  readonly axisZ: number;
}

/**
 * Computes the geometric XZ footprint, deck height, and longitudinal axis of
 * an elevated crossover bridge (e.g. Suzuka's figure-eight crossover) so both
 * overpass and underpass passes trigger acoustic occlusion and concrete echo.
 */
export function buildCrossoverZone(
  samples: ReadonlyArray<PointLike>,
  bridgeRange: readonly [number, number] | null,
): CrossoverZone | null {
  if (!bridgeRange || samples.length < 4) return null;
  const start = clamp(Math.floor(bridgeRange[0]), 0, samples.length - 1);
  const end = clamp(Math.floor(bridgeRange[1]), 0, samples.length - 1);
  if (end <= start) return null;

  let sumX = 0;
  let sumZ = 0;
  let count = 0;
  let deckMaxY = -Infinity;

  for (let i = start; i <= end; i += 1) {
    const p = samples[i];
    if (p.y > 1.5) {
      sumX += p.x;
      sumZ += p.z;
      count += 1;
      if (p.y > deckMaxY) deckMaxY = p.y;
    }
  }
  if (count === 0) return null;

  const centerX = sumX / count;
  const centerZ = sumZ / count;

  let maxDistSq = 0;
  for (let i = start; i <= end; i += 1) {
    const p = samples[i];
    if (p.y <= 1.5) continue;
    const dx = p.x - centerX;
    const dz = p.z - centerZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > maxDistSq) maxDistSq = distSq;
  }

  const first = samples[start];
  const last = samples[end];
  const ax = last.x - first.x;
  const az = last.z - first.z;
  const aLen = Math.hypot(ax, az) || 1;

  return {
    centerX,
    centerZ,
    radius: Math.sqrt(maxDistSq) + 14,
    deckMaxY,
    axisX: ax / aLen,
    axisZ: az / aLen,
  };
}

export interface AmbienceInput {
  carX: number;
  carY: number;
  carZ: number;
  speed: number;
  topSpeed: number;
  progress: number;
  raceStarted: boolean;
}

export interface AmbienceFrame {
  inCrossover: boolean;
  underDeck: boolean;
  justEnteredCrossover: boolean;
  justExitedCrossover: boolean;
  /** Signed lateral pan (-0.7..0.7) relative to the bridge axis for concrete whoosh */
  crossoverPan: number;
  /** 0..0.75 wet send into concrete echo reverb */
  reverbSend: number;
  /** Ambient bed occlusion lowpass frequency in Hz */
  occlusionLpHz: number;
  /** Speed-based self-ducking (ducks ~6 dB above 60% topSpeed) */
  speedDuck: number;
  /** Start/finish grandstand crowd proximity level (0..1) */
  crowdBedGain: number;
}

/**
 * Pure circuit ambience and crossover acoustic state evaluator.
 * Preallocates its output frame for zero-GC updates in Game.update().
 */
export class AmbienceState {
  readonly frame: AmbienceFrame = {
    inCrossover: false,
    underDeck: false,
    justEnteredCrossover: false,
    justExitedCrossover: false,
    crossoverPan: 0,
    reverbSend: 0,
    occlusionLpHz: 8000,
    speedDuck: 1,
    crowdBedGain: 0.85,
  };

  private inside = false;

  constructor(private readonly crossover: CrossoverZone | null) {}

  reset(): void {
    this.inside = false;
    const f = this.frame;
    f.inCrossover = false;
    f.underDeck = false;
    f.justEnteredCrossover = false;
    f.justExitedCrossover = false;
    f.crossoverPan = 0;
    f.reverbSend = 0;
    f.occlusionLpHz = 8000;
    f.speedDuck = 1;
    f.crowdBedGain = 0.85;
  }

  update(input: AmbienceInput): AmbienceFrame {
    const v = Math.abs(Number.isFinite(input.speed) ? input.speed : 0);
    const top = Math.max(1, input.topSpeed);
    const speedRatio = clamp(v / top, 0, 1);
    const progress = clamp(input.progress, 0, 1);

    // Self-duck ambience by ~6 dB above 60% top speed so engine & aero stay clean.
    const speedDuck = lerp(1, 0.5, smoothstep(speedRatio, 0.55, 0.92));

    // Start/finish straight grandstand crowd proximity:
    // strong on the grid & start straight, fading into the lap, rising again
    // into the final pit/finish grandstands.
    let crowdBedGain: number;
    if (!input.raceStarted) {
      crowdBedGain = 0.85;
    } else {
      const startProximity = 1 - smoothstep(progress, 0.02, 0.11);
      const finishProximity = smoothstep(progress, 0.87, 0.985);
      const proximity = Math.max(startProximity * 0.85, finishProximity * 0.98);
      crowdBedGain = lerp(0.06, 1.0, proximity);
    }

    let inCrossover = false;
    let underDeck = false;
    let crossoverPan = 0;

    const zone = this.crossover;
    if (zone) {
      const dx = input.carX - zone.centerX;
      const dz = input.carZ - zone.centerZ;
      const dist = Math.hypot(dx, dz);
      // 3 m exit hysteresis prevents chattering along the zone boundary.
      const threshold = this.inside ? zone.radius + 3 : zone.radius;
      inCrossover = dist < threshold;
      if (inCrossover) {
        underDeck = input.carY < zone.deckMaxY - 3.0;
        // Signed perpendicular offset from the bridge longitudinal axis.
        const perp = dx * -zone.axisZ + dz * zone.axisX;
        crossoverPan = clamp(perp / Math.max(10, zone.radius * 0.6), -0.7, 0.7);
      }
    }

    const justEntered = inCrossover && !this.inside;
    const justExited = !inCrossover && this.inside;
    this.inside = inCrossover;

    const reverbSend = !inCrossover ? 0 : underDeck ? 0.75 : 0.45;
    const occlusionLpHz = !inCrossover ? 8000 : underDeck ? 1400 : 2100;

    const f = this.frame;
    f.inCrossover = inCrossover;
    f.underDeck = underDeck;
    f.justEnteredCrossover = justEntered;
    f.justExitedCrossover = justExited;
    f.crossoverPan = crossoverPan;
    f.reverbSend = reverbSend;
    f.occlusionLpHz = occlusionLpHz;
    f.speedDuck = speedDuck;
    f.crowdBedGain = crowdBedGain;
    return f;
  }
}
