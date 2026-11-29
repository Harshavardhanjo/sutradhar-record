-- Per-browser write key (review finding M5). Each browser sends a random key with every write; the
-- server keeps only its SHA-256 here. The first write claims the project; writes with another key get
-- a 403. Projects synced before this column existed are claimed by the next browser that writes them.
-- The app works with or without this column: it only enforces the key once the column exists.
alter table projects add column if not exists write_key_hash text;

-- let PostgREST see the new column right away
notify pgrst, 'reload schema';
