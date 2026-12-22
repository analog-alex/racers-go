import {
  AdditiveBlending, DoubleSide, Group, InstancedMesh, MathUtils, Mesh, PlaneGeometry, ShaderMaterial,
} from "three";
import type { CarId } from "../core/Cars";
import type { VehicleFrame } from "../core/FormulaDynamics";
import type { RaceCar } from "./Car";
import { randomSource } from "./Light";

// Lateral offset and radius in metres, matching tail() in tools/build_cars.py.
// The exporter batches the actual pipes into the titanium and recess meshes.
const outlets: Record<CarId, [number, number][]> = {
  formula: [[-0.095, 0.055], [0.095, 0.055]],
  "retro-force": [[0, 0.079]],
  "rosso-corsa": [[0, 0.086], [-0.116, 0.032], [0.116, 0.032]],
  "silver-arc": [[0, 0.077]],
  "blue-shift": [[0, 0.085]],
};

const luminous = {
  transparent: true,
  // Keep the luminous fragments at their own depth in the motion pass.
  depthWrite: true,
  blending: AdditiveBlending,
  side: DoubleSide,
  forceSinglePass: true,
};

function exhaustMaterial() {
  return new ShaderMaterial({
    ...luminous,
    uniforms: { age: { value: 0 }, strength: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float strength, age;
      varying vec2 plume;
      varying float offset;
      void main() {
        offset = modelViewMatrix[3].x * 7.0;
        // Start at the rim and stretch the flame down the pipe axis.
        plume = vec2(position.x * 6.0, 1.0 - uv.y);
        float reach = (4.0 + 4.5 * smoothstep(0.0, 0.055, age)) * strength;
        vec3 p = vec3(plume.x, 0.6 - 1.3 * plume.y, 0.1 + reach * plume.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float age;
      uniform float strength;
      varying vec2 plume;
      varying float offset;

      float hash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }

      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
                   mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
      }

      void main() {
        float t = plume.y;
        vec2 flow = vec2(plume.x + offset, t * 5.0 - age * 48.0);
        float turbulence = noise(flow * 1.8) + 0.5 * noise(flow * 4.0) - 0.75;
        float radius = length(vec2(plume.x, (t - 0.4) * 3.3));
        float hot = 1.0 - smoothstep(0.18, 1.25, radius + turbulence * (0.65 + t));
        float halo = exp(-radius * radius * 0.62);
        float pulse = (0.45 + 0.55 * smoothstep(0.0, 0.03, age)) * (1.0 - smoothstep(0.045, 0.115, age));
        vec3 light = vec3(1.0, 0.16, 0.025) * (0.5 * halo + hot * 2.0)
                   + vec3(5.0, 3.1, 1.5) * hot * hot * hot;
        float fade = pulse * strength * smoothstep(0.0, 0.11, t) * (1.0 - smoothstep(0.72, 1.0, t));
        if (light.r * fade < 0.055) discard;
        gl_FragColor = vec4(light, fade);
      }
    `,
  });
}

function sparkMaterial() {
  return new ShaderMaterial({
    ...luminous,
    uniforms: { age: { value: 0 }, seed: { value: 0 }, speed: { value: 0 }, slip: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float age, seed, speed, slip;
      varying vec2 streak;
      varying float heat;

      float random(float n) {
        float x = fract((n + seed + float(gl_InstanceID) * 13.0) * 0.1031);
        x *= x + 33.33;
        return fract(x * (x + x));
      }

      void main() {
        // Stagger the fragments over the scrape. Each travels back relative
        // to the car, lifting slightly before falling back to the track.
        float t = age + 0.018 - random(1.0) * 0.11;
        float velocity = speed * mix(0.21, 0.49, random(2.0));
        float z = max(0.0, t + position.y * mix(0.004, 0.014, random(8.0))) * velocity;
        float x = (random(3.0) - 0.5) * 0.32 + z * ((random(4.0) - 0.5) * 0.18 - slip);
        float y = max(0.0, t * (random(5.0) * 1.5 - 4.9 * t));
        x += position.x * mix(0.008, 0.021, random(6.0));
        heat = step(0.0, t) * (1.0 - smoothstep(0.045, 0.15, t)) * mix(0.3, 1.0, random(7.0));
        streak = position.xy * 2.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(x, y, z, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 streak;
      varying float heat;
      void main() {
        float core = exp(-7.0 * streak.x * streak.x) * (1.0 - streak.y * streak.y);
        if (core * heat < 0.015) discard;
        vec3 light = vec3(4.0, 2.6, 1.0) + heat * vec3(2.0, 2.0, 2.0);
        gl_FragColor = vec4(light, core * heat);
      }
    `,
  });
}

function compressed(motion: VehicleFrame): boolean {
  return motion.frontClearance < 0.034 || motion.rearClearance < 0.048;
}

export class ChaseEffects {
  private readonly random = randomSource(91);
  private readonly quad = new PlaneGeometry();
  private readonly flame = exhaustMaterial();
  private readonly exhaust = new Group();
  private readonly sparks = new InstancedMesh(this.quad, sparkMaterial(), 36);
  private wasCompressed = false;
  private overrun = false;
  private scrapeDistance = 25;

  constructor(car: Pick<RaceCar, "chassis" | "roadPlane">, id: CarId) {
    for (const [x, radius] of outlets[id]) {
      const jet = new Mesh(this.quad, this.flame);
      jet.position.set(x, 0.417, 2.373);
      jet.scale.setScalar(radius);
      this.exhaust.add(jet);
    }
    car.chassis.add(this.exhaust);
    this.sparks.position.set(0, 0.04, 2.31);
    this.sparks.frustumCulled = false;
    car.roadPlane.add(this.sparks);
    this.reset();
  }

  reset(motion?: VehicleFrame): void {
    this.exhaust.visible = this.sparks.visible = false;
    this.flame.uniforms.age.value = this.sparks.material.uniforms.age.value = 1;
    this.wasCompressed = motion ? compressed(motion) : false;
    this.overrun = motion?.drivetrain.overrun ?? false;
    this.scrapeDistance = 25;
  }

  update(dt: number, motion: VehicleFrame, kerbEnter: boolean, offroad: boolean): void {
    const { speed, drivetrain, aeroLoad } = motion;
    const jet = this.flame.uniforms;
    jet.age.value += dt;
    const lift = drivetrain.wastegateFlutter || (drivetrain.overrun && !this.overrun && jet.age.value > 0.22);
    this.overrun = drivetrain.overrun;
    if (speed > 12 && (drivetrain.justUpshifted || drivetrain.justDownshifted || lift)) {
      const energy = drivetrain.justUpshifted ? 0.8 : 0.78 + 0.55 * drivetrain.rpmNorm;
      jet.strength.value = energy * (0.75 + 0.4 * this.random());
      jet.age.value = 0;
    }
    this.exhaust.visible = jet.age.value < 0.115;

    const spark = this.sparks.material.uniforms;
    spark.age.value += dt;
    // Catch hard compression immediately. At sustained high downforce,
    // small track irregularities produce occasional shorter scrapes.
    const contact = compressed(motion);
    const impact = kerbEnter || (contact && !this.wasCompressed);
    this.wasCompressed = contact;
    if (speed > 25 && (!offroad || kerbEnter)) {
      this.scrapeDistance -= speed * dt * MathUtils.smoothstep(aeroLoad, 0.37, 0.75);
      if ((impact || this.scrapeDistance <= 0) && spark.age.value > 0.22) {
        this.scrapeDistance = 65 + 95 * this.random();
        this.sparks.count = impact ? this.sparks.instanceMatrix.count : 12 + Math.floor(10 * this.random());
        spark.speed.value = speed;
        spark.slip.value = motion.slipAngle;
        spark.seed.value = this.random() * 1000;
        spark.age.value = 0;
      }
    }
    this.sparks.visible = spark.age.value < 0.22;
  }

  dispose(): void {
    this.exhaust.removeFromParent();
    this.sparks.removeFromParent();
    this.sparks.dispose();
    this.sparks.material.dispose();
    this.flame.dispose();
    this.quad.dispose();
  }
}
