import {
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { displayGear, type CarId } from "../core/Cars";
import type { RaceCar } from "./Car";

type Point = [number, number, number];
const paint = (color: number, roughness = 0.4) => new MeshStandardMaterial({ color, roughness });

function box(parent: Object3D, mat: MeshStandardMaterial, pos: Point, size: Point, radius = 0.005) {
  const part = new Mesh(new RoundedBoxGeometry(...size, 2, radius), mat);
  part.position.set(...pos);
  parent.add(part);
  return part;
}

function tube(parent: Object3D, mat: MeshStandardMaterial, radius: number, path: Point[]) {
  const curve = new CatmullRomCurve3(path.map((p) => new Vector3(...p)));
  const part = new Mesh(new TubeGeometry(curve, path.length * 6, radius, 12), mat);
  parent.add(part);
  return part;
}

function texture(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return { map, ctx: canvas.getContext("2d")! };
}

// Wrap the team graphics around the curved bar. The tube's longitudinal UV
// measures distance along the arc, even where it sweeps down beside the driver.
function halo(parent: Group, modern: boolean) {
  const { ctx, map } = texture(2048, 512);
  ctx.fillStyle = modern ? "#171a25" : "#063d48";
  ctx.fillRect(0, 0, 2048, 512);
  ctx.fillStyle = modern ? "#ffc319" : "#edbc77";
  for (const y of [83, 97, 420]) ctx.fillRect(0, y, 2048, 6);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "italic 900 61px Arial, sans-serif";
  ctx.fillText(modern ? "E–MODERN" : "RETRO FORCE", 1024, 256);
  ctx.fillStyle = "#fffcf2";
  ctx.font = "italic 900 44px Arial, sans-serif";
  for (const x of [454, 1594]) ctx.fillText("RACERS  //  GO", x, 256);
  for (const x of [704, 1344]) {
    ctx.fillText(modern ? "02" : "01", x, 256);
    for (const offset of [-54, 54]) ctx.fillRect(x + offset, 235, 5, 42);
  }
  const curve = new CatmullRomCurve3([
    new Vector3(-0.31, 0.689, 0.077),
    new Vector3(-0.319, 0.793, -0.22),
    new Vector3(-0.257, 0.861, -0.445),
    new Vector3(-0.149, 0.889, -0.545),
    new Vector3(0, 0.895, -0.583),
    new Vector3(0.149, 0.889, -0.545),
    new Vector3(0.257, 0.861, -0.445),
    new Vector3(0.319, 0.793, -0.22),
    new Vector3(0.31, 0.689, 0.077),
  ]);
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const segments = 96,
    sides = 24;
  const eye = new Vector3(0, 1.14, 0.135);
  for (let i = 0; i <= segments; i++) {
    const u = i / segments,
      p = curve.getPointAt(u),
      axis = curve.getTangentAt(u);
    const across = eye.clone().sub(p).cross(axis).normalize();
    const out = axis.clone().cross(across).normalize();
    for (let j = 0; j <= sides; j++) {
      const v = j / sides,
        angle = (v - 0.5) * Math.PI * 2;
      const normal = out.clone().multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
      const vertex = p.clone().addScaledVector(normal, 0.037);
      positions.push(vertex.x, vertex.y, vertex.z);
      normals.push(normal.x, normal.y, normal.z);
      uv.push(u, v);
      if (i < segments && j < sides) {
        const a = i * (sides + 1) + j,
          b = a + sides + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  parent.add(new Mesh(geometry, new MeshStandardMaterial({ map, roughness: 0.31 })));
}

// The forearm pivots inside the glove. Keep the end narrow enough to stay
// under the binding as the raised wrist bends toward the elbow.
function raceSleeve(suit: MeshStandardMaterial) {
  const profile = [
    [0.053, -0.5], [0.048, 0.02], [0.043, 0.17], [0.044, 0.23],
    [0.041, 0.26], [0.043, 0.275], [0.04, 0.32], [0.038, 0.35],
    [0.034, 0.37], [0.033, 0.4], [0.027, 0.45], [0.025, 0.5], [0, 0.51],
  ];
  return new Mesh(new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 32), suit);
}

/** A close-range interior, mounted in the same frame as the sprung chassis. */
export class Onboard {
  private readonly root = new Group();
  private readonly mount = new Object3D();
  private readonly steering = new Group();
  private readonly sleeves: { mesh: Mesh; wrist: Vector3; elbow: Vector3 }[] = [];
  private readonly wrist = new Vector3();
  private readonly direction = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly dash = texture(512, 256);
  private readonly rear = new PerspectiveCamera(25, 4, 0.2, 1200);
  private readonly reflection = new WebGLRenderTarget(512, 128);
  private readonly dark = paint(0x10141e, 0.62);
  private lastMirrorTime = -1;
  private lastSpeed = -1;
  private lastGear = "";

  constructor(
    private readonly car: RaceCar,
    id: CarId,
    glove: Group,
  ) {
    this.root.add(this.mount, this.steering, this.rear);
    this.rear.position.set(0, 1.03, 1.8);
    this.rear.rotation.set(-0.04, Math.PI, 0, "YXZ");
    this.singleSeater(id === "retro-force", glove);
    car.chassis.add(this.root);
    this.root.visible = false;
  }

  set active(on: boolean) {
    this.root.visible = on;
    this.car.chassis.getObjectByName("GEO-ExteriorCockpit")!.visible = !on;
    this.lastMirrorTime = -1;
  }

  private mirror(position: Point, width: number, height: number, from: number, to: number) {
    const geometry = new PlaneGeometry(width, height);
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - MathUtils.lerp(from, to, uv.getX(i)));
    const pane = new Mesh(geometry, new MeshBasicMaterial({ map: this.reflection.texture }));
    pane.position.set(...position);
    this.root.add(pane);
  }

  private screen(parent: Group, position: Point, width: number) {
    const face = new Mesh(
      new PlaneGeometry(width, width / 2),
      new MeshBasicMaterial({ map: this.dash.map, toneMapped: false }),
    );
    face.position.set(...position);
    parent.add(face);
  }

  private singleSeater(modern: boolean, glove: Group) {
    const tub = this.root,
      wheel = this.steering;
    const accent = paint(modern ? 0xffc000 : 0x00848c, 0.27);
    const body = paint(modern ? 0x222431 : 0xfff6e2, 0.27);
    const suit = paint(modern ? 0x212433 : 0x153844, 0.81);
    if (modern) {
      glove.traverse((part) => {
        if (!(part instanceof Mesh)) return;
        const material = part.material;
        if (material.name === "Team fabric") material.color.setHex(0x303447);
        if (material.name === "Stretch panels") material.color.setHex(0x616678);
        if (material.name === "Race trim") material.color.setHex(0xffc000);
      });
    }
    const alloy = paint(0x8c939b);
    const buttons = [accent, paint(0xd91c32), alloy];
    this.mount.position.set(0, 1.13, 0.11);
    halo(tub, modern);
    tube(tub, this.dark, 0.017, [
      [0, 0.646, -0.625],
      [0, 0.765, -0.605],
      [0, 0.89, -0.58],
    ]);
    // Carbon cockpit surround and the instrumentation stalks on top of the nose.
    box(tub, this.dark, [0, 0.64, -0.239], [0.486, 0.061, 0.658], 0.029);
    const nose = texture(512, 256);
    nose.ctx.fillStyle = modern ? "#edbe13" : "#094459";
    for (let i = 0; i < 3; i++) {
      const x = 42 + i * 142;
      nose.ctx.beginPath();
      nose.ctx.moveTo(x, 231);
      nose.ctx.lineTo(x + 86, 25);
      nose.ctx.lineTo(x + 188, 25);
      nose.ctx.lineTo(x + 102, 231);
      nose.ctx.fill();
    }
    const decal = new MeshStandardMaterial({ map: nose.map, transparent: true });
    for (const side of [-1, 1]) {
      const badge = new Mesh(new PlaneGeometry(0.1, 0.123), decal);
      badge.position.set(side * 0.102, modern ? 0.603 : 0.616, -0.82);
      badge.rotation.order = "ZXY";
      badge.rotation.z = side * (modern ? -0.075 : -0.38);
      badge.rotation.x = modern ? -1.35 : -1.48;
      tub.add(badge);
    }
    for (const x of [-0.04, 0.04]) {
      tube(tub, alloy, 0.0025, [
        [x, 0.55, -1.34],
        [x, 0.814, -1.31],
      ]);
      box(tub, this.dark, [x, 0.814, -1.31], [0.007, 0.019, 0.008]);
    }
    wheel.position.set(0, 0.743, -0.416);
    wheel.rotation.order = "XYZ";
    wheel.rotation.x = -0.57;
    box(wheel, this.dark, [0, 0, 0], [0.232, 0.155, 0.037], 0.018);
    box(wheel, alloy, [0, 0.014, 0.019], [0.153, 0.086, 0.009], 0.004);
    this.screen(wheel, [0, 0.014, 0.024], 0.146);
    for (const side of [-1, 1]) {
      tube(tub, body, 0.042, [
        [side * 0.254, 0.604, 0.09],
        [side * 0.253, 0.632, -0.37],
        [side * 0.186, 0.623, -0.565],
      ]);
      tube(tub, this.dark, 0.022, [
        [side * 0.21, 0.645, 0.03],
        [side * 0.21, 0.659, -0.408],
        [side * 0.144, 0.654, -0.537],
      ]);
      tube(tub, this.dark, 0.014, [
        [side * 0.265, 0.61, -0.614],
        [side * 0.454, 0.707, -0.59],
        [side * 0.564, 0.711, -0.605],
      ]);
      box(tub, accent, [side * 0.564, 0.736, -0.612], [0.208, 0.089, 0.092], 0.023);
      box(tub, this.dark, [side * 0.564, 0.733, -0.573], [0.19, 0.078, 0.024], 0.011);
      this.mirror([side * 0.564, 0.733, -0.56], 0.175, 0.061, side < 0 ? 0 : 0.54, side < 0 ? 0.46 : 1);
      // The palms, thumbs and controls rotate with the rim.
      tube(wheel, this.dark, 0.016, [
        [side * 0.09, 0.061, 0],
        [side * 0.149, 0.066, 0],
        [side * 0.157, 0.036, 0],
        [side * 0.157, 0.011, 0],
        [side * 0.154, -0.012, 0],
        [side * 0.152, -0.033, 0],
        [side * 0.146, -0.056, 0],
        [side * 0.1, -0.068, 0],
      ]);
      const hand = side === 1 ? glove : glove.clone();
      hand.scale.x = side;
      wheel.add(hand);
      const sleeve = raceSleeve(suit);
      tub.add(sleeve);
      this.sleeves.push({
        mesh: sleeve,
        wrist: new Vector3(side * 0.168, -0.068, 0.056),
        elbow: new Vector3(side * 0.197, 0.555, -0.116),
      });
      // Thumb switch sits just above the fingertip on the upper spoke.
      box(wheel, this.dark, [side * 0.131, 0.061, 0.008], [0.064, 0.044, 0.036], 0.016);
      const switchCap = new Mesh(new SphereGeometry(0.01, 16, 10), buttons[1]);
      switchCap.position.set(side * 0.135, 0.061, 0.026);
      wheel.add(switchCap);
      for (let i = 0; i < 3; i++) {
        const key = new Mesh(new SphereGeometry(0.009, 12, 8), buttons[i]);
        key.position.set(side * 0.093, 0.048 - i * 0.033, 0.023);
        wheel.add(key);
      }
      const knob = new Mesh(new TorusGeometry(0.014, 0.004, 8, 24), accent);
      knob.position.set(side * 0.052, -0.05, 0.023);
      wheel.add(knob);
      box(wheel, alloy, [side * 0.052, -0.05, 0.027], [0.005, 0.023, 0.004]).rotation.z = side * 0.4;
    }
    // A small glimpse of the helmet crown at the lower edge of the frame.
    const helmet = new Mesh(new SphereGeometry(0.159, 48, 32), body);
    helmet.position.set(0, 0.752, -0.064);
    helmet.scale.z = 1.13;
    tub.add(helmet);
    for (const x of [-0.06, 0.06]) {
      const stripe = new Mesh(new TorusGeometry(0.149, 0.007, 8, 48), accent);
      stripe.rotation.y = Math.PI / 2;
      stripe.position.set(x, 0.752, -0.064);
      stripe.scale.x = 1.13;
      tub.add(stripe);
    }
  }

  update(camera: PerspectiveCamera, speed: number, steering: number, lateralG: number, longitudinalG: number) {
    this.steering.rotation.z = steering * 0.86;
    this.steering.updateMatrix();
    for (const { mesh, wrist, elbow } of this.sleeves) {
      // Let the outside elbow open as that hand rises.
      const side = Math.sign(wrist.x);
      elbow.x = side * (0.197 + 0.049 * Math.max(0, side * steering));
      this.wrist.copy(wrist).applyMatrix4(this.steering.matrix);
      mesh.position.lerpVectors(elbow, this.wrist, 0.5);
      this.direction.subVectors(this.wrist, elbow);
      mesh.scale.y = this.direction.length();
      mesh.quaternion.setFromUnitVectors(this.up, this.direction.normalize());
    }
    this.mount.rotation.set(-0.228 + longitudinalG * 0.002, steering * 0.029, -lateralG * 0.004, "YXZ");
    this.mount.getWorldPosition(camera.position);
    this.mount.getWorldQuaternion(camera.quaternion);
    const gear = displayGear(speed);
    const kmh = Math.round(Math.abs(speed) * 3.6);
    if (kmh === this.lastSpeed && gear === this.lastGear) return;
    this.lastSpeed = kmh;
    this.lastGear = gear;
    const { ctx, map } = this.dash;
    ctx.fillStyle = "#060b11";
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "#e6feff";
    ctx.textAlign = "center";
    ctx.font = "bold 142px monospace";
    ctx.fillText(String(kmh), 173, 181);
    ctx.fillStyle = "#54ecec";
    ctx.font = "bold 148px monospace";
    ctx.fillText(gear, 420, 181);
    ctx.font = "bold 33px monospace";
    ctx.fillText("KM/H", 173, 235);
    ctx.fillText("GEAR", 420, 235);
    ctx.fillRect(335, 62, 3, 179);
    const power = Math.abs(speed) / 94;
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i / 16 >= power ? "#233542" : i < 10 ? "#44ffad" : i < 14 ? "#ffe321" : "#ff2d43";
      ctx.fillRect(8 + i * 31, 9, 26, 23);
    }
    map.needsUpdate = true;
  }

  // Both side mirrors sample one rear-facing pass. Never draw the car into
  // its own reflection or regenerate the shadow map for this smaller view.
  renderMirrors(renderer: WebGLRenderer, scene: Scene, elapsed: number) {
    if (elapsed - this.lastMirrorTime < 1 / 24) return;
    this.lastMirrorTime = elapsed;
    this.rear.updateWorldMatrix(true, false);
    const target = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    this.car.root.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.reflection);
    try {
      renderer.render(scene, this.rear);
    } finally {
      renderer.setRenderTarget(target);
      renderer.shadowMap.autoUpdate = shadows;
      this.car.root.visible = true;
    }
  }

  dispose() {
    this.root.removeFromParent();
    const materials = new Set<MeshStandardMaterial | MeshBasicMaterial>();
    this.root.traverse((node) => {
      if (node instanceof Mesh) {
        node.geometry.dispose();
        materials.add(node.material);
      }
    });
    for (const mat of materials) {
      if (mat.map instanceof CanvasTexture) mat.map.dispose();
      mat.dispose();
    }
    this.reflection.dispose();
  }
}
