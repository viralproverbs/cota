-- Milestones 6-7: web push subscriptions, the moderation log, and the helper the edge functions call for rate limits.

alter table devices
  add column if not exists push_endpoint text,            -- Web Push subscription (browser) or Expo token in push_token (native)
  add column if not exists push_p256dh   text,
  add column if not exists push_auth     text,
  add column if not exists push_failed   integer not null default 0;

alter table places
  add column if not exists last_alert   text,              -- none | watch | warning | flooded, as last sent
  add column if not exists last_alert_at timestamptz;

create table if not exists moderation_log (
  id          bigserial primary key,
  report_id   uuid references reports(id) on delete cascade,
  moderator   text not null,                              -- auth uid or 'system'
  action      text not null,                              -- approve_photo | remove | ban_device | restore
  reason      text,
  created_at  timestamptz not null default now()
);
alter table moderation_log enable row level security;

-- Token bucket per device and action, shared by the edge functions. Returns true when the call is allowed.
create or replace function take_token(p_device text, p_bucket text, p_capacity real, p_refill_per_hour real)
returns boolean language plpgsql security definer as $$
declare
  r rate_limits%rowtype;
  now_ts timestamptz := now();
  tokens real;
begin
  select * into r from rate_limits where device_key = p_device and bucket = p_bucket for update;
  if not found then
    insert into rate_limits (device_key, bucket, tokens, refilled_at) values (p_device, p_bucket, p_capacity - 1, now_ts);
    return true;
  end if;
  tokens := least(p_capacity, r.tokens + p_refill_per_hour * extract(epoch from now_ts - r.refilled_at) / 3600.0);
  if tokens < 1 then
    update rate_limits set tokens = tokens, refilled_at = now_ts where device_key = p_device and bucket = p_bucket;
    return false;
  end if;
  update rate_limits set tokens = tokens - 1, refilled_at = now_ts where device_key = p_device and bucket = p_bucket;
  return true;
end $$;

-- Confidence of a report from its votes and the reporter's trust; decays with age by type (hours for streets, days for bridges).
create or replace function report_confidence(p_report uuid) returns real language sql stable as $$
  select greatest(0, least(1,
    0.5 * d.trust
    + 0.15 * coalesce((select sum(case when v.vote = 1 then 1 else -1.5 end) from report_votes v where v.report_id = r.id), 0)
    - 0.5 * (extract(epoch from now() - r.created_at) / 3600.0)
        / case r.type when 'street_flooded' then 12 when 'sewage' then 24 when 'power_line' then 24 when 'need_help' then 6 else 72 end
  ))::real
  from reports r join devices d on d.key_hash = r.device_key where r.id = p_report
$$;

-- Expire what is past its time; called by the send-alerts function on its schedule.
create or replace function expire_reports() returns integer language sql as $$
  with u as (update reports set status = 'expired' where status = 'active' and expires_at < now() returning 1)
  select count(*)::integer from u
$$;

-- Public view adds the live confidence.
create or replace view reports_public as
  select id, type, depth, lat, lon, note, case when photo_public then photo_path end as photo_path,
         status, report_confidence(id) as confidence, expires_at, created_at
  from reports where status in ('active', 'cleared');

-- auth.uid() exists on Supabase; a plain Postgres (the local test cluster, CI) gets a stub that returns null.
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth' and p.proname = 'uid') then
    create schema if not exists auth;
    create function auth.uid() returns uuid language sql stable as 'select null::uuid';
  end if;
end $$;

-- Who may moderate: Supabase Auth users listed here (the admin screen signs in with a magic link).
create table if not exists moderators (
  user_id    uuid primary key,
  email      text not null,
  added_at   timestamptz not null default now()
);
alter table moderators enable row level security;
create policy "moderators read themselves" on moderators for select using (auth.uid() = user_id);
