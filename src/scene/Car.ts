import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CarDefinition } from "../core/Cars";
import { rigRearWing } from "./RearWing";
import { liveries } from "./Livery";
import { mountHardware, paintTyre, rigSuspension, wheelDeflector, wheelHardware } from "./Wheels";
import { HUBS, type Hub } from "../core/WheelDynamics";
import type { VehicleFrame } from "../core/FormulaDynamics";

// The garage and race share immutable buffers and materials for the page lifetime.
interface CarTemplate {
  scene: Group;
  deflector: Group;
  hardware: ReturnType<typeof wheelHardware>;
}

const templates = new Map<string, Promise<CarTemplate>>();

function template(car: CarDefinition): Promise<CarTemplate> {
  const cached = templates.get(car.modelPath);
  if (cached) return cached;
  const pending = new GLTFLoader().loadAsync(car.modelPath).then(({ scene }) => {
    scene.traverse((node) => {
      if (node instanceof Mesh) node.castShadow = node.receiveShadow = true;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = liveries[car.id].wingText;
    ctx.font = "italic 1000 59px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      car.name.toUpperCase().replace("-", "–").split("").join(" "),
      256,
      canvas.height / 2,
      490,
    );
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const lettering = new Mesh(
      new PlaneGeometry(1, 0.125),
      new MeshStandardMaterial({ map, transparent: true, depthWrite: false }),
    );
    lettering.position.set(0, 0.919, 2.499);
    rigRearWing(scene.getObjectByName("GEO-Chassis")!, lettering);
    const front = scene.getObjectByName("GEO-FrontR")!;
    const rear = scene.getObjectByName("GEO-RearR")!;
    rigSuspension(scene.getObjectByName("GEO-Chassis")!, front.position.z, rear.position.z);
    return { scene, deflector: wheelDeflector(front.userData.radius), hardware: wheelHardware(front, rear) };
  });
  templates.set(car.modelPath, pending);
  pending.catch(() => templates.delete(car.modelPath));
  return pending;
}

function contactShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "#020511ef");
  gradient.addColorStop(0.58, "#020511b8");
  gradient.addColorStop(1, "#02051100");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const shadow = new Mesh(
    new PlaneGeometry(3.55, 7.2),
    new MeshBasicMaterial({
      map: new CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  return shadow;
}

export class RaceCar {
  readonly root = new Group();
  readonly chassis = new Group();
  private flap?: Object3D;
  private rearLight?: MeshStandardMaterial;
  private readonly ground = new Group();
  private readonly wheels: Object3D[] = [];
  private readonly links: number[][] = [];
  private readonly shafts: (Mesh | undefined)[] = [];
  private readonly frontWheels: Object3D[] = [];
  private readonly tyreMaterials: MeshStandardMaterial[] = [];
  readonly hubs: Hub[] = [];
  private readonly angularSpeeds = HUBS.map(() => ({ value: 0 }));
  private readonly shadow = contactShadow();
  private disposed = false;

  constructor(private readonly definition: CarDefinition) {
    this.root.add(this.ground);
    this.ground.add(this.chassis, this.shadow);
  }

  async load(): Promise<void> {
    const { scene, deflector, hardware } = await template(this.definition);
    if (this.disposed || this.wheels.length) return;
    const model = scene.clone();
    this.chassis.add(model.getObjectByName("GEO-Chassis")!, model.getObjectByName("GEO-ExteriorCockpit")!);
    this.flap = this.chassis.getObjectByName("DRS hinge");
    this.chassis.traverse((node) => {
      if (node instanceof Mesh && node.morphTargetInfluences) this.links.push(node.morphTargetInfluences);
      if (node instanceof Mesh && node.material.name === "Rear LED") {
        // Only the light intensity changes per car. Never brighten the preview.
        this.rearLight = node.material = node.material.clone();
      }
    });
    for (const id of HUBS) {
      const axle = new Group();
      const wheel = model.getObjectByName("GEO-" + id)!;
      axle.position.copy(wheel.position);
      wheel.position.setScalar(0);
      axle.add(wheel);
      this.ground.add(axle);
      const { x, z } = axle.position;
      this.hubs.push({ x, z, radius: wheel.userData.radius });
      this.shafts.push(mountHardware(hardware, axle, wheel, id.startsWith("Front")));
      this.tyreMaterials.push(paintTyre(wheel, this.angularSpeeds[this.wheels.length]));
      this.wheels.push(wheel);
      if (id.startsWith("Front")) {
        const cover = deflector.clone();
        cover.scale.x = Math.sign(axle.position.x);
        axle.add(cover);
        this.frontWheels.push(axle);
      }
    }
  }

  // Hub and sprung heights share the grid datum. Only the contact shadow
  // follows the local road plane directly.
  align(height: number, slope: number, relativeHeading: number): void {
    this.ground.position.y = 0.075 - this.root.position.y;
    this.shadow.position.y = height - 0.075 + 0.012;
    this.shadow.rotation.set(-Math.PI / 2 + slope * Math.cos(relativeHeading), 0, slope * Math.sin(relativeHeading), "ZXY");
  }

  update(speed: number, steering: number, dt: number, _elapsed: number, feedback?: VehicleFrame): void {
    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      const state = feedback?.wheels[i];
      const omega = state?.omega ?? speed / wheel.userData.radius;
      this.angularSpeeds[i].value = Math.abs(omega);
      wheel.rotation.x = state ? -state.angle : wheel.rotation.x - omega * dt;
      if (!state || !feedback) continue;
      wheel.parent!.position.y = state.hub.radius + state.height;
      for (const weights of this.links) weights[i] = state.travel;
      const shaft = this.shafts[i];
      if (shaft) {
        const side = Math.sign(state.hub.x);
        const length = Math.abs(state.hub.x) - 0.08;
        const rise = -state.travel - side * length * feedback.roll;
        // Cancel wheel roll before tilting, then spin around the shaft's own axis.
        shaft.rotation.set(-wheel.rotation.x, -side * wheel.rotation.x,
          side * (Math.PI / 2 - Math.atan2(rise, length)), "XZY");
        shaft.scale.y = Math.hypot(length, rise) / length;
      }
    }
    for (const wheel of this.frontWheels) wheel.rotation.y = feedback?.steeringAngle ?? steering * 0.38;
    if (!feedback) return;
    if (this.flap) this.flap.rotation.x = 0.53 * feedback.aero.flap;
    if (this.rearLight) this.rearLight.emissiveIntensity = feedback.braking ? 5 : 0.85;
    this.chassis.position.y = feedback.bodyHeight;
    this.chassis.rotation.set(feedback.pitch, 0, feedback.roll);
  }

  dispose(): void {
    this.disposed = true;
    this.root.removeFromParent();
    this.rearLight?.dispose();
    for (const material of this.tyreMaterials) material.dispose();
    this.tyreMaterials.length = 0;
    this.shadow.material.map?.dispose();
    this.shadow.material.dispose();
    this.shadow.geometry.dispose();
    this.ground.clear();
    this.chassis.clear();
    this.wheels.length = this.frontWheels.length = this.links.length = this.shafts.length = 0;
  }
}
