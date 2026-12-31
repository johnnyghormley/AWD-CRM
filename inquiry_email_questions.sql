-- AWD CRM: give questions from the website's question bubble their own alert email (2026-12-31, Johnathon).
-- Before this, a question emailed "New free design request ... You promised a callback within 1 business day".
-- Now it emails "New website question" with the question, their phone or email, and the 12-hour promise.
-- Free design requests and Ray's replies email exactly as before, and Warm leads still send no email
-- (this includes inquiry_email_skip_warm.sql, so that file doesn't need to be run separately).
-- Run once: Supabase -> SQL Editor -> New query -> paste this whole file -> Run. Safe to run more than once.
-- (Changes only the function body; the trigger and the Resend key stay as they are.)

create or replace function public.notify_new_inquiry() returns trigger
language plpgsql security definer set search_path = public, extensions, vault as $$
declare
  api_key text;
  body text;
  row_html text;
  is_question boolean := coalesce(new.source, '') = 'Website question bubble';
  has_phone boolean := coalesce(new.phone, '') ~ '[0-9]';
begin
  -- 2026-12-12 (Johnathon): Warm leads (they said "sure" but never booked a time) are NOT design requests: no email.
  if new.status = 'Warm' then
    return new;
  end if;
  select decrypted_secret into api_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if api_key is null then
    return new;  -- no key saved yet: skip the email, keep the inquiry
  end if;

  row_html :=
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Name</td><td style="padding:6px 0"><b>' || awd_html(new.name) || '</b></td></tr>' ||
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Business</td><td style="padding:6px 0"><b>' || awd_html(new.business) || '</b></td></tr>' ||
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Phone</td><td style="padding:6px 0"><a href="tel:' || regexp_replace(coalesce(new.phone, ''), '[^0-9+]', '', 'g') || '">' || awd_html(new.phone) || '</a></td></tr>' ||
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Type of business</td><td style="padding:6px 0">' || coalesce(nullif(awd_html(new.trade), ''), '—') || '</td></tr>' ||
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Email</td><td style="padding:6px 0">' || coalesce(nullif(awd_html(new.email), ''), '—') || '</td></tr>' ||
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Heard about us</td><td style="padding:6px 0">' || coalesce(nullif(awd_html(new.source), ''), '—') || '</td></tr>' ||
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Current website</td><td style="padding:6px 0">' || coalesce(nullif(awd_html(new.website), ''), 'none') || '</td></tr>' ||
    '<tr><td style="padding:6px 12px 6px 0;color:#6B7280;vertical-align:top">Message</td><td style="padding:6px 0">' || coalesce(nullif(awd_html(new.message), ''), '—') || '</td></tr>';

  if is_question then
    row_html :=
      '<tr><td style="padding:6px 12px 6px 0;color:#6B7280;vertical-align:top">Question</td><td style="padding:6px 0"><b>' || replace(awd_html(new.message), chr(10), '<br>') || '</b></td></tr>' ||
      '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Phone</td><td style="padding:6px 0">' || case when has_phone then '<a href="tel:' || regexp_replace(new.phone, '[^0-9+]', '', 'g') || '">' || awd_html(new.phone) || '</a>' else '—' end || '</td></tr>' ||
      '<tr><td style="padding:6px 12px 6px 0;color:#6B7280">Email</td><td style="padding:6px 0">' || coalesce(nullif(awd_html(new.email), ''), '—') || '</td></tr>';
  end if;

  body := json_build_object(
    'from', 'AWD Website <onboarding@resend.dev>',
    'to', json_build_array('johnny.ghormley@gmail.com'),
    'subject', case when is_question then 'New website question from ' || left(case when has_phone then new.phone else coalesce(new.email, 'a visitor') end, 80)
      else 'New free design request: ' || left(coalesce(new.business, ''), 80) || ' (' || left(coalesce(new.name, ''), 60) || ')' end,
    'html',
      '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1F2937">' ||
      '<h2 style="margin:0 0 4px">' || case when is_question then 'New website question' else 'New free design request' end || '</h2>' ||
      '<p style="margin:0 0 14px;color:#6B7280">' || case when is_question then 'From the question button on awd-houston.site. The site says you will respond within 12 hours.' else 'From the form on awd-houston.site. You promised a callback within 1 business day.' end || '</p>' ||
      '<table style="border-collapse:collapse">' || row_html || '</table>' ||
      '<p style="margin:18px 0 0"><a href="https://awd-crm.vercel.app/#/inquired" style="background:#FACC15;color:#1F2937;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open in the CRM (Inquired)</a></p>' ||
      '</div>'
  )::text;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    body := body::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json')
  );
  return new;
exception when others then
  return new;  -- never block saving an inquiry because of the email
end;
$$;

