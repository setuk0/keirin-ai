-- KEIRIN ORACLE initial schema
-- All public tables have RLS enabled. Anonymous users can read published race data
-- and predictions only; ingestion writes are reserved for the service role.

create extension if not exists pgcrypto;

create table if not exists public.keirin_venues (
  id text primary key,
  name text not null unique,
  region text,
  bank_length_m integer,
  straight_length_m numeric(5,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.keirin_races (
  id uuid primary key default gen_random_uuid(),
  race_key text not null unique,
  race_date date not null,
  venue_id text not null references public.keirin_venues(id),
  race_number smallint not null check (race_number between 1 and 12),
  grade text,
  title text,
  start_at timestamptz,
  status text not null default 'scheduled'
    check (status in ('scheduled','entries_published','open','closed','finished','cancelled')),
  source_url text,
  source_updated_at timestamptz,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (race_date, venue_id, race_number)
);

create table if not exists public.keirin_riders (
  id text primary key,
  name text not null,
  home_prefecture text,
  grade text,
  birth_year smallint,
  style text,
  profile_url text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.keirin_entries (
  id uuid primary key default gen_random_uuid(),
  race_id uuid not null references public.keirin_races(id) on delete cascade,
  rider_id text not null references public.keirin_riders(id),
  car_number smallint not null check (car_number between 1 and 9),
  frame_number smallint check (frame_number between 1 and 8),
  race_points numeric(6,2),
  recent_form jsonb not null default '[]'::jsonb,
  season_stats jsonb not null default '{}'::jsonb,
  equipment jsonb not null default '{}'::jsonb,
  line_id text,
  line_position smallint,
  is_withdrawn boolean not null default false,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (race_id, car_number),
  unique (race_id, rider_id)
);

create table if not exists public.keirin_odds_snapshots (
  id uuid primary key default gen_random_uuid(),
  race_id uuid not null references public.keirin_races(id) on delete cascade,
  bet_type text not null,
  combination text not null,
  odds numeric(10,2) not null check (odds > 0),
  captured_at timestamptz not null,
  source_url text,
  raw_data jsonb not null default '{}'::jsonb,
  unique (race_id, bet_type, combination, captured_at)
);

create table if not exists public.keirin_predictions (
  id uuid primary key default gen_random_uuid(),
  race_id uuid not null references public.keirin_races(id) on delete cascade,
  model_version text not null,
  generated_at timestamptz not null default now(),
  cutoff_at timestamptz,
  status text not null default 'published'
    check (status in ('draft','published','locked','evaluated','void')),
  confidence numeric(5,4) check (confidence between 0 and 1),
  explanation jsonb not null default '{}'::jsonb,
  feature_snapshot jsonb not null default '{}'::jsonb,
  is_pre_race boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.keirin_prediction_tickets (
  id uuid primary key default gen_random_uuid(),
  prediction_id uuid not null references public.keirin_predictions(id) on delete cascade,
  bet_type text not null default 'trifecta',
  combination text not null,
  probability numeric(8,7) check (probability between 0 and 1),
  odds numeric(10,2),
  expected_return numeric(10,4),
  rank smallint not null,
  stake_yen integer check (stake_yen is null or stake_yen >= 0),
  created_at timestamptz not null default now(),
  unique (prediction_id, bet_type, combination)
);

create table if not exists public.keirin_results (
  id uuid primary key default gen_random_uuid(),
  race_id uuid not null unique references public.keirin_races(id) on delete cascade,
  confirmed_at timestamptz not null,
  first_place smallint,
  second_place smallint,
  third_place smallint check (third_place between 1 and 9),
  status text not null default 'confirmed'
    check (status in ('confirmed','provisional','cancelled')),
  source_url text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (
    first_place is null or second_place is null or third_place is null
    or (first_place <> second_place and first_place <> third_place and second_place <> third_place)
  )
);

create table if not exists public.keirin_payouts (
  id uuid primary key default gen_random_uuid(),
  race_id uuid not null references public.keirin_races(id) on delete cascade,
  bet_type text not null,
  combination text not null,
  payout_yen integer not null check (payout_yen >= 0),
  popularity smallint,
  created_at timestamptz not null default now(),
  unique (race_id, bet_type, combination)
);

create table if not exists public.keirin_model_versions (
  version text primary key,
  model_type text not null,
  parameters jsonb not null default '{}'::jsonb,
  training_started_at timestamptz,
  training_finished_at timestamptz,
  train_period daterange,
  validation_metrics jsonb not null default '{}'::jsonb,
  test_metrics jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.keirin_evaluations (
  id uuid primary key default gen_random_uuid(),
  prediction_id uuid not null unique references public.keirin_predictions(id) on delete cascade,
  race_id uuid not null references public.keirin_races(id) on delete cascade,
  evaluated_at timestamptz not null default now(),
  hit boolean not null,
  hit_rank smallint,
  stake_yen integer not null default 0 check (stake_yen >= 0),
  payout_yen integer not null default 0 check (payout_yen >= 0),
  return_rate numeric(12,6),
  details jsonb not null default '{}'::jsonb
);

create table if not exists public.keirin_ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  task text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running'
    check (status in ('running','succeeded','partial','failed')),
  records_seen integer not null default 0,
  records_written integer not null default 0,
  error_message text,
  metadata jsonb not null default '{}'::jsonb
);

create unique index if not exists keirin_one_prerace_prediction_per_model_idx
  on public.keirin_predictions(race_id, model_version)
  where is_pre_race = true;

create index if not exists keirin_races_date_venue_idx on public.keirin_races(race_date, venue_id);
create index if not exists keirin_entries_race_idx on public.keirin_entries(race_id);
create index if not exists keirin_odds_race_captured_idx on public.keirin_odds_snapshots(race_id, captured_at desc);
create index if not exists keirin_predictions_race_generated_idx on public.keirin_predictions(race_id, generated_at desc);
create index if not exists keirin_predictions_prerace_idx on public.keirin_predictions(is_pre_race, generated_at);
create index if not exists keirin_results_confirmed_idx on public.keirin_results(confirmed_at);
create index if not exists keirin_evaluations_race_idx on public.keirin_evaluations(race_id, evaluated_at desc);
create index if not exists keirin_ingestion_runs_source_idx on public.keirin_ingestion_runs(source, started_at desc);

alter table public.keirin_venues enable row level security;
alter table public.keirin_races enable row level security;
alter table public.keirin_riders enable row level security;
alter table public.keirin_entries enable row level security;
alter table public.keirin_odds_snapshots enable row level security;
alter table public.keirin_predictions enable row level security;
alter table public.keirin_prediction_tickets enable row level security;
alter table public.keirin_results enable row level security;
alter table public.keirin_payouts enable row level security;
alter table public.keirin_model_versions enable row level security;
alter table public.keirin_evaluations enable row level security;
alter table public.keirin_ingestion_runs enable row level security;

-- Public, read-only site data. No anonymous INSERT/UPDATE/DELETE policies are created.
grant select on public.keirin_venues, public.keirin_races, public.keirin_riders,
  public.keirin_entries, public.keirin_odds_snapshots, public.keirin_predictions,
  public.keirin_prediction_tickets, public.keirin_results, public.keirin_payouts,
  public.keirin_model_versions, public.keirin_evaluations to anon, authenticated;

create policy "Public can read venues" on public.keirin_venues for select to anon, authenticated using (true);
create policy "Public can read races" on public.keirin_races for select to anon, authenticated using (true);
create policy "Public can read riders" on public.keirin_riders for select to anon, authenticated using (true);
create policy "Public can read entries" on public.keirin_entries for select to anon, authenticated using (true);
create policy "Public can read odds snapshots" on public.keirin_odds_snapshots for select to anon, authenticated using (true);
create policy "Public can read published predictions" on public.keirin_predictions for select to anon, authenticated using (status in ('published','locked','evaluated') and is_pre_race);
create policy "Public can read published tickets" on public.keirin_prediction_tickets for select to anon, authenticated using (
  exists (
    select 1 from public.keirin_predictions p
    where p.id = prediction_id and p.status in ('published','locked','evaluated') and p.is_pre_race
  )
);
create policy "Public can read results" on public.keirin_results for select to anon, authenticated using (status = 'confirmed');
create policy "Public can read payouts" on public.keirin_payouts for select to anon, authenticated using (
  exists (select 1 from public.keirin_results r where r.race_id = keirin_payouts.race_id and r.status = 'confirmed')
);
create policy "Public can read model versions" on public.keirin_model_versions for select to anon, authenticated using (is_active = true);
create policy "Public can read evaluations" on public.keirin_evaluations for select to anon, authenticated using (
  exists (
    select 1 from public.keirin_predictions p
    where p.id = prediction_id and p.status = 'evaluated' and p.is_pre_race
  )
);

-- Ingestion runs are intentionally private to server-side service_role.
revoke all on public.keirin_ingestion_runs from anon, authenticated;

-- Server-side ingestion and prediction workers use the service role only.
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

-- The initial model is explicitly labeled as a transparent heuristic baseline,
-- not as a trained or validated machine-learning model.
insert into public.keirin_model_versions (
  version, model_type, parameters, is_active
) values (
  'oracle-baseline-0.1.1',
  'weighted_rider_score_plackett_luce',
  '{"description":"Transparent baseline; not a trained ML model","unitStakeYen":100,"ticketType":"trifecta"}'::jsonb,
  true
) on conflict (version) do nothing;
