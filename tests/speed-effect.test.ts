import { expect, test } from "bun:test";
import { PerspectiveCamera, Vector4 } from "three";
import { CameraMotion } from "../src/scene/SpeedEffect";

// Measure the horizontal shutter span at a fixed point on the right of the screen.
function span(fps: number, depth: number, speedRatio = 1, yaw = 0) {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.035, 2400);
  const motion = new CameraMotion();
  camera.position.z = 90 * speedRatio / fps;
  camera.rotation.y = yaw / fps;
  camera.updateMatrixWorld();
  motion.update(camera, speedRatio, 0);
  camera.position.z = camera.rotation.y = 0;
  camera.updateMatrixWorld();
  const shutter = motion.update(camera, speedRatio, 1 / fps);
  const clip = new Vector4(0, 0, -depth, 1).applyMatrix4(camera.projectionMatrix);
  const prev = new Vector4(0.9, 0, clip.z / clip.w, 1).applyMatrix4(motion.toPreviousClip);
  return Math.abs(prev.x - 0.9 * prev.w) * 0.5 * shutter;
}

test("fixed exposure gives the same travel at 30, 60 and 144 Hz", () => {
  expect(span(30, 15)).toBeCloseTo(0.045, 6);
  expect(span(60, 15)).toBeCloseTo(span(144, 15), 6);
});

test("nearby barriers travel farther than the background, and yaw changes the trail", () => {
  expect(span(60, 10)).toBeCloseTo(span(60, 50) * 5, 6);
  expect(span(60, 20, 1, 0.6)).not.toBeCloseTo(span(60, 20, 1, -0.6), 4);
});

test("blur ramps in at speed and cuts out under braking", () => {
  expect(span(60, 10, 0.35)).toBe(0);
  expect(span(60, 10, 0.5)).toBeGreaterThan(0);
  expect(span(60, 10, 0.5)).toBeLessThan(span(60, 10, 0.8));
});

test("initial view, camera cuts, long stalls and resizes start with a sharp frame", () => {
  const camera = new PerspectiveCamera();
  const motion = new CameraMotion();
  expect(motion.update(camera, 1, 1 / 60)).toBe(0);
  expect(motion.update(camera, 1, 1 / 60)).toBeGreaterThan(0);
  expect(motion.update(camera, 1, 0)).toBe(0);
  expect(motion.update(camera, 1, 0.5)).toBe(0);
  motion.reset();
  expect(motion.update(camera, 1, 1 / 60)).toBe(0);
});
