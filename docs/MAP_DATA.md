# Offline map (Paxtachi district, with Ziyovuddin)

The address form shows a street map taken from ONE file, `apps/customer-miniapp/public/map/paxtachi.pmtiles` (committed to git, 4.6 MB).
The same file is served at `/app/map/paxtachi.pmtiles` (Telegram Mini App, read in small pieces with HTTP Range) and is packed into the APK
(read once from the local assets, so it opens without internet). The map data is OpenStreetMap, so "© OpenStreetMap contributors" must stay
visible on the map (the map shows it in its corner).

Current file: Protomaps basemap build `20261109` (schema 4.15.2), cut with `pmtiles` 1.31.2, bounding box `65.14,39.69,65.85,40.19`,
max zoom 15, 5389 tiles. Libraries: `maplibre-gl` 6.17.0, `pmtiles` 4.5.0, `@protomaps/basemaps` 5.7.2 (exact versions in `apps/customer-miniapp/package.json`).

## Remake the file (new map data, or another area)

1. Download the `pmtiles` command-line tool from https://github.com/protomaps/go-pmtiles/releases (Windows x86_64 zip) and check its SHA-256 against the release page.
2. Pick the newest daily build from https://build-metadata.protomaps.dev/builds.json (a key like `20261109.pmtiles`).
3. Cut the area (Paxtachi district bounding box from OpenStreetMap, plus a margin):

```
pmtiles extract https://build.protomaps.com/YYYYMMDD.pmtiles apps/customer-miniapp/public/map/paxtachi.pmtiles --bbox=65.14,39.69,65.85,40.19 --maxzoom=15
pmtiles show apps/customer-miniapp/public/map/paxtachi.pmtiles
```

The bounding box must match `MAP_BOUNDS` in `apps/customer-miniapp/src/lib/mapConfig.ts` (the map cannot be dragged outside it). A new file changes
the APK size and the Mini App download: rebuild and release both. Keep the `@protomaps/basemaps` major version in step with the schema of the build.

## How it works / gotchas found while building it

- `MapPicker.tsx` is the only file that imports the map libraries, and it is loaded on demand (own 307 KB gzip chunk; the first screen did not grow).
- maplibre-gl 6 starts its tile decoder from a separate file. It is imported with `?url` and given to `setWorkerUrl`, so it ships as an asset of the app
  (same origin; the server CSP allows `worker-src 'self' blob:`).
- maplibre's own CSS sets `.maplibregl-map { position: relative }`; `.map-box .map-canvas` in `styles.css` is written to win over it. Without it the map has height 0 and never loads.
- The map draws roads, buildings and land only: no text labels (that needs font files). Place names come from our own landmarks layer (stage 3, below).
- If the file is missing, WebGL fails or the map does not load in 15 seconds, the form falls back to the text address and the old "add location" button.

## Landmarks (stage 3): named places on top of the map

- Table `Landmark` (migration `20261117000100_landmarks`, additive; **not applied to production yet**). Orders never reference it, so deleting a place cannot hurt an order.
- The administrator adds places in DS Admin: **Boshqaruv → Joylar**. Standing at the spot: "📍 Hozirgi joyim" (phone GPS, warns when accuracy is worse than ~40 m); or paste
  coordinates copied from Google/Yandex Maps ("40.0304, 65.6672"; the order latitude, longitude is checked, a swapped pair is refused). The server also refuses points outside
  the map area (`AREA` in `src/modules/landmarks/geo.ts`), a same-name place within 150 m, and more than 1000 places. Every change is written to `AdminAuditEvent`.
- Customers: the Mini App/APK address map shows the active places as small labelled markers; the 3 nearest (within 800 m) are chips under the map; tapping one moves the pin there.
- Taxi: the nearest active place within 700 m is added under the delivery address ("Mo‘ljal: Markaziy bozor (~120 m)") in the Telegram taxi message and in the taxi app's request view,
  so installed taxi apps need no update.
- The list is cached on the server for 30 s and the cache is cleared on every change.

### Desktop Satellite Studio & bulk import

For faster initial population from a computer (instead of adding places one by one on a phone):

1. Start the local satellite editor (no database needed while marking; saves directly to `data/paxtachi-landmarks.json` by default):
   ```
   npm run landmarks:studio
   ```
   Open `http://127.0.0.1:4190`, click on Esri satellite imagery (or hybrid/OSM layers) to drop pins, type names (`Enter` to save), drag markers to adjust, or import/export JSON & CSV.
   Studio also includes a **700 m qamrov** (`Alt+C`) coverage circle toggle to spot unmapped neighborhoods, an **OSM joylar** (`Alt+O`) OpenStreetMap reference overlay with 1-click add (cached locally via `/api/osm-pois`), and 20 landmark kinds (`KINDS` in `src/modules/landmarks/geo.ts`, including `VILLAGE`, `RESIDENTIAL`, `JUNCTION`, `FACTORY`, `AUTO_SERVICE`, `SPORT`, `PARK`).
2. Export existing landmarks from a database into the studio file (optional):
   ```
   npm run landmarks:import -- --export data/paxtachi-landmarks.json
   ```
3. Preview what will be imported (dry-run; skips same-name places within 150 m):
   ```
   npm run landmarks:import -- data/paxtachi-landmarks.json
   ```
4. Apply to the database (creates `Landmark` rows + `AdminAuditEvent`):
   ```
   npm run landmarks:import -- data/paxtachi-landmarks.json --apply
   ```
   On production (after `npm run build` and copying the JSON file):
   `docker exec ds-prod-backend-1 node dist/src/tools/import-landmarks.js /path/to/paxtachi-landmarks.json --apply`

## Checks done on 2026-11-09 (desktop Chrome, headless)

- The map loads (`state ready`), draws roads, the pin stays in the centre, dragging picks a place (`lat 40.030565, lng 65.667848`) and shows "Joy belgilandi".
- `curl`-style Range reads answer 206 with `Content-Range` (tested in `src/tests/miniapp.db.test.ts`); Mini App unit tests, root `tsc`, `test:taxi`, `test:miniapp:db`, `test:taxi:db` pass.
- Android web bundle (`vite build --mode android`) contains the map file and the worker.

## Not checked yet

- A real phone: the APK itself (Capacitor serving the local `.pmtiles` and the `.mjs` worker, `fetch` with CapacitorHttp enabled), the Telegram Mini App on a phone, speed on a weak phone.
- At zoom 17 in the middle of Ziyovuddin OpenStreetMap shows only a few roads and no buildings: the town is thinly mapped. That is why stage 3 adds our own landmarks layer.
- Stage 3: the "Joylar" screen of DS Admin has been compiled and its coordinate parser unit-tested, but never run on a phone (GPS permission dialog, accuracy, the dialog layout).
  The migration is applied only to the local test database. Real taxi operators have not seen the new "Mo‘ljal" line.
- `npm run test:qa:ui` has 12 failing checks (basket button, orders list) that fail identically without these changes.
