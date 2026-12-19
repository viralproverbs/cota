# Admin guide

Who runs Cota day to day, and how. Nothing here needs a developer once it is set up.

## Moderation (`/more/admin`)

The screen is not linked from the public tabs; open `cota.com.py/more/admin` (or `http://localhost:8097/more/admin` in development). It needs the publishable Supabase key in the build (`EXPO_PUBLIC_SUPABASE_KEY`); without it the sign-in card says so.

**Who can moderate.** People listed in the `moderators` table. Sign-in is a magic link by e-mail (Supabase Auth, no password). To add a moderator, with the SQL editor of the Supabase dashboard:

```sql
-- 1. create the auth user once (Authentication → Users → Invite user, or:)
--    select auth.admin_create_user(...) is not available in SQL; use the dashboard invite.
-- 2. then list them:
insert into moderators (user_id, email)
select id, email from auth.users where email = 'persona@ejemplo.com';
```

To remove one: `delete from moderators where email = '…';`. Every action is written to `moderation_log` (who, what, why, when).

**What the queue shows.**
- *Fotos por revisar*: reports that carry a photo not yet public. *Aprobar foto* makes the photo visible on the map; *Quitar* hides the report; *Bloquear dispositivo* removes every active report from that device and blocks it. The optional reason goes to the log.
- *Avisos recientes*: the last 200 reports with status, type, confidence and expiry; *Quitar* / *Restaurar*.
- Reports expire on their own by type (street 12 h, need-help 6 h, sewage and power lines 24 h, closed road 48 h, bridge and shelter 72 h). Three "ya no" votes with low confidence mark a report cleared.

**Guaraní review.** The screen lists every string still shown in Spanish because nobody has reviewed its Guaraní. When a speaker approves a translation, edit `packages/i18n/src/gn.ts`: set the text and `reviewed: true`, and name the reviewer in the commit message. The app shows the Guaraní on the next deploy.

## Adjusting the model's inputs

The model reads four files from the repo: `pipeline/inputs/rain_outlook.json`, `parana_outlook.json`, `drivers.json` (El Niño, Pantanal, the DMH bulletin) and `extra_readings.json` (manual corrections). They are changed from the **Model inputs** form in GitHub Actions: <https://github.com/viralproverbs/cota/actions/workflows/inputs.yml> → *Run workflow*.

Fields (leave empty what you do not want to change):

| Field | Values | What it does |
|---|---|---|
| Rain for the next 7 days | none / light / moderate / heavy | none caps rain at 0.3× climatology for a week, light at 0.7×, moderate leaves climatology, heavy adds a storm tomorrow and a 1.5× floor for the week |
| Rain note | free text | recorded as the source (e.g. "DMH 19 dic: tormentas 80–150 mm") |
| Paraná at Corrientes | metres, 2–12 | expected peak; ≥ 8 m = strong backwater (0.6–0.9), 7–8 m = 0.75–0.95, < 7 m = 0.9–1.0; backwater lasts 30 days after the peak and recovers by 90 |
| Date of that peak | YYYY-MM-DD | default 10 days ahead, at most 60 |
| El Niño | very_strong / strong / moderate_or_weak / neutral_or_la_nina | the scenario weights (NOAA CPC) |
| Pantanal | low / rising / high | Ladário's state, the Pantanal pulse weights |
| Manual readings | `asuncion=2026-12-19=7.85;pilar=2026-12-19=7.80` | source *manual*, beats the DMH and the mirror for that day |

The workflow validates the values, commits the JSON files to `main` with your GitHub name, and starts a **Forecast run**. The same thing from a terminal: `python -m cota_pipeline.inputs --enso-class strong` (see the module's docstring).

## Reading the forecast workflow

**Forecast run** (`.github/workflows/pipeline.yml`) runs at 09:30, 12:30, 15:30 and 18:30 Asunción time and on demand. Each run: fetches the DMH page (mirror fallback per station), runs the models, scores past runs, publishes to the `data` branch (`latest/` and `runs/<date>/`) and loads the run into the database.

- A **green** run means new data is live; the app reads `latest/` within five minutes.
- A **red run with a published run** means the DMH fetch failed and the model ran on stored readings: open the run, read `status.json` in the log (`fetch.error`), and check <https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php> by hand. The next run retries on its own.
- A **red run with no publish** is a real failure: the log shows the Python traceback; the previous `latest/` stays live. The regression tests in CI protect the model, so this is almost always an input file or a network problem.
- GitHub e-mails the repository owner on every failed scheduled run.

## Re-seeding the database

The **Seed database** workflow (`seed.yml`) is safe to run again at any time: it applies new migrations (`schema_migrations` records them), upserts gauges, readings, events, the official track record, the satellite checks and the latest run, then runs the 12 checks. It needs the `DATABASE_URL` repository secret (the database password or the pooler connection string).

## Sending alerts

The `send-alerts` edge function evaluates every saved place against the latest forecast and pushes when its level rises (watch → warning → flooded). Schedule it after each forecast run with pg_cron + pg_net in the Supabase dashboard, or call it from the forecast workflow with the `ALERTS_SECRET` header once the function is deployed. It needs VAPID keys (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) as function secrets, and the public key in the app build (`EXPO_PUBLIC_VAPID_PUBLIC_KEY`).
