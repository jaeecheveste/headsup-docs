-- Step 13: alerts — the actual heads-up.
--
-- An alert is created when a deadline enters a warning window:
--   30 days before · 7 days before · 1 day before · on the day · just overdue (up to 3 days late)
-- Only the most urgent window applies, so a deadline added 5 days ahead gets the 7-day alert
-- (not the 30-day one too). Alerts are created
--   • right away when a deadline is added or its date changes (trigger), and
--   • every morning by a pg_cron job, as deadlines move into the next window.
-- New alerts are pushed to the browser with Supabase Realtime.

-- "Today" in the users' time zone (the app is built for Argentina; change it here if needed).
create or replace function public.app_today() returns date
language sql stable
as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- Which window a deadline is in, given the days left; null = no alert.
create or replace function public.alert_threshold(days_left int) returns int
language sql immutable
as $$
  select case
    when days_left < -3  then null  -- long overdue: don't nag
    when days_left < 0   then -1    -- overdue
    when days_left = 0   then 0     -- today
    when days_left = 1   then 1     -- tomorrow
    when days_left <= 7  then 7     -- within a week
    when days_left <= 30 then 30    -- within a month
    else null
  end
$$;

create table public.alerts (
  id            bigserial primary key,
  user_id       uuid   not null references auth.users on delete cascade,
  deadline_id   bigint not null references public.deadlines on delete cascade,
  threshold     int    not null,     -- 30, 7, 1, 0 (today) or -1 (overdue)
  due_date      date   not null,     -- snapshot of the deadline's date when the alert was made
  title         text   not null,
  document_name text,
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  unique (deadline_id, threshold, due_date)   -- never the same alert twice
);

create index alerts_user_created_idx on public.alerts (user_id, created_at desc);

-- ── Generating alerts (server only) ─────────────────────────────────────────

create or replace function public.generate_alerts(p_deadline_id bigint default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  created int;
begin
  insert into alerts (user_id, deadline_id, threshold, due_date, title, document_name)
  select d.user_id, d.id, alert_threshold(d.due_date - app_today()), d.due_date, d.title, doc.name
  from deadlines d
  join documents doc on doc.id = d.document_id
  where (p_deadline_id is null or d.id = p_deadline_id)
    and alert_threshold(d.due_date - app_today()) is not null
  on conflict (deadline_id, threshold, due_date) do nothing;
  get diagnostics created = row_count;
  return created;
end;
$$;

-- Users must not be able to run it (it reads every user's deadlines).
revoke execute on function public.generate_alerts(bigint) from public, anon, authenticated;

-- Alert immediately when a deadline is added or moved; a moved deadline drops its unread alerts.
create or replace function public.deadline_alerts_trigger() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    delete from alerts where deadline_id = new.id and read_at is null;
  end if;
  perform generate_alerts(new.id);
  return new;
end;
$$;
revoke execute on function public.deadline_alerts_trigger() from public, anon, authenticated;

create trigger deadlines_alerts
  after insert or update of due_date on public.deadlines
  for each row execute function public.deadline_alerts_trigger();

-- ── Permissions: read, mark as read and delete your own alerts; nobody inserts by hand ──

alter table public.alerts enable row level security;

create policy "own alerts read"   on public.alerts for select to authenticated using (user_id = (select auth.uid()));
create policy "own alerts update" on public.alerts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own alerts delete" on public.alerts for delete to authenticated using (user_id = (select auth.uid()));

-- Supabase grants every new table to anon/authenticated by default; take that back so the only
-- change a user can make is marking an alert read (column-level grant).
revoke all on public.alerts from anon, authenticated;
grant select, delete on public.alerts to authenticated;
grant update (read_at) on public.alerts to authenticated;

-- ── Realtime: push new alerts to the signed-in user's browser (RLS applies) ──

alter publication supabase_realtime add table public.alerts;

-- ── Daily job: 12:00 UTC = 09:00 in Buenos Aires ────────────────────────────

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('headsup-daily-alerts', '0 12 * * *', 'select public.generate_alerts()');
