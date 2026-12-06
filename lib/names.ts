import type { Company } from "./types";

// Public-sector names carry their abbreviation in brackets, e.g.
// "Accounting and Corporate Regulatory Authority (ACRA)". The list shows the
// abbreviation in bold with the full name underneath.
const ABBR = /^(.*?)\s*\(([^()]+)\)$/;
const SPECIAL: Record<string, string> = { "PUB, Singapore's National Water Agency": "PUB" };

export function shortName(c: Company): string | null {
  if (c.origin !== "Public") return null;
  return SPECIAL[c.name] ?? c.name.match(ABBR)?.[2] ?? null;
}

/** Full name without the bracketed abbreviation. */
export function longName(c: Company): string {
  return shortName(c) && !SPECIAL[c.name] ? c.name.replace(ABBR, "$1") : c.name;
}

const SMALL = new Set(["of", "and", "for", "the"]);
export const initials = (name: string) =>
  name.replace(/\(.*?\)/g, "").split(/[\s/&.,-]+/).filter((w) => w && !SMALL.has(w.toLowerCase())).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

/** Text inside a pin or logo fallback: a short abbreviation (MAS, ACRA) if there is one, otherwise initials. */
export function pinLabel(c: Company): string {
  const s = shortName(c);
  return s && /^[A-Za-z]{2,4}$/.test(s) ? s.toUpperCase() : initials(c.name);
}

/** Short badge naming the first ranking, e.g. "LinkedIn #4" or "ST Best #2". */
export function rankBadge(rankings: string): string {
  const [first, ...rest] = rankings.split(";").map((r) => r.trim()).filter(Boolean);
  if (!first) return "";
  const label = first
    .replace(/\(.*?\)/g, "")
    .replace(/ST Best Employers/i, "ST Best")
    .replace(/\s+20\d\d\b/, "")
    .trim();
  return rest.length ? `${label} +${rest.length}` : label;
}
