import { expect, test } from "bun:test";
import { AeroState, DRS_ARM_SPEED_MPS, DRS_DISARM_SPEED_MPS, type AeroInput } from "../src/audio/aero";

function makeAeroInput(overrides: Partial<AeroInput> = {}): AeroInput {
  const speed = overrides.speed ?? 0;
  return {
    speed,
    topSpeed: 94,
    aeroLoad: Math.min(1, (Math.abs(speed) / 94) ** 2),
    lateralG: 0,
    longitudinalG: 0,
    slipAngle: 0,
    drive: 1,
    braking: false,
    offroad: false,
    raceStarted: true,
    elapsed: 5,
    dt: 1 / 60,
    ...overrides,
  };
}

test("wind bands brighten with speed and porpoising gates in around 200 km/h (55 m/s)", () => {
  const aero = new AeroState(false);
  const slow = { ...aero.update(makeAeroInput({ speed: 25 })) };
  const fast = { ...aero.update(makeAeroInput({ speed: 90 })) };

  expect(fast.windLowGain).toBeGreaterThan(slow.windLowGain);
  expect(fast.windMidGain).toBeGreaterThan(slow.windMidGain);
  expect(fast.windHighGain).toBeGreaterThan(slow.windHighGain);
  // High hiss ramps steeper than low band (timbre brightens with speed).
  expect(fast.windHighGain / Math.max(1e-6, slow.windHighGain)).toBeGreaterThan(
    fast.windLowGain / Math.max(1e-6, slow.windLowGain),
  );

  expect(slow.porpoiseDepth).toBe(0);
  expect(fast.porpoiseDepth).toBeGreaterThan(0.3);

  const reduced = new AeroState(true);
  const fastReduced = reduced.update(makeAeroInput({ speed: 90 }));
  expect(fastReduced.porpoiseDepth).toBeCloseTo(fast.porpoiseDepth * 0.5, 4);
});

test("DRS cues enforce 56.5 / 53.5 m/s hysteresis, cooldown, and offroad chatter suppression", () => {
  const aero = new AeroState(false);

  // Hovering at 55 m/s does not trigger DRS arming.
  expect(aero.update(makeAeroInput({ speed: 55, elapsed: 1 })).drsEdge).toBeNull();
  expect(aero.frame.drsArmed).toBe(false);

  // Crossing 56.5 m/s arms once.
  expect(aero.update(makeAeroInput({ speed: DRS_ARM_SPEED_MPS + 0.1, elapsed: 2 })).drsEdge).toBe("armed");
  expect(aero.frame.drsArmed).toBe(true);

  // Dipping to 54.5 m/s stays armed (hysteresis prevents chatter).
  expect(aero.update(makeAeroInput({ speed: 54.5, elapsed: 2.5 })).drsEdge).toBeNull();
  expect(aero.frame.drsArmed).toBe(true);

  // Offroad excursion disarms silently without firing a disarm chatter cue.
  expect(aero.update(makeAeroInput({ speed: 60, offroad: true, elapsed: 3.0 })).drsEdge).toBeNull();
  expect(aero.frame.drsArmed).toBe(false);

  // Returning to track re-arms cleanly once cooldown passes.
  expect(aero.update(makeAeroInput({ speed: 60, offroad: false, elapsed: 3.5 })).drsEdge).toBe("armed");

  // Dropping below 53.5 m/s on track fires a clean disarm cue.
  expect(aero.update(makeAeroInput({ speed: DRS_DISARM_SPEED_MPS - 0.5, elapsed: 4.2 })).drsEdge).toBe("disarmed");
  expect(aero.frame.drsArmed).toBe(false);
});

test("ERS harvest fires under braking at speed and stereo pans remain bounded", () => {
  const aero = new AeroState(false);
  const braking = aero.update(
    makeAeroInput({ speed: 75, braking: true, drive: 0, longitudinalG: -4.2, lateralG: 3.8, slipAngle: 0.12 }),
  );
  expect(braking.ersHarvestGain).toBeGreaterThan(0.005);
  expect(braking.ersDeployGain).toBe(0);
  expect(braking.panL).toBeGreaterThanOrEqual(-1);
  expect(braking.panL).toBeLessThanOrEqual(1);
  expect(braking.panR).toBeGreaterThanOrEqual(-1);
  expect(braking.panR).toBeLessThanOrEqual(1);
  expect(braking.panR).toBeGreaterThan(braking.panL);
});
