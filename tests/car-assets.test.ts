import { test, expect } from "bun:test";
import { CARS } from "../src/core/Cars";

interface CarPart {
  name: string;
  mesh: number;
  extras: { radius: number };
  translation: number[];
}

for (const car of Object.values(CARS)) {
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
