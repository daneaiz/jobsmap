// OneMap API client. Server-only: used by the API route and the geocode script.
// Docs: https://www.onemap.gov.sg/apidocs/

const BASE = "https://www.onemap.gov.sg/api";
const RENEW_MARGIN_MS = 30 * 60 * 1000; // renew 30 min before expiry

/** @type {{ token: string, expiresAt: number } | null} */
let cached = null;

/** Returns a valid access token, fetching a new one when needed. */
export async function getToken() {
  if (cached && cached.expiresAt - Date.now() > RENEW_MARGIN_MS) return cached.token;

  const email = process.env.ONEMAP_EMAIL;
  const password = process.env.ONEMAP_PASSWORD;
  if (email && password) {
    const res = await fetch(`${BASE}/auth/post/getToken`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`OneMap getToken failed (${res.status})`);
    const json = await res.json();
    if (!json.access_token) throw new Error("OneMap getToken returned no token");
    cached = { token: json.access_token, expiresAt: Number(json.expiry_timestamp) * 1000 };
    return cached.token;
  }
  if (process.env.ONEMAP_TOKEN) return process.env.ONEMAP_TOKEN;
  throw new Error("Set ONEMAP_EMAIL and ONEMAP_PASSWORD (or ONEMAP_TOKEN) in your environment");
}

/**
 * Search addresses, postcodes and building names.
 * @param {string} query
 * @returns {Promise<Array<{ building: string, address: string, postcode: string, lat: number, lng: number }>>}
 */
export async function search(query) {
  const token = await getToken();
  const url = new URL(`${BASE}/common/elastic/search`);
  url.search = new URLSearchParams({
    searchVal: query,
    returnGeom: "Y",
    getAddrDetails: "Y",
    pageNum: "1",
  }).toString();
  const res = await fetch(url, { headers: { Authorization: token } });
  if (res.status === 401 || res.status === 403) cached = null; // force a fresh token next time
  if (!res.ok) throw new Error(`OneMap search failed (${res.status})`);
  const json = await res.json();
  return (json.results ?? []).map((r) => ({
    building: r.BUILDING === "NIL" ? "" : r.BUILDING,
    address: r.ADDRESS,
    postcode: r.POSTAL === "NIL" ? "" : r.POSTAL,
    lat: Number(r.LATITUDE),
    lng: Number(r.LONGITUDE),
  }));
}

/** Next weekday (Mon–Fri) at 08:30 Singapore time, as OneMap's MM-DD-YYYY and HH:MM:SS. */
function morningCommute() {
  const sg = new Date(Date.now() + 8 * 3600 * 1000); // shift to SGT, read with UTC getters
  do sg.setUTCDate(sg.getUTCDate() + 1);
  while (sg.getUTCDay() === 0 || sg.getUTCDay() === 6);
  const p = (n) => String(n).padStart(2, "0");
  return { date: `${p(sg.getUTCMonth() + 1)}-${p(sg.getUTCDate())}-${sg.getUTCFullYear()}`, time: "08:30:00" };
}

/**
 * Public transport route for a weekday morning commute.
 * @param {{ lat: number, lng: number }} from
 * @param {{ lat: number, lng: number }} to
 * @returns {Promise<import("./onemap").Commute | null>}
 */
export async function route(from, to) {
  const token = await getToken();
  const { date, time } = morningCommute();
  const url = new URL(`${BASE}/public/routingsvc/route`);
  url.search = new URLSearchParams({
    start: `${from.lat},${from.lng}`,
    end: `${to.lat},${to.lng}`,
    routeType: "pt",
    date,
    time,
    mode: "TRANSIT",
    maxWalkDistance: "1000",
    numItineraries: "1",
  }).toString();
  const res = await fetch(url, { headers: { Authorization: token } });
  if (res.status === 401 || res.status === 403) cached = null;
  if (!res.ok) throw new Error(`OneMap route failed (${res.status})`);
  const it = (await res.json()).plan?.itineraries?.[0];
  if (!it) return null;
  const modes = new Set(["WALK", "BUS", "SUBWAY", "TRAM"]);
  // "MACPHERSON MRT STATION" → "MacPherson"; bus stop names are kept as given, in title case.
  const place = (p) => ({
    name: titleCase(String(p?.name ?? "").replace(/\s+(MRT|LRT)\s+STATION$/i, "")),
    code: p?.stopCode && /^[A-Z]{2}\d+$/.test(p.stopCode) ? p.stopCode : "",
  });
  return {
    minutes: Math.max(1, Math.round(it.duration / 60)),
    walkMinutes: Math.round(it.walkTime / 60),
    transfers: it.transfers ?? 0,
    legs: it.legs.map((l) => ({
      mode: modes.has(l.mode) ? l.mode : "OTHER",
      route: l.route ?? "",
      minutes: Math.max(1, Math.round(l.duration / 60)),
      ...(l.mode === "WALK" ? {} : { from: place(l.from), to: place(l.to), stops: (l.intermediateStops?.length ?? 0) + 1 }),
    })),
  };
}

const KEEP = new Set(["MRT", "LRT", "NUS", "SMU", "ITE", "CBD", "HDB", "PLQ", "MBFC", "OUE", "SGH", "NTU"]);
function titleCase(s) {
  return s
    .toLowerCase()
    .split(/(\s+|-|\/|\()/)
    .map((w) => (KEEP.has(w.toUpperCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join("")
    .replace(/\bMacpherson\b/, "MacPherson");
}
