-- Single-user schema. Only the server talks to these tables, with the secret key, so row level
-- security is on with no policies: the publishable/anon key can read and write nothing.

create table public.preferences (
  id smallint primary key default 1 check (id = 1),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.venues (
  id text primary key,
  followed boolean not null default false,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.events (
  id text primary key,
  start_at timestamptz not null,
  end_at timestamptz,
  venue_id text references public.venues (id) on delete set null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index events_start_at_idx on public.events (start_at);
create index events_venue_id_idx on public.events (venue_id);

create table public.starred (
  event_id text primary key references public.events (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.feedback (
  event_id text primary key references public.events (id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now()
);

create table public.api_usage (
  source text not null,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  calls integer not null default 0 check (calls >= 0),
  last_run_at timestamptz,
  primary key (source, month)
);

-- Adds to a month's call count atomically, so concurrent runs cannot lose increments.
create function public.record_api_usage(p_source text, p_month text, p_calls integer, p_ran_at timestamptz)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.api_usage (source, month, calls, last_run_at)
  values (p_source, p_month, p_calls, p_ran_at)
  on conflict (source, month)
  do update set calls = public.api_usage.calls + excluded.calls, last_run_at = excluded.last_run_at;
$$;
revoke execute on function public.record_api_usage(text, text, integer, timestamptz) from public, anon, authenticated;

alter table public.preferences enable row level security;
alter table public.venues enable row level security;
alter table public.events enable row level security;
alter table public.starred enable row level security;
alter table public.feedback enable row level security;
alter table public.api_usage enable row level security;
