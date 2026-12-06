// MRT lines, with LTA's official line colours.
export const LINES = [
  { code: "NS", name: "North-South Line", color: "#d42e12" },
  { code: "EW", name: "East-West Line", color: "#009645" },
  { code: "NE", name: "North East Line", color: "#9900aa" },
  { code: "CC", name: "Circle Line", color: "#fa9e0d" },
  { code: "DT", name: "Downtown Line", color: "#005ec4" },
  { code: "TE", name: "Thomson-East Coast Line", color: "#9d5b25" },
] as const;

export type LineCode = (typeof LINES)[number]["code"];

// Branches count as their main line: CG (Changi Airport) is East-West, CE (Marina Bay) is Circle.
const ALIAS: Record<string, LineCode> = { CG: "EW", CE: "CC" };

/** Station codes in an MRT label, e.g. "Paya Lebar (EW8/CC9)" → ["EW8", "CC9"]. */
export const stationCodes = (mrt: string) => [...mrt.matchAll(/\b(NS|EW|CG|NE|CC|CE|DT|TE)\d+\b/g)].map((m) => m[0]);

/** Lines serving the station in an MRT label. */
export function linesOf(mrt: string): LineCode[] {
  const out = new Set<LineCode>();
  for (const code of stationCodes(mrt)) {
    const prefix = code.replace(/\d+$/, "");
    out.add(ALIAS[prefix] ?? (prefix as LineCode));
  }
  return [...out];
}

/** Colour for a station code or line code ("CC9", "CC", "CG1"). */
export function lineColor(code: string) {
  const prefix = code.replace(/\d+$/, "");
  const line = ALIAS[prefix] ?? prefix;
  return LINES.find((l) => l.code === line)?.color ?? "#5b6661";
}

/** Station name without its codes: "Paya Lebar (EW8/CC9)" → "Paya Lebar". */
export const stationName = (mrt: string) => mrt.replace(/\s*\([^)]*\)/, "");
