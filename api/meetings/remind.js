// /api/meetings/remind: 30-minute meeting reminder texts (2026-12-02, Johnathon: "Whenever a meeting is booked, send out a
// friendly reminder to that lead that their meeting is in 30 minutes").
//
// Called every 5 minutes by a Supabase pg_cron job (meeting_reminders.sql) with "Authorization: Bearer <secret>", where the
// secret is made inside Supabase Vault and read back here through reminder_cron_secret() (service role only), so no one
// ever handles it. A signed-in admin can call it too, but that only ever previews (nothing is sent).
//
// Each run texts the lead's owner phone from Johnathon's cell (SMS gateway, same path as the CRM's Text button) for every
// scheduled Phone call / Video call / In person meeting that starts 20-35 minutes from now and hasn't had its reminder.
// Call backs and events made in Google are skipped (Johnathon: meetings only). STOP opt-outs are skipped. Each meeting is
// claimed (reminder_sent_at set) before sending, so two runs can't text twice; moving a meeting clears it again (trigger).
// Logged on the lead: "Text sent: ..." plus a Note, or a Note saying why it wasn't sent.
const crypto = require("crypto");
const { send, requireAdmin } = require("../_lib");
const sms = require("../_sms");

// Sending stays OFF until Johnathon approves the exact wording. While off, cron runs only report what they would send.
const LIVE = false;
const TZ = "America/Chicago";
const KINDS = ["Phone call", "Video call", "In person"];
const FROM_MIN = 20, TO_MIN = 35;

// {name} = owner's first name, {time} = start time ("3:00 PM"), {link} = video link, {address} = in-person location.
// PLACEHOLDER wording until Johnathon sends his own. A part in [brackets] is left out when its value is missing.
const TEMPLATES = {
  "Phone call": "Hi {name}, it's Johnny with Affordable Web Designs. Friendly reminder: I'll be calling you today at {time}, about 30 minutes from now. Talk soon!",
  "Video call": "Hi {name}, it's Johnny with Affordable Web Designs. Friendly reminder about our video call today at {time}, about 30 minutes from now.[ Here's the link: {link}] Talk soon!",
  "In person": "Hi {name}, it's Johnny with Affordable Web Designs. Friendly reminder about our meeting today at {time}[ at {address}], about 30 minutes from now. See you soon!"
};

const usable = sms.usable;
function firstName(owner) { // same rule as firstName() in app.js
  if (!usable(owner)) return "";
  const w = String(owner).replace(/\([^)]*\)/g, " ").split(/[\s,]+/).map((x) => x.replace(/[^A-Za-z'’-]/g, "")).find((x) => x.replace(/[^A-Za-z]/g, "").length > 1);
  return w ? w[0].toUpperCase() + w.slice(1) : "";
}
const timeOf = (iso) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
function message(m, lead) {
  const vals = { name: firstName(lead.owner_name), time: timeOf(m.starts_at), link: m.meeting_url || "", address: m.kind === "In person" ? (m.location || "") : "" };
  let t = TEMPLATES[m.kind] || TEMPLATES["Phone call"];
  t = t.replace(/\[([^\]]*)\]/g, (_, part) => (/\{(\w+)\}/.test(part) && !vals[part.match(/\{(\w+)\}/)[1]] ? "" : part));
  if (!vals.name) t = t.replace(/^Hi \{name\}, /, "Hi, ");
  return t.replace(/\{(\w+)\}/g, (_, k) => vals[k] || "").replace(/\s{2,}/g, " ").trim();
}

async function isCron(req) {
  const got = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!got || !sms.has.db()) return false;
  try {
    const want = await sms.sdb("rpc/reminder_cron_secret", { method: "POST", body: {} });
    return typeof want === "string" && want.length >= 20 && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
  } catch { return false; }
}
const note = (lead_id, text, kind = "Note") => sms.sdb("activities", { method: "POST", body: { lead_id, kind, note: text }, prefer: "return=minimal" }).catch(() => {});

module.exports = async (req, res) => {
  const cron = await isCron(req);
  if (!cron && !(await requireAdmin(req, res))) return;
  const live = LIVE && cron; // admins only ever get a preview
  if (!sms.has.db()) return send(res, 500, { error: "SUPABASE_SECRET_KEY is missing in Vercel." });

  const now = Date.now();
  const from = new Date(now + FROM_MIN * 60000).toISOString(), to = new Date(now + TO_MIN * 60000).toISOString();
  let due;
  try {
    due = await sms.sdb(`meetings?status=eq.scheduled&reminder_sent_at=is.null&lead_id=not.is.null&kind=in.(${KINDS.map((k) => `"${k}"`).join(",")})`
      + `&starts_at=gte.${encodeURIComponent(from)}&starts_at=lte.${encodeURIComponent(to)}&select=*,leads(id,business_name,owner_name,owner_phone)&order=starts_at.asc&limit=20`);
  } catch (e) { return send(res, 500, { error: /reminder_sent_at/.test(e.message) ? "Run meeting_reminders.sql in Supabase first." : e.message }); }

  const out = [];
  for (const m of due) {
    const lead = m.leads || {}, body = message(m, lead), phone = sms.e164(lead.owner_phone);
    const row = { meeting: m.id, business: lead.business_name, starts_at: m.starts_at, kind: m.kind, text: body };
    if (!phone) { row.result = "no owner phone"; }
    else {
      try {
        const incoming = await sms.sdb(`sms_messages?lead_id=eq.${lead.id}&direction=eq.in&select=body&order=created_at.asc&limit=1000`);
        if (sms.optedOut(incoming)) row.result = "opted out of texts";
      } catch (e) { row.result = "couldn't check opt-out: " + e.message.slice(0, 100); }
    }
    if (!live) { row.result = row.result || (LIVE ? "preview (admin)" : "would send (reminders are off)"); out.push(row); continue; }

    // Claim it first: only the run that flips reminder_sent_at from empty sends.
    const claimed = await sms.sdb(`meetings?id=eq.${m.id}&reminder_sent_at=is.null`, { method: "PATCH", body: { reminder_sent_at: new Date().toISOString() }, prefer: "return=representation" }).catch(() => []);
    if (!claimed || !claimed.length) { row.result = "already handled"; out.push(row); continue; }
    if (row.result) { await note(lead.id, `Meeting reminder not sent (${row.result}).`); out.push(row); continue; }

    const id = crypto.randomUUID();
    try {
      await sms.sdb("sms_messages", { method: "POST", body: { id, lead_id: lead.id, direction: "out", phone, body, status: "pending", gateway_message_id: id }, prefer: "return=minimal" });
      const r = await sms.gateway("/messages?skipPhoneValidation=true", { method: "POST", body: { id, textMessage: { text: body }, phoneNumbers: [phone.replace(/^\+1/, "")], withDeliveryReport: true } });
      const gid = (r && r.id) || id;
      if (gid !== id) await sms.sdb(`sms_messages?id=eq.${id}`, { method: "PATCH", body: { gateway_message_id: gid, updated_at: new Date().toISOString() }, prefer: "return=minimal" });
      await note(lead.id, `Text sent: ${body}`, "Text");
      await note(lead.id, `Meeting reminder texted (30 minutes before the ${m.kind.toLowerCase()} at ${timeOf(m.starts_at)}).`);
      row.result = "sent";
    } catch (e) {
      await sms.sdb(`sms_messages?id=eq.${id}`, { method: "PATCH", body: { status: "failed", error: e.message.slice(0, 300), updated_at: new Date().toISOString() }, prefer: "return=minimal" }).catch(() => {});
      await note(lead.id, `Meeting reminder text failed: ${e.message.slice(0, 200)}`);
      row.result = "failed: " + e.message.slice(0, 120);
    }
    out.push(row);
  }
  send(res, 200, { ok: true, live, checked: due.length, reminders: out });
};
