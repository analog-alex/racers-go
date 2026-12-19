import {
  BufferAttribute, ExtrudeGeometry, Group, LatheGeometry, MathUtils, Mesh, MeshStandardMaterial,
  Object3D, Path, Shape, ShapeGeometry, Vector2,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Integrate the painted arc over the angle swept during the exposure.
// Taking the difference of two integrals handles gaps and the 2π seam without
// sampling multiple frames. Limit the shutter to 80% of a repeat so there's
// still some contrast in the streaks at high RPM.
const stripe = /* glsl */ `
  varying vec3 vTyre;
  uniform float tyreRadius;
  uniform float angularSpeed;

  float paintedLength(float x) {
    // Each half-turn contains one 36° stripe (10% of the circumference).
    const float coverage = 36.0 / 180.0;
    return floor(x) * coverage + min(fract(x), coverage);
  }

  float sidewallPaint() {
    const float pitch = 3.14159265;
    float phase = atan(vTyre.y, vTyre.x) / pitch - 0.15;
    float exposure = angularSpeed * 0.009 / pitch;
    float sweep = exposure / length(vec2(1.0, exposure / 0.8));
    float pixel = length(fwidth(vTyre.xy)) / (tyreRadius * pitch);
    float span = clamp(max(sweep, pixel), 0.001, 1.0);
    float paint = (paintedLength(phase + span * 0.5) - paintedLength(phase - span * 0.5)) / span;

    float distanceToBand = abs(tyreRadius - vTyre.z - 0.026);
    float feather = clamp(fwidth(vTyre.z), 0.0001, 0.006) + 0.009 * sweep;
    float band = 1.0 - smoothstep(0.009 - feather, 0.009 + feather, distanceToBand);
    return band * paint;
  }
`;

export function paintTyre(wheel: Object3D, speed: { value: number }) {
  // The exporter batches the old solid rings and lettering into one accent mesh.
  const trim = wheel.children.find((part) => part instanceof Mesh && ["Porcelain", "Signal"].includes(part.material.name));
  const tyre = wheel.children.find((part) => part instanceof Mesh && part.material.name === "Rubber");
  if (!(tyre instanceof Mesh && tyre.material instanceof MeshStandardMaterial)) {
    throw new Error(`Missing rubber material on ${wheel.name}`);
  }
  if (trim) trim.visible = false;
  const material = tyre.material.clone();
  tyre.material = material;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.angularSpeed = speed;
    shader.uniforms.tyreRadius = { value: wheel.userData.radius };
    shader.vertexShader = `varying vec3 vTyre;\n` + shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvTyre = vec3(position.yz, length(position.yz));",
    );
    shader.fragmentShader = stripe + shader.fragmentShader.replace(
      "#include <color_fragment>",
      "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.66, 0.006), sidewallPaint());",
    );
  };
  return material;
}

// All cars use the same 310 mm front slick. Build the right-hand deflector
// in the wheel's local frame, then mirror it on the left steering pivot.
export function wheelDeflector(radius: number) {
  const deflector = new Group();
  deflector.name = "Wheel deflector";
  const carbon = new MeshStandardMaterial({ color: 0x151d29, metalness: 0.32, roughness: 0.32 });

  // Concentric arcs keep the section a constant thickness as it turns from
  // the upright onto the tread. The bevel ends at the tyre centreline.
  const bendX = -0.117, bendY = radius - 0.042;
  const profile = new Shape();
  profile.moveTo(-0.181, -0.03);
  profile.quadraticCurveTo(-0.181, 0.14, -0.181, bendY);
  profile.absarc(bendX, bendY, 0.064, Math.PI, Math.PI / 2, true);
  // Sweep the free edge up from the shoulder, tangent to the bend.
  const tipRise = 0.011;
  profile.quadraticCurveTo(-0.06, radius + 0.022, -0.002, radius + 0.022 + tipRise);
  profile.lineTo(-0.002, radius + 0.013 + tipRise);
  profile.quadraticCurveTo(-0.06, radius + 0.013, bendX, radius + 0.013);
  profile.absarc(bendX, bendY, 0.055, Math.PI / 2, Math.PI, false);
  profile.quadraticCurveTo(-0.172, 0.14, -0.172, -0.03);
  profile.closePath();

  // Wrap the length of the panel around the tyre, tapering to the hub below.
  const panel = new ExtrudeGeometry(profile, {
    depth: 0.4, steps: 32, curveSegments: 12,
    bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2,
  });
  const positions = panel.getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i), t = positions.getZ(i) / 0.4;
    const angle = MathUtils.lerp(-0.67, 0.42, t);
    const wrap = MathUtils.smoothstep(y, 0, bendY);
    // Lift the trailing lip gradually over the last two thirds of the panel.
    const lift = 0.073 * Math.max(0, (t - 1 / 3) / (2 / 3)) ** 2;
    positions.setY(i, MathUtils.lerp(y, y * Math.cos(angle) + lift, wrap));
    positions.setZ(i, MathUtils.lerp(-0.095 + 0.14 * t, y * Math.sin(angle), wrap));
  }
  // Share normals across the bend so reflections follow the whole surface.
  panel.deleteAttribute("normal");
  panel.deleteAttribute("uv");
  const geometry = mergeVertices(panel, 1e-6);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, carbon);
  mesh.castShadow = mesh.receiveShadow = true;
  deflector.add(mesh);
  return deflector;
}

// The GLBs batch the wishbones, steering links and pushrods by material.
// Identify the outer rings made by rod() in tools/build_cars.py once at load.
// Each wheel gets a relative, vertical morph target. The inner joints stay
// on the chassis and each clone keeps its own four travel values.
export function rigSuspension(chassis: Object3D, frontZ: number, rearZ: number): void {
  const arms = [[0.79, 0.2522, 0, 0.022], [0.79, 0.43314, 0, 0.022], [0.77, 0.343, 0.063, 0.018]];
  const pushrod = [[0.757, 0.235, 0, 0.019]];
  chassis.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const rings = mesh.material.name === "Graphite" ? arms : mesh.material.name === "Titanium" ? pushrod : null;
    if (!rings) return;
    const geometry = mesh.geometry;
    const pos = geometry.getAttribute("position");
    const targets = Array.from({ length: 4 }, () => new BufferAttribute(new Float32Array(pos.count * 3), 3));
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const dz = z - (z < 0 ? frontZ : rearZ);
      if (rings.some(([cx, cy, cz, r]) => Math.abs(Math.hypot(Math.abs(x) - cx, y - cy, dz - cz) - r) < 0.0001)) {
        targets[(z < 0 ? 0 : 2) + (x < 0 ? 0 : 1)].setY(i, 1);
      }
    }
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = targets;
    mesh.updateMorphTargets();
  });
}

// Shared by the garage and race clones. The GLB already has a titanium disc
// behind the spokes. Fit a vented friction face and a stationary caliper into
// the gap between them, using the two rim sizes from tools/build_cars.py.
export function wheelHardware(frontWheel: Object3D, rearWheel: Object3D) {
  const classic = frontWheel.children.some(p => p instanceof Mesh && p.material.name === "Porcelain");
  const radius = (classic ? 0.188 : 0.226) * 0.73;
  const face = new Shape();
  face.absarc(0, 0, radius, 0, 2 * Math.PI, false);
  const bore = new Path();
  bore.absarc(0, 0, radius * 0.61, 0, 2 * Math.PI, true);
  face.holes.push(bore);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    const r = radius * (i % 2 ? 0.88 : 0.74);
    const vent = new Path();
    vent.absarc(r * Math.cos(a), r * Math.sin(a), 0.004, 0, 2 * Math.PI, true);
    face.holes.push(vent);
  }
  const rotor = new Mesh(new ShapeGeometry(face, 8),
    new MeshStandardMaterial({ color: 0x454954, roughness: 0.48, metalness: 0.72 }));
  rotor.name = "Brake disc";
  const pad = new Shape();
  pad.absarc(0, 0, radius + 0.009, -0.46, 0.46, false);
  pad.absarc(0, 0, radius * 0.7, 0.46, -0.46, true);
  pad.closePath();
  const caliper = new Mesh(new ExtrudeGeometry(pad, {
    depth: 0.004, bevelThickness: 0.001, bevelSize: 0.003, bevelSegments: 2,
  }), new MeshStandardMaterial({ color: 0xd42313, roughness: 0.36, metalness: 0.34 }));
  caliper.name = "Brake caliper";

  // Axial distance inward from the rear wheel centre, with a ribbed boot
  // and joint at each end. Rotate the lathe's Y axis onto the axle at mount.
  const profile = [
    [0.049, 0.19], [0.049, 0.234], [0.044, 0.24], [0.034, 0.243],
    [0.043, 0.25], [0.031, 0.258], [0.039, 0.266], [0.023, 0.277],
    [0.023, 0.29], [0.017, 0.292], [0.017, 0.55], [0.023, 0.553],
    [0.023, 0.564], [0.039, 0.576], [0.031, 0.584], [0.043, 0.592],
    [0.034, 0.60], [0.048, 0.608], [0.048, Math.abs(rearWheel.position.x) - 0.08],
  ];
  const shaft = new Mesh(new LatheGeometry(profile.map(([r, d]) => new Vector2(r, d)), 16),
    new MeshStandardMaterial({ color: 0x616776, metalness: 0.76, roughness: 0.32 }));
  shaft.name = "Half-shaft";
  shaft.castShadow = shaft.receiveShadow = true;
  return { rotor, caliper, shaft };
}

export function mountHardware(parts: ReturnType<typeof wheelHardware>, pivot: Group, wheel: Object3D, front: boolean) {
  const side = Math.sign(pivot.position.x);
  const halfWidth = front ? 0.155 : 0.205;
  const disc = parts.rotor.clone();
  disc.position.x = side * (halfWidth - 0.0495);
  disc.rotation.y = side * Math.PI / 2;
  wheel.add(disc);
  const caliper = parts.caliper.clone();
  caliper.position.x = side * (halfWidth - 0.0475);
  caliper.rotation.y = side * Math.PI / 2;
  caliper.rotateZ(side > 0 ? Math.PI : 0);
  pivot.add(caliper);
  if (!front) {
    const shaft = parts.shaft.clone();
    shaft.rotation.z = side * Math.PI / 2;
    wheel.add(shaft);
    return shaft;
  }
}
