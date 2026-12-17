create extension if not exists pgcrypto;

create table if not exists public.tournament_matches (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  state jsonb not null,
  captain_a_hash text not null,
  captain_b_hash text not null
);

-- Safe migration from the earlier admin/server prototype.
alter table public.tournament_matches
  add column if not exists updated_at timestamptz not null default now();
alter table public.tournament_matches
  drop column if exists admin_key_hash;

alter table public.tournament_matches enable row level security;
revoke all on public.tournament_matches from anon, authenticated;

-- Public match creation is allowed through the Edge Function, with a small
-- per-IP-hash rate limit. Raw IP addresses are never stored.
create table if not exists public.tournament_create_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null,
  attempts integer not null default 0
);
alter table public.tournament_create_limits enable row level security;
revoke all on public.tournament_create_limits from anon, authenticated;

create or replace function public.allow_tournament_create(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_attempts integer;
begin
  insert into public.tournament_create_limits(ip_hash, window_started_at, attempts)
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
    set window_started_at = case
          when public.tournament_create_limits.window_started_at < now() - interval '10 minutes'
          then now()
          else public.tournament_create_limits.window_started_at
        end,
        attempts = case
          when public.tournament_create_limits.window_started_at < now() - interval '10 minutes'
          then 1
          else public.tournament_create_limits.attempts + 1
        end
  returning attempts into current_attempts;

  return current_attempts <= 8;
end;
$$;

create or replace function public.apply_tournament_move(
  p_match_id uuid,
  p_expected_action_count integer,
  p_state jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tournament_matches
     set state = p_state,
         updated_at = now()
   where id = p_match_id
     and jsonb_array_length(state->'actions') = p_expected_action_count;

  return found;
end;
$$;

revoke all on function public.allow_tournament_create(text) from public, anon, authenticated;
revoke all on function public.apply_tournament_move(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.allow_tournament_create(text) to service_role;
grant execute on function public.apply_tournament_move(uuid, integer, jsonb) to service_role;
