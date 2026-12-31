-- Stripe payments in the CRM (2026-12-31). Run once in Supabase → SQL Editor → New query → Run, after roles.sql. Safe to re-run.
-- Filled in by app/api/stripe/webhook.js when someone pays, a monthly payment goes through or fails, a plan is canceled, or money is refunded.
-- No card or bank details are ever stored here.
create table if not exists public.stripe_payments (
  id text primary key,                       -- Stripe's own id (cs_..., in_..., sub_...:canceled), so nothing is recorded twice
  created_at timestamptz not null default now(),
  happened_at timestamptz not null default now(),
  kind text not null,                        -- first, monthly, monthly_failed, canceled, ending, refund
  status text not null,                      -- paid, pending (bank payment clearing), failed, info
  lead_id uuid references public.leads(id) on delete set null,
  matched_by text,                           -- link, customer, email, phone, hand
  package text,                              -- key in payments.js, e.g. new_website
  label text,
  detail text,
  upfront numeric,
  monthly numeric,
  amount numeric,                            -- what was actually charged, card fee included
  customer_id text,
  subscription_id text,
  payment_intent text,
  payer_name text,
  payer_email text,
  payer_phone text,
  payer_business text,
  applied text,                              -- the status already written to the contact's history
  handled boolean not null default false     -- "Got it" was clicked, or it fixed itself
);
create index if not exists stripe_payments_lead_idx on public.stripe_payments(lead_id);
create index if not exists stripe_payments_customer_idx on public.stripe_payments(customer_id);
create index if not exists stripe_payments_sub_idx on public.stripe_payments(subscription_id);

-- Admins only, like Deals. The webhook uses the secret key, which skips these rules.
alter table public.stripe_payments enable row level security;
drop policy if exists "admins only" on public.stripe_payments;
create policy "admins only" on public.stripe_payments for all to authenticated using (public.is_crm_admin()) with check (public.is_crm_admin());
notify pgrst, 'reload schema';
