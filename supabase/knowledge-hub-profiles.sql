-- KNOWLEDGE HUB profile table, automatic profile creation, and per-user access
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text not null default 'Tanuló',
  xp integer not null default 0,
  answered integer not null default 0,
  correct integer not null default 0,
  progress jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Create a profile row automatically whenever a new account is registered.
create or replace function public.handle_new_knowledge_hub_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Tanuló')
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_knowledge_hub_user_created on auth.users;
create trigger on_knowledge_hub_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_knowledge_hub_user();


-- Explicit Data API privileges for the authenticated client.
grant usage on schema public to authenticated;
grant select, insert, update on table public.profiles to authenticated;
