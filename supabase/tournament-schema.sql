create extension if not exists pgcrypto;
create table if not exists public.tournament_matches (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 state jsonb not null,
 admin_key_hash text not null,
 captain_a_hash text not null,
 captain_b_hash text not null
);
alter table public.tournament_matches enable row level security;
revoke all on public.tournament_matches from anon, authenticated;
-- All reads and writes go through the tournament Edge Function using the service role.
