import { BufferGeometry, Group, Mesh, type Object3D } from "three";

/**
 * The car exporter batches by material. Recover the three full-width
 * beveled boxes that make up the upper element, its back and its lip.
 * Their flat-shaded faces share positions but can have different normals.
 */
export function rigRearWing(chassis: Object3D, lettering: Mesh): void {
  const hinge = new Group();
  hinge.name = "DRS hinge";
  hinge.position.set(0, 1.005, 2.475);
  const flap = new Group();
  flap.position.copy(hinge.position).negate();
  hinge.add(flap);
  flap.add(lettering);

  chassis.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const geometry: BufferGeometry = mesh.geometry;
    const index = geometry.index;
    if (!index) return;
    const pos = geometry.getAttribute("position");
    const joints = new Map<string, number>();
    const edges: number[][] = [];
    const moving = new Set<number>();

    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
      if (Math.min(pos.getY(a), pos.getY(b), pos.getY(c)) < 0.82 ||
          Math.min(pos.getZ(a), pos.getZ(b), pos.getZ(c)) < 2.23) continue;
      const face = [a, b, c].map(v => {
        const key = [pos.getX(v), pos.getY(v), pos.getZ(v)].join();
        if (!joints.has(key)) joints.set(key, joints.size);
        return joints.get(key)!;
      });
      // Only the moving element spans both endplates at the trailing edge.
      if (Math.abs(pos.getX(a) - pos.getX(b)) > 1 && pos.getZ(a) > 2.4) moving.add(face[0]);
      edges.push([i, ...face]);
    }
    if (!moving.size) return;
    let previousSize = 0;
    while (previousSize !== moving.size) {
      previousSize = moving.size;
      for (const [, a, b, c] of edges) {
        if (moving.has(a) || moving.has(b) || moving.has(c)) moving.add(a).add(b).add(c);
      }
    }
    const selected = new Set(edges.filter(([, a]) => moving.has(a)).map(([i]) => i));
    const fixed: number[] = [], movable: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      (selected.has(i) ? movable : fixed).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    }
    const part = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
    part.setIndex(movable);
    geometry.setIndex(fixed);
    const panel = new Mesh(part, mesh.material);
    panel.castShadow = panel.receiveShadow = true;
    flap.add(panel);
  });
  chassis.add(hinge);
}
