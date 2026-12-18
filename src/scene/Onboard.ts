import {
  CanvasTexture,
  CatmullRomCurve3,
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
import { liveries } from "./Livery";
import { cameraMount, decorateCockpit, HelmetMotion } from "./TCam";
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

// The forearm pivots inside the glove. Keep the end narrow enough to stay
// under the binding as the raised wrist bends toward the elbow.
function raceSleeve(suit: MeshStandardMaterial) {
  const profile = [
    [0.053, -0.5], [0.048, 0.02], [0.043, 0.17], [0.044, 0.23],
    [0.041, 0.26], [0.043, 0.275], [0.04, 0.32], [0.038, 0.35],
    [0.034, 0.37], [0.033, 0.4], [0.025, 0.45], [0.021, 0.5], [0, 0.51],
  ];
  return new Mesh(new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 32), suit);
}

/** A close-range interior, mounted in the same frame as the sprung chassis. */
export class Onboard {
  private readonly root = new Group();
  private readonly mount = cameraMount();
  readonly helmet: HelmetMotion;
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
  private lastRevLeds = -1;

  constructor(
    private readonly car: RaceCar,
    id: CarId,
    glove: Group,
    cockpit: Group,
  ) {
    decorateCockpit(cockpit, id);
    this.helmet = new HelmetMotion(cockpit.getObjectByName("Helmet")!);
    this.root.add(this.mount, this.steering, this.rear, cockpit);
    this.rear.position.set(0, 1.03, 1.8);
    this.rear.rotation.set(-0.04, Math.PI, 0, "YXZ");
    this.singleSeater(id, glove);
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

  private singleSeater(id: CarId, glove: Group) {
    const tub = this.root,
      wheel = this.steering;
    const kit = liveries[id];
    const accent = paint(kit.accent, 0.27);
    const suit = paint(kit.suit, 0.81);
    const colors = kit.glove;
    if (colors) {
      glove.traverse((part) => {
        if (!(part instanceof Mesh)) return;
        const material = part.material;
        if (material.name === "Team fabric") material.color.setHex(colors.fabric);
        if (material.name === "Stretch panels") material.color.setHex(colors.panels);
        if (material.name === "Race trim") material.color.setHex(kit.accent);
      });
    }
    const alloy = paint(0x8c939b);
    const buttons = [accent, paint(0xd91c32), alloy];
    box(tub, this.dark, [0, 0.612, -0.239], [0.486, 0.058, 0.658], 0.029);
    for (const x of [-0.04, 0.04]) {
      tube(tub, alloy, 0.0025, [
        [x, 0.55, -1.34],
        [x, 0.814, -1.31],
      ]);
      box(tub, this.dark, [x, 0.814, -1.31], [0.007, 0.019, 0.008]);
    }
    wheel.position.set(0, 0.741, -0.382);
    wheel.scale.setScalar(0.91);
    wheel.rotation.order = "XYZ";
    wheel.rotation.x = -0.57;
    box(wheel, this.dark, [0, 0, 0], [0.232, 0.155, 0.037], 0.018);
    box(wheel, alloy, [0, 0.014, 0.019], [0.153, 0.086, 0.009], 0.004);
    this.screen(wheel, [0, 0.014, 0.024], 0.146);
    for (const side of [-1, 1]) {
      // Slender horizontal blade and outer stay carry the mirror housing.
      box(tub, this.dark, [side * 0.475, 0.651, -0.638], [0.29, 0.012, 0.045]);
      box(tub, this.dark, [side * 0.615, 0.666, -0.638], [0.016, 0.061, 0.042]);
      box(tub, accent, [side * 0.586, 0.719, -0.634], [0.208, 0.089, 0.092], 0.023);
      box(tub, this.dark, [side * 0.586, 0.716, -0.595], [0.19, 0.078, 0.024], 0.011);
      this.mirror([side * 0.586, 0.716, -0.582], 0.175, 0.061, side < 0 ? 0 : 0.54, side < 0 ? 0.46 : 1);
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
        wrist: new Vector3(side * 0.168, -0.069, 0.050),
        elbow: new Vector3(side * 0.197, 0.602, -0.025),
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
  }

  update(camera: PerspectiveCamera, speed: number, steering: number, gearLabel?: string, revRatio?: number) {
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
    this.mount.getWorldPosition(camera.position);
    this.mount.getWorldQuaternion(camera.quaternion);
    const gear = gearLabel ?? displayGear(speed);
    const kmh = Math.round(Math.abs(speed) * 3.6);
    const power = revRatio !== undefined ? MathUtils.clamp(revRatio, 0, 1) : Math.abs(speed) / 94;
    const revLeds = Math.round(power * 16);
    if (kmh === this.lastSpeed && gear === this.lastGear && revLeds === this.lastRevLeds) return;
    this.lastSpeed = kmh;
    this.lastGear = gear;
    this.lastRevLeds = revLeds;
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
      mat.map?.dispose();
      if (mat instanceof MeshStandardMaterial) {
        mat.normalMap?.dispose();
        mat.roughnessMap?.dispose();
        mat.metalnessMap?.dispose();
        mat.emissiveMap?.dispose();
      }
      mat.dispose();
    }
    this.reflection.dispose();
  }
}
