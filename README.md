# Cota

Free public app for people living along the Paraguay River: will my place flood and when, what is the river doing, what did past floods look like here, how do I get around safely, and what should I do. Spanish first, then Guaraní and English. Web first, native through the same code.

**Cota is not an official forecast.** The DMH (Dirección de Meteorología e Hidrología), the SEN (Secretaría de Emergencia Nacional) and the municipalities are the authorities. The app says so wherever it shows a forecast.

See [PLAN.md](PLAN.md) for the architecture, milestones, every decision and the open questions (section 10 is the progress log), [docs/COTA_PROMPT.md](docs/COTA_PROMPT.md) for the brief, and [docs/launch-checklist.md](docs/launch-checklist.md) for what still needs an account or a person.

## What is in the app

- **Mapa**: the flood map from Bahía Negra to Humaitá on a continuous timeline (six months back, today, the forecast to the end of the season), scenarios and best/typical/worst outcomes, past floods replayed on the same map, tap any spot for its flood level, depth and when the water arrives.
- **Río**: every gauge with today, 24 h change, likely crest and record; six-month charts with the forecast band; how each gauge is computed and its tested error; the Asunción scenarios and the 1 to 14 day routed levels; what drives the river; the DMH bulletin.
- **Historia**: this season against 1983, 1992, 2015 and the others, the floods since 1905, the 40-year-cycle answer, how official forecasts did.
- **Lugares**: saved places with their flood level, margin today, the day water could arrive under each outcome, the past floods that reached them, and alerts.
- **Más**: get around (reports, shelters, hand-off to Google Maps / Waze), help (what to do, emergency numbers), about, privacy, language.

## Layout

| Folder | What |
|---|---|
| `apps/app` | Expo app (web, iOS, Android). `src/app` routes, `src/components`, `src/map` (WebGL flood overlay), `src/lib`, `public/tiles/flood` (data tiles), `public/data/latest` (pipeline output, generated) |
| `packages/engine` | flood engine: pure TypeScript ported from the prototype, tested |
| `packages/data` | typed access to the pipeline's JSON (live data branch first, bundled copy second, offline copy last) |
| `packages/i18n` | es / gn / en strings; Guaraní entries are shown only once reviewed |
| `pipeline` | Python: DMH fetch (`dmh.py`), the two models, dashboards, map data, replays, tiles, scoring, the daily run (`daily.py`) |
| `supabase` | migrations, seed, edge functions (places, reports, votes, alerts, moderation), local test |
| `docs` | research, privacy policy, store texts, screenshots per milestone |
| `cota-seed` | the starting material, kept unchanged as the reference the regression test compares against |

## Develop

```bash
npm install                      # JS workspaces (postinstall vendors MapLibre's worker)
python3 -m venv .venv && .venv/bin/pip install -e "pipeline[dev,db,tiles]"
npm run pipeline:run             # reproduce the 18 Dec 2026 run and copy it into the app (~1 min)
npm run web                      # the app at http://localhost:8081
npm test && npm run test:py      # JS and Python tests (the Python suite includes the regression run, ~2 min)
npm run db:test                  # migrations + seed + checks on a throw-away local PostgreSQL
npm run export:web               # static web build with the service worker, in apps/app/dist
```

## Workflows (GitHub Actions)

| Workflow | When | What |
|---|---|---|
| CI | every push and PR | type-check, lint, JS tests, web export, pipeline regression, database seed against PostGIS |
| Forecast run | 09:30, 12:30, 15:30, 18:30 Asunción, or by hand | fetch the DMH readings (mirror fallback), run the models, score past runs, publish to the `data` branch and the database |
| Seed database | by hand | apply migrations and load the seed into the production database |
| Model inputs | by hand | adjust the rain, Paraná, El Niño and Pantanal inputs and trigger a run |

Secrets live only in GitHub Actions (`DATABASE_URL`). The app ships only the Supabase publishable key.

## Licences

Code: MIT. Model outputs and derived flood layers: CC BY-NC-SA 4.0, because the terrain (FABDEM) is non-commercial. Data sources are attributed in the app's About screen and in `PLAN.md`.
