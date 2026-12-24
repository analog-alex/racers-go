import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";
import { randomSource } from "./Light";
import type { Stage } from "./Stage";

const white = 0xf2f2eb,
  concrete = 0xa2abb1,
  steel = 0x566270,
  dark = 0x162134;
const red = 0xe51633,
  blue = 0x1745a1;
const up = new Vector3(0, 1, 0);

function texture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// One instance buffer per spatial cell and primitive, including per-instance paint.
class Scenery {
  private readonly cells = new Map<string, { geometry: BufferGeometry; matrices: Matrix4[]; colors: Color[] }>();
  private readonly block = new BoxGeometry();
  private readonly crown = new IcosahedronGeometry(1, 0);
  private readonly obj = new Object3D();
  private readonly frame = new Matrix4();
  private readonly material = new MeshStandardMaterial({ roughness: 0.8 });

  setFrame(origin: Vector3, yaw = 0) {
    this.frame.makeRotationY(yaw).setPosition(origin);
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    roll = 0,
    pitch = 0,
    geometry: BufferGeometry = this.block,
  ) {
    this.obj.position.set(x, y, z);
    this.obj.rotation.set(pitch, 0, roll);
    this.obj.scale.set(w, h, d);
    this.obj.updateMatrix();
    this.add(geometry, this.obj.matrix.clone().premultiply(this.frame), color);
  }

  private add(geometry: BufferGeometry, matrix: Matrix4, color: number) {
    const m = matrix.elements;
    const id = [geometry.id, Math.floor(m[12] / 210), Math.floor(m[14] / 210)].join("/");
    let cell = this.cells.get(id);
    if (!cell) {
      cell = { geometry, matrices: [], colors: [] };
      this.cells.set(id, cell);
    }
    cell.matrices.push(matrix);
    cell.colors.push(new Color(color));
  }

  beam(a: Vector3, b: Vector3, width: number, height: number, color: number) {
    this.obj.position.lerpVectors(a, b, 0.5);
    this.obj.lookAt(b);
    this.obj.scale.set(width, height, a.distanceTo(b) + 0.03);
    this.obj.updateMatrix();
    this.add(this.block, this.obj.matrix.clone(), color);
  }

  tree(p: Vector3, size: number, color: number) {
    this.setFrame(p);
    // Sink trunk 0.15 m into the ground plane (y = -0.10) so no tree floats.
    const trunkH = size * 0.7 + 0.15;
    this.box(0, trunkH / 2 - 0.15, 0, size * 0.09, trunkH, size * 0.09, 0x514333);
    this.box(0, size * 0.77, 0, size * 0.46, size * 0.56, size * 0.46, color, 0, 0, this.crown);
    this.box(size * 0.24, size * 0.66, 0, size * 0.36, size * 0.41, size * 0.37, color, 0.5, 0, this.crown);
  }

  // Smaller overlapping crowns break up the silhouette at passing distance.
  // Reuse the distant trees' instance batches, including their shadows.
  tracksideTree(p: Vector3, height: number, color: number, random: () => number) {
    this.setFrame(p, random() * Math.PI * 2);
    this.box(0, height * 0.3 - 0.15, 0, 0.48, height * 0.6, 0.48, 0x473a2d);
    const width = height * (0.18 + random() * 0.13);
    this.box(0, height * 0.71, 0, width, height * 0.36, width, color, 0, 0, this.crown);
    for (let i = 0; i < 7; i++) {
      const angle = i * 2.4;
      const r = width * (0.54 + random() * 0.26);
      const y = height * (0.35 + i * 0.064 + random() * 0.06);
      this.box(Math.sin(angle) * r, y, Math.cos(angle) * r, r, height * 0.19, r,
        color, random(), angle, this.crown);
    }
  }

  flush(stage: Stage) {
    for (const { geometry, matrices, colors } of this.cells.values()) {
      const mesh = new InstancedMesh(geometry, this.material, matrices.length);
      matrices.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, colors[i]);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      stage.root.add(mesh);
    }
  }
}

function makePanelPlacer(stage: Stage) {
  const materials = new Map<CanvasTexture, MeshStandardMaterial>();
  return (map: CanvasTexture, position: Vector3, yaw: number, width: number, height: number, pitch = 0) => {
    let mat = materials.get(map);
    if (!mat) {
      mat = new MeshStandardMaterial({ map, roughness: 0.74, side: DoubleSide });
      materials.set(map, mat);
    }
    const mesh = new Mesh(new PlaneGeometry(width, height), mat);
    mesh.rotation.order = "YXZ";
    mesh.rotation.set(pitch, yaw, 0);
    mesh.position.copy(position);
    mesh.receiveShadow = true;
    stage.root.add(mesh);
  };
}

function sign(label: string, japan: boolean) {
  return texture(2048, 160, (ctx) => {
    ctx.fillStyle = japan ? "#bc0621" : "#101c39";
    ctx.fillRect(0, 0, 2048, 160);
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 ? "#fcfaff" : japan ? "#751128" : "#ef2443";
        const x = (side ? 1690 : -20) + i * 66;
        ctx.beginPath();
        ctx.moveTo(x, 160);
        ctx.lineTo(x + 89, 0);
        ctx.lineTo(x + 133, 0);
        ctx.lineTo(x + 44, 160);
        ctx.fill();
      }
    }
    ctx.font = "italic 1000 126px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.fillText(label, 1024, 126, 1160);
  });
}

function chevronTexture(turnRight: boolean) {
  return texture(512, 128, (ctx) => {
    ctx.fillStyle = "#111722";
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = "#f7f5ee";
    for (let i = 0; i < 4; i++) {
      const baseX = i * 128 + 16;
      ctx.beginPath();
      if (turnRight) {
        ctx.moveTo(baseX, 14);
        ctx.lineTo(baseX + 46, 14);
        ctx.lineTo(baseX + 94, 64);
        ctx.lineTo(baseX + 46, 114);
        ctx.lineTo(baseX, 114);
        ctx.lineTo(baseX + 48, 64);
      } else {
        ctx.moveTo(baseX + 94, 14);
        ctx.lineTo(baseX + 48, 14);
        ctx.lineTo(baseX, 64);
        ctx.lineTo(baseX + 48, 114);
        ctx.lineTo(baseX + 94, 114);
        ctx.lineTo(baseX + 46, 64);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#e51633";
    ctx.fillRect(0, 0, 512, 8);
    ctx.fillRect(0, 120, 512, 8);
  });
}

function grandstand(
  s: Scenery,
  panel: ReturnType<typeof makePanelPlacer>,
  stage: Stage,
  origin: Vector3,
  yaw: number,
  side: number,
  length: number,
  crowd: CanvasTexture,
) {
  s.setFrame(origin, yaw);
  const japan = stage.id === "suzuka";
  const accent = japan ? red : blue;
  for (let i = 0; i < 12; i++) {
    const h = 2.7 + i * 0.76 + 0.15;
    s.box(side * (i * 1.35 - 7.5), h / 2 - 0.15, 0, 1.36, h, length, i % 3 ? steel : concrete);
    s.box(side * (i * 1.35 - 7.5), h - 0.15, 0, 1.33, 0.16, length, accent);
  }
  const bank = origin.clone().addScaledVector(new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), side * -0.33);
  bank.y += 7.59;
  panel(crowd, bank, yaw - (side * Math.PI) / 2, length, 18.3, -1.06);
  for (let z = -length / 2; z <= length / 2; z += 10) {
    s.box(side * 7.7, 7.675, z, 0.47, 15.65, 0.36, steel);
    s.box(0, 14.22, z, 18, 0.27, 0.25, white, -side * 0.1);
    s.box(side * 5.4, 12.76, z, 0.23, 5.8, 0.22, concrete, side * 0.92);
    s.box(-side * 8.15, 1.925, z, 0.24, 4.15, 0.19, concrete);
    if (z < length / 2) {
      s.box(-side * 0.65, 15.67, z + 5, 20.4, 0.36, 9.97, white, -side * 0.15);
      s.box(-side * 10.67, 16.9, z + 5, 0.31, 0.74, 9.97, accent);
      s.box(-side * 10.67, 17.32, z + 5, 0.35, 0.15, 9.97, white);
    }
  }
  s.box(-side * 8.15, 3.98, 0, 0.1, 0.09, length, white);
}

function pitLane(s: Scenery, stage: Stage, origin: Vector3, yaw: number) {
  s.setFrame(origin, yaw);
  const japan = stage.id === "suzuka";
  const accent = japan ? red : blue;
  // Start apron outside the 17.65 m pit wall and ground all structures to y = -0.15.
  s.box(26.85, -0.048, 0, 18, 0.204, 176, 0x56616b);
  for (const x of [19.8, 22.8, 27.6, 28.6]) s.box(x, 0.06, 0, 0.125, 0.01, 171, x === 27.6 ? 0xf4bf1d : white);
  s.box(41.5, 4.925, 0, 16, 10.15, 160, concrete);
  s.box(40.48, 8.2, 0, 16, 4.35, 159.9, 0x223952);
  for (const y of [5.9, 8.6, 10.48]) s.box(39.45, y, 0, 18, 0.24, 161, white);
  s.box(30.45, 5.45, 0, 0.28, 0.8, 161, accent);
  if (japan) {
    // One continuous roof slab and red fascia on Suzuka prevents coplanar bay seams.
    s.box(38.5, 11.38, 0, 21, 0.46, 160.2, white);
    s.box(28.1, 11.28, 0, 0.25, 0.58, 160.2, red);
  }
  for (let i = 0; i < 20; i++) {
    const z = i * 8 - 76;
    s.box(33.4, 2.38, z, 0.36, 4.77, 7.42, dark);
    s.box(33.22, 2.18, z, 0.13, 4.31, 6.8, i % 4 === 0 ? 0x273440 : steel);
    s.box(33.05, 3, z, 0.1, 0.8, 6.8, 0x192331);
    s.box(33.04, 4.51, z, 0.1, 0.31, 6.86, [red, blue, 0x00848f, 0xffb400][i % 4]);
    for (const dz of [-3.88, -1.33, 1.33]) s.box(32.45, 8.25, z + dz, 0.17, 4.4, 0.116, concrete);
    s.box(30.5, 8.86, z, 0.06, 0.085, 8, steel);
    s.box(30.5, 8.7, z, 0.09, 1, 0.08, steel);
    // Silverstone's folded, rising roofline; Suzuka's flat eaves sit above.
    const pitch = japan ? 0 : i % 5 < 3 ? 0.136 : -0.204;
    const lift = japan ? 0 : i % 5 < 3 ? ((i % 5) + 0.5) * 1.1 : (4.5 - (i % 5)) * 1.65;
    if (!japan) {
      s.box(38.5, 11.38 + lift, z, 21, 0.46, 8.13, white, -0.12, -pitch);
      s.box(28.1, 11.28 + lift + 1.24, z, 0.25, 0.58, 8.14, dark, 0, -pitch);
    }
    s.box(33.5, 11 + lift / 2, z, 0.31, 2.2 + lift, 0.3, concrete);
    if (i % 2 === 0) {
      // Pit-wall command stands sit behind the 17.65 m wall/catch fence without clipping.
      s.box(19.35, 1.32, z, 0.17, 2.7, 0.17, steel);
      s.box(19.35, 2.7, z, 2.1, 0.16, 5.2, white);
      s.box(19.35, 1.45, z, 1.25, 0.8, 4.2, dark);
    }
  }
  s.box(39.5, 8.925, -87.1, 14, 18.15, 14, white);
  for (const y of [10, 14, 18]) {
    s.box(38.5, y, -87.1, 18, 3.8, 16, 0x223952);
    s.box(38.5, y + 1.93, -87.1, 19, 0.44, 17, white);
  }
  s.box(38.5, 23, -87.1, 0.3, 7, 0.3, steel);
  s.box(38.5, 25, -87.1, 3.5, 0.54, 0.54, white);
}

function ferrisWheel(s: Scenery, stage: Stage, position: Vector3, yaw: number) {
  s.setFrame(position, yaw);
  const rimMaterial = new MeshStandardMaterial({ color: red });
  const innerRimGeometry = new TorusGeometry(25, 0.33, 6, 64);
  const outerRimGeometry = new TorusGeometry(28, 0.33, 6, 64);
  for (const z of [-2, 2]) {
    for (const geometry of [innerRimGeometry, outerRimGeometry]) {
      const rim = new Mesh(geometry, rimMaterial);
      rim.position.copy(position).addScaledVector(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), z);
      rim.position.y += 34;
      rim.rotation.y = yaw;
      stage.root.add(rim);
    }
    for (const side of [-1, 1]) s.box(side * 7.5, 17, z * 1.94, 1.1, 38, 1.12, white, side * 0.418);
    for (let i = 0; i < 16; i++) s.box(0, 34, z, 0.15, 56, 0.15, red, (i * Math.PI) / 16);
  }
  s.box(0, 34, 0, 4, 4, 10, red);
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16,
      x = 28 * Math.sin(a),
      y = 34 + 28 * Math.cos(a);
    s.box(x, y, 0, 0.26, 0.26, 4.4, red);
    s.box(x, y - 1.6, 0, 2.4, 2.8, 3, i % 4 === 0 ? blue : red);
    s.box(x, y - 1.35, 0, 2.45, 1.35, 3.05, 0x26415d);
    s.box(x, y - 0.27, 0, 2.51, 0.22, 3.08, white);
  }
}

function landscape(stage: Stage, s: Scenery, random: () => number, exclusions: readonly { center: Vector3; radius: number }[]) {
  const japan = stage.id === "suzuka";
  const center = new Vector3(japan ? 0 : 420, 0, japan ? 0 : 360);
  const maxTreeRadius = japan ? 770 : 845;
  for (let layer = 0; layer < 2; layer++) {
    const positions: number[] = [],
      indices: number[] = [];
    for (let i = 0; i <= 128; i++) {
      const angle = (2 * Math.PI * i) / 128;
      const r = (japan ? 887 : 958) + layer * 155;
      const height =
        (japan ? 78 : 24) *
        (1 + 0.36 * Math.sin(angle * 5) + 0.19 * Math.sin(angle * 12) + random() * 0.14 + layer * 0.6);
      for (const [radius, y] of [
        [r - 95, -2],
        [r, height],
      ]) {
        positions.push(center.x + radius * Math.cos(angle), y, center.z + radius * Math.sin(angle));
      }
      const j = i * 2;
      if (i > 0) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    stage.root.add(
      new Mesh(geometry, new MeshStandardMaterial({ color: japan ? 0x526d69 : 0x6a8149, side: DoubleSide })),
    );
  }
  const excluded = (p: Vector3) => {
    if (p.distanceTo(center) > maxTreeRadius) return true;
    for (const zone of exclusions) {
      if (Math.hypot(p.x - zone.center.x, p.z - zone.center.z) < zone.radius) return true;
    }
    return false;
  };
  const palette = japan ? [0x20503d, 0x356544, 0x416c33, 0x4a793d] : [0x435b2a, 0x5c7738, 0x335731, 0x6d8134];
  for (let i = 0; i < (japan ? 3000 : 1850); i++) {
    const p = center.clone().add(new Vector3((random() - 0.5) * 1550, 0, (random() - 0.5) * 1340));
    if (excluded(p)) continue;
    const dist = stage.trackClearance(p, 0, -1);
    if (dist < 68 || dist > 320) continue;
    const size = (5 + random() * 11) * (japan ? 1.24 : 1);
    s.tree(p, size, palette[i % 4]);
    if (dist < 135) {
      for (let k = 0; k < 3; k++) {
        const shrub = p.clone().add(new Vector3(random() * 16 - 8, 0, random() * 16 - 8));
        if (excluded(shrub) || stage.trackClearance(shrub, 0, -1) < 58) continue;
        s.tree(shrub, size * (0.37 + random() * 0.46), palette[(i + k) % 4]);
      }
    }
  }
}

// Lay connected walls, catch fencing and embankments at physical intervals.
// Uses 3D-aware same-level clearance and adaptive verge clamping so dividing
// barriers stay continuous through every close approach and underpass.
function perimeter(stage: Stage, s: Scenery) {
  const japan = stage.id === "suzuka";
  const length = stage.curve.getLength();
  const sampleCount = stage.samples.length - 1;
  const meshMap = texture(128, 128, (ctx) => {
    ctx.strokeStyle = "#29343a";
    ctx.lineWidth = 1.65;
    for (let x = -128; x <= 256; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x - 128, 128);
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 128, 128);
      ctx.stroke();
    }
  });
  meshMap.wrapS = meshMap.wrapT = RepeatWrapping;
  const meshMaterial = new MeshStandardMaterial({
    map: meshMap,
    transparent: true,
    side: DoubleSide,
    // The blurred view needs the distance to the mesh, even against sky.
    depthWrite: true,
    opacity: 0.72,
  });

  // Round steps to a multiple of 10 so pit-wall paint cadence wraps seamlessly at 0/700.
  const steps = Math.max(10, Math.round(length / 4.5 / 10) * 10);

  for (const side of [-1, 1] as const) {
    const fence: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    let last: Vector3 | undefined;
    let lastWasFenced = false;

    const emitSegment = (
      from: Vector3,
      to: Vector3,
      normal: Vector3,
      stepIndex: number,
      isPit: boolean,
      fenced: boolean,
      needStartPost: boolean,
    ) => {
      const a = from.clone(),
        b = to.clone();
      const paint = isPit
        ? stepIndex % 10 < 6
          ? dark
          : japan
            ? red
            : blue
        : japan
          ? [white, red, white, 0x208759][Math.floor(stepIndex / 3) % 4]
          : stepIndex % 12 < 6
            ? white
            : 0x25457d;
      const minY = Math.min(a.y, b.y);
      const maxY = Math.max(a.y, b.y);
      if (japan && maxY > 0.1) {
        const support = maxY + 0.3;
        s.beam(
          a.clone().addScaledVector(up, -support / 2),
          b.clone().addScaledVector(up, -support / 2),
          0.42,
          support,
          concrete,
        );
      }
      // Extend ground-level wall bottoms to y = -0.15 so no barrier floats above ground (-0.10).
      const wallTop = maxY + 1.14;
      const wallBot = japan && maxY > 0.1 ? minY - 0.08 : Math.min(minY - 0.08, -0.15);
      const wallH = Math.max(1.22, wallTop - wallBot);
      const wallMidOffset = (wallBot + wallTop) * 0.5 - minY;
      const aWall = a.clone();
      const bWall = b.clone();
      aWall.y += wallMidOffset;
      bWall.y += wallMidOffset;
      s.beam(aWall, bWall, 0.41, wallH, paint);

      const aCap = a.clone();
      const bCap = b.clone();
      aCap.y += 1.19;
      bCap.y += 1.19;
      s.beam(aCap, bCap, 0.43, 0.115, concrete);

      if (fenced) {
        const base = fence.length / 3;
        for (const point of [aCap, bCap]) fence.push(point.x, point.y, point.z, point.x, point.y + 3.1, point.z);
        uv.push(0, 0, 0, 1.5, 2, 0, 2, 1.5);
        // Consistent counter-clockwise winding on both triangles preserves smooth normals.
        indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        const aTop = aCap.clone();
        const bTop = bCap.clone();
        aTop.y += 3.1;
        bTop.y += 3.1;
        s.beam(aTop, bTop, 0.068, 0.07, steel);
        const postBaseB = b.clone();
        postBaseB.y = Math.min(postBaseB.y, -0.15);
        s.beam(bTop, postBaseB, 0.092, 0.092, steel);
        s.beam(bTop, bTop.clone().addScaledVector(normal, -0.57).addScaledVector(up, 0.38), 0.085, 0.085, steel);
        if (needStartPost) {
          const postBaseA = a.clone();
          postBaseA.y = Math.min(postBaseA.y, -0.15);
          s.beam(aTop, postBaseA, 0.092, 0.092, steel);
          s.beam(aTop, aTop.clone().addScaledVector(normal, -0.57).addScaledVector(up, 0.38), 0.085, 0.085, steel);
        }
      }
    };

    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const t = stage.curve.getUtoTmapping(u, 0);
      const tangent = stage.uniformSpacing ? stage.curve.getTangentAt(u) : stage.curve.getTangent(t);
      const n = tangent.clone().cross(up).normalize().multiplyScalar(side);
      const p = stage.uniformSpacing ? stage.curve.getPointAt(u) : stage.curve.getPoint(t);
      if (japan && p.y < 0) p.y = 0;
      const samplePos = (stage.uniformSpacing ? u : t) * sampleCount;
      const forwardDist = u * length;
      const backwardDist = (1 - u) * length;
      const isPit = japan ? forwardDist < 185 || backwardDist < 28 : Math.min(forwardDist, backwardDist) < 196;

      const bridge = stage.bridgeRange ? samplePos > stage.bridgeRange[0] && samplePos < stage.bridgeRange[1] : false;
      if (bridge) {
        // Connect the last approach point directly to the bridge rail start before resetting.
        if (last && stage.bridgeRange) {
          const bStart = stage.bridgeRange[0];
          const railPt = stage.samples[bStart]
            .clone()
            .addScaledVector(stage.normal(bStart), side * (stage.roadWidth + 1.6));
          if (last.distanceTo(railPt) < 12) {
            emitSegment(last, railPt, n, i, false, false, false);
          }
        }
        last = undefined;
        lastWasFenced = false;
        continue;
      }

      let verge = stage.wallOffsetAt(stage.uniformSpacing ? u : t, side, p);
      let outer = p.clone().addScaledVector(n, verge);
      // Adaptively pull the dividing wall inward instead of deleting it when
      // another same-level leg runs close by; ignore overhead bridge decks (|dy| > 3.8 m).
      if (stage.trackClearance(outer, 0, -1, 3.8) < 15.8) {
        let fitted = false;
        for (let candidate = Math.min(verge, 22); candidate >= 16.0; candidate -= 1.0) {
          const probe = p.clone().addScaledVector(n, candidate);
          if (stage.trackClearance(probe, 0, -1, 3.8) >= 15.6) {
            verge = candidate;
            outer = probe;
            fitted = true;
            break;
          }
        }
        if (!fitted) {
          last = undefined;
          lastWasFenced = false;
          continue;
        }
      }

      // When resuming right after the crossover bridge, start from the bridge rail endpoint.
      if (!last && stage.bridgeRange && samplePos >= stage.bridgeRange[1] && samplePos <= stage.bridgeRange[1] + 2) {
        const bEnd = stage.bridgeRange[1];
        last = stage.samples[bEnd]
          .clone()
          .addScaledVector(stage.normal(bEnd), side * (stage.roadWidth + 1.6));
      }

      // Force catch fencing along pit straight and near close-approach sections for clear sightlines.
      const closeToOtherLeg = stage.trackClearance(p, Math.round(samplePos), 35, 3.8) < 62;
      const fenced = isPit || closeToOtherLeg || Math.sin(u * 41 + side) > -0.33;
      if (last) {
        const span = last.distanceTo(outer);
        if (span < 18) {
          // Subdivide long outer-corner chords so walls stay smooth without dropping gaps.
          const subSteps = Math.max(1, Math.ceil(span / 5.5));
          let prev = last;
          for (let sub = 1; sub <= subSteps; sub++) {
            const next = sub === subSteps ? outer : last.clone().lerp(outer, sub / subSteps);
            emitSegment(prev, next, n, i, isPit, fenced, fenced && !lastWasFenced && sub === 1);
            prev = next;
          }
          lastWasFenced = fenced;
        } else {
          lastWasFenced = false;
        }
      }
      last = outer;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(fence, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    stage.root.add(new Mesh(geometry, meshMaterial));
  }
}

export function buildVenue(stage: Stage) {
  const s = new Scenery();
  const panel = makePanelPlacer(stage);
  const japan = stage.id === "suzuka";
  const random = randomSource(japan ? 334 : 451);
  const title = japan ? "S U Z U K A   C I R C U I T" : "S I L V E R S T O N E";
  const mainSign = sign(title, japan);
  const raceSign = sign("R A C E R S    / /    G O", !japan);
  const crowd = texture(1024, 256, (ctx) => {
    const colors = ["#ebe9dd", "#274676", "#c53323", "#838a92", "#faba28", "#355364", "#202637"];
    ctx.fillStyle = japan ? "#70262b" : "#1c3559";
    ctx.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 90; j++) {
        if (random() < 0.12) continue;
        const x = j * 11.4 + random() * 3,
          y = i * 16 + random() * 3;
        ctx.fillStyle = colors[Math.floor(random() * colors.length)];
        ctx.fillRect(x, y + 5, 9, 10);
        ctx.fillStyle = random() < 0.7 ? "#342d2a" : "#e4ae8a";
        ctx.fillRect(x + 2, y, 5, 6);
      }
  });
  crowd.wrapS = RepeatWrapping;
  crowd.repeat.x = 2;

  const sampleCount = stage.samples.length - 1;
  const wrap = (index: number) => ((index % sampleCount) + sampleCount) % sampleCount;
  const point = (index: number, x = 0, y = 0, z = 0) => {
    const i = wrap(index);
    const p = stage.samples[i]
      .clone()
      .addScaledVector(stage.normal(i), x)
      .addScaledVector(stage.tangent(i), -z);
    p.y += y;
    return p;
  };
  const yaw = (index: number) => {
    const i = wrap(index);
    return Math.atan2(-stage.normal(i).z, stage.normal(i).x);
  };

  const pit = japan ? 17 : 16;
  const pitOrigin = point(pit);
  const pitYaw = yaw(pit);
  const pitFrameInv = new Matrix4().makeRotationY(pitYaw).setPosition(pitOrigin).invert();
  const overlapsPit = (worldPoint: Vector3, margin = 4) => {
    const local = worldPoint.clone().applyMatrix4(pitFrameInv);
    return local.x >= 16 - margin && local.x <= 51 + margin && local.z >= -96 - margin && local.z <= 90 + margin;
  };

  const ferrisPos = japan ? point(42, -74) : null;
  const exclusions: { center: Vector3; radius: number }[] = [];
  if (ferrisPos) exclusions.push({ center: ferrisPos, radius: 42 });

  landscape(stage, s, random, exclusions);
  perimeter(stage, s);
  pitLane(s, stage, pitOrigin, pitYaw);
  grandstand(s, panel, stage, point(pit, -35), pitYaw, -1, 160, crowd);

  if (japan && ferrisPos && stage.bridgeRange) {
    ferrisWheel(s, stage, ferrisPos, yaw(42) + 0.31);
    // Support the crossover bridge at uniform ~25 m arc-length intervals while
    // verifying both crosshead tips (±11 m) stay clear of the lower Degner leg.
    const [bStart, bEnd] = stage.bridgeRange;
    for (let index = bStart + 2; index <= bEnd - 2; index += 5) {
      const p = stage.samples[index];
      const height = p.y;
      if (height < 1.2) continue;
      if (stage.trackClearance(p, index, 45) < 24) continue;
      const leftTip = point(index, -11);
      const rightTip = point(index, 11);
      if (stage.trackClearance(leftTip, index, 45) < 19 || stage.trackClearance(rightTip, index, 45) < 19) continue;
      const slope = Math.asin(stage.tangent(index).y);
      s.setFrame(p, yaw(index));
      const colH = height - 0.15;
      s.box(0, -colH / 2 - 0.3, 0, 4.6, colH, 2.1, concrete);
      s.box(0, -0.84, 0, 22, 0.95, 2.2, steel, 0, slope);
    }
  }

  const grandstandIndices = japan
    ? [82, 168, 210, 352, 412, 464, 520, 646]
    : [70, 119, 197, 284, 353, 450, 524, 611];
  for (const index of grandstandIndices) {
    const side =
      stage.trackClearance(point(index, 48), 0, -1) > stage.trackClearance(point(index, -48), 0, -1) ? 1 : -1;
    const origin = point(index, 48 * side);
    const standYaw = yaw(index);
    const standFrame = new Matrix4().makeRotationY(standYaw).setPosition(origin);
    // Validate all four footprint corners against both track/bank clearance and pit complex.
    let clear = stage.trackClearance(origin, 0, -1) >= 42;
    if (clear) {
      for (const lx of [-10.5, 10.5]) {
        for (const lz of [-30, 0, 30]) {
          const corner = new Vector3(lx, 0, lz).applyMatrix4(standFrame);
          const minCornerClr = 25 + Math.max(origin.y, 0);
          if (stage.trackClearance(corner, 0, -1) < minCornerClr || overlapsPit(corner, 6)) {
            clear = false;
            break;
          }
        }
        if (!clear) break;
      }
    }
    if (!clear) continue;
    if (origin.y > 0.1) {
      s.setFrame(origin, standYaw);
      // 17.2 m wide pedestal fully supports the ±8.15 m front railing posts.
      s.box(0, -origin.y / 2 - 0.075, 0, 17.2, origin.y + 0.25, 60, steel);
    }
    grandstand(s, panel, stage, origin, standYaw, side, 60, crowd);
    exclusions.push({ center: origin, radius: 39 });
  }

  const lamps: MeshStandardMaterial[] = [];
  const bulb = new SphereGeometry(0.191, 10, 6);
  // Put the starting signal bridge ~55 m ahead of pole on Suzuka so all five
  // light pods sit comfortably inside the onboard T-cam vertical FOV.
  const startGantryIndex = japan ? 11 : 9;
  for (const [i, index] of [startGantryIndex, ...stage.checkpointIndices.slice(0, -1)].entries()) {
    const basePoint = point(index);
    s.setFrame(basePoint, yaw(index));
    const postX = 16.75;
    const beamW = 34.6;
    const extraDrop = basePoint.y <= 0.1 ? 0.15 : 0;
    for (const side of [-1, 1]) {
      s.box(side * postX, 4 - extraDrop / 2, 0, 0.62, 8 + extraDrop, 1.3, steel);
      s.box(side * postX, 1.1 - extraDrop / 2, 0, 1.16, 2.2 + extraDrop, 1.56, white);
      // Positive side * 0.82 angles the diagonal strut upward from post to beam.
      s.box(side * (postX - 1.46), 6.51, 0, 0.25, 4, 0.27, concrete, side * 0.82);
    }
    s.box(0, 8.52, 0, beamW, 2.68, 1.65, dark);
    if (i === 0) {
      for (let k = 0; k < 8; k++) {
        const x = -14 + k * 4;
        s.box(x, 11.27, 0, 0.056, 3.11, 0.056, steel);
        s.box(x + 0.856, 12.25, 0, 1.71, 1, 0.045, k % 2 ? white : japan ? red : blue);
        s.box(x + 0.866, 12.24, 0.035, 1.68, 0.17, 0.036, k % 2 ? red : white);
      }
    }
    s.box(0, 9.94, 0, beamW, 0.17, 1.68, white);
    panel(i % 2 ? raceSign : mainSign, point(index, 0, 8.52, 0.84), yaw(index), beamW - 0.2, 2.62);
    if (i === 0) {
      for (let j = -2; j <= 2; j++) {
        s.box(j * 0.92, 6.32, 0, 0.84, 1.83, 0.56, 0x11151c);
        const light = new MeshStandardMaterial({ color: 0x410a13, emissive: 0xff0813, emissiveIntensity: 0 });
        lamps.push(light);
        for (let k = 0; k < 3; k++) {
          const lamp = new Mesh(bulb, light);
          lamp.position.copy(point(index, j * 0.92, 5.83 + 0.5 * k, 0.282));
          stage.root.add(lamp);
        }
      }
    }
  }

  // Place the 20 grid boxes behind the start/finish line trailing back along the straight.
  const totalLen = stage.curve.getLength();
  for (let row = 0; row < 20; row++) {
    const u = ((totalLen - (row * 8 + 6)) % totalLen) / totalLen;
    const t = stage.curve.getUtoTmapping(u, 0);
    const tangent = stage.uniformSpacing ? stage.curve.getTangentAt(u) : stage.curve.getTangent(t);
    const normal = tangent.clone().cross(up).normalize();
    const origin = (stage.uniformSpacing ? stage.curve.getPointAt(u) : stage.curve.getPoint(t)).addScaledVector(
      normal,
      row % 2 ? -4 : 4,
    );
    s.setFrame(origin, Math.atan2(-normal.z, normal.x));
    s.box(0, 0.09, 0, 3.54, 0.008, 0.135, white);
    for (const side of [-1, 1]) s.box(side * 1.7, 0.09, 0.75, 0.13, 0.008, 1.56, white);
    s.box(0, 0.09, 0.37, 1.04, 0.008, 0.089, 0xffcb37);
  }

  // High-contrast directional chevron boards on Suzuka's major braking corners
  // and close-approach turns make the racing line unmistakable.
  if (japan) {
    const chevronRight = chevronTexture(true);
    const chevronLeft = chevronTexture(false);
    const suzukaChevrons: ReadonlyArray<readonly [number, -1 | 1, boolean]> = [
      // [sampleIndex, outsideSide, turnRight]
      [78, -1, true],
      [88, -1, true],
      [123, 1, false],
      [165, -1, true],
      [216, 1, false],
      [264, -1, true],
      [274, -1, true],
      [346, 1, false],
      [355, 1, false],
      [456, 1, false],
      [468, 1, false],
      [592, 1, false],
      [631, -1, true],
      [640, 1, false],
      [650, -1, true],
    ];
    for (const [index, side, turnRight] of suzukaChevrons) {
      const u = index / sampleCount;
      const wallOff = stage.wallOffsetAt(u, side, stage.samples[index]);
      const p = point(index, side * (wallOff + 2.6));
      if (stage.trackClearance(p, 0, -1, 3.8) < 18) continue;
      const angle = yaw(index) - side * 0.55;
      s.setFrame(p, angle);
      const h = Math.max(0, p.y);
      s.box(0, 2.35, 0, 9.2, 2.1, 0.28, dark);
      for (const x of [-3.4, 3.4]) s.box(x, 0.65 - h / 2, 0, 0.18, h + 1.75, 0.18, steel);
      const facePos = p.clone();
      facePos.y += 2.35;
      facePos.x += Math.sin(angle) * 0.16;
      facePos.z += Math.cos(angle) * 0.16;
      panel(turnRight ? chevronRight : chevronLeft, facePos, angle, 9.0, 2.0);
    }
  }

  const circuitBoard = sign(japan ? "S U Z U K A" : "S I L V E R S T O N E", japan);
  for (const index of japan
    ? [72, 130, 166, 220, 266, 350, 462, 586, 634]
    : [76, 150, 230, 301, 399, 460, 529, 592, 652]) {
    const turn = stage
      .tangent(index - 5)
      .clone()
      .cross(stage.tangent(index + 5)).y;
    const side = (turn > 0 ? 1 : -1) as -1 | 1;
    const u = index / sampleCount;
    const wallOff = stage.wallOffsetAt(u, side, stage.samples[index]);
    // Keep the entire 19 m angled board outside the perimeter wall & catch fence.
    const boardOffset = Math.max(33, wallOff + 10.5);
    const p = point(index, side * boardOffset);
    const angle = yaw(index) - side * 1.03;
    const endA = p.clone().add(new Vector3(Math.cos(angle) * 9.5, 0, -Math.sin(angle) * 9.5));
    const endB = p.clone().add(new Vector3(-Math.cos(angle) * 9.5, 0, Math.sin(angle) * 9.5));
    if (
      stage.trackClearance(p, 0, -1, 4.5) < 28 ||
      stage.trackClearance(endA, 0, -1, 4.5) < 24 ||
      stage.trackClearance(endB, 0, -1, 4.5) < 24
    ) {
      continue;
    }
    s.setFrame(p, angle);
    const h = Math.max(0, p.y);
    s.box(0, 2.25, 0, 19, 1.88, 0.35, dark);
    for (const x of [-7, 0, 7]) s.box(x, 0.6 - h / 2, 0, 0.24, h + 1.75, 0.22, steel);
    p.y += 2.25;
    p.x += Math.sin(angle) * 0.18;
    p.z += Math.cos(angle) * 0.18;
    panel(circuitBoard, p, angle, 18.9, 1.8);
    exclusions.push({ center: p, radius: 16 });
  }

  // Bring patches of woodland up behind the fences on fast sections. Leave
  // the pits, stands, boards and crossover clear, including adjacent legs.
  const woods = japan
    ? [[39, 72], [122, 196], [223, 262], [299, 339], [368, 454], [474, 552], [600, 635]]
    : [[37, 68], [88, 125], [177, 229], [269, 333], [385, 416], [478, 548], [580, 616]];
  const foliage = japan ? [0x234e38, 0x36592d, 0x183f31, 0x49713a] : [0x354d24, 0x53692c, 0x234427, 0x647634];
  for (const [start, end] of woods) {
    for (const side of [-1, 1]) {
      for (let i = start; i <= end; i++) {
        if (random() < 0.12) continue;
        const p = point(i, side * (38 + random() * 11), 0, random() * 4 - 2);
        p.y = 0;
        if (stage.trackClearance(p, 0, -1) < 37 || overlapsPit(p, 10)) continue;
        if (exclusions.some(zone => zone.center.distanceToSquared(p) < zone.radius ** 2)) continue;
        const color = foliage[Math.floor(random() * foliage.length)];
        s.tracksideTree(p, 9 + random() * 10, color, random);
      }
    }
  }

  const signs = [150, 100, 50].map((n) =>
    texture(256, 128, (ctx) => {
      ctx.fillStyle = "#fcfcf7";
      ctx.fillRect(0, 0, 256, 128);
      ctx.font = "1000 113px Arial";
      ctx.fillStyle = "#0e1c29";
      ctx.textAlign = "center";
      ctx.fillText(String(n), 128, 104);
    }),
  );

  const brakingZones: ReadonlyArray<readonly [number, -1 | 1]> = japan
    ? [
        [68, -1], // Turn 1 braking zone (left/outside)
        [252, -1], // Degner 1 braking zone (left/outside)
        [338, 1], // Hairpin braking zone (right/outside)
        [446, 1], // Spoon braking zone (right/outside)
        [624, -1], // Casio Triangle braking zone (left/outside, cleanly off bridge)
      ]
    : [64, 115, 223, 311, 446, 543, 644].map((index) => {
        const side =
          stage
            .tangent(index)
            .clone()
            .cross(stage.tangent(index + 12)).y > 0
            ? 1
            : -1;
        return [index, side] as const;
      });

  for (const [index, side] of brakingZones) {
    let dist = 0;
    let board = 2;
    for (let j = index; j > 0 && board >= 0; j--) {
      const prev = j - 1;
      dist += stage.samples[j].distanceTo(stage.samples[prev]);
      if (dist < (3 - board) * 50) continue;
      if (stage.isBridgeIndex(prev)) {
        board--;
        continue;
      }
      // Place at 17.6 m (outside 14..16.15 m kerbs & 17 m shoulder, inside 19.4+ m wall).
      const boardX = japan ? 17.6 : 16.25;
      const p = point(prev, side * boardX, 1.33);
      if (stage.trackClearance(p, 0, -1, 3.8) > 15.5) {
        s.setFrame(p, yaw(prev));
        s.box(0, -0.7, 0, 0.12, 1.55, 0.12, steel);
        s.box(0, 0, 0, 2.42, 1.24, 0.15, dark);
        panel(signs[board], point(prev, side * boardX, 1.33, 0.08), yaw(prev), 2.36, 1.18);
      }
      board--;
    }
  }
  s.flush(stage);
  return lamps;
}
