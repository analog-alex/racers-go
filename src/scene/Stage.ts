import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Matrix4,
  Object3D,
  PlaneGeometry,
  Vector3,
} from "three";
import type { CircuitDefinition } from "../core/Circuit";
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
  // Simplified from the modern 5.807 km GP layout. These GPS-shaped points
  // preserve the real corner sequence: First/Second Curve, the Esses,
  // Dunlop, both Degners, Hairpin, Spoon, 130R, Casio Triangle, and the last
  // corner. The west-straight return is elevated where it crosses Degner.
  [287, 0, 28],
  [400, 0, 289], [405, 0, 330], [397, 0, 379], [389, 0, 398],
  [378, 0, 405], [365, 0, 400], [358, 0.5, 390], [310, 1.5, 262],
  [278, 2.5, 255], [263, 3.5, 242], [239, 4.5, 136], [225, 5.5, 121],
  [187, 6.5, 114], [173, 7.5, 98], [164, 8.5, 45], [177, 9.5, -42],
  [170, 10, -76], [153, 9.5, -96], [114, 8.5, -121], [86, 7.5, -116],
  [49, 6, -76], [0, 4, 34], [-65, 2, 45], [-80, 0, -40],
  [-94, 0, -196], [-77, 1, -289], [-79, 1.5, -300], [-85, 1.5, -305],
  [-92, 1, -300], [-126, 0.5, -199], [-145, 0, -166], [-163, 0, -152],
  [-206, 0, -148], [-263, 0, -182], [-290, 0, -220], [-312, 0, -276],
  [-342, 0, -396], [-366, 0, -405], [-384, 0, -399], [-399, 0, -382],
  [-405, 0, -357], [-400, 0, -319], [-363, 1.4, -256],
  [-315, 3.2, -194], [-262, 5, -149], [-61, 7.4, -17], [-38, 6.2, -24],
  [0, 3.2, -59], [83, 0.8, -193], [103, 0, -171], [134, 0, -206],
  [165, 0, -203], [196, 0, -173], [216, 0, -134],
] as const;

export interface NearestTrackResult {
  index: number;
  distance: number;
  side: number;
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
  private readonly renderSamples: Vector3[];
  private readonly renderNormals: Vector3[];
  private readonly tangents: Vector3[] = [];
  private readonly normals: Vector3[] = [];
  private readonly silverstoneMaterials: SilverstoneMaterials;
  private readonly vergeLimits: [number, number][];
  private readonly minimapCaches = new WeakMap<HTMLCanvasElement, MinimapCache>();
  private readonly mapCenterX: number;
  private readonly mapCenterZ: number;
  private readonly mapScale: number;
  private disposed = false;
  readonly startLights: MeshStandardMaterial[];

  constructor(circuit: CircuitDefinition) {
    this.id = circuit.id;
    this.definition = circuit;
    this.curve = new CatmullRomCurve3(
      (circuit.id === "silverstone" ? SILVERSTONE_TRACK_POINTS : SUZUKA_TRACK_POINTS).map(([x, y, z]) => new Vector3(x, y, z)),
      true,
      "catmullrom",
      0.35,
    );
    this.samples = this.curve.getPoints(700);
    // Refine only the visible mesh; gameplay and authored landmark indices
    // retain their original 700-segment parameterization.
    this.renderSamples = this.curve.getPoints(2800);
    this.renderNormals = this.renderSamples.map((_, index) => {
      const tangent = this.curve.getTangent(index / 2800);
      return new Vector3(-tangent.z, 0, tangent.x).normalize();
    });
    // A ribbon wider than the local radius folds through itself on the
    // inside of hairpins. Bound paint and verge offsets by the perpendicular
    // bisectors to nearby stations on the same road, leaving physics intact.
    this.vergeLimits = this.renderSamples.map((p, i) => {
      const limits: [number, number] = [32, 32];
      const normal = this.renderNormals[i];
      const count = this.renderSamples.length - 1;
      for (let d = -220; d <= 220; d++) {
        if (!d) continue;
        const q = this.renderSamples[(i + d + count) % count];
        const dx = q.x - p.x,
          dz = q.z - p.z;
        const dot = dx * normal.x + dz * normal.z;
        if (Math.abs(dot) < 0.00001) continue;
        const side = dot > 0 ? 1 : 0;
        limits[side] = Math.min(limits[side], (dx * dx + dz * dz) / (2 * Math.abs(dot)));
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
    this.roadWidth = 14;
    this.silverstoneMaterials = createSilverstoneMaterials(this.id === "suzuka");
    this.samples.forEach((_, index) => {
      const tangent = this.curve.getTangent(index / (this.samples.length - 1)).normalize();
      this.tangents.push(tangent);
      this.normals.push(new Vector3(-tangent.z, 0, tangent.x).normalize());
    });
    this.buildGround();
    this.buildRoad();
    if (this.id === "suzuka") {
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
    let bestIndex = Math.max(0, Math.min(this.samples.length - 1, hint));
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    const from = Math.max(0, bestIndex - 60);
    const to = Math.min(this.samples.length - 1, bestIndex + 60);
    for (let index = from; index <= to; index += 1) {
      const distanceSq = point.distanceToSquared(this.samples[index]);
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestIndex = index;
      }
    }
    const sample = this.samples[bestIndex];
    result.index = bestIndex;
    result.distance = Math.sqrt(bestDistanceSq);
    result.side = (point.x - sample.x) * this.normals[bestIndex].x + (point.z - sample.z) * this.normals[bestIndex].z;
    return result;
  }

  /** Compatibility wrapper for non-hot-path callers. */
  nearest(point: Vector3, hint: number): NearestTrackResult {
    return this.nearestInto(point, hint, { index: 0, distance: 0, side: 0 });
  }

  roadHeight(index: number): number {
    return this.samples[Math.max(0, Math.min(this.samples.length - 1, index))].y + 0.42;
  }

  tangent(index: number): Vector3 {
    return this.tangents[Math.max(0, Math.min(this.tangents.length - 1, index))];
  }

  normal(index: number): Vector3 {
    return this.normals[Math.max(0, Math.min(this.normals.length - 1, index))];
  }

  trackClearance(position: Vector3, sourceIndex: number, localWindow = 45): number {
    const finalIndex = this.samples.length - 1;
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    // The last sample duplicates the first on this closed curve.
    for (let index = 0; index < finalIndex; index += 1) {
      const directDelta = Math.abs(index - sourceIndex);
      const circularDelta = Math.min(directDelta, finalIndex - directDelta);
      if (circularDelta <= localWindow) continue;
      const sample = this.samples[index];
      const dx = position.x - sample.x;
      const dz = position.z - sample.z;
      bestDistanceSq = Math.min(bestDistanceSq, dx * dx + dz * dz);
    }
    return Math.sqrt(bestDistanceSq);
  }

  surfaceGrip(_index: number, side: number): number {
    return Math.abs(side) > this.roadWidth - 0.7 ? 0.42 : 1;
  }

  drawMinimapStatic(canvas: HTMLCanvasElement): void {
    const cache = this.getMinimapCache(canvas);
    if (cache.drawn) return;
    const context = cache.staticContext;
    context.clearRect(0, 0, 190, 190);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "rgba(255,255,255,.22)";
    context.lineWidth = 7;
    context.beginPath();
    for (let index = 0; index < this.samples.length; index += 1) {
      const point = this.samples[index];
      const x = 95 + (point.x - this.mapCenterX) * this.mapScale;
      const y = 95 + (point.z - this.mapCenterZ) * this.mapScale;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
    context.strokeStyle = "#f8f4df";
    context.lineWidth = 3;
    context.stroke();
    const finish = this.samples[this.samples.length - 1];
    const finishX = 95 + (finish.x - this.mapCenterX) * this.mapScale;
    const finishY = 95 + (finish.z - this.mapCenterZ) * this.mapScale;
    context.fillStyle = "#ffffff";
    context.fillRect(finishX - 4, finishY - 4, 8, 8);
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
    cache.context.arc(x, y, 6, 0, Math.PI * 2);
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
    const xs = this.samples.map((point) => point.x);
    const zs = this.samples.map((point) => point.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    const width = Math.max(2400, maxX - minX + 900);
    const depth = Math.max(1800, maxZ - minZ + 900);
    const ground = new Mesh(new PlaneGeometry(width, depth), this.silverstoneMaterials.grass);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((minX + maxX) / 2, -0.1, (minZ + maxZ) / 2);
    ground.receiveShadow = true;
    this.root.add(ground);
  }

  private buildRoad(): void {
    const line = new MeshStandardMaterial({
      color: 0xf0eee6,
      roughness: 1,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const makeStrip = (innerOffset: number, outerOffset: number, yOffset: number, surface: MeshStandardMaterial): Mesh => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const asphalt = surface === this.silverstoneMaterials.asphalt;
      const rubber = surface === this.silverstoneMaterials.decal;
      let distance = 0;
      const count = this.renderSamples.length - 1;
      for (let i = 0; i <= count; i++) {
        const p = this.renderSamples[i];
        if (i > 0) distance += p.distanceTo(this.renderSamples[i - 1]);
        const n = this.renderNormals[i];
        const [left, right] = this.vergeLimits[i];
        const prev = this.renderNormals[(i + count - 46) % count];
        const next = this.renderNormals[(i + 46) % count];
        const bias = rubber ? Math.tanh((next.x * prev.z - next.z * prev.x) * 1.5) * -8 : 0;
        for (const offset of [innerOffset, outerOffset]) {
          const width = asphalt ? offset : Math.max(-left, Math.min(right, offset + bias));
          const x = p.x + n.x * width,
            z = p.z + n.z * width;
          positions.push(x, p.y + yOffset, z);
          // Project the aggregate in world space so even very sharp bends
          // share the same texel density and have no seams at the lap join.
          if (asphalt) uvs.push(x / 28, z / 28);
          else uvs.push(distance / 58, offset === innerOffset ? 0 : 1);
        }
        if (i === 0) continue;
        const base = (i - 1) * 2;
        for (const [j, k, l] of [
          [base, base + 1, base + 2],
          [base + 2, base + 1, base + 3],
        ]) {
          const dx = positions[k * 3] - positions[j * 3];
          const dz = positions[k * 3 + 2] - positions[j * 3 + 2];
          const area = dz * (positions[l * 3] - positions[j * 3]) - dx * (positions[l * 3 + 2] - positions[j * 3 + 2]);
          if (area > 0) indices.push(j, k, l);
          else if (asphalt) indices.push(j, l, k);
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
    // Match the exact shoulder vertices. On the inside of a tight turn the
    // grass must end before the next strip of asphalt starts.
    const positions: number[] = [],
      indices: number[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < this.renderSamples.length; i++) {
        const p = this.renderSamples[i];
        const n = this.renderNormals[i];
        const limit = this.vergeLimits[i][side > 0 ? 1 : 0];
        const edge = Math.min(16.99, limit);
        const outer = Math.min(limit, 23 + Math.max(p.y, 0));
        const foot = p.clone().addScaledVector(n, outer * side);
        const base = positions.length / 3;
        for (const [offset, height] of [
          [edge, p.y + 0.052],
          [Math.min(19.2, limit), p.y + 0.02],
          [this.trackClearance(foot, Math.round(i / 4)) < 18 ? edge : outer, -0.23],
        ]) {
          positions.push(p.x + n.x * offset * side, height, p.z + n.z * offset * side);
        }
        if (i === 0 || (i > 560 * 4 && i < 610 * 4) || limit < 14.1 || p.y < -0.08) continue;
        for (const v of [base, base + 1]) indices.push(v - 3, v - 2, v, v, v - 2, v + 1);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const bank = new Mesh(geometry, new MeshStandardMaterial({ color: 0x66823e, side: DoubleSide }));
    bank.receiveShadow = true;
    this.root.add(bank);
  }

  private buildSuzukaCrossover(): void {
    const railMaterial = new MeshStandardMaterial({ color: 0xc2cbd0, roughness: 0.55, metalness: 0.32, side: DoubleSide });
    const undersideMaterial = new MeshStandardMaterial({ color: 0x303b43, roughness: 0.8, metalness: 0.1, side: DoubleSide });
    const bridgeStart = 560 * 4;
    const bridgeEnd = 610 * 4;
    const undersidePositions: number[] = [];
    const undersideIndices: number[] = [];

    // The road ribbon already provides the bridge deck. Add one continuous
    // underside below it instead of overlapping boxes, which protruded through
    // the sloped asphalt. This range isolates the west-straight crossover and
    // deliberately excludes the naturally elevated Esses.
    for (let index = bridgeStart; index <= bridgeEnd; index += 1) {
      const point = this.renderSamples[index];
      const normal = this.renderNormals[index];
      for (const side of [-1, 1]) {
        undersidePositions.push(
          point.x + normal.x * side * (this.roadWidth + 3),
          point.y - 0.42,
          point.z + normal.z * side * (this.roadWidth + 3),
        );
      }
      for (const side of [-1, 1]) {
        undersidePositions.push(
          point.x + normal.x * side * (this.roadWidth + 3),
          point.y + 0.02,
          point.z + normal.z * side * (this.roadWidth + 3),
        );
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

    for (const side of [-1, 1]) {
      const railPositions: number[] = [];
      const railIndices: number[] = [];
      for (let index = bridgeStart; index <= bridgeEnd; index += 1) {
        const point = this.renderSamples[index];
        const normal = this.renderNormals[index];
        const x = point.x + normal.x * side * (this.roadWidth + 1.6);
        const z = point.z + normal.z * side * (this.roadWidth + 1.6);
        railPositions.push(x, point.y + 0.12, z, x, point.y + 1.35, z);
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
      // Separate faces preserve hard paint boundaries instead of interpolating
      // red into white. Stripe lengths are measured in world units.
      for (let index = start * 4; index < end * 4; index += 1) {
        const p = this.renderSamples[index];
        const q = this.renderSamples[index + 1];
        const direction = outerOffset > 0 ? 1 : 0;
        if (Math.min(this.vergeLimits[index][direction], this.vergeLimits[index + 1][direction]) < Math.abs(innerOffset))
          continue;
        const length = p.distanceTo(q);
        let from = 0;
        while (from < length - 1e-8) {
          const stripe = Math.floor((distance + from + 1e-7) / stripeLength);
          const to = Math.min(length, (stripe + 1) * stripeLength - distance);
          const shade = palette[stripe % palette.length];
          const corners: Vector3[] = [];
          for (const along of [from, to]) {
            const t = along / length;
            const point = p.clone().lerp(q, t);
            const normal = this.renderNormals[index].clone().lerp(this.renderNormals[index + 1], t);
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
      const mesh = new Mesh(
        geometry,
        surface ?? new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: DoubleSide }),
      );
      mesh.receiveShadow = true;
      return mesh;
    };

    // Kerbs are limited to braking zones and apexes, like the real circuit.
    // Smooth ribbons remove the overlaps and gaps caused by individual boxes.
    const kerbRuns: ReadonlyArray<readonly [number, number, -1 | 1]> =
      this.id === "suzuka"
        ? [
            [35, 66, -1],
            [67, 92, -1],
            [102, 124, 1],
            [125, 147, -1],
            [148, 171, 1],
            [173, 196, -1],
            [199, 222, 1],
            [235, 261, -1],
            [268, 292, 1],
            [309, 336, -1],
            [350, 379, 1],
            [396, 432, -1],
            [433, 470, -1],
            [480, 510, 1],
            [575, 611, -1],
            [625, 650, 1],
            [651, 670, -1],
            [671, 690, 1],
          ]
        : [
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
    kerbRuns.forEach(([start, end, side]) => {
      const inside = this.roadWidth * side;
      const outside = (this.roadWidth + 2.15) * side;
      const runoffInside = (this.roadWidth + 2.1) * side;
      const runoffOutside = (this.roadWidth + (this.id === "suzuka" ? 5.2 : 7.5)) * side;
      const runoffColors = this.id === "suzuka" ? [0x737a77, 0x68726c] : [0x59736a, 0x607a70];
      const runoffSurface = this.silverstoneMaterials.runoff;
      this.root.add(buildDetailStrip(start, end, runoffInside, runoffOutside, 0.085, runoffColors, 10, runoffSurface));
      const paint = this.id === "suzuka" ? [0xf6f3e9, 0xd81929] : [0xf6f3e9, 0x141826];
      // Low bevels give the kerbs a clear silhouette without blocky steps.
      const bevelInside = inside + side * 0.3;
      const bevelOutside = outside - side * 0.3;
      this.root.add(buildDetailStrip(start, end, inside, bevelInside, 0.095, paint, 4, undefined, 0.2));
      this.root.add(buildDetailStrip(start, end, bevelInside, bevelOutside, 0.2, paint, 4));
      this.root.add(buildDetailStrip(start, end, bevelOutside, outside, 0.2, paint, 4, undefined, 0.085));
    });

    const lineMaterial = new MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.82 });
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
