import { CanvasTexture, EquirectangularReflectionMapping, SRGBColorSpace } from "three";

export function randomSource(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function environment(canvas: HTMLCanvasElement) {
  const texture = new CanvasTexture(canvas);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function studioLight() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#32465e";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#9cabb4";
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = "#fff";
  for (const x of [30, 110, 250, 425]) ctx.fillRect(x, 54, 50, 78);
  ctx.fillRect(0, 109, 512, 6);
  return environment(canvas);
}

// Sample a horizontal cloud layer from the entire sphere so the sky and its
// reflection agree as the chase camera turns through a lap.
export function daylight(japan: boolean) {
  const random = randomSource(japan ? 77 : 13);
  const table = Float32Array.from({ length: 65536 }, random);
  const sample = (x: number, y: number) => table[(x & 255) + ((y & 255) << 8)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  function noise(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y);
    const u = smooth(x - i),
      v = smooth(y - j);
    return (
      (sample(i, j) * (1 - u) + sample(i + 1, j) * u) * (1 - v) +
      (sample(i, j + 1) * (1 - u) + sample(i + 1, j + 1) * u) * v
    );
  }
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 2048),
    h = (canvas.height = 1024);
  const ctx = canvas.getContext("2d")!;
  const data = ctx.createImageData(w, h / 2);
  for (let y = 0; y < h / 2; y++) {
    const elevation = Math.PI * (0.5 - y / h);
    const r = 2.2 / Math.tan(elevation);
    const fade = Math.exp(-elevation * 3.4);
    for (let x = 0; x < w; x++) {
      const a = (x / w - 0.5) * Math.PI * 2;
      const dx = Math.cos(a),
        dz = Math.sin(a);
      let f = 0;
      for (let k = 1; k <= 32; k *= 2) f += noise(dx * r * k, dz * r * k) / k;
      const cloud = smooth(Math.min(1, Math.max(0, (f - 0.92) * 2.1))) * Math.min(1, elevation * 9) * 0.9;
      const sun = Math.pow(
        Math.max(0, (0.63 * dx - 0.77 * dz) * Math.cos(elevation) * 0.78 + 0.625 * Math.sin(elevation)),
        18,
      );
      const i = (y * w + x) * 4;
      data.data[i] = (45 + 161 * fade) * (1 - cloud) + 250 * cloud + sun * 135;
      data.data[i + 1] = (116 + 104 * fade) * (1 - cloud) + 249 * cloud + sun * 90;
      data.data[i + 2] = (186 + 43 * fade) * (1 - cloud) + 250 * cloud + sun * 50;
      data.data[i + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  ctx.fillStyle = "#bacfd7";
  ctx.fillRect(0, h / 2, w, 22);
  ctx.fillStyle = "#68715c";
  ctx.fillRect(0, h / 2 + 22, w, h / 2);
  return environment(canvas);
}
