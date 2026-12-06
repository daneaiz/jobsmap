import { NextResponse } from "next/server";
import { route, type Commute } from "@/lib/onemap";

// Weekday-morning public transport times from one point to up to 25 others.
//   GET /api/onemap/commute?from=1.3233,103.8896&to=1.2824,103.8525;1.2776,103.8481
// Returns { results: (Commute | null)[] } in the same order as `to`.

const MAX_TO = 25;
const PARALLEL = 5;
const inSingapore = (p: { lat: number; lng: number }) => p.lat > 1.1 && p.lat < 1.5 && p.lng > 103.5 && p.lng < 104.2;
const parse = (s: string) => {
  const [lat, lng] = s.split(",").map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

// Small per-server cache: the same trip is asked for again as people filter and reopen employers.
const cache = new Map<string, Commute | null>();
const key = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  [a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(4)).join(",");

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const from = parse(params.get("from") ?? "");
  const to = (params.get("to") ?? "").split(";").filter(Boolean).map(parse);
  if (!from || !inSingapore(from) || to.length === 0 || to.length > MAX_TO || to.some((p) => !p || !inSingapore(p))) {
    return NextResponse.json({ error: `Give one 'from' point and 1 to ${MAX_TO} 'to' points in Singapore.` }, { status: 400 });
  }
  const points = to as { lat: number; lng: number }[];
  const results: (Commute | null)[] = new Array(points.length).fill(null);
  let failed = 0;
  let next = 0;
  async function worker() {
    while (next < points.length) {
      const i = next++;
      const k = key(from!, points[i]);
      if (cache.has(k)) {
        results[i] = cache.get(k)!;
        continue;
      }
      try {
        results[i] = await route(from!, points[i]);
        if (cache.size > 5000) cache.clear();
        cache.set(k, results[i]);
      } catch (err) {
        failed++;
        console.error(err);
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (failed === points.length) {
    return NextResponse.json({ error: "Commute times are unavailable right now." }, { status: 502 });
  }
  return NextResponse.json(
    { results },
    { headers: { "Cache-Control": failed ? "no-store" : "public, s-maxage=43200, stale-while-revalidate=86400" } },
  );
}
