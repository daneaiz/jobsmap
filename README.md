# JobsMap

A map of Singapore's most sought-after local and foreign employers: where they are, the nearest MRT, and a link to their careers page.

Next.js (App Router) + Leaflet, on the OneMap basemap. Company data lives in the JobsMap Sheet and is exported to JSON in this repo.

## Run it

```bash
npm install
cp .env.example .env.local   # add your OneMap email and password
npm run dev                  # http://localhost:3000
```

The map tiles need no login. The OneMap account is only used on the server, for:

- **Distance from**: visitors type a postcode or address, `/api/onemap/search` looks it up, and the list sorts by distance.
- **Geocoding**: `npm run geocode` (below).

OneMap tokens last 3 days, so the server signs in with `ONEMAP_EMAIL` / `ONEMAP_PASSWORD` and renews the token itself. Never put these in a `NEXT_PUBLIC_` variable.

## Deploy (Vercel)

1. Import this repo in Vercel (framework: Next.js, no other settings).
2. In Project → Settings → Environment Variables add `ONEMAP_EMAIL` and `ONEMAP_PASSWORD`.
3. Deploy. Every push to `main` redeploys.

## Updating the data

The Sheet is the source of truth.

1. In the Sheet, download the **Companies** and **Other sites** tabs as CSV.
2. Save them as `data/source/companies.csv` and `data/source/other-sites.csv`.
3. `npm run data` rebuilds `data/companies.json` and `data/sites.json`. It stops on duplicates, unknown companies in Other sites, or companies without coordinates.
4. `npm run geocode` geocodes any row not yet placed with OneMap and writes `data/geocode-report.csv`. Check rows flagged `REVIEW` (no postcode, or moved more than 300 m), then copy the new Lat/Lng into the Sheet.
5. Commit and push.

Rows already geocoded keep their OneMap coordinates on the next import as long as their address and postcode haven't changed.

## Layout

```
app/page.tsx                    page (static)
app/api/onemap/search/route.ts  server proxy for OneMap search
components/JobsMap.tsx          filters, list, detail panel / bottom sheet
components/MapView.tsx          Leaflet map, clustering, OneMap tiles
lib/onemap.js                   token handling + search (server only)
scripts/build-data.mjs          Sheet CSV → JSON
scripts/geocode.mjs             OneMap geocoding
data/                           companies.json, sites.json, source/
```

## Notes

- Logos come from Google's favicon service, with a monogram fallback. Swap in official brand assets if you get permission.
- OneMap attribution is required on the map and is included.
- Addresses marked "Check" in the Sheet show a "To confirm" pill.
