import { displayGear } from "../core/Cars";
import { AID_KEYS, type AidKey, type AidLevel } from "../core/DrivingAids";
import type { Stage } from "../scene/Stage";

const required = <T extends Element>(selector: string): T => {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing interface element: ${selector}`);
  return node;
};

const formatTime = (seconds: number): string => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${remainder.toFixed(3).padStart(6, "0")}`;
};

export interface HUDTelemetry {
  speed: number;
  elapsed: number;
  progress: number;
  offroad: boolean;
  checkpoint: number;
  turn: number;
  drs?: "OFF" | "ARMED" | "OPEN";
  absActive: boolean;
  tractionActive: boolean;
  stabilityActive: boolean;
  gearLabel?: string;
  revRatio?: number;
}

export class HUD {
  private readonly root = required<HTMLElement>("#hud");
  private readonly speed = required<HTMLElement>("#speed");
  private readonly gear = required<HTMLElement>("#gear");
  private readonly surface = required<HTMLElement>("#surface");
  private readonly time = required<HTMLElement>("#time");
  private readonly best = required<HTMLElement>("#best");
  private readonly progress = required<HTMLElement>("#progress");
  private readonly progressLabel = required<HTMLElement>("#progress-label");
  private readonly checkpoint = required<HTMLElement>("#checkpoint");
  private readonly surfaceLabel = required<HTMLElement>("#surface-label");
  private readonly revFill = required<HTMLElement>("#rev-fill");
  private readonly revLights = Array.from(document.querySelectorAll<HTMLElement>(".rev-light"));
  private readonly countdown = required<HTMLElement>("#countdown");
  private readonly cornerCall = required<HTMLElement>("#corner-call");
  private readonly cornerArrow = this.cornerCall.querySelector<HTMLElement>("span");
  private readonly cornerValue = this.cornerCall.querySelector<HTMLElement>("b");
  private readonly cornerSpeed = this.cornerCall.querySelector<HTMLElement>("small");
  private readonly minimap = required<HTMLCanvasElement>("#minimap");
  private readonly drsStatus = required<HTMLElement>("#drs-status");
  private readonly absStatus = required<HTMLElement>("#abs-status");
  private readonly tractionStatus = required<HTMLElement>("#traction-status");
  private readonly stabilityStatus = required<HTMLElement>("#stability-status");
  private readonly ersFill = required<HTMLElement>("#ers-fill");
  private readonly sector = required<HTMLElement>("#sector");
  private visible = false;
  private lastSpeed = "";
  private lastGear = "";
  private lastSurface = "";
  private lastSurfaceDanger = false;
  private lastTime = "";
  private lastProgress = "";
  private lastCheckpoint = "";
  private lastRevWidth = "";
  private lastRevMask = -1;
  private lastCornerArrow = "";
  private lastCornerValue = "";
  private lastCornerSpeed = "";
  private lastDrs = "";
  private lastErsWidth = "";
  private lastSector = "";
  private lastCountdown = "";
  private lastMinimapTick = -1;

  constructor(
    private readonly stage: Stage,
    private readonly onSector?: (sector: string) => void,
  ) {
    this.root.dataset.circuit = stage.id;
    this.root.setAttribute("aria-label", "Formula telemetry");
    required<HTMLElement>("#stage-code").textContent = stage.definition.code;
    required<HTMLElement>("#stage-name").textContent = stage.definition.region.toUpperCase();
    required<HTMLElement>("#route-distance").textContent = stage.definition.distance;
    this.progressLabel.textContent = "Lap";
    this.surfaceLabel.textContent = "Tyres";
    required<HTMLElement>("#surface").textContent = "SOFT";
    this.surface.classList.remove("danger");
    this.drsStatus.classList.remove("armed", "open");
    this.drsStatus.textContent = "OFF";
    this.absStatus.hidden = this.tractionStatus.hidden = this.stabilityStatus.hidden = true;
    this.setCountdown("");
    const stored = Number(localStorage.getItem(`${stage.id}-best`));
    this.best.textContent = stored > 0 ? formatTime(stored) : "--:--.---";
    this.stage.drawMinimap(this.minimap, 0);
  }

  show(): void {
    if (this.visible) return;
    this.visible = true;
    this.root.classList.remove("hidden");
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.add("hidden");
  }

  update(data: HUDTelemetry): void {
    if (this.absStatus.hidden !== !data.absActive) this.absStatus.hidden = !data.absActive;
    if (this.tractionStatus.hidden !== !data.tractionActive) this.tractionStatus.hidden = !data.tractionActive;
    if (this.stabilityStatus.hidden !== !data.stabilityActive) this.stabilityStatus.hidden = !data.stabilityActive;
    const kmh = Math.round(Math.abs(data.speed) * 3.6);
    const absolute = Math.abs(data.speed);
    const speedText = String(kmh);
    if (speedText !== this.lastSpeed) {
      this.lastSpeed = speedText;
      this.speed.textContent = speedText;
    }
    const gearText = data.gearLabel ?? displayGear(data.speed);
    if (gearText !== this.lastGear) {
      this.lastGear = gearText;
      this.gear.textContent = gearText;
    }
    const surfaceText = data.offroad ? "GRASS" : "SOFT";
    if (surfaceText !== this.lastSurface) {
      this.lastSurface = surfaceText;
      this.surface.textContent = surfaceText;
    }
    if (data.offroad !== this.lastSurfaceDanger) {
      this.lastSurfaceDanger = data.offroad;
      this.surface.classList.toggle("danger", data.offroad);
    }
    const timeText = formatTime(data.elapsed);
    if (timeText !== this.lastTime) {
      this.lastTime = timeText;
      this.time.textContent = timeText;
    }
    if (this.lastProgress !== "01 / 01") {
      this.lastProgress = "01 / 01";
      this.progress.textContent = this.lastProgress;
    }
    const checkpointText = data.progress > 0.985 ? "PIT / FINISH" : `SPLIT ${Math.min(5, data.checkpoint + 1)}/5`;
    if (checkpointText !== this.lastCheckpoint) {
      this.lastCheckpoint = checkpointText;
      this.checkpoint.textContent = checkpointText;
    }
    const revRatio = data.revRatio !== undefined ? Math.max(0, Math.min(1, data.revRatio)) : Math.min(1, absolute / 92);
    const revWidth = `${Math.min(100, 10 + revRatio * 90)}%`;
    if (revWidth !== this.lastRevWidth) {
      this.lastRevWidth = revWidth;
      this.revFill.style.width = revWidth;
    }
    let revMask = 0;
    for (let index = 0; index < this.revLights.length; index += 1) {
      const lightRatio = (index + 1) / this.revLights.length;
      if (revRatio >= lightRatio - 0.04) revMask |= 1 << index;
    }
    if (revMask !== this.lastRevMask) {
      this.lastRevMask = revMask;
      for (let index = 0; index < this.revLights.length; index += 1) {
        const light = this.revLights[index];
        const active = (revMask & (1 << index)) !== 0;
        const lightRatio = (index + 1) / this.revLights.length;
        light.classList.toggle("active", active);
        light.classList.toggle("hot", active && lightRatio > 0.72);
        light.classList.toggle("limit", active && lightRatio > 0.92);
      }
    }
    const absTurn = Math.abs(data.turn);
    const flat = absTurn < 0.08;
    const severity = Math.max(1, Math.min(6, 7 - Math.ceil(absTurn * 6.5)));
    const arrow = flat ? "▲" : data.turn > 0 ? "↱" : "↰";
    const cornerValue = flat ? "FLAT" : String(severity);
    const cornerSpeed = String(flat ? 310 : Math.max(70, Math.round(305 - absTurn * 240)));
    if (arrow !== this.lastCornerArrow) {
      this.lastCornerArrow = arrow;
      if (this.cornerArrow) this.cornerArrow.textContent = arrow;
    }
    if (cornerValue !== this.lastCornerValue) {
      this.lastCornerValue = cornerValue;
      if (this.cornerValue) this.cornerValue.textContent = cornerValue;
    }
    if (cornerSpeed !== this.lastCornerSpeed) {
      this.lastCornerSpeed = cornerSpeed;
      if (this.cornerSpeed) this.cornerSpeed.textContent = cornerSpeed;
    }
    const drsText = data.drs ?? "OFF";
    if (drsText !== this.lastDrs) {
      this.lastDrs = drsText;
      this.drsStatus.textContent = drsText;
      this.drsStatus.classList.toggle("armed", drsText === "ARMED");
      this.drsStatus.classList.toggle("open", drsText === "OPEN");
    }
    const ersWidth = `${Math.min(100, Math.max(24, 100 - data.progress * 22 + (absolute < 35 ? 8 : 0)))}%`;
    if (ersWidth !== this.lastErsWidth) {
      this.lastErsWidth = ersWidth;
      this.ersFill.style.width = ersWidth;
    }
    const sectorText = data.progress < 0.333 ? "S1" : data.progress < 0.666 ? "S2" : "S3";
    if (sectorText !== this.lastSector) {
      if (this.lastSector !== "") this.onSector?.(sectorText);
      this.lastSector = sectorText;
      this.sector.textContent = sectorText;
    }
    const minimapTick = Math.floor(data.elapsed * 30);
    if (minimapTick !== this.lastMinimapTick) {
      this.lastMinimapTick = minimapTick;
      this.stage.drawMinimap(this.minimap, data.progress);
    }
  }

  setCountdown(text: string): void {
    if (text === this.lastCountdown) return;
    this.lastCountdown = text;
    this.countdown.textContent = text;
    this.countdown.classList.toggle("active", text.length > 0);
  }

  finish(seconds: number, levels: Set<AidLevel>[]): { isBest: boolean; best: number; delta: number | null } {
    const previous = Number(localStorage.getItem(`${this.stage.id}-best`));
    const isBest = !previous || seconds < previous;
    const best = isBest ? seconds : previous;
    const labels: Record<AidKey, string> = {
      abs: "ABS", tractionControl: "TC", corneringBrake: "Corner brake", stabilityControl: "ESC", steeringAssist: "Steering",
    };
    const aidsKey = `${this.stage.id}-best-aids`;
    const absKey = `${this.stage.id}-best-abs`;
    const summary = AID_KEYS.map((key, i) => `${labels[key]} ${[...levels[i]].join("/")}`).join(" · ");
    if (isBest) {
      localStorage.setItem(`${this.stage.id}-best`, String(seconds));
      localStorage.setItem(aidsKey, summary);
      localStorage.setItem(absKey, [...levels[AID_KEYS.indexOf("abs")]].join(" / "));
    }
    const legacy = localStorage.getItem(absKey);
    const bestAids = localStorage.getItem(aidsKey) ?? (legacy ? `ABS ${legacy}` : "unrecorded");
    required<HTMLElement>("#lap-aids").textContent = bestAids === summary
      ? `Lap & best · ${summary}` : `Lap · ${summary}\nBest · ${bestAids}`;
    const bestText = formatTime(best);
    if (this.best.textContent !== bestText) this.best.textContent = bestText;
    return { isBest, best, delta: previous > 0 ? seconds - previous : null };
  }

  static formatTime = formatTime;
}
