import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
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
    this.box(0, size * 0.35, 0, size * 0.09, size * 0.7, size * 0.09, 0x514333);
    this.box(0, size * 0.77, 0, size * 0.46, size * 0.56, size * 0.46, color, 0, 0, this.crown);
    this.box(size * 0.24, size * 0.66, 0, size * 0.36, size * 0.41, size * 0.37, color, 0.5, 0, this.crown);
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

function panel(
  stage: Stage,
  map: CanvasTexture,
  position: Vector3,
  yaw: number,
  width: number,
  height: number,
  pitch = 0,
) {
  const mesh = new Mesh(
    new PlaneGeometry(width, height),
    new MeshStandardMaterial({ map, roughness: 0.74, side: DoubleSide }),
  );
  mesh.rotation.order = "YXZ";
  mesh.rotation.set(pitch, yaw, 0);
  mesh.position.copy(position);
  mesh.receiveShadow = true;
  stage.root.add(mesh);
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

function grandstand(
  s: Scenery,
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
    const h = 2.7 + i * 0.76;
    s.box(side * (i * 1.35 - 7.5), h / 2, 0, 1.36, h, length, i % 3 ? steel : concrete);
    s.box(side * (i * 1.35 - 7.5), h, 0, 1.33, 0.16, length, accent);
  }
  const bank = origin.clone().addScaledVector(new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), side * -0.33);
  bank.y += 7.59;
  panel(stage, crowd, bank, yaw - (side * Math.PI) / 2, length, 18.3, -1.06);
  for (let z = -length / 2; z <= length / 2; z += 10) {
    s.box(side * 7.7, 7.75, z, 0.47, 15.5, 0.36, steel);
    s.box(0, 14.22, z, 18, 0.27, 0.25, white, -side * 0.1);
    s.box(side * 5.4, 12.76, z, 0.23, 5.8, 0.22, concrete, side * 0.92);
    s.box(-side * 8.15, 2, z, 0.24, 4, 0.19, concrete);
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
  s.box(26, 0.004, 0, 18, 0.1, 176, 0x56616b);
  for (const x of [19, 22, 27, 28]) s.box(x, 0.06, 0, 0.125, 0.01, 171, x === 27 ? 0xf4bf1d : white);
  s.box(41, 5, 0, 16, 10, 160, concrete);
  s.box(40, 8.2, 0, 16, 4.35, 160, 0x223952);
  for (const y of [5.9, 8.6, 10.48]) s.box(39, y, 0, 18, 0.24, 161, white);
  s.box(29.95, 5.45, 0, 0.28, 0.8, 161, accent);
  for (let i = 0; i < 20; i++) {
    const z = i * 8 - 76;
    s.box(32.9, 2.38, z, 0.36, 4.77, 7.42, dark);
    s.box(32.72, 2.18, z, 0.13, 4.31, 6.8, i % 4 === 0 ? 0x273440 : steel);
    s.box(32.55, 3, z, 0.1, 0.8, 6.8, 0x192331);
    s.box(32.54, 4.51, z, 0.1, 0.31, 6.86, [red, blue, 0x00848f, 0xffb400][i % 4]);
    for (const dz of [-3.88, -1.33, 1.33]) s.box(31.95, 8.25, z + dz, 0.17, 4.4, 0.116, concrete);
    s.box(30, 8.86, z, 0.06, 0.085, 8, steel);
    s.box(30, 8.7, z, 0.09, 1, 0.08, steel);
    // Silverstone's folded, rising roofline and Suzuka's deep flat eaves.
    const pitch = japan ? 0 : i % 5 < 3 ? 0.136 : -0.204;
    const lift = japan ? 0 : i % 5 < 3 ? ((i % 5) + 0.5) * 1.1 : (4.5 - (i % 5)) * 1.65;
    s.box(38, 11.38 + lift, z, 21, 0.46, 8.13, white, japan ? 0 : -0.12, -pitch);
    s.box(27.6, 11.28 + lift + (japan ? 0 : 1.24), z, 0.25, 0.58, 8.14, japan ? red : dark, 0, -pitch);
    s.box(33, 11 + lift / 2, z, 0.31, 2.2 + lift, 0.3, concrete);
    if (i % 2 === 0) {
      s.box(18, 1.32, z, 0.17, 2.7, 0.17, steel);
      s.box(18, 2.7, z, 2.3, 0.16, 5.2, white);
      s.box(18, 1.45, z, 1.35, 0.8, 4.2, dark);
    }
  }
  s.box(39, 9, -87, 14, 18, 14, white);
  for (const y of [10, 14, 18]) {
    s.box(38, y, -87, 18, 3.8, 16, 0x223952);
    s.box(38, y + 1.93, -87, 19, 0.44, 17, white);
  }
  s.box(38, 23, -87, 0.3, 7, 0.3, steel);
  s.box(38, 25, -87, 3.5, 0.54, 0.54, white);
}

function ferrisWheel(s: Scenery, stage: Stage, position: Vector3, yaw: number) {
  s.setFrame(position, yaw);
  for (const z of [-2, 2]) {
    for (const radius of [25, 28]) {
      const rim = new Mesh(new TorusGeometry(radius, 0.33, 6, 64), new MeshStandardMaterial({ color: red }));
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

function landscape(stage: Stage, s: Scenery, random: () => number) {
  const japan = stage.id === "suzuka";
  const center = new Vector3(japan ? 0 : 420, 0, japan ? 0 : 360);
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
  const palette = japan ? [0x20503d, 0x356544, 0x416c33, 0x4a793d] : [0x435b2a, 0x5c7738, 0x335731, 0x6d8134];
  for (let i = 0; i < (japan ? 3000 : 1850); i++) {
    const p = center.clone().add(new Vector3((random() - 0.5) * 1550, 0, (random() - 0.5) * 1340));
    const dist = stage.trackClearance(p, 0, -1);
    if (dist < 68 || dist > 320) continue;
    const size = (5 + random() * 11) * (japan ? 1.24 : 1);
    s.tree(p, size, palette[i % 4]);
    if (dist < 135) {
      for (let k = 0; k < 3; k++) {
        const shrub = p.clone().add(new Vector3(random() * 16 - 8, 0, random() * 16 - 8));
        s.tree(shrub, size * (0.37 + random() * 0.46), palette[(i + k) % 4]);
      }
    }
  }
}

// Lay connected walls, catch fencing and embankments at physical intervals.
// Check against every leg, especially where Suzuka doubles back on itself.
function perimeter(stage: Stage, s: Scenery) {
  const japan = stage.id === "suzuka";
  const length = stage.curve.getLength();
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
    depthWrite: false,
    opacity: 0.72,
  });

  for (const side of [-1, 1]) {
    const fence: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    let last: Vector3 | undefined;
    const steps = Math.ceil(length / 4.5);
    for (let i = 0; i <= steps; i++) {
      const t = stage.curve.getUtoTmapping(i / steps, 0);
      const n = stage.curve.getTangent(t).cross(up).normalize().multiplyScalar(side);
      const p = stage.curve.getPoint(t);
      const distance = (Math.min(i, steps - i) * length) / steps;
      const isPit = distance < 196;
      const offset = (side === 1 ? 17.65 : 21) + MathUtils.smoothstep(distance, 196, 271) * (9 + 4 * Math.sin(t * 35));
      const verge = japan && p.y > 0.1 ? 19 : offset;
      const outer = p.clone().addScaledVector(n, verge);
      const bridge = japan && t * 700 >= 560 && t * 700 <= 610;
      if (bridge || stage.trackClearance(outer, 0, -1) < 17.2) {
        last = undefined;
        continue;
      }
      const fenced = isPit || Math.sin(t * 41 + side) > -0.33;
      if (last && last.distanceTo(outer) < 8) {
        const a = last.clone(),
          b = outer.clone();
        const paint = isPit
          ? i % 10 < 6
            ? dark
            : japan
              ? red
              : blue
          : japan
            ? [white, red, white, 0x208759][Math.floor(i / 3) % 4]
            : i % 12 < 6
              ? white
              : 0x25457d;
        if (japan && p.y > 0.1) {
          const support = Math.max(a.y, b.y) + 0.3;
          s.beam(
            a.clone().addScaledVector(up, -support / 2),
            b.clone().addScaledVector(up, -support / 2),
            0.42,
            support,
            concrete,
          );
        }
        a.y += 0.53;
        b.y += 0.53;
        s.beam(a, b, 0.41, 1.22, paint);
        a.y += 0.66;
        b.y += 0.66;
        s.beam(a, b, 0.43, 0.115, concrete);
        if (fenced) {
          const base = fence.length / 3;
          for (const point of [a, b]) fence.push(point.x, point.y, point.z, point.x, point.y + 3.1, point.z);
          uv.push(0, 0, 0, 1.5, 2, 0, 2, 1.5);
          indices.push(base, base + 1, base + 2, base + 1, base + 2, base + 3);
          a.y += 3.1;
          b.y += 3.1;
          s.beam(a, b, 0.068, 0.07, steel);
          s.beam(b, outer, 0.092, 0.092, steel);
          s.beam(b, b.clone().addScaledVector(n, -0.57).addScaledVector(up, 0.38), 0.085, 0.085, steel);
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
  const point = (index: number, x = 0, y = 0, z = 0) => {
    const p = stage.samples[index]
      .clone()
      .addScaledVector(stage.normal(index), x)
      .addScaledVector(stage.tangent(index), -z);
    p.y += y;
    return p;
  };
  const yaw = (index: number) => Math.atan2(-stage.normal(index).z, stage.normal(index).x);
  landscape(stage, s, random);
  perimeter(stage, s);
  const pit = japan ? 4 : 16;
  pitLane(s, stage, point(pit), yaw(pit));
  grandstand(s, stage, point(pit, -35), yaw(pit), -1, 160, crowd);
  if (japan) {
    ferrisWheel(s, stage, point(9, -67), yaw(9) + 0.31);
    // Keep the crossing open under the deck and support the long approaches.
    for (let index = 561; index < 610; index += 2) {
      const height = stage.samples[index].y;
      if (height < 1 || stage.trackClearance(stage.samples[index], index) < 23) continue;
      s.setFrame(stage.samples[index], yaw(index));
      s.box(0, -height / 2 - 0.2, 0, 4.6, height - 0.2, 2.1, concrete);
      s.box(0, -0.84, 0, 22, 0.95, 2.2, steel);
    }
  }
  for (const index of japan ? [100, 146, 209, 329, 459, 517, 651] : [70, 119, 197, 284, 353, 450, 524, 611]) {
    const side =
      stage.trackClearance(point(index, 46), 0, -1) > stage.trackClearance(point(index, -46), 0, -1) ? 1 : -1;
    const origin = point(index, 46 * side);
    if (stage.trackClearance(origin, 0, -1) < 40) continue;
    if (origin.y > 0.1) {
      s.setFrame(origin, yaw(index));
      s.box(0, -origin.y / 2 - 0.05, 0, 16, origin.y + 0.2, 60, steel);
    }
    grandstand(s, stage, origin, yaw(index), side, 60, crowd);
  }

  const lamps: MeshStandardMaterial[] = [];
  const bulb = new SphereGeometry(0.191, 10, 6);
  // Put the starting signal bridge ahead of pole so the grid has a sightline.
  for (const [i, index] of [japan ? 2 : 9, ...stage.checkpointIndices.slice(0, -1)].entries()) {
    s.setFrame(point(index), yaw(index));
    for (const side of [-1, 1]) {
      s.box(side * 16.1, 4, 0, 0.62, 8, 1.3, steel);
      s.box(side * 16.1, 1.1, 0, 1.22, 2.2, 1.62, white);
      s.box(side * 14.64, 6.51, 0, 0.25, 4, 0.27, concrete, -side * 0.82);
    }
    s.box(0, 8.52, 0, 33, 2.68, 1.65, dark);
    if (i === 0) {
      for (let k = 0; k < 8; k++) {
        const x = -14 + k * 4;
        s.box(x, 11.27, 0, 0.056, 3.11, 0.056, steel);
        s.box(x + 0.856, 12.25, 0, 1.71, 1, 0.045, k % 2 ? white : japan ? red : blue);
        s.box(x + 0.866, 12.24, 0.035, 1.68, 0.17, 0.036, k % 2 ? red : white);
      }
    }
    s.box(0, 9.94, 0, 33, 0.17, 1.68, white);
    panel(stage, i % 2 ? raceSign : mainSign, point(index, 0, 8.52, 0.84), yaw(index), 33, 2.62);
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
  for (let row = 0; row < 20; row++) {
    const t = stage.curve.getUtoTmapping((row * 8 + 5) / stage.curve.getLength(), 0);
    const tangent = stage.curve.getTangent(t);
    const normal = tangent.cross(up).normalize();
    const origin = stage.curve.getPoint(t).addScaledVector(normal, row % 2 ? -4 : 4);
    s.setFrame(origin, Math.atan2(-normal.z, normal.x));
    s.box(0, 0.09, 0, 3.54, 0.008, 0.135, white);
    for (const side of [-1, 1]) s.box(side * 1.7, 0.09, 0.75, 0.13, 0.008, 1.56, white);
    s.box(0, 0.09, 0.37, 1.04, 0.008, 0.089, 0xffcb37);
  }

  const circuitBoard = sign(japan ? "S U Z U K A" : "S I L V E R S T O N E", japan);
  for (const index of japan ? [21, 62, 165, 251, 349, 492, 533, 634] : [76, 150, 230, 301, 399, 460, 529, 592, 652]) {
    const turn = stage
      .tangent(index - 5)
      .clone()
      .cross(stage.tangent(index + 5)).y;
    const side = turn > 0 ? 1 : -1;
    const p = point(index, side * 33);
    if (stage.trackClearance(p, 0, -1) < 28) continue;
    const angle = yaw(index) - side * 1.03;
    s.setFrame(p, angle);
    const h = Math.max(0, p.y);
    s.box(0, 2.25, 0, 19, 1.88, 0.35, dark);
    for (const x of [-7, 0, 7]) s.box(x, 0.6 - h / 2, 0, 0.2, h + 1.6, 0.19, steel);
    p.y += 2.25;
    p.x += Math.sin(angle) * 0.18;
    p.z += Math.cos(angle) * 0.18;
    panel(stage, circuitBoard, p, angle, 18.9, 1.8);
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
  for (const index of japan ? [14, 132, 203, 312, 455, 612] : [64, 115, 223, 311, 446, 543, 644]) {
    const side =
      stage
        .tangent(index)
        .clone()
        .cross(stage.tangent(index + 12)).y > 0
        ? 1
        : -1;
    let dist = 0,
      board = 2;
    for (let j = index; j > 0 && board >= 0; j--) {
      dist += stage.samples[j].distanceTo(stage.samples[j - 1]);
      if (dist < (3 - board) * 50) continue;
      const p = point(j, side * 16.25, 1.33);
      if (stage.trackClearance(p, 0, -1) > 15.5) {
        s.setFrame(p, yaw(j));
        s.box(0, -0.7, 0, 0.12, 1.65, 0.12, steel);
        s.box(0, 0, 0, 2.42, 1.24, 0.15, dark);
        panel(stage, signs[board], point(j, side * 16.25, 1.33, 0.08), yaw(j), 2.36, 1.18);
      }
      board--;
    }
  }
  s.flush(stage);
  return lamps;
}
