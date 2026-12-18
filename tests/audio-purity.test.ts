import { expect, test } from "bun:test";

const PURE_AUDIO_FILES = [
  "src/audio/params.ts",
  "src/audio/Drivetrain.ts",
  "src/audio/events.ts",
  "src/audio/lifecycle.ts",
  "src/audio/surfaces.ts",
  "src/audio/aero.ts",
  "src/audio/ambience.ts",
];

const FORBIDDEN = [/\bdocument\b/, /\bwindow\b/, /\bAudioContext\b/, /\blocalStorage\b/, /\bsessionStorage\b/];

test("pure audio core modules stay free of DOM and Web Audio globals", async () => {
  for (const path of PURE_AUDIO_FILES) {
    const content = await Bun.file(path).text();
    for (const pattern of FORBIDDEN) {
      expect(pattern.test(content)).toBe(false);
    }
  }
});
