// Stripe → CRM (2026-12-31). Shared by api/stripe/webhook.js and api/stripe/assign.js. Files starting with _ aren't routes.
// Needs in Vercel: STRIPE_WEBHOOK_SECRET (whsec_..., from the webhook's page in Stripe) and SUPABASE_SECRET_KEY (already there for texts).
// The CRM never needs the Stripe secret key itself. Values are never printed or logged.
const crypto = require("crypto");
const { env } = require("./_lib");
const { sdb } = require("./_sms");
const LINKS = require("./_stripe_links.json"); // payment link id → package, written by sync/stripe_setup.py

// Stripe-Signature: t=<time>,v1=<hex HMAC-SHA256 of "time.body">; more than one v1 while a secret is being rolled.
function verified(header, body, now = Date.now()) {
  const secret = env("STRIPE_WEBHOOK_SECRET");
  const parts = String(header || "").split(",").map((p) => p.trim().split("="));
  const t = (parts.find(([k]) => k === "t") || [])[1];
  if (!secret || !/^\d+$/.test(t || "") || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const want = Buffer.from(crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
  return parts.some(([k, v]) => k === "v1" && v && v.length === want.length && crypto.timingSafeEqual(Buffer.from(v), want));
}

const q = encodeURIComponent;
const usable = (v) => v && !/^(unknown|none|none found|n\/a|not found)$/i.test(String(v).trim());
const usd = (cents) => Math.round(Number(cents || 0)) / 100;
const money = (n) => "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const iso = (s) => new Date((s || Date.now() / 1000) * 1000).toISOString();
const idOf = (x) => (x && typeof x === "object" ? x.id : x) || null;
const centralToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const exact = (v) => q(String(v).trim().replace(/[\\%_]/g, "\\$&")); // ilike without wildcards
// The same Stripe event always gives the same history id, so a repeated delivery can't add a second entry.
const uuidFor = (s) => { const h = crypto.createHash("sha256").update("awd-crm:" + s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

// ---------- which contact is this? ----------
async function findLead(row, ref) {
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ref || "")) {
    const l = await sdb(`leads?select=id&id=eq.${ref}`);
    if (l.length) return [l[0].id, "link"];
  }
  for (const [col, v] of [["subscription_id", row.subscription_id], ["payment_intent", row.payment_intent], ["customer_id", row.customer_id]]) {
    if (!v) continue;
    const r = await sdb(`stripe_payments?select=lead_id&${col}=eq.${q(v)}&lead_id=not.is.null&order=happened_at.desc&limit=1`);
    if (r.length) return [r[0].lead_id, "customer"];
  }
  // Only a single match counts; two contacts with the same email or phone are left for Johnathon to pick.
  if (row.payer_email) {
    const l = await sdb(`leads?select=id&owner_email=ilike.${exact(row.payer_email)}&limit=2`);
    if (l.length === 1) return [l[0].id, "email"];
  }
  const d = String(row.payer_phone || "").replace(/\D/g, "").slice(-10);
  if (d.length === 10) {
    const p = `*${d.slice(0, 3)}*${d.slice(3, 6)}*${d.slice(6)}*`;
    const l = (await sdb(`leads?select=id,owner_phone,business_phone&or=(owner_phone.ilike.${q(p)},business_phone.ilike.${q(p)})&limit=20`))
      .filter((x) => [x.owner_phone, x.business_phone].some((v) => String(v || "").replace(/\D/g, "").slice(-10) === d));
    if (l.length === 1) return [l[0].id, "phone"];
  }
  return [null, null];
}

// ---------- Stripe event → one row (or null = nothing to record) ----------
function toRow(ev) {
  const o = ev.data.object, base = { happened_at: iso(ev.created) };
  if (/^checkout\.session\.(completed|async_payment_succeeded|async_payment_failed)$/.test(ev.type)) {
    if (!o.payment_link) return null; // not one of the CRM's payment links
    const pkg = LINKS[idOf(o.payment_link)] || { key: null, label: "Stripe payment", detail: `${money(usd(o.amount_total))} paid`, upfront: usd(o.amount_total), monthly: 0 };
    const c = o.customer_details || {}, biz = (o.custom_fields || []).find((f) => f.key === "business");
    return { ...base, id: o.id, kind: "first", ref: o.client_reference_id,
      status: ev.type.endsWith("failed") ? "failed" : ev.type.endsWith("succeeded") || o.payment_status !== "unpaid" ? "paid" : "pending",
      package: pkg.key, label: pkg.label, detail: pkg.detail, upfront: pkg.upfront, monthly: pkg.monthly, amount: usd(o.amount_total),
      customer_id: idOf(o.customer), subscription_id: idOf(o.subscription), payment_intent: idOf(o.payment_intent),
      payer_name: c.name || null, payer_email: c.email || null, payer_phone: c.phone || null, payer_business: (biz && biz.text && biz.text.value) || null };
  }
  if (ev.type === "invoice.paid" || ev.type === "invoice.payment_failed") {
    // The first invoice of a plan belongs to the checkout above; only the monthly renewals are recorded here.
    if (o.billing_reason !== "subscription_cycle") return null;
    const failed = ev.type === "invoice.payment_failed";
    if (!failed && !o.amount_paid) return null;
    const sub = o.subscription || (o.parent && o.parent.subscription_details && o.parent.subscription_details.subscription);
    return { ...base, id: failed ? o.id + ":failed" : o.id, kind: failed ? "monthly_failed" : "monthly", status: failed ? "failed" : "paid",
      label: "Monthly payment", amount: usd(failed ? o.amount_due : o.amount_paid), customer_id: idOf(o.customer), subscription_id: idOf(sub),
      payer_name: o.customer_name || null, payer_email: o.customer_email || null, payer_phone: o.customer_phone || null };
  }
  if (ev.type === "customer.subscription.deleted")
    return { ...base, id: o.id + ":canceled", kind: "canceled", status: "info", label: "Monthly plan canceled", customer_id: idOf(o.customer), subscription_id: o.id };
  if (ev.type === "customer.subscription.updated") {
    const was = (ev.data.previous_attributes || {});
    if (!("cancel_at_period_end" in was || "cancel_at" in was) || !(o.cancel_at_period_end || o.cancel_at)) return null;
    return { ...base, id: `${o.id}:ending:${o.cancel_at || ev.created}`, kind: "ending", status: "info", label: "Monthly plan set to cancel", detail: o.cancel_at ? "Ends " + iso(o.cancel_at).slice(0, 10) : null, customer_id: idOf(o.customer), subscription_id: o.id };
  }
  if (ev.type === "charge.refunded") {
    const b = o.billing_details || {};
    return { ...base, id: `${o.id}:refund:${o.amount_refunded}`, kind: "refund", status: "info", label: o.refunded ? "Full refund" : "Partial refund", amount: usd(o.amount_refunded),
      customer_id: idOf(o.customer), payment_intent: idOf(o.payment_intent), payer_name: b.name || null, payer_email: b.email || null, payer_phone: b.phone || null };
  }
  return null;
}

// ---------- write it to the contact ----------
const log = (lead_id, key, kind, note) => sdb("activities?on_conflict=id", { method: "POST", prefer: "resolution=ignore-duplicates",
  body: { id: uuidFor(key), lead_id, kind, note, created_by: "Stripe" } });

async function applyFirstPaid(r) {
  const lead = (await sdb(`leads?select=id,business_name,website,next_step&id=eq.${r.lead_id}`))[0];
  if (!lead) return;
  const now = new Date().toISOString(), what = `${r.label}, ${r.detail}`;
  // Already marked paid by hand? Then only note that Stripe agrees.
  const marks = (await sdb(`activities?select=id,note&lead_id=eq.${r.lead_id}&kind=eq.Payment&order=created_at.desc&limit=50`))
    .filter((a) => /^(Paid|Not paid): /.test(a.note || "") && a.note.replace(/^(Paid|Not paid): /, "").startsWith(r.label + ", "));
  const mine = uuidFor(r.id + ":paid");
  if (marks[0] && /^Paid: /.test(marks[0].note) && marks[0].id !== mine) await log(r.lead_id, r.id + ":confirmed", "Note", `Stripe confirmed the payment: ${money(r.amount)} charged (${r.label}).`);
  else {
    await log(r.lead_id, r.id + ":paid", "Payment", `Paid: ${what}`);
    if (Number(r.amount) !== Number(r.upfront || r.monthly)) await log(r.lead_id, r.id + ":charged", "Note", `Stripe charged ${money(r.amount)} in total (includes any card fee).`);
  }

  const planOnly = !Number(r.upfront) && Number(r.monthly) > 0; // e.g. $100/month added to someone who already paid for the site
  const price = planOnly ? { monthly: r.monthly } : { upfront: r.upfront, monthly: r.monthly };
  const deals = await sdb(`deals?select=id,stage&lead_id=eq.${r.lead_id}&order=updated_at.desc`);
  const open = deals.find((d) => !["Won", "Lost"].includes(d.stage)), won = deals.find((d) => d.stage === "Won");
  if (open) await sdb(`deals?id=eq.${open.id}`, { method: "PATCH", body: { stage: "Won", package: r.label, upfront: r.upfront || 0, monthly: r.monthly || 0, updated_at: now, closed_at: now } });
  else if (won && planOnly) await sdb(`deals?id=eq.${won.id}`, { method: "PATCH", body: { ...price, updated_at: now } });
  else if (!won) await sdb("deals", { method: "POST", body: { lead_id: r.lead_id, stage: "Won", package: r.label, upfront: r.upfront || 0, monthly: r.monthly || 0, updated_at: now, closed_at: now } });

  const ds = await sdb(`designs?select=id,status&business=ilike.${exact(lead.business_name)}&limit=2`);
  if (ds.length === 1) await sdb(`designs?id=eq.${ds[0].id}`, { method: "PATCH", body: { ...price, ...(!planOnly && r.package ? { pkg: r.package } : {}), ...(["building", "sent", "approved"].includes(ds[0].status) ? { status: "paid" } : {}), updated_at: now } });

  // New Website includes the web address: put buying it on today's Tasks.
  if (/^new_website/.test(r.package || "") && !usable(lead.website)) {
    const step = "Paid on Stripe: buy their domain and put the site live";
    if (lead.next_step !== step) {
      await sdb(`leads?id=eq.${r.lead_id}`, { method: "PATCH", body: { next_step: step, follow_up_date: centralToday() } });
      await log(r.lead_id, r.id + ":domain", "Note", `Task added: ${step}.${usable(lead.next_step) ? ` (Next step was: ${lead.next_step})` : ""}`);
    }
  }
}

async function apply(r) {
  if (!r.lead_id || r.applied === r.status) return;
  const id = r.lead_id, k = `${r.id}:${r.status}`;
  if (r.kind === "first" && r.status === "paid") await applyFirstPaid(r);
  else if (r.kind === "first" && r.status === "pending") await log(id, k, "Note", `Bank payment started on Stripe: ${r.label}, ${money(r.amount)}. It's marked paid when the money clears (a few business days).`);
  else if (r.kind === "first") await log(id, k, "Note", `Bank payment FAILED on Stripe: ${r.label}, ${money(r.amount)}. Not paid; send the link again.`);
  else if (r.kind === "monthly") await log(id, k, "Payment", `Monthly payment received: ${money(r.amount)}`);
  else if (r.kind === "monthly_failed") await log(id, k, "Payment", `Monthly payment FAILED: ${money(r.amount)}. Stripe may try again on its own.`);
  else if (r.kind === "refund") await log(id, k, "Payment", `${r.label} on Stripe: ${money(r.amount)}`);
  else await log(id, k, "Note", `${r.label} on Stripe.${r.detail ? " " + r.detail + "." : ""}`);
  await sdb(`stripe_payments?id=eq.${q(r.id)}`, { method: "PATCH", body: { applied: r.status } });
}

async function handle(ev) {
  if (!ev.livemode) return "test event ignored";
  const row = toRow(ev);
  if (!row) return "nothing to record";
  const { ref, ...rec } = row;
  let old = (await sdb(`stripe_payments?select=*&id=eq.${q(rec.id)}`))[0];
  if (old && ["paid", "failed"].includes(old.status) && rec.status === "pending") return "already settled"; // events can arrive out of order
  const [lead_id, matched_by] = old && old.lead_id ? [old.lead_id, old.matched_by] : await findLead(rec, ref);
  const saved = (await sdb("stripe_payments?on_conflict=id", { method: "POST", prefer: "resolution=merge-duplicates,return=representation", body: { ...rec, lead_id, matched_by } }))[0];
  await apply(saved);
  // A renewal that finally went through clears its own failure warning.
  if (rec.kind === "monthly") await sdb(`stripe_payments?id=eq.${q(rec.id + ":failed")}`, { method: "PATCH", body: { handled: true } });
  return lead_id ? "recorded" : "recorded, no contact matched";
}

// Johnathon picked the contact for a payment: use it for everything from the same customer.
async function assign(id, leadId) {
  const r = (await sdb(`stripe_payments?select=*&id=eq.${q(id)}`))[0];
  if (!r) throw new Error("That payment isn't there anymore.");
  if (r.lead_id) throw new Error("That payment already belongs to a contact.");
  const same = r.customer_id ? await sdb(`stripe_payments?select=*&customer_id=eq.${q(r.customer_id)}&lead_id=is.null&order=happened_at`) : [r];
  for (const x of same) {
    await sdb(`stripe_payments?id=eq.${q(x.id)}`, { method: "PATCH", body: { lead_id: leadId, matched_by: "hand" } });
    await apply({ ...x, lead_id: leadId });
  }
  return same.length;
}

module.exports = { verified, handle, assign, toRow, uuidFor };
