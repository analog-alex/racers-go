import {
  DepthTexture,
  MathUtils,
  Matrix4,
  PerspectiveCamera,
  RGBFormat,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedInt101111Type,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

// A fixed shutter interval keeps the blur independent of the display refresh rate.
const SHUTTER_SECONDS = 1 / 60;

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
    return moving ? MathUtils.smoothstep(speedRatio, 0.35, 0.8) * SHUTTER_SECONDS / dt : 0;
  }
}

const fragmentShader = /* glsl */ `
  uniform sampler2D frame;
  uniform highp sampler2D sceneDepth;
  uniform mat4 toPreviousClip;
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

  vec3 expose(vec3 sharp, float depth) {
    vec2 p = vUv * 2.0 - 1.0;
    // Only the outer 22% on either side. Fade out completely before the
    // upper and lower eighths, including the four corners.
    float mask = smoothstep(0.56, 0.98, abs(p.x)) * (1.0 - smoothstep(0.42, 0.75, abs(p.y)));
    if (shutter == 0.0 || mask == 0.0) return sharp;

    float z = distanceAt(depth);
    // The onboard assembly and front wheels move with the camera.
    if (onboard) mask *= smoothstep(3.1, 4.0, z);

    // Previous clip coordinates relative to the current W. Differentiating
    // X/W at the current position avoids shortening the trail at low FPS.
    vec4 prev = toPreviousClip * vec4(p, depth * 2.0 - 1.0, 1.0);
    float travel = abs(prev.x - p.x * prev.w) * 0.5 * shutter;
    float width = float(textureSize(frame, 0).x);
    float limit = min(0.065, 112.0 / width);
    float span = mask * travel * inversesqrt(1.0 + travel * travel / (limit * limit));
    float pixels = span * width;
    if (pixels < 0.5) return sharp;

    // Centred shutter with soft ends. Stratify long trails using a stable
    // pixel phase so repeating fence posts don't form a row of ghosts.
    int count = int(clamp(ceil(pixels * 0.8), 4.0, 40.0));
    float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
    float phase = 0.5 + (noise - 0.5) * smoothstep(1.0, 2.0, pixels / float(count));
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < count; ++i) {
      float t = (float(i) + phase) / float(count) - 0.5;
      vec2 uv = vUv + vec2(t * span, 0.0);
      if (uv.x < 0.0 || uv.x > 1.0) continue;
      float sampleZ = distanceAt(texture2D(sceneDepth, uv).r);
      // Reject unrelated surfaces, especially cockpit silhouettes against the road.
      float separation = abs(sampleZ - z) / max(sampleZ, z);
      float weight = (1.0 - smoothstep(0.12, 0.4, separation)) * (1.0 - smoothstep(0.3, 0.5, abs(t)));
      sum += texture2D(frame, uv).rgb * weight;
      total += weight;
    }
    if (total < 0.001) return sharp;
    return mix(sharp, sum / total, smoothstep(0.5, 2.0, pixels));
  }

  void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    float depth = texelFetch(sceneDepth, pixel, 0).r;
    gl_FragColor = vec4(expose(smoothEdges(texelFetch(frame, pixel, 0).rgb), depth), 1.0);
    // The sky is an sRGB background and leaves depth at the clear value.
    if (depth < 1.0) {
      #include <tonemapping_fragment>
    }
    #include <colorspace_fragment>
  }
`;

/** Resolve the main camera once, then integrate light before the display transform. */
export class SpeedEffect {
  private readonly motion = new CameraMotion();
  private readonly target: WebGLRenderTarget;
  private readonly samples: Int32Array;
  private readonly quad: FullScreenQuad;
  private readonly shutter = { value: 0 };
  private readonly nearPlane = { value: 0 };
  private readonly farPlane = { value: 0 };
  private readonly onboard = { value: false };

  constructor(private readonly renderer: WebGLRenderer) {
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
