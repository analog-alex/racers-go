import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Matrix4,
  Object3D,
  PlaneGeometry,
  Vector3,
} from "three";
import type { CircuitDefinition } from "../core/Circuit";
import { buildCrossoverZone, type CrossoverZone } from "../audio/ambience";
import { buildTrackSurface, type TrackSurface } from "../audio/surfaces";
import { buildVenue } from "./Venue";
import { createSilverstoneMaterials, type SilverstoneMaterials } from "./SilverstoneMaterials";

const SILVERSTONE_TRACK_POINTS = [
  // The GP layout, ordered clockwise from the start/finish line. The former
  // control points doubled back through the lap and made the minimap cross
  // itself; these follow Silverstone's distinctive 18-corner silhouette.
  [0, 0, 0], [42, 0, 24], [92, 0, 60], [150, 0, 102], [214, 0, 150],
  [278, 0, 198], [326, 0, 238], [346, 0, 278], [345, 0, 326], [365, 0, 370],
  [405, 0, 420], [424, 0, 453], [415, 0, 478], [380, 0, 495], [330, 0, 510],
  [352, 0, 536], [404, 0, 552], [466, 0, 552], [535, 0, 478], [610, 0, 392],
  [684, 0, 302], [744, 0, 224], [730, 0, 174], [756, 0, 134], [812, 0, 126],
  [875, 0, 152], [940, 0, 194], [980, 0, 252], [1000, 0, 330], [1008, 0, 430],
  [1014, 0, 530], [1002, 0, 574], [952, 0, 606], [875, 0, 626], [785, 0, 642],
  [700, 0, 653], [638, 0, 662], [600, 0, 680], [566, 0, 701], [522, 0, 688],
  [480, 0, 672], [445, 0, 690], [410, 0, 728], [370, 0, 746], [336, 0, 724],
  [304, 0, 672], [246, 0, 636], [166, 0, 596], [75, 0, 550], [-15, 0, 500],
  [-92, 0, 452], [-142, 0, 400], [-154, 0, 346], [-132, 0, 302], [-88, 0, 270],
  [-32, 0, 240], [4, 0, 218], [-24, 0, 198], [-52, 0, 178], [-48, 0, 154],
  [-28, 0, 124], [-50, 0, 82], [-72, 0, 50], [-68, 0, 18], [-42, 0, -24],
  [-18, 0, -12],
] as const;

const SUZUKA_TRACK_POINTS = [
  // Cleaned figure-eight GP layout preserving Suzuka's iconic corner sequence:
  // Start/Finish straight, Turn 1/2, Esses, Dunlop, Degner 1/2, Underpass,
  // Hairpin, 200R, Spoon, West Straight climb, Crossover Bridge, 130R, Casio
  // Triangle, and Final Corner. Evenly spaced control points keep every turn
  // radius > roadWidth + shoulder and separate all non-crossing legs by >= 50 m.
  [287, 0, 28], [332, 0, 132], [376, 0, 234],
  [405, 0, 310], [416, 0, 372], [398, 0, 412], [364, 0, 422], [336, 0.3, 392], [320, 0.9, 330],
  [302, 1.6, 270], [272, 2.5, 246], [258, 3.4, 206], [244, 4.3, 154], [218, 5.2, 126],
  [184, 6.2, 110], [168, 7.2, 78], [164, 8.2, 24],
  [178, 9.4, -42], [168, 10.0, -86], [136, 9.4, -114], [96, 8.2, -112],
  [64, 6.4, -70], [32, 4.8, -12], [-4, 3.4, 38], [-50, 2.2, 54], [-78, 1.0, 32],
  [-82, 0.15, -28], [-86, 0, -110], [-84, 0.1, -196],
  [-64, 0.8, -280], [-70, 1.4, -314], [-98, 1.4, -330], [-128, 0.8, -310], [-136, 0.25, -210],
  [-164, 0, -166], [-210, 0, -162], [-258, 0, -196], [-292, 0, -242], [-318, 0, -310],
  [-344, 0, -390], [-382, 0, -412], [-414, 0, -388], [-416, 0, -334], [-388, 0.5, -276],
  [-340, 2.0, -206], [-282, 3.8, -146], [-210, 5.4, -100], [-134, 6.8, -54],
  [-62, 7.6, -16], [-20, 6.2, -32], [8, 3.6, -78], [36, 1.5, -138],
  [68, 0.3, -188], [104, 0.05, -210], [144, 0, -198], [184, 0, -206],
  [216, 0, -182], [234, 0, -128], [256, 0, -52],
] as const;

const SUZUKA_BRIDGE_RANGE = [562, 588] as const;

const SUZUKA_KERB_RUNS: ReadonlyArray<readonly [number, number, -1 | 1]> = [
  // Turn 1 / Turn 2 (RIGHT: inside +1, outside -1)
  [68, 96, 1],
  [76, 104, -1],
  // Esses (L, R, L, R inside apexes)
  [118, 127, -1],
  [128, 136, 1],
  [147, 160, -1],
  [161, 172, 1],
  // Dunlop (LEFT: inside -1, outside +1)
  [196, 226, -1],
  [216, 234, 1],
  // Degner 1 & 2 (RIGHT: inside +1, outside -1)
  [252, 278, 1],
  [268, 283, -1],
  // Hairpin (LEFT: inside -1, outside +1)
  [339, 362, -1],
  [348, 370, 1],
  // 200R (RIGHT: inside +1, outside -1)
  [383, 404, 1],
  [396, 416, -1],
  // Spoon double-apex (LEFT: inside -1, outside +1)
  [448, 478, -1],
  [466, 488, 1],
  // 130R exit (off the bridge, outside +1)
  [590, 602, 1],
  // Casio Triangle & Final Corner (R, L, R apexes + outer exit)
  [625, 635, 1],
  [636, 644, -1],
  [645, 661, 1],
  [654, 672, -1],
];

const SILVERSTONE_KERB_RUNS: ReadonlyArray<readonly [number, number, -1 | 1]> = [
  [42, 74, -1],
  [82, 112, 1],
  [126, 157, -1],
  [165, 194, 1],
  [218, 252, -1],
  [273, 306, 1],
  [326, 360, -1],
  [374, 411, 1],
  [430, 466, -1],
  [485, 520, 1],
  [538, 576, -1],
  [590, 625, 1],
  [642, 680, -1],
];

export interface NearestTrackResult {
  index: number;
  distance: number;
  side: number;
}

export interface RoadSurfaceSample {
  height: number;
  slope: number;
  tangent: Vector3;
}

interface MinimapCache {
  readonly context: CanvasRenderingContext2D;
  readonly staticCanvas: HTMLCanvasElement;
  readonly staticContext: CanvasRenderingContext2D;
  drawn: boolean;
}

export class Stage {
  readonly id: CircuitDefinition["id"];
  readonly definition: CircuitDefinition;
  readonly root = new Group();
  readonly curve: CatmullRomCurve3;
  readonly samples: Vector3[];
  readonly roadWidth: number;
  readonly checkpoints: Vector3[] = [];
  readonly checkpointIndices = [140, 280, 420, 560, 700] as const;
  readonly bridgeRange: readonly [number, number] | null;
  readonly kerbRuns: ReadonlyArray<readonly [number, number, -1 | 1]>;
  readonly surface: TrackSurface;
  readonly crossover: CrossoverZone | null;
  readonly uniformSpacing: boolean;
  private readonly renderSamples: Vector3[];
  private readonly renderNormals: Vector3[];
  private readonly tangents: Vector3[] = [];
  private readonly normals: Vector3[] = [];
  private readonly silverstoneMaterials: SilverstoneMaterials;
  private readonly vergeLimits: [number, number][];
  private readonly barrierLimits: [number, number][];
  private readonly minimapCaches = new WeakMap<HTMLCanvasElement, MinimapCache>();
  private readonly mapCenterX: number;
  private readonly mapCenterZ: number;
  private readonly mapScale: number;
  private readonly surfaceTangent = new Vector3();
  private readonly groundWidth: number;
  private readonly groundDepth: number;
  private disposed = false;
  readonly startLights: MeshStandardMaterial[];

  constructor(circuit: CircuitDefinition) {
    this.id = circuit.id;
    this.definition = circuit;
    const japan = circuit.id === "suzuka";
    this.uniformSpacing = japan;
    this.bridgeRange = japan ? SUZUKA_BRIDGE_RANGE : null;
    this.kerbRuns = japan ? SUZUKA_KERB_RUNS : SILVERSTONE_KERB_RUNS;
    this.curve = new CatmullRomCurve3(
      (japan ? SUZUKA_TRACK_POINTS : SILVERSTONE_TRACK_POINTS).map(([x, y, z]) => new Vector3(x, y, z)),
      true,
      japan ? "centripetal" : "catmullrom",
      japan ? 0.5 : 0.35,
    );
    this.samples = japan ? this.curve.getSpacedPoints(700) : this.curve.getPoints(700);
    // Refine only the visible mesh; gameplay and authored landmark indices
    // retain their 700-segment parameterization.
    this.renderSamples = japan ? this.curve.getSpacedPoints(2800) : this.curve.getPoints(2800);
    if (japan) {
      // Prevent subtle spline vertical undershoots below the flat ground plane.
      for (const point of this.samples) if (point.y < 0) point.y = 0;
      for (const point of this.renderSamples) if (point.y < 0) point.y = 0;
    }
    this.renderNormals = this.renderSamples.map((_, index) => {
      const u = index / 2800;
      const tangent = japan ? this.curve.getTangentAt(u) : this.curve.getTangent(u);
      return new Vector3(-tangent.z, 0, tangent.x).normalize();
    });
    // Bound paint, shoulder, and verge offsets by perpendicular bisectors to
    // nearby same-level stations across the whole circuit, while ignoring
    // grade-separated bridge/underpass crossings (|dy| > 3.5 m).
    const count = this.renderSamples.length - 1;
    this.vergeLimits = this.renderSamples.map((p, i) => {
      const limits: [number, number] = [32, 32];
      const normal = this.renderNormals[i];
      for (let j = 0; j < count; j++) {
        if (j === i || (i === count && j === 0)) continue;
        const q = this.renderSamples[j];
        if (Math.abs(q.y - p.y) > 3.5) continue;
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 64 * 64) continue;
        const dot = dx * normal.x + dz * normal.z;
        if (Math.abs(dot) < 0.00001) continue;
        const side = dot > 0 ? 1 : 0;
        limits[side] = Math.min(limits[side], distSq / (2 * Math.abs(dot)));
      }
      return limits;
    });
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const point of this.samples) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    this.mapCenterX = (minX + maxX) / 2;
    this.mapCenterZ = (minZ + maxZ) / 2;
    this.mapScale = Math.min(146 / (maxX - minX), 146 / (maxZ - minZ));
    this.groundWidth = Math.max(2400, maxX - minX + 900);
    this.groundDepth = Math.max(2400, maxZ - minZ + 900);
    this.roadWidth = 14;
    const segmentLengths = new Float32Array(this.samples.length);
    for (let i = 0; i < this.samples.length; i += 1) {
      const next = i + 1 < this.samples.length ? i + 1 : 0;
      segmentLengths[i] = this.samples[i].distanceTo(this.samples[next]);
    }
    this.surface = buildTrackSurface(
      this.samples.length,
      segmentLengths,
      this.vergeLimits,
      this.kerbRuns,
      this.roadWidth,
      japan,
    );
    this.crossover = buildCrossoverZone(this.samples, this.bridgeRange);
    this.silverstoneMaterials = createSilverstoneMaterials(japan);
    this.samples.forEach((_, index) => {
      const u = index / (this.samples.length - 1);
      const tangent = (japan ? this.curve.getTangentAt(u) : this.curve.getTangent(u)).normalize();
      this.tangents.push(tangent);
      this.normals.push(new Vector3(-tangent.z, 0, tangent.x).normalize());
    });
    this.barrierLimits = this.samples.map((point, index) => {
      const u = index / (this.samples.length - 1);
      return [this.wallOffsetAt(u, -1, point), this.wallOffsetAt(u, 1, point)];
    });
    this.buildGround();
    this.buildRoad();
    if (japan) {
      this.buildBanks();
      this.buildSuzukaCrossover();
    }
    this.buildFormulaDetails();
    for (const index of this.checkpointIndices) this.checkpoints.push(this.samples[index].clone());
    this.startLights = buildVenue(this);
    if (this.checkpoints.length !== this.checkpointIndices.length) {
      throw new Error("Stage checkpoint positions must include the finish gate.");
    }
  }

  startPose(): { position: Vector3; heading: number } {
    const direction = this.tangents[0];
    return {
      position: this.samples[0].clone().add(new Vector3(0, 0.42, 0)),
      heading: Math.atan2(-direction.x, -direction.z),
    };
  }

  nearestInto(point: Vector3, hint: number, result: NearestTrackResult): NearestTrackResult {
    const count = this.samples.length - 1;
    const center = ((Math.round(hint) % count) + count) % count;
    const window = this.uniformSpacing ? 24 : 60;
    let bestIndex = center;
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    for (let delta = -window; delta <= window; delta += 1) {
      const index = (center + delta + count) % count;
      const sample = this.samples[index];
      const dx = point.x - sample.x;
      const dy = point.y - sample.y;
      const dz = point.z - sample.z;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestIndex = index;
      }
    }
    const sample = this.samples[bestIndex];
    const normal = this.normals[bestIndex];
    const side = (point.x - sample.x) * normal.x + (point.z - sample.z) * normal.z;
    // Project onto the local track centerline so straight-segment sample spacing
    // never inflates off-course distance measurements.
    const tangent = this.tangents[bestIndex];
    const along = (point.x - sample.x) * tangent.x + (point.z - sample.z) * tangent.z;
    const projectedY = sample.y + along * tangent.y;
    const dy = point.y - (projectedY + 0.42);
    result.index = bestIndex;
    result.side = side;
    result.distance = Math.hypot(side, Math.max(0, Math.abs(dy) - 1.5));
    return result;
  }

  /** Compatibility wrapper for non-hot-path callers. */
  nearest(point: Vector3, hint: number): NearestTrackResult {
    return this.nearestInto(point, hint, { index: 0, distance: 0, side: 0 });
  }

  roadHeight(index: number): number {
    const count = this.samples.length - 1;
    const wrapped = ((Math.round(index) % count) + count) % count;
    return this.samples[wrapped].y + 0.42;
  }

  /** Height relative to the flat grid, including the painted kerb bevels. */
  contactHeight(point: Vector3, index: number, side: number): number {
    const base = this.id === "silverstone" ? 0 : this.sampleHeight(point, index, false);
    const edge = Math.abs(side) - this.roadWidth;
    if (edge <= 0 || edge >= 2.15) return base;
    for (const [start, end, sign] of this.kerbRuns) {
      if (Math.sign(side) !== sign || index < start || index > end) continue;
      // The nearest station changes halfway between vertices. Follow the
      // physical ends of the strip, rolling onto them over a tire diameter.
      const origin = this.samples[index], tangent = this.tangents[index];
      const along = (point.x - origin.x) * tangent.x + (point.z - origin.z) * tangent.z;
      const ramp = index === start ? along : index === end ? -along : 1;
      const bevel = Math.min(1, edge / 0.3, (2.15 - edge) / 0.3);
      return base + 0.125 * bevel * MathUtils.smoothstep(ramp, -0.35, 0.35);
    }
    return base;
  }

  /** Continuously interpolated road height and tangent around the given station. */
  roadSurfaceAt(point: Vector3, index: number): RoadSurfaceSample {
    const height = this.sampleHeight(point, index, true) + 0.075;
    return {
      height,
      slope: Math.asin(MathUtils.clamp(this.surfaceTangent.y, -0.5, 0.5)),
      tangent: this.surfaceTangent,
    };
  }

  private sampleHeight(point: Vector3, index: number, updateTangent: boolean): number {
    const count = this.samples.length - 1;
    const i0 = ((Math.round(index) % count) + count) % count;
    const p0 = this.samples[i0];
    const t0 = this.tangents[i0];
    const along = (point.x - p0.x) * t0.x + (point.z - p0.z) * t0.z;
    const i1 = along >= 0 ? (i0 + 1) % count : (i0 - 1 + count) % count;
    const p1 = this.samples[i1];
    const segX = p1.x - p0.x;
    const segZ = p1.z - p0.z;
    const segLenSq = segX * segX + segZ * segZ;
    const frac = segLenSq > 1e-6 ? MathUtils.clamp(((point.x - p0.x) * segX + (point.z - p0.z) * segZ) / segLenSq, 0, 1) : 0;
    if (updateTangent) this.surfaceTangent.copy(t0).lerp(this.tangents[i1], frac).normalize();
    return MathUtils.lerp(p0.y, p1.y, frac);
  }

  tangent(index: number): Vector3 {
    const count = this.samples.length - 1;
    return this.tangents[((Math.round(index) % count) + count) % count];
  }

  normal(index: number): Vector3 {
    const count = this.samples.length - 1;
    return this.normals[((Math.round(index) % count) + count) % count];
  }

  vergeLimitAt(sampleIndex: number, side: -1 | 1): number {
    const count = this.renderSamples.length - 1;
    const renderIndex = ((Math.round(sampleIndex * 4) % count) + count) % count;
    return this.vergeLimits[renderIndex][side > 0 ? 1 : 0];
  }

  isBridgeIndex(sampleIndex: number): boolean {
    if (!this.bridgeRange) return false;
    return sampleIndex >= this.bridgeRange[0] && sampleIndex <= this.bridgeRange[1];
  }

  /** Shared barrier offset used by both Venue.perimeter() and Game collision containment. */
  wallOffsetAt(u: number, side: -1 | 1, point: Vector3): number {
    const count = this.samples.length - 1;
    const wrappedU = ((u % 1) + 1) % 1;
    const samplePos = wrappedU * count;
    const length = this.curve.getLength();
    const japan = this.id === "suzuka";

    if (this.bridgeRange) {
      const [bStart, bEnd] = this.bridgeRange;
      if (samplePos >= bStart && samplePos <= bEnd) {
        return this.roadWidth + 1.6;
      }
    }

    let flatOffset: number;
    if (japan) {
      const forwardDist = wrappedU * length;
      const backwardDist = (1 - wrappedU) * length;
      // Keep the tight pit-wall corridor aligned to the actual pit-lane apron
      // ahead of start/finish, with only a short taper behind the finish line.
      const distFromPit = forwardDist <= 185 ? 0 : backwardDist <= 28 ? 0 : Math.min(forwardDist - 185, backwardDist - 28);
      flatOffset =
        (side === 1 ? 17.65 : 21) + MathUtils.smoothstep(distFromPit, 0, 75) * (9 + 4 * Math.sin(wrappedU * 35));
    } else {
      const distance = Math.min(wrappedU, 1 - wrappedU) * length;
      flatOffset =
        (side === 1 ? 17.65 : 21) + MathUtils.smoothstep(distance, 196, 271) * (9 + 4 * Math.sin(wrappedU * 35));
    }

    let verge = japan ? MathUtils.lerp(flatOffset, 19.4, MathUtils.smoothstep(point.y, 0.05, 0.8)) : flatOffset;

    if (this.bridgeRange) {
      const [bStart, bEnd] = this.bridgeRange;
      const flare = 6;
      if (samplePos >= bStart - flare && samplePos < bStart) {
        verge = MathUtils.lerp(verge, this.roadWidth + 1.6, MathUtils.smoothstep(samplePos, bStart - flare, bStart));
      } else if (samplePos > bEnd && samplePos <= bEnd + flare) {
        verge = MathUtils.lerp(this.roadWidth + 1.6, verge, MathUtils.smoothstep(samplePos, bEnd, bEnd + flare));
      }
    }

    const limit = this.vergeLimitAt(samplePos, side);
    // Keep inner-corner walls smoothly inside the perpendicular bisector so
    // perimeter walls never invert into bowtie loops or disappear between legs.
    return Math.max(this.roadWidth + 1.6, Math.min(verge, limit - 0.8));
  }

  barrierOffset(index: number, side: number): number {
    const count = this.samples.length - 1;
    const wrapped = ((Math.round(index) % count) + count) % count;
    return this.barrierLimits[wrapped][side >= 0 ? 1 : 0];
  }

  isOnKerb(index: number, side: number): boolean {
    const absSide = Math.abs(side);
    if (absSide < this.roadWidth - 0.2 || absSide > this.roadWidth + 2.2) return false;
    const sign = side >= 0 ? 1 : -1;
    for (const [start, end, kerbSide] of this.kerbRuns) {
      if (kerbSide === sign && index >= start && index <= end) return true;
    }
    return false;
  }

  trackClearance(position: Vector3, sourceIndex: number, localWindow = 45, maxVerticalDelta = Number.POSITIVE_INFINITY): number {
    const finalIndex = this.samples.length - 1;
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    // The last sample duplicates the first on this closed curve.
    for (let index = 0; index < finalIndex; index += 1) {
      const directDelta = Math.abs(index - sourceIndex);
      const circularDelta = Math.min(directDelta, finalIndex - directDelta);
      if (circularDelta <= localWindow) continue;
      const sample = this.samples[index];
      if (Math.abs(position.y - sample.y) > maxVerticalDelta) continue;
      const dx = position.x - sample.x;
      const dz = position.z - sample.z;
      bestDistanceSq = Math.min(bestDistanceSq, dx * dx + dz * dz);
    }
    return Math.sqrt(bestDistanceSq);
  }

  surfaceGrip(index: number, side: number): number {
    const absSide = Math.abs(side);
    if (absSide <= this.roadWidth + 0.35) return 1;
    if (this.isOnKerb(index, side)) return 0.92;
    return 0.42;
  }

  drawMinimapStatic(canvas: HTMLCanvasElement): void {
    const cache = this.getMinimapCache(canvas);
    if (cache.drawn) return;
    const context = cache.staticContext;
    const toX = (point: Vector3) => 95 + (point.x - this.mapCenterX) * this.mapScale;
    const toY = (point: Vector3) => 95 + (point.z - this.mapCenterZ) * this.mapScale;
    const traceRange = (start: number, end: number) => {
      context.beginPath();
      for (let index = start; index <= end; index += 1) {
        const point = this.samples[index];
        const x = toX(point);
        const y = toY(point);
        if (index === start) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
    };

    context.clearRect(0, 0, 190, 190);
    context.lineCap = "round";
    context.lineJoin = "round";
    traceRange(0, this.samples.length - 1);
    context.strokeStyle = "rgba(255,255,255,.22)";
    context.lineWidth = 5.5;
    context.stroke();
    context.strokeStyle = "#f8f4df";
    context.lineWidth = 2.5;
    context.stroke();

    // Re-stroke Suzuka's elevated crossover bridge with dark casing so the
    // over/under figure-eight reads unambiguously at a glance.
    if (this.bridgeRange) {
      const [bStart, bEnd] = this.bridgeRange;
      traceRange(bStart, bEnd);
      context.strokeStyle = "rgba(7, 16, 24, 0.95)";
      context.lineWidth = 7.5;
      context.stroke();
      context.strokeStyle = "#f8f4df";
      context.lineWidth = 2.6;
      context.stroke();
    }

    // Perpendicular start/finish bar + travel-direction chevron.
    const start = this.samples[0];
    const normal = this.normals[0];
    const tangent = this.tangents[0];
    const sx = toX(start);
    const sy = toY(start);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 2.4;
    context.beginPath();
    context.moveTo(sx - normal.x * 6, sy - normal.z * 6);
    context.lineTo(sx + normal.x * 6, sy + normal.z * 6);
    context.stroke();

    const tipX = sx + tangent.x * 11;
    const tipY = sy + tangent.z * 11;
    context.fillStyle = "#61e5e8";
    context.beginPath();
    context.moveTo(tipX, tipY);
    context.lineTo(tipX - tangent.x * 5 + normal.x * 3.5, tipY - tangent.z * 5 + normal.z * 3.5);
    context.lineTo(tipX - tangent.x * 5 - normal.x * 3.5, tipY - tangent.z * 5 - normal.z * 3.5);
    context.closePath();
    context.fill();

    cache.drawn = true;
    cache.context.drawImage(cache.staticCanvas, 0, 0);
  }

  drawMinimapMarker(canvas: HTMLCanvasElement, progress: number): void {
    const cache = this.getMinimapCache(canvas);
    this.drawMinimapStatic(canvas);
    cache.context.clearRect(0, 0, 190, 190);
    cache.context.drawImage(cache.staticCanvas, 0, 0);
    const index = Math.min(this.samples.length - 1, Math.max(0, Math.floor(progress * (this.samples.length - 1))));
    const current = this.samples[index];
    const x = 95 + (current.x - this.mapCenterX) * this.mapScale;
    const y = 95 + (current.z - this.mapCenterZ) * this.mapScale;
    cache.context.fillStyle = "#ffcc30";
    cache.context.beginPath();
    cache.context.arc(x, y, 5.2, 0, Math.PI * 2);
    cache.context.fill();
  }

  drawMinimap(canvas: HTMLCanvasElement, progress: number): void {
    this.drawMinimapMarker(canvas, progress);
  }

  private getMinimapCache(canvas: HTMLCanvasElement): MinimapCache {
    const existing = this.minimapCaches.get(canvas);
    if (existing) return existing;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Stage minimap requires a 2D canvas context");
    const staticCanvas = document.createElement("canvas");
    staticCanvas.width = 190;
    staticCanvas.height = 190;
    const staticContext = staticCanvas.getContext("2d");
    if (!staticContext) throw new Error("Stage minimap requires a 2D canvas context");
    const cache: MinimapCache = { context, staticCanvas, staticContext, drawn: false };
    this.minimapCaches.set(canvas, cache);
    return cache;
  }

  private buildGround(): void {
    const ground = new Mesh(new PlaneGeometry(this.groundWidth, this.groundDepth), this.silverstoneMaterials.grass);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(this.mapCenterX, -0.1, this.mapCenterZ);
    ground.receiveShadow = true;
    this.root.add(ground);
  }

  private buildRoad(): void {
    const line = new MeshStandardMaterial({
      color: 0xf0eee6,
      roughness: 1,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const count = this.renderSamples.length - 1;
    let totalDistance = 0;
    for (let i = 1; i <= count; i++) totalDistance += this.renderSamples[i].distanceTo(this.renderSamples[i - 1]);
    const decalRepeats = Math.max(1, Math.round(totalDistance / 58));

    const makeStrip = (innerOffset: number, outerOffset: number, yOffset: number, surface: MeshStandardMaterial): Mesh => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const asphalt = surface === this.silverstoneMaterials.asphalt;
      const rubber = surface === this.silverstoneMaterials.decal;
      const edgeBand = !asphalt && !rubber;
      let distance = 0;
      const valid: boolean[] = new Array(count + 1).fill(true);

      for (let i = 0; i <= count; i++) {
        const p = this.renderSamples[i];
        if (i > 0) distance += p.distanceTo(this.renderSamples[i - 1]);
        const n = this.renderNormals[i];
        const [left, right] = this.vergeLimits[i];
        const prev = this.renderNormals[(i + count - 46) % count];
        const next = this.renderNormals[(i + 46) % count];
        const bias = rubber ? Math.tanh((next.x * prev.z - next.z * prev.x) * 1.5) * -8 : 0;
        if (edgeBand) {
          const dir = outerOffset + innerOffset > 0 ? 1 : 0;
          const lim = dir === 1 ? right : left;
          if (lim < this.roadWidth) valid[i] = false;
        }
        for (const offset of [innerOffset, outerOffset]) {
          const width = asphalt ? offset : Math.max(-left, Math.min(right, offset + bias));
          const x = p.x + n.x * width;
          const z = p.z + n.z * width;
          positions.push(x, p.y + yOffset, z);
          // Project the aggregate in world space so even very sharp bends
          // share the same texel density and have no seams at the lap join.
          if (asphalt) uvs.push(x / 28, z / 28);
          else if (rubber) uvs.push((distance / totalDistance) * decalRepeats, offset === innerOffset ? 0 : 1);
          else uvs.push(distance / 58, offset === innerOffset ? 0 : 1);
        }
        if (i === 0 || !valid[i] || !valid[i - 1]) continue;
        const base = (i - 1) * 2;
        for (const [j, k, l] of [
          [base, base + 1, base + 2],
          [base + 2, base + 1, base + 3],
        ]) {
          const dx = positions[k * 3] - positions[j * 3];
          const dz = positions[k * 3 + 2] - positions[j * 3 + 2];
          const area = dz * (positions[l * 3] - positions[j * 3]) - dx * (positions[l * 3 + 2] - positions[j * 3 + 2]);
          if (area > 0) indices.push(j, k, l);
        }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
      geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const mesh = new Mesh(geometry, surface);
      mesh.receiveShadow = true;
      return mesh;
    };
    // Shoulder bands stop at the asphalt edge; a full-width layer underneath
    // the road produces depth flicker at distant, shallow camera angles.
    this.root.add(makeStrip(-this.roadWidth - 3, -this.roadWidth, 0.075, this.silverstoneMaterials.shoulder));
    this.root.add(makeStrip(this.roadWidth, this.roadWidth + 3, 0.075, this.silverstoneMaterials.shoulder));
    this.root.add(makeStrip(-this.roadWidth, this.roadWidth, 0.075, this.silverstoneMaterials.asphalt));
    this.root.add(makeStrip(-4.75, 4.75, 0.081, this.silverstoneMaterials.decal));
    this.root.add(makeStrip(this.roadWidth - 0.34, this.roadWidth, 0.092, line));
    this.root.add(makeStrip(-this.roadWidth, -this.roadWidth + 0.34, 0.092, line));
  }

  private buildBanks(): void {
    // Match the exact shoulder vertices and ground-grass texture so banks blend
    // seamlessly into the infield without undercut folds or pit-lane z-fighting.
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const [bStart, bEnd] = this.bridgeRange ?? [560, 610];
    const bridgeStart = bStart * 4;
    const bridgeEnd = bEnd * 4;
    const uvScaleX = 60 / this.groundWidth;
    const uvScaleZ = 45 / this.groundDepth;
    const footProbe = new Vector3();

    for (const side of [-1, 1] as const) {
      let prevValid = false;
      for (let i = 0; i < this.renderSamples.length; i++) {
        const p = this.renderSamples[i];
        const n = this.renderNormals[i];
        const limit = this.vergeLimits[i][side > 0 ? 1 : 0];
        const isBridge = i > bridgeStart && i <= bridgeEnd;
        // Skip the right-side bank across the pit-lane tarmac apron so the grass
        // skirt never z-fights with the pit-lane surface.
        const isPitApron = side === 1 && i <= 36 * 4;
        const valid = !isBridge && !isPitApron && limit >= 14.1 && p.y >= -0.05;

        const edge = Math.min(16.99, limit);
        const nominalOuter = Math.min(limit, 23 + Math.max(p.y, 0));
        // Continuously clamp outer and mid offsets against same-level track
        // clearance so banks stay monotonic (edge <= mid <= foot) and never fold.
        footProbe.copy(p).addScaledVector(n, nominalOuter * side);
        const clearance = this.trackClearance(footProbe, Math.round(i / 4), 45, 3.8);
        const safeOuter = clearance < 18 ? Math.max(edge, nominalOuter - (18 - clearance)) : nominalOuter;
        const mid = Math.min(Math.min(19.2, limit), safeOuter);
        const base = positions.length / 3;
        for (const [offset, height] of [
          [edge, p.y + 0.052],
          [mid, p.y + 0.02],
          [safeOuter, -0.14],
        ]) {
          const x = p.x + n.x * offset * side;
          const z = p.z + n.z * offset * side;
          positions.push(x, height, z);
          uvs.push((x - this.mapCenterX) * uvScaleX + 30, (this.mapCenterZ - z) * uvScaleZ + 22.5);
        }
        if (i > 0 && valid && prevValid) {
          for (const v of [base, base + 1]) indices.push(v - 3, v - 2, v, v, v - 2, v + 1);
        }
        prevValid = valid;
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const bank = new Mesh(geometry, this.silverstoneMaterials.grass);
    bank.receiveShadow = true;
    this.root.add(bank);
  }

  private buildSuzukaCrossover(): void {
    const railMaterial = new MeshStandardMaterial({ color: 0xc2cbd0, roughness: 0.55, metalness: 0.32, side: DoubleSide });
    const undersideMaterial = new MeshStandardMaterial({ color: 0x303b43, roughness: 0.8, metalness: 0.1, side: DoubleSide });
    const abutmentMaterial = new MeshStandardMaterial({ color: 0x7c868d, roughness: 0.85, metalness: 0.05, side: DoubleSide });
    const [bStart, bEnd] = this.bridgeRange ?? [560, 610];
    const bridgeStart = bStart * 4;
    const bridgeEnd = bEnd * 4;
    const undersidePositions: number[] = [];
    const undersideIndices: number[] = [];

    // The road ribbon already provides the bridge deck. Add one continuous
    // underside seated flush beneath the asphalt/shoulders (y + 0.072).
    for (let index = bridgeStart; index <= bridgeEnd; index += 1) {
      const point = this.renderSamples[index];
      const normal = this.renderNormals[index];
      const [limL, limR] = this.vergeLimits[index];
      const offL = Math.min(this.roadWidth + 3, limL);
      const offR = Math.min(this.roadWidth + 3, limR);
      for (const offset of [-offL, offR]) {
        undersidePositions.push(point.x + normal.x * offset, point.y - 0.42, point.z + normal.z * offset);
      }
      for (const offset of [-offL, offR]) {
        undersidePositions.push(point.x + normal.x * offset, point.y + 0.072, point.z + normal.z * offset);
      }
      if (index < bridgeEnd) {
        const base = (index - bridgeStart) * 4;
        const next = base + 4;
        // Bottom face, then left and right fascia walls.
        undersideIndices.push(
          base,
          next,
          base + 1,
          next,
          next + 1,
          base + 1,
          base,
          base + 2,
          next,
          next,
          base + 2,
          next + 2,
          base + 1,
          next + 1,
          base + 3,
          next + 1,
          next + 3,
          base + 3,
        );
      }
    }
    const finalBase = (bridgeEnd - bridgeStart) * 4;
    undersideIndices.push(0, 1, 2, 1, 3, 2, finalBase, finalBase + 2, finalBase + 1, finalBase + 1, finalBase + 2, finalBase + 3);
    const undersideGeometry = new BufferGeometry();
    undersideGeometry.setAttribute("position", new BufferAttribute(new Float32Array(undersidePositions), 3));
    undersideGeometry.setIndex(undersideIndices);
    undersideGeometry.computeVertexNormals();
    const underside = new Mesh(undersideGeometry, undersideMaterial);
    underside.castShadow = true;
    underside.receiveShadow = true;
    this.root.add(underside);

    // Seal both hollow embankment ends with solid concrete bridge abutments.
    const abutmentPositions: number[] = [];
    const abutmentIndices: number[] = [];
    for (const [endIdx, dir] of [
      [bridgeStart, -1],
      [bridgeEnd, 1],
    ] as const) {
      const point = this.renderSamples[endIdx];
      const normal = this.renderNormals[endIdx];
      const tangent = this.curve.getTangentAt(endIdx / 2800).normalize();
      const halfW = this.roadWidth + 3.2;
      const topY = point.y + 0.04;
      const botY = -0.25;
      const backShift = dir * 2.4;
      const base = abutmentPositions.length / 3;
      for (const along of [0, backShift]) {
        for (const side of [-1, 1]) {
          for (const y of [botY, topY]) {
            abutmentPositions.push(
              point.x + normal.x * side * halfW + tangent.x * along,
              y,
              point.z + normal.z * side * halfW + tangent.z * along,
            );
          }
        }
      }
      // Front face, back face, left/right wing walls, and top cap.
      abutmentIndices.push(
        base + 0, base + 2, base + 1, base + 1, base + 2, base + 3,
        base + 4, base + 5, base + 6, base + 5, base + 7, base + 6,
        base + 0, base + 1, base + 4, base + 1, base + 5, base + 4,
        base + 2, base + 6, base + 3, base + 3, base + 6, base + 7,
        base + 1, base + 3, base + 5, base + 3, base + 7, base + 5,
      );
    }
    const abutmentGeometry = new BufferGeometry();
    abutmentGeometry.setAttribute("position", new BufferAttribute(new Float32Array(abutmentPositions), 3));
    abutmentGeometry.setIndex(abutmentIndices);
    abutmentGeometry.computeVertexNormals();
    const abutments = new Mesh(abutmentGeometry, abutmentMaterial);
    abutments.castShadow = true;
    abutments.receiveShadow = true;
    this.root.add(abutments);

    for (const side of [-1, 1] as const) {
      const railPositions: number[] = [];
      const railIndices: number[] = [];
      for (let index = bridgeStart; index <= bridgeEnd; index += 1) {
        const point = this.renderSamples[index];
        const normal = this.renderNormals[index];
        const limit = this.vergeLimits[index][side > 0 ? 1 : 0];
        const offset = Math.min(this.roadWidth + 1.6, limit) * side;
        const x = point.x + normal.x * offset;
        const z = point.z + normal.z * offset;
        railPositions.push(x, point.y + 0.07, z, x, point.y + 1.35, z);
        if (index < bridgeEnd) {
          const base = (index - bridgeStart) * 2;
          railIndices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
        }
      }
      const railGeometry = new BufferGeometry();
      railGeometry.setAttribute("position", new BufferAttribute(new Float32Array(railPositions), 3));
      railGeometry.setIndex(railIndices);
      railGeometry.computeVertexNormals();
      const rail = new Mesh(railGeometry, railMaterial);
      rail.castShadow = true;
      this.root.add(rail);
    }
  }

  private buildFormulaDetails(): void {
    const kerbMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: DoubleSide });

    const buildDetailStrip = (
      start: number,
      end: number,
      innerOffset: number,
      outerOffset: number,
      yOffset: number,
      colors: readonly number[],
      stripeLength: number,
      surface?: MeshStandardMaterial,
      outerHeight = yOffset,
    ): Mesh => {
      const positions: number[] = [];
      const vertexColors: number[] = [];
      const uvs: number[] = [];
      const palette = colors.map((color) => new Color(color));
      const width = Math.max(1, Math.abs(outerOffset - innerOffset));
      let distance = 0;
      const minRequiredLimit = Math.abs(innerOffset);
      // Separate faces preserve hard paint boundaries instead of interpolating
      // red into white. Stripe lengths are measured in world units.
      for (let index = start * 4; index < end * 4; index += 1) {
        const p = this.renderSamples[index];
        const q = this.renderSamples[index + 1];
        const length = p.distanceTo(q);
        const direction = outerOffset > 0 ? 1 : 0;
        if (Math.min(this.vergeLimits[index][direction], this.vergeLimits[index + 1][direction]) < minRequiredLimit) {
          distance += length;
          continue;
        }
        let from = 0;
        while (from < length - 1e-8) {
          const stripe = Math.floor((distance + from + 1e-7) / stripeLength);
          const to = Math.min(length, (stripe + 1) * stripeLength - distance);
          const shade = palette[stripe % palette.length];
          const corners: Vector3[] = [];
          for (const along of [from, to]) {
            const t = along / length;
            const point = p.clone().lerp(q, t);
            const normal = this.renderNormals[index].clone().lerp(this.renderNormals[index + 1], t).normalize();
            const limit = this.vergeLimits[index][direction] * (1 - t) + this.vergeLimits[index + 1][direction] * t;
            const inner = normal.clone().multiplyScalar(innerOffset);
            const outer = normal.multiplyScalar(Math.sign(outerOffset) * Math.min(limit, Math.abs(outerOffset)));
            corners.push(
              point
                .clone()
                .add(inner)
                .add(new Vector3(0, yOffset, 0)),
              point
                .clone()
                .add(outer)
                .add(new Vector3(0, outerHeight, 0)),
            );
          }
          const order = outerOffset > innerOffset ? [0, 1, 2, 2, 1, 3] : [0, 2, 1, 2, 3, 1];
          for (const corner of order) {
            const point = corners[corner];
            positions.push(point.x, point.y, point.z);
            vertexColors.push(shade.r, shade.g, shade.b);
            uvs.push((distance + (corner < 2 ? from : to)) / width, corner % 2);
          }
          from = to;
        }
        distance += length;
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
      geometry.setAttribute("color", new BufferAttribute(new Float32Array(vertexColors), 3));
      geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
      geometry.computeVertexNormals();
      const mesh = new Mesh(geometry, surface ?? kerbMaterial);
      mesh.receiveShadow = true;
      return mesh;
    };

    // Kerbs are limited to braking zones, apexes, and corner exits.
    this.kerbRuns.forEach(([start, end, side]) => {
      const inside = this.roadWidth * side;
      const outside = (this.roadWidth + 2.15) * side;
      const runoffInside = (this.roadWidth + 2.15) * side;
      const runoffOutside = (this.roadWidth + (this.id === "suzuka" ? 5.0 : 7.5)) * side;
      const runoffColors = this.id === "suzuka" ? [0x737a77, 0x68726c] : [0x59736a, 0x607a70];
      const runoffSurface = this.silverstoneMaterials.runoff;
      this.root.add(buildDetailStrip(start, end, runoffInside, runoffOutside, 0.085, runoffColors, 10, runoffSurface));
      const paint = this.id === "suzuka" ? [0xf6f3e9, 0xd81929] : [0xf6f3e9, 0x141826];
      // Low bevels give the kerbs a clear silhouette without blocky steps.
      const bevelInside = inside + side * 0.3;
      const bevelOutside = outside - side * 0.3;
      this.root.add(buildDetailStrip(start, end, inside, bevelInside, 0.098, paint, 4, kerbMaterial, 0.2));
      this.root.add(buildDetailStrip(start, end, bevelInside, bevelOutside, 0.2, paint, 4, kerbMaterial));
      this.root.add(buildDetailStrip(start, end, bevelOutside, outside, 0.2, paint, 4, kerbMaterial, 0.088));
    });

    const lineMaterial = new MeshStandardMaterial({
      color: 0xf4f1e8,
      roughness: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const startPoint = this.samples[0];
    const startNormal = this.normals[0];
    const finishColumns = 56;
    const finishRows = 2;
    const finishCellWidth = (this.roadWidth * 2) / finishColumns;
    const finishCellDepth = 0.42;
    const finishCellGeometry = new PlaneGeometry(finishCellWidth, finishCellDepth);
    finishCellGeometry.rotateX(-Math.PI / 2);
    const finishPaint = new InstancedMesh(finishCellGeometry, lineMaterial, (finishColumns * finishRows) / 2);
    finishPaint.name = "formula-checkered-finish-line";
    const finishFrame = new Object3D();
    const finishMatrix = new Matrix4();
    finishFrame.position.copy(startPoint);
    finishFrame.position.y += 0.105;
    finishFrame.rotation.y = Math.atan2(-startNormal.z, startNormal.x);
    finishFrame.updateMatrix();
    let finishCell = 0;
    for (let row = 0; row < finishRows; row += 1) {
      for (let column = 0; column < finishColumns; column += 1) {
        if ((row + column) % 2 !== 0) continue;
        finishMatrix
          .copy(finishFrame.matrix)
          .multiply(
            new Matrix4().makeTranslation(-this.roadWidth + finishCellWidth * (column + 0.5), 0, (row - 0.5) * finishCellDepth),
          );
        finishPaint.setMatrixAt(finishCell++, finishMatrix);
      }
    }
    finishPaint.instanceMatrix.needsUpdate = true;
    finishPaint.receiveShadow = true;
    this.root.add(finishPaint);
  }

  /** Idempotently detach this stage and release only resources it owns. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeFromParent();
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<MeshStandardMaterial>();
    this.root.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      if (mesh instanceof InstancedMesh) mesh.dispose();
      if (mesh.geometry) geometries.add(mesh.geometry as BufferGeometry);
      const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of meshMaterials) {
        if (material && material instanceof MeshStandardMaterial) materials.add(material);
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const map of new Set([...materials].map((material) => material.map))) map?.dispose();
    for (const material of materials) {
      material.dispose();
    }
    this.root.clear();
  }
}
