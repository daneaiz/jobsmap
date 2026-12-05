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
