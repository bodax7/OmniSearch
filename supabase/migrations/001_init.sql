-- OmniSearch — accounts data (phase 1). Run in Supabase SQL Editor. Safe to run again.
-- Every row belongs to one user; row level security lets each user see and change only their own rows.

create extension if not exists pgcrypto;

create table if not exists profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists search_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  created_at timestamptz not null default now()
);
create index if not exists search_folders_user on search_folders(user_id);

create table if not exists saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  folder_id uuid references search_folders(id) on delete set null,
  name text not null check (length(name) between 1 and 300),
  description text not null default '',
  tags text[] not null default '{}',
  favorite boolean not null default false,
  params jsonb not null check (jsonb_typeof(params) = 'object' and params ? 'q'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists saved_searches_user on saved_searches(user_id, updated_at desc);

create table if not exists search_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  params jsonb not null check (jsonb_typeof(params) = 'object' and params ? 'q'),
  created_at timestamptz not null default now()
);
create index if not exists search_history_user on search_history(user_id, created_at desc);

create table if not exists favorite_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  url text not null check (url ~* '^https?://'),
  title text not null default '',
  snippet text not null default '',
  source text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, url)
);

-- Used by later phases (alerts, research reports); created now so the schema is complete and protected.
create table if not exists search_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  saved_search_id uuid not null references saved_searches(id) on delete cascade,
  every text not null default 'day' check (every in ('day', 'week', 'manual')),
  last_run_at timestamptz,
  seen_urls text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists research_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  report jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- new user → profile row
create or replace function on_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, email) values (new.id, new.email) on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists omni_on_new_user on auth.users;
create trigger omni_on_new_user after insert on auth.users for each row execute function on_new_user();

-- ---------------------------------------------------------------- delete my account (and, by cascade, all my data)
create or replace function delete_my_account() returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function delete_my_account() from public;
grant execute on function delete_my_account() to authenticated;

-- ---------------------------------------------------------------- row level security: owner only
do $$
declare t text;
begin
  foreach t in array array['profiles','user_preferences','search_folders','saved_searches','search_history','favorite_results','search_alerts','research_reports'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists own_rows on %I', t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- A saved search may only go into the user's own folder; an alert only on the user's own saved search.
create or replace function own_folder_check() returns trigger language plpgsql as $$
begin
  if new.folder_id is not null and not exists (select 1 from search_folders f where f.id = new.folder_id and f.user_id = new.user_id) then
    raise exception 'folder does not belong to this user';
  end if;
  return new;
end $$;
drop trigger if exists saved_folder_owner on saved_searches;
create trigger saved_folder_owner before insert or update on saved_searches for each row execute function own_folder_check();

create or replace function own_alert_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from saved_searches s where s.id = new.saved_search_id and s.user_id = new.user_id) then
    raise exception 'saved search does not belong to this user';
  end if;
  return new;
end $$;
drop trigger if exists alert_owner on search_alerts;
create trigger alert_owner before insert or update on search_alerts for each row execute function own_alert_check();

-- Newer Supabase projects don't open tables to the app automatically. Nothing is opened to signed-out visitors.
grant usage on schema public to authenticated;
grant select, insert, update, delete on profiles, user_preferences, search_folders, saved_searches, search_history, favorite_results, search_alerts, research_reports to authenticated;
revoke all on profiles, user_preferences, search_folders, saved_searches, search_history, favorite_results, search_alerts, research_reports from anon;
