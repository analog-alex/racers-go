import { randomSource } from "./Light";
import {
  CanvasTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";

export interface SilverstoneMaterials {
  /** Fine-grained, dark GP asphalt with subtle rubber and aggregate variation. */
  asphalt: MeshStandardMaterial;
  /** Pale concrete shoulder used outside the racing surface. */
  shoulder: MeshStandardMaterial;
  /** Blue-green painted runoff used at Silverstone's kerb exits. */
  runoff: MeshStandardMaterial;
  /** Dry Northamptonshire grass for the infield and verges. */
  grass: MeshStandardMaterial;
  /** Transparent paint/decal layer for line and rubber-mark details. */
  decal: MeshStandardMaterial;
}

const makeTexture = (
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D, random: () => number) => void,
  repeatX: number,
  repeatY: number,
): CanvasTexture => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Silverstone materials require a 2D canvas context");
  draw(context, randomSource(width * 97 + height * 13));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  // Safe default for track surfaces; renderers clamp to their supported maximum.
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
};

const speckles = (
  context: CanvasRenderingContext2D,
  random: () => number,
  count: number,
  color: string,
  radius: number,
): void => {
  context.fillStyle = color;
  for (let index = 0; index < count; index += 1) {
    // Aggregate should break up large flat surfaces without reading as visual
    // noise from the chase camera.
    context.globalAlpha = 0.055 + random() * 0.12;
    context.beginPath();
    context.arc(random() * 256, random() * 256, 0.25 + random() * radius, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
};

const surfaceMaterial = (map: CanvasTexture, roughness: number): MeshStandardMaterial =>
  // Also render the underside of elevated road sections.
  new MeshStandardMaterial({ map, roughness, metalness: 0, side: DoubleSide });

/**
 * Build the shared GP surface palette without external assets.
 * Both circuits use the same tarmac, runoff, and grass materials.
 */
export const createSilverstoneMaterials = (japan: boolean): SilverstoneMaterials => {
  // UVs run along the course in X and across the road in Y.
  const asphaltMap = makeTexture(
    1024,
    1024,
    (context, random) => {
      const data = context.createImageData(1024, 1024);
      for (let y = 0; y < 1024; y++) {
        const strip = random() * 2;
        for (let x = 0; x < 1024; x++) {
          const c = 71 + strip + (random() - 0.5) * 53;
          const i = (1024 * y + x) * 4;
          data.data[i] = c;
          data.data[i + 1] = c + 1;
          data.data[i + 2] = c + 4;
          data.data[i + 3] = 255;
        }
      }
      context.putImageData(data, 0, 0);
      for (let i = 0; i < 420; i++) {
        context.fillStyle = "rgba(12,13,16,.075)";
        context.fillRect(random() * 1024, random() * 1024, random() * 58, random() * 4);
      }
    },
    1,
    1,
  );

  const shoulderMap = makeTexture(
    256,
    256,
    (context) => {
      context.fillStyle = "#7e8683";
      context.fillRect(0, 0, 256, 256);
    },
    1,
    1,
  );

  const runoffMap = makeTexture(
    256,
    256,
    (context, random) => {
      context.fillStyle = japan ? "#5d6562" : "#126b99";
      context.fillRect(0, 0, 256, 256);
      if (japan) {
        speckles(context, random, 1200, "#757d79", 0.9);
        speckles(context, random, 900, "#414845", 0.9);
      }
    },
    1,
    1,
  );

  const grassMap = makeTexture(
    256,
    256,
    (context, random) => {
      context.fillStyle = japan ? "#658336" : "#829447";
      context.fillRect(0, 0, 256, 256);
      speckles(context, random, 4800, "#8a955a", 1.1);
      speckles(context, random, 2200, "#364d2c", 1.3);
    },
    60,
    45,
  );

  const decalMap = makeTexture(
    1024,
    256,
    (ctx, random) => {
      const g = ctx.createLinearGradient(0, 0, 0, 256);
      for (const [t, opacity] of [
        [0, 0],
        [0.3, 0.14],
        [0.5, 0.18],
        [0.7, 0.14],
        [1, 0],
      ])
        g.addColorStop(t, "rgba(9,11,14," + opacity + ")");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 256);
      for (let i = 0; i < 120; i++) {
        const x = random() * 1024;
        const y = 62 + random() * 84;
        const width = 25 + random() * 310;
        ctx.fillStyle = "rgba(9,11,14,.063)";
        for (const offset of [-23, 23]) {
          ctx.fillRect(x, y + offset, width, random() * 6);
        }
      }
    },
    1,
    1,
  );

  const runoff = surfaceMaterial(runoffMap, 0.86);
  runoff.polygonOffset = true;
  runoff.polygonOffsetFactor = -1;
  runoff.polygonOffsetUnits = -2;

  return {
    asphalt: surfaceMaterial(asphaltMap, 0.94),
    shoulder: surfaceMaterial(shoulderMap, 0.88),
    runoff,
    grass: surfaceMaterial(grassMap, 1),
    decal: new MeshStandardMaterial({
      map: decalMap,
      transparent: true,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      roughness: 0.78,
      depthWrite: false,
    }),
  };
};
