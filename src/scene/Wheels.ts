import { ExtrudeGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, Object3D, Shape } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Integrate the painted arc over the angle swept during the exposure.
// Taking the difference of two integrals handles gaps and the 2π seam without
// sampling multiple frames. Limit the shutter to 80% of a repeat so there's
// still some contrast in the streaks at high RPM.
const stripe = /* glsl */ `
  varying vec3 vTyre;
  uniform float tyreRadius;
  uniform float roadSpeed;

  float paintedLength(float x) {
    // Each half-turn contains one 36° stripe (10% of the circumference).
    const float coverage = 36.0 / 180.0;
    return floor(x) * coverage + min(fract(x), coverage);
  }

  float sidewallPaint() {
    const float pitch = 3.14159265;
    float phase = atan(vTyre.y, vTyre.x) / pitch - 0.15;
    float exposure = roadSpeed * 0.009 / (tyreRadius * pitch);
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
    shader.uniforms.roadSpeed = speed;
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

// Both cars use the same 310 mm front slick. Build the right-hand deflector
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
  profile.lineTo(-0.002, radius + 0.022);
  profile.lineTo(-0.002, radius + 0.013);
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
    positions.setY(i, MathUtils.lerp(y, y * Math.cos(angle), wrap));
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
