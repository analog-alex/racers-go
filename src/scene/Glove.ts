import {
  Bone, BufferGeometry, CanvasTexture, Float32BufferAttribute, Group, MathUtils, Mesh,
  MeshStandardMaterial, Quaternion, RepeatWrapping, Skeleton, SkinnedMesh, SRGBColorSpace,
  Uint16BufferAttribute, Vector3,
} from "three";
import { CARS, type CarId } from "../core/Cars";
import { liveries } from "./Livery";

// A 32 mm repeat in the UVs of build_glove.js. Mipmaps filter the individual
// loops out at racing distance, leaving the broad folds and seam shadows.
function knit() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const ctx = tile.getContext("2d")!;
  const pixels = ctx.createImageData(128, 128);
  let seed = 41;
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      seed = Math.imul(seed, 1664525) + 1013904223;
      const loop = (x + (x & 4 ? y : -y)) & 3;
      const grey = 204 + (seed >>> 27) + (loop === 0 ? -30 : loop * 12);
      pixels.data.set([grey, grey, grey, 255], (y * 128 + x) * 4);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const yarn = new CanvasTexture(tile);
  yarn.wrapS = yarn.wrapT = RepeatWrapping;
  return yarn;
}

function cuffPatch(id: CarId, side: number) {
  const tile = document.createElement("canvas");
  tile.width = 384;
  tile.height = 144;
  const ctx = tile.getContext("2d")!;
  ctx.fillStyle = "#141924";
  ctx.fillRect(0, 0, 384, 144);
  ctx.strokeStyle = "#626a76";
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 376, 136);
  ctx.translate(192, 72);
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.scale(s, 1);
    ctx.transform(1, 0, -0.32, 1, 0, 0);
    ctx.fillStyle = liveries[id].stripe;
    for (let i = 0; i < 3; i++) ctx.fillRect(94 + i * 27, -34, 17, 68);
    ctx.restore();
  }
  // The left glove mirrors the mesh. Keep its race number legible.
  ctx.scale(side, 1);
  ctx.font = "italic 900 112px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#fffdf3";
  ctx.fillText(CARS[id].code.slice(-2), -4, 40);
  const label = new CanvasTexture(tile);
  label.colorSpace = SRGBColorSpace;
  label.flipY = false;
  label.anisotropy = 4;
  return label;
}

// Both hands share the same vertex buffers. The fingertips, thumb and palm
// stay rigid on the grip. Only the cloth below the heel follows the forearm.
export function prepareGlove(model: Group, id: CarId) {
  const yarn = knit();
  const kit = liveries[id];
  const parts: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
  model.traverse(part => {
    if (!(part instanceof Mesh)) return;
    const { geometry, material } = part;
    if (kit.glove) {
      if (material.name === "Team fabric") material.color.setHex(kit.glove.fabric);
      if (material.name === "Stretch panels") material.color.setHex(kit.glove.panels);
      if (material.name === "Race trim") material.color.setHex(kit.accent);
    }
    if (["Team fabric", "Suede", "Stretch panels"].includes(material.name)) material.map = yarn;
    const pos = geometry.getAttribute("position");
    const joints = new Uint16BufferAttribute(new Uint16Array(pos.count * 4), 4);
    const weights = new Float32BufferAttribute(new Float32Array(pos.count * 4), 4);
    for (let i = 0; i < pos.count; i++) {
      const bend = MathUtils.smoothstep(-pos.getY(i), 0.043, 0.082);
      joints.setY(i, 1);
      weights.setXY(i, 1 - bend, bend);
    }
    geometry.setAttribute("skinIndex", joints);
    geometry.setAttribute("skinWeight", weights);
    parts.push(part);
  });

  return (side: number) => {
    const hand = new Group();
    const palm = new Bone(), cuff = new Bone();
    cuff.position.set(0.168, -0.056, 0.052);
    palm.add(cuff);
    hand.add(palm);
    hand.updateMatrixWorld();
    const skeleton = new Skeleton([palm, cuff]);
    for (const part of parts) {
      const patch = part.material.name === "Cuff patch";
      const material = patch && side < 0 ? part.material.clone() : part.material;
      if (patch) material.map = cuffPatch(id, side);
      const skin = new SkinnedMesh(part.geometry, material);
      skin.bind(skeleton);
      hand.add(skin);
    }
    hand.scale.x = side;
    const wrist = cuff.position.clone();
    wrist.x *= side;
    const down = new Vector3(0, -1, 0);
    const axis = new Vector3(), inverse = new Quaternion();
    function flex(direction: Vector3, wheel: Quaternion) {
      axis.copy(direction).negate().applyQuaternion(inverse.copy(wheel).invert());
      axis.x *= side;
      cuff.quaternion.setFromUnitVectors(down, axis);
    }
    return { root: hand, wrist, flex, skeleton };
  };
}

export type Glove = ReturnType<ReturnType<typeof prepareGlove>>;
