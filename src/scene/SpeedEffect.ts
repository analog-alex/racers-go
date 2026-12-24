import {
  DepthTexture,
  MathUtils,
  Matrix4,
  type Object3D,
  PerspectiveCamera,
  RGBFormat,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedInt101111Type,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

// A fixed shutter interval keeps the blur independent of the display refresh rate.
const SHUTTER_SECONDS = 1 / 45;

export class CameraMotion {
  readonly toPreviousClip = new Matrix4();
  private readonly previous = new Matrix4();
  private ready = false;

  reset(): void {
    this.ready = false;
  }

  // The scene render has already updated the camera's world and view matrices.
  update(camera: PerspectiveCamera, speedRatio: number, dt: number): number {
    const moving = this.ready && dt > 0 && dt <= 0.1;
    this.toPreviousClip.copy(this.previous).multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    this.previous.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.ready = true;
    return moving ? MathUtils.smoothstep(speedRatio, 0.18, 0.65) * SHUTTER_SECONDS / dt : 0;
  }
}

const fragmentShader = /* glsl */ `
  uniform sampler2D frame;
  uniform highp sampler2D sceneDepth;
  uniform mat4 toPreviousClip;
  uniform mat4 clipToCar;
  uniform vec3 kerbEdge;
  uniform float shutter;
  uniform float nearPlane;
  uniform float farPlane;
  uniform bool onboard;
  varying vec2 vUv;

  float distanceAt(float depth) {
    return nearPlane / mix(1.0, nearPlane / farPlane, depth);
  }

  float luma(vec3 color) {
    return dot(color, vec3(0.2126, 0.7152, 0.0722));
  }

  // Smooth stair steps left after MSAA, including edges drawn by shaders.
  // A step has contrasting neighbours on two perpendicular sides. Keep
  // straight edges and thin horizontal/vertical markings sharp.
  vec3 smoothEdges(vec3 center) {
    vec3 n = textureOffset(frame, vUv, ivec2(0, 1)).rgb;
    vec3 s = textureOffset(frame, vUv, ivec2(0, -1)).rgb;
    vec3 e = textureOffset(frame, vUv, ivec2(1, 0)).rgb;
    vec3 w = textureOffset(frame, vUv, ivec2(-1, 0)).rgb;
    float y = luma(center);
    vec4 delta = vec4(luma(n), luma(s), luma(e), luma(w)) - y;
    vec2 gradient = abs(delta.xz - delta.yw);
    float contrast = min(gradient.x, gradient.y);
    float peak = max(0.04, y + max(0.0, max(max(delta.x, delta.y), max(delta.z, delta.w))));
    float blend = smoothstep(0.12, 0.65, contrast / peak);
    vec3 vertical = abs(delta.x) > abs(delta.y) ? n : s;
    vec3 horizontal = abs(delta.z) > abs(delta.w) ? e : w;
    return mix(center, (vertical + horizontal) * 0.5, 0.20 * blend);
  }

  // Reconstruct relative to the track beneath the car. Only protect raised
  // surfaces inside its footprint, leaving asphalt visible through the gaps.
  float scenery(vec4 clip, float z) {
    if (z > 11.0) return 1.0;
    vec3 local = (clipToCar * clip).xyz * z;
    // Include the sparks' own shutter trails behind the diffuser.
    vec2 gap = abs(local.xz - vec2(0.0, 1.25)) - vec2(1.06, 3.92);
    float outside = smoothstep(0.0, 0.15, max(gap.x, gap.y));
    // The top of a kerb is 125 mm above the asphalt. Follow its bevels
    // so the stripes keep moving when a tyre rolls onto them.
    float edge = dot(kerbEdge, vec3(local.xz, 1.0));
    float ground = 0.125 * smoothstep(-0.09, 0.27, min(edge, 2.15 - edge));
    return max(outside, 1.0 - smoothstep(0.004, 0.026, local.y - ground));
  }

  // Differentiate XY/W at the current pixel. Both components matter:
  // streaks fan out from the vanishing point and swing as the car turns.
  vec2 travelAt(vec4 clip) {
    vec4 prev = toPreviousClip * clip;
    return (prev.xy - clip.xy * prev.w) * (0.5 * shutter);
  }

  vec2 shutterSpan(float depth, float z, vec2 size, out float trackside) {
    trackside = 0.0;
    vec2 p = vUv * 2.0 - 1.0;
    float sides = smoothstep(0.32, 0.90, abs(p.x));
    float road = onboard ? 0.0 : smoothstep(0.02, 0.76, -p.y);
    float mask = max(sides, road);
    if (shutter == 0.0 || mask == 0.0) return vec2(0.0);

    vec4 clip = vec4(p, depth * 2.0 - 1.0, 1.0);
    mask *= scenery(clip, z);
    if (mask == 0.0) return vec2(0.0);

    // Let nearby crowns sweep over gaps showing hills or sky. Borrow motion
    // only from a nearer surface along the projected path of a passing tree.
    if (z > 70.0 && sides > 0.0) {
      float treeDepth = (1.0 - nearPlane / 45.0) / (1.0 - nearPlane / farPlane);
      vec2 probe = travelAt(vec4(p, treeDepth * 2.0 - 1.0, 1.0)) * sides * 0.65;
      float edge = min(texture2D(sceneDepth, vUv + probe).r, texture2D(sceneDepth, vUv - probe).r);
      float edgeZ = distanceAt(edge);
      if (edgeZ > 12.0 && edgeZ < min(z, 120.0) && (clipToCar * clip).y * edgeZ > 0.0) {
        z = edgeZ;
        clip.z = edge * 2.0 - 1.0;
      }
    }
    if (clip.z == 1.0) return vec2(0.0);

    // A longer peripheral exposure above the verge keeps the road, wheels
    // and distant braking targets on their original shutter.
    float height = (clipToCar * clip).y * z;
    trackside = smoothstep(0.6, 3.5, height) * smoothstep(12.0, 22.0, z)
      * (1.0 - smoothstep(80.0, 150.0, z)) * smoothstep(0.32, 0.64, abs(p.x));
    vec2 travel = travelAt(clip) * (1.0 + trackside);
    mask = max(mask, trackside);
    vec2 delta = travel * size;
    float limit = min(0.21 * size.y, 240.0);
    return mask * travel * inversesqrt(1.0 + dot(delta, delta) / (limit * limit));
  }

  vec3 expose(vec3 center, float depth, out vec4 sky) {
    sky = vec4(0.0);
    float z = distanceAt(depth);
    vec2 size = vec2(textureSize(frame, 0));
    float trackside;
    vec2 span = shutterSpan(depth, z, size, trackside);
    float pixels = length(span * size);
    vec3 sharp = pixels < 2.0 ? smoothEdges(center) : center;
    if (pixels <= 0.5) return sharp;

    // Centred shutter with soft ends. Stratify long trails using a stable
    // pixel phase so repeating fence posts don't form a row of ghosts.
    int count = int(clamp(ceil(pixels * 0.8), 4.0, 32.0));
    float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
    float phase = 0.5 + (noise - 0.5) * smoothstep(1.0, 2.0, pixels / float(count));
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < count; ++i) {
      float t = (float(i) + phase) / float(count) - 0.5;
      vec2 uv = vUv + t * span;
      if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) continue;
      float sampleDepth = texture2D(sceneDepth, uv).r;
      float sampleZ = distanceAt(sampleDepth);
      // Reject unrelated surfaces, especially cockpit silhouettes against the road.
      float separation = abs(sampleZ - z) / max(sampleZ, z);
      // Allow gaps between branches to contribute, but never pull nearby
      // cockpit geometry into the treeline.
      float visibility = 1.0 - smoothstep(0.12, 0.4, separation);
      visibility = mix(visibility, 1.0, trackside * smoothstep(11.0, 16.0, sampleZ));
      float weight = visibility * (1.0 - smoothstep(0.3, 0.5, abs(t)));
      weight *= scenery(vec4(vec3(uv, sampleDepth) * 2.0 - 1.0, 1.0), sampleZ);
      vec3 color = texture2D(frame, uv).rgb;
      if (sampleDepth == 1.0) sky += vec4(color, 1.0) * weight;
      else sum += color * weight;
      total += weight;
    }
    if (total < 0.001) return sharp;
    float blend = smoothstep(0.5, 2.0, pixels);
    sky *= blend / total;
    sum *= blend / total;
    if (depth == 1.0) sky += vec4(sharp, 1.0) * (1.0 - blend);
    else sum += sharp * (1.0 - blend);
    return sum / max(1.0 - sky.a, 0.001);
  }

  void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    float depth = texelFetch(sceneDepth, pixel, 0).r;
    vec4 sky;
    gl_FragColor = vec4(expose(texelFetch(frame, pixel, 0).rgb, depth, sky), 1.0);
    // The sky texture is already display-referred. Composite its share of
    // the exposure after tone mapping the foreground, in linear light.
    if (depth < 1.0 || sky.a > 0.0) {
      #include <tonemapping_fragment>
      gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - sky.a) + sky.rgb;
    }
    #include <colorspace_fragment>
  }
`;

/** Resolve the main camera once, then integrate light before the display transform. */
export class SpeedEffect {
  private readonly motion = new CameraMotion();
  private readonly clipToCar = new Matrix4();
  private readonly kerbEdge = new Vector3(0, 0, -1);
  private readonly target: WebGLRenderTarget;
  private readonly samples: Int32Array;
  private readonly quad: FullScreenQuad;
  private readonly shutter = { value: 0 };
  private readonly nearPlane = { value: 0 };
  private readonly farPlane = { value: 0 };
  private readonly onboard = { value: false };

  constructor(private readonly renderer: WebGLRenderer, private readonly roadPlane: Object3D) {
    // We never composite the output alpha. Packed RGB retains HDR highlights
    // at four bytes per pixel, including each multisample colour attachment.
    const hdr = renderer.extensions.has("EXT_color_buffer_float");
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const supported = (format: number): Int32Array => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
    const colorSamples = supported(hdr ? gl.R11F_G11F_B10F : gl.RGBA8);
    const depthSamples = supported(gl.DEPTH_COMPONENT24);
    this.samples = colorSamples.filter(n => depthSamples.includes(n));
    this.target = new WebGLRenderTarget(1, 1, {
      format: hdr ? RGBFormat : RGBAFormat,
      type: hdr ? UnsignedInt101111Type : UnsignedByteType,
      depthTexture: new DepthTexture(1, 1),
    });
    this.resize();
    this.quad = new FullScreenQuad(new ShaderMaterial({
      uniforms: {
        frame: { value: this.target.texture },
        sceneDepth: { value: this.target.depthTexture },
        toPreviousClip: { value: this.motion.toPreviousClip },
        clipToCar: { value: this.clipToCar },
        kerbEdge: { value: this.kerbEdge },
        shutter: this.shutter,
        nearPlane: this.nearPlane,
        farPlane: this.farPlane,
        onboard: this.onboard,
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    }));
  }

  resize(): void {
    const { width, height } = this.renderer.domElement;
    // Limit multisampled colour and depth to 24M samples (~192 MB).
    // WebGL reports supported counts in descending order.
    this.target.samples = this.samples.find(n => n <= 8 && n * width * height <= 24_000_000) ?? 0;
    this.target.setSize(width, height);
    this.motion.reset();
  }

  resetMotion(): void {
    this.motion.reset();
  }

  // Signed distance to the inner kerb edge as a function of car-local X and Z.
  setKerb(side: number, relativeHeading: number, roadWidth: number): void {
    const sign = Math.sign(side);
    this.kerbEdge.set(sign * Math.cos(relativeHeading), sign * Math.sin(relativeHeading), Math.abs(side) - roadWidth);
  }

  compile(scene: Scene, camera: PerspectiveCamera) {
    this.renderer.setRenderTarget(this.target);
    try {
      return this.renderer.compileAsync(scene, camera);
    } finally {
      this.renderer.setRenderTarget(null);
    }
  }

  render(scene: Scene, camera: PerspectiveCamera, speedRatio: number, dt: number, onboard: boolean): void {
    this.renderer.setRenderTarget(this.target);
    try {
      this.renderer.render(scene, camera);
    } finally {
      this.renderer.setRenderTarget(null);
    }
    this.shutter.value = this.motion.update(camera, speedRatio, dt);
    this.clipToCar.copy(this.roadPlane.matrixWorld).invert().multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    this.nearPlane.value = camera.near;
    this.farPlane.value = camera.far;
    this.onboard.value = onboard;
    this.quad.render(this.renderer);
  }

  dispose(): void {
    this.target.dispose();
    this.quad.material.dispose();
    this.quad.dispose();
  }
}
