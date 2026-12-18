import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { CIRCUITS } from "../src/core/Circuit";
import { Stage } from "../src/scene/Stage";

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

describe("Suzuka circuit geometry, separation, and physics", () => {
  test("maintains clean same-level separation, full verge clearance, and non-negative elevations", () => {
    withCanvasShim(() => {
      const stage = new Stage(CIRCUITS.suzuka);
      try {
        const count = stage.samples.length - 1;
        const length = stage.curve.getLength();
        const minArcIdx = Math.ceil(65 / (length / count));

        let minSameLevel = Number.POSITIVE_INFINITY;
        let minVerge = Number.POSITIVE_INFINITY;
        let bestCrossingDist = Number.POSITIVE_INFINITY;
        let crossingHeadroom = 0;

        for (let i = 0; i < count; i += 1) {
          expect(stage.samples[i].y).toBeGreaterThanOrEqual(0);
          minVerge = Math.min(minVerge, stage.vergeLimitAt(i, -1), stage.vergeLimitAt(i, 1));
          for (let j = i + minArcIdx; j < count; j += 1) {
            if (count - (j - i) < minArcIdx) continue;
            const p = stage.samples[i];
            const q = stage.samples[j];
            const dx = p.x - q.x;
            const dz = p.z - q.z;
            const dXZ = Math.hypot(dx, dz);
            const dY = Math.abs(p.y - q.y);
            if (dY > 4.5) {
              if (dXZ < bestCrossingDist) {
                bestCrossingDist = dXZ;
                crossingHeadroom = dY - 0.42 - 0.075;
              }
            } else {
              minSameLevel = Math.min(minSameLevel, dXZ);
            }
          }
        }

        // All non-crossing legs stay cleanly separated for barriers, banks, and sightlines.
        expect(minSameLevel).toBeGreaterThanOrEqual(45);
        // Verge limits exceed roadWidth + kerb everywhere so asphalt/lines/kerbs never fold.
        expect(minVerge).toBeGreaterThan(stage.roadWidth + 2);
        // Crossover bridge has generous vertical headroom above Degner underpass.
        expect(bestCrossingDist).toBeLessThan(5);
        expect(crossingHeadroom).toBeGreaterThanOrEqual(6);
      } finally {
        stage.dispose();
      }
    });
  });

  test("keeps kerbs off the crossover bridge and keeps barrier containment aligned", () => {
    withCanvasShim(() => {
      const stage = new Stage(CIRCUITS.suzuka);
      try {
        expect(stage.bridgeRange).not.toBeNull();
        const [bStart, bEnd] = stage.bridgeRange!;
        for (const [start, end] of stage.kerbRuns) {
          for (let i = start; i <= end; i += 1) {
            expect(stage.isBridgeIndex(i)).toBe(false);
          }
        }
        // Bridge barrier offset matches bridge rails (roadWidth + 1.6).
        for (let i = bStart; i <= bEnd; i += 1) {
          expect(stage.barrierOffset(i, -1)).toBeCloseTo(stage.roadWidth + 1.6, 5);
          expect(stage.barrierOffset(i, 1)).toBeCloseTo(stage.roadWidth + 1.6, 5);
        }
        // Riding an active kerb keeps high grip instead of triggering full grass offroad.
        const [kStart, kEnd, kSide] = stage.kerbRuns[0];
        const mid = Math.floor((kStart + kEnd) / 2);
        expect(stage.surfaceGrip(mid, kSide * (stage.roadWidth + 1.0))).toBeGreaterThan(0.8);
      } finally {
        stage.dispose();
      }
    });
  });

  test("nearestInto wraps across 0/700 and never jumps across legs on asphalt", () => {
    withCanvasShim(() => {
      const stage = new Stage(CIRCUITS.suzuka);
      try {
        const count = stage.samples.length - 1;
        for (let i = 0; i < count; i += 1) {
          for (const side of [-13, 0, 13]) {
            const p = stage.samples[i].clone().addScaledVector(stage.normal(i), side);
            p.y += 0.42;
            const nearest = stage.nearest(p, i);
            const direct = Math.abs(nearest.index - i);
            const circular = Math.min(direct, count - direct);
            expect(circular).toBeLessThanOrEqual(3);
            expect(nearest.distance).toBeLessThanOrEqual(Math.abs(side) + 0.5);
          }
        }

        // Reversing behind start/finish wraps cleanly to sample 695 with ~0 lateral distance.
        const behindStart = stage.samples[695].clone().add(new Vector3(0, 0.42, 0));
        const wrapped = stage.nearest(behindStart, 0);
        expect(wrapped.index).toBe(695);
        expect(wrapped.distance).toBeLessThan(0.5);
      } finally {
        stage.dispose();
      }
    });
  });
});
