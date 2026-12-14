-- Extra contacts on a company (added 2026-12-14, Johnathon: "add 2 contacts to a single company, each with their own email and phone").
-- Paste into Supabase (AWD CRM project) -> SQL Editor -> New query -> Run. Safe to run more than once.
-- Doesn't change any existing lead data. The lead's own owner stays on the lead; these are additional people.
create table if not exists public.lead_contacts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  name text not null,
  title text,
  phone text,
  email text,
  note text
);
create index if not exists lead_contacts_lead_idx on public.lead_contacts(lead_id);

alter table public.lead_contacts enable row level security;
drop policy if exists "signed in only" on public.lead_contacts;
create policy "signed in only" on public.lead_contacts for all to authenticated using (true) with check (true);
notify pgrst, 'reload schema';

-- Check: should show lead_contacts | 0 the first time
select 'lead_contacts' as table_name, count(*) from public.lead_contacts;
