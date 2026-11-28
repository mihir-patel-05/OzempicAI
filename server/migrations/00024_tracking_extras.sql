-- More to track for weight loss: body measurements, medication doses, a
-- daily check-in (steps, sleep, appetite, side effects) and progress photos.
-- Each table holds one user's rows, guarded by row level security like the
-- other logs.

-- Used only to estimate energy needs (the Mifflin-St Jeor equation differs by sex).
alter table public.users
  add column if not exists sex text check (sex in ('female', 'male'));

create table if not exists public.body_measurements (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.users(id) on delete cascade,
  waist_cm         double precision check (waist_cm > 0 and waist_cm <= 500),
  hips_cm          double precision check (hips_cm > 0 and hips_cm <= 500),
  body_fat_percent double precision check (body_fat_percent >= 1 and body_fat_percent <= 80),
  logged_at        timestamptz not null default now(),
  constraint body_measurements_not_empty
    check (waist_cm is not null or hips_cm is not null or body_fat_percent is not null)
);
create index if not exists body_measurements_user_logged_idx
  on public.body_measurements (user_id, logged_at desc);

create table if not exists public.medication_doses (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  medication_name text not null check (char_length(medication_name) between 1 and 200),
  dose_mg         double precision not null check (dose_mg > 0 and dose_mg <= 10000),
  taken_at        timestamptz not null default now()
);
create index if not exists medication_doses_user_taken_idx
  on public.medication_doses (user_id, taken_at desc);

-- One row per user per calendar day; the app edits the day's row in place.
create table if not exists public.daily_checkins (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  day          date not null,
  steps        integer check (steps between 0 and 200000),
  sleep_hours  double precision check (sleep_hours >= 0 and sleep_hours <= 24),
  -- 1 (very low) to 5 (very high).
  appetite     smallint check (appetite between 1 and 5),
  -- 1 (none) to 5 (severe).
  side_effects smallint check (side_effects between 1 and 5),
  created_at   timestamptz not null default now(),
  constraint daily_checkins_one_per_day unique (user_id, day),
  constraint daily_checkins_not_empty check (
    steps is not null or sleep_hours is not null
    or appetite is not null or side_effects is not null
  )
);

-- Photos are shrunk in the browser before upload, so each fits in a row.
create table if not exists public.progress_photos (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users(id) on delete cascade,
  taken_on   date not null,
  image      bytea not null check (octet_length(image) between 1 and 200000),
  created_at timestamptz not null default now()
);
create index if not exists progress_photos_user_taken_idx
  on public.progress_photos (user_id, taken_on desc);

alter table public.body_measurements enable row level security;
alter table public.medication_doses enable row level security;
alter table public.daily_checkins enable row level security;
alter table public.progress_photos enable row level security;

drop policy if exists "body_measurements: own" on public.body_measurements;
create policy "body_measurements: own" on public.body_measurements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "medication_doses: own" on public.medication_doses;
create policy "medication_doses: own" on public.medication_doses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "daily_checkins: own" on public.daily_checkins;
create policy "daily_checkins: own" on public.daily_checkins
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "progress_photos: own" on public.progress_photos;
create policy "progress_photos: own" on public.progress_photos
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on
  public.body_measurements,
  public.medication_doses,
  public.daily_checkins,
  public.progress_photos
to authenticated;
