-- Freelance (2026-12-31): Johnathon's contract work for individuals, shown on the admin-only Sales → Freelance tab.
-- Paste into Supabase (AWD CRM project) → SQL Editor → New query → Run. Safe to run more than once.
create table if not exists public.freelance_jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  client text not null,
  work text,                                      -- what the job is
  status text not null default 'Not started' check (status in ('Not started', 'Working', 'Waiting for payment', 'Paid')),
  amount numeric check (amount >= 0),             -- total price ($); empty = not agreed yet
  due_date date,
  paid_on date,                                   -- set when the job is marked Paid
  phone text,
  email text,
  link text,
  notes text
);

drop trigger if exists freelance_touch on public.freelance_jobs;
create trigger freelance_touch before update on public.freelance_jobs for each row execute function public.touch_updated_at();

-- Admins only, like Deals. Employees can't read or change these, even outside the app.
alter table public.freelance_jobs enable row level security;
drop policy if exists "admins only" on public.freelance_jobs;
create policy "admins only" on public.freelance_jobs for all to authenticated using (public.is_crm_admin()) with check (public.is_crm_admin());
revoke all on public.freelance_jobs from anon;
notify pgrst, 'reload schema';

-- Check: should show freelance_jobs | 0 the first time
select 'freelance_jobs' as table_name, count(*) from public.freelance_jobs;
