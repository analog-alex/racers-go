import { expect, test } from "bun:test";
import { AudioLifecycle } from "../src/audio/lifecycle";

test("AudioLifecycle transitions cleanly through race, pause, tab hide, hush, detach, and dispose", () => {
  const life = new AudioLifecycle();
  expect(life.current).toBe("idle");
  expect(life.isAudible).toBe(false);

  // Pause while idle is a safe no-op.
  life.setPaused(true);
  expect(life.current).toBe("idle");

  life.attach();
  expect(life.current).toBe("running");
  expect(life.isAudible).toBe(true);

  life.setPaused(true);
  expect(life.current).toBe("paused");
  expect(life.isAudible).toBe(false);

  life.setPaused(false);
  expect(life.current).toBe("running");
  expect(life.isAudible).toBe(true);

  life.setHidden(true);
  expect(life.isAudible).toBe(false);
  life.setHidden(false);
  expect(life.isAudible).toBe(true);

  life.hush();
  expect(life.current).toBe("hushed");
  expect(life.isAudible).toBe(false);

  // Pause while hushed does not resurrect running audio.
  life.setPaused(false);
  expect(life.current).toBe("hushed");

  life.detach();
  expect(life.current).toBe("idle");

  life.dispose();
  expect(life.current).toBe("disposed");
  life.attach();
  expect(life.current).toBe("disposed");
});
