-- Sutradhar Record schema (FOUNDATION §7). All access goes through server routes
-- using the service role; RLS is enabled with no policies, so anon keys can't read or write.

create table if not exists projects (
  id uuid primary key,
  title text not null default 'Untitled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  share_slug text unique,
  is_demo boolean not null default false,
  confusions jsonb not null default '[]'::jsonb
);

create table if not exists briefs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  raw_text text not null,
  source text not null check (source in ('paste','upload','voice')),
  created_at timestamptz not null default now()
);

create table if not exists must_say_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  json jsonb not null
);

create table if not exists beats (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  idx int not null,
  json jsonb not null
);

create table if not exists takes (
  id uuid primary key,
  project_id uuid not null references projects(id) on delete cascade,
  idx int not null,
  parent_take_id uuid null references takes(id) on delete set null,
  video_path text null,
  transcript jsonb,
  coverage jsonb,
  started_at timestamptz,
  ended_at timestamptz
);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  json jsonb not null,
  share_slug text unique not null,
  created_at timestamptz not null default now()
);

create table if not exists asr_confusions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  heard text not null,
  canonical text not null
);

create index if not exists briefs_project on briefs(project_id);
create index if not exists items_project on must_say_items(project_id);
create index if not exists beats_project on beats(project_id);
create index if not exists takes_project on takes(project_id);
create index if not exists reports_project on reports(project_id);

alter table projects enable row level security;
alter table briefs enable row level security;
alter table must_say_items enable row level security;
alter table beats enable row level security;
alter table takes enable row level security;
alter table reports enable row level security;
alter table asr_confusions enable row level security;

-- Public bucket for the 5-second proof snippets (only uploaded when the creator taps Share proof).
insert into storage.buckets (id, name, public)
values ('snippets', 'snippets', true)
on conflict (id) do nothing;
