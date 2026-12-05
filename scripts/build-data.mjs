// Turns the JobsMap Sheet into data/companies.json and data/sites.json.
//
// Usage:
//   1. In the Sheet, download each tab as CSV and save them as
//      data/source/companies.csv and data/source/other-sites.csv
//      (a .json array of rows in the same column order works too).
//   2. npm run data
//
// Coordinates already geocoded with OneMap are kept as long as the
// address and postcode haven't changed, so you don't need to re-geocode
// after every edit. Run `npm run geocode` to fill in the rest.

import { existsSync, readFileSync, writeFileSync } from "node:fs";

const SRC = "data/source";
const OUT_COMPANIES = "data/companies.json";
const OUT_SITES = "data/sites.json";

// Column order in the Sheet.
const COMPANY_COLS = ["name", "category", "origin", "area", "building", "address", "postcode", "lat", "lng", "mrt", "staff", "careersUrl", "websiteUrl", "logoUrl", "rankings", "addressStatus", "notes"];
const SITE_COLS = ["company", "name", "type", "address", "postcode", "lat", "lng", "area", "mrt", "addressStatus", "notes"];

// Older rows use slightly different area names.
const AREA_ALIASES = { "Central (Kallang)": "Central (Bukit Merah & Kallang)", "North (Ang Mo Kio)": "North (Woodlands & Ang Mo Kio)" };

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function load(base) {
  if (existsSync(`${SRC}/${base}.csv`)) return parseCsv(readFileSync(`${SRC}/${base}.csv`, "utf8")).slice(1); // drop header
  if (existsSync(`${SRC}/${base}.json`)) return JSON.parse(readFileSync(`${SRC}/${base}.json`, "utf8"));
  throw new Error(`Missing ${SRC}/${base}.csv`);
}

const str = (v) => (v == null ? "" : String(v).trim());
const num = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const postcode = (v) => str(v).replace(/^'/, "").replace(/\D/g, "").padStart(6, "0").replace(/^0{6}$/, "");
const slug = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// "Public sector" (ministries and statutory boards) also accepts "Public" or "Government".
const originOf = (v) => (v === "Local" ? "Local" : /^(public|government)/i.test(v) ? "Public" : "Foreign");
const toObj = (cols, row) => Object.fromEntries(cols.map((c, i) => [c, row[i]]));
const previous = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []);
const sameAddress = (a, b) => a && a.address === b.address && a.postcode === b.postcode;

const prevCompanies = new Map(previous(OUT_COMPANIES).map((c) => [c.id, c]));
const prevSites = new Map(previous(OUT_SITES).map((s) => [s.id, s]));

// Google's favicon service has no icon for some bare domains; these domains (or full icon URLs) return a real logo.
const LOGO_DOMAINS = {
  "rockwell-automation": "www.rockwellautomation.com",
  dyson: "www.dyson.com.sg",
  "mckinsey-and-company": "www.mckinsey.com",
  exxonmobil: "www.exxonmobil.com",
  gic: "www.gic.com.sg",
  "resorts-world-sentosa-genting": "www.rwsentosa.com",
  "wilmar-international": "www.wilmar-international.com",
  "monetary-authority-of-singapore-mas": "www.mas.gov.sg",
  "pub-singapore-s-national-water-agency": "www.pub.gov.sg",
  // Google has no icon for these; DuckDuckGo's icon service does.
  "enterprise-singapore": "https://icons.duckduckgo.com/ip3/enterprisesg.gov.sg.ico",
  "iseas-yusof-ishak-institute": "https://icons.duckduckgo.com/ip3/iseas.edu.sg.ico",
};
const logoFor = (id, websiteUrl) => {
  const domain = LOGO_DOMAINS[id] ?? (websiteUrl ? new URL(websiteUrl).hostname.replace(/^www\./, "") : "");
  if (domain.startsWith("https://")) return domain;
  return domain ? `https://www.google.com/s2/favicons?sz=128&domain=${domain}` : "";
};

const companies = load("companies").map((row) => {
  const r = toObj(COMPANY_COLS, row);
  const c = {
    id: slug(str(r.name)),
    name: str(r.name),
    category: str(r.category),
    origin: originOf(str(r.origin)),
    area: AREA_ALIASES[str(r.area)] ?? str(r.area),
    building: str(r.building),
    address: str(r.address),
    postcode: postcode(r.postcode),
    lat: num(r.lat),
    lng: num(r.lng),
    coords: "estimate",
    mrt: str(r.mrt),
    staff: str(r.staff),
    careersUrl: str(r.careersUrl),
    websiteUrl: str(r.websiteUrl),
    logoUrl: str(r.logoUrl) || logoFor(slug(str(r.name)), str(r.websiteUrl)),
    rankings: str(r.rankings),
    addressStatus: str(r.addressStatus) === "Verified" ? "Verified" : "Check",
    notes: str(r.notes),
  };
  const prev = prevCompanies.get(c.id);
  if (prev?.coords === "onemap" && sameAddress(prev, c)) Object.assign(c, { lat: prev.lat, lng: prev.lng, coords: "onemap" });
  return c;
});

const byName = new Map(companies.map((c) => [c.name, c]));
const siteIds = new Set();
const sites = load("other-sites").map((row) => {
  const r = toObj(SITE_COLS, row);
  const company = byName.get(str(r.company));
  if (!company) throw new Error(`Other sites: no company called "${str(r.company)}"`);
  let id = `${company.id}--${slug(str(r.name))}`;
  while (siteIds.has(id)) id += "-2";
  siteIds.add(id);
  const s = {
    id,
    companyId: company.id,
    name: str(r.name),
    type: str(r.type),
    address: str(r.address),
    postcode: postcode(r.postcode),
    lat: num(r.lat),
    lng: num(r.lng),
    coords: "estimate",
    area: AREA_ALIASES[str(r.area)] ?? str(r.area),
    mrt: str(r.mrt),
    addressStatus: str(r.addressStatus) === "Verified" ? "Verified" : "Check",
    notes: str(r.notes),
  };
  const prev = prevSites.get(s.id);
  if (prev?.coords === "onemap" && sameAddress(prev, s)) Object.assign(s, { lat: prev.lat, lng: prev.lng, coords: "onemap" });
  return s;
});

const missing = companies.filter((c) => c.lat == null || c.lng == null);
if (missing.length) throw new Error(`Companies without coordinates: ${missing.map((c) => c.name).join(", ")}`);
const dupes = companies.map((c) => c.id).filter((id, i, a) => a.indexOf(id) !== i);
if (dupes.length) throw new Error(`Duplicate company names: ${dupes.join(", ")}`);

writeFileSync(OUT_COMPANIES, JSON.stringify(companies, null, 2) + "\n");
writeFileSync(OUT_SITES, JSON.stringify(sites, null, 2) + "\n");
const geo = (list) => list.filter((x) => x.coords === "onemap").length;
console.log(`${companies.length} companies (${geo(companies)} geocoded), ${sites.length} other sites (${geo(sites)} geocoded)`);
