import {
  CanvasTexture,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CarDefinition } from "../core/Cars";
import { liveries } from "./Livery";
import { mountHardware, paintTyre, wheelDeflector, wheelHardware } from "./Wheels";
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
    scene.getObjectByName("GEO-Chassis")!.add(lettering);
    const front = scene.getObjectByName("GEO-FrontR")!;
    const rear = scene.getObjectByName("GEO-RearR")!;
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
  private rearLight?: MeshStandardMaterial;
  private readonly ground = new Group();
  private readonly wheels: Object3D[] = [];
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
    this.chassis.traverse((node) => {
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
      mountHardware(hardware, axle, wheel, id.startsWith("Front"));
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

  // Keep the simulation origin fixed while the rendered car follows the road plane.
  align(height: number, slope: number, relativeHeading: number): void {
    this.ground.position.y = height - this.root.position.y;
    this.ground.rotation.x = slope * Math.cos(relativeHeading);
    this.ground.rotation.z = slope * Math.sin(relativeHeading);
  }

  update(speed: number, steering: number, dt: number, elapsed: number, feedback?: VehicleFrame): void {
    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      const state = feedback?.wheels[i];
      const omega = state?.omega ?? speed / wheel.userData.radius;
      this.angularSpeeds[i].value = Math.abs(omega);
      wheel.rotation.x = state ? -state.angle : wheel.rotation.x - omega * dt;
    }
    for (const wheel of this.frontWheels) wheel.rotation.y = feedback?.steeringAngle ?? steering * 0.38;
    if (!feedback) return;
    if (this.rearLight) this.rearLight.emissiveIntensity = feedback.braking ? 5 : 0.85;
    const vibration = Math.sin(elapsed * 44) * MathUtils.clamp(Math.abs(speed) / 94, 0, 1) * 0.003;
    const body = this.chassis;
    const follow = Math.min(1, dt * 12);
    body.position.y += (-feedback.aeroLoad * 0.025 + vibration - body.position.y) * follow;
    body.rotation.x += (MathUtils.clamp(feedback.longitudinalG * 0.005, -0.016, 0.016) - body.rotation.x) * follow;
    body.rotation.z += (MathUtils.clamp(-feedback.lateralG * 0.0055, -0.028, 0.028) - body.rotation.z) * follow;
    this.ground.rotation.y += (-feedback.slipAngle * 0.18 - this.ground.rotation.y) * follow;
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
    this.wheels.length = this.frontWheels.length = 0;
  }
}
