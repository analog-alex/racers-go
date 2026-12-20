import type { CarId } from "../core/Cars";

// Colours for the painted graphics and driver kit added to the GLB models.
interface Livery {
  teamName: string;
  // Material names for the sidepod, rear wing and nose prints in the car GLB.
  sponsors: readonly [string, string, string];
  initials: string;
  team: string;
  stripe: string;
  helmet: string;
  accent: number;
  suit: number;
  glove?: { fabric: number; panels: number };
}

export const liveries: Record<CarId, Livery> = {
  formula: {
    teamName: "Crownwell", sponsors: ["Mavero", "KLYT", "Orsail"],
    initials: "RF", team: "#033440", stripe: "#efb968", helmet: "#e9372e",
    accent: 0x00848c, suit: 0x153844,
  },
  "retro-force": {
    teamName: "Hartmere", sponsors: ["BRAMWICK", "OXREN", "Lunivo"],
    initials: "EM", team: "#151725", stripe: "#ffbf00", helmet: "#ffb800",
    accent: 0xffc000, suit: 0x212433, glove: { fabric: 0x303447, panels: 0x616678 },
  },
  "rosso-corsa": {
    teamName: "Scuderia Vespardi", sponsors: ["VANTELLI", "OCTARO", "Zivola"],
    initials: "RC", team: "#e50919", stripe: "#ffda12", helmet: "#ffda12",
    accent: 0xffda12, suit: 0xab091b, glove: { fabric: 0xd51021, panels: 0x520e1b },
  },
  "silver-arc": {
    teamName: "Eisenhardt", sponsors: ["VECTRAIL", "TQX", "nuvvi"],
    initials: "SA", team: "#626971", stripe: "#17edc6", helmet: "#17edc6",
    accent: 0x17edc6, suit: 0x363b41, glove: { fabric: 0x868c92, panels: 0x30363c },
  },
  "blue-shift": {
    teamName: "Voltfox Racing", sponsors: ["FIZZIQ", "bitloft", "KOVX"],
    initials: "BS", team: "#102962", stripe: "#cbebff", helmet: "#185bff",
    accent: 0x185bff, suit: 0x0b1e47, glove: { fabric: 0x143578, panels: 0x091635 },
  },
};
