# Launch checklist (Milestone 9)

Everything here is either done in the repo or waits on an account, money or a person. Jeremie's items are marked **[you]**.

## Accounts and money [you]
- [ ] Cloudflare account: Pages project `cota` from `viralproverbs/cota` (build `npm ci && npm run export:web`, output `apps/app/dist`), R2 bucket `cota-data` for the pipeline outputs and the basemap PMTiles; then set `EXPO_PUBLIC_DATA_URL` to the R2 public URL and drop the raw.githubusercontent fallback.
- [ ] Domain `cota.com.py` at nic.py (yearly fee), DNS to Cloudflare Pages.
- [ ] Supabase: the publishable key into `apps/app/.env` (`EXPO_PUBLIC_SUPABASE_KEY`); deploy the edge functions (`supabase functions deploy` needs a login on your machine); create the `report-photos` storage bucket; VAPID keys for web push as repo secrets.
- [ ] VPS for Valhalla (about USD 6–15 a month) when in-app routing is wanted; until then "Moverse" hands off to Google Maps / Waze.
- [ ] Apple Developer (USD 99 a year) and Google Play (USD 25 once) for the store builds; EAS account.
- [ ] Healthchecks.io (free) ping URL as a repo secret for the forecast workflow.

## People [you]
- [ ] Guaraní reviewer: every entry in `packages/i18n/src/gn.ts` is `reviewed: false`; the app shows Spanish until a named person flips them.
- [ ] Responsible party and contact for the privacy policy (Ley 7593/2025); decide person vs association.
- [ ] Who else gets the moderation screen.
- [ ] Say hello to the DMH and the SEN before launch: show them the app, the "not official" wording and the attribution; ask for the bulletin PDF feed if one exists.

## In the repo (done or automatic)
- [x] Public repo, CI on every push (type-check, lint, tests, web export, pipeline regression, database seed).
- [x] Production database seeded; `Seed database` workflow re-runnable.
- [x] Scheduled forecast run (`Forecast run` workflow): DMH fetch with mirror fallback, model, publish to the `data` branch and the database, loud failure on fetch errors.
- [x] PWA: manifest, icons, service worker (offline shell, last forecast, flood tiles, basemap cache).
- [x] Privacy policy draft (`docs/privacy-policy.md`) and in-app privacy screen.
- [ ] Store listings (`docs/store-listing.md`), screenshots per store size.
- [ ] Lighthouse pass on the staging URL (performance, accessibility ≥ 90) once staging exists.
- [ ] Test on a cheap Android (Android Go class) and an iPhone over 3G throttling.

## Launch day
- [ ] Freeze `main`, tag `v1.0.0`, run the full CI, deploy Pages from the tag.
- [ ] Verify the forecast workflow published that morning and the app shows today's date.
- [ ] Post the one-paragraph explainer with the "no es un pronóstico oficial" line; share the About page's sources.
- [ ] Watch the failure e-mails and the moderation queue for the first week.
