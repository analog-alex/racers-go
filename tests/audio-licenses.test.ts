import { expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

interface ManifestAsset {
  file: string;
  license: string;
  sources: { title: string; url: string; license: string; originalSha256: string }[];
}

interface AudioManifest {
  maxTotalBytes: number;
  allowedLicenses: string[];
  assets: ManifestAsset[];
}

const AUDIO_DIR = "src/assets/audio";

test("every bundled audio asset is covered by manifest.json with an allowed CC0/PD license and within size budget", async () => {
  const manifest = (await Bun.file(join(AUDIO_DIR, "manifest.json")).json()) as AudioManifest;
  const allowed = new Set(manifest.allowedLicenses);
  expect(allowed.has("CC0-1.0")).toBe(true);
  expect(allowed.has("PD")).toBe(true);

  const audioFiles = readdirSync(AUDIO_DIR).filter((name) => /\.(opus|m4a|ogg|mp3|wav)$/i.test(name)).sort();
  const manifestFiles = manifest.assets.map((asset) => asset.file).sort();
  expect(audioFiles).toEqual(manifestFiles);

  let totalBytes = 0;
  for (const asset of manifest.assets) {
    expect(allowed.has(asset.license)).toBe(true);
    expect(asset.sources.length).toBeGreaterThan(0);
    for (const source of asset.sources) {
      expect(allowed.has(source.license)).toBe(true);
      expect(source.url.startsWith("https://")).toBe(true);
      expect(source.originalSha256).toMatch(/^[0-9a-f]{64}$/);
    }
    totalBytes += statSync(join(AUDIO_DIR, asset.file)).size;
  }

  expect(totalBytes).toBeLessThanOrEqual(manifest.maxTotalBytes);
});
