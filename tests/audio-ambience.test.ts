import { expect, test } from "bun:test";
import { AmbienceState, buildCrossoverZone } from "../src/audio/ambience";
import { CIRCUITS } from "../src/core/Circuit";
import { Stage } from "../src/scene/Stage";

test("buildCrossoverZone returns null when there is no bridge and computes footprint for elevated decks", () => {
  const flat = [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 0, z: 0 },
    { x: 20, y: 0, z: 0 },
    { x: 30, y: 0, z: 0 },
  ];
  expect(buildCrossoverZone(flat, null)).toBeNull();
  expect(buildCrossoverZone(flat, [0, 3])).toBeNull();

  const bridge = [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 4, z: 0 },
    { x: 20, y: 7.4, z: 0 },
    { x: 30, y: 4, z: 0 },
    { x: 40, y: 0, z: 0 },
  ];
  const zone = buildCrossoverZone(bridge, [0, 4]);
  expect(zone).not.toBeNull();
  expect(zone!.centerX).toBeCloseTo(20, 4);
  expect(zone!.deckMaxY).toBeCloseTo(7.4, 4);
  expect(zone!.radius).toBeGreaterThanOrEqual(24);
});

test("AmbienceState detects overpass vs underpass crossover echoes and self-ducks at high speed", () => {
  const zone = { centerX: 100, centerZ: 0, radius: 30, deckMaxY: 7.4, axisX: 1, axisZ: 0 };
  const state = new AmbienceState(zone);

  const openSlow = { ...state.update({ carX: 0, carY: 0, carZ: 0, speed: 20, topSpeed: 94, progress: 0.5, raceStarted: true }) };
  expect(openSlow.inCrossover).toBe(false);
  expect(openSlow.reverbSend).toBe(0);
  expect(openSlow.speedDuck).toBeCloseTo(1, 3);
  expect(openSlow.crowdBedGain).toBeCloseTo(0.06, 3);

  // High speed self-ducks ambience by ~6 dB.
  const openFast = { ...state.update({ carX: 0, carY: 0, carZ: 0, speed: 92, topSpeed: 94, progress: 0.5, raceStarted: true }) };
  expect(openFast.speedDuck).toBeLessThan(0.55);

  // Start grid and finish straight have strong grandstand crowd presence.
  const onGrid = { ...state.update({ carX: 0, carY: 0, carZ: 0, speed: 0, topSpeed: 94, progress: 0, raceStarted: false }) };
  const finishStraight = { ...state.update({ carX: 0, carY: 0, carZ: 0, speed: 88, topSpeed: 94, progress: 0.97, raceStarted: true }) };
  expect(onGrid.crowdBedGain).toBeGreaterThan(0.8);
  expect(finishStraight.crowdBedGain).toBeGreaterThan(0.85);

  // Entering underneath the elevated deck triggers entry edge, stronger reverb, and lower occlusion LP.
  const under = { ...state.update({ carX: 102, carY: 0.4, carZ: 8, speed: 70, topSpeed: 94, progress: 0.5, raceStarted: true }) };
  expect(under.inCrossover).toBe(true);
  expect(under.underDeck).toBe(true);
  expect(under.justEnteredCrossover).toBe(true);
  expect(under.reverbSend).toBeCloseTo(0.75, 4);
  expect(under.occlusionLpHz).toBe(1400);
  expect(under.crossoverPan).toBeGreaterThan(0);

  // Driving over the top deck has moderate reverb and stays inside without re-triggering entry.
  const over = { ...state.update({ carX: 102, carY: 7.0, carZ: -5, speed: 70, topSpeed: 94, progress: 0.5, raceStarted: true }) };
  expect(over.inCrossover).toBe(true);
  expect(over.underDeck).toBe(false);
  expect(over.justEnteredCrossover).toBe(false);
  expect(over.reverbSend).toBeCloseTo(0.45, 4);

  // Exiting well outside radius fires exit edge and restores open air.
  const exited = { ...state.update({ carX: 200, carY: 0, carZ: 0, speed: 70, topSpeed: 94, progress: 0.5, raceStarted: true }) };
  expect(exited.inCrossover).toBe(false);
  expect(exited.justExitedCrossover).toBe(true);
  expect(exited.occlusionLpHz).toBe(8000);
});

function withCanvasShim<T>(fn: () => T): T {
  const previous = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        font: "",
        textAlign: "",
        globalAlpha: 1,
        fillRect() {},
        clearRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        arc() {},
        fill() {},
        stroke() {},
        fillText() {},
        putImageData() {},
        drawImage() {},
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        createLinearGradient: () => ({ addColorStop() {} }),
      }),
    }),
  };
  try {
    return fn();
  } finally {
    if (previous === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = previous;
  }
}

test("Stage exposes a real CrossoverZone on Suzuka GP, null on Silverstone, and populated TrackSurface masks", () => {
  withCanvasShim(() => {
    const silverstone = new Stage(CIRCUITS.silverstone);
    const suzuka = new Stage(CIRCUITS.suzuka);
    try {
      expect(silverstone.crossover).toBeNull();
      expect(suzuka.crossover).not.toBeNull();
      expect(suzuka.crossover!.deckMaxY).toBeGreaterThan(4);
      expect(suzuka.crossover!.radius).toBeGreaterThan(20);
      expect(silverstone.surface.kerb.some((v) => v > 0)).toBe(true);
      expect(suzuka.surface.kerb.some((v) => v > 0)).toBe(true);
    } finally {
      silverstone.dispose();
      suzuka.dispose();
    }
  });
});
