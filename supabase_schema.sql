-- ============================================================================
-- NurDaily push notifications — Supabase setup
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- ============================================================================

-- 1) Table that stores each device's push subscription + the info needed to
--    compute its prayer times (location) and respect its fine-tuning offsets.
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text unique not null,
  subscription jsonb not null,          -- the full PushSubscription object (endpoint + keys)
  latitude double precision not null,
  longitude double precision not null,
  city text,
  prayer_adjustments jsonb not null default '{"Fajr":0,"Dhuhr":0,"Asr":0,"Maghrib":0,"Isha":0}',
  timezone text not null default 'UTC', -- IANA name, e.g. "Asia/Baghdad"
  last_notified_date date,              -- guards against sending the same prayer twice
  last_notified_prayer text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Let the two Vercel API routes (using the service-role key, which bypasses
--    RLS anyway) work; this just keeps the table locked down from anon/public
--    API access via Supabase's own client libraries.
alter table push_subscriptions enable row level security;
-- (No policies added on purpose — only the service_role key, used server-side
--  in /api/*, can read or write this table. That key must NEVER be used in
--  client-side code.)

-- 3) Enable the extensions that let Postgres itself call a URL on a schedule.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 4) Every minute, ask the Vercel endpoint to check everyone's prayer times
--    and send any notifications that are due right now.
--    Replace the two placeholders below before running:
--      YOUR-PROJECT   -> your actual Vercel deployment domain
--      YOUR-SECRET    -> the same value you put in the CRON_SECRET env var on Vercel
select cron.schedule(
  'nurdaily-prayer-notifications',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT.vercel.app/api/send-prayer-notifications',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR-SECRET', 'Content-Type', 'application/json'),
    body := '{}'::jsonb
  );
  $$
);

-- To check the cron job is registered:
--   select * from cron.job;
-- To see its recent run history:
--   select * from cron.job_run_details order by start_time desc limit 20;
-- To remove it later:
--   select cron.unschedule('nurdaily-prayer-notifications');
