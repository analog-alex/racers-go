import { CanvasTexture, Group, MathUtils, Mesh, Object3D, SRGBColorSpace } from "three";
import { CARS, type CarId } from "../core/Cars";
import type { FormulaDynamicsResult } from "../core/FormulaDynamics";
import { liveries } from "./Livery";

// The T-cam sits on the left end of the roll hoop's crossbar. Keep the
// mount rigid so the driver's movements are visible against the halo.
export function cameraMount() {
  const mount = new Object3D();
  aimCameraMount(mount, 0);
  return mount;
}

export function aimCameraMount(mount: Object3D, yaw: number) {
  // Lift glances clear of the roll hoop and rear wing.
  mount.position.set(-0.12, yaw ? 1.35 : 1.155, 0.27);
  mount.rotation.set(yaw ? -0.15 : -0.351, yaw, 0, "YXZ");
}

export function onboardFov(aspect: number) {
  return MathUtils.clamp(2 * Math.atan(0.855 / aspect) * MathUtils.RAD2DEG, 53, 82);
}

// Exact response of a critically damped spring to a constant target over dt.
class Spring {
  private position = 0;
  private velocity = 0;

  follow(target: number, rate: number, dt: number) {
    const delta = this.position - target;
    const c = this.velocity + rate * delta;
    const decay = Math.exp(-rate * dt);
    this.velocity = (this.velocity - rate * c * dt) * decay;
    this.position = target + (delta + c * dt) * decay;
    return this.position;
  }
}

export class HelmetMotion {
  private readonly look = new Spring();
  private readonly sway = new Spring();
  private readonly nod = new Spring();
  private readonly bounce = new Spring();

  constructor(private readonly head: Object3D) {
    head.position.set(0, 0.752, -0.010);
  }

  update(dt: number, time: number, steering: number, motion: FormulaDynamicsResult, offroad: boolean) {
    const pace = MathUtils.smoothstep(Math.abs(motion.speed), 0, 75);
    // Look into the turn before lateral load pushes the helmet outwards.
    const gaze = this.look.follow(steering * (0.18 + 0.11 * pace), 15, dt);
    const load = this.sway.follow(Math.tanh(motion.lateralG / 2.45), 19, dt);
    const pitch = this.nod.follow(MathUtils.clamp(motion.longitudinalG / 4, -1, 0.4), 17, dt);
    const road = Math.sin(time * 44) + 0.55 * Math.sin(time * 29) + 0.4 * Math.sin(time * 63);
    const bump = this.bounce.follow(road * pace * (offroad ? 0.014 : 0.004), 45, dt);
    this.head.position.set(0.043 * load - 0.051 * gaze, 0.752 + 0.005 * pitch + bump, -0.010 + 0.018 * pitch);
    this.head.rotation.set(0.12 * pitch + bump * 2, gaze, 0.24 * gaze - 0.155 * load, "YXZ");
  }
}

function livery(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 8;
  return texture;
}

const white = "#fffdf2";

export function configureHalo(model: Group, id: CarId) {
  // The Halo node also contains the painted deck and its carbon lining.
  // Scope the fasteners and seal to this node so the helmet seal stays visible.
  const hasHalo = id !== "formula";
  model.getObjectByName("Halo")!.traverse(part => {
    if (!(part instanceof Mesh)) return;
    const material = part.material;
    if (["Halo paint", "Halo support", "Seal", "Titanium"].includes(material.name)) {
      part.visible = hasHalo;
    }
    if (hasHalo && id !== "retro-force" && material.name === "Halo support") {
      material.color.set(liveries[id].team);
      material.metalness = 0;
      material.roughness = 0.32;
    }
  });
  return hasHalo;
}

function haloLivery(id: CarId, chassis: Group, number: string) {
  const name = CARS[id].name.toUpperCase().replace("-", "–");
  const { team, stripe, teamName, sponsors } = liveries[id];
  const prints = new Map<string, CanvasImageSource>();
  chassis.traverse(part => {
    if (part instanceof Mesh && part.material.map) {
      prints.set(part.material.name, part.material.map.image);
    }
  });
  const [left, right, center] = sponsors.map(name => prints.get("Livery " + name));
  return livery(4096, 512, (ctx) => {
    ctx.translate(2048, 0);
    ctx.fillStyle = team;
    ctx.fillRect(-2048, 0, 4096, 512);
    ctx.fillStyle = "#0a101a";
    ctx.fillRect(-2048, 316, 4096, 196);
    ctx.fillStyle = stripe;
    for (const y of [26, 42, 309]) ctx.fillRect(-2048, y, 4096, 6);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = white;
    ctx.font = "italic 800 117px Arial, sans-serif";
    for (const side of [-1, 1]) {
      ctx.fillText(name, side * 386, 193, 424);
      const logo = side < 0 ? left : right;
      if (logo) {
        // The GLB prints include body paint. Extend their blank border to
        // the end of the rail so the artwork blends into the panel.
        ctx.drawImage(logo, 0, 0, 1, 1, side * 642, 48, side * 1406, 261);
        ctx.drawImage(logo, side * 868 - 221, 55, 442, 250);
      }
      ctx.fillStyle = stripe;
      for (let i = 0; i < 3; i++) ctx.fillRect(side * (616 + i * 13), 48, 7 * side, 261);
      ctx.fillStyle = white;
    }
    ctx.font = "bold 84px Arial, sans-serif";
    for (const side of [-1, 1]) {
      ctx.fillText(teamName.toUpperCase(), side * 425, 401, 414);
    }
    if (center) ctx.drawImage(center, -175, 316, 350, 184);
    ctx.beginPath();
    ctx.moveTo(-117, 41);
    ctx.lineTo(117, 41);
    ctx.lineTo(98, 224);
    ctx.lineTo(0, 300);
    ctx.lineTo(-98, 224);
    ctx.closePath();
    ctx.fillStyle = stripe;
    ctx.fill();
    ctx.strokeStyle = white;
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.fillStyle = team;
    ctx.font = "italic 900 159px Arial, sans-serif";
    ctx.fillText(number, -5, 178, 153);
  });
}

export function decorateCockpit(model: Group, id: CarId, chassis: Group) {
  const number = CARS[id].code.slice(-2);
  const { team, stripe, helmet, initials } = liveries[id];

  // Planar UVs across the crown keep the racing number legible at the pole.
  const crown = livery(1024, 1024, (ctx) => {
    ctx.translate(512, 512);
    ctx.fillStyle = id === "formula" ? white : team;
    ctx.fillRect(-512, -512, 1024, 1024);
    // A compact roundel, interrupted by swept wing stripes on both sides.
    ctx.translate(0, -82);
    ctx.scale(1, 0.74);
    for (const [radius, color] of [[420, team], [399, stripe], [385, team], [356, white], [337, helmet]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i === 1 ? team : white;
        ctx.beginPath();
        ctx.moveTo(191, -200 + 91 * i);
        ctx.lineTo(477, -319 + 94 * i);
        ctx.lineTo(482, -214 + 94 * i);
        ctx.lineTo(207, -121 + 91 * i);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.textAlign = "center";
    for (const [y, color] of [[80, team], [119, white]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 35;
      ctx.beginPath();
      ctx.moveTo(-310, y - 45);
      ctx.lineTo(-148, y + 71);
      ctx.lineTo(0, y + 71);
      ctx.lineTo(148, y + 71);
      ctx.lineTo(310, y - 45);
      ctx.stroke();
    }
    ctx.font = "italic 1000 272px Arial, sans-serif";
    ctx.strokeStyle = team;
    ctx.lineWidth = 28;
    ctx.strokeText(number, -14, 103, 319);
    ctx.fillStyle = white;
    ctx.fillText(number, -14, 103, 319);
  });

  const deck = livery(1024, 1536, (ctx) => {
    ctx.fillStyle = team;
    ctx.fillRect(0, 0, 1024, 1536);
    ctx.textAlign = "center";
    ctx.fillStyle = stripe;
    ctx.fillRect(450, 0, 124, 396);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(512 + side * 355, 770);
      ctx.rotate(-side * 0.095);
      ctx.fillStyle = stripe;
      ctx.fillRect(side * 67, -188, 6, 472);
      ctx.fillStyle = white;
      ctx.font = "italic 900 63px Arial, sans-serif";
      ctx.fillText(initials, 0, -55, 96);
      ctx.fillStyle = stripe;
      ctx.fillRect(-42, -39, 84, 5);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = "#0a101a";
        ctx.fillRect(-44, 21 + i * 31, 88, 16);
        ctx.fillStyle = "#ffffff38";
        ctx.fillRect(-44, 37 + i * 31, 88, 3);
      }
      ctx.restore();
      ctx.fillStyle = white;
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(512 + side * 115 + i * 31 - 31, 305);
        ctx.transform(1, 0, -0.29, 1, 0, 0);
        ctx.fillRect(-10, -43, 21, 86);
        ctx.restore();
      }
    }
  });

  const maps: Record<string, CanvasTexture> = { "Helmet paint": crown, "Deck paint": deck };
  if (configureHalo(model, id)) maps["Halo paint"] = haloLivery(id, chassis, number);
  model.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const material = part.material;
    if (maps[material.name]) {
      material.map = maps[material.name];
      material.color.setHex(0xffffff);
      if (material.name === "Helmet paint") material.roughness = 0.17;
    }
  });
}
