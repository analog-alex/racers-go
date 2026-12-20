import { test, expect } from "bun:test";
import { Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { liveries } from "../src/scene/Livery";
import { CARS } from "../src/core/Cars";

interface CarPart {
  name: string;
  mesh: number;
  extras: { radius: number };
  translation: number[];
}

const artwork = {
  formula: ["crownwell", "Mavero", "KLYT", "Orsail"],
  "retro-force": ["hartmere", "BRAMWICK", "OXREN", "Lunivo"],
  "rosso-corsa": ["vespardi", "VANTELLI", "OCTARO", "Zivola"],
  "silver-arc": ["eisenhardt", "VECTRAIL", "TQX", "nuvvi"],
  "blue-shift": ["voltfox", "FIZZIQ", "bitloft", "KOVX"],
};

async function readModel(path: string) {
  const bytes = await Bun.file("public/" + path).arrayBuffer();
  const length = new DataView(bytes).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
}

test("each team has distinct nose and sidepod geometry", async () => {
  const cars = Object.values(CARS);
  const noses = new Set<string>();
  const pods = new Set<string>();
  for (const car of cars) {
    const glb = await readModel(car.modelPath);
    const chassis = glb.nodes.find((part: CarPart) => part.name === "GEO-Chassis");
    const [badge, sponsor] = artwork[car.id];
    // The paint is projected onto the actual body panels. Compare their
    // bounds at centimetre precision, ignoring colours, UVs and vertex order.
    for (const part of glb.meshes[chassis.mesh].primitives) {
      const material = glb.materials[part.material].name;
      const { min, max } = glb.accessors[part.attributes.POSITION];
      const bounds = [...min, ...max].map(value => Math.round(value * 100)).join();
      if (material === "Livery " + badge) noses.add(bounds);
      if (material === "Livery " + sponsor) pods.add(bounds);
    }
  }
  expect(noses.size).toBe(cars.length);
  expect(pods.size).toBe(cars.length);
});

for (const car of Object.values(CARS)) {
  test(car.name + " carries its badge and three embedded sponsor prints", async () => {
    const glb = await readModel(car.modelPath);
    const chassis = glb.nodes.find((part: CarPart) => part.name === "GEO-Chassis");
    const prints = [];
    for (const part of glb.meshes[chassis.mesh].primitives) {
      const map = glb.materials[part.material].pbrMetallicRoughness.baseColorTexture;
      if (!map) continue;
      const image = glb.images[glb.textures[map.index].source];
      expect(glb.bufferViews[image.bufferView].byteLength).toBeGreaterThan(0);
      expect(glb.accessors[part.attributes.TEXCOORD_0].count).toBe(glb.accessors[part.attributes.POSITION].count);
      expect(glb.materials[part.material].name).toBe(image.name);
      prints.push(image.name);
    }
    expect(liveries[car.id].sponsors).toEqual(artwork[car.id].slice(1));
    expect(prints.sort()).toEqual(artwork[car.id].map(name => "Livery " + name).sort());
  });

  test(car.name + " exports four independent wheel pivots on the road plane", async () => {
    const bytes = await Bun.file("public/" + car.modelPath).arrayBuffer();
    const header = new DataView(bytes);
    expect(header.getUint32(0, true)).toBe(0x46546c67);
    expect(header.getUint32(8, true)).toBe(bytes.byteLength);
    const json = new Uint8Array(bytes, 20, header.getUint32(12, true));
    const { nodes, meshes, accessors } = JSON.parse(new TextDecoder().decode(json));
    const parts = new Map<string, CarPart>(nodes.map((node: CarPart) => [node.name, node]));
    expect(parts.has("GEO-Chassis")).toBe(true);
    expect(parts.has("GEO-ExteriorCockpit")).toBe(true);
    for (const id of ["FrontL", "FrontR", "RearL", "RearR"]) {
      const wheel = parts.get("GEO-" + id)!;
      const [x, y, z] = wheel.translation;
      expect(Math.sign(x)).toBe(id.endsWith("L") ? -1 : 1);
      expect(Math.sign(z)).toBe(id.startsWith("Front") ? -1 : 1);
      expect(y).toBeCloseTo(wheel.extras.radius, 5);
      const positions = meshes[wheel.mesh].primitives.map(
        (primitive: { attributes: { POSITION: number } }) => accessors[primitive.attributes.POSITION],
      );
      for (const axis of [1, 2]) {
        expect(Math.min(...positions.map((p: { min: number[] }) => p.min[axis]))).toBeCloseTo(-y, 4);
        expect(Math.max(...positions.map((p: { max: number[] }) => p.max[axis]))).toBeCloseTo(y, 4);
      }
    }
  });
}

test("the glove wraps around the 32 mm yoke grip and clears the display", async () => {
  const bytes = await Bun.file("public/models/glove.glb").arrayBuffer();
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  const points: Vector3[] = [];
  const materials = new Set<string>();
  scene.updateMatrixWorld();
  scene.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    materials.add(part.material.name);
    const positions = part.geometry.getAttribute("position");
    // Glove.ts shares these buffers between hands and adds the fabric
    // and number patch in the UVs exported by the Baku build.
    expect(part.geometry.getAttribute("uv").count).toBe(positions.count);
    expect(part.geometry.getAttribute("color").count).toBe(positions.count);
    for (let i = 0; i < positions.count; i++) {
      points.push(new Vector3().fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld).multiplyScalar(1000));
    }
  });
  for (const name of ["Team fabric", "Stretch panels", "Race trim", "Cuff patch"]) expect(materials.has(name)).toBe(true);
  expect(Math.min(...points.map(p => p.x))).toBeGreaterThan(73);
  // The thumb curls through the opening, resting just above the roller
  // (centre y = -6 mm, height 18 mm) without sinking into its top.
  const thumb = points.filter(p => p.x > 110 && p.x < 126 && p.y > 0 && p.y < 40);
  expect(thumb.some(p => p.z < 0)).toBe(true);
  const pad = thumb.filter(p => p.z >= 10 && p.z <= 16);
  const clearance = Math.min(...pad.map(p => p.y)) - 3;
  expect(clearance).toBeGreaterThanOrEqual(0);
  expect(clearance).toBeLessThan(2);
  // From index to little finger, test contact on both faces of the grip in mm.
  for (const [x, y] of [[157, 34], [157, 11], [154, -12], [152, -33]]) {
    const section = points.filter(p => Math.abs(p.y - y) < 4 && Math.abs(p.x - x) < 8);
    for (const side of [-1, 1]) {
      const distance = Math.min(...section.filter(p => p.z * side > 0).map(p => Math.hypot(p.x - x, p.z)));
      expect(distance).toBeGreaterThan(13);
      expect(distance).toBeLessThan(18);
    }
  }
});
