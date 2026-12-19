# Build Cota (cota.com.py): Paraguay's flood forecast, history and safe-routing app

You are building **Cota** with me in this repository. Cota is a free public app for people living along the Paraguay River. It answers five questions, fast, on a cheap phone with a weak signal:

1. **Will my place flood, and when?** Type an address or tap the map. You get the river level at which that spot goes under water ("your lot floods when Asunción reads 8.4 m"), today's forecast, and the chance and likely date of reaching it.
2. **What is the river doing, and what has it done?** Live DMH gauge readings, the last six months at every gauge, forecasts for every gauge under several scenarios, and how the 2026–27 flood compares with every big flood since 1905.
3. **What did past floods look like here?** Replay 1983, 1992, 1998, 2014, 2016, 2019 and the current flood on the same map, day by day, the same way you play the forecast.
4. **How do I get around safely?** A Waze-style community map of flooded streets, closures, depth reports and shelters, with routes that avoid water.
5. **What should I do?** Official alerts, evacuation shelters, emergency numbers and plain advice, in Spanish first, then Guaraní and English.

The name comes from "cota", the Spanish word for a height above sea level. That is the core of the app: the river's height compared with the ground's height.

Lives may depend on this. Accuracy, honesty about uncertainty, speed and working offline matter more than features. Never present Cota as an official forecast: the DMH (Dirección de Meteorología e Hidrología), the SEN (Secretaría de Emergencia Nacional) and municipalities are the authorities, and the app says so wherever it shows a forecast.

---

## 0. Start here

1. Read this whole file, then the `cota-seed/` folder next to it (start with its `README.md`). It holds everything built so far:
   - both forecast models and the daily pipeline that runs them;
   - 30 m flood layers for the whole river;
   - DMH readings for 31 stations since 2023, and for 12 gauges in seven past floods;
   - the 18 Dec 2026 model run and satellite validation;
   - the build scripts for the terrain basemap, the flood tiles and the labels;
   - two working prototypes.
2. Open the live prototypes in a browser before planning. They set the bar for the map:
   - Flood map: https://claude.ai/artifact/VRrZsRrPVs8tH1VupD5Rfs (needs my sign-in; if it won't open for you, use `cota-seed/prototypes/flood_map.html` and rebuild its tiles).
   - Spanish explainer for neighbours (public): the page in `cota-seed/prototypes/spanish_page.html`.
3. Before writing any code, write `PLAN.md`. It covers the architecture, the data model, the order of the milestones below, every decision you made where this file leaves room, and every open question for me. Then stop and wait for me to approve it.
4. Work in milestones. At the end of each one, the app runs, the tests pass and `PLAN.md` is updated. Commit after every working step with clear messages. Never push to a remote or deploy without asking me.
5. Ask me before anything that costs money, creates an account, registers a domain, publishes to an app store, or sends anything to the public.

## 1. What already exists (in `cota-seed/`)

There are **two predictive models**, and Cota needs both.

### Model 1: Asunción river-level model (`pipeline/flood_model2.py`)
- A stage-balance model of the river at Asunción, run 6,000 times per day. Each run draws:
  - forecast rain over the basin (`rain_outlook.json`);
  - the water already upstream (Concepción, Vallemí, Bahía Negra);
  - Paraná backwater at the confluence (`parana_outlook.json`);
  - the Pantanal pulse (Ladário level class);
  - El Niño strength (`drivers.json`), which sets the odds of a dry break, a wet summer or an extreme one, and of a slow or fast autumn fall.
- Outputs, all in `data/model_output/en` and `es`:
  - daily 10/50/90 % bands per scenario (A–D and all outcomes);
  - crest height and date, and the chance of beating the 9.01 m record;
  - the date the river falls back below 7.5 m (`above75.json`);
  - a 1–14 day short-range forecast routed down from upstream gauges, with its tested error (`routing.json`);
  - hindcasts of 2015-16 and other floods (`validation.json`);
  - parameter sensitivity and the upstream gauges;
  - the 12 major floods since 1905 with peak, El Niño, Pantanal and cause (`es/events.json`; the English copy only exists in the dashboard, so translate it);
  - how official forecasts did in past floods (`es/track.json`).
- The historical analysis behind it also answers two questions people keep asking:
  - Is there a "1-in-40-year" cycle? The record doesn't support a fixed cycle; big floods cluster with strong El Niño years.
  - How accurate were official forecasts in past floods?

  Both are in the dashboard datasets and should become History screen content.
- Regression test for the 18 Dec 2026 run:
  - Asunción median crest 9.14 m (10–90 %: 8.76–9.73) around 9 Jan 2027;
  - 65 % chance above the 9.01 m record;
  - median date back below 7.5 m: 8 Apr 2027.

### Model 2: every gauge, and the flood map (`pipeline/stations_forecast.py`, `map_data.py`, `terrain/`)
- Every Asunción run is carried to 10 other gauges: Bahía Negra, Fuerte Olimpo, Isla Margarita, Vallemí, Concepción, Rosario, Itá Enramada, Villeta, Alberdi, Pilar and Humaitá.
  - The relationships are fitted on the 1982–2026 floods (`fits.json`) and tested on floods each fit never saw.
  - Tested errors are in `map_forecast.json`.
- **Flood layers** (`terrain/flood_layers/q_*.tif`, 30 m, EPSG:4326, bands explained in the seed README):
  - the river level, on the local gauge scale, at which each pixel floods *and* is joined to the river;
  - the ground itself, so low ground cut off behind higher ground (dikes, roads) shows separately;
  - rain-ponding hollows.

  Each gauge's zero is tied to sea level (Asunción 54.04 m, Concepción 65.13 m, Pilar 46.46 m and others, in `pipeline/datums.json`). The river level at any pixel is the gauge readings interpolated along the river by distance.
- **Validation:** against Sentinel-2 on 13–16 Dec 2026, the layers cover 96–99 % of the observed water around Asunción, Villeta and Concepción, and 69 % around Rosario. They over-flood around Alberdi and are unreliable from Pilar to Humaitá (Ñeembucú wetlands). Keep this honest in the app, per area.

### Daily pipeline
- `pipeline/run_all.py` reads the DMH histories and runs both models.
- It writes the dashboard datasets (EN/ES), the map forecast and the summary.
- Today a scheduled Claude task refreshes the inputs from web research. Cota should automate what it can and keep the rest as an admin form.

### Map building blocks (`terrain/scripts/`)
- `make_tiles_all.py`: flood data tiles for the whole river.
- `topo_tiles.py` and `topo2.py`: the terrain basemap, with colour by height, hill shading, contours, river outlines and roads; more detail where there are streets.
- `overture_extract.py`: roads, rivers and lakes, and place names from Overture Maps (OpenStreetMap data).
- `data/reference/places.json`: 1,800 ranked town and barrio labels.

### Prototypes
`prototypes/flood_map.html` is the current map:
- scenario dropdown, Better / Typical / Worse, a play/pause timeline and gauge sheets;
- tap a spot for its ground height, flood level and first flood day;
- non-overlapping labels by zoom;
- smooth flood edges when zoomed past the data.

Reuse its ideas and its colouring maths, not its code structure.

## 2. Lessons already paid for (don't repeat them)

- **Holes in the flood map came from tile-making, not the data.** `rasterio.reproject` with no nodata set fills everything outside each 1° file with zeros. In this encoding a zero means "permanent river", which the map draws as transparent, so whole strips went missing along the 1° lines. Sample the source cells directly or set nodata explicitly. Add a test that every tile along the river has data on both sides of every 1° line.
- **Cover the whole region, not a hand-picked tile list.** An early version only built tiles near the channel, which cut big floods off with straight edges.
- **Never stretch coarse flood data to fill a zoom level.** It shows as big blue rectangles. When zoomed past the data, interpolate the flood *level* between cells, then compare it with the river level. Don't scale up the coloured pixels.
- **iPhone Safari caps the total memory used by canvases.** Past that cap, tiles silently come up blank. Free each tile's canvas when it leaves the screen, and prefer image or GPU layers to many canvases.
- **Labels:** rank places by importance, show only what fits the zoom, and never let two labels or a label and a gauge overlap.
- **Satellite water maps are biased dry at high water**, because flooded forest and reeds look like land to optical sensors. Use official gauge datums. Use satellite water as a check, not as the calibration.
- **Fixing a stage from the satellite gave wrong offsets for the northern gauges** (up to 4 m off). Keep the surveyed datums.

## 3. Product

### Screens (mobile first, also great on desktop)

#### 1. Map (home)
- **Basemap:** a proper street-and-terrain map with roads, street names, neighbourhood names, contour lines and hill shading. It stays sharp from the whole river down to a single block.
- **One continuous timeline** across three periods:
  - *Past (last 6 months, observed):* the flood layer is built from the real DMH readings at every gauge, day by day. You can scrub back and watch how the water got where it is.
  - *Today:* drawn from the latest readings.
  - *Forecast:* to the end of the forecast, with a scenario picker (A–D plus "all outcomes") and Better / Typical / Worse (10/50/90 %).

  The timeline plays day by day and pauses on any date. The past part looks clearly different (solid "observed" marker) from the forecast part (dashed, with the band).
- **Past floods mode:** a picker of historical floods that replays each one on the same map, with the same colours, timeline and gauge labels, from the DMH readings of that season:
  - floods with daily gauge data: 1982-83, 1992, 1997-98, 2014, 2015-16, 2018 and 2019 (`data/gauges/hist_windows.csv`), plus the full 2026 season;
  - older floods (1905, 1919, 1931 and 1988 in `es/events.json`): only the Asunción peak survives. Show them as a single "peak day" map, with the other gauges reconstructed from the fitted relationships, and label them "reconstructed".
  - Fill gaps when a gauge is missing on a day by interpolating along the river, and say which gauges were used.
- **Compare:** overlay the outline of any past flood's highest water on the current or forecast map ("1983 reached here"), and add "highest water in 1983 / 1992 / 2019" to the tap-a-spot card.
- **Gauges:** shown as live labels. Red when a gauge is above its own record; only gauges with long records get that colour.
- **Toggles:** "below the river but behind higher ground", "rain low spots", community reports, shelters.
- **Tap anywhere** for:
  - the ground height above sea level;
  - the river level at which the spot floods;
  - its depth or margin on the chosen date;
  - its first flood day in the chosen scenario;
  - how high past floods got there.

#### 2. My places
- Save home, work, school or a relative's house.
- Each saved place shows:
  - the river level at which it floods;
  - today's margin ("1.2 m to spare");
  - the chance of flooding this season and the earliest likely date;
  - which past floods reached it.
- Push alerts when the forecast for a saved place changes meaningfully, and before the water reaches it.

#### 3. River
- **Each gauge:**
  - today's reading and 24 h change;
  - the **last 6 months as the default chart**, with zoom out to every reading we hold;
  - the forecast band for the chosen scenario joined on the same chart;
  - the record, and how the gauge is forecast (with its tested error).
- **Asunción's model outputs:** crest, record odds, date back below 7.5 m, the 1–14 day routed forecast and the drivers (El Niño, Pantanal, rain, Paraná).
- The official DMH bulletin values, and how past official forecasts turned out.

#### 4. History
- Every major flood since 1905: peak, date, El Niño, Pantanal, cause and people affected. Each opens its map replay.
- The full gauge records we can collect.
- Side by side: "this year vs 1983 / 1992 / 2014 / 2016 / 2019", as charts and as maps.
- The "is there a 40-year cycle?" answer and the official-forecast track record, written plainly.

#### 5. Get around (the Waze part)
- **Live community reports:**
  - street flooded, with depth (ankle / knee / waist / impassable);
  - road closed;
  - bridge or culvert overflowing;
  - sewage backup;
  - power line down;
  - people needing help;
  - shelter full or open.
- **How reports behave:**
  - each has an optional photo and a time, and fades with age;
  - other users confirm or clear it, and trust grows with each user's track record;
  - the modelled flood extent fills gaps where nobody has reported.
- **Routing** for car, motorbike, foot and bus that avoids flooded and closed segments, with ETA and turn-by-turn:
  - first, a route preview plus hand-off to Google Maps or Waze;
  - then, once the core is solid, full in-app navigation with voice prompts, rerouting and background location.
- **Never route through water.** Wherever a route passes near reported water, show "Turn around, don't drown" ("No cruces calles inundadas").
- **Later (plan for it, don't build it in v1):** use anonymous, opt-in phone GPS traces and a car kit for high-mileage drivers (accurate GNSS plus dashcams) to improve street heights, collect street-level imagery and map potholes. Note the privacy and data-protection work this needs.

#### 6. Help
Emergency numbers (911 and the SEN), shelters from official sources, what to do before, during and after a flood, and how to report.

#### 7. About
Methods, sources, validation per area (including past-flood checks), licences, and that this is not an official forecast.

### Must-haves
- Spanish first, with full English and Guaraní where we can get good translations. Never ship machine-translated Guaraní unreviewed: mark it for review.
- **Works offline:**
  - the last forecast;
  - the last 6 months of readings;
  - the flood layers for saved places;
  - map tiles for the user's area cached on the device.
- **Fast on a low-end Android over 3G:**
  - map interactive in under 3 s on a mid-range phone;
  - timeline scrubbing at 30 fps or better on a mid-range phone;
  - data budget per session stated in `PLAN.md`.
- **Accessibility:** screen readers, large text, colour-blind-safe flood colours, and everything usable one-handed.
- **Privacy:**
  - no account needed to view;
  - reports can be anonymous with a device key;
  - location is used on the device; any location sent is for reports and routing only, rounded where possible, never sold or shared;
  - a plain privacy page.

  Check Paraguay's current personal-data rules and the App Store / Google Play requirements, and tell me what applies.

## 4. Architecture (suggested; argue in `PLAN.md` if you'd choose differently)

- **One codebase for iOS, Android and web:** Expo (React Native) with Expo Router and TypeScript. Use EAS Build and Submit for the stores, and expo-notifications for push.
- **Maps:** MapLibre.
  - Use MapLibre Native (`@maplibre/maplibre-react-native`) on mobile and MapLibre GL JS on web, behind one map component.
  - Basemap: OpenStreetMap vector tiles we control (Protomaps/PMTiles of Paraguay on our own storage, or OpenFreeMap), styled in Spanish with our colours.
  - Add contours and hill shading from the same terrain the flood model uses. The current raster style from `topo_tiles.py` is the look to match.
- **Flood layer:** one engine for forecast, past 6 months and past floods.
  - **Data:** serve the three-band data as raster tiles (PMTiles in object storage).
  - **Per frame:** for each day, the river level at every gauge gives a level for each 10 km stretch of river, and each pixel compares its flood level with that.
  - **Drawing it:** colour on the GPU (a MapLibre custom layer on web, a shader or pre-coloured tiles on native: measure which is faster).
  - **Tests:** port `buildColors`, `lut` and the zoomed-in interpolation from `prototypes/flood_map.html`, and test them against the prototype on a fixed set of pixels and dates.
  - **Past floods:** "highest water" outlines per past flood are precomputed vector polygons, for the compare overlay.
- **Backend:** Supabase (Postgres + PostGIS, auth, row-level security, realtime for reports, storage for photos). I already have a Supabase account.
  - Tables at least: gauges, readings, forecasts (per run, gauge, scenario, day, p10/p50/p90), runs (inputs and versions), events (historic floods, with the gauge readings or reconstruction used for each), official_forecasts, reports, report_votes, shelters, places (saved, per device or user), alerts_sent.
  - PostGIS for road-segment flooding and report clustering.
  - Seed it from `cota-seed/data/`.
  - The readings table holds every reading we collect, so the "last 6 months" view and the past-flood replays come from the same data.
- **Routing:** self-hosted Valhalla or GraphHopper on OpenStreetMap Paraguay.
  - Use dynamic exclusions from the modelled flood extent for the chosen date plus live reports (Valhalla `exclude_polygons` or custom costing).
  - Pick based on which handles frequent avoid-area updates best, and justify it.
- **Data pipeline:** port `cota-seed/pipeline` into a `pipeline/` package with tests. It runs on a schedule (GitHub Actions or a small server) and:
  - pulls DMH readings for all stations, with retries and a fallback scraper (the DMH station table and per-station pages; the station codes are in the seed pipeline);
  - refreshes the inputs (rain, Paraná, El Niño, Pantanal);
  - runs both models;
  - writes forecasts and readings to the database;
  - regenerates any per-day tiles;
  - computes alerts for saved places;
  - logs every run with its inputs, so any forecast can be traced.

  Keep the models reproducible: same inputs, same seed, same outputs. Include the regression test above.
- **Hosting:**
  - web on Cloudflare Pages (I use Cloudflare);
  - tiles and PMTiles on Cloudflare R2;
  - domain `cota.com.py`, registered through NIC.PY (check their requirements and tell me);
  - staging and production kept separate.
- **Moderation and abuse:**
  - rate limits per device;
  - a report confidence score and automatic expiry;
  - a takedown queue with a small admin screen;
  - photo checks: no faces or plates shown publicly (blur them or don't display the photo);
  - a ban list;
  - no free-text chat between users.
- **Monitoring:** uptime checks for the data pipeline, and alerts to me when DMH data stops updating, a run fails, or the forecast jumps more than a set amount in one day.

## 5. Data to collect and add (beyond the seed)

- **Gauge records:**
  - Full DMH records for every Paraguay River gauge. The per-station pages go back to the 1900s for some stations; scrape politely with caching.
  - The Paraná gauges.
  - Brazilian gauges (ANA Hidroweb: Ladário, Porto Murtinho, Cáceres) and Argentine gauges (INA: Corrientes, Formosa, Puerto Pilcomayo, Bermejo), where their terms allow.

  This feeds both the 6-month view and the past-flood replays: the more gauges per past flood, the better its map.
- **Past-flood checks:**
  - Compare each replayed flood with the observed water that month in the JRC Global Surface Water monthly history (1984 onward) and with Landsat / Sentinel scenes near each peak.
  - Publish the hit rates per flood and area, as for 2026.
  - Where they disagree badly, note it on that flood's map.
- **Official forecasts:** the DMH weekly hydrological bulletins, the Foro Hidroclimático outlooks and the INA Paraná forecasts. Archive them as they come out, so the app can show how official forecasts have performed.
- **Rain:** observed and forecast precipitation over the basin from a source with an API we're allowed to use (e.g. Open-Meteo, CPTEC/INPE, NOAA GFS). Use it to automate `rain_outlook.json` with the same size rules the seed uses.
- **Better terrain where it exists:**
  - The 1 m survey of Asunción's bañados (MOPC / IDB project PR-T1243) has to be requested; draft the request for me.
  - Also look for any municipal LiDAR or contour data.
- **Shelters and flood defences:**
  - shelters and evacuation points (SEN, municipalities);
  - flood-defence lines (dikes at Pilar, Alberdi, Clorinda and the Asunción Costanera), so the "behind higher ground" layer can name what protects each area.
- **OpenStreetMap / Overture data** for roads, labels and routing, refreshed weekly.

## 6. Science and safety rules

- Every number shown has a source and a time. Forecasts show their range, not just the middle number. Past floods say whether they come from readings or are reconstructed.
- Validate continuously. Store every forecast, and when the day arrives, score it against what the gauge actually read, per gauge and lead time. Show that track record in the app, the good and the bad.
- Keep and extend the satellite check. Each time Sentinel-1 or -2 sees the river high, compare the flood layer with the observed water per area and publish the numbers. Recalibrate gauge offsets only with a reviewed change.
- Be explicit where the model is weak, and show a confidence level per area. Known weak spots:
  - the northern gauges;
  - the Ñeembucú wetlands;
  - places behind dikes;
  - 30 m terrain in dense city blocks.
- **Licences:**
  - FABDEM is CC BY-NC-SA 4.0 (non-commercial). If Cota will ever have ads, paid features or a company behind it that earns from it, flag it to me early. We'd then license FABDEM from Fathom or rebuild on Copernicus GLO-30.
  - OpenStreetMap data (via Overture) is ODbL: attribute it and share changes to the data itself.
  - Attribute Copernicus, ESA, JRC, Overture, OpenStreetMap, DMH and anyone else whose data we use.
- Never claim a road or place is safe. Say what the model and reports show, with their age and limits.

## 7. Milestones

1. **Foundation:** repo, Expo app shell (iOS, Android, web), Supabase schema seeded from `cota-seed/data` (all readings, events, the 18 Dec run), CI with lint and tests, staging deploy of the web app.
2. **River and history screens** from the database, matching the seed's numbers: 6-month charts, forecast bands, the Asunción model outputs, the flood list, the "40-year cycle" and official-forecast answers.
3. **Map v1:**
   - basemap with streets, contours and hill shading;
   - the flood engine with the full timeline (past 6 months → today → forecast), scenarios and outcomes;
   - gauges and tap-a-spot.

   It must look and feel as good as Google Maps, with no missing tiles at any zoom. Test on a real iPhone and a cheap Android.
4. **Past floods on the map:** the replay picker, the compare outline, the reconstructed older floods, and satellite checks for each past flood.
5. **Pipeline in production:** daily scheduled run of both models, DMH fallback scraper, alerts to me on failure, forecast scoring.
6. **My places and push alerts.**
7. **Community reports** with moderation, then **safe routing** (preview and hand-off), then **full navigation**.
8. **Offline mode, Guaraní, accessibility pass, performance pass.**
9. **Store builds** (TestFlight and Play internal testing), store listings in Spanish and English, privacy policy, and a launch checklist for me.

For each milestone, show me screenshots on a phone-sized viewport and a short list of what changed.

## 8. How to work with me

- I'm Jeremie, based near Asunción, fluent in Spanish. I prefer direct, plain English with no filler.
- I'm not going to read code line by line. Tell me what you built, what you tested and what's still weak.
- When unsure about something that affects safety or cost, ask. For everything else, make a sensible choice, note it in `PLAN.md`, and keep going.
