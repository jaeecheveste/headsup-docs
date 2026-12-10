-- Step 14: email alerts.
--
-- Every 10 minutes a pg_cron job checks for alerts that haven't been emailed yet. Only if there
-- are some does it call the `send-alerts` Edge Function (with pg_net), which sends one email per
-- user listing their new alerts. Alerts already read in the app, older than 2 days, or of users
-- who turned emails off are skipped.
--
-- The function's URL and the service role key live in Supabase Vault (encrypted), never in this
-- file: set them once with `select public.configure_alert_emails('<project url>', '<service role key>')`
-- (locally `npm run db:reset` does it for you).

create extension if not exists pg_net with schema extensions;

-- Per-user email preference. No row = emails on.
create table public.email_settings (
  user_id       uuid primary key default auth.uid() references auth.users on delete cascade,
  alerts_email  boolean not null default true,
  last_test_at  timestamptz,                   -- "Send test email" rate limit (server-side)
  updated_at    timestamptz not null default now()
);

alter table public.email_settings enable row level security;
create policy "own email settings" on public.email_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.email_settings from anon, authenticated;
grant select on public.email_settings to authenticated;
grant insert (user_id, alerts_email, updated_at), update (alerts_email, updated_at) on public.email_settings to authenticated;

alter table public.alerts add column emailed_at timestamptz;

create index alerts_email_pending_idx on public.alerts (created_at) where emailed_at is null and read_at is null;

-- Alerts waiting for an email (shared by the cheap check and the claim below).
create or replace view public.pending_email_alerts
with (security_invoker = true) as
  select a.*
  from public.alerts a
  left join public.email_settings s on s.user_id = a.user_id
  where a.emailed_at is null
    and a.read_at is null
    and a.created_at > now() - interval '2 days'
    and coalesce(s.alerts_email, true);
revoke all on public.pending_email_alerts from public, anon, authenticated;

-- Called by send-alerts: marks pending alerts as emailed and returns them with the user's address.
-- Marking first means two overlapping runs can never send the same alert twice.
create or replace function public.claim_email_alerts(max_alerts int default 200)
returns table (id bigint, user_id uuid, email text, threshold int, due_date date, title text, document_name text)
language sql
security definer
set search_path = public
as $$
  with picked as (
    select p.id from pending_email_alerts p order by p.created_at limit max_alerts
  ), claimed as (
    update alerts a set emailed_at = now()
    from picked
    where a.id = picked.id and a.emailed_at is null
    returning a.id, a.user_id, a.threshold, a.due_date, a.title, a.document_name
  )
  select c.id, c.user_id, u.email::text, c.threshold, c.due_date, c.title, c.document_name
  from claimed c join auth.users u on u.id = c.user_id
  where u.email is not null
$$;

-- If sending fails, put the alerts back so the next run retries them.
create or replace function public.release_email_alerts(ids bigint[])
returns void
language sql
security definer
set search_path = public
as $$ update alerts set emailed_at = null where id = any(ids) $$;

revoke execute on function public.claim_email_alerts(int), public.release_email_alerts(bigint[])
  from public, anon, authenticated;
grant execute on function public.claim_email_alerts(int), public.release_email_alerts(bigint[]) to service_role;

-- Store the function URL + service role key in Vault (service role / SQL editor only).
create or replace function public.configure_alert_emails(project_url text, service_role_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  sid uuid;
  pair record;
begin
  for pair in select * from (values ('headsup_project_url', project_url), ('headsup_service_role_key', service_role_key)) v(n, s) loop
    select id into sid from vault.secrets where name = pair.n;
    if sid is null then
      perform vault.create_secret(pair.s, pair.n);
    else
      perform vault.update_secret(sid, pair.s);
    end if;
  end loop;
end;
$$;
revoke execute on function public.configure_alert_emails(text, text) from public, anon, authenticated;
grant execute on function public.configure_alert_emails(text, text) to service_role;

-- What the cron job runs: does nothing unless there is something to send. Returns the pg_net request id.
create or replace function public.dispatch_email_alerts()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  url text;
  key text;
begin
  if not exists (select 1 from pending_email_alerts) then
    return null;
  end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'headsup_project_url';
  select decrypted_secret into key from vault.decrypted_secrets where name = 'headsup_service_role_key';
  if url is null or key is null then
    raise notice 'email alerts: run public.configure_alert_emails(url, key) first';
    return null;
  end if;
  return net.http_post(
    url := url || '/functions/v1/send-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;
revoke execute on function public.dispatch_email_alerts() from public, anon, authenticated;

select cron.schedule('headsup-email-alerts', '*/10 * * * *', 'select public.dispatch_email_alerts()');

-- The smoke test (service role) may run the dispatcher by hand.
grant execute on function public.dispatch_email_alerts() to service_role;
