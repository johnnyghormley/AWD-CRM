-- 30-minute meeting reminder texts (2026-12-02). Paste into Supabase (AWD CRM project) → SQL Editor → New query → Run once.
-- Safe to run more than once. It:
--   1) adds meetings.reminder_sent_at (set when the reminder goes out; moving a meeting clears it so the new time gets one),
--   2) makes a random secret inside Supabase Vault that only the server can read (nobody ever sees or types it),
--   3) schedules a pg_cron job that calls https://awd-crm.vercel.app/api/meetings/remind every 5 minutes with that secret.
-- The endpoint itself decides what to send (see api/meetings/remind.js). Until its LIVE switch is on it sends nothing.

-- 1) Column + reset when the time changes
alter table public.meetings add column if not exists reminder_sent_at timestamptz;

create or replace function public.meetings_reminder_reset() returns trigger language plpgsql as $$
begin
  if new.starts_at is distinct from old.starts_at then new.reminder_sent_at := null; end if;
  return new;
end $$;
drop trigger if exists meetings_reminder_reset on public.meetings;
create trigger meetings_reminder_reset before update on public.meetings for each row execute function public.meetings_reminder_reset();

-- Meetings already in the past never get one.
update public.meetings set reminder_sent_at = now() where reminder_sent_at is null and starts_at < now();

-- 2) Secret in Vault, readable only by the server (service role)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'reminder_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'reminder_cron_secret');
  end if;
end $$;

create or replace function public.reminder_cron_secret() returns text language sql security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret' limit 1;
$$;
revoke all on function public.reminder_cron_secret() from public, anon, authenticated;
grant execute on function public.reminder_cron_secret() to service_role;

-- 3) Every 5 minutes
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('awd-meeting-reminders') where exists (select 1 from cron.job where jobname = 'awd-meeting-reminders');
select cron.schedule('awd-meeting-reminders', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://awd-crm.vercel.app/api/meetings/remind',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || public.reminder_cron_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$job$);

notify pgrst, 'reload schema';

-- Check: should show the job, and reminder_sent_at in the column list
select jobname, schedule, active from cron.job where jobname = 'awd-meeting-reminders';
select column_name from information_schema.columns where table_schema = 'public' and table_name = 'meetings' and column_name = 'reminder_sent_at';
