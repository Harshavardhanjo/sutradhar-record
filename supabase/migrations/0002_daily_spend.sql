-- Global daily spend counter for the public demo (cost review F3). NOT applied automatically:
-- lib/budget.ts fails open (per-instance counter only) until this is run against the database.
-- Access is service-role only, like every other table (RLS on, no policies).

create table if not exists daily_spend (
  day date primary key,
  calls bigint not null default 0,
  usd numeric(12, 6) not null default 0,
  updated_at timestamptz not null default now()
);

alter table daily_spend enable row level security;

-- Atomic add; returns the day's running totals so each server instance learns the global spend.
create or replace function oncue_spend_add(p_day date, p_calls bigint, p_usd numeric)
returns table (calls bigint, usd numeric)
language sql
security definer
set search_path = public
as $$
  insert into daily_spend as d (day, calls, usd, updated_at)
  values (p_day, p_calls, p_usd, now())
  on conflict (day) do update
    set calls = d.calls + excluded.calls,
        usd = d.usd + excluded.usd,
        updated_at = now()
  returning d.calls, d.usd;
$$;

revoke all on function oncue_spend_add(date, bigint, numeric) from public, anon, authenticated;
