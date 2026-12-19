# Database

Postgres + PostGIS on Supabase. Schema in `migrations/`, applied in file order. Seed with:

```bash
.venv/bin/pip install -e "pipeline[db]"
.venv/bin/cota-run --readings cota-seed/data/gauges/stations_daily.csv --inputs cota-seed/pipeline --out pipeline/out
DATABASE_URL=postgres://... .venv/bin/python supabase/seed/seed.py --run-dir pipeline/out [--migrate]
```

`--migrate` applies the SQL files first; on Supabase apply them with the Supabase CLI or the SQL editor instead and leave the flag off.

Test locally without Supabase (PostgreSQL 18 + PostGIS from Homebrew):

```bash
npm run db:test
```

which starts a throw-away cluster in `.pgdata/`, applies the migrations, runs the seed and the checks in `supabase/tests/`, and stops the cluster.

Access model: anonymous read on gauges, readings, runs, forecasts, events, validation, shelters, defences and public reports; no anonymous access to devices, places, alerts or rate limits. Writes go through the pipeline (service role) and edge functions.
