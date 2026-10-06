-- Paper Garden: the table paper planes travel through.
-- Run this once in the Supabase SQL editor (or let Bolt run it as a migration).
--
-- Planes only ever carry a message number (from a fixed list in the game),
-- a creature name, a colour and two 6-digit garden codes. No free text and
-- no personal data, so anyone may send and read them.

create table if not exists public.planes (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  from_code text not null check (from_code ~ '^[0-9]{6}$'),
  to_code text check (to_code is null or to_code ~ '^[0-9]{6}$'),
  message smallint not null check (message between 0 and 15),
  creature text not null check (creature ~ '^[a-z]{1,16}$'),
  color integer not null check (color between 0 and 16777215),
  claimed_by text check (claimed_by is null or claimed_by ~ '^[0-9]{6}$')
);

create index if not exists planes_to_code on public.planes (to_code, id);
create index if not exists planes_unclaimed on public.planes (id) where to_code is null and claimed_by is null;

alter table public.planes enable row level security;

-- Anyone can throw a plane (but not pre-claim it).
drop policy if exists "send planes" on public.planes;
create policy "send planes" on public.planes
  for insert to anon with check (claimed_by is null);

-- Anyone can look for planes addressed to them or thrown to "anyone".
drop policy if exists "read planes" on public.planes;
create policy "read planes" on public.planes
  for select to anon using (true);

-- Catching a plane thrown to "anyone": only unclaimed ones, only once.
drop policy if exists "catch planes" on public.planes;
create policy "catch planes" on public.planes
  for update to anon
  using (to_code is null and claimed_by is null)
  with check (claimed_by is not null);

-- The only column a player may ever change is claimed_by.
revoke update on public.planes from anon;
grant update (claimed_by) on public.planes to anon;
