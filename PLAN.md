# Cota — build plan

Status: **approved 18 Dec 2026; Milestone 1 built the same day** (see section 10 for progress and what changed while building). Written after reading `COTA_PROMPT.md`, the whole `cota-seed/` folder, the two prototypes and the DMH mirror that feeds the seed.

How to read this: section 1 is what I checked and what it changes. Sections 2–4 are the architecture, the data model and the flood engine. Section 5 is the milestone order with what "done" means for each. Section 6 lists every decision I made where the brief left room. Section 7 is the questions only you can answer. Everything else is reference.

---

## 1. What I verified in the seed

- **The prompt and the copy in the seed are the same** except the seed's copy names the event file (`es/events.json`) and lists the "peak-day only" floods as 1905, 1919, 1931 and 1988. The seed is right: 1966 is not in the event list; 1919 and 1988 are. I follow the seed's list.
- **Readings.** `stations_daily.csv` holds 31 stations from 24 Feb 2023 to 18 Dec 2026 (1,394 days, interpolated up to 4-day gaps). `hist_windows.csv` holds 12,960 readings for 12 gauges across seven past flood seasons, but coverage is uneven: Humaitá and Ladário only in 2019, Isla Margarita from 2016, Alberdi from 1992. That decides how each replay is built (section 4.4).
- **Model outputs** reproduce the regression numbers in the brief: median crest 9.144 m (8.757–9.734) on 9 Jan 2027, 65.3 % above 9.01 m, back below 7.5 m on 8 Apr 2027. A re-run on this Mac reproduces the seed exactly (section 8).
- **Fits.** 11 gauges are carried from Asunción (Puerto Antequera is fitted but dropped downstream). Rosario and Itá Enramada hit new records on 18 Dec 2026; Itá Enramada and Humaitá have short records (the map must not colour them red).
- **Flood layers.** 20 one-degree GeoTIFFs, 50 MB, three bands as documented. `make_tiles_all.py` already samples source cells directly (the fix for the 1° holes) and builds z7–z12 by lower-median downsampling. The z12 tile is 30 m ≈ 1 pixel at Asunción's latitude, so past z12 the engine interpolates.
- **DMH source.** The seed's readings come from `github.com/zezzi01/monitor-rio`, which scrapes `meteorologia.gov.py/nivel-rio/indexconvencional.php` hourly from GitHub Actions and stores per-station history JSON. The DMH page answers normally today. The mirror has no licence file and a single owner, so Cota must scrape the DMH itself and treat the mirror as a fallback, not the other way round.
- **The live map artifact** needs your claude.ai sign-in; the browser pane here is signed out, so I read `flood_map.html` and the Spanish page instead (the Spanish page runs locally from the seed data). The map's colouring maths (`buildColors`, `lut`, the zoomed-in interpolation in `paint`) is small and portable: about 60 lines.
- **Tooling on this Mac.** Node 26, Python 3.10 with numpy and pandas, `gh` and `git`. Missing: rasterio, scipy, scikit-image, the Supabase CLI, Expo/EAS. Milestone 1 installs what it needs in a Python venv and the repo, not globally.
- **Accounts.** Your Supabase org already has two projects (IDPA Paraguay, Nmine). A third project is the clean choice but is normally beyond the free tier (question 1).

---

## 2. Architecture

Suggested stack accepted, with these specifics.

### 2.1 Repository layout (one monorepo)

```
cota/
  apps/app/            Expo (SDK 54, Expo Router, TypeScript): iOS, Android, web
  packages/engine/     flood engine: pure TS, no React. LUT, colours, interpolation, tap-a-spot maths. Tested against the prototype.
  packages/data/       typed clients for Supabase and the static JSON on R2, offline cache
  packages/i18n/       es / gn / en strings; gn strings carry a "reviewed" flag
  pipeline/            Python package (ported from cota-seed/pipeline): models, DMH fetch, inputs, scoring, alerts
  tiles/               terrain and flood tile builders (ported from cota-seed/terrain/scripts), run offline, output PMTiles
  supabase/            migrations, seed scripts, edge functions, RLS policies
  routing/             Valhalla config, Docker compose, flood-exclusion exporter
  cota-seed/           the seed, unchanged, as the reference the tests compare against
  PLAN.md  README.md  LICENSE
```

### 2.2 App

- **Expo SDK 58** (what `create-expo-app` ships in Dec 2026; React Native 0.88, React 19.3, New Architecture always on, which MapLibre React Native v11 requires). Expo Router for file-based screens, TypeScript strict. I had written SDK 54 from memory; the template corrected me, and the compatibility of MapLibre React Native with SDK 58 is checked at the start of Milestone 3, not assumed.
- **Map component** `<CotaMap>` with two implementations behind one props interface: MapLibre GL JS v5 on web, `@maplibre/maplibre-react-native` v11 on native. Both read the same style JSON.
- **Flood layer on native:** MapLibre Native exposes no custom GPU layer through React Native, so the per-frame colouring the prototype does cannot be ported one-to-one. Plan: Milestone 3 ships the Map screen on native inside a WebView running the exact web map (same bundle, same engine, one codebase), while the rest of the app is native. At the end of Milestone 3 I measure WebView vs a native alternative (an `expo-gl` offscreen render fed to a MapLibre image source, or pre-coloured tiles for a small set of key dates) on a real iPhone and a cheap Android, and we decide then. This is the one architectural point I am least sure of, and I would rather measure than guess.
- **Offline:** on web a service worker caches the app shell, the last forecast, the last 6 months of readings and the tiles viewed; on native `expo-file-system` holds the same JSON and MapLibre Native's offline packs hold the tiles for saved places. The forecast JSON carries its run date so stale data is always labelled stale.
- **State:** TanStack Query for fetch and cache; Zustand for timeline state (day, scenario, band, mode). No Redux.
- **Charts:** a small SVG chart component of our own (as the prototype does) so it works on web and native alike and stays light.

### 2.3 Data flow and hosting

```
DMH pages ──► pipeline (GitHub Actions, daily + 3×/day in flood season)
                 │  readings, run log      ┌──► Supabase Postgres (readings, forecasts, runs, events, reports…)
                 │  forecast JSON ─────────┼──► Cloudflare R2  (/runs/<date>/map_forecast.json, /latest.json)
                 │  alerts ────────────────┴──► Expo push
tiles/ (manual, rare) ─► PMTiles ─► R2 (basemap, hillshade, contours, flood data, past-flood outlines)
app (Cloudflare Pages / stores) ◄── R2 static JSON + PMTiles (fast path) and Supabase (reports, places, realtime)
routing/ Valhalla on a small VPS ◄── per-day flood polygons from the pipeline + live reports from Postgres
```

- **Fast path is static.** Everything a viewer needs on first open (latest forecast, 6-month readings, gauges, events) is one or two JSON files on R2 behind Cloudflare's CDN. Supabase is read only for live things (reports, shelters) and written only by the pipeline and by report submission. This keeps the map usable when Supabase is slow or paused, and keeps the free tier's egress small.
- **Staging and production:** two Supabase projects are too expensive; instead one project with two schemas is wrong for RLS. Decision: one Supabase project for production; staging = Supabase CLI local stack (Docker) plus a `staging` Cloudflare Pages deployment and an R2 `staging/` prefix. Production writes happen only from the main branch's scheduled workflow.
- **Secrets** live in GitHub Actions secrets and Cloudflare, never in the repo. The app ships only the anon key.

### 2.4 Basemap

- Vector basemap from **Protomaps** daily planet builds, extracted to a Paraguay-river bounding box (about −59.1 to −56.8 lon, −27.7 to −19.9 lat, plus a margin for Asunción's metro area) with `pmtiles extract`. One file of roughly 150–300 MB on R2, served with range requests. Styled from the Protomaps "light" basemap with our colours, Spanish labels (`name:es` then `name`), and the typographic ranks from `places.json` merged in so label priority matches the prototype.
- **Terrain look from `topo_tiles.py`:** hill shading comes from a terrain-RGB (Terrarium) raster PMTiles built from FABDEM, rendered as a MapLibre `hillshade` layer (GPU, both platforms); hypsometric tint from the same source via `raster-color`; **contours** precomputed with GDAL into vector PMTiles at 2/5/10/20 m intervals by zoom (vector contours work on native, the web-only `maplibre-contour` does not). Water polygons and roads come from the Protomaps data (OSM), so one source feeds the basemap and the routing.
- Sentinel-2 imagery stays as an optional "Satélite" toggle fetched on demand from Planetary Computer, never cached offline.
- Attribution: OpenStreetMap/Overture (ODbL), Protomaps, FABDEM (CC BY-NC-SA), Copernicus, JRC, DMH, ESA.

### 2.5 Backend (Supabase)

Postgres 17 with PostGIS, RLS on every table, anon read on public tables, writes through edge functions or the pipeline's service key. Realtime on `reports`. Storage bucket `report-photos` (private; public URLs only after moderation). Edge functions: `submit-report`, `vote-report`, `register-place` (saves a place + push token), `admin-moderate`. Rate limits per device key in Postgres (token bucket table), plus Cloudflare rate limiting in front.

### 2.6 Routing

**Valhalla**, self-hosted in Docker on a small VPS, OSM Paraguay extract from Geofabrik refreshed weekly. Why Valhalla over GraphHopper:

- Valhalla routes on tiled graphs with dynamic costing and no contraction-hierarchy precomputation, so `exclude_polygons` and per-request costing changes work at full speed without rebuilding anything. GraphHopper's speed-ups (CH/LM) are prepared per profile; custom models with large or frequently changing areas either fall back to slow flexible mode or hit the server-side size limit on custom-model areas.
- Valhalla has pedestrian, bicycle, motorcycle, auto and bus costings out of the box and returns turn-by-turn manoeuvres in Spanish.
- Valhalla's `exclude_polygons` has configurable service limits (`service_limits.*.max_exclude_polygons_length`); we raise them and keep polygons small by sending only the flooded polygons within the route's bounding box plus a margin.

Flood exclusions are built daily by the pipeline: the flood extent for today (and for the chosen forecast date, Typical outcome) is polygonised, simplified, intersected with the road network, and stored as `flooded_segments` (PostGIS) and as a compact GeoJSON on R2. Live reports with enough confidence add their own small polygons. "Bus" in v1 means Valhalla's bus costing on roads; real bus lines need a GTFS feed for Asunción, which I will look for in Milestone 7.

### 2.7 Pipeline

A Python package with `pyproject.toml`, pinned numpy/pandas, `pytest`, run by GitHub Actions on a schedule. Steps, each logged into the `runs` table with its inputs' hashes:

1. **Fetch DMH** directly: the station table page and per-station history pages (the station codes and URL pattern are what monitor-rio uses). Polite: one request per second, cached, retries with backoff. Fallback 1: the monitor-rio mirror's JSON. Fallback 2: yesterday's readings with a "stale" flag and an alert to you. Admin form for typed-in readings (the seed's `extra_readings.json`).
2. **Refresh inputs:** rain from Open-Meteo (free for non-commercial use, which matches FABDEM's terms; basin grid points, 16-day forecast, turned into the seed's `events / rate_cap / rate_floor` by the same size rules); Paraná from INA's public forecast page/API for Corrientes; Pantanal from the Ladário row of the DMH table (already scraped) plus ANA Hidroweb where allowed; El Niño class from NOAA CPC's weekly ONI and advisory. Everything the automation cannot parse falls back to the last value, flags it, and the admin form can override it.
3. **Run both models** exactly as the seed does (`flood_model2` → `stations_forecast` → `map_data`), with the fixed seed. Same inputs, same outputs; the regression test asserts the 18 Dec numbers from the seed's inputs.
4. **Write** readings and forecasts to Postgres, forecast JSON to R2 under `/runs/<run_id>/` and `/latest/`.
5. **Score** every past forecast whose target date has arrived, per gauge, scenario and lead time, into `forecast_scores`.
6. **Flood extents and alerts:** per-day stage LUT (tiny), flooded road segments for today and the forecast, and alerts for saved places (first-flood date moved by more than N days, margin under a threshold, chance crossed 50 %).
7. **Health:** ping a healthcheck; fail loudly if DMH data is older than 36 h, a step raises, or Asunción's median crest moved more than 0.5 m since yesterday (threshold adjustable).

### 2.8 Monitoring and moderation

Healthchecks.io (free) pings from the workflow, GitHub Actions failure e-mails, and a daily summary message to you (channel is question 9). Moderation: confidence score = reporter trust × confirmations − clears, decays with age by report type (a flooded street fades over hours, a closed bridge over days); automatic expiry; takedown queue and ban list in an admin screen behind Supabase auth (you and whoever you name); photos are not shown publicly until a moderator approves them in v1, with automatic face/plate blurring as a later upgrade; no free text between users, only typed report categories and an optional short note that is moderated.

---

## 3. Data model

Tables (all with `created_at`, sources and RLS):

| Table | Holds |
|---|---|
| `gauges` | id, name, river, lat/lon, chainage km, zero m a.s.l. with source, record level and date, record length class, DMH code |
| `readings` | gauge_id, date, level_m, source (`dmh`, `mirror`, `manual`, `hist_scrape`), fetched_at. Every reading we ever collect, including the seven past floods. Unique on (gauge, date, source); a view picks the best source per day |
| `runs` | run_id, run_at, code version, input hashes, `rain_outlook`, `parana_outlook`, `drivers` JSON, DMH data age, status, summary |
| `forecasts` | run_id, gauge_id, scenario, date, p10/p50/p90. About 11 × 5 × 257 rows per run |
| `forecast_summaries` | run_id, gauge, scenario: crest p10/50/90, crest date, p_record, below-7.5 dates, tested errors |
| `forecast_scores` | run_id, gauge, lead_days, forecast p50/p10/p90, observed, error. Filled when the day arrives |
| `official_forecasts` | issuer (DMH, Foro, INA), issued date, target date, gauge, value or range, source URL, observed outcome. Seeded from `track.json` |
| `events` | past floods since 1905: year, peak, date, ENSO, Pantanal, type, people affected, sources, `method` (`readings` or `reconstructed`), replay start/end, which gauges were observed and which interpolated |
| `event_outlines` | event_id, GeoJSON of highest water, area km², satellite check scores |
| `validation` | per area and date: satellite hit rate, seen-wet, CSI, km²; past-flood checks against JRC and Landsat |
| `shelters` | name, type, lat/lon, capacity, status, source, last checked |
| `defences` | dikes and defence lines as lines/polygons with design level and source |
| `reports` | device_key hash, type, depth class, lat/lon (rounded to ~30 m), note, photo path, status, confidence, expires_at, geom |
| `report_votes` | report_id, device_key hash, vote (confirm/clear), created_at |
| `devices` | device_key hash, trust score, push token, locale, banned, created_at |
| `places` | device_key hash, label, lat/lon, flood level q, ground, last alert state |
| `alerts_sent` | place_id, run_id, kind, sent_at, payload |
| `flooded_segments` | run_id, date, scenario, osm way id, geom, source (`model`, `report`) |
| `rate_limits` | device_key hash, bucket, tokens, refilled_at |

Seeded in Milestone 1 from `cota-seed/data/`: gauges and datums, all readings (`stations_daily.csv` + `hist_windows.csv`), the 18 Dec run with its inputs, forecasts and summaries, events, the official-forecast track record, and the satellite validation.

---

## 4. The flood engine

### 4.1 Data tiles
The three-band 30 m layers become one raster PMTiles (PNG, z7–z12) built by the ported `make_tiles_all.py`, covering the full bounding box with no hand-picked list. New test: every z12 tile that straddles a 1° line has data on both sides of it. A second test compares a sample of tile pixels with the GeoTIFF source cell.

### 4.2 Per frame
Input: a date and a level at each gauge. `lut(levels)` interpolates along the river by chainage into 128 ten-kilometre bins (ported unchanged). `buildColors(now, then)` fills a 128 × 256 table of colours plus the "cut off" flag, exactly as the prototype, so the same table drives every tile. On the web the table is a 128 × 256 RGBA texture uploaded once per frame and the custom WebGL layer samples `code`, `chainage`, `ground` and `pond` from the data tile and the colour from the texture: scrubbing costs one 128 KB texture upload per frame and no CPU per pixel, which is how we reach 30 fps on a mid-range phone. Zoomed past z12, the shader interpolates the flood **level code** between the four neighbouring cells and treats 255 as high ground, the same rule as `paint()`; tests pin the result to the prototype on a fixed set of pixels and dates.

### 4.3 Levels per day, three sources, one engine
- Past 6 months and today: observed readings from `readings`, gaps filled along the river with a flag.
- Forecast: `forecasts` for the chosen scenario and band.
- Past floods: readings from `hist_windows` for the event's window; gauges missing on a day are interpolated along the river from the gauges that have data, and the card says which. Older floods (1905, 1919, 1931, 1988): one "peak day" frame, Asunción's peak plus the other gauges reconstructed with `fits.json` (the `level` fits with lag), labelled "reconstruido" wherever shown.

### 4.4 Compare overlays
For each past flood with daily data, the highest water per chainage bin gives a stage profile; the pipeline thresholds the layers against it, polygonises, simplifies and writes `event_outlines` as GeoJSON on R2 (a few hundred KB per flood). The tap card reads the same per-bin peak profile to say "en 1983 el agua llegó a 1,4 m aquí".

### 4.5 Confidence per area
A static per-reach confidence (high: Asunción, Villeta, Concepción; medium: Rosario; low: Alberdi, Pilar to Humaitá, north of Concepción, behind dikes) rendered as a thin hatched band on the map's edge legend and in words on the tap card and About screen. It is data (`validation`), not hard-coded.

---

## 5. Milestones

Order as in the brief. Each ends with: app runs on web (and native from Milestone 3), tests green, `PLAN.md` updated, phone-sized screenshots and a short change list for you, a commit per working step.

1. **Foundation.** Repo, monorepo tooling (pnpm), Expo app shell with the seven screens as placeholders and i18n (es default), Supabase migrations and seed from the seed data, pipeline package with the regression test and a `run_all` that reproduces `summary.json`, CI (lint, type-check, pytest, vitest), staging web deploy to Cloudflare Pages (after your go-ahead on the account). Deliverable you can see: the app at a staging URL showing live numbers from the database.
2. **River and History screens.** Gauge list with today, 24 h change and 6-month chart with the forecast band joined; gauge detail with record, method and tested error; Asunción model outputs (crest, record odds, below 7.5 m, routed 1–14 days, drivers); official bulletin values; History list from `events` with the "40-year cycle" and the official track record written plainly; charts of this year vs 1983/1992/2014/2016/2019. Numbers must match the seed files to the cent.
3. **Map v1.** Basemap (Protomaps + hillshade + contours), flood PMTiles, the engine with the continuous timeline (past 6 months → today → forecast), scenario and outcome pickers, gauge labels (red only for long records), toggles, tap-a-spot. Native via WebView, then the measured decision. Tested on your iPhone and a cheap Android. No missing tiles at any zoom is a test, not a hope.
4. **Past floods on the map.** Replay picker, interpolation with disclosure, reconstructed peak-day floods, compare outlines, satellite checks per past flood (JRC monthly water and Landsat near peaks) published per area.
5. **Pipeline in production.** Scheduled runs, DMH scraper with fallbacks, input automation (rain, Paraná, ENSO, Pantanal) with the admin override form, forecast scoring, alerts to you, healthchecks.
6. **My places and push alerts.** Saved places, margins, chance and earliest date, past floods that reached them, push via Expo with the alert rules above.
7. **Community reports, then routing.** Reports with photos, confirmations, trust, expiry, admin queue; then Valhalla with flood exclusions, route preview and hand-off to Google Maps/Waze with "No cruces calles inundadas"; then in-app navigation (voice, rerouting, background location) only once the first two are solid.
8. **Offline, Guaraní, accessibility, performance.** Service worker and native caches, offline packs for saved places, reviewed Guaraní, screen-reader and large-text pass, colour-blind palette check, 3 G budget verified on device.
9. **Store builds.** EAS Build, TestFlight and Play internal testing, listings in Spanish and English, privacy policy page, launch checklist.

**Data budget per session (target, to be measured in Milestone 3 and enforced in 8):** first open on 3 G under 3 MB (app shell ≈ 400 KB gzipped, latest forecast + readings ≈ 120 KB, basemap for one city view ≈ 1.5 MB, flood tiles ≈ 300 KB); timeline scrubbing zero network; a typical 10-minute session under 6 MB; repeat opens under 300 KB thanks to caching.

---

## 6. Decisions made where the brief left room

1. **Spanish-first strings with Guaraní as a third locale from day one** in the i18n package, each Guaraní string tagged `reviewed: false` until a person marks it, and the app showing Spanish for any unreviewed string.
2. **Static JSON on R2 as the app's primary read path**, Supabase for live and per-user data (section 2.3). Cheaper, faster, more robust.
3. **One production Supabase project; staging is the local Supabase stack plus a staging Pages deploy.** Two cloud projects double the cost for little gain at this stage.
4. **Native map starts in a WebView**, decision point at the end of Milestone 3 with measurements.
5. **Protomaps PMTiles** rather than OpenFreeMap: we control the file, it works offline, and the same OSM extract feeds routing.
6. **Vector contours precomputed**, hillshade on the GPU from terrain-RGB.
7. **Valhalla** for routing (section 2.6).
8. **Open-Meteo** for rain, matching the non-commercial status FABDEM already imposes.
9. **Scrape the DMH directly, mirror as fallback.**
10. **Reports store location rounded to ~30 m** (one grid cell), never the raw fix; device key is a random UUID hashed server-side; no analytics SDK in v1.
11. **Photos hidden until moderated** in v1; automatic blurring later.
12. **Repository licence:** code under MIT, data and model outputs under CC BY-NC-SA 4.0 because FABDEM forces non-commercial downstream. You may prefer a different split (question 6).
13. **Timeline range:** past 6 months fixed, forecast to the model's end (31 Aug 2027 this season). The slider marks today; observed days solid, forecast dashed with the band.
14. **Gauge red rule:** red when above the record only for gauges with records older than ten years; short records show "récord corto" as the prototype does.
15. **Tests pinned to the prototype:** a fixture of 200 pixels × 12 dates × 5 scenarios computed by running the prototype's functions in Node, and the engine must match to the byte.

---

## 7. Open questions for you

Cost, accounts and legal first; nothing in Milestone 1 needs money except possibly the database.

1. **Supabase project.** Done by you on 18 Dec 2026: `irymayfhtnmjeanczuil` (https://irymayfhtnmjeanczuil.supabase.co). It is not visible to the Supabase connector in my session and you do not want keys to pass through chat or this Mac, so the schema and seed run from GitHub Actions: the `Seed database` workflow (`.github/workflows/seed.yml`, run by hand) reproduces the 18 Dec run, applies the migrations, seeds and runs the 12 checks. It needs one repository secret, `DATABASE_URL`, added by you at github.com/viralproverbs/cota/settings/secrets/actions: either the session-pooler URI or just the database password (the seeder knows the project ref and pooler host, `aws-1-us-west-2`). Note: the project is in Oregon (us-west-2), not São Paulo; fine for now because the app reads static JSON for almost everything, but worth knowing if live queries ever feel slow from Paraguay. Done 19 Dec 2026: the workflow applied the schema and seeded 16 gauges, 17,902 readings, 13 floods, 8 official forecasts, 11 satellite checks and the 18 Dec run (15,420 forecast rows); 12 of 12 checks passed against the live database. The publishable key is only needed from Milestone 5, when the app first talks to Supabase.
2. **Repository.** Done: public repo `viralproverbs/cota` on GitHub, default branch `main`, work on `m1-foundation`. CI runs there on every push.
3. **Domain.** `cota.com.py` is open to anyone, approved automatically, and registered through the form on nic.py; a yearly fee applies and only you can register it. Nothing needs it before Milestone 9, but registering early protects the name.
4. **Routing server.** A VPS for Valhalla (about USD 6–15 a month) is needed from Milestone 7. OK in principle?
5. **Store accounts.** Apple Developer (USD 99 a year) and Google Play (USD 25 once) for Milestone 9.
6. **Licence and money.** Confirm Cota stays free with no ads and no company earning from it. If that could change, FABDEM must be licensed from Fathom or the layers rebuilt on Copernicus GLO-30, and that is a multi-day rebuild best decided early.
7. **Legal entity and data protection.** Paraguay's Ley 7593/2025 (personal data) was promulgated 27 Nov 2025 and applies fully from November 2027 after a 24-month transition; regulations are still pending. It requires a lawful basis, minimisation, security and a data-protection officer for obliged parties. Cota collects very little (device key, rounded report locations, optional push token), but it needs a named responsible party and contact on the privacy page. Who is that: you personally, or an association?
8. **Guaraní reviewer.** Do you know someone who can review translations? If not I will mark everything "pendiente de revisión" and ship Spanish-only until then.
9. **Alerts to you.** Where should failure and daily summaries go: e-mail, Telegram, WhatsApp? E-mail is the zero-cost default.
10. **DMH politeness.** The mirror polls hourly. I propose daily at 09:00 Asunción plus 3 more pulls a day while any gauge is above its alert level. Agree?
11. **Satellite imagery toggle.** Keep the on-demand Sentinel-2 "Satélite" base (free via Planetary Computer, needs network) or drop it to keep the app simpler?
12. **Admin access.** Who else, besides you, gets the moderation screen?

---

## 8. Reproducibility check

Done on this Mac (Python 3.10, numpy 1.24.4, pandas 2.0.3), 18 Dec 2026: `flood_model2.py` (24 s for 6,000 runs) then `stations_forecast.py` from the seed's inputs reproduce the seed bit for bit. Asunción crest 9.144 m (8.757–9.734), 9 Jan 2027, 65.3 % above 9.01 m, back below 7.5 m on 8 Apr 2027, no-rain crest 8.86 m; all eleven other gauges match `summary.json` to the centimetre. The pipeline package therefore pins these library versions and the regression test asserts these values to three decimals. A model that runs in 24 s can run several times a day without cost worries.

---

## 10. Progress log

### Milestone 1, 18 Dec 2026 (branch `m1-foundation`)

Built and verified:

- **Repo** at `~/COTA`, npm workspaces (pnpm is not installed and npm 11 handles the monorepo fine), MIT code licence, the seed copied unchanged into `cota-seed/`.
- **Pipeline package** `pipeline/cota_pipeline`: faithful port of the two models, the map data and the dashboards, with the random draws in the seed's order. The regression suite (9 tests, 25 s) proves the port reproduces the seed's bands, routing, exceedance, map forecast and every gauge crest exactly. Gauges, events and the official-forecast track record moved from Python literals into bilingual JSON under `pipeline/data/`. Every run writes `run.json` with input hashes, library versions and the seed, so any forecast can be traced. The season year is derived from the run date, so the same code runs next season.
- **Database**: `supabase/migrations/0001_init.sql` with all the tables from section 3, RLS and public read policies, `readings_best` (one level per gauge and day by source trust) and `readings_6m` views. `supabase/seed/seed.py` loads gauges, 17,900 readings, 13 events, 8 official forecasts, 11 satellite checks and the 18 Dec run (15,420 forecast rows). Verified end to end on a local PostgreSQL 18 + PostGIS cluster (`npm run db:test`, 12 checks) and the same in CI against the `postgis/postgis:17` image.
- **App shell** `apps/app`: Expo Router with five tabs (Mapa, Lugares, Río, Historia, Más) and three stack screens under Más (Moverse, Ayuda, Acerca de Cota). Río and Historia already show real numbers from the pipeline output; Mapa shows the headline numbers until Milestone 3. Language switch es / gn / en, persisted; Guaraní strings show Spanish until reviewed. Static web export works (`expo export`), 2.9 MB including 740 KB of data.
- **Packages**: `@cota/engine` (the prototype's `lut`, `buildColors`, native and zoomed paint, tap-a-spot maths; 12 unit tests), `@cota/i18n` (6 tests), `@cota/data` (typed loaders with an offline copy).
- **CI** (`.github/workflows/ci.yml`): type-check, vitest, web export; pytest with the regression run; migrate + seed + checks against PostGIS.
- Screenshots: `docs/screenshots/m1/`.

Decisions made while building (additions to section 6):

16. **npm workspaces, not pnpm.** Nothing in the plan needs pnpm's features.
17. **Five tabs, not seven.** Seven tabs do not fit a phone. Moverse, Ayuda and Acerca live under Más until Moverse earns a tab in Milestone 7.
18. **Raw readings in the database.** The seed's `stations_daily.csv` is interpolated (gaps up to 4 days filled). The database stores the raw mirror readings (`source = mirror`, 4,942 rows, committed under `supabase/seed/mirror_history/` with their fetch date) and the past-flood windows (`source = hist`); interpolation happens in the pipeline, as the seed does, not in storage.
19. **Readings carry a source and the best one wins per day:** manual > dmh > mirror > hist. The enum order is the trust order.
20. **Static data path.** The app reads `/data/latest/...` relative to its own origin on web (the pipeline output is copied into `public/data/latest` by `npm run pipeline:run`), and `EXPO_PUBLIC_DATA_URL` elsewhere. Production will point at R2.
21. **Ongoing event's peak** is filled at run time from the latest Asunción reading, as the seed did, and flagged `ongoing` so the history screen says "en curso" rather than a number that looks final.
22. **Pinned versions:** numpy 1.24.4, pandas 2.0.3 (the seed's environment; the regression test depends on them), pytest < 9 (pytest 9 crashes on Python 3.10 here).
23. **Device language decides the default** (es / gn / en), falling back to Spanish; the user's choice is remembered.
24. **Public repo under `viralproverbs/cota`**, approved by you 18 Dec. `main` was created from the first milestone's commits so Cloudflare Pages and CI have a default branch; milestones land as branches merged into `main`.

Not done in Milestone 1 and why:

- **Staging deploy to Cloudflare Pages**: needs your Cloudflare account. The Pages build is `npm ci && npm run export:web`, output `apps/app/dist`.
- **Supabase project**: created by you on 18 Dec, schema applied and seeded from the `Seed database` workflow on 19 Dec, 12 of 12 checks passed. Milestone 1 is now complete apart from the Cloudflare Pages staging deploy.
- **Push to GitHub**: done 18 Dec, public repo `viralproverbs/cota` (decision 24).
- **Secrets never pass through chat or this Mac.** Production secrets live only in GitHub Actions secrets; the seeder also accepts `supabase/.env` for a local database. The app reads `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_KEY` from `apps/app/.env`; only the publishable key ever reaches the app bundle. Migrations are recorded in `schema_migrations`, so the seed workflow can be re-run safely.
- **Lint**: `expo lint` is not configured yet; type-check and tests run. Added to Milestone 2's first step.

### Milestone 2, 19 Dec 2026 (branch `m1-foundation`)

Built and verified:

- **Lint**: `expo lint` configured (eslint-config-expo, flat config). Its four findings fixed, including a data hook that set state inside its effect.
- **Pipeline**: two new outputs. `readings/6m.json` (183 days per station, the same daily frame the models use, gaps up to 4 days filled and the file says so) and `history/asuncion_seasons.json` (Asunción by day of the flood season from 1 September: the 1983, 1992, 1998, 2014, 2016, 2018 and 2019 floods with daily readings, the current season's observations and the ALL-scenario band). Each season is matched to the flood whose peak falls inside it, so the 31 Dec 2015 peak belongs to the 2016 season. 11 pipeline tests (two new), regression untouched.
- **Chart component** (`apps/app/src/components/Chart.tsx`): pure SVG via react-native-svg, lines with gaps, shaded bands, reference lines, today marker, month ticks. Same code on web and native, light on old phones.
- **Río tab**: Asunción card (today, 24 h change with trend, likely crest with 10–90 range and date, chance above record, no-rain crest, back below 7.5 m), six-month chart with the forecast band and the 1983 record line; the 11 mapped gauges upstream to downstream with today, 24 h change, crest and record (red when above a long record); Ladário, Porto Murtinho and Paso de Patria as upstream rows without forecast; drivers (El Niño, Pantanal with Ladário level and 14-day trend); the DMH bulletin values per station with issue date and source; data note and model run.
- **Gauge detail** (`/river/<id>`): today, 24 h change, record with date, short-record note; scenario chips (ALL, A–D with weights) switching the band, median, crest and record odds; the full 257-day chart; how it is computed (model, or follows Asunción by level or by change with the lag, tested error at 30 and 90 days); gauge zero and source; DMH bulletin values; for Asunción the five scenarios (crest with range and date, chance above 9.01 and 8.50 m, back below 7.5 m with its 10–90 range, days above 7.5 m) and the 1–14 day routed table with its tested error.
- **Historia tab**: "Esta crecida frente a las anteriores" chart (this season's observed line and forecast band against the past floods, chips per year, record line, today marker, peaks in the legend); the floods list with the ongoing 2026 row saying "en curso" and 2018 marked minor; the 40-year-cycle answer; the official track record with one plain sentence on top ("1 de 5 pronósticos oficiales quedaron a menos de 30 cm del nivel real") and the list.
- Built with two parallel agents (River, History) on disjoint files after the shared groundwork (types, strings, chart, routes) was in place.
- Screenshots: `docs/screenshots/m2/`.

Decisions made while building (additions to section 6):

25. **Charts are hand-drawn SVG**, not a chart library: one dependency (react-native-svg), identical on web and native, and the data budget stays small.
26. **The season comparison lives in one file per gauge** (`history/<gauge>_seasons.json`), Asunción first; other gauges can follow in Milestone 4 with the replay work.
27. **24 h change is computed in the app** from the six-month series (last two readings), so it is always consistent with the chart; `stations.json` keeps the pipeline's own value for the upstream stations.
28. **Rosario's record is today's level** (8.40 m on 18 Dec 2026, from the seed's gauge table), so it never turns red: equal is not above. A later run that rises will. Worth a check of the pre-2026 Rosario record in `gauges.json`.

Found, to fix later:

- **English text inside the Spanish data files.** Driver notes, the dataset `meta` texts and the El Niño / Pantanal class words (`very_strong`, `low`) come from `pipeline/inputs/drivers.json`, which is written in English. Milestone 5 (input automation and admin form) makes the inputs bilingual and maps classes to labels.
- **The 14-day routed range is wide** (7.46–11.00 m on 1 Jan at 14 days) and shown as is. That is what the seed's routing test errors say; the table is honest about it. Milestone 5 scoring will show whether it narrows.
- **Guaraní**: 5 more strings added unreviewed (gauges, rising, falling, steady, forecast). Still waiting on a reviewer (question 8).

### Milestones 3 to 9, started 19 Dec 2026 (branch `m1-foundation`)

Your instruction on 19 Dec: build every remaining milestone without stopping for review, with parallel agents, and review at the end. The brief's hard rules still apply: no accounts, no money, no domain, no store, no public deploy without your word. Everything that needs one of those is built to the switch and listed in `docs/launch-checklist.md`.

How the work is organised: shared contracts first (`apps/app/src/map/types.ts`, data types, i18n keys), then agents on disjoint files: Tiles, Overlay, Map screen, Replays, Marks research, DMH scraper; then integration, then the next wave (places, reports, get-around, offline, launch kit).

Decisions made while building (additions to section 6):

29. **Basemap: OpenFreeMap for now, Protomaps on R2 later.** OpenFreeMap serves keyless OSM vector tiles with no account; the Protomaps extract on R2 (section 2.4) needs the Cloudflare account and is a one-line style change when it exists. Hillshade and contours wait for that too; the flood overlay carries the terrain story meanwhile.
30. **Flood data tiles are committed** (`apps/app/public/tiles/flood`, 2,764 PNGs, 30 MB, z7–z12) rather than built on every deploy: they only change when the terrain layers are rebuilt, and a deploy must never ship a map without them. `cota-tiles` rebuilds them in 2.5 minutes with five tests against the GeoTIFFs.
31. **Live data path without R2:** the scheduled run publishes to the repo's `data` branch; the app reads `raw.githubusercontent.com/viralproverbs/cota/data` first and its bundled copy second (5-minute GitHub cache, CORS open). R2 replaces the first URL when the account exists.
32. **Forecast run cadence:** 12:30, 15:30, 18:30 and 21:30 UTC (09:30 to 18:30 Asunción), one DMH page read per run, mirror fallback per station, loud failure e-mail when the fetch fails while still publishing a run from stored readings (question 10, chosen as proposed).
33. **Alert rules** (`apps/app/src/lib/places.ts`, mirrored in `send-alerts`): flooded = under water today; warning = median outcome floods the place within 14 days or margin under 0.3 m; watch = 90 % outcome within 30 days or median within the horizon. Push only on escalation; de-escalation is silent.
34. **Reports expire by type** (street 12 h, need-help 6 h, sewage and power lines 24 h, closed road 48 h, bridge and shelter 72 h), confidence = reporter trust + confirmations − clears with decay; photos quarantined until a moderator approves; one vote per device; rate limits 5 reports an hour and 20 a day per device.
35. **Pre-1983 floods:** the "Villa Hayes stone" is El Peñón, with carved marks of 1833 and 1858, not 1905; 1905 at 8.80 m is the June monthly maximum in the DMH table (8.57 is May, 9.93 is unsupported). Kept 8.80; `pipeline/data/marks.json` and `docs/research/flood-marks.md` hold the sources and a survey method; the History screen will show marks as "sin relevar" until one is surveyed.

### State at the end of the autonomous run, 19 Dec 2026

What exists and works (all on branch `m1-foundation`, merged into `main`, CI green at the last push):

- **Milestone 3, map (web):** MapLibre on the keyless OpenFreeMap basemap, the WebGL flood overlay (one texture upload per frame), the continuous timeline from six months ago to 31 Aug 2027, scenario and outcome pickers, gauge pills and sheets, tap-a-spot with depth, flood level, elevation, first-flood day, reach confidence and Sentinel-2 checks. Native shows a placeholder until the WebView wrapper (next step, see below).
- **Milestone 4, past floods:** 13 floods replayable from `?event=<year>` (daily series with observed/interpolated flags, single-day reconstructed frames for 1905–1988), compare hatch "hasta dónde llegó en 1983", deepest past flood at any tapped spot, History rows link to the map. Flood-marks research in `docs/research/flood-marks.md` (El Peñón 1833/1858, the 1905 figures explained) and `pipeline/data/marks.json`.
- **Milestone 5, pipeline in production:** `Forecast run` workflow four times a day: DMH fetch (31 stations, mirror fallback per station), model, scoring of past runs, publish to the `data` branch (the app reads it live) and to the database. First real run succeeded on 19 Dec 05:11 UTC. Failures e-mail you through GitHub. Model inputs are adjusted with the `Model inputs` form (`docs/admin.md`).
- **Milestone 6, places:** saved places with flood level, margin, first-flood day per outcome, past floods that reached them, alert levels; Web Push subscription and server sync written and gated on the publishable key and VAPID keys; `send-alerts` edge function and the alert rules (decision 33).
- **Milestone 7, reports and get-around:** report form with photo quarantine, nearby reports with votes, shelters, the hand-off to Google Maps / Waze behind the flooded-streets warning; edge functions for reports, votes and moderation; admin screen with magic-link sign-in and the Guaraní review checklist. In-app routing waits for the Valhalla server (question 4).
- **Milestone 8, quality:** service worker (shell, last forecast, flood tiles, basemap cache) verified by 23 assertions in CI; accessibility pass on shared components (focus rings, 44 px targets, AA contrast, font scaling, reduced motion); data budget printed in CI; icon font replaced by inline SVG and the place picker lazy-loaded to keep the shell near its budget.
- **Milestone 9, launch kit:** PWA manifest and icons, privacy policy (draft, in-app and `docs/privacy-policy.md`), store listing texts, launch checklist (`docs/launch-checklist.md`).

Tests at the end: pipeline 42 (incl. regression, tiles, replays, DMH, scoring, inputs), engine 12, i18n 6, app 13 (tile maths, places), database 12 checks, service worker 23 checks; type-check and lint clean.

Not done, and why (all need you; details in `docs/launch-checklist.md`):

- **Cloudflare Pages staging / production URL, R2, Protomaps basemap, domain**: account and money. Until then the web export in `apps/app/dist` is the deliverable, and the basemap is OpenFreeMap.
- **Backend live:** the publishable key in the build, `supabase functions deploy` from your machine, the `report-photos` bucket, VAPID keys, a row in `moderators`. Every screen already explains what is missing.
- **Native builds and stores:** EAS, Apple and Google accounts. The native map will be a WebView of the web app, as planned; not built yet.
- **Routing server** (Valhalla) and **Guaraní review**: money and a person.
- **Known rough edges:** a React warning from the navigation stack on web in development only (`importantForAccessibility`); the Asunción scenario notes carry English driver text until the inputs form is used in Spanish; Rosario's record equals today's level in the seed table.

### Satellite water and the first live check of the flood map, 19 Dec 2026

You asked to pull the Copernicus data behind browser.dataspace.copernicus.eu to improve the flood map. The browser is a viewer; the same Sentinel-1 and Sentinel-2 data is open through STAC catalogues without an account, so Cota reads it from the Microsoft Planetary Computer mirror of Copernicus.

Built:

- `pipeline/cota_pipeline/satellite.py` (`cota-sat`, 12 tests): newest Sentinel-1 radar passes over the whole river (Sentinel-2 where radar is missing), water mapped on the flood layers' own 1-arc-second grid, simplified water outlines per 1° cell, and a per-reach comparison with the flood map at that day's gauge levels. Runs once a day in the forecast workflow (12:30 UTC run and manual runs, about 10 minutes); other runs carry the last layer forward.
- Map: "Agua vista por satélite · 19 dic." toggle in the legend (light outline with a dark edge, loaded per cell in view, hidden in replays); the spot card says whether the satellite saw water at the tapped point and warns when map and satellite disagree; the about and spot cards use the live check instead of the seed's static table.
- The data branch is now published as a single commit per run, so it does not grow by gigabytes a year.

Decision 36: **radar water threshold.** Otsu per cell, clamped to −23…−13 dB. On 19 Dec the data split at −11 to −14 dB in every wet cell; clamping at −15 dB dropped about a fifth of the open water at Villeta.

| Threshold | Asunción: seen / map km² | map extra | CSI | Villeta: seen / map km² | map extra | CSI |
|---|---|---|---|---|---|---|
| −15 dB | 19.0 / 38.1 | 52 % | 0.47 | 40.6 / 77.4 | 48 % | 0.51 |
| −13 dB (adopted) | 22.9 / 38.1 | 43 % | 0.55 | 50.9 / 77.4 | 36 % | 0.63 |

**Finding: the map draws more water than the satellites see.** Live check, 12 Dec (north) and 19 Dec (south), −13 dB:

| Reach | Level | Seen km² | Map km² | Hit | Map extra | CSI | Confidence |
|---|---|---|---|---|---|---|---|
| Bahía Negra | 4.00 | 3.1 | 52.1 | 0.96 | 0.94 | 0.06 | low |
| Fuerte Olimpo | 5.92 | 11.5 | 86.3 | 0.83 | 0.89 | 0.11 | low |
| Isla Margarita | 6.09 | 17.2 | 16.7 | 0.57 | 0.41 | 0.41 | medium |
| Vallemí | 6.42 | 28.2 | 30.2 | 0.71 | 0.34 | 0.52 | medium |
| Concepción | 7.42 | 21.5 | 37.1 | 0.90 | 0.48 | 0.49 | medium |
| Rosario | 8.40 | 19.1 | 59.6 | 0.74 | 0.76 | 0.22 | low |
| Asunción | 7.70 | 22.9 | 38.1 | 0.94 | 0.43 | 0.55 | medium |
| Villeta | 7.67 | 50.9 | 77.4 | 0.97 | 0.36 | 0.63 | high |
| Alberdi | 8.25 | 53.2 | 80.2 | 0.97 | 0.36 | 0.63 | high |
| Pilar | 7.75 | 54.3 | 66.0 | 0.66 | 0.46 | 0.42 | medium |
| Humaitá | 7.10 | 84.0 | 76.3 | 0.61 | 0.32 | 0.47 | medium |

- Where the satellite sees water, the map almost always has it too (hit 0.83–0.97 except Isla Margarita, Pilar and Humaitá). Radar does much better than the seed's Sentinel-2 at Pilar and Humaitá (seed: 0.41 and 0.03).
- The map also draws water on a third to nine tenths more ground than the satellites see, mostly grassland (ESA WorldCover 72–95 %). An independent Sentinel-2 image of 13 Dec agrees with the radar at Asunción and Villeta.
- The seed's own Sentinel-2 check of 16 Dec found far less over-drawing at Asunción (map 10.4 km² against 8.6 seen). The two checks use different open-ground masks; I have not reconciled them, so the size of the over-drawing is uncertain, its direction is not.
- Possible causes, not settled: flooded grass and floating vegetation (camalotes) that both satellites read as dry; terrain errors in flat grassland (FABDEM is 30 m, built from 2011–2015 radar); embankments and defences the map ignores; Rosario's gauge record problem (decision 28).
- **Nothing in the flood map was changed.** The check stores a "best offset" per reach (the level shift that would agree best, −1 m in seven reaches) as a diagnostic only. Correcting the map from satellite data is a safety decision: over-drawing errs on the side of warning people, under-drawing would not.

On "current topography": there is no newer open terrain model for Paraguay than the one Cota uses. FABDEM is Copernicus GLO-30 (TanDEM-X radar, 2011–2015) with trees and buildings removed, which is what flood mapping needs. The two ways to do better are ICESat-2 laser heights (open, 2018 to now, along tracks) to measure FABDEM's error in the bañados, and the 1 m lidar survey of Asunción's bañados held by the MOPC and the IDB (question 13).

New open questions:

13. **Terrain: request the 1 m lidar** of Asunción's bañados from the MOPC or the IDB? It would settle most of the Asunción disagreement.
14. **Ground truth for the satellite disagreement:** yes (you, 19 Dec). Field sheet with 6 disagreement spots and 2 controls: `docs/research/ground-truth/puntos-para-fotografiar.md` (best on 24 Dec, the next Sentinel-1 pass). Lead: the deepest disagreements north of the centre sit on the Costanera Norte fill, newer than the terrain model.
15. **Correction policy:** once 14 is answered, may I apply a per-reach correction where the map is clearly too wet (Bahía Negra, Fuerte Olimpo, Rosario), with the original kept and the change shown in the app?

## 9. Risks I want you to know about now

- **FABDEM at 30 m in dense city blocks and behind dikes** is the biggest accuracy risk, as the brief says. The 1 m bañados survey request (section 5 of the brief) is drafted in Milestone 4 so it has time to be answered.
- **The DMH site can change its HTML any day.** The scraper has two fallbacks and tests on saved pages, and a stale-data banner in the app.
- **The model is a judgement-calibrated stage balance, not a hydraulic model.** The app will always show it as such, with the range and the track record, next to the official bulletin.
- **Native map rendering** (section 2.2) is the main technical unknown.
- **Push alerts and background location** bring store review requirements (Play's background-location declaration, iOS "Always" justification); they are scoped to Milestones 6 and 7 so the first store build does not carry them.
