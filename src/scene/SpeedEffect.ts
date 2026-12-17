import { FramebufferTexture, LinearFilter, MathUtils, ShaderMaterial, WebGLRenderer } from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

const fragmentShader = /* glsl */ `
  uniform sampler2D frame;
  uniform float blurStrength;
  uniform float lineStrength;
  uniform float time;
  uniform bool helmet;
  varying vec2 vUv;

  float hash(float n) {
    n = fract(n * 0.1031);
    n *= n + 33.33;
    return fract(n * (n + n));
  }

  // One tapered stroke per angular sector. Stagger the launches and vary
  // their lengths so the ring streams outwards without pulsing in unison.
  float streaks(vec2 p, float radius) {
    float sector = fract(atan(p.y, p.x) / 6.2831853 + time * 0.009) * 84.0;
    float id = floor(sector);
    float seed = hash(id + 17.0);
    float age = fract(time * (1.25 + 0.65 * hash(id + 53.0)) + hash(id + 7.0));
    float head = 0.52 + age * age * 1.44;
    float span = (0.16 + 0.35 * seed) * (0.5 + 0.5 * lineStrength);
    float along = (head - radius) / span;
    float taper = smoothstep(0.0, 0.17, along) * (1.0 - smoothstep(0.17, 1.0, along));
    float across = abs(fract(sector) - (0.18 + 0.64 * hash(id)));
    float width = (0.026 + 0.035 * hash(id + 31.0)) * taper;
    return taper * (1.0 - smoothstep(0.0, width + 0.012, across));
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float radius = length(p);
    float edge = smoothstep(0.54, 1.04, radius);
    // The cockpit is fixed to the driver, including the two rear-view mirrors.
    if (helmet) edge *= smoothstep(-0.30, 0.0, p.y);

    vec3 color = texture2D(frame, vUv).rgb;
    if (edge > 0.0) {
      // Sample back toward the focus. Offset the taps within each pixel's
      // blur trail to avoid repeated silhouettes along high-contrast fences.
      float amount = blurStrength * edge;
      const int samples = 12;
      vec2 stepUV = p * (0.048 * amount / float(samples));
      float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
      vec3 sum = vec3(0.0);
      for (int i = 0; i < samples; i++) {
        sum += texture2D(frame, vUv - stepUV * (float(i) + jitter)).rgb;
      }
      color = mix(color, sum / float(samples), 0.92 * sqrt(amount));
      color += vec3(0.87, 0.96, 1.0) * streaks(p, radius) * lineStrength * edge * 0.52;
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

/** Apply only to the finished main view, after antialiasing and tone mapping. */
export class SpeedEffect {
  private readonly uniforms = {
    frame: { value: null as FramebufferTexture | null },
    blurStrength: { value: 0 },
    lineStrength: { value: 0 },
    time: { value: 0 },
    helmet: { value: false },
  };
  private readonly quad = new FullScreenQuad(new ShaderMaterial({
    uniforms: this.uniforms,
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
    toneMapped: false,
  }));

  render(renderer: WebGLRenderer, speedRatio: number, elapsed: number, helmet: boolean): void {
    const blurStrength = MathUtils.smoothstep(speedRatio, 0.36, 0.85);
    if (blurStrength === 0) return;

    const { width, height } = renderer.domElement;
    let frame = this.uniforms.frame.value;
    if (!frame || frame.image.width !== width || frame.image.height !== height) {
      frame?.dispose();
      frame = new FramebufferTexture(width, height);
      frame.minFilter = frame.magFilter = LinearFilter;
      this.uniforms.frame.value = frame;
    }
    this.uniforms.blurStrength.value = blurStrength;
    this.uniforms.lineStrength.value = MathUtils.smoothstep(speedRatio, 0.43, 0.9);
    this.uniforms.time.value = elapsed;
    this.uniforms.helmet.value = helmet;
    renderer.copyFramebufferToTexture(frame);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.uniforms.frame.value?.dispose();
    this.quad.material.dispose();
    this.quad.dispose();
  }
}
