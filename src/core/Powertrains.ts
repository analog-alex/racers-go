import type { CarId } from "./Cars";

export interface PowertrainSpec {
  readonly idleRpm: number;
  readonly redlineRpm: number;
  readonly finalDrive: number;
  readonly gearRatios: readonly [number, number, number, number, number, number, number, number];
  readonly upshiftFraction: number;
  readonly downshiftFraction: number;
  readonly brakingDownshiftMultiplier: number;
  readonly shiftDwellSec: number;
  readonly cutDurationSec: number;
  readonly blipDurationSec: number;
  readonly hasTurbo: boolean;
  readonly peakTorque: number;
}

const V6_GEAR_RATIOS = [8.0, 6.38, 5.08, 4.05, 3.23, 2.57, 2.05, 1.64] as const;
const V12_GEAR_RATIOS = [8.88, 7.15, 5.76, 4.64, 3.74, 3.01, 2.42, 1.95] as const;
const V10_GEAR_RATIOS = [8.55, 6.86, 5.5, 4.42, 3.55, 2.85, 2.29, 1.84] as const;

export const POWERTRAINS: Record<CarId, PowertrainSpec> = {
  "formula": {
    peakTorque: 364,
    idleRpm: 4000,
    redlineRpm: 15000,
    finalDrive: 3.6,
    gearRatios: V6_GEAR_RATIOS,
    upshiftFraction: 0.96,
    downshiftFraction: 0.52,
    brakingDownshiftMultiplier: 1.11,
    shiftDwellSec: 0.11,
    cutDurationSec: 0.06,
    blipDurationSec: 0.11,
    hasTurbo: true,
  },
  "retro-force": {
    peakTorque: 298,
    idleRpm: 3400,
    redlineRpm: 18000,
    finalDrive: 3.7,
    gearRatios: V12_GEAR_RATIOS,
    upshiftFraction: 0.96,
    downshiftFraction: 0.52,
    brakingDownshiftMultiplier: 1.12,
    shiftDwellSec: 0.095,
    cutDurationSec: 0.092,
    blipDurationSec: 0.14,
    hasTurbo: false,
  },
  "rosso-corsa": {
    peakTorque: 316,
    idleRpm: 3800,
    redlineRpm: 17200,
    finalDrive: 3.68,
    gearRatios: V10_GEAR_RATIOS,
    upshiftFraction: 0.96,
    downshiftFraction: 0.53,
    brakingDownshiftMultiplier: 1.12,
    shiftDwellSec: 0.095,
    cutDurationSec: 0.072,
    blipDurationSec: 0.125,
    hasTurbo: false,
  },
  "silver-arc": {
    peakTorque: 361,
    idleRpm: 4000,
    redlineRpm: 15200,
    finalDrive: 3.63,
    gearRatios: V6_GEAR_RATIOS,
    upshiftFraction: 0.96,
    downshiftFraction: 0.52,
    brakingDownshiftMultiplier: 1.11,
    shiftDwellSec: 0.105,
    cutDurationSec: 0.056,
    blipDurationSec: 0.105,
    hasTurbo: true,
  },
  "blue-shift": {
    peakTorque: 357,
    idleRpm: 4100,
    redlineRpm: 15500,
    finalDrive: 3.66,
    gearRatios: V6_GEAR_RATIOS,
    upshiftFraction: 0.96,
    downshiftFraction: 0.52,
    brakingDownshiftMultiplier: 1.11,
    shiftDwellSec: 0.105,
    cutDurationSec: 0.058,
    blipDurationSec: 0.11,
    hasTurbo: true,
  },
};
