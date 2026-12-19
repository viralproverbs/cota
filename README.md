# Cota

Free public app for people living along the Paraguay River: will my place flood and when, what is the river doing, what did past floods look like here, how do I get around safely, and what should I do. Spanish first, then Guaraní and English.

**Cota is not an official forecast.** The DMH (Dirección de Meteorología e Hidrología), the SEN (Secretaría de Emergencia Nacional) and the municipalities are the authorities. The app says so wherever it shows a forecast.

See [PLAN.md](PLAN.md) for the architecture, milestones and open decisions, and [docs/COTA_PROMPT.md](docs/COTA_PROMPT.md) for the brief.

## Layout

| Folder | What |
|---|---|
| `apps/app` | Expo app (iOS, Android, web) |
| `packages/engine` | flood engine: pure TypeScript, tested against the prototype |
| `packages/data` | typed access to the static JSON and Supabase |
| `packages/i18n` | es / gn / en strings |
| `pipeline` | Python package: DMH readings, both forecast models, dashboards, map data, scoring |
| `tiles` | basemap and flood tile builders (output goes to R2, not git) |
| `supabase` | migrations, seed, edge functions |
| `routing` | Valhalla configuration |
| `cota-seed` | the starting material, kept unchanged as the reference the tests compare against |

## Develop

```bash
npm install                      # JS workspaces
python3 -m venv .venv && .venv/bin/pip install -e "pipeline[dev]"
npm run test:py                  # pipeline tests (includes the 18 Dec 2026 regression run, ~1 min)
npm run web                      # the app in a browser
```

## Licences

Code: MIT. Model outputs and derived flood layers: CC BY-NC-SA 4.0, because the terrain (FABDEM) is non-commercial. Data sources are attributed in the app's About screen and in `PLAN.md`.
