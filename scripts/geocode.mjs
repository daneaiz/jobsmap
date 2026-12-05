// Geocodes every company and other site with the OneMap Search API.
//
//   npm run geocode            only rows not yet geocoded
//   npm run geocode -- --all   redo every row
//
// Needs ONEMAP_EMAIL and ONEMAP_PASSWORD (or ONEMAP_TOKEN) in .env.local.
// Writes the new coordinates into data/companies.json and data/sites.json,
// and a report to data/geocode-report.csv to review before committing.
// Copy the new Lat/Lng back into the Sheet so the next `npm run data`
// starts from them (the import keeps OneMap coordinates anyway while
// the address is unchanged).

import { readFileSync, writeFileSync } from "node:fs";
import { search } from "../lib/onemap.js";

const ALL = process.argv.includes("--all");
const FAR_M = 300; // flag moves larger than this for review
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function metres(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

const norm = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Picks the best OneMap result for a row, or null. */
async function locate(row) {
  if (row.postcode) {
    const results = await search(row.postcode);
    const exact = results.filter((r) => r.postcode === row.postcode);
    if (exact.length) {
      // Several buildings can share a postcode: prefer the one whose name matches.
      const named = row.building && exact.find((r) => norm(r.building).includes(norm(row.building).slice(0, 8)));
      return { hit: named ?? exact[0], how: "postcode" };
    }
  }
  // No postcode: try the building name, then the street address. Always flagged for review.
  for (const q of [row.building, row.address.split(",")[0]]) {
    if (!q) continue;
    const results = await search(q);
    if (results.length) return { hit: results[0], how: "name (review)" };
    await sleep(250);
  }
  return null;
}

const files = [
  { path: "data/companies.json", label: (r) => r.name },
  { path: "data/sites.json", label: (r) => `${r.companyId} / ${r.name}` },
];

const report = [["Row", "How", "Old lat", "Old lng", "New lat", "New lng", "Moved (m)", "OneMap address", "Flag"]];
let done = 0, failed = 0, flagged = 0;

for (const f of files) {
  const rows = JSON.parse(readFileSync(f.path, "utf8"));
  for (const row of rows) {
    if (row.coords === "onemap" && !ALL) continue;
    if (!row.postcode && !row.address) continue;
    try {
      const found = await locate(row);
      if (!found) {
        failed++;
        report.push([f.label(row), "not found", row.lat, row.lng, "", "", "", "", "NOT FOUND"]);
        console.log(`✗ ${f.label(row)}: not found`);
      } else {
        const { hit, how } = found;
        const moved = row.lat != null ? metres(row, hit) : "";
        const flag = how !== "postcode" || (moved !== "" && moved > FAR_M) ? "REVIEW" : "";
        if (flag) flagged++;
        report.push([f.label(row), how, row.lat, row.lng, hit.lat, hit.lng, moved, hit.address, flag]);
        row.lat = Number(hit.lat.toFixed(6));
        row.lng = Number(hit.lng.toFixed(6));
        row.coords = "onemap";
        done++;
        console.log(`${flag ? "!" : "✓"} ${f.label(row)} → ${hit.address}${moved !== "" ? ` (${moved} m)` : ""}`);
      }
    } catch (err) {
      failed++;
      console.log(`✗ ${f.label(row)}: ${err.message}`);
      if (/getToken|Set ONEMAP/.test(err.message)) process.exit(1);
    }
    await sleep(250); // OneMap allows 250 calls a minute
  }
  writeFileSync(f.path, JSON.stringify(rows, null, 2) + "\n");
}

const csv = report.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
writeFileSync("data/geocode-report.csv", csv + "\n");
console.log(`\n${done} geocoded, ${flagged} to review, ${failed} failed. Report: data/geocode-report.csv`);
