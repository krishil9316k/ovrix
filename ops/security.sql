-- =====================================================================
-- Ovrix security hardening. Run AFTER ops/schema.sql and ops/schema-vercel.sql,
-- in the Supabase SQL editor of the "ovrix" project. Safe to re-run.
--   1. rate_limits + rl_hit(): server-side rate limiting for /api/ai and /api/transcribe
--      (stops strangers from running up the Gemini bill)
--   2. leads: field size limits + spam limits on the public "Send brief" form
--   3. payments: allow the 'dispute' kind (chargeback alerts)
-- =====================================================================

-- ---- 1. rate limiting (only the server's secret key can use it) ----
create table if not exists public.rate_limits (
  key          text primary key,          -- e.g. "ai:ip:<sha256>" or "ai:day:2026-12-11"
  hits         integer not null default 0,
  window_start timestamptz not null default now()
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant all on public.rate_limits to service_role;

-- Counts one hit for p_key. Returns true if allowed, false if over p_max within p_window_sec.
create or replace function public.rl_hit(p_key text, p_max integer, p_window_sec integer)
returns boolean
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.rate_limits as r (key, hits, window_start)
  values (p_key, 1, now())
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_sec) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_sec) then now() else r.window_start end
  returning hits into n;
  return n <= p_max;
end $$;
revoke all on function public.rl_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rl_hit(text, integer, integer) to service_role;

-- old counters are cleaned up every night (02:00 UTC)
select cron.unschedule(jobid) from cron.job where jobname = 'ovrix-rl-cleanup';
select cron.schedule('ovrix-rl-cleanup', '0 2 * * *',
  $$ delete from public.rate_limits where window_start < now() - interval '2 days' $$);

-- ---- 2. the public brief form: size limits + spam limits ----
create or replace function public.leads_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare per_email integer; per_hour integer;
begin
  -- size limits (a normal brief is far below these)
  if length(coalesce(new.name,''))     > 120
  or length(coalesce(new.email,''))    > 200
  or length(coalesce(new.service,''))  > 120
  or length(coalesce(new.budget,''))   > 60
  or length(coalesce(new.timeline,'')) > 60
  or length(coalesce(new.source,''))   > 80
  or length(coalesce(new.message,''))  > 4000
  or length(coalesce(new.page,''))     > 200 then
    raise exception 'brief too long' using errcode = '22001';
  end if;
  if new.email is null or new.email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'bad email' using errcode = '22023';
  end if;
  -- spam limits: 3 briefs per email per hour, 30 briefs in total per hour
  select count(*) into per_email from public.leads
    where lower(email) = lower(new.email) and created_at > now() - interval '1 hour';
  select count(*) into per_hour from public.leads
    where created_at > now() - interval '1 hour';
  if per_email >= 3 or per_hour >= 30 then
    raise exception 'too many briefs, try again later' using errcode = '54000';
  end if;
  return new;
end $$;
revoke all on function public.leads_guard() from public, anon, authenticated;
drop trigger if exists leads_guard on public.leads;
create trigger leads_guard before insert on public.leads for each row execute function public.leads_guard();

-- ---- 3. payments: chargeback / dispute alerts are stored too ----
comment on column public.payments.kind is 'payment | refund | dispute';
