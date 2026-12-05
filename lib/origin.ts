import type { Origin } from "./types";

/** CSS class for pins and badges: L = local, F = foreign, G = public sector. */
export const originClass = (o: Origin) => (o === "Local" ? "L" : o === "Public" ? "G" : "F");

export const originLabel = (o: Origin) => (o === "Public" ? "Public sector" : o);
