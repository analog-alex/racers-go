import { clamp } from "./params";

const STORAGE_KEY = "racers-go:audio:v1";

export interface AudioSettings {
  readonly v: 1;
  muted: boolean;
  master: number;
  engine: number;
  sfx: number;
  ui: number;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  v: 1,
  muted: false,
  master: 0.6,
  engine: 0.72,
  sfx: 0.75,
  ui: 0.35,
};

function sanitize(raw: unknown): AudioSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_AUDIO_SETTINGS };
  const record = raw as Record<string, unknown>;
  const num = (key: keyof AudioSettings, fallback: number): number => {
    const val = record[key];
    return typeof val === "number" && Number.isFinite(val) ? clamp(val, 0, 1) : fallback;
  };
  return {
    v: 1,
    muted: typeof record.muted === "boolean" ? record.muted : DEFAULT_AUDIO_SETTINGS.muted,
    master: num("master", DEFAULT_AUDIO_SETTINGS.master),
    engine: num("engine", DEFAULT_AUDIO_SETTINGS.engine),
    sfx: num("sfx", DEFAULT_AUDIO_SETTINGS.sfx),
    ui: num("ui", DEFAULT_AUDIO_SETTINGS.ui),
  };
}

export function loadAudioSettings(): AudioSettings {
  for (const store of [safeLocalStorage(), safeSessionStorage()]) {
    if (!store) continue;
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (raw) return sanitize(JSON.parse(raw));
    } catch {
      // Ignore corrupt or inaccessible storage.
    }
  }
  return { ...DEFAULT_AUDIO_SETTINGS };
}

export function saveAudioSettings(settings: AudioSettings): void {
  const payload = JSON.stringify(settings);
  for (const store of [safeLocalStorage(), safeSessionStorage()]) {
    if (!store) continue;
    try {
      store.setItem(STORAGE_KEY, payload);
    } catch {
      // Safari private browsing or quota errors must never break gameplay.
    }
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function safeSessionStorage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}
