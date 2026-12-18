export type CarId = "formula" | "retro-force" | "rosso-corsa" | "silver-arc" | "blue-shift";

export interface CarDefinition {
  id: CarId;
  code: string;
  name: string;
  modelPath: string;
  category: string;
  tagline: string;
  description: string;
  topSpeed: string;
  handling: string;
}

export const CARS: Record<CarId, CarDefinition> = {
  formula: {
    id: "formula",
    code: "CAR 01",
    name: "Retro Force",
    modelPath: "./models/formula-car.glb",
    category: "Modern single-seater",
    tagline: "Clean air. Clean lines. Pure speed.",
    description: "A precise, lightweight F1 machine built for fast direction changes and tidy exits.",
    topSpeed: "310 KM/H",
    handling: "PRECISION",
  },
  "retro-force": {
    id: "retro-force",
    code: "CAR 02",
    name: "E-Modern",
    modelPath: "./models/retro-force.glb",
    category: "Retro-modern grand prix",
    tagline: "60s soul. Modern edge.",
    description: "A black-and-yellow love letter to classic Grand Prix cars with today's F1 attitude.",
    topSpeed: "302 KM/H",
    handling: "BALANCED",
  },
  "rosso-corsa": {
    id: "rosso-corsa",
    code: "CAR 03",
    name: "Rosso Corsa",
    modelPath: "./models/rosso-corsa.glb",
    category: "Italian grand prix",
    tagline: "Scarlet bodywork. A flash of yellow.",
    description: "An Italian-inspired single-seater with swept sidepods and a low engine fin.",
    topSpeed: "310 KM/H",
    handling: "PRECISION",
  },
  "silver-arc": {
    id: "silver-arc",
    code: "CAR 04",
    name: "Silver Arc",
    modelPath: "./models/silver-arc.glb",
    category: "Modern single-seater",
    tagline: "Satin gray with a mint pinstripe.",
    description: "A metallic gray single-seater with a tall fin, carbon detailing and mint trim.",
    topSpeed: "310 KM/H",
    handling: "PRECISION",
  },
  "blue-shift": {
    id: "blue-shift",
    code: "CAR 05",
    name: "Blue Shift",
    modelPath: "./models/blue-shift.glb",
    category: "Modern single-seater",
    tagline: "Midnight blue with a cobalt sweep.",
    description: "A dark blue single-seater with cobalt side stripes, icy trim and silver wheels.",
    topSpeed: "310 KM/H",
    handling: "PRECISION",
  },
};

export const getCar = (id: string | null): CarDefinition =>
  Object.values(CARS).find((car) => car.id === id) ?? CARS.formula;

export function displayGear(speed: number): string {
  if (speed < -0.5) return "R";
  if (speed < 1) return "N";
  return String(Math.min(8, Math.ceil(speed / 12)));
}
