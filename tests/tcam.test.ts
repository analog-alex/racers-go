import { expect, test } from "bun:test";
import { Mesh, Object3D, PerspectiveCamera, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { aimCameraMount, cameraMount, configureHalo, HelmetMotion, onboardFov } from "../src/scene/TCam";

test("Crownwell keeps the deck and helmet but removes the onboard halo and its mounts", async () => {
  const bytes = await Bun.file("public/models/tcam.glb").arrayBuffer();
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  const visible = (name: string) => {
    const materials: string[] = [];
    scene.getObjectByName(name)!.traverseVisible(part => {
      if (part instanceof Mesh) materials.push(part.material.name);
    });
    return materials.sort();
  };
  const helmet = visible("Helmet");
  configureHalo(scene, "formula");
  expect(visible("Halo")).toEqual(["Carbon", "Deck paint"]);
  expect(visible("Helmet")).toEqual(helmet);
  configureHalo(scene, "rosso-corsa");
  expect(visible("Halo")).toEqual(["Carbon", "Deck paint", "Halo paint", "Halo support", "Seal", "Titanium"]);
});

test("the T-cam frames the halo and helmet below the racing line", async () => {
  const bytes = await Bun.file("public/models/tcam.glb").arrayBuffer();
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  const mount = cameraMount();
  const head = scene.getObjectByName("Helmet")!;
  new HelmetMotion(head);
  scene.updateMatrixWorld();
  const surfaces = new Map<string, Mesh>();
  scene.traverse(part => {
    if (part instanceof Mesh && part.material.name.endsWith(" paint")) {
      expect(part.geometry.hasAttribute("uv")).toBe(true);
      surfaces.set(part.material.name, part);
    }
  });
  expect(surfaces.has("Deck paint")).toBe(true);
  for (const aspect of [4 / 3, 1.6, 16 / 9, 21 / 9]) {
    const camera = new PerspectiveCamera(onboardFov(aspect), aspect, 0.035, 2400);
    camera.position.copy(mount.position);
    camera.quaternion.copy(mount.quaternion);
    camera.updateMatrixWorld();
    // Normalized screen coordinates measured downwards from the top edge.
    const top = (name: string) => {
      const mesh = surfaces.get(name)!;
      const pos = mesh.geometry.getAttribute("position");
      const point = new Vector3();
      let y = 1;
      for (let i = 0; i < pos.count; i++) {
        point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).project(camera);
        y = Math.min(y, (1 - point.y) / 2);
      }
      return y;
    };
    expect(top("Halo paint")).toBeGreaterThan(0.37);
    expect(top("Halo paint")).toBeLessThan(0.45);
    expect(top("Helmet paint")).toBeGreaterThan(0.69);
    expect(top("Helmet paint")).toBeLessThan(0.83);
    expect(head.position.clone().project(camera).x).toBeGreaterThan(0.1);
  }
});

const straight = { heading: 0, speed: 0, lateralG: 0, longitudinalG: 0, slipAngle: 0, aeroLoad: 0 };

test("the driver looks into turns, shifts under load and settles after braking", () => {
  const head = new Object3D();
  const motion = new HelmetMotion(head);
  const rest = head.position.clone();
  const corner = { ...straight, speed: 55, lateralG: 3, longitudinalG: -3 };
  for (let i = 0; i < 30; i++) motion.update(1 / 60, i / 60, 1, corner, false);
  expect(head.rotation.y).toBeGreaterThan(0.18);
  expect(head.rotation.x).toBeLessThan(0);
  expect(head.position.x).toBeGreaterThan(rest.x);
  expect(head.position.z).toBeLessThan(rest.z);
  const before = head.position.clone();
  motion.update(0, 0.5, 0, straight, false);
  expect(head.position.distanceTo(before)).toBeLessThan(1e-8);
  for (let i = 0; i < 90; i++) motion.update(1 / 60, i / 60, 0, straight, false);
  expect(head.position.distanceTo(rest)).toBeLessThan(1e-6);
  expect(head.quaternion.angleTo(new Object3D().quaternion)).toBeLessThan(1e-6);
});

test("steering and braking response are independent of frame rate", () => {
  const pose = (fps: number) => {
    const head = new Object3D();
    const motion = new HelmetMotion(head);
    const input = { ...straight, speed: 60, lateralG: -2, longitudinalG: -4 };
    for (let i = 0; i < fps / 5; i++) motion.update(1 / fps, i / fps, -1, input, false);
    return head;
  };
  const low = pose(30), high = pose(120);
  expect(low.rotation.y).toBeCloseTo(high.rotation.y, 6);
  expect(low.position.x).toBeCloseTo(high.position.x, 6);
  expect(low.position.z).toBeCloseTo(high.position.z, 6);
});

test("T-cam glances stay level and releasing restores the original mount", () => {
  const mount = cameraMount();
  const original = mount.clone();
  for (const [yaw, x, z] of [[Math.PI / 2, -1, 0], [Math.PI, 0, 1], [-Math.PI / 2, 1, 0]]) {
    aimCameraMount(mount, yaw);
    const direction = new Vector3(0, 0, -1).applyQuaternion(mount.quaternion);
    expect(direction.y).toBeLessThan(0);
    direction.setY(0).normalize();
    expect(direction.x).toBeCloseTo(x);
    expect(direction.z).toBeCloseTo(z);
    expect(new Vector3(1, 0, 0).applyQuaternion(mount.quaternion).y).toBeCloseTo(0);
  }
  aimCameraMount(mount, 0);
  expect(mount.position.equals(original.position)).toBeTrue();
  expect(mount.quaternion.equals(original.quaternion)).toBeTrue();
});
