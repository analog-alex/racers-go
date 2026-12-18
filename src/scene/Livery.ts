import type { CarId } from "../core/Cars";

// Colours for the painted graphics and driver kit added to the GLB models.
interface Livery {
  initials: string;
  team: string;
  stripe: string;
  helmet: string;
  wingText: string;
  accent: number;
  suit: number;
  glove?: { fabric: number; panels: number };
}

export const liveries: Record<CarId, Livery> = {
  formula: {
    initials: "RF", team: "#033440", stripe: "#efb968", helmet: "#e9372e", wingText: "#003c48",
    accent: 0x00848c, suit: 0x153844,
  },
  "retro-force": {
    initials: "EM", team: "#151725", stripe: "#ffbf00", helmet: "#ffb800", wingText: "#ffcc09",
    accent: 0xffc000, suit: 0x212433, glove: { fabric: 0x303447, panels: 0x616678 },
  },
  "rosso-corsa": {
    initials: "RC", team: "#e50919", stripe: "#ffda12", helmet: "#ffda12", wingText: "#ffed70",
    accent: 0xffda12, suit: 0xab091b, glove: { fabric: 0xd51021, panels: 0x520e1b },
  },
  "silver-arc": {
    initials: "SA", team: "#626971", stripe: "#17edc6", helmet: "#17edc6", wingText: "#10161c",
    accent: 0x17edc6, suit: 0x363b41, glove: { fabric: 0x868c92, panels: 0x30363c },
  },
  "blue-shift": {
    initials: "BS", team: "#102962", stripe: "#cbebff", helmet: "#185bff", wingText: "#cbebff",
    accent: 0x185bff, suit: 0x0b1e47, glove: { fabric: 0x143578, panels: 0x091635 },
  },
};
