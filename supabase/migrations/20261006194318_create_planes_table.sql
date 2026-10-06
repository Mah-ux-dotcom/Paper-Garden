/*
# Create planes table — Paper Garden

1. Purpose
   Stores paper planes that players throw to each other. Each plane carries a
   message number (from a fixed in-game list), a creature name, a colour, and
   two 6-digit garden codes (sender and optional recipient). No free text and
   no personal data, so the table is intentionally public (no auth required).

2. New Table: public.planes
   - id            (bigint, auto-incrementing primary key)
   - created_at    (timestamptz, defaults to now())
   - from_code     (text, NOT NULL, 6-digit numeric — sender's garden code)
   - to_code       (text, nullable, 6-digit numeric — recipient's garden code, null = "anyone")
   - message       (smallint, NOT NULL, 0–15 — index into fixed message list)
   - creature      (text, NOT NULL, lowercase letters only, max 16 chars)
   - color         (integer, NOT NULL, 0–16777215 — 24-bit RGB)
   - claimed_by    (text, nullable, 6-digit numeric — who caught an "anyone" plane)

3. Indexes
   - planes_to_code    on (to_code, id) — fast lookup by recipient code
   - planes_unclaimed  on (id) WHERE to_code IS NULL AND claimed_by IS NULL — fast "catch" queries

4. Security — Row Level Security enabled
   - INSERT ("send planes"):  anon can insert, but only if claimed_by is null (no pre-claiming)
   - SELECT ("read planes"):  anon can read all planes (public data)
   - UPDATE ("catch planes"): anon can update only unclaimed "anyone" planes, and only to set claimed_by
   - Column-level: anon can only UPDATE the claimed_by column (revoked broad update, granted single column)

5. Notes
   - This is a no-auth (single-tenant) app — all policies target TO anon.
   - Idempotent: uses IF NOT EXISTS for table and indexes, DROP IF EXISTS for policies.
*/

CREATE TABLE IF NOT EXISTS public.planes (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  from_code text not null check (from_code ~ '^[0-9]{6}$'),
  to_code text check (to_code is null or to_code ~ '^[0-9]{6}$'),
  message smallint not null check (message between 0 and 15),
  creature text not null check (creature ~ '^[a-z]{1,16}$'),
  color integer not null check (color between 0 and 16777215),
  claimed_by text check (claimed_by is null or claimed_by ~ '^[0-9]{6}$')
);

CREATE INDEX IF NOT EXISTS planes_to_code ON public.planes (to_code, id);
CREATE INDEX IF NOT EXISTS planes_unclaimed ON public.planes (id) WHERE to_code IS NULL AND claimed_by IS NULL;

ALTER TABLE public.planes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "send planes" ON public.planes;
CREATE POLICY "send planes" ON public.planes
  FOR INSERT TO anon WITH CHECK (claimed_by IS NULL);

DROP POLICY IF EXISTS "read planes" ON public.planes;
CREATE POLICY "read planes" ON public.planes
  FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "catch planes" ON public.planes;
CREATE POLICY "catch planes" ON public.planes
  FOR UPDATE TO anon
  USING (to_code IS NULL AND claimed_by IS NULL)
  WITH CHECK (claimed_by IS NOT NULL);

REVOKE UPDATE ON public.planes FROM anon;
GRANT UPDATE (claimed_by) ON public.planes TO anon;
