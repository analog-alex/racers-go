import { clamp, lerp, smoothstep } from "./params";

export const DRS_ARM_SPEED_MPS = 56.5;
export const DRS_DISARM_SPEED_MPS = 53.5;
export const DRS_COOLDOWN_SEC = 0.3;

export type DrsEdge = "armed" | "disarmed" | null;

export interface AeroInput {
  speed: number;
  topSpeed: number;
  aeroLoad: number;
  lateralG: number;
  longitudinalG: number;
  slipAngle: number;
  drive: number;
  braking: boolean;
  offroad: boolean;
  raceStarted: boolean;
  elapsed: number;
  dt: number;
}

export interface AeroFrame {
  eased: number;
  windLowGain: number;
  windMidGain: number;
  windHighGain: number;
  buffetGain: number;
  venturiHz: number;
  venturiGain: number;
  porpoiseRateHz: number;
  porpoiseDepth: number;
  panL: number;
  panR: number;
  ersHarvestGain: number;
  ersHarvestHz: number;
  ersDeployGain: number;
  ersDeployHz: number;
  drsArmed: boolean;
  drsEdge: DrsEdge;
}

function dbToLin(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Pure aerodynamic wind, floor resonance, porpoising, stereo width, DRS
 * hysteresis, and ERS harvest/deploy telemetry computer.
 */
export class AeroState {
  readonly frame: AeroFrame = {
    eased: 0,
    windLowGain: 0,
    windMidGain: 0,
    windHighGain: 0,
    buffetGain: 0,
    venturiHz: 150,
    venturiGain: 0,
    porpoiseRateHz: 2.1,
    porpoiseDepth: 0,
    panL: 0,
    panR: 0,
    ersHarvestGain: 0,
    ersHarvestHz: 320,
    ersDeployGain: 0,
    ersDeployHz: 1800,
    drsArmed: false,
    drsEdge: null,
  };

  private drsArmed = false;
  private lastDrsCueAt = -10;
  private prevAeroLoad = 0;

  constructor(private readonly reducedMotion = false) {}

  reset(): void {
    this.drsArmed = false;
    this.lastDrsCueAt = -10;
    this.prevAeroLoad = 0;
  }

  update(input: AeroInput): AeroFrame {
    const dt = clamp(input.dt, 0.0005, 0.05);
    const v = Math.abs(Number.isFinite(input.speed) ? input.speed : 0);
    const top = Math.max(1, input.topSpeed);
    const r = clamp(v / top, 0, 1);
    const aeroLoad = clamp(input.aeroLoad, 0, 1);

    // Mirrors high-speed visual ramp curves in SpeedEffect / SpeedLines.
    const onset = Math.max(16, top * 0.22);
    const ramp = Math.max(1, top * 0.95 - onset);
    const intensity = clamp((v - onset) / ramp, 0, 1);
    const eased = intensity * intensity;
    const activeScale = smoothstep(v, 8, 22);

    // 3-band wind: rising exponent on higher bands brightens timbre with speed.
    const trim = dbToLin(-4);
    const windLowGain = activeScale * trim * dbToLin(lerp(-34, -14, Math.pow(eased, 0.85)));
    const windMidGain = activeScale * trim * dbToLin(lerp(-38, -13, eased));
    const windHighGain = activeScale * trim * dbToLin(lerp(-52, -16, Math.pow(eased, 1.35)));

    // Aerodynamic buffeting grows with aeroLoad, cornering G, slip, and rapid aero onset.
    const lat = clamp(input.lateralG / 5.2, -1, 1);
    const slip = clamp(input.slipAngle / 0.32, -1, 1);
    const absLat = Math.abs(lat);
    const absSlip = Math.abs(slip);
    const aeroDerivative = Math.max(0, (aeroLoad - this.prevAeroLoad) / dt);
    this.prevAeroLoad = aeroLoad;
    const transientBoost = aeroDerivative > 0.15 ? 1.25 : 1.0;
    const motionScale = this.reducedMotion ? 0.5 : 1.0;
    const buffetDrive = clamp(
      aeroLoad * aeroLoad * (0.35 + 0.65 * absLat) * (1 + 0.8 * absSlip) * transientBoost,
      0,
      1,
    );
    const buffetGain = activeScale * motionScale * dbToLin(lerp(-42, -26, buffetDrive));

    // Floor venturi airflow + 200 km/h (55 m/s) porpoising envelope.
    const venturiHz = 150 + 260 * aeroLoad;
    const venturiGain = activeScale * dbToLin(lerp(-58, -30, aeroLoad * aeroLoad));
    const porpoiseGate = smoothstep(v, 52, 58);
    const porpoiseRateHz = 2.1 + 1.1 * aeroLoad;
    const porpoiseDepth = 0.5 * aeroLoad * porpoiseGate * motionScale;

    // Stereo width & cornering pan (slip collapses width toward the sliding side).
    const pan = clamp(0.55 * lat + 0.25 * slip, -1, 1) * 0.85;
    let width = 0.12 + 0.45 * absLat;
    if (absSlip > 0.5) {
      width *= 1 - 0.6 * absSlip;
    }
    const panL = clamp(pan - width, -1, 1);
    const panR = clamp(pan + width, -1, 1);

    // DRS armed/disarmed hysteresis with offroad disarm-chatter suppression.
    let drsEdge: DrsEdge = null;
    if (input.raceStarted) {
      const canCue = input.elapsed - this.lastDrsCueAt >= DRS_COOLDOWN_SEC;
      if (!this.drsArmed) {
        if (!input.offroad && v >= DRS_ARM_SPEED_MPS) {
          this.drsArmed = true;
          if (canCue) {
            drsEdge = "armed";
            this.lastDrsCueAt = input.elapsed;
          }
        }
      } else if (input.offroad) {
        // Silently disarm on grass excursions to avoid chatter when returning.
        this.drsArmed = false;
      } else if (v <= DRS_DISARM_SPEED_MPS) {
        this.drsArmed = false;
        if (canCue) {
          drsEdge = "disarmed";
          this.lastDrsCueAt = input.elapsed;
        }
      }
    } else {
      this.drsArmed = false;
    }

    // ERS regenerative braking harvest + high-speed-fading electric deploy.
    const brakeUtil = clamp(-input.longitudinalG / 5.2, 0, 1);
    const harvestActive = input.raceStarted && input.braking && v > 20;
    const ersHarvestGain = harvestActive ? dbToLin(lerp(-58, -34, brakeUtil)) : 0;
    const ersHarvestHz = 320 + 1500 * r;

    const deployDrive = input.raceStarted ? clamp(input.drive, 0, 1) : 0;
    const deployLevel = deployDrive * (1 - 0.75 * aeroLoad) * smoothstep(v, 5, 25);
    const ersDeployGain = deployLevel > 0.01 ? dbToLin(-38) * deployLevel : 0;
    const ersDeployHz = 1800 + 2600 * r;

    const f = this.frame;
    f.eased = eased;
    f.windLowGain = windLowGain;
    f.windMidGain = windMidGain;
    f.windHighGain = windHighGain;
    f.buffetGain = buffetGain;
    f.venturiHz = venturiHz;
    f.venturiGain = venturiGain;
    f.porpoiseRateHz = porpoiseRateHz;
    f.porpoiseDepth = porpoiseDepth;
    f.panL = panL;
    f.panR = panR;
    f.ersHarvestGain = ersHarvestGain;
    f.ersHarvestHz = ersHarvestHz;
    f.ersDeployGain = ersDeployGain;
    f.ersDeployHz = ersDeployHz;
    f.drsArmed = this.drsArmed;
    f.drsEdge = drsEdge;
    return f;
  }
}
