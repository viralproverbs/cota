-- Cota: initial schema. Runs on Supabase (Postgres 17 + PostGIS) and on a local Postgres with PostGIS for tests.
-- Everything a viewer needs is readable anonymously; writes come from the pipeline (service role) or edge functions.

create extension if not exists postgis;
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- gauges and readings
create table if not exists gauges (
  id            text primary key,                  -- 'asuncion'
  name          text not null,
  river         text not null default 'Paraguay',
  lat           double precision,
  lon           double precision,
  chainage_km   double precision,                  -- distance along the river from the Paraná confluence
  zero_m        double precision,                  -- gauge zero above sea level (IGM Paraguay)
  zero_source   text,
  record_m      double precision,
  record_date   date,
  short_record  boolean not null default false,    -- record too short to colour "above record" red
  record_since  integer,
  on_map        boolean not null default true,
  dmh_code      text,
  geom          geography(Point, 4326) generated always as (case when lat is null then null else st_setsrid(st_makepoint(lon, lat), 4326)::geography end) stored
);

create type reading_source as enum ('manual', 'dmh', 'mirror', 'hist');

create table if not exists readings (
  gauge_id    text not null references gauges(id),
  date        date not null,
  level_m     double precision not null,
  source      reading_source not null,
  fetched_at  timestamptz not null default now(),
  primary key (gauge_id, date, source)
);
create index if not exists readings_gauge_date on readings (gauge_id, date desc);

-- one level per gauge and day: manual beats dmh beats mirror beats hist
create or replace view readings_best as
  select distinct on (gauge_id, date) gauge_id, date, level_m, source
  from readings
  order by gauge_id, date, source;   -- enum order is the trust order

-- ---------------------------------------------------------------- model runs and forecasts
create table if not exists runs (
  id              uuid primary key default gen_random_uuid(),
  run_date        date not null,                   -- date of the last reading used
  ran_at          timestamptz not null default now(),
  version         text not null,
  seed            bigint,
  n_runs          integer,
  inputs          jsonb not null,                  -- rain_outlook, parana_outlook, drivers as used
  input_hashes    jsonb,
  readings_info   jsonb,
  summary         jsonb,
  status          text not null default 'ok',      -- ok | failed | stale_inputs
  notes           text,
  unique (run_date, ran_at)
);
create index if not exists runs_run_date on runs (run_date desc);

create table if not exists forecasts (
  run_id    uuid not null references runs(id) on delete cascade,
  gauge_id  text not null references gauges(id),
  scenario  text not null,                         -- ALL, A, B, C, D
  date      date not null,
  p10       real not null,
  p50       real not null,
  p90       real not null,
  primary key (run_id, gauge_id, scenario, date)
);

create table if not exists forecast_summaries (
  run_id          uuid not null references runs(id) on delete cascade,
  gauge_id        text not null references gauges(id),
  scenario        text not null,
  today_m         double precision,
  today_date      date,
  peak_p10        double precision,
  peak_p50        double precision,
  peak_p90        double precision,
  crest_date_p50  date,
  p_record        double precision,
  method          text,
  lag_days        integer,
  test_err_30d    double precision,
  test_err_90d    double precision,
  extra           jsonb,                           -- Asunción only: below-7.5 dates, p_8_5, days above, etc.
  primary key (run_id, gauge_id, scenario)
);

-- scored when the target day arrives
create table if not exists forecast_scores (
  run_id      uuid not null references runs(id) on delete cascade,
  gauge_id    text not null references gauges(id),
  scenario    text not null,
  date        date not null,
  lead_days   integer not null,
  p10         real, p50 real, p90 real,
  observed    real not null,
  error_m     real generated always as (p50 - observed) stored,
  in_band     boolean generated always as (observed between p10 and p90) stored,
  scored_at   timestamptz not null default now(),
  primary key (run_id, gauge_id, scenario, date)
);

-- the DMH bulletins, the Foro outlooks, INA: what the authorities said, and what happened
create table if not exists official_forecasts (
  id            text primary key,
  issuer        text not null,
  issued_date   date,
  issued_label  jsonb,                             -- {"es": "8 jul 2014", "en": "8 Jul 2014"}
  target_label  jsonb,
  target_date   date,
  gauge_id      text references gauges(id),
  forecast_m    double precision,
  forecast_lo   double precision,
  forecast_hi   double precision,
  actual_m      double precision,
  error_m       double precision,
  verdict       jsonb,
  note          jsonb,
  source        text,
  source_url    text
);

-- ---------------------------------------------------------------- history
create table if not exists events (
  id             text primary key,                 -- '1983'
  year           integer not null,
  peak_m         double precision,
  peak_date      text,                             -- '1983-05-29' or '1905-06' when only the month is known
  peak_when      jsonb,
  enso           jsonb,
  ladario_max_m  double precision,
  flood_type     jsonb,
  method         text not null,                    -- readings | reconstructed
  window_start   date,
  window_end     date,
  ongoing        boolean not null default false,
  minor          boolean not null default false,
  note           jsonb,
  source         text,
  gauges_observed      text[],                     -- filled by the replay builder (milestone 4)
  gauges_interpolated  text[],
  people_affected      integer
);

create table if not exists event_outlines (
  event_id    text not null references events(id) on delete cascade,
  kind        text not null default 'highest_water',
  geom        geometry(MultiPolygon, 4326),
  area_km2    double precision,
  check_json  jsonb,                               -- satellite comparison per area
  primary key (event_id, kind)
);

create table if not exists validation (
  id          serial primary key,
  area        text not null,                       -- gauge id or named reach
  date        date,
  level_m     double precision,
  hit_rate    double precision,
  seen_wet    double precision,
  csi         double precision,
  km2_sat     double precision,
  km2_map     double precision,
  source      text not null,                       -- 'sentinel-2', 'jrc-monthly', 'landsat'
  event_id    text references events(id),
  confidence  text                                 -- high | medium | low, as shown in the app
);

-- ---------------------------------------------------------------- places and defences
create table if not exists shelters (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  kind        text,
  lat         double precision not null,
  lon         double precision not null,
  capacity    integer,
  status      text,                                -- open | full | closed | unknown
  source      text,
  checked_at  timestamptz,
  geom        geography(Point, 4326) generated always as (st_setsrid(st_makepoint(lon, lat), 4326)::geography) stored
);

create table if not exists defences (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  kind          text,                              -- dike | wall | road_embankment
  design_level  double precision,
  gauge_id      text references gauges(id),
  source        text,
  geom          geometry(MultiLineString, 4326)
);

-- ---------------------------------------------------------------- devices, places, alerts (no accounts)
create table if not exists devices (
  key_hash    text primary key,                    -- sha256 of a random device key; the key never leaves the phone unhashed
  trust       real not null default 1.0,
  push_token  text,
  locale      text,
  platform    text,
  banned      boolean not null default false,
  created_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now()
);

create table if not exists places (
  id            uuid primary key default gen_random_uuid(),
  device_key    text not null references devices(key_hash) on delete cascade,
  label         text,
  lat           double precision not null,
  lon           double precision not null,
  flood_level_m double precision,                  -- q: the local gauge reading at which this spot floods
  ground_m      double precision,
  chainage_bin  integer,
  alert_state   jsonb,
  created_at    timestamptz not null default now()
);

create table if not exists alerts_sent (
  id        bigserial primary key,
  place_id  uuid references places(id) on delete cascade,
  run_id    uuid references runs(id),
  kind      text not null,
  payload   jsonb,
  sent_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------- community reports
create type report_type as enum ('street_flooded', 'road_closed', 'bridge_overflow', 'sewage', 'power_line', 'need_help', 'shelter_status');
create type depth_class as enum ('ankle', 'knee', 'waist', 'impassable');

create table if not exists reports (
  id           uuid primary key default gen_random_uuid(),
  device_key   text not null references devices(key_hash),
  type         report_type not null,
  depth        depth_class,
  lat          double precision not null,          -- rounded to ~30 m before storage
  lon          double precision not null,
  note         text check (char_length(note) <= 140),
  photo_path   text,
  photo_public boolean not null default false,
  status       text not null default 'active',     -- active | cleared | expired | removed
  confidence   real not null default 0.5,
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now(),
  geom         geography(Point, 4326) generated always as (st_setsrid(st_makepoint(lon, lat), 4326)::geography) stored
);
create index if not exists reports_geom on reports using gist (geom);
create index if not exists reports_active on reports (status, expires_at);

create table if not exists report_votes (
  report_id   uuid not null references reports(id) on delete cascade,
  device_key  text not null references devices(key_hash),
  vote        smallint not null check (vote in (-1, 1)),   -- +1 confirm, -1 clear
  created_at  timestamptz not null default now(),
  primary key (report_id, device_key)
);

create table if not exists flooded_segments (
  id         bigserial primary key,
  run_id     uuid references runs(id) on delete cascade,
  date       date not null,
  scenario   text not null default 'ALL',
  source     text not null,                        -- model | report
  osm_id     bigint,
  geom       geometry(LineString, 4326) not null
);
create index if not exists flooded_segments_geom on flooded_segments using gist (geom);

create table if not exists rate_limits (
  device_key  text not null,
  bucket      text not null,
  tokens      real not null,
  refilled_at timestamptz not null default now(),
  primary key (device_key, bucket)
);

-- ---------------------------------------------------------------- row level security
alter table gauges enable row level security;
alter table readings enable row level security;
alter table runs enable row level security;
alter table forecasts enable row level security;
alter table forecast_summaries enable row level security;
alter table forecast_scores enable row level security;
alter table official_forecasts enable row level security;
alter table events enable row level security;
alter table event_outlines enable row level security;
alter table validation enable row level security;
alter table shelters enable row level security;
alter table defences enable row level security;
alter table devices enable row level security;
alter table places enable row level security;
alter table alerts_sent enable row level security;
alter table reports enable row level security;
alter table report_votes enable row level security;
alter table flooded_segments enable row level security;
alter table rate_limits enable row level security;

-- public, read-only
create policy "public read" on gauges for select using (true);
create policy "public read" on readings for select using (true);
create policy "public read" on runs for select using (status = 'ok');
create policy "public read" on forecasts for select using (true);
create policy "public read" on forecast_summaries for select using (true);
create policy "public read" on forecast_scores for select using (true);
create policy "public read" on official_forecasts for select using (true);
create policy "public read" on events for select using (true);
create policy "public read" on event_outlines for select using (true);
create policy "public read" on validation for select using (true);
create policy "public read" on shelters for select using (true);
create policy "public read" on defences for select using (true);
create policy "public read" on flooded_segments for select using (true);
-- reports: the public sees active ones without the device key (use the view below)
create policy "public read active" on reports for select using (status in ('active', 'cleared'));
create policy "public read" on report_votes for select using (true);
-- devices, places, alerts_sent, rate_limits: no anon access at all; edge functions use the service role.

create or replace view reports_public as
  select id, type, depth, lat, lon, note, case when photo_public then photo_path end as photo_path,
         status, confidence, expires_at, created_at
  from reports where status in ('active', 'cleared');

-- ---------------------------------------------------------------- convenience views
create or replace view latest_run as
  select * from runs where status = 'ok' order by run_date desc, ran_at desc limit 1;

-- last 6 months per gauge, from the best source per day
create or replace view readings_6m as
  select r.* from readings_best r where r.date >= current_date - interval '6 months';
