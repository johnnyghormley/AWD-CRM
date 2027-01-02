(() => {
  const cfg = window.AWD_CONFIG || {};
  const app = document.getElementById("app");
  const nav = document.getElementById("nav");

  if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.startsWith("PASTE")) {
    app.innerHTML = `<div class="card pad narrow"><h2>Almost ready</h2><p>Add your Supabase project URL and anon key to <code>config.js</code>.</p></div>`;
    return;
  }
  // Invite / password-reset links land here as #access_token=...&type=invite|recovery (or #error=...). Read it before
  // Supabase clears the address bar, so the person gets the "set your password" screen.
  const AUTH_HASH = new URLSearchParams(location.hash.replace(/^#/, ""));
  let authLink = /^(invite|recovery)$/.test(AUTH_HASH.get("type") || "") ? AUTH_HASH.get("type") : null;
  const authLinkError = AUTH_HASH.get("error_description");
  const sb = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") authLink = "recovery"; });

  const CALL_STATUSES = ["New", "Called", "Callback", "Design Sent", "Follow Up", "Won", "Not Interested", "Do Not Call", "Disqualified"];
  const LEAD_STATUSES = ["Qualified", "Missing Info"];
  const CLOSED = ["Won", "Not Interested", "Do Not Call", "Disqualified"];
  const KINDS = ["Call", "Text", "Email", "Design sent", "Note"];
  // Lead page activity timeline: filter tabs and icons per activity kind.
  const TL_TABS = [["all", "All"], ["Call", "Calls"], ["Note", "Notes"], ["Email", "Emails"], ["Text", "Texts"], ["Design sent", "Designs"]];
  const TL_ICON = { Call: "📞", Note: "📝", Email: "✉️", Text: "💬", "Design sent": "🎨", SEO: "🔎", Card: "🪪", Payment: "💵" };
  const tlKind = (a, k) => k === "all" || a.kind === k;
  const DNC_REASON = "Asked not to be called again";
  // "Does not speak English" is only a choice in the Log a call form: saving it disqualifies the lead (it's never stored as a status).
  const NO_ENGLISH = "Does not speak English";
  const DQ_REASONS = [DNC_REASON, NO_ENGLISH, "Already has a good website", "Out of business", "Outside our area", "Commercial only, not residential", "Too big / has a marketing team", "Can't reach the owner", "Duplicate", "Other"];
  const OUTCOMES = ["", "No answer", "Voicemail", "Talked", "Interested", "Wants design", "Not interested", "Wrong number", "Asked not to call"];

  // Columns in Abby's CSVs → database fields
  const CSV_MAP = {
    "Lead Status": "lead_status", "List": "list", "Business Name": "business_name", "Trade": "trade", "City": "city",
    "Business Address": "business_address", "Business Phone": "business_phone", "Owner Name": "owner_name",
    "Owner Title": "owner_title", "Owner Phone": "owner_phone", "Owner Phone Type": "owner_phone_type",
    "Owner Email": "owner_email", "Owner Email Status": "owner_email_status", "Website": "website",
    "Domain Owned": "domain_owned", "Website Status": "website_status", "Website Notes": "website_notes",
    "Google Rating": "google_rating", "Review Count": "review_count", "LinkedIn": "linkedin", "Facebook": "facebook",
    "Rapport Note": "rapport_note", "Missing": "missing", "Sources": "sources", "Date Researched": "date_researched",
    "Call Status": "call_status", "Next Step / Date": "next_step", "Call Notes": "_call_notes"
  };

  // Field layout for the lead form
  const FIELDS = [
    ["Business", [["business_name", "Business name", "text", true], ["trade", "Industry"], ["city", "City"], ["business_address", "Address"], ["business_phone", "Business phone", "tel"]]],
    ["Owner", [["owner_name", "Owner name"], ["owner_title", "Title"], ["owner_phone", "Owner phone", "tel"], ["owner_phone_type", "Phone type", ["", "Direct", "Main line"]], ["owner_email", "Owner email", "email"], ["owner_email_status", "Email status", ["", "Verified", "Inferred", "Not found"]]]],
    ["Lead", [["list", "List", ["", "A", "B"]], ["lead_status", "Lead status", LEAD_STATUSES], ["call_status", "Call status", CALL_STATUSES], ["follow_up_date", "Follow-up date", "date"], ["next_step", "Next step"], ["package", "Package", ["", "A", "B"]], ["missing", "Missing info"]]],
    ["Website", [["website", "Website"], ["domain_owned", "Domain owned", ["", "Yes", "No"]], ["website_status", "Website status", ["", "None", "Domain inactive", "Outdated", "Fair"]], ["website_notes", "Website notes", "textarea"]]],
    ["Research", [["google_rating", "Google rating", "number"], ["review_count", "Review count", "number"], ["linkedin", "LinkedIn"], ["facebook", "Facebook"], ["rapport_note", "Rapport note", "textarea"], ["sources", "Sources", "textarea"], ["date_researched", "Date researched", "date"]]]
  ];

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => new Date().toLocaleDateString("en-CA");
  const fmtDate = (d) => d ? new Date(d + (d.length === 10 ? "T12:00:00" : "")).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  const fmtTime = (d) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  // Phone number for tel: / sms: links, in E.164 (+1XXXXXXXXXX) so Windows Phone Link and phones dial it right (2026-11-19).
  // An extension ("x12", "ext. 12") is dropped; anything that isn't a US number is passed through as digits.
  const tel = (p) => {
    const s = String(p || "").replace(/\s*(x|ext\.?|extension)\s*\d+\s*$/i, "").trim(), d = s.replace(/\D/g, "");
    if (d.length === 10) return "+1" + d;
    if (d.length === 11 && d[0] === "1") return "+" + d;
    return (s.startsWith("+") ? "+" : "") + d;
  };
  // Marks a tel: link as a call to a lead, so the after-call panel can log it (see "Click to call" below).
  const callAt = (leadId, name) => leadId ? ` data-call-lead="${esc(leadId)}" data-call-name="${esc(name || "")}"` : "";
  // Phone digits only, without a leading US "1", so (832) 496-3061, 832.496.3061 and +1 832 496 3061 all match.
  const digits = (p) => String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const LEAD_PHONES = [["owner_phone", "Owner phone"], ["business_phone", "Business phone"]];
  const LEAD_TEXT = ["business_name", "owner_name", "owner_phone", "business_phone", "owner_email", "city", "trade", "business_address", "website"];
  // Which phone field matched the query (4+ digits typed), or "" if none did.
  function phoneHit(rec, fields, q) {
    const d = digits(q);
    if (d.length < 4) return "";
    const f = fields.find(([k]) => digits(rec[k]).includes(d));
    return f ? f[1] : "";
  }
  function leadMatches(l, q) {
    return !q || LEAD_TEXT.map((k) => l[k]).join(" ").toLowerCase().includes(q) || !!phoneHit(l, LEAD_PHONES, q);
  }
  const usable = (v) => v && !/^(unknown|none|n\/a|not found)$/i.test(String(v).trim());
  // Who made a note / meeting / call back (author.sql fills created_by from the login: Johnny, Paul, Alex...).
  const byWho = (x) => (x && x.created_by ? String(x.created_by).replace(/@.*$/, "") : "");
  const byHtml = (x, pre = "by") => (byWho(x) ? `<span class="by-who">${pre} ${esc(byWho(x))}</span>` : "");
  const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const statusClass = (s) => "st-" + slug(s);
  // Meetings (meetings table, meetings.sql): booked on a lead page, shown there and on the Calendar tab.
  const MEETING_KINDS = ["Phone call", "Video call", "In person"];
  const MEETING_ICON = { "Phone call": "📞", "Video call": "🎥", "In person": "🤝" };
  // Callbacks (2026-11-17, Johnathon: "add another box that says schedule a call back ... put it on the calendar and mark it red").
  // Stored in the meetings table with kind "Callback" (no new table or column), so everything that means "a meeting is
  // booked" filters them out with .neq("kind", CALLBACK): Ready tabs, Deals, Tasks, the lead page's Meetings box.
  const CALLBACK = "Callback";
  const isCallback = (m) => m.kind === CALLBACK;
  const fmtMeeting = (m) => new Date(m.starts_at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const localDay = (iso) => new Date(iso).toLocaleDateString("en-CA");
  // Google Calendar two-way sync (2026-11-24, api/gcal/*, gcal.sql). Meetings made in Google have kind "Google"
  // (lead_id empty when the event doesn't name a lead; only admins see those). The server does the work; the page just
  // asks it to run after meeting changes and when the Calendar opens. Runs one at a time; never blocks the CRM.
  const GOOGLE = "Google";
  const isAllDay = (m) => (m.duration_min || 0) >= 1440;
  let gcalRun = null, gcalOff = false;
  function gcalSync(force) {
    if (gcalOff) return Promise.resolve(null);
    if (gcalRun) return gcalRun;
    gcalRun = (async () => {
      const s = await session();
      const r = await fetch("/api/gcal/sync", { method: "POST", headers: { Authorization: "Bearer " + (s ? s.access_token : ""), "Content-Type": "application/json" }, body: JSON.stringify({ force: !!force }) });
      const j = await r.json().catch(() => null);
      if (j && j.connected === false) gcalOff = true; // not connected: stop asking until the page reloads
      return j;
    })().catch(() => null).finally(() => setTimeout(() => (gcalRun = null), 0));
    return gcalRun;
  }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
  // Google Calendar "add event" link, prefilled (opens in the browser; nothing is sent anywhere until you save it there).
  function gcalLink(m, l) {
    const z = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const a = new Date(m.starts_at), b = new Date(a.getTime() + (m.duration_min || 30) * 60000);
    const q = new URLSearchParams({ action: "TEMPLATE", text: `AWD: ${m.kind} with ${l.business_name}`, dates: `${z(a)}/${z(b)}`,
      details: [usable(l.owner_name) && `Owner: ${l.owner_name}`, usable(l.owner_phone || l.business_phone) && `Phone: ${l.owner_phone || l.business_phone}`, m.note, `CRM: ${location.origin}/#/lead/${l.id}`].filter(Boolean).join("\n"),
      location: m.location || "" });
    return "https://calendar.google.com/calendar/render?" + q.toString();
  }

  function toast(msg, bad) {
    const t = document.getElementById("toast");
    t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 2800);
  }
  function fail(e) { console.error(e); toast(e.message || String(e), true); }

  // ---------- auth ----------
  async function session() { return (await sb.auth.getSession()).data.session; }

  // ---------- Meeting links (2026-11-18) ----------
  // A meeting's video link is saved on the meeting (meeting_url, added by meeting_links.sql) and shown as Join / Copy link on
  // the lead page and the Calendar. How the link gets there is still being decided (Johnathon, 2026-11-18: a saved Teams
  // link or Google Meet); the automatic Microsoft Graph version (commit 01c9749) was taken out because his Microsoft
  // account is a personal one, which can't make Teams links through Graph.
  function meetLinkHtml(m) {
    if (!m.meeting_url || m.status !== "scheduled") return "";
    return `<div class="teams"><a class="btn small join-btn" href="${esc(m.meeting_url)}" target="_blank" rel="noopener">Join meeting</a><button type="button" class="btn ghost small" data-copy-link="${esc(m.meeting_url)}">Copy link</button></div>`;
  }
  function bindLinkButtons(root) {
    root.querySelectorAll("[data-copy-link]").forEach((b) => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copyLink); toast("Meeting link copied"); } catch { prompt("Copy the meeting link:", b.dataset.copyLink); }
    });
  }

  // ---------- Click to call + after-call log (2026-11-19, Johnathon) ----------
  // Calls go out through his PC (Windows Phone Link) or phone: the CRM only opens tel: links, no calling service.
  // Tapping a lead's phone link (marked with callAt) notes the start time and shows a small bar. When the CRM tab gets
  // focus back (or he taps Log call) the bar opens the after-call panel: outcome, follow-up date, notes. Saving logs a
  // Call activity with the rough length and updates the lead like the Log activity form does. Dismiss saves nothing.
  const CALL_OUTCOMES = ["Answered", "Voicemail", "No answer", "Wrong number", "Not interested", "Call back"];
  const CALL_KEY = "awd_call";
  const pendingCall = () => { try { return JSON.parse(sessionStorage.getItem(CALL_KEY) || "null"); } catch { return null; } };
  const setPendingCall = (c) => { try { c ? sessionStorage.setItem(CALL_KEY, JSON.stringify(c)) : sessionStorage.removeItem(CALL_KEY); } catch {} };
  const clock = (t) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  let callBox = null;
  function drawCallBar() {
    const c = pendingCall();
    if (!c) { if (callBox) callBox.remove(); callBox = null; return; }
    if (!callBox) { callBox = document.createElement("div"); callBox.className = "callbox"; callBox.setAttribute("role", "dialog"); callBox.setAttribute("aria-label", "After-call log"); document.body.appendChild(callBox); }
    if (!c.open) {
      callBox.classList.remove("open");
      callBox.innerHTML = `<span class="callbox-dot" aria-hidden="true"></span><span class="callbox-txt">Calling <b>${esc(c.name || "lead")}</b> · since ${clock(c.start)}</span>
        <button type="button" class="btn small" data-call-open>Log call</button><button type="button" class="callbox-x" data-call-dismiss aria-label="Dismiss without logging">×</button>`;
    } else {
      callBox.classList.add("open");
      callBox.innerHTML = `<form class="callbox-form">
        <div class="callbox-head"><b>📞 Log call · ${esc(c.name || "lead")}</b><button type="button" class="callbox-x" data-call-dismiss aria-label="Dismiss without logging">×</button></div>
        <p class="muted small">${esc(c.phone || "")} · started ${clock(c.start)}${c.status ? ` · now <b>${esc(c.status)}</b>` : ""}</p>
        <div class="callbox-outs" role="radiogroup" aria-label="Outcome">${CALL_OUTCOMES.map((o) => `<label class="callbox-out"><input type="radio" name="outcome" value="${o}" required><span>${o}</span></label>`).join("")}</div>
        <label>Follow up on <span class="muted small">(optional; needed for Call back)</span><input type="date" name="fu" value="${esc(c.fu || "")}"></label>
        <label>Notes<textarea name="note" rows="3" placeholder="What did they say? What's next?"></textarea></label>
        <div class="row-btns"><button class="btn">Save call</button><button type="button" class="btn ghost" data-call-dismiss>Dismiss</button></div>
      </form>`;
      const f = callBox.querySelector("form");
      f.onsubmit = (e) => { e.preventDefault(); saveCall(f); };
      f.querySelectorAll('[name="outcome"]').forEach((r) => r.onchange = () => {
        if (r.value === "Call back" && !f.elements.fu.value) { const d = new Date(); d.setDate(d.getDate() + 1); f.elements.fu.value = d.toLocaleDateString("en-CA"); }
      });
    }
    callBox.querySelectorAll("[data-call-dismiss]").forEach((b) => b.onclick = () => { setPendingCall(null); drawCallBar(); toast("Call not logged"); });
    const o = callBox.querySelector("[data-call-open]");
    if (o) o.onclick = openCallPanel;
  }
  async function openCallPanel() {
    const c = pendingCall();
    if (!c || c.open) return;
    // Current status and follow-up date, so the panel starts from what's saved.
    const { data: l } = await sb.from("leads").select("call_status, follow_up_date").eq("id", c.lead).maybeSingle();
    setPendingCall({ ...c, open: true, status: l && l.call_status, fu: l && l.follow_up_date });
    drawCallBar();
  }
  async function saveCall(f) {
    const c = pendingCall();
    if (!c) return;
    const outcome = (f.querySelector('[name="outcome"]:checked') || {}).value;
    let fu = f.elements.fu.value || null;
    const notes = f.elements.note.value.trim();
    if (!outcome) return toast("Pick how the call went", true);
    if (outcome === "Call back" && !fu) return toast("Pick the call-back date", true);
    const btn = f.querySelector("button.btn"); btn.disabled = true; btn.textContent = "Saving…";
    const [{ data: l, error }, { count }] = await Promise.all([
      sb.from("leads").select("*").eq("id", c.lead).single(),
      sb.from("activities").select("id", { count: "exact", head: true }).eq("lead_id", c.lead).eq("kind", "Call")
    ]);
    if (error) { btn.disabled = false; btn.textContent = "Save call"; return fail(error); }
    // Same rules as the Log activity form: a logged call never leaves a lead New; Not interested / Call back set
    // those statuses; the 3rd call moves a lead with an email to Only email, or sets the next call 30 days out.
    let status = l.call_status;
    if (outcome === "Not interested") status = "Not Interested";
    else if (outcome === "Call back") status = "Callback";
    else if (status === "New") status = "Called";
    const calls = (count || 0) + 1;
    let outLine = "";
    if (calls >= CALLS_MAX && !CLOSED.includes(status)) {
      if (usable(l.owner_email)) outLine = `Called ${calls} times: moved to Only email (weekly email)`;
      else { const d = new Date(); d.setDate(d.getDate() + 30); fu = d.toLocaleDateString("en-CA"); outLine = `Called ${calls} times, no email: Abby rechecks for one. Next call ${fu}`; }
    }
    const now = Date.now(), mins = Math.round((now - c.start) / 60000);
    const note = [`Call from the CRM${c.phone ? ` to ${c.phone}` : ""}: ${clock(c.start)}–${clock(now)}, about ${mins < 1 ? "under a minute" : mins + " min"}`,
      notes, status !== l.call_status ? `Status: ${l.call_status} → ${status}` : "", fu !== (l.follow_up_date || null) ? `Follow-up: ${fu ? fmtDate(fu) : "cleared"}` : "", outLine].filter(Boolean).join("\n");
    const { error: e1 } = await sb.from("activities").insert({ lead_id: c.lead, kind: "Call", outcome, note });
    if (e1) { btn.disabled = false; btn.textContent = "Save call"; return fail(e1); }
    const { error: e2 } = await sb.from("leads").update({ call_status: status, follow_up_date: fu }).eq("id", c.lead);
    if (e2) { btn.disabled = false; btn.textContent = "Save call"; return fail(e2); }
    setPendingCall(null); drawCallBar();
    toast(`Call logged: ${l.business_name} · ${outcome}`);
    route();
    if (outcome === "Voicemail" && isAdmin() && usable(l.owner_phone)) offerVoicemailText(l);
  }
  // After a Voicemail is logged: one button that opens the Text drawer with the follow-up draft. It does not send.
  function offerVoicemailText(l) {
    const old = document.querySelector(".vmbox"); if (old) old.remove();
    const b = document.createElement("div");
    b.className = "callbox vmbox"; b.setAttribute("role", "dialog"); b.setAttribute("aria-label", "Voicemail follow-up");
    b.innerHTML = `<span class="callbox-txt">Voicemail logged for <b>${esc(l.business_name)}</b></span>
      <button type="button" class="btn small" data-vm-text>Text them the voicemail follow-up</button><button type="button" class="callbox-x" aria-label="Close">×</button>`;
    document.body.appendChild(b);
    b.querySelector(".callbox-x").onclick = () => b.remove();
    b.querySelector("[data-vm-text]").onclick = () => { b.remove(); openTexts(l.id); };
    setTimeout(() => b.remove(), 120000);
  }
  // Tapping a lead's call link starts the timer (the link itself still opens Phone Link / the phone app).
  // 2026-12-14, Johnathon: no more after-call popup ("I just not need it anymore"). Tapping a phone link only calls;
  // nothing is tracked or asked afterward. The panel code below stays but is never started.
  const AFTER_CALL_PANEL = false;
  document.addEventListener("click", (e) => {
    if (!AFTER_CALL_PANEL) return;
    const a = e.target.closest && e.target.closest("a[data-call-lead]");
    if (!a) return;
    const p = pendingCall();
    if (p && p.open && p.lead !== a.dataset.callLead && !confirm(`You haven't logged the call to ${p.name}. Start a new call anyway?`)) { e.preventDefault(); return; }
    setPendingCall({ lead: a.dataset.callLead, name: a.dataset.callName, phone: a.textContent.replace(/[^\d()+\-. ]/g, "").trim() || a.getAttribute("href").slice(4), start: Date.now(), open: false });
    drawCallBar();
  });
  // Coming back to the CRM after the call opens the panel (a few seconds' grace so the click itself doesn't).
  const backToCrm = () => { if (!AFTER_CALL_PANEL) return; const c = pendingCall(); if (c && !c.open && document.visibilityState === "visible" && Date.now() - c.start > 4000) openCallPanel(); };
  window.addEventListener("focus", backToCrm);
  document.addEventListener("visibilitychange", backToCrm);
  setPendingCall(null); drawCallBar(); // clears any call bar left over from before this change

  // ---------- Texts from Johnathon's cell (2026-11-19) ----------
  // SMS Gateway for Android (sms-gate.app) in Cloud mode; server routes in api/sms/ (setup notes in api/_sms.js), table in
  // sms.sql. Admins only (it's his own number). One text to one lead per Send press: no bulk, no scheduling, nothing
  // automatic. Replies come in through the webhook; unknown senders are listed on the Texts tab.
  async function smsApi(path, body) {
    const s = await session();
    try {
      const r = await fetch("/api/sms/" + path, { method: body === undefined ? "GET" : "POST", headers: { Authorization: "Bearer " + (s ? s.access_token : ""), "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const j = await r.json().catch(() => ({ error: "No answer from the server", offline: true }));
      if (!r.ok && !j.error) j.error = "Error " + r.status;
      return j;
    } catch (e) { return { error: e.message, offline: true }; }
  }
  let smsSetupP = null;
  const smsSetup = (fresh) => (!fresh && smsSetupP) || (smsSetupP = smsApi("setup"));
  const SMS_STATUS = { pending: "Sending…", sent: "Sent", delivered: "Delivered ✓", failed: "Failed", received: "" };
  async function refreshTextCount() {
    const b = nav.querySelector('[data-count="outreach"]');
    if (!b || !isAdmin()) return;
    const { count, error } = await sb.from("sms_messages").select("id", { count: "exact", head: true }).eq("direction", "in").is("read_at", null);
    b.textContent = !error && count ? count : "";
    b.classList.toggle("hot", !error && count > 0);
  }
  const smsTime = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? clock(t) : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
  const segs = (t) => { const n = t.length, uni = /[^\x00-\x7F]/.test(t); return n === 0 ? 0 : uni ? (n <= 70 ? 1 : Math.ceil(n / 67)) : (n <= 160 ? 1 : Math.ceil(n / 153)); };

  // Voicemail follow-up draft (2026-11-19, Johnathon). Only ever pre-filled in the box for him to read, edit and send himself.
  // Text A when the lead has no website (same "no website" rule as the weekly email in campaigns.js), Text W otherwise.
  const noSite = (w) => !w || /^(none|n\/a|not found|unknown|-)/i.test(String(w).trim());
  function firstName(owner) {
    if (!usable(owner)) return "";
    const w = String(owner).replace(/\([^)]*\)/g, " ").split(/[\s,]+/).map((x) => x.replace(/[^A-Za-z'’-]/g, "")).find((x) => x.replace(/[^A-Za-z]/g, "").length > 1);
    return w ? w[0].toUpperCase() + w.slice(1) : "";
  }
  function voicemailDraft(l) {
    // 2026-11-20 (Johnathon): Text A is his own wording (176 chars + first name, 2 segments, no STOP line);
    // Text W is his wording too (146 chars + first name: one text for names up to 14 letters, no STOP line).
    const fn = firstName(l.owner_name), hi = fn ? `Hi ${fn}, it's Johnny` : "Hi, it's Johnny";
    return noSite(l.website)
      ? `Hey, this is Johnny. I left you a voicemail. I built y'all a free website to look at. Do you have a moment?` // 2026-12-13 Johnathon: replaces the old "fresh IT grad student from UH" wording
      : `${hi} w/ Affordable Web Designs. Left you a VM. Saw your site and built a fresh, modern version, free. Do you have 10-15min to give it a look?`;
  }
  // Opt-out: a reply that is only STOP / UNSUBSCRIBE / CANCEL / END / QUIT (any case). START or UNSTOP afterwards opts back in.
  const OPT_OUT = /^\s*(stop|unsubscribe|cancel|end|quit)\s*[.!]*\s*$/i, OPT_IN = /^\s*(start|unstop)\s*[.!]*\s*$/i;
  const optedOut = (msgs) => { let out = false; (msgs || []).filter((m) => m.direction === "in").forEach((m) => { if (OPT_OUT.test(m.body)) out = true; else if (OPT_IN.test(m.body)) out = false; }); return out; };

  let textBox = null, textTimer = null;
  function closeTexts() { clearInterval(textTimer); textTimer = null; if (textBox) textBox.remove(); textBox = null; }
  async function openTexts(leadId) {
    closeTexts();
    const box = textBox = document.createElement("aside");
    box.className = "textbox"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Text conversation");
    box.innerHTML = `<p class="muted pad">Loading…</p>`;
    document.body.appendChild(box);
    const [{ data: l }, setup] = await Promise.all([sb.from("leads").select("id, business_name, owner_name, owner_phone, website").eq("id", leadId).single(), smsSetup()]);
    if (textBox !== box || !l) return;
    const ready = !setup.offline && !!setup.gateway;
    box.innerHTML = `
      <div class="textbox-head">
        <div><b>${esc(l.business_name)}</b><div class="muted small">${usable(l.owner_name) ? esc(l.owner_name.split(" (")[0]) + " · " : ""}${esc(l.owner_phone || "")}</div></div>
        <button type="button" class="callbox-x" data-text-close aria-label="Close">×</button></div>
      <div class="textbox-thread" aria-live="polite"></div>
      ${ready ? "" : `<p class="textbox-note">Texting from the CRM isn't set up yet${setup.missing && setup.missing.length ? ` (Vercel still needs ${setup.missing.map(esc).join(", ")})` : ""}. <a href="sms:${esc(tel(l.owner_phone))}">Open in your messaging app</a> instead.</p>`}
      <form class="textbox-form">
        <p class="textbox-optout" data-text-optout hidden>🚫 Opted out of texts: they replied STOP. Send is turned off for this lead.</p>
        <p class="muted small textbox-prev" data-text-prev hidden></p>
        <textarea name="body" rows="3" maxlength="1000" placeholder="Text ${esc(usable(l.owner_name) ? l.owner_name.split(" ")[0] : l.business_name)}…" aria-label="Message" ${ready ? "" : "disabled"}></textarea>
        <div class="textbox-row"><span class="muted small" data-text-count>One text to ${esc(l.owner_phone || "")}. Sent only when you press Send.</span><button class="btn" ${ready ? "" : "disabled"}>Send</button></div>
      </form>`;
    const thread = box.querySelector(".textbox-thread"), form = box.querySelector("form"), ta = form.elements.body, counter = box.querySelector("[data-text-count]");
    box.querySelector("[data-text-close]").onclick = closeTexts;
    const sendBtn = form.querySelector("button"), optNote = box.querySelector("[data-text-optout]"), prevNote = box.querySelector("[data-text-prev]");
    let last = "", optOut = false, filled = false;
    const load = async () => {
      const { data: msgs, error } = await sb.from("sms_messages").select("*").eq("lead_id", leadId).order("created_at", { ascending: true }).limit(500);
      if (textBox !== box) return;
      if (error) { thread.innerHTML = `<p class="textbox-note">${/sms_messages/.test(error.message) ? "Texts aren't set up in the database yet: run <code>sms.sql</code> in Supabase." : esc(error.message)}</p>`; return; }
      // Replied STOP: no more texts to this lead (the server refuses too).
      optOut = optedOut(msgs);
      optNote.hidden = !optOut;
      sendBtn.disabled = !ready || optOut; ta.disabled = !ready || optOut;
      const sentBefore = (msgs || []).filter((m) => m.direction === "out");
      if (sentBefore.length) { prevNote.textContent = `Already texted on ${fmtDate(localDay(sentBefore[sentBefore.length - 1].created_at))}${sentBefore.length > 1 ? ` (${sentBefore.length} texts so far)` : ""}.`; prevNote.hidden = false; }
      // First load only: an empty box gets the voicemail follow-up draft. Never overwrites what he's typed.
      if (!filled) { filled = true; if (ready && !optOut && !ta.value.trim()) { ta.value = voicemailDraft(l); if (ta.oninput) ta.oninput(); } }
      const sig = JSON.stringify((msgs || []).map((m) => [m.id, m.status]));
      if (sig !== last) {
        last = sig;
        thread.innerHTML = (msgs || []).map((m) => `<div class="bubble ${m.direction}${m.status === "failed" ? " failed" : ""}">
            <div class="bubble-body">${esc(m.body).replace(/\n/g, "<br>")}</div>
            <div class="bubble-meta">${smsTime(m.created_at)}${m.direction === "out" ? ` · ${SMS_STATUS[m.status] || esc(m.status)}${m.status === "failed" && m.error ? `: ${esc(m.error)}` : ""}` : ""}</div></div>`).join("")
          || `<p class="muted small textbox-empty">No texts with ${esc(l.business_name)} yet.</p>`;
        thread.scrollTop = thread.scrollHeight;
      }
      // Opening the thread marks their replies read.
      if ((msgs || []).some((m) => m.direction === "in" && !m.read_at)) {
        await sb.from("sms_messages").update({ read_at: new Date().toISOString() }).eq("lead_id", leadId).eq("direction", "in").is("read_at", null);
        refreshTextCount();
      }
    };
    ta.oninput = () => { const t = ta.value.trim(); counter.textContent = t ? `${t.length} characters · ${segs(t)} text${segs(t) === 1 ? "" : "s"} · one recipient` : `One text to ${l.owner_phone || ""}. Sent only when you press Send.`; };
    ta.onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit(); };
    await load();
    textTimer = setInterval(load, 10000); // new replies and delivery updates while it's open
    form.onsubmit = async (e) => {
      e.preventDefault();
      const body = ta.value.trim();
      if (!body) return toast("Type a message first", true);
      if (optOut) return toast("They opted out of texts", true);
      sendBtn.disabled = true; sendBtn.textContent = "Sending…";
      const r = await smsApi("send", { lead_id: leadId, body });
      sendBtn.disabled = !ready || optOut; sendBtn.textContent = "Send";
      if (r.ok) { ta.value = ""; ta.oninput(); toast("Text sent to the gateway"); } else toast(r.error || "Text not sent", true);
      last = ""; await load();
    };
    if (ready && !optOut) { ta.focus(); ta.setSelectionRange(0, 0); ta.scrollTop = 0; }
  }
  document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-text-lead]"); if (b) { e.preventDefault(); e.stopPropagation(); openTexts(b.dataset.textLead); } }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && textBox) closeTexts(); });

  // Texts tab (admins): conversations with unread replies first, texts from unknown senders, and the setup steps.
  async function textsView() {
    const [{ data: msgs, error }, setup] = await Promise.all([
      sb.from("sms_messages").select("*, leads(business_name, owner_name)").order("created_at", { ascending: false }).limit(1000), smsSetup(true)]);
    const convs = new Map(), unknown = [];
    (msgs || []).forEach((m) => {
      if (!m.lead_id) return unknown.push(m);
      if (!convs.has(m.lead_id)) convs.set(m.lead_id, { lead: m.lead_id, name: (m.leads && m.leads.business_name) || "Lead", last: m, unread: 0 });
      const c = convs.get(m.lead_id);
      if (m.created_at > c.last.created_at) c.last = m;
      if (m.direction === "in" && !m.read_at) c.unread++;
    });
    const list = [...convs.values()].sort((a, b) => (b.unread > 0) - (a.unread > 0) || b.last.created_at.localeCompare(a.last.created_at));
    const yes = (v) => v ? "✅" : "❌";
    const hooks = setup.webhooks || [];
    app.innerHTML = `
      <h2 class="h">Texts</h2>
      <p class="muted small tab-hint">Texts to and from leads, sent from your own cell through the SMS Gateway app. Each Send is one text to one lead, only when you press it. Replies show here and on the lead's timeline.</p>
      ${error ? `<p class="pill warn">${/sms_messages/.test(error.message) ? "Run sms.sql in Supabase to turn texts on." : esc(error.message)}</p>` : ""}
      <h3 class="sub-h">Conversations <span class="muted">(${list.length})</span></h3>
      <div class="tlist">${list.map((c) => `<div class="trow${c.unread ? " unread" : ""}" data-text-lead="${c.lead}">
          <div class="trow-main"><span class="trow-name">${esc(c.name)}${c.unread ? ` <span class="pill text-unread">${c.unread} new</span>` : ""}</span>
            <span class="trow-contact">${c.last.direction === "out" ? "You: " : ""}${esc(c.last.body.slice(0, 90))}${c.last.body.length > 90 ? "…" : ""}</span></div>
          <div class="trow-extra"><span class="muted small">${smsTime(c.last.created_at)}${c.last.direction === "out" ? ` · ${SMS_STATUS[c.last.status] || ""}` : ""}</span></div></div>`).join("") || `<p class="muted pad">No texts yet. Use 💬 Text on a lead.</p>`}</div>
      <h3 class="sub-h">Unknown sender <span class="muted">(${unknown.length})</span></h3>
      <div class="tlist">${unknown.map((m) => `<div class="trow${m.read_at ? "" : " unread"}">
          <div class="trow-main"><span class="trow-name">${esc(m.phone)}${m.read_at ? "" : ` <span class="pill text-unread">new</span>`}</span><span class="trow-contact">${esc(m.body)}</span></div>
          <div class="trow-extra"><span class="muted small">${smsTime(m.created_at)}</span>${m.read_at ? "" : `<button type="button" class="btn ghost small" data-sms-read="${m.id}">Mark read</button>`}</div></div>`).join("") || `<p class="muted pad">None. Texts from numbers that don't match a lead's phone land here.</p>`}</div>
      <h3 class="sub-h">Setup</h3>
      <div class="card pad sms-setup">
        ${setup.offline ? `<p class="muted small">The server couldn't be reached.</p>` : `
        <p class="small">${yes(setup.gateway)} Gateway login (<code>SMSGATE_USERNAME</code>, <code>SMSGATE_PASSWORD</code>) · ${yes(setup.signing)} <code>SMSGATE_SIGNING_KEY</code> · ${yes(setup.db)} <code>SUPABASE_SECRET_KEY</code> · ${error ? "❌" : "✅"} <code>sms.sql</code></p>
        <p class="small">Webhooks registered: ${hooks.length ? hooks.map((w) => esc(w.event)).join(", ") : "none yet"}${setup.error ? ` <span class="pill warn">${esc(setup.error)}</span>` : ""}</p>
        ${setup.gateway ? `<p class="small">Phones linked to this gateway login: ${setup.devices_error ? `<span class="pill warn">${esc(setup.devices_error)}</span>`
          : (setup.devices || []).length ? setup.devices.map((d) => `<b>${esc(d.name || "phone")}</b> (…${esc(d.id_end)})${d.deleted ? " <span class=\"pill warn\">removed</span>" : ""} · last seen ${d.last_seen ? esc(fmtTime(d.last_seen)) : "never"}`).join("; ")
          : `<span class="pill warn">none: the phone isn't linked to this login</span>`}</p>` : ""}
        <div id="sms-stuck"></div>
        <button type="button" class="btn" id="sms-register" ${setup.missing && setup.missing.length ? "disabled" : ""}>Register webhooks</button>
        <p class="muted small">Sends sms:received, sms:sent, sms:delivered and sms:failed to <code>${esc(setup.webhook_url || "")}</code>. Safe to press again; it only adds missing ones.</p>`}
      </div>`;
    app.querySelectorAll("[data-sms-read]").forEach((b) => b.onclick = async () => {
      const { error: e1 } = await sb.from("sms_messages").update({ read_at: new Date().toISOString() }).eq("id", b.dataset.smsRead);
      if (e1) return fail(e1);
      refreshTextCount(); textsView();
    });
    // Texts still "Sending…" after a minute: ask the gateway what it knows (read-only; nothing is resent).
    const stuck = (msgs || []).filter((m) => m.direction === "out" && m.status === "pending" && Date.now() - new Date(m.created_at) > 60000).slice(0, 5);
    if (stuck.length && setup.gateway) {
      const box = document.getElementById("sms-stuck");
      const rows = await Promise.all(stuck.map(async (m) => ({ m, g: (await smsApi(`setup?message=${m.id}`)).message || {} })));
      if (box && document.body.contains(box)) box.innerHTML = `<p class="small"><b>Stuck on Sending…</b> (what the gateway says):</p><ul class="small">${rows.map(({ m, g }) =>
        `<li>${esc((m.leads && m.leads.business_name) || m.phone)} · ${esc(smsTime(m.created_at))}: ${g.error ? `<span class="pill warn">${esc(g.error)}</span>` : `gateway state <b>${esc(g.state || "unknown")}</b>${g.states ? ` (${Object.entries(g.states).map(([k, v]) => `${esc(k)} ${esc(fmtTime(v))}`).join(", ")})` : ""}`}</li>`).join("")}</ul>`;
    }
    const reg = document.getElementById("sms-register");
    if (reg) reg.onclick = async () => {
      reg.disabled = true; reg.textContent = "Registering…";
      const r = await smsApi("setup", { action: "register" });
      toast(r.ok ? (r.added.length ? `Webhooks added: ${r.added.join(", ")}` : "All 4 webhooks were already there") : r.error, !r.ok);
      textsView();
    };
  }

  // ---------- Campaigns-Text (2026-11-20, Johnathon) ----------
  // The text outreach as a workflow, like Campaigns-Email: voicemail left → texted → replied / opted out / failed.
  // Each lead row has 💬 Text, which opens the usual drawer with the Text A / W draft. Nothing is sent from this page
  // by itself: one press of Send = one text to one lead, same as before. No bulk, no scheduling.
  let ctPick = "due";
  const TEXT_PACE = [30, 50]; // suggested cold texts a day on his personal line (2026-11-20)
  // Every lead list loads ALL rows (2026-11-24): Supabase returns at most 1,000 rows per request, so with 1,931 leads
  // search, the Leads list, tabs and pipeline silently missed the oldest 931 (e.g. Amazing Grace). id breaks ties so pages don't overlap.
  function allRows(q) { return pageAll(() => q().order("id")).then((data) => ({ data, error: null }), (error) => ({ data: null, error })); }
  async function pageAll(q) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await q().range(from, from + 999);
      if (error) throw error;
      out.push(...(data || []));
      if (!data || data.length < 1000) return out;
    }
  }
  async function campaignsTextView() {
    let msgs = [], vms = [], dbErr = null;
    try {
      [msgs, vms] = await Promise.all([
        pageAll(() => sb.from("sms_messages").select("lead_id, direction, body, status, read_at, created_at").not("lead_id", "is", null).order("created_at", { ascending: true })),
        pageAll(() => sb.from("activities").select("lead_id, created_at").eq("kind", "Call").eq("outcome", "Voicemail").order("created_at", { ascending: false }))]);
    } catch (e) { dbErr = e; }
    const ids = [...new Set([...msgs.map((m) => m.lead_id), ...vms.map((v) => v.lead_id)].filter(Boolean))];
    const leads = new Map();
    for (let i = 0; i < ids.length; i += 150) {
      const { data } = await sb.from("leads").select("id, business_name, owner_name, owner_phone, website, call_status, lead_status").in("id", ids.slice(i, i + 150));
      (data || []).forEach((l) => leads.set(l.id, l));
    }
    const by = new Map();
    const get = (id) => { if (!by.has(id)) by.set(id, { id, out: [], inn: [], vm: null }); return by.get(id); };
    msgs.forEach((m) => { const r = get(m.lead_id); (m.direction === "out" ? r.out : r.inn).push(m); });
    vms.forEach((v) => { const r = get(v.lead_id); if (!r.vm || v.created_at > r.vm) r.vm = v.created_at; });
    const rows = [...by.values()].map((r) => ({ ...r, l: leads.get(r.id) })).filter((r) => r.l);
    rows.forEach((r) => {
      r.opt = optedOut(r.inn);
      r.last = [...r.out, ...r.inn].sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || null;
      r.lastOut = r.out[r.out.length - 1] || null;
      r.closed = CLOSED.includes(r.l.call_status) || r.l.lead_status === "Disqualified";
    });
    const todayKey = new Date().toLocaleDateString("en-CA");
    const isToday = (t) => new Date(t).toLocaleDateString("en-CA") === todayKey;
    const due = rows.filter((r) => r.vm && !r.out.length && !r.closed && usable(r.l.owner_phone)).sort((a, b) => b.vm.localeCompare(a.vm));
    const texted = rows.filter((r) => r.out.length);
    const sentToday = msgs.filter((m) => m.direction === "out" && isToday(m.created_at));
    const todayLeads = texted.filter((r) => r.out.some((m) => isToday(m.created_at)));
    const replied = texted.filter((r) => r.inn.length && !r.opt).sort((a, b) => b.last.created_at.localeCompare(a.last.created_at));
    const waiting = texted.filter((r) => !r.inn.length && !r.opt && r.lastOut.status !== "failed").sort((a, b) => b.lastOut.created_at.localeCompare(a.lastOut.created_at));
    const stopped = rows.filter((r) => r.opt);
    const failed = texted.filter((r) => r.lastOut.status === "failed" && !r.opt);
    const unread = rows.reduce((n, r) => n + r.inn.filter((m) => !m.read_at).length, 0);
    const outAll = msgs.filter((m) => m.direction === "out");
    const delivered = outAll.filter((m) => m.status === "delivered").length;
    const replyRate = texted.length ? Math.round((replied.length / texted.length) * 100) : 0;
    const who = (r) => `<a href="#/lead/${esc(r.id)}">${esc(r.l.business_name)}</a><div class="muted small">${usable(r.l.owner_name) ? esc(r.l.owner_name.split(" (")[0]) + " · " : ""}${esc(r.l.owner_phone || "")}</div>`;
    const lastLine = (r) => r.last ? `${r.last.direction === "out" ? "You: " : ""}${esc(r.last.body.slice(0, 80))}${r.last.body.length > 80 ? "…" : ""}<div class="muted small">${smsTime(r.last.created_at)}${r.last.direction === "out" ? ` · ${SMS_STATUS[r.last.status] || esc(r.last.status)}` : ""}</div>` : `<span class="muted small">No texts yet</span>`;
    const btn = (r) => r.opt ? `<span class="pill st-disqualified">Opted out</span>` : `<button type="button" class="btn small" data-text-lead="${esc(r.id)}">💬 Text</button>`;
    const table = (list, empty, extra) => `<table class="tbl"><thead><tr><th>Lead</th><th>${extra ? extra[0] : "Last text"}</th><th>Website</th><th></th></tr></thead>
      <tbody>${list.map((r) => `<tr><td>${who(r)}</td><td class="small">${extra ? extra[1](r) : lastLine(r)}</td><td class="small">${noSite(r.l.website) ? "None (Text A)" : "Has one (Text W)"}</td><td>${btn(r)}</td></tr>`).join("")
        || `<tr><td colspan="4" class="muted pad">${empty}</td></tr>`}</tbody></table>`;
    const PANELS = {
      due: ["Voicemail left, not texted yet", "Leads you left a voicemail for that haven't had a text yet (newest voicemail first). Press 💬 Text: the box opens with the Text A or W draft for you to read and send.",
        table(due, "Nobody waiting. Leads show up here after you log a call as Voicemail.", ["Voicemail", (r) => smsTime(r.vm)])],
      today: ["Texted today", `${sentToday.length} texts to ${todayLeads.length} leads today. Suggested pace on your personal line: ${TEXT_PACE[0]}–${TEXT_PACE[1]} cold texts a day, spread out.`, table(todayLeads, "No texts sent yet today.")],
      waiting: ["Texted, no reply yet", "Texted at least once and haven't answered.", table(waiting, "Nobody waiting on a reply.")],
      replied: ["Replied", "They texted back. Open the thread to answer; a yes means book the meeting, then Dex builds the design.", table(replied, "No replies yet.")],
      stopped: ["Opted out", "Replied STOP (or UNSUBSCRIBE, CANCEL, END, QUIT). The CRM won't text them again unless they reply START.", table(stopped, "Nobody has opted out.")],
      failed: ["Last text failed", "The phone or carrier couldn't send their last text. Check the number, or the Texts tab Setup card if several fail at once.", table(failed, "No failed texts.")]
    };
    if (!PANELS[ctPick]) ctPick = "due";
    const [pTitle, pSub, pBody] = PANELS[ctPick];
    const node = (key, icon, title, big, sub, cls = "") =>
      `<button type="button" class="wf-node ${cls} ${ctPick === key ? "on" : ""}" data-ct="${key}"><span class="wf-ico">${icon}</span><span class="wf-t">${title}</span><b>${big}</b>${sub ? `<span class="wf-sub">${sub}</span>` : ""}</button>`;
    const arrow = `<span class="wf-arrow" aria-hidden="true"></span>`;
    const sample = { owner_name: "Grace Dickerson", business_name: "Your Business" };
    app.innerHTML = `
      <h2 class="h">Campaigns-Text</h2>
      <p class="muted small tab-hint">Voicemail follow-up texts from your own cell. Every text is one press of Send to one lead, from the 💬 Text box; nothing goes out by itself. Text A goes to leads with no website, Text W to leads that have one. Click any step to see its leads.</p>
      ${dbErr ? `<p class="pill warn">${/sms_messages/.test(dbErr.message || "") ? "Run sms.sql in Supabase to turn texts on." : esc(dbErr.message || String(dbErr))}</p>` : ""}
      <section class="stats">
        <div class="stat"><span>Texts sent</span><b>${outAll.length}</b><span>to ${texted.length} leads</span></div>
        <div class="stat"><span>Sent today</span><b>${sentToday.length}</b><span>suggested ${TEXT_PACE[0]}–${TEXT_PACE[1]} a day</span></div>
        <div class="stat"><span>Delivered</span><b>${outAll.length ? Math.round((delivered / outAll.length) * 100) : 0}%</b><span>${delivered} of ${outAll.length}</span></div>
        <div class="stat"><span>Reply rate</span><b>${replyRate}%</b><span>${replied.length} of ${texted.length} leads${unread ? ` · ${unread} unread` : ""}</span></div>
      </section>
      <section class="card wf">
        <div class="wf-flow">
          <div class="wf-col">${node("due", "📞", "Voicemail left", due.length, "not texted yet", "wf-hot")}</div>${arrow}
          <div class="wf-col">${node("today", "📤", "Texted today", sentToday.length, `${todayLeads.length} leads`)}</div>${arrow}
          <div class="wf-col">${node("waiting", "⏳", "No reply yet", waiting.length, "texted, waiting")}</div>${arrow}
          <div class="wf-col">${node("replied", "💬", "Replied", replied.length, unread ? `${unread} unread` : "", "wf-good")}${node("stopped", "✋", "Opted out", stopped.length)}${node("failed", "⚠️", "Failed", failed.length)}</div>
        </div>
      </section>
      <section class="card table-wrap"><div class="pad" style="padding-bottom:6px"><h3 style="margin:0">${pTitle}</h3><p class="muted small" style="margin:4px 0 0">${pSub}</p></div>${pBody}</section>
      <details class="card pad"><summary><b>Text drafts</b></summary>
        <p class="small"><b>Text A</b> (no website):</p><pre style="white-space:pre-wrap;font:inherit">${esc(voicemailDraft({ ...sample, website: "" }))}</pre>
        <p class="small"><b>Text W</b> (has a website):</p><pre style="white-space:pre-wrap;font:inherit">${esc(voicemailDraft({ ...sample, website: "https://example.com" }))}</pre>
        <p class="muted small">The lead's first name goes in place of Grace. Edit the box before you press Send if you want to change a text.</p></details>`;
    app.querySelectorAll("[data-ct]").forEach((b) => b.onclick = () => { ctPick = b.dataset.ct; campaignsTextView(); });
  }

  // ---------- roles (2026-11-08): admin (Johnathon) vs employee ----------
  // Employees can't see Campaigns-Email, Campaigns-Text, Designs, Deals, Pipeline or Team. The database blocks those tables for them too (roles.sql).
  // (Campaigns-Dad was removed 2026-11-20; Campaigns-Me was renamed Campaigns-Email the same day.)
  const ADMIN_ROUTE = /^\/(campaigns(-me|-email|-text)?(\/|$)|outreach(\/|$)|designs$|freelance(\/|$)|deals(\/|$)|pipeline$|team$|analytics$|texts$)/;
  let role = null, roleFor = null;
  async function loadRole(s) {
    if (roleFor === s.user.id && role) return role;
    const { data, error } = await sb.from("crm_users").select("role").eq("user_id", s.user.id).maybeSingle();
    // Before roles.sql is run there's no crm_users table; then everyone signed in is still treated as before (admin).
    if (error) role = /crm_users|PGRST205|42P01/.test((error.code || "") + error.message) ? "admin" : "employee";
    else role = data && data.role === "admin" ? "admin" : "employee";
    roleFor = s.user.id;
    nav.querySelectorAll("[data-admin]").forEach((a) => (a.hidden = role !== "admin"));
    return role;
  }
  const isAdmin = () => role === "admin";

  // "Set your password" for an invited employee (or after "Forgot password?").
  function setPasswordView() {
    nav.hidden = true;
    app.innerHTML = `
      <form class="card pad narrow" id="setpw">
        <h2>${authLink === "invite" ? "Welcome to the AWD CRM" : "Set a new password"}</h2>
        <p class="muted small">Choose a password for your login. At least 8 characters.</p>
        <label>New password<input name="p1" type="password" required minlength="8" autocomplete="new-password"></label>
        <label>Type it again<input name="p2" type="password" required minlength="8" autocomplete="new-password"></label>
        <button class="btn">Save password</button>
      </form>`;
    document.getElementById("setpw").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (f.get("p1") !== f.get("p2")) return toast("The two passwords don't match", true);
      const { error } = await sb.auth.updateUser({ password: f.get("p1") });
      if (error) return toast(error.message, true);
      authLink = null; toast("Password saved");
      location.hash = "#/"; route();
    };
  }

  function loginView() {
    nav.hidden = true;
    app.innerHTML = `
      <form class="card pad narrow" id="login">
        <h2>Sign in</h2>
        <label>Email<input name="email" type="email" required autocomplete="username"></label>
        <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
        <button class="btn">Sign in</button>
        <button type="button" class="linkbtn" id="forgot">Forgot password?</button>
        ${authLinkError ? `<p class="muted small">That link didn't work (${esc(authLinkError)}). Ask Johnathon for a new invite, or use Forgot password.</p>` : ""}
      </form>`;
    document.getElementById("forgot").onclick = async () => {
      const email = document.querySelector('#login [name="email"]').value.trim();
      if (!email) return toast("Type your email first", true);
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/" });
      if (error) return toast(error.message, true);
      toast("Check your email for a link to set a new password");
    };
    document.getElementById("login").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const { error } = await sb.auth.signInWithPassword({ email: f.get("email"), password: f.get("password") });
      if (error) return toast(error.message, true);
      route();
    };
  }
  document.getElementById("signout").onclick = async () => { await sb.auth.signOut(); role = roleFor = null; location.hash = "#/"; loginView(); };

  // ---------- views ----------
  function leadRow(l) {
    const phone = usable(l.owner_phone) ? l.owner_phone : l.business_phone;
    const overdue = l.follow_up_date && l.follow_up_date < today() && !CLOSED.includes(l.call_status);
    return `<a class="row" href="#/lead/${l.id}">
      <div class="row-main">
        <b>${tierPill(l)}${esc(l.business_name)}</b>
        <span class="muted">${esc([l.owner_name, l.trade, l.city].filter(usable).join(" · "))}</span>
      </div>
      <div class="row-side">
        <span class="pill ${statusClass(l.call_status)}">${esc(l.call_status)}</span>
        ${l.list ? `<span class="pill list">List ${esc(l.list)}</span>` : ""}
        ${l.lead_status === "Missing Info" ? `<span class="pill warn">Missing info</span>` : ""}
        ${l.follow_up_date ? `<span class="due ${overdue ? "late" : ""}">${overdue ? "Overdue · " : "Follow up "}${fmtDate(l.follow_up_date)}</span>` : ""}
        ${usable(phone) ? `<span class="muted small">${esc(phone)}</span>` : ""}
      </div></a>`;
  }

  // Compact row for the Today screen: company, contact, highlighted tap-to-call phone, missing-info flag.
  // `extra` is optional HTML (status pill, follow-up checkbox) shown between the details and the phone button.
  function todayRow(l, due, extra = "", dqBtn = false) {
    const phone = usable(l.owner_phone) ? l.owner_phone : l.business_phone;
    const missing = l.lead_status === "Missing Info"
      ? (usable(l.missing) ? l.missing.replace(/^needs?\s*/i, "").split(/[;.]/)[0].slice(0, 60) : "info") : "";
    const late = due && l.follow_up_date < today();
    return `<div class="trow" data-href="#/lead/${l.id}">
      <div class="trow-main">
        <a class="trow-name" href="#/lead/${l.id}">${tierPill(l)}${esc(l.business_name)}</a>
        <span class="trow-contact">${usable(l.owner_name) ? esc(l.owner_name.split(" (")[0]) : '<span class="no-contact">No contact name</span>'}</span>
        ${missing ? `<span class="trow-missing">Missing: ${esc(missing)}</span>` : ""}
        ${due ? `<span class="due ${late ? "late" : ""}">${late ? "Overdue · " : "Due "}${fmtDate(l.follow_up_date)}</span>` : ""}
      </div>
      ${extra}
      ${dqBtn ? `<button type="button" class="trow-text trow-dq" data-dq-lead="${l.id}" aria-label="Disqualify ${esc(l.business_name)}" title="Disqualify">🚫</button>` : ""}
      ${isAdmin() && usable(l.owner_phone) ? `<button type="button" class="trow-text" data-text-lead="${l.id}" aria-label="Text ${esc(l.business_name)}" title="Text from your cell">💬</button>` : ""}
      ${usable(phone) ? `<a class="trow-phone" href="tel:${esc(tel(phone))}"${callAt(l.id, l.business_name)}><svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg>${esc(phone)}</a>` : '<span class="trow-nophone">No phone</span>'}
    </div>`;
  }

  // ---------- Top-bar tabs: Ready / Missing info / Called (Follow up + Called lists) / Disqualified ----------
  const FOLLOW_STATUSES = ["Follow Up", "Callback"];
  const isFollow = (l) => FOLLOW_STATUSES.includes(l.call_status);
  // Disqualified = not a fit. A lead that asked not to be called again is disqualified automatically
  // (logging the outcome "Asked not to call" or the status "Do Not Call" sets it to Disqualified).
  const isDq = (l) => l.call_status === "Disqualified" || l.call_status === "Do Not Call";
  const foldOpen = (k) => { try { return localStorage.getItem("awd_fold_" + k) !== "0"; } catch { return true; } };
  // Follow-up due = follow-up date is today or earlier (local date) on a lead that's still open, same rule as Today's
  // "Due today or overdue". Overdue ones stay until you log the call with a new date or status; closed and
  // disqualified leads never show.
  const isDue = (l) => !!l.follow_up_date && l.follow_up_date <= today() && !CLOSED.includes(l.call_status);
  // Leads with a scheduled meeting stay out of Ready (2026-11-03): the meeting is the next step, not a cold call.
  // Loaded on every page change by route(); a meeting marked done or canceled puts the lead back.
  let meetingLeads = new Set();
  // Leads that ever had a meeting or call back booked, whatever happened to it (2026-12-05, Johnathon: "When a lead
  // gets booked a meeting, they should be removed from the English Ready tab"). A missed (done) or canceled meeting
  // no longer puts a lead back on English Ready, Spanish Ready or Missing info: they've been reached already.
  let bookedLeads = new Set();
  async function loadMeetingLeads() {
    const { data, error } = await sb.from("meetings").select("lead_id, status, kind").limit(20000);
    const rows = error ? [] : data || [];
    meetingLeads = new Set(rows.filter((m) => m.status === "scheduled" && m.kind !== CALLBACK).map((m) => String(m.lead_id)));
    bookedLeads = new Set(rows.map((m) => String(m.lead_id)));
  }
  const hasMeeting = (l) => meetingLeads.has(String(l.id));
  const notCalled = (l) => l.call_status === "New" && !bookedLeads.has(String(l.id));
  // Calls logged per lead (activities of kind Call). Loaded with the meetings on every page change.
  let callCounts = new Map();
  async function loadCallCounts() {
    const [{ data, error }, { data: moves, error: mErr }] = await Promise.all([
      sb.from("activities").select("lead_id").eq("kind", "Call").limit(20000),
      sb.from("activities").select("lead_id, outcome").in("outcome", [TO_EMAIL, TO_CALLS]).order("created_at", { ascending: true }).limit(20000)
    ]);
    callCounts = new Map();
    if (!error) (data || []).forEach((a) => callCounts.set(String(a.lead_id), (callCounts.get(String(a.lead_id)) || 0) + 1));
    emailMoved = new Set();
    if (!mErr) (moves || []).forEach((a) => a.outcome === TO_EMAIL ? emailMoved.add(String(a.lead_id)) : emailMoved.delete(String(a.lead_id)));
  }
  // Moved to email list by hand (2026-11-04): couldn't get through by phone. The latest of these two activity outcomes wins.
  const TO_EMAIL = "Moved to email list", TO_CALLS = "Back to call list";
  let emailMoved = new Set();
  const movedToEmail = (l) => emailMoved.has(String(l.id)) && !CLOSED.includes(l.call_status);
  const callsOf = (l) => callCounts.get(String(l.id)) || 0;
  // Called out (2026-11-03): called 3 or more times and still open. With an email they leave Ready for Only email
  // (and the weekly Gmail email); without one, logging the 3rd call sets the next call 30 days out.
  const CALLS_MAX = 3;
  const calledOut = (l) => callsOf(l) >= CALLS_MAX && !CLOSED.includes(l.call_status);
  // Only email (2026-11-03): no owner or business phone, but an email, or called out with an email. They go here instead of Ready / Missing info.
  const hasPhone = (l) => usable(l.owner_phone) || usable(l.business_phone);
  const isOnlyEmail = (l) => (movedToEmail(l) && !hasMeeting(l)) || (usable(l.owner_email) && ((!hasPhone(l) && l.call_status === "New") || (calledOut(l) && !hasMeeting(l))));
  const isFresh = (l) => l.lead_status !== "Missing Info" && notCalled(l) && !isOnlyEmail(l);
  // Spanish-speaking leads (2026-11-12): Abby tags them "Language: Spanish" in Sources (crm_push.py adds it for rows
  // from her Spanish CSVs). They're called by the bilingual employee, so they get their own tab and stay out of
  // Ready and Missing info. Every other tab (Only email, Called, Disqualified, Leads) treats them like any lead.
  const isSpanish = (l) => /\bLanguage:\s*Spanish\b/i.test(l.sources || "");
  const readySpanish = (l) => isSpanish(l) && (isDue(l) || notCalled(l)) && !hasMeeting(l) && !isOnlyEmail(l);
  // Home daycare online A / B (2026-12-02, Johnathon: "A list being the daycares with a Facebook or Google profile
  // or page ... mark them with an A with green ... do not have a Google or Facebook page, mark them B").
  // Separate from List A/B (no website / has website), which still picks the call script and payment package.
  // Worked out from the lead's own data, so it follows Abby's research: a Facebook link in the Facebook field (or a
  // "Facebook page" website), or a Google rating / a Google listing found in Sources or Website notes, makes it A.
  // A Facebook check that finds a page only needs to write the link into the Facebook field.
  const isHomeDaycare = (l) => /home daycare|child-care home|family home/i.test(l.trade || "") && !/center/i.test(l.trade || "");
  const hasFacebook = (l) => /facebook\.com|fb\.com/i.test(l.facebook || "") || /^facebook page/i.test(l.website || "");
  function hasGoogle(l) {
    if (usable(l.google_rating)) return true;
    const t = `${l.sources || ""} ${l.website_notes || ""}`;
    if (/no google (business )?(listing|profile)|no business listing|google(\/facebook)? (listing|profile) not found/i.test(t)) return false;
    return /google (listing|business profile|profile)|google maps listing/i.test(t);
  }
  const onlineTier = (l) => (isHomeDaycare(l) ? (hasFacebook(l) || hasGoogle(l) ? "A" : "B") : "");
  const tierPill = (l) => {
    const t = onlineTier(l);
    if (!t) return "";
    const why = t === "A" ? [hasGoogle(l) && "Google", hasFacebook(l) && "Facebook"].filter(Boolean).join(" + ") + " found" : "No Google or Facebook page found";
    return `<span class="pill tier-${t.toLowerCase()}" title="${why}">${t}</span>`;
  };
  const TABS = [
    // Follow-ups got their own tab (2026-11-16, Johnathon): English Ready now lists only leads not called yet.
    ["ready", "English Ready", (l) => !isSpanish(l) && isFresh(l) && !isDue(l) && !hasMeeting(l) && !isOnlyEmail(l), "Qualified English leads not called yet. Follow-ups due are on the Follow-ups tab. Leads that have had a meeting or call back booked aren't listed here, even if it was missed or canceled."],
    ["followups", "Follow-ups", (l) => !isSpanish(l) && isDue(l) && !hasMeeting(l) && !isOnlyEmail(l), "English leads with a follow-up due today, plus overdue ones. Spanish follow-ups stay on Spanish Ready. Leads with a meeting booked, or called 3 times and reachable by email, aren't listed here."],
    ["spanish", "Spanish Ready", readySpanish, "Spanish-speaking leads for the bilingual caller: follow-ups due today (and overdue ones), then leads not called yet (an amber Missing tag means only the company's phone was found). Leads with a meeting booked, or called 3 times and reachable by email, aren't listed here."],
    ["missing", "Missing info", (l) => !isSpanish(l) && l.lead_status === "Missing Info" && notCalled(l) && !isOnlyEmail(l), "Not called yet, still missing some info (for example, only the company's phone, no owner phone)."],
    ["onlyemail", "Only email", isOnlyEmail, "Leads with an email but no phone number, plus leads called 3 times that have an email, plus leads you moved here with Move to email list. They get the weekly Gmail email (Campaigns-Email) instead of calls. Ones with no email yet wait here while Claude looks for one."],
    ["called", "Called", (l) => l.call_status !== "New" && !isDq(l) && l.call_status !== "Not Interested", "Everyone you've called. Check Follow up to move a lead into the Follow up list. Not interested leads are on the Not interested tab."],
    // Not interested (2026-11-22, Johnathon): leads who said no (on a call, or in reply to a text or email; Ray sorts the replies).
    // "Not interested at this time" = no texts or emails for 3 months; the follow-up date is the day they can be contacted again.
    ["notinterested", "Not interested", (l) => l.call_status === "Not Interested", "Leads who said no thanks. Not interested at this time: no texts or emails until the date shown (3 months), then Ray moves them back to Called. Asked not to be contacted: never again."],
    ["disqualified", "Disqualified", isDq, "Leads that aren't a fit. They're kept out of every other list. Tap Restore to put one back in English Ready (or Spanish Ready)."]
  ];

  // Show each tab's count next to its link in the top bar.
  function setNavCounts(leads) {
    TABS.forEach(([k, , test]) => {
      const b = nav.querySelector(`[data-count="${k}"]`);
      if (b) b.textContent = leads.filter(test).length;
    });
    // Tasks badge: open follow-ups due today or overdue.
    const tb = nav.querySelector('[data-count="tasks"]');
    if (tb) tb.textContent = leads.filter(isDue).length || "";
  }

  // Disqualify reason = the newest "Disqualified: ..." note on the lead.
  let dqReasons = new Map();
  function tabRow(l, tab) {
    if (tab === "disqualified") {
      const why = dqReasons.get(String(l.id)) || (l.call_status === "Do Not Call" ? DNC_REASON : "");
      return todayRow(l, false, `<div class="trow-extra">${why ? `<span class="dq-why">${esc(why)}</span>` : ""}<button type="button" class="btn ghost small" data-restore="${l.id}">↩ Restore</button></div>`);
    }
    if (tab === "notinterested") {
      const never = /never text or email|NO MORE TEXTS/i.test(l.next_step || "");
      const back = l.follow_up_date ? new Date(l.follow_up_date + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
      const tag = /Asked not to be contacted/i.test(l.next_step || "") ? "Never contact" : back ? `Back ${back}${never ? " · no texts" : ""}` : "No date";
      return todayRow(l, false, `<div class="trow-extra"><span class="pill st-not-interested">${esc(tag)}</span></div>`);
    }
    if (tab === "ready-due") return todayRow(l, true, `<div class="trow-extra"><span class="pill ${statusClass(l.call_status)}">${esc(l.call_status)}</span></div>`);
    const status = tab === "called" ? `<span class="pill ${statusClass(l.call_status)}">${esc(l.call_status)}</span>` : "";
    const box = tab === "called" ? `<label class="fu-check"><input type="checkbox" data-id="${l.id}" ${isFollow(l) ? "checked" : ""}>Follow up</label>` : "";
    // Ready cards get a 🚫 Disqualify button next to Text and Call (2026-11-23, Johnathon), no need to open the lead.
    return todayRow(l, tab === "called" && !!l.follow_up_date, `<div class="trow-extra">${status}${box}</div>`, tab === "ready");
  }

  function tabList(rows, tab, empty) {
    return `<div class="tlist">${rows.map((l) => tabRow(l, tab)).join("") || `<p class="muted pad">${empty}</p>`}</div>`;
  }

  async function disqualify(l, reason) {
    const from = l.call_status;
    const { error: e1 } = await sb.from("leads").update({ call_status: "Disqualified", follow_up_date: null }).eq("id", l.id);
    if (e1) { fail(e1); return false; }
    await sb.from("activities").insert({ lead_id: l.id, kind: "Note", note: `Disqualified: ${reason || "no reason given"}\nStatus: ${from} → Disqualified` });
    l.call_status = "Disqualified"; l.follow_up_date = null;
    toast(`${l.business_name} disqualified`);
    return true;
  }
  async function requalify(l) {
    const { error: e1 } = await sb.from("leads").update({ call_status: "New" }).eq("id", l.id);
    if (e1) { fail(e1); return false; }
    await sb.from("activities").insert({ lead_id: l.id, kind: "Note", note: "Restored from Disqualified\nStatus: Disqualified → New" });
    l.call_status = "New";
    toast(`${l.business_name} restored`);
    return true;
  }

  async function tabView(tab) {
    const [{ data: leads, error }, { data: dq, error: e2 }] = await Promise.all([
      allRows(() => sb.from("leads").select("*").order("follow_up_date", { ascending: true, nullsFirst: false })),
      sb.from("activities").select("lead_id, note").like("note", "Disqualified:%").order("created_at", { ascending: false })
    ]);
    if (error || e2) return fail(error || e2);
    dqReasons = new Map();
    (dq || []).forEach((a) => { if (!dqReasons.has(String(a.lead_id))) dqReasons.set(String(a.lead_id), a.note.split("\n")[0].replace(/^Disqualified:\s*/, "")); });
    drawTab(leads, tab);
  }

  // Industry filter chips (2026-11-17, Johnathon) on English Ready, Follow-ups and Spanish Ready. Groups come from
  // industries.js (Industry text → chip name). The chosen chip is remembered per tab in this browser; tap it again
  // or tap All to clear. Only chips with leads on that tab are shown.
  const INDUSTRY_TABS = ["ready", "followups", "spanish"];
  const indOf = (l) => (window.awdIndustry ? window.awdIndustry(l.trade) : "Other");
  const indSaved = (tab) => { try { return localStorage.getItem("awd_ind_" + tab) || ""; } catch { return ""; } };
  const indSave = (tab, v) => { try { v ? localStorage.setItem("awd_ind_" + tab, v) : localStorage.removeItem("awd_ind_" + tab); } catch {} };
  function industryChips(all, tab) {
    const counts = new Map();
    all.forEach((l) => { const g = indOf(l); counts.set(g, (counts.get(g) || 0) + 1); });
    let sel = indSaved(tab);
    if (sel && !counts.get(sel)) sel = "";
    const order = [...(window.AWD_INDUSTRIES || []).map(([n]) => n), "Other"];
    const chip = (name, n, on) => `<button type="button" class="ind-chip${on ? " on" : ""}" data-ind="${esc(name)}" aria-pressed="${on}">${esc(name || "All")} <span>${n}</span></button>`;
    const html = all.length ? `<div class="ind-chips" role="group" aria-label="Filter by industry">${chip("", all.length, !sel)}${order.filter((n) => counts.get(n)).map((n) => chip(n, counts.get(n), n === sel)).join("")}</div>` : "";
    return { sel, html, rows: sel ? all.filter((l) => indOf(l) === sel) : all };
  }

  function drawTab(leads, tab) {
    const el = app;
    const [, label, test, hint] = TABS.find(([k]) => k === tab);
    const all = leads.filter(test);
    const ind = INDUSTRY_TABS.includes(tab) ? industryChips(all, tab) : { sel: "", html: "", rows: all };
    // Home daycare A / B (2026-12-02): A daycares (Google or Facebook found) go to the top of the list, and when the
    // list has home daycares a second chip row filters to A or B. The choice is remembered per tab in this browser.
    let rows = ind.rows, tierHtml = "", tierSel = "";
    if (INDUSTRY_TABS.includes(tab) && rows.some(isHomeDaycare)) {
      const nA = rows.filter((l) => onlineTier(l) === "A").length, nB = rows.filter((l) => onlineTier(l) === "B").length;
      try { tierSel = localStorage.getItem("awd_tier_" + tab) || ""; } catch {}
      if ((tierSel === "A" && !nA) || (tierSel === "B" && !nB)) tierSel = "";
      const chip = (v, text, n) => `<button type="button" class="ind-chip tier-chip${v ? " tier-" + v.toLowerCase() : ""}${tierSel === v ? " on" : ""}" data-tier="${v}" aria-pressed="${tierSel === v}">${text} <span>${n}</span></button>`;
      tierHtml = `<div class="ind-chips tier-chips" role="group" aria-label="Home daycares: Google or Facebook">${chip("", "All", rows.length)}${chip("A", "A · Google or Facebook", nA)}${chip("B", "B · Neither", nB)}</div>`;
      if (tierSel) rows = rows.filter((l) => onlineTier(l) === tierSel);
      rows = [...rows].sort((a, b) => (onlineTier(a) === "A" ? 0 : 1) - (onlineTier(b) === "A" ? 0 : 1));
    }
    const filtered = ind.sel || tierSel;
    setNavCounts(leads);
    el.innerHTML = `
      <h2 class="h">${label} <span class="muted">(${filtered ? `${rows.length} of ${all.length}` : rows.length})</span></h2>
      <p class="muted small tab-hint">${hint}</p>
      ${ind.html}
      ${tierHtml}
      ${tab === "called" ? `
        <h3 class="sub-h">Follow up <span class="muted">(${rows.filter(isFollow).length})</span></h3>
        ${tabList(rows.filter(isFollow), "called", "No follow-ups.")}
        <h3 class="sub-h">Called <span class="muted">(${rows.filter((l) => !isFollow(l)).length})</span></h3>
        ${tabList(rows.filter((l) => !isFollow(l)), "called", "Nothing here yet.")}`
      : tab === "followups" ? tabList(rows, "ready-due", "No follow-ups due today.")
      : tab === "ready" ? tabList(rows, "ready", "Nothing here yet.")
      : tab === "spanish" ? `
        <details class="fold" data-fold="${tab}-due" ${foldOpen(tab + "-due") ? "open" : ""}>
          <summary><h3 class="sub-h">Follow-ups due today <span class="muted">(${rows.filter(isDue).length})</span></h3></summary>
          ${tabList(rows.filter(isDue), "ready-due", "No follow-ups due today.")}
        </details>
        <h3 class="sub-h">Not called yet <span class="muted">(${rows.filter((l) => !isDue(l)).length})</span></h3>
        ${tabList(rows.filter((l) => !isDue(l)), "ready", "No Spanish-speaking leads yet. Abby adds them every night.")}`
      : tabList(rows, tab, tab === "disqualified" ? "No disqualified leads. Use 🚫 Disqualify on a lead's page." : "Nothing here yet.")}`;
    el.querySelectorAll(".trow").forEach((r) => r.addEventListener("click", (e) => { if (!e.target.closest("a, label, input, button")) location.hash = r.dataset.href; }));
    el.querySelectorAll(".tier-chip").forEach((b) => b.onclick = () => {
      const v = b.dataset.tier === tierSel ? "" : b.dataset.tier;
      try { v ? localStorage.setItem("awd_tier_" + tab, v) : localStorage.removeItem("awd_tier_" + tab); } catch {}
      drawTab(leads, tab);
    });
    el.querySelectorAll(".ind-chip:not(.tier-chip)").forEach((b) => b.onclick = () => {
      indSave(tab, b.dataset.ind === ind.sel ? "" : b.dataset.ind);
      drawTab(leads, tab);
    });
    // On a phone the chips scroll sideways: keep the chosen one in view.
    const onChip = el.querySelector(".ind-chip.on"), chipRow = el.querySelector(".ind-chips");
    if (onChip && chipRow && chipRow.scrollWidth > chipRow.clientWidth) {
      const c = chipRow.getBoundingClientRect(), o = onChip.getBoundingClientRect();
      if (o.right > c.right) chipRow.scrollLeft += o.right - c.right + 8;
    }
    // Collapsible sections (Ready tab's "Follow-ups due today", 2026-11-10): open or closed is remembered in this browser.
    el.querySelectorAll("details.fold").forEach((d) => d.addEventListener("toggle", () => { try { localStorage.setItem("awd_fold_" + d.dataset.fold, d.open ? "1" : "0"); } catch {} }));
    // 🚫 on a Ready card: pick a reason right under the card (same reasons as the lead page), then it leaves the list.
    el.querySelectorAll("[data-dq-lead]").forEach((b) => b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const row = b.closest(".trow");
      const open = row.nextElementSibling && row.nextElementSibling.classList.contains("trow-dqform");
      el.querySelectorAll(".trow-dqform").forEach((f) => f.remove());
      if (open) return;
      const l = leads.find((x) => String(x.id) === b.dataset.dqLead);
      const f = document.createElement("form");
      f.className = "trow-dqform add-email";
      f.innerHTML = `<b class="small">Disqualify ${esc(l.business_name)}?</b>
        <select required aria-label="Reason"><option value="">Reason (required)…</option>${DQ_REASONS.map((r) => `<option>${r}</option>`).join("")}</select>
        <input placeholder="Details (optional)" autocomplete="off" aria-label="Details">
        <button class="btn danger small">Disqualify</button>
        <button type="button" class="btn ghost small" data-dq-cancel>Cancel</button>`;
      row.after(f);
      const sel = f.querySelector("select"), note = f.querySelector("input");
      sel.focus();
      sel.onchange = () => { note.required = sel.value === "Other"; note.placeholder = note.required ? "Details (required for Other)" : "Details (optional)"; };
      f.querySelector("[data-dq-cancel]").onclick = () => f.remove();
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const n = note.value.trim();
        if (!sel.value) return toast("Pick a reason first", true);
        if (sel.value === "Other" && !n) { note.focus(); return toast("Type the reason", true); }
        f.querySelectorAll("button, select, input").forEach((x) => x.disabled = true);
        if (await disqualify(l, [sel.value, n].filter(Boolean).join(" · "))) drawTab(leads, tab);
        else f.querySelectorAll("button, select, input").forEach((x) => x.disabled = false);
      };
    });
    el.querySelectorAll("[data-restore]").forEach((b) => b.onclick = async () => {
      const l = leads.find((x) => String(x.id) === b.dataset.restore);
      b.disabled = true;
      if (!(await requalify(l))) { b.disabled = false; return; }
      drawTab(leads, tab);
    });
    el.querySelectorAll(".fu-check input").forEach((cb) => cb.onchange = async () => {
      const l = leads.find((x) => String(x.id) === cb.dataset.id);
      const from = l.call_status, to = cb.checked ? "Follow Up" : "Called";
      cb.disabled = true;
      const { error: e1 } = await sb.from("leads").update({ call_status: to }).eq("id", l.id);
      if (e1) { cb.checked = !cb.checked; cb.disabled = false; return fail(e1); }
      await sb.from("activities").insert({ lead_id: l.id, kind: "Note", note: `Status: ${from} → ${to}` });
      l.call_status = to;
      toast(cb.checked ? `${l.business_name} moved to Follow up` : `${l.business_name} removed from Follow up`);
      drawTab(leads, tab);
    });
  }

  // ---------- Inquired: requests sent from the "Get your free design" form on the AWD website ----------
  async function refreshInquiryCount() {
    const { count } = await sb.from("inquiries").select("id", { count: "exact", head: true }).eq("status", "New");
    const b = nav.querySelector('[data-count="inquired"]');
    if (b) { b.textContent = count || ""; b.classList.toggle("hot", !!count); }
  }

  // People who messaged us first on social media or Yelp (Iris, 2027-01-02): show where, with a link to answer them there.
  const isSocial = (q) => /^(Facebook|Instagram|LinkedIn|Yelp|Google) (message|comment|review)$/.test(q.source || "");

  function inquiryRow(q) {
    const chat = isSocial(q) ? ((q.message || "").match(/Reply here: (https:\/\/[^\s"'<>|]+)/) || [])[1] : "";
    const site = usable(q.website) ? (/^https?:/i.test(q.website) ? q.website : "https://" + q.website) : "";
    // Text/email replies sorted by Ray (2026-11-22) are already leads: open the lead and mark handled, never add a duplicate.
    const btns = q.status === "Warm"
      ? `${q.lead_id ? `<a class="btn small" href="#/lead/${q.lead_id}">Open lead</a>` : ""}<button class="btn ghost small" data-hot="${q.id}">They want a call</button><button class="btn ghost small" data-dismiss="${q.id}">Dismiss</button>`
      : q.status === "New" && q.lead_id
      ? `<a class="btn small" href="#/lead/${q.lead_id}">Open lead</a><button class="btn ghost small" data-handled="${q.id}">Mark handled</button>`
      : q.status === "New"
      ? `<button class="btn small" data-add="${q.id}">Add to leads</button><button class="btn ghost small" data-dismiss="${q.id}">Dismiss</button>`
      : q.lead_id ? `<a class="btn ghost small" href="#/lead/${q.lead_id}">Open lead</a>` : `<span class="pill">${esc(q.status)}</span>`;
    return `<div class="trow inq">
      <div class="trow-main">
        <span class="trow-name">${esc(q.business)}</span>
        <span class="trow-contact">${esc(q.name)}${usable(q.trade) ? " · " + esc(q.trade) : ""}</span>
        <span class="muted small">${fmtTime(q.created_at)}${usable(q.email) ? ` · <a href="mailto:${esc(q.email)}">${esc(q.email)}</a>` : ""}${site ? ` · <a href="${esc(site)}" target="_blank" rel="noopener">${esc(q.website)}</a>` : " · No website"}</span>
        ${/^(Text|Email|Instagram|Facebook|Note) reply$/.test(q.source || "") ? `<span class="muted small">From: <b>${esc(q.source === "Note reply" ? "DM reply" : q.source)}</b> to our cold ${({ "Text reply": "text", "Email reply": "email" })[q.source] || "DM"}</span>` : isSocial(q) ? `<span class="muted small">Reached out by: <b>${esc(q.source)}</b>${chat ? ` · <a href="${esc(chat)}" target="_blank" rel="noopener">Open the conversation</a>` : ""}</span>` : usable(q.source) ? `<span class="muted small">Heard about us: <b>${esc(q.source)}</b></span>` : ""}
        ${usable(q.message) ? `<span class="inq-msg">“${esc(q.message)}”</span>` : ""}
      </div>
      <div class="trow-extra">${btns}</div>
      ${usable(q.phone) ? "" : `<span class="muted small trow-phone">No phone yet</span>`}
      <a class="trow-phone" ${usable(q.phone) ? "" : "hidden "}href="tel:${esc(tel(q.phone))}"><svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg>${esc(q.phone)}</a>
    </div>`;
  }

  async function inquiredView() {
    const { data: qs, error } = await sb.from("inquiries").select("*").order("created_at", { ascending: false });
    if (error) return fail(error);
    const fresh = qs.filter((q) => q.status === "New"), warm = qs.filter((q) => q.status === "Warm"), done = qs.filter((q) => q.status !== "New" && q.status !== "Warm");
    app.innerHTML = `
      <h2 class="h">Inquired <span class="muted">(${fresh.length})</span></h2>
      <p class="muted small tab-hint">Requests from the AWD website form, plus people who messaged us on Facebook, Instagram, LinkedIn or Yelp. Call them, then Add to leads to work them like any other lead.</p>
      <div class="tlist">${fresh.map(inquiryRow).join("") || `<p class="muted pad">No new inquiries yet.</p>`}</div>
      <h2 class="h">Warm leads <span class="muted">(${warm.length})</span></h2>
      <p class="muted small tab-hint">Said they'd like to see it, but never gave a time or gave a vague answer ("I don't have time"). They are NOT waiting for a call: no design is built until they book a time. Check back later, don't push.</p>
      <div class="tlist">${warm.map(inquiryRow).join("") || `<p class="muted pad">No warm leads yet.</p>`}</div>
      ${done.length ? `<h3 class="sub-h">Handled <span class="muted">(${done.length})</span></h3><div class="tlist">${done.map(inquiryRow).join("")}</div>` : ""}`;
    refreshInquiryCount();
    app.querySelectorAll("[data-add]").forEach((b) => b.onclick = async () => {
      const q = qs.find((x) => x.id === b.dataset.add);
      b.disabled = true;
      const hasSite = usable(q.website);
      const lead = {
        business_name: q.business, owner_name: q.name, owner_phone: q.phone, owner_phone_type: "Direct",
        owner_email: q.email || null, owner_email_status: q.email ? "Verified" : null, trade: q.trade || null,
        website: hasSite ? q.website : null, list: hasSite ? "B" : "A", website_status: hasSite ? null : "None",
        lead_status: "Qualified", call_status: "New", sources: (isSocial(q) ? "Reached out by " + q.source + " " : "Website inquiry form ") + q.created_at.slice(0, 10) + (q.source && !isSocial(q) ? " (heard about us: " + q.source + ")" : "")
      };
      const { data, error: e1 } = await sb.from("leads").insert(lead).select("id").single();
      if (e1) { b.disabled = false; return fail(e1); }
      await sb.from("activities").insert({ lead_id: data.id, kind: "Note", note: `${isSocial(q) ? "Reached out by " + q.source + ", added" : "Inquired through the website form on"} ${fmtTime(q.created_at)}.${q.source && !isSocial(q) ? "\nHeard about us: " + q.source : ""}${q.message ? "\nMessage: " + q.message : ""}` });
      const { error: e2 } = await sb.from("inquiries").update({ status: "Added to leads", lead_id: data.id }).eq("id", q.id);
      if (e2) return fail(e2);
      toast(`${q.business} added to leads`); location.hash = "#/lead/" + data.id;
    });
    app.querySelectorAll("[data-hot]").forEach((b) => b.onclick = async () => {
      const { error: e1 } = await sb.from("inquiries").update({ status: "New" }).eq("id", b.dataset.hot);
      if (e1) return fail(e1);
      toast("Moved to Inquired"); inquiredView();
    });
    app.querySelectorAll("[data-handled]").forEach((b) => b.onclick = async () => {
      const { error: e1 } = await sb.from("inquiries").update({ status: "Handled" }).eq("id", b.dataset.handled);
      if (e1) return fail(e1);
      toast("Marked handled"); inquiredView();
    });
    app.querySelectorAll("[data-dismiss]").forEach((b) => b.onclick = async () => {
      const q = qs.find((x) => x.id === b.dataset.dismiss);
      if (!confirm(`Dismiss the inquiry from ${q.business}? (Spam, duplicate, etc.)`)) return;
      const { error: e1 } = await sb.from("inquiries").update({ status: "Dismissed" }).eq("id", q.id);
      if (e1) return fail(e1);
      toast("Inquiry dismissed"); inquiredView();
    });
  }

  // ---------- Script: both AWD call scripts (generated from the vault by sync/build_scripts.py) ----------
  function scriptView() {
    const S = window.AWD_SCRIPTS || {};
    let which = "A";
    try { which = localStorage.getItem("awd-script-tab") || "A"; } catch (e) {}
    const draw = () => {
      app.innerHTML = `
        <div class="script-head">
          <h2 class="h">Call script</h2>
          <div class="script-tabs" role="tablist">
            <button role="tab" class="${which === "A" ? "on" : ""}" data-s="A" aria-selected="${which === "A"}">No website <span>List A</span></button>
            <button role="tab" class="${which === "B" ? "on" : ""}" data-s="B" aria-selected="${which === "B"}">Has a website <span>List B</span></button>
          </div>
        </div>
        <article class="card pad script">${S[which] || '<p class="muted">Script not loaded.</p>'}</article>`;
      app.querySelectorAll(".script-tabs button").forEach((b) => b.onclick = () => {
        which = b.dataset.s;
        try { localStorage.setItem("awd-script-tab", which); } catch (e) {}
        draw();
      });
    };
    draw();
  }

  async function todayView() {
    const { data: leads, error } = await allRows(() => sb.from("leads").select("*").order("follow_up_date", { ascending: true, nullsFirst: false }));
    if (error) return fail(error);
    const open = (l) => !CLOSED.includes(l.call_status);
    const due = leads.filter((l) => open(l) && l.follow_up_date && l.follow_up_date <= today() && !isOnlyEmail(l));
    const fresh = leads.filter((l) => notCalled(l) && !hasMeeting(l) && !isOnlyEmail(l)); // to call: no meeting booked, has a phone
    const count = (s) => leads.filter((l) => l.call_status === s).length;
    setNavCounts(leads);
    app.innerHTML = `
      ${window.AbbyRunner ? AbbyRunner.html(leads) : ""}
      <section class="stats">
        ${[["Total leads", leads.length], ["New", count("New")], ["Design sent", count("Design Sent")], ["Follow up", count("Follow Up") + count("Callback")], ["Won", count("Won")]]
          .map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join("")}
      </section>
      <h2 class="h">Due today or overdue <span class="muted">(${due.length})</span></h2>
      <div class="tlist">${due.map((l) => todayRow(l, true)).join("") || `<p class="muted pad">Nothing due. Nice.</p>`}</div>
      <h2 class="h">New, not called yet <span class="muted">(${fresh.length})</span></h2>
      <div class="tlist">${fresh.slice(0, 50).map((l) => todayRow(l)).join("") || `<p class="muted pad">No new leads. <a href="#/import">Import Abby's list</a> or <a href="#/new">add one</a>.</p>`}</div>`;
    app.querySelectorAll(".trow").forEach((r) => r.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = r.dataset.href; }));
    if (window.AbbyRunner) AbbyRunner.start(leads);
    // Failed, canceled, refunded or unmatched Stripe payments: one line that opens Deals (admins only).
    if (isAdmin()) stripeOpen().then(({ data }) => {
      const n = (data || []).filter((r) => r.status !== "pending" || !r.lead_id).length, stats = app.querySelector(".stats");
      if (n && stats && location.hash.replace(/^#\/?/, "").split("/")[0].match(/^(today)?$/)) stats.insertAdjacentHTML("beforebegin", `<a class="card pad stripe-line" href="#/deals">⚠️ ${n} Stripe payment${n === 1 ? " needs" : "s need"} a look. Open Deals →</a>`);
    });
  }

  // ---------- Calendar: booked meetings and call backs (red), month grid + upcoming list ----------
  // Follow-ups were taken off the calendar (2026-11-16, Johnathon); they have their own Follow-ups tab.
  let calMonth = null; // "YYYY-MM" being shown
  async function calendarView() {
    const synced = await withTimeout(gcalSync(true), 6000); // fresh changes from Google first (gives up after 6 s)
    const { data: meets, error: mErr } = await sb.from("meetings").select("*, leads(business_name, owner_name)").neq("status", "canceled").order("starts_at", { ascending: true });
    const t = today();
    if (!calMonth) calMonth = t.slice(0, 7);
    // events by day: { day: "YYYY-MM-DD", type: "meet"|"fu", ... }
    const events = [];
    // Callbacks show in red (type "cb"), meetings in blue.
    // Google Calendar events (kind "Google") are green; ones not linked to a lead show their title and don't link anywhere.
    (meets || []).forEach((m) => { const gg = m.kind === GOOGLE; events.push({ day: localDay(m.starts_at), type: isCallback(m) ? "cb" : gg ? "gg" : "meet", lead: m.lead_id,
      name: (m.leads && m.leads.business_name) || (gg ? m.note || "Google event" : "Lead"),
      time: isAllDay(m) ? "All day" : new Date(m.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }), kind: m.kind, done: m.status === "done",
      sub: isCallback(m) ? ["Call back", m.location, m.note, byWho(m) && "by " + byWho(m)].filter(Boolean).join(" · ") : gg ? ["Google Calendar", m.lead_id && m.note, m.location].filter(Boolean).join(" · ") : [m.kind, `${m.duration_min} min`, m.location, m.meeting_url && "Video link", byWho(m) && "by " + byWho(m)].filter(Boolean).join(" · "), sort: m.starts_at,
      join: !isCallback(m) && m.status === "scheduled" ? m.meeting_url : null }); });
    // Chronological (2026-12-06, Johnathon): callbacks, meetings and Google events mixed together by start time,
    // all-day events first in their day. Compared as real times, since starts_at can come back in different offsets.
    const at = (e) => (e.time === "All day" ? -Infinity : new Date(e.sort).getTime() || 0);
    events.sort((a, b) => a.day.localeCompare(b.day) || at(a) - at(b));
    const byDay = {};
    events.forEach((e) => (byDay[e.day] = byDay[e.day] || []).push(e));

    const [y, mo] = calMonth.split("-").map(Number);
    const first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
    const ymd = (d) => `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const shift = (n) => { const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
    const tagOpen = (cls, e, extra = "") => e.lead ? `<a class="${cls}" href="#/lead/${e.lead}"${extra}>` : `<span class="${cls}"${extra}>`;
    const tagClose = (e) => e.lead ? "</a>" : "</span>";
    const chip = (e) => `${tagOpen(`cal-ev ${e.type}${e.late ? " late" : ""}${e.done ? " done" : ""}`, e, ` title="${esc(e.name + (e.sub ? " · " + e.sub : ""))}"`)}${e.type === "meet" ? `${MEETING_ICON[e.kind] || "📅"} ${esc(e.time)} ` : e.type === "cb" ? `☎️ ${esc(e.time)} ` : e.type === "gg" ? `🗓️ ${esc(e.time)} ` : "↻ "}${esc(e.name)}${tagClose(e)}`;
    let cells = "";
    for (let i = 0; i < first.getDay(); i++) cells += `<div class="cal-day blank"></div>`;
    for (let d = 1; d <= days; d++) {
      const key = ymd(d), list = byDay[key] || [];
      cells += `<div class="cal-day${key === t ? " today" : ""}${key < t ? " past" : ""}"><span class="cal-num">${d}</span>${list.slice(0, 4).map(chip).join("")}${list.length > 4 ? `<span class="cal-more">+${list.length - 4} more</span>` : ""}</div>`;
    }
    const lateFu = events.filter((e) => e.type === "fu" && e.late);
    const ahead = events.filter((e) => e.day >= t && !e.done).slice(0, 40);
    const row = (e) => `${tagOpen("agenda-row", e)}<span class="agenda-tag ${e.type}">${e.type === "meet" ? "Meeting" : e.type === "cb" ? "Callback" : e.type === "gg" ? "Google" : "Follow-up"}</span>
      <span><b>${esc(e.name)}</b>${e.type !== "fu" ? ` · ${esc(e.time)}` : ""}<br><span class="muted small">${esc(e.sub || "")}</span></span>${tagClose(e)}${e.join ? `<div class="agenda-join"><a class="btn small join-btn" href="${esc(e.join)}" target="_blank" rel="noopener">Join meeting</a><button type="button" class="btn ghost small" data-copy-link="${esc(e.join)}">Copy link</button></div>` : ""}`;
    const groupRows = (list) => { let out = "", last = ""; list.forEach((e) => { if (e.day !== last) { last = e.day; out += `<div class="agenda-day">${e.day === t ? "Today · " : ""}${esc(fmtDate(e.day))}</div>`; } out += row(e); }); return out; };

    app.innerHTML = `
      <div class="cal-top"><h2 class="h">Calendar</h2>
        <div class="cal-nav"><button class="btn ghost small" id="cal-prev" aria-label="Previous month">‹</button>
          <b>${first.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</b>
          <button class="btn ghost small" id="cal-next" aria-label="Next month">›</button>
          <button class="btn ghost small" id="cal-today">Today</button></div></div>
      <p class="muted small cal-key"><span class="cal-ev meet">📅 Meeting</span> <span class="cal-ev cb">☎️ Callback</span> <span class="cal-ev gg">🗓️ Google Calendar</span> · Book meetings and call backs from a lead's page. Follow-ups are on the Follow-ups tab.
        ${synced && synced.connected ? `Synced with Google Calendar${synced.ok ? "" : ` <span class="pill warn">Google sync problem: ${esc(synced.error || synced.errors?.[0] || "")}</span>`}.` : ""}</p>
      ${mErr ? `<p class="pill warn">Meetings aren't set up yet (run meetings.sql).</p>` : ""}
      <section class="card cal">
        ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<div class="cal-dow">${d}</div>`).join("")}
        ${cells}
      </section>
      ${lateFu.length ? `<h2 class="h">Overdue follow-ups <span class="muted">(${lateFu.length})</span></h2><div class="card agenda">${groupRows(lateFu)}</div>` : ""}
      <h2 class="h">Upcoming <span class="muted">(${ahead.length})</span></h2>
      <div class="card agenda">${ahead.length ? groupRows(ahead) : `<p class="muted pad">Nothing scheduled.</p>`}</div>`;
    document.getElementById("cal-prev").onclick = () => { calMonth = shift(-1); calendarView(); };
    document.getElementById("cal-next").onclick = () => { calMonth = shift(1); calendarView(); };
    document.getElementById("cal-today").onclick = () => { calMonth = t.slice(0, 7); calendarView(); };
    bindLinkButtons(app);
  }

  async function leadsView() {
    const { data: leads, error } = await allRows(() => sb.from("leads").select("*").order("updated_at", { ascending: false }));
    if (error) return fail(error);
    const uniq = (k) => [...new Set(leads.map((l) => l[k]).filter(usable))].sort();
    const sel = (id, label, opts) => `<select id="${id}"><option value="">${label}</option>${opts.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`;
    app.innerHTML = `
      <div class="filters">
        <input id="q" type="search" placeholder="Search business, owner, phone…">
        ${sel("f-status", "All call statuses", CALL_STATUSES)}
        ${sel("f-list", "Lists A + B", ["A", "B"])}
        ${sel("f-lead", "Qualified + Missing", LEAD_STATUSES)}
        ${sel("f-trade", "All industries", uniq("trade"))}
        ${sel("f-city", "All cities", uniq("city"))}
      </div>
      <p class="muted small" id="count"></p>
      <div class="list" id="rows"></div>
      <p class="pad"><button class="btn ghost" id="export">Export CSV</button></p>`;
    const ids = ["q", "f-status", "f-list", "f-lead", "f-trade", "f-city"];
    const draw = () => {
      const [q, st, li, ls, tr, ci] = ids.map((i) => document.getElementById(i).value.toLowerCase());
      const rows = leads.filter((l) =>
        leadMatches(l, q) &&
        (!st || (l.call_status || "").toLowerCase() === st) && (!li || (l.list || "").toLowerCase() === li) &&
        (!ls || (l.lead_status || "").toLowerCase() === ls) && (!tr || (l.trade || "").toLowerCase() === tr) && (!ci || (l.city || "").toLowerCase() === ci));
      document.getElementById("count").textContent = `${rows.length} of ${leads.length} leads`;
      document.getElementById("rows").innerHTML = rows.map(leadRow).join("") || `<p class="muted pad">No matches.</p>`;
    };
    ids.forEach((i) => document.getElementById(i).addEventListener("input", draw));
    document.getElementById("export").onclick = () => {
      const csv = Papa.unparse(leads.map(({ id, ...rest }) => rest));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `awd-leads-${today()}.csv`; a.click();
    };
    draw();
  }

  // Search: type a phone number (any format), name, business or email; finds leads and website requests.
  // Built for callbacks from an unknown number: shows the contact card right in the results.
  let searchQ = "";
  async function searchView() {
    const [{ data: leads, error }, { data: inqs }] = await Promise.all([
      allRows(() => sb.from("leads").select("*").order("updated_at", { ascending: false })),
      sb.from("inquiries").select("*").order("created_at", { ascending: false })
    ]);
    if (error) return fail(error);
    app.innerHTML = `
      <h2 class="h">Search</h2>
      <div class="filters search-box">
        <input id="sq" type="search" inputmode="search" autocomplete="off" placeholder="Phone number, name, business or email" value="${esc(searchQ)}">
      </div>
      <p class="muted small tab-hint">Got a call from a number you don't recognize? Type it in any format (8324963061, 832-496-3061, +1 832…), or just the last 4 digits.</p>
      <div id="sres"></div>`;
    const box = document.getElementById("sq");
    const card = (l, hit) => {
      const phones = LEAD_PHONES.filter(([k]) => usable(l[k]));
      return `<div class="card pad sres">
        <div class="sres-head">
          <a href="#/lead/${l.id}"><b>${esc(l.business_name)}</b></a>
          <span class="pill ${statusClass(l.call_status)}">${esc(l.call_status)}</span>
          ${hit ? `<span class="pill list">Matched ${esc(hit.toLowerCase())}</span>` : ""}
        </div>
        <div class="muted">${esc([l.owner_name, l.owner_title, l.trade, l.city].filter(usable).join(" · ")) || "No contact name"}</div>
        <div class="sres-actions">
          ${phones.map(([k, t]) => `<a class="btn small" href="tel:${esc(tel(l[k]))}"${callAt(l.id, l.business_name)}>📞 ${esc(t)} · ${esc(l[k])}</a>`).join("")}
          ${usable(l.owner_email) ? `<a class="btn ghost small" href="mailto:${esc(l.owner_email)}">✉ ${esc(l.owner_email)}</a>` : ""}
          <a class="btn ghost small" href="#/lead/${l.id}">Open lead</a>
        </div>
        ${l.follow_up_date ? `<div class="muted small">Follow up ${fmtDate(l.follow_up_date)}${usable(l.next_step) ? " · " + esc(l.next_step) : ""}</div>` : ""}
      </div>`;
    };
    const inqCard = (q, hit) => `<div class="card pad sres">
        <div class="sres-head"><b>${esc(q.business)}</b><span class="pill">Website request · ${esc(q.status)}</span>${hit ? `<span class="pill list">Matched phone</span>` : ""}</div>
        <div class="muted">${esc([q.name, q.trade].filter(usable).join(" · "))} · ${fmtTime(q.created_at)}</div>
        <div class="sres-actions">
          ${usable(q.phone) ? `<a class="btn small" href="tel:${esc(tel(q.phone))}">📞 ${esc(q.phone)}</a>` : ""}
          ${usable(q.email) ? `<a class="btn ghost small" href="mailto:${esc(q.email)}">✉ ${esc(q.email)}</a>` : ""}
          ${q.lead_id ? `<a class="btn ghost small" href="#/lead/${q.lead_id}">Open lead</a>` : `<a class="btn ghost small" href="#/inquired">Open Inquired</a>`}
        </div>
      </div>`;
    const draw = () => {
      searchQ = box.value.trim();
      const q = searchQ.toLowerCase();
      const out = document.getElementById("sres");
      if (q.length < 2) { out.innerHTML = ""; return; }
      const ls = leads.filter((l) => leadMatches(l, q));
      const is = (inqs || []).filter((x) => !x.lead_id || !ls.some((l) => l.id === x.lead_id))
        .filter((x) => [x.business, x.name, x.email, x.phone, x.trade].join(" ").toLowerCase().includes(q) || !!phoneHit(x, [["phone", "Phone"]], q));
      out.innerHTML = (ls.length || is.length)
        ? `<p class="muted small">${ls.length} lead${ls.length === 1 ? "" : "s"}${is.length ? `, ${is.length} website request${is.length === 1 ? "" : "s"}` : ""}</p>` +
          ls.slice(0, 50).map((l) => card(l, phoneHit(l, LEAD_PHONES, q))).join("") + is.slice(0, 20).map((x) => inqCard(x, phoneHit(x, [["phone", "Phone"]], q))).join("")
        : `<p class="muted pad">No lead or website request matches “${esc(searchQ)}”. <a href="#/new">+ Add it as a new lead</a></p>`;
    };
    box.addEventListener("input", draw);
    draw();
    box.focus();
  }

  // Change a lead's call status from the Pipeline board and log it like the lead page does.
  async function setStatus(l, to) {
    const from = l.call_status;
    if (from === to) return true;
    const { error: e1 } = await sb.from("leads").update({ call_status: to }).eq("id", l.id);
    if (e1) { fail(e1); return false; }
    await sb.from("activities").insert({ lead_id: l.id, kind: "Note", note: `Status: ${from} → ${to}` });
    l.call_status = to;
    toast(`${l.business_name} moved to ${to}`);
    return true;
  }

  // ---------- Pipeline: board of every open lead by call status; drag a card (or pick on a phone) to move it ----------
  // Disqualified / Do Not Call need a reason, so they stay on the Disqualified tab and aren't columns here.
  const PIPE = ["New", "Called", "Callback", "Follow Up", "Design Sent", "Won", "Not Interested"];
  let pipeQ = "", pipeList = "";
  async function pipelineView() {
    const { data: leads, error } = await allRows(() => sb.from("leads").select("*").order("updated_at", { ascending: false }));
    if (error) return fail(error);
    setNavCounts(leads);
    app.innerHTML = `
      <div class="page-head">
        <h2 class="h">Pipeline</h2>
        <div class="page-tools">
          <input id="pq" type="search" placeholder="Search business, owner, phone…" value="${esc(pipeQ)}">
          <select id="pl"><option value="">Lists A + B</option>${["A", "B"].map((x) => `<option value="${x}" ${pipeList === x ? "selected" : ""}>List ${x}</option>`).join("")}</select>
        </div>
      </div>
      <p class="muted small tab-hint">Drag a card to another column to change its call status (it's logged in the lead's history). On a phone, use the menu on the card. Disqualified leads are on the <a href="#/disqualified">Disqualified</a> tab.</p>
      <div class="board-wrap"><div class="board" id="board"></div></div>`;
    const card = (l) => {
      const phone = usable(l.owner_phone) ? l.owner_phone : l.business_phone;
      const late = l.follow_up_date && l.follow_up_date < today() && !CLOSED.includes(l.call_status);
      return `<div class="bcard" draggable="true" data-id="${l.id}" data-href="#/lead/${l.id}">
        <a class="bcard-name" href="#/lead/${l.id}">${esc(l.business_name)}</a>
        <span class="small">${usable(l.owner_name) ? esc(l.owner_name.split(" (")[0]) : '<span class="no-contact">No contact name</span>'}</span>
        <span class="muted small">${esc([l.city, l.list && "List " + l.list].filter(usable).join(" · "))}</span>
        ${l.lead_status === "Missing Info" ? `<span class="trow-missing">Missing info</span>` : ""}
        ${l.follow_up_date ? `<span class="due ${late ? "late" : ""}">${late ? "Overdue · " : "Follow up "}${fmtDate(l.follow_up_date)}</span>` : ""}
        <div class="bcard-foot">
          ${usable(phone) ? `<a class="bcard-call" href="tel:${esc(tel(phone))}"${callAt(l.id, l.business_name)}>📞 ${esc(phone)}</a>` : `<span class="muted small">No phone</span>`}
          <select class="bmove" data-id="${l.id}" aria-label="Move to">${PIPE.map((s) => `<option ${s === l.call_status ? "selected" : ""}>${s}</option>`).join("")}</select>
        </div>
      </div>`;
    };
    const draw = () => {
      pipeQ = document.getElementById("pq").value.trim(); pipeList = document.getElementById("pl").value;
      const q = pipeQ.toLowerCase();
      const shown = leads.filter((l) => PIPE.includes(l.call_status) && leadMatches(l, q) && (!pipeList || l.list === pipeList));
      document.getElementById("board").innerHTML = PIPE.map((s) => {
        const col = shown.filter((l) => l.call_status === s);
        return `<section class="bcol" data-status="${esc(s)}">
          <header class="bcol-head"><span class="pill ${statusClass(s)}">${esc(s)}</span><b>${col.length}</b></header>
          <div class="bcol-body">${col.map(card).join("") || `<p class="muted small bcol-empty">Drop a lead here</p>`}</div>
        </section>`;
      }).join("");
    };
    const move = async (id, to) => {
      const l = leads.find((x) => String(x.id) === String(id));
      if (l && (await setStatus(l, to))) draw();
    };
    const board = document.getElementById("board");
    board.addEventListener("click", (e) => { const c = e.target.closest(".bcard"); if (c && !e.target.closest("a, select")) location.hash = c.dataset.href; });
    board.addEventListener("change", (e) => { if (e.target.matches(".bmove")) move(e.target.dataset.id, e.target.value); });
    board.addEventListener("dragstart", (e) => { const c = e.target.closest(".bcard"); if (!c) return; e.dataTransfer.setData("text/plain", c.dataset.id); e.dataTransfer.effectAllowed = "move"; c.classList.add("dragging"); });
    board.addEventListener("dragend", (e) => { const c = e.target.closest(".bcard"); if (c) c.classList.remove("dragging"); });
    board.addEventListener("dragover", (e) => { const col = e.target.closest(".bcol"); if (!col) return; e.preventDefault(); board.querySelectorAll(".bcol.over").forEach((x) => x !== col && x.classList.remove("over")); col.classList.add("over"); });
    board.addEventListener("dragleave", (e) => { const col = e.target.closest(".bcol"); if (col && !col.contains(e.relatedTarget)) col.classList.remove("over"); });
    board.addEventListener("drop", (e) => {
      const col = e.target.closest(".bcol"); if (!col) return;
      e.preventDefault(); col.classList.remove("over");
      move(e.dataTransfer.getData("text/plain"), col.dataset.status);
    });
    ["pq", "pl"].forEach((i) => document.getElementById(i).addEventListener("input", draw));
    draw();
  }

  // ---------- Deals (2026-11-05): current ongoing deals, one card per deal, by stage ----------
  // A deal is started from a lead page (🤝 Deal) or here. Moving it logs the change in the lead's history.
  const DEAL_STAGES = ["Meeting set", "Design in progress", "Design shown", "Payment link sent", "Won", "Lost"];
  const DEAL_OPEN = DEAL_STAGES.slice(0, 4);
  const DEAL_LOST_STATUSES = ["Not Interested", "Do Not Call", "Disqualified"];

  // Automatic deals (Johnathon 2026-11-05: "anytime a meeting has been set up or anything regarding the next step ... put them in the deals tab").
  // Runs each time the Deals tab opens. A contact gets a deal as soon as it has a meeting, a Dex design (asked for or built),
  // a design sent, or a payment link sent; the deal only ever moves forward. Won / lost call statuses close an open deal.
  // Manual changes stay: auto never moves a deal back, and never reopens a Won or Lost one.
  async function syncDeals() {
    const [{ data: deals, error }, { data: leads }, { data: meets }, { data: reqs }, { data: designs }, { data: acts }] = await Promise.all([
      sb.from("deals").select("id,lead_id,stage,upfront,monthly"),
      allRows(() => sb.from("leads").select("id,business_name,call_status")),
      sb.from("meetings").select("lead_id,status").in("status", ["scheduled", "done"]).neq("kind", CALLBACK).not("lead_id", "is", null),
      sb.from("design_requests").select("business,status"),
      sb.from("designs").select("business,status,pkg,upfront,monthly"),
      sb.from("activities").select("*").or('kind.eq."Design sent",kind.eq.Payment,note.like."Payment link*",note.like."Asked Dex*",note.like."Deal removed*"')
    ]);
    if (error) return;
    const key = (s) => String(s || "").trim().toLowerCase();
    const want = new Map(); // lead id -> furthest stage reached
    const bump = (id, stage) => { if (DEAL_STAGES.indexOf(stage) > DEAL_STAGES.indexOf(want.get(id) || "")) want.set(id, stage); };
    const byName = new Map((leads || []).map((l) => [key(l.business_name), l]));
    const design = new Map();
    (meets || []).forEach((m) => bump(m.lead_id, "Meeting set"));
    (reqs || []).forEach((r) => { const l = byName.get(key(r.business)); if (l) bump(l.id, "Design in progress"); });
    (designs || []).forEach((d) => {
      const l = byName.get(key(d.business)); if (!l) return;
      design.set(l.id, d);
      bump(l.id, ["sent", "approved"].includes(d.status) ? "Design shown" : ["paid", "live"].includes(d.status) ? "Won" : "Design in progress");
    });
    const removed = new Set((acts || []).filter((a) => /^Deal removed/.test(a.note || "")).map((a) => a.lead_id)); // deleted by hand: don't bring it back
    (acts || []).filter((a) => a.kind !== "Payment" && !/^Deal removed/.test(a.note || "")).forEach((a) => bump(a.lead_id, /^Payment link/.test(a.note || "") ? "Payment link sent" : "Design in progress"));
    (leads || []).forEach((l) => { if (l.call_status === "Design Sent") bump(l.id, "Design shown"); if (l.call_status === "Won") bump(l.id, "Won"); });
    // Marked paid on the contact's page = Won, at the price of the link that was paid. New deals take the price of the link that was sent.
    const pays = new Map(), paidLead = new Map(), sentLead = new Map();
    (acts || []).filter((a) => a.kind === "Payment" || /^Payment link/.test(a.note || "")).forEach((a) => { if (!pays.has(a.lead_id)) pays.set(a.lead_id, []); pays.get(a.lead_id).push(a); });
    pays.forEach((list, lid) => {
      const rows = paymentsOf(list), p = rows.find((x) => x.paidAt);
      if (p) { paidLead.set(lid, p); bump(lid, "Won"); }
      if (rows[0]) sentLead.set(lid, rows[0]);
    });
    const price = (p) => ({ package: p.label, upfront: p.upfront, monthly: p.monthly });
    const open = new Map(), closed = new Set();
    (deals || []).forEach((d) => (DEAL_OPEN.includes(d.stage) ? open.set(d.lead_id, d) : closed.add(d.lead_id)));
    const now = new Date().toISOString(), logs = [];
    for (const l of leads || []) {
      const d = open.get(l.id), to = DEAL_LOST_STATUSES.includes(l.call_status) ? "Lost" : want.get(l.id);
      if (!to) continue;
      if (d) {
        if (to !== "Lost" && DEAL_STAGES.indexOf(to) <= DEAL_STAGES.indexOf(d.stage)) continue;
        const paid = to === "Won" && paidLead.get(l.id);
        if (paid) Object.assign(d, price(paid));
        const { error: e } = await sb.from("deals").update({ stage: to, updated_at: now, closed_at: DEAL_OPEN.includes(to) ? null : now, ...(paid ? price(paid) : {}) }).eq("id", d.id);
        if (!e) logs.push({ lead_id: l.id, kind: "Note", note: `Deal (automatic): ${d.stage} → ${to} (${dealValue(d)})` });
      } else if ((DEAL_OPEN.includes(to) || (to === "Won" && paidLead.has(l.id))) && !closed.has(l.id) && !removed.has(l.id)) {
        // New deals only for contacts still in play; a Won or Lost contact without a deal isn't an ongoing deal.
        const ds = design.get(l.id) || {};
        const pkgName = ((typeof window !== "undefined" && window.AWD_PAYMENT_LINKS) || []).find((p) => p.key === ds.pkg);
        const row = { lead_id: l.id, stage: to, package: (pkgName && pkgName.label) || ds.pkg || "New Website", upfront: ds.upfront ?? 199, monthly: ds.monthly ?? 29, updated_at: now, closed_at: to === "Won" ? now : null };
        const link = paidLead.get(l.id) || sentLead.get(l.id);
        if (link) Object.assign(row, price(link));
        const { error: e } = await sb.from("deals").insert(row);
        if (!e) logs.push({ lead_id: l.id, kind: "Note", note: `Deal started (automatic): ${to} (${dealValue(row)})` });
      }
    }
    if (logs.length) await sb.from("activities").insert(logs);
  }
  // Payment tracking (2026-12-29, Johnathon): every payment link sent is already logged as "Payment link copied / opened ...: <package>, <price>".
  // "Mark paid" adds a kind "Payment" entry ("Paid: <package>, <price>"), Undo adds "Not paid: ...". The latest one counts.
  // The amount comes from the link that was sent, so a $100 one-time link is recorded as $100 and no monthly.
  // If the client paid a different amount, the price written in the "Paid: ..." entry wins (2026-12-31).
  // Returns one row per package sent, newest first: { label, detail, sentAt, how, paidAt, by, upfront, monthly }.
  function paymentsOf(acts) {
    const rows = new Map();
    const read = (s) => {
      const p = (window.AWD_PAYMENT_LINKS || []).find((x) => s.startsWith(x.label + ", "));
      const cut = p ? p.label.length : s.indexOf(", ");
      return cut < 0 ? [s, ""] : [s.slice(0, cut), s.slice(cut + 2)];
    };
    const amounts = (detail) => {
      const up = /\$([\d,.]*\d)/.exec(detail), mo = /\$([\d,.]*\d)\/mo/.exec(detail), num = (m) => (m ? Number(m[1].replace(/,/g, "")) : 0);
      return { upfront: /^\$[\d,.]+\/mo/.test(detail) ? 0 : num(up), monthly: num(mo) };
    };
    [...(acts || [])].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).forEach((a) => {
      const sent = /^Payment link (copied|opened in Gmail to send|opened in a text to send): (.+)/.exec(a.note || "");
      const mark = a.kind === "Payment" ? /^(Paid|Not paid): (.+)/.exec(a.note || "") : null;
      if (sent) {
        const [label, detail] = read(sent[2]), old = rows.get(label);
        if (old && old.paidAt) return; // copying a link again after it was paid doesn't make it unpaid
        rows.set(label, { label, detail, sentAt: a.created_at, how: sent[1] === "copied" ? "copied" : /Gmail/.test(sent[1]) ? "email" : "text", paidAt: null, by: "", ...amounts(detail) });
      } else if (mark) {
        const [label, detail] = read(mark[2]);
        // Paid through a link that was never logged here (e.g. Stripe matched them by email): it still counts.
        if (mark[1] === "Paid" && !rows.has(label)) rows.set(label, { label, detail, sentAt: a.created_at, how: "", paidAt: null, by: "", ...amounts(detail) });
        const row = rows.get(label);
        if (row) { Object.assign(row, amounts(mark[1] === "Paid" && detail.includes("$") ? detail : row.detail)); row.paidAt = mark[1] === "Paid" ? a.created_at : null; row.by = row.paidAt ? byWho(a) : ""; }
      }
    });
    return [...rows.values()].sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt));
  }
  const payAmount = (p) => (!p.upfront && p.monthly ? `${money(p.monthly)}/mo` : `${money(p.upfront)}${p.monthly ? ` + ${money(p.monthly)}/mo` : " one time"}`);
  const money = (n) => "$" + Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  // Stripe payments that need a person: nobody matched, a bank payment still clearing, or something failed, was canceled or refunded.
  const stripeOpen = () => sb.from("stripe_payments").select("*, leads(business_name)").eq("handled", false)
    .or("lead_id.is.null,status.neq.paid,kind.in.(monthly_failed,canceled,ending,refund)").order("happened_at", { ascending: false }).limit(50);
  const stripeAmt = (r) => (r.amount == null ? "" : money(r.amount));
  const stripeWhat = (r) => ({ monthly_failed: "Monthly payment failed", first: r.status === "failed" ? "Bank payment failed" : r.status === "pending" ? "Bank payment clearing" : "Paid" })[r.kind] || r.label || "Stripe";
  function stripeHtml(rows, leadOpts) {
    if (!rows.length) return "";
    return `<section class="card pad stripe-look"><h3>⚠️ Stripe needs a look (${rows.length})</h3>${rows.map((r) => {
      const who = (r.leads && r.leads.business_name) || r.payer_business || r.payer_name || "Someone";
      return `<div class="pay-item"><div><b>${r.lead_id ? `<a href="#/lead/${r.lead_id}">${esc(who)}</a>` : esc(who)}</b> <span class="pill warn">${esc(stripeWhat(r))}</span>
        <div class="muted small">${fmtTime(r.happened_at)}${r.kind === "first" ? " · " + esc(r.label) : ""}${r.detail && r.kind === "ending" ? " · " + esc(r.detail) : ""}${r.lead_id ? "" : ` · ${esc([r.payer_name, r.payer_email, r.payer_phone].filter(Boolean).join(" · "))}`}</div>
        ${r.lead_id ? "" : `<div class="stripe-pick"><select data-sp-lead="${esc(r.id)}" aria-label="Contact for this payment"><option value="">Whose payment is this?</option>${leadOpts()}</select><button type="button" class="btn small" data-sp-assign="${esc(r.id)}">Save</button></div>`}</div>
        <div class="stripe-end"><b>${esc(stripeAmt(r))}</b>${r.status === "pending" ? "" : `<button type="button" class="btn ghost small" data-sp-ok="${esc(r.id)}">${r.lead_id ? "Got it" : "Hide"}</button>`}</div></div>`;
    }).join("")}</section>`;
  }
  function wireStripe() {
    const box = app.querySelector(".stripe-look"); if (!box) return;
    box.onclick = async (e) => {
      const ok = e.target.closest("[data-sp-ok]"), as = e.target.closest("[data-sp-assign]"), b = ok || as;
      if (!b || b.disabled) return;
      if (ok) {
        b.disabled = true;
        const { error } = await sb.from("stripe_payments").update({ handled: true }).eq("id", ok.dataset.spOk);
        if (error) { b.disabled = false; return fail(error); }
        return dealsView();
      }
      const sel = [...box.querySelectorAll("[data-sp-lead]")].find((s) => s.dataset.spLead === as.dataset.spAssign);
      if (!sel.value) return toast("Pick a contact first", true);
      b.disabled = true;
      const { data: s } = await sb.auth.getSession();
      const res = await fetch("/api/stripe/assign", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session.access_token}` }, body: JSON.stringify({ id: as.dataset.spAssign, lead_id: sel.value }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { b.disabled = false; return toast(j.error || "Couldn't save it", true); }
      toast("Payment saved to the contact"); dealsView();
    };
  }
  const dealValue = (d) => `${money(d.upfront)}${Number(d.monthly) ? ` + ${money(d.monthly)}/mo` : ""}`;
  async function dealsView(newFor) {
    await syncDeals().catch((e) => console.warn("deal sync", e));
    const [{ data: deals, error }, { data: leads, error: lErr }, { data: payLog, error: pErr }, { data: stripeRows, error: sErr }] = await Promise.all([
      sb.from("deals").select("*, leads(business_name, owner_name, owner_phone, business_phone, city)").order("updated_at", { ascending: false }),
      allRows(() => sb.from("leads").select("id,business_name,city,call_status").neq("call_status", "Disqualified").order("business_name")),
      allRows(() => sb.from("activities").select("*, leads(business_name, owner_name)").or('kind.eq.Payment,note.like."Payment link*"').order("created_at")),
      stripeOpen()
    ]);
    if (sErr) console.warn("stripe payments", sErr.message); // before stripe.sql runs there's no table: the page works as before
    if (lErr) return fail(lErr);
    if (pErr) return fail(pErr);
    // Payments: who has paid and who hasn't, from the links sent on each contact's page.
    const payBy = new Map();
    (payLog || []).forEach((a) => { if (!payBy.has(a.lead_id)) payBy.set(a.lead_id, []); payBy.get(a.lead_id).push(a); });
    const waiting = [], paidUp = [];
    payBy.forEach((list, lid) => {
      const rows = paymentsOf(list), lead = list[0].leads || {}, done = rows.filter((p) => p.paidAt);
      if (done.length) done.forEach((p) => paidUp.push({ ...p, lid, lead })); else if (rows.length) waiting.push({ ...rows[0], lid, lead });
    });
    waiting.sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt)); paidUp.sort((a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt));
    const payList = (rows, none) => rows.map((p) => `<a class="pay-item" href="#/lead/${p.lid}"><div><b>${esc(p.lead.business_name || "Lead")}</b>${usable(p.lead.owner_name) ? ` <span class="muted small">${esc(p.lead.owner_name.split(" (")[0])}</span>` : ""}
      <div class="muted small">${p.paidAt ? `Paid ${fmtTime(p.paidAt)}` : `Sent ${fmtTime(p.sentAt)}`} · ${esc(p.label)}</div></div><b>${esc(payAmount(p))}</b></a>`).join("") || `<p class="muted small">${none}</p>`;
    if (error) {
      app.innerHTML = `<h2 class="h">Deals</h2><section class="card pad"><p><b>One-time setup needed.</b> Paste the file <code>CRM App/app/deals.sql</code> into Supabase → SQL Editor → New query → Run, then reload this page.</p><p class="muted small">${esc(error.message)}</p></section>`;
      return;
    }
    const open = deals.filter((d) => DEAL_OPEN.includes(d.stage));
    const cutoff = Date.now() - 30 * 864e5;
    const recent = deals.filter((d) => !DEAL_OPEN.includes(d.stage) && Date.parse(d.closed_at || d.updated_at) >= cutoff);
    const nb = nav.querySelector('[data-count="deals"]');
    if (nb) nb.textContent = open.length || "";
    const pipeTotal = open.reduce((s, d) => s + Number(d.upfront || 0), 0), pipeMonthly = open.reduce((s, d) => s + Number(d.monthly || 0), 0);
    const leadOpts = (sel) => leads.map((l) => `<option value="${l.id}" ${String(l.id) === String(sel) ? "selected" : ""}>${esc(l.business_name)}${usable(l.city) ? " · " + esc(l.city) : ""}</option>`).join("");
    const form = (d = {}) => `
      <form class="deal-form card pad" data-deal="${d.id || ""}">
        <h3 class="sec-h" style="margin-top:0">${d.id ? "Edit deal" : "New deal"}</h3>
        <div class="deal-grid">
          <label>Contact<select name="lead_id" required ${d.id ? "disabled" : ""}><option value="">Pick a contact…</option>${leadOpts(d.lead_id || newFor)}</select></label>
          <label>Stage<select name="stage">${DEAL_STAGES.map((s) => `<option ${s === (d.stage || "Meeting set") ? "selected" : ""}>${s}</option>`).join("")}</select></label>
          <label>Package<input name="package" value="${esc(d.package || "New Website")}" autocomplete="off"></label>
          <label>Upfront ($)<input name="upfront" type="number" min="0" step="1" value="${d.upfront ?? 199}"></label>
          <label>Monthly ($)<input name="monthly" type="number" min="0" step="1" value="${d.monthly ?? 29}"></label>
          <label>Expected close<input name="close_date" type="date" value="${d.close_date || ""}"></label>
          <label class="span2">Next step<input name="next_step" value="${esc(d.next_step || "")}" placeholder="e.g. Send payment link after he picks colors" autocomplete="off"></label>
          <label class="span2">Notes<textarea name="note" rows="2">${esc(d.note || "")}</textarea></label>
        </div>
        <div class="actions"><button class="btn">${d.id ? "Save" : "Add deal"}</button><button type="button" class="btn ghost" data-deal-cancel>Cancel</button>
          ${d.id ? `<button type="button" class="btn ghost danger" data-deal-del="${d.id}">Delete deal</button>` : ""}</div>
      </form>`;
    const card = (d) => {
      const l = d.leads || {}, phone = usable(l.owner_phone) ? l.owner_phone : l.business_phone;
      const late = d.close_date && d.close_date < today() && DEAL_OPEN.includes(d.stage);
      return `<div class="bcard" data-id="${d.id}">
        <a class="bcard-name" href="#/lead/${d.lead_id}">${esc(l.business_name || "Lead")}</a>
        <span class="small"><b>${esc(dealValue(d))}</b>${usable(d.package) ? ` · ${esc(d.package)}` : ""}</span>
        ${usable(l.owner_name) ? `<span class="muted small">${esc(l.owner_name.split(" (")[0])}</span>` : ""}
        ${usable(d.next_step) ? `<span class="small">Next: ${esc(d.next_step)}</span>` : ""}
        ${d.close_date ? `<span class="due ${late ? "late" : ""}">${late ? "Overdue · " : "Close by "}${fmtDate(d.close_date)}</span>` : ""}
        <div class="bcard-foot">
          ${usable(phone) ? `<a class="bcard-call" href="tel:${esc(tel(phone))}"${callAt(d.lead_id, l.business_name)}>📞 ${esc(phone)}</a>` : `<span class="muted small">No phone</span>`}
          <select class="bmove" data-id="${d.id}" aria-label="Move to">${DEAL_STAGES.map((s) => `<option ${s === d.stage ? "selected" : ""}>${s}</option>`).join("")}</select>
        </div>
        <button type="button" class="linkbtn small" data-deal-edit="${d.id}">Edit</button>
      </div>`;
    };
    app.innerHTML = `
      <div class="page-head"><h2 class="h">Deals</h2><div class="page-tools"><button type="button" class="btn" id="deal-new">＋ New deal</button></div></div>
      <p class="muted small tab-hint">Current ongoing deals. Contacts show up here on their own when a meeting is booked, a Dex design is asked for or built, a design is sent, or a payment link is sent, and move forward as they go (a Won or Not Interested status closes the deal). You can also start one from a contact's page (🤝 Deal) or with ＋ New deal. Drag a card or use its menu to change the stage; every change is logged on the contact's history. Won and Lost deals stay here for 30 days.</p>
      <section class="stats">
        <div class="stat"><span>Open deals</span><b>${open.length}</b></div>
        <div class="stat"><span>Open upfront</span><b>${money(pipeTotal)}</b><span>+ ${money(pipeMonthly)}/mo</span></div>
        <div class="stat"><span>Won (30 days)</span><b>${recent.filter((d) => d.stage === "Won").length}</b></div>
      </section>
      ${stripeHtml(stripeRows || [], leadOpts)}
      <section class="pay-over">
        <div class="card pad"><h3>⏳ Waiting for payment (${waiting.length})</h3>${payList(waiting, "Nobody is waiting to pay.")}</div>
        <div class="card pad"><h3>✓ Paid (${paidUp.length})</h3>${payList(paidUp, "Nobody is marked paid yet. Stripe payments show up here on their own; for cash or a check, use Mark paid on the contact's page.")}</div>
      </section>
      <div id="deal-form-slot">${newFor ? form() : ""}</div>
      <div class="board-wrap"><div class="board" id="dboard">${DEAL_STAGES.map((s) => {
        const col = (DEAL_OPEN.includes(s) ? open : recent).filter((d) => d.stage === s);
        return `<section class="bcol" data-status="${esc(s)}">
          <header class="bcol-head"><span class="pill">${esc(s)}</span><b>${col.length}</b></header>
          <div class="bcol-body">${col.map(card).join("") || `<p class="muted small bcol-empty">${DEAL_OPEN.includes(s) ? "Drop a deal here" : "None in the last 30 days"}</p>`}</div>
        </section>`;
      }).join("")}</div></div>`;
    const slot = document.getElementById("deal-form-slot");
    const wire = () => {
      const f = slot.querySelector("form"); if (!f) return;
      f.scrollIntoView({ block: "start", behavior: "smooth" });
      f.querySelector("[data-deal-cancel]").onclick = () => { slot.innerHTML = ""; if (newFor) history.replaceState(null, "", "#/deals"); };
      const del = f.querySelector("[data-deal-del]");
      if (del) del.onclick = async () => {
        if (!confirm("Delete this deal? The contact stays in the CRM, and it won't be added back automatically.")) return;
        const gone = deals.find((d) => d.id === del.dataset.dealDel);
        const { error: e } = await sb.from("deals").delete().eq("id", del.dataset.dealDel);
        if (e) return fail(e);
        if (gone) await sb.from("activities").insert({ lead_id: gone.lead_id, kind: "Note", note: `Deal removed by hand (was ${gone.stage}, ${dealValue(gone)})` });
        toast("Deal deleted"); dealsView();
      };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(f));
        const id = f.dataset.deal, old = id && deals.find((d) => d.id === id);
        const row = { stage: v.stage, package: v.package.trim() || null, upfront: Number(v.upfront) || 0, monthly: Number(v.monthly) || 0,
          next_step: v.next_step.trim() || null, close_date: v.close_date || null, note: v.note.trim() || null, updated_at: new Date().toISOString() };
        if (!DEAL_OPEN.includes(row.stage) && (!old || DEAL_OPEN.includes(old.stage))) row.closed_at = row.updated_at;
        if (DEAL_OPEN.includes(row.stage)) row.closed_at = null;
        const leadId = old ? old.lead_id : v.lead_id;
        const { error: e1 } = id ? await sb.from("deals").update(row).eq("id", id) : await sb.from("deals").insert({ ...row, lead_id: leadId });
        if (e1) return fail(e1);
        const note = old ? (old.stage !== row.stage ? `Deal: ${old.stage} → ${row.stage} (${dealValue(row)})` : "") : `Deal started: ${row.stage} (${dealValue(row)})`;
        if (note) await sb.from("activities").insert({ lead_id: leadId, kind: "Note", note });
        toast(id ? "Deal saved" : "Deal added");
        if (newFor) history.replaceState(null, "", "#/deals");
        dealsView();
      };
    };
    wire();
    wireStripe();
    document.getElementById("deal-new").onclick = () => { slot.innerHTML = form(); wire(); };
    const moveDeal = async (id, to) => {
      const d = deals.find((x) => x.id === id);
      if (!d || d.stage === to) return;
      const now = new Date().toISOString();
      const { error: e } = await sb.from("deals").update({ stage: to, updated_at: now, closed_at: DEAL_OPEN.includes(to) ? null : now }).eq("id", id);
      if (e) return fail(e);
      await sb.from("activities").insert({ lead_id: d.lead_id, kind: "Note", note: `Deal: ${d.stage} → ${to} (${dealValue(d)})` });
      toast(`Moved to ${to}`); dealsView();
    };
    const board = document.getElementById("dboard");
    board.addEventListener("click", (e) => {
      const ed = e.target.closest("[data-deal-edit]");
      if (ed) { slot.innerHTML = form(deals.find((d) => d.id === ed.dataset.dealEdit)); wire(); }
    });
    board.addEventListener("change", (e) => { if (e.target.matches(".bmove")) moveDeal(e.target.dataset.id, e.target.value); });
    board.querySelectorAll(".bcard").forEach((c) => c.draggable = true);
    board.addEventListener("dragstart", (e) => { const c = e.target.closest(".bcard"); if (!c) return; e.dataTransfer.setData("text/plain", c.dataset.id); c.classList.add("dragging"); });
    board.addEventListener("dragend", (e) => { const c = e.target.closest(".bcard"); if (c) c.classList.remove("dragging"); });
    board.addEventListener("dragover", (e) => { const col = e.target.closest(".bcol"); if (!col) return; e.preventDefault(); board.querySelectorAll(".bcol.over").forEach((x) => x !== col && x.classList.remove("over")); col.classList.add("over"); });
    board.addEventListener("dragleave", (e) => { const col = e.target.closest(".bcol"); if (col && !col.contains(e.relatedTarget)) col.classList.remove("over"); });
    board.addEventListener("drop", (e) => { const col = e.target.closest(".bcol"); if (!col) return; e.preventDefault(); col.classList.remove("over"); moveDeal(e.dataTransfer.getData("text/plain"), col.dataset.status); });
  }

  // ---------- Tasks: every open follow-up date and booked meeting as a to-do, with due dates ----------
  // Completing a follow-up clears the lead's follow-up date (same as clearing it on the lead page) and logs it;
  // completing a meeting marks it done, like ✓ Done on the lead page.
  let taskTab = "due";
  async function tasksView() {
    const [{ data: leads, error }, { data: meets, error: mErr }] = await Promise.all([
      allRows(() => sb.from("leads").select("id,business_name,owner_name,owner_phone,business_phone,call_status,follow_up_date,next_step").not("follow_up_date", "is", null)),
      sb.from("meetings").select("*, leads(business_name, owner_name, owner_phone, business_phone)").eq("status", "scheduled").neq("kind", CALLBACK).not("lead_id", "is", null).order("starts_at", { ascending: true })
    ]);
    if (error) return fail(error);
    const t = today();
    const tasks = [
      ...(leads || []).filter((l) => !CLOSED.includes(l.call_status)).map((l) => ({ type: "fu", id: l.id, day: l.follow_up_date, lead: l.id, l,
        title: usable(l.next_step) ? l.next_step : "Follow up", who: l.business_name, contact: l.owner_name, phone: usable(l.owner_phone) ? l.owner_phone : l.business_phone, sort: "" })),
      ...(mErr ? [] : meets || []).map((m) => ({ type: "meet", id: m.id, day: localDay(m.starts_at), lead: m.lead_id, m,
        title: `${m.kind} · ${new Date(m.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`, who: (m.leads && m.leads.business_name) || "Lead",
        contact: m.leads && m.leads.owner_name, phone: m.leads && (usable(m.leads.owner_phone) ? m.leads.owner_phone : m.leads.business_phone), sort: m.starts_at }))
    ].sort((a, b) => a.day.localeCompare(b.day) || a.sort.localeCompare(b.sort));
    const TT = [["due", "Due today", (x) => x.day <= t], ["upcoming", "Upcoming", (x) => x.day > t], ["all", "All open", () => true]];
    const b = nav.querySelector('[data-count="tasks"]');
    if (b) b.textContent = tasks.filter((x) => x.type === "fu" && x.day <= t).length || "";
    const draw = () => {
      const [, , test] = TT.find(([k]) => k === taskTab);
      const rows = tasks.filter(test);
      app.innerHTML = `
        <div class="page-head"><h2 class="h">Tasks</h2></div>
        <div class="tabs" role="tablist">${TT.map(([k, label, f]) => `<button type="button" role="tab" class="${k === taskTab ? "on" : ""}" data-tt="${k}">${label} <span>${tasks.filter(f).length}</span></button>`).join("")}</div>
        <div class="card table-wrap"><table class="tbl">
          <thead><tr><th class="ck"></th><th>Task</th><th>Lead</th><th>Type</th><th>Due</th><th>Phone</th></tr></thead>
          <tbody>${rows.map((x) => {
            const late = x.day < t;
            return `<tr>
              <td class="ck"><input type="checkbox" data-done="${x.type}:${x.id}" aria-label="Mark done"></td>
              <td><b>${esc(x.title)}</b></td>
              <td><a href="#/lead/${x.lead}">${esc(x.who)}</a>${usable(x.contact) ? `<div class="muted small">${esc(x.contact.split(" (")[0])}</div>` : ""}</td>
              <td><span class="agenda-tag ${x.type}">${x.type === "meet" ? "Meeting" : "Follow-up"}</span></td>
              <td class="${late ? "late" : ""}">${x.type === "fu" ? `<input type="date" class="due-in" data-resched="${x.id}" value="${esc(x.day)}" aria-label="Due date">` : fmtDate(x.day)}${late ? `<div class="small">Overdue</div>` : ""}</td>
              <td>${usable(x.phone) ? `<a class="tbl-call" href="tel:${esc(tel(x.phone))}"${callAt(x.lead, x.who)}>${esc(x.phone)}</a>` : `<span class="muted small">—</span>`}</td>
            </tr>`;
          }).join("") || `<tr><td colspan="6" class="muted pad">${taskTab === "due" ? "Nothing due today. Nice." : "No tasks here."}</td></tr>`}</tbody>
        </table></div>
        <p class="muted small tab-hint">Tasks come from each open lead's follow-up date and from booked meetings. Check one off when it's done, or change the date to reschedule it. Both are logged in the lead's history.</p>`;
      app.querySelectorAll("[data-tt]").forEach((x) => x.onclick = () => { taskTab = x.dataset.tt; draw(); });
      app.querySelectorAll("[data-done]").forEach((cb) => cb.onchange = async () => {
        const [type, id] = cb.dataset.done.split(":");
        const x = tasks.find((k) => k.type === type && String(k.id) === id);
        cb.disabled = true;
        if (type === "fu") {
          const { error: e1 } = await sb.from("leads").update({ follow_up_date: null }).eq("id", id);
          if (e1) { cb.checked = false; cb.disabled = false; return fail(e1); }
          await sb.from("activities").insert({ lead_id: id, kind: "Note", note: `Follow-up done: ${x.title} (was due ${fmtDate(x.day)})` });
        } else {
          const { error: e1 } = await sb.from("meetings").update({ status: "done" }).eq("id", id);
          if (e1) { cb.checked = false; cb.disabled = false; return fail(e1); }
          gcalSync();
          await sb.from("activities").insert({ lead_id: x.lead, kind: "Note", note: `Meeting held: ${fmtMeeting(x.m)}, ${x.m.kind}` });
        }
        tasks.splice(tasks.indexOf(x), 1);
        toast(`Done: ${x.who}`); draw();
      });
      app.querySelectorAll("[data-resched]").forEach((inp) => inp.onchange = async () => {
        const x = tasks.find((k) => k.type === "fu" && String(k.id) === inp.dataset.resched);
        const to = inp.value || null;
        if (!to) { inp.value = x.day; return toast("Pick a date, or check the task off instead", true); }
        const { error: e1 } = await sb.from("leads").update({ follow_up_date: to }).eq("id", x.id);
        if (e1) { inp.value = x.day; return fail(e1); }
        await sb.from("activities").insert({ lead_id: x.id, kind: "Note", note: `Follow-up moved: ${fmtDate(x.day)} → ${fmtDate(to)}` });
        x.day = to; tasks.sort((a, c) => a.day.localeCompare(c.day) || a.sort.localeCompare(c.sort));
        toast(`Follow-up moved to ${fmtDate(to)}`); draw();
      });
    };
    draw();
  }

  // ---------- Designs: the Dex Design Desk (/designs/, still its own installable app) inside the CRM ----------
  // Same site and login, so it runs in a frame filling the content area; ?embed=1 hides its own header.
  function designsView() {
    app.innerHTML = `<iframe class="embed-frame" src="/designs/?embed=1" title="Dex Design Desk"></iframe>`;
  }

  function input([key, label, type, required], lead) {
    const v = lead[key] ?? "";
    if (Array.isArray(type)) {
      const opts = type.includes(v) || !v ? type : [...type, v];
      return `<label>${label}<select name="${key}">${opts.map((o) => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    }
    if (type === "textarea") return `<label class="wide">${label}<textarea name="${key}" rows="2">${esc(v)}</textarea></label>`;
    return `<label>${label}<input name="${key}" type="${type || "text"}" value="${esc(v)}" ${required ? "required" : ""} ${type === "number" ? 'step="any"' : ""}></label>`;
  }

  function formHtml(lead) {
    return FIELDS.map(([title, fs]) => `<fieldset><legend>${title}</legend><div class="grid">${fs.map((f) => input(f, lead)).join("")}</div></fieldset>`).join("");
  }

  function readForm(form) {
    const out = {};
    FIELDS.forEach(([, fs]) => fs.forEach(([key, , type]) => {
      let v = form.elements[key].value.trim();
      if (type === "number") v = v === "" ? null : Number(v);
      else if (type === "date") v = v || null;
      out[key] = v === "" ? null : v;
    }));
    return out;
  }

  function newView() {
    app.innerHTML = `<form class="card pad" id="f"><h2>Add a lead</h2>${formHtml({ call_status: "New", lead_status: "Qualified" })}<button class="btn">Save lead</button></form>`;
    document.getElementById("f").onsubmit = async (e) => {
      e.preventDefault();
      const { data, error } = await sb.from("leads").insert(readForm(e.target)).select().single();
      if (error) return fail(error);
      toast("Lead added"); location.hash = "#/lead/" + data.id;
    };
  }

  async function leadView(id) {
    gcalSync(); // sends any meeting change just made here to Google Calendar (in the background)
    const [{ data: l, error }, { data: acts }, { data: meets, error: mErr }] = await Promise.all([
      sb.from("leads").select("*").eq("id", id).single(),
      sb.from("activities").select("*").eq("lead_id", id).order("created_at", { ascending: false }),
      sb.from("meetings").select("*").eq("lead_id", id).order("starts_at", { ascending: true })
    ]);
    if (error) return fail(error);
    const nowIso = new Date().toISOString();
    const realMeets = (meets || []).filter((m) => !isCallback(m)), cbs = (meets || []).filter(isCallback);
    const upcoming = realMeets.filter((m) => m.status === "scheduled");
    const pastMeets = realMeets.filter((m) => m.status !== "scheduled").slice(-3).reverse();
    const cbOpen = cbs.filter((m) => m.status === "scheduled");
    const cbPast = cbs.filter((m) => m.status !== "scheduled").slice(-3).reverse();
    // Dex requests for this business (the Designs app's queue), newest first, to show what's already asked for.
    const sameBusiness = l.business_name.replace(/[\\%_]/g, "\\$&"); // exact name, case-insensitive (ilike with wildcards escaped)
    // Employees can queue Dex and see the queue status too (2026-11-10), but not the built designs or the Designs tab.
    const { data: dexReqs } = await sb.from("design_requests").select("id, status, created_at").ilike("business", sameBusiness).order("created_at", { ascending: false });
    const dexOpen = (dexReqs || []).find((r) => r.status !== "done"), dexDone = (dexReqs || []).find((r) => r.status === "done");
    // Designs Dex built for this business (the Designs tab), with a signed screenshot link when there is one.
    const { data: builtRows } = !isAdmin() ? { data: [] } : await sb.from("designs").select("status, preview, live, thumb, created_at").ilike("business", sameBusiness).order("created_at", { ascending: false });
    const built = builtRows || [];
    const thumbs = built.map((d) => d.thumb).filter(Boolean);
    const shotUrl = {};
    if (thumbs.length) {
      const { data: signedShots } = await sb.storage.from("designs").createSignedUrls(thumbs, 3600);
      (signedShots || []).forEach((r) => { if (r.signedUrl) shotUrl[r.path] = r.signedUrl; });
    }
    const DSTAT = { building: "Built, not sent", sent: "Sent", approved: "Approved", paid: "Paid", live: "Live", archived: "Archived" };
    const builtHtml = built.map((d) => {
      const prev = /^https?:\/\//i.test(d.preview || "") ? d.preview : "", live = /^https?:\/\//i.test(d.live || "") ? d.live : "";
      const img = shotUrl[d.thumb];
      return `<div class="dex-built">
        ${img ? `<a href="${esc(prev || img)}" target="_blank" rel="noopener"><img src="${esc(img)}" alt="Design preview for ${esc(l.business_name)}" loading="lazy"></a>` : ""}
        <p><span class="pill">${esc(DSTAT[d.status] || d.status)}</span> <span class="muted small">built ${fmtTime(d.created_at)}</span></p>
        ${prev ? `<p class="dex-link"><a href="${esc(prev)}" target="_blank" rel="noopener">${esc(prev.replace(/^https?:\/\//, ""))}</a></p>
        <div class="actions"><a class="btn ghost" href="${esc(prev)}" target="_blank" rel="noopener">Open preview</a><button type="button" class="btn ghost" data-copy="${esc(prev)}">Copy link</button></div>` : ""}
        ${live ? `<p class="small">Live: <a href="${esc(live)}" target="_blank" rel="noopener">${esc(live.replace(/^https?:\/\/(www\.)?/, ""))}</a></p>` : ""}
      </div>`;
    }).join("");
    // Tailored SEO by Dex SEO (2026-12-06): asked for with the button below; dex_watcher.py runs it and logs SEO activities.
    const seoLast = (acts || []).find((a) => a.kind === "SEO");
    const seoState = !seoLast ? "" : /^SEO requested/.test(seoLast.note || "") ? "queued" : /^SEO started/.test(seoLast.note || "") ? "running" : /^SEO done/.test(seoLast.note || "") ? "done" : "failed";
    const seoPrev = (built.find((d) => /^https?:\/\//i.test(d.preview || "")) || {}).preview || "";
    const seoHtml = !isAdmin() || !built.length ? "" : `<div class="dex-seo">
        <h4>🔎 Tailored SEO</h4>
        ${seoState === "queued" ? `<p><b>Queued for Dex SEO</b> since ${fmtTime(seoLast.created_at)}. It starts within about 5 minutes (while your computer is on).</p>`
          : seoState === "running" ? `<p><b>Dex SEO is working on it</b> (started ${fmtTime(seoLast.created_at)}).</p>`
          : seoState === "done" ? `<p><span class="pill">SEO done</span> <span class="muted small">${fmtTime(seoLast.created_at)}</span></p><p class="small">${esc((seoLast.note || "").replace(/^SEO done:?\s*/, ""))}</p>`
          : seoState === "failed" ? `<p><b>SEO didn't finish</b> (${fmtTime(seoLast.created_at)}). You can try again.</p>` : `<p class="muted small">Once they're ready to move forward (payment link sent), Dex SEO tailors the site for Google: keywords for each page, titles, descriptions and business details. It uses credits, so it only runs when you press this.</p>`}
        ${seoState === "queued" || seoState === "running" ? "" : `<button type="button" class="btn${seoState === "done" ? " ghost" : ""}" id="seo-btn">${seoState === "done" ? "Redo tailored SEO" : seoState === "failed" ? "Try SEO again" : "Design tailored SEO"}</button>`}
      </div>`;
    // Business card by Dex Cards (2026-12-06): asked for with the button below; dex_watcher.py runs it, and
    // crm_card.py saves the front/back to storage at cards/<slug>/ and logs "Card done".
    const cardLast = (acts || []).find((a) => a.kind === "Card");
    const cardState = !cardLast ? "" : /^Card requested/.test(cardLast.note || "") ? "queued" : /^Card started/.test(cardLast.note || "") ? "running" : /^Card done/.test(cardLast.note || "") ? "done" : "failed";
    const cardDone = (acts || []).find((a) => a.kind === "Card" && /^Card done/.test(a.note || ""));
    const cardSlug = l.business_name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const cardUrl = {};
    if (isAdmin() && cardDone) {
      const paths = ["front", "back"].map((n) => `cards/${cardSlug}/${n}.png`);
      const { data: signedCards } = await sb.storage.from("designs").createSignedUrls(paths, 3600);
      (signedCards || []).forEach((r) => { if (r.signedUrl) cardUrl[r.path.split("/").pop().replace(".png", "")] = r.signedUrl; });
    }
    const cardImgs = cardUrl.front || cardUrl.back ? `<div class="dex-card-imgs">${["front", "back"].filter((n) => cardUrl[n]).map((n) => `<a href="${esc(cardUrl[n])}" target="_blank" rel="noopener" title="Open the ${n} full size (print-ready, 300 dpi)"><img src="${esc(cardUrl[n])}" alt="Business card ${n} for ${esc(l.business_name)}" loading="lazy"><span>${n === "front" ? "Front" : "Back"}</span></a>`).join("")}</div>` : "";
    const cardHtml = !isAdmin() || !built.length ? "" : `<div class="dex-seo dex-card">
        <h4>🪪 Business card</h4>
        ${cardState === "queued" ? `<p><b>Queued for Dex Cards</b> since ${fmtTime(cardLast.created_at)}. It starts within about 5 minutes (while your computer is on).</p>`
          : cardState === "running" ? `<p><b>Dex Cards is designing it</b> (started ${fmtTime(cardLast.created_at)}).</p>`
          : cardState === "failed" ? `<p><b>The card didn't finish</b> (${fmtTime(cardLast.created_at)}). You can try again.</p>` : ""}
        ${cardDone ? `<p><span class="pill">Card ready</span> <span class="muted small">${fmtTime(cardDone.created_at)}</span></p>${cardImgs}<p class="small">${esc((cardDone.note || "").replace(/^Card done:?\s*/, ""))}</p>`
          : !cardState ? `<p class="muted small">Dex Cards designs a print-ready business card (front and back) to match their site, with a QR code that opens it.</p>` : ""}
        ${cardState === "queued" || cardState === "running" ? "" : `<button type="button" class="btn${cardDone ? " ghost" : ""}" id="card-btn">${cardDone ? "Make a new card" : cardState === "failed" ? "Try the card again" : "Generate business card"}</button>`}
      </div>`;
    const lastMove = (acts || []).find((a) => a.outcome === TO_EMAIL || a.outcome === TO_CALLS);
    const onEmailList = !!lastMove && lastMove.outcome === TO_EMAIL;
    const phones = [[l.owner_phone, `Call ${usable(l.owner_name) ? l.owner_name.split(" (")[0] : "owner"}`], [l.business_phone, "Call business"]].filter(([p]) => usable(p));
    const initials = l.business_name.split(/\s+/).filter((w) => /^[a-z0-9]/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
    const prop = (label, v) => `<div class="prop"><dt>${label}</dt><dd>${v || '<span class="muted">—</span>'}</dd></div>`;
    const txt = (v) => usable(v) ? esc(v) : "";
    const link = (u) => usable(u) && /^\S+\.\S+$/.test(u.trim()) ? `<a href="${esc(/^https?:/i.test(u) ? u : "https://" + u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""))}</a>` : "";
    const telLink = (p) => usable(p) ? `<a href="tel:${esc(tel(p))}"${callAt(l.id, l.business_name)}>${esc(p)}</a>` : "";
    app.innerHTML = `
      <div class="crumbs"><a href="#/leads">Leads</a> <span>›</span> ${esc(l.business_name)}</div>
      <div class="record">
      <aside class="rec-left">
      <section class="card pad rec-head">
        <div class="rec-id">
          <div class="avatar">${esc(initials || "?")}</div>
          <div>
            <h2>${esc(l.business_name)}</h2>
            <p class="muted">${esc([l.trade, l.city].filter(usable).join(" · "))}</p>
            <p>${usable(l.owner_name) ? `<b>${esc(l.owner_name)}</b>${usable(l.owner_title) ? ", " + esc(l.owner_title) : ""}` : `<span class="pill warn">No owner name</span>`}</p>
          </div>
        </div>
        <div class="pills">
          <span class="pill ${statusClass(l.call_status)}">${esc(l.call_status)}</span>
          ${onlineTier(l) ? `<span class="pill tier-${onlineTier(l).toLowerCase()}">Daycare ${onlineTier(l)} · ${onlineTier(l) === "A" ? [hasGoogle(l) && "Google", hasFacebook(l) && "Facebook"].filter(Boolean).join(" + ") + " found" : "no Google or Facebook found"}</span>` : ""}
          ${l.list ? `<span class="pill list">List ${esc(l.list)} · Package ${esc(l.list)}</span>` : ""}
          ${l.lead_status === "Missing Info" ? `<span class="pill warn">Missing: ${esc(l.missing || "info")}</span>` : ""}
          ${onEmailList && !CLOSED.includes(l.call_status) ? `<span class="pill list">📧 Email list${usable(l.owner_email) && l.owner_email_status !== "Inferred" ? "" : " · needs an email"}</span>` : ""}
        </div>
        <div class="quick">
          <button type="button" data-quick="note"><i>📝</i>Note</button>
          ${usable(l.owner_email) ? `<a href="mailto:${esc(l.owner_email)}"><i>✉️</i>Email</a>` : ""}
          ${phones.length ? `<a href="tel:${esc(tel(phones[0][0]))}"${callAt(l.id, l.business_name)}><i>📞</i>Call</a>` : ""}
          ${mErr ? "" : `<button type="button" data-quick="meet"><i>📅</i>Meeting</button>`}
          <button type="button" data-quick="dex"><i>🎨</i>Design</button>
          <button type="button" data-quick="edit"><i>✏️</i>Edit</button>
          ${isAdmin() ? `<a href="#/deals/new/${l.id}"><i>🤝</i>Deal</a>` : ""}
        </div>
        <div class="actions">
          ${phones.map(([p, t]) => `<a class="btn" href="tel:${esc(tel(p))}"${callAt(l.id, l.business_name)}>📞 ${esc(t)} · ${esc(p)}</a>`).join("")}
          ${isAdmin() && usable(l.owner_phone) ? `<button type="button" class="btn ghost" data-text-lead="${l.id}">💬 Text ${esc(l.owner_phone)}</button>`
            : phones.length ? `<a class="btn ghost" href="sms:${esc(tel(phones[0][0]))}" title="Opens your messaging app (Phone Link).">💬 Text ${esc(phones[0][0])}</a>` : ""}
          ${usable(l.owner_email) ? `<a class="btn ghost" href="mailto:${esc(l.owner_email)}">✉ ${esc(l.owner_email)}${l.owner_email_status === "Inferred" ? " (inferred)" : ""}</a>` : ""}
          ${!usable(l.owner_email) || l.owner_email_status === "Inferred" ? `<button type="button" class="btn ghost" id="add-email-btn">＋ ${usable(l.owner_email) ? "Add confirmed email" : "Add email"}</button>
          <form id="add-email" class="add-email" hidden>
            <input id="add-email-input" type="email" required placeholder="name@business.com" autocomplete="off" aria-label="Email address">
            <button class="btn">Save</button>
            <button type="button" class="btn ghost" id="add-email-cancel">Cancel</button>
          </form>` : ""}
          ${CLOSED.includes(l.call_status) ? "" : onEmailList
            ? `<button type="button" class="btn ghost" id="to-calls-btn">📞 Back to call list</button>`
            : `<button type="button" class="btn ghost" id="to-email-btn">📧 Move to email list</button>
          <form id="to-email" class="add-email" hidden>
            <input id="to-email-input" type="email" placeholder="${usable(l.owner_email) ? esc(l.owner_email) : "Their email, if you have it"}" autocomplete="off" aria-label="Email address">
            <button class="btn">Move</button>
            <button type="button" class="btn ghost" id="to-email-cancel">Cancel</button>
          </form>`}
          ${usable(l.website) ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(/^https?:/i.test(l.website) ? l.website : "https://" + l.website)}">🌐 Website</a>` : ""}
          <button type="button" class="btn ghost" id="lang-btn" title="${isSpanish(l) ? "This lead is on the Spanish list" : "This lead is on the English list"}">${isSpanish(l) ? "🇺🇸 Move to English list" : "🇲🇽 Move to Spanish list"}</button>
          ${l.call_status === "Disqualified"
            ? `<button type="button" class="btn ghost" id="requal-btn">↩ Restore lead</button>`
            : `<button type="button" class="btn ghost" id="dq-btn">🚫 Disqualify</button>
          <form id="dq-form" class="add-email" hidden>
            <select id="dq-reason" required aria-label="Reason"><option value="">Reason (required)…</option>${DQ_REASONS.map((r) => `<option>${r}</option>`).join("")}</select>
            <input id="dq-note" placeholder="Details (optional)" autocomplete="off" aria-label="Details">
            <button class="btn danger">Disqualify</button>
            <button type="button" class="btn ghost" id="dq-cancel">Cancel</button>
          </form>`}
        </div>
        ${usable(l.rapport_note) ? `<p class="rapport"><b>Opener:</b> ${esc(l.rapport_note)}</p>` : ""}
      </section>

      <section class="card about">
        <h3 class="sec-h">About this lead</h3>
        <dl class="props">
          ${prop("Call status", `<span class="pill ${statusClass(l.call_status)}">${esc(l.call_status)}</span>`)}
          ${prop("Follow-up date", l.follow_up_date ? fmtDate(l.follow_up_date) : "")}
          ${prop("Next step", txt(l.next_step))}
          ${prop("Lead status", txt(l.lead_status))}
          ${prop("Owner phone", telLink(l.owner_phone) + (usable(l.owner_phone_type) ? ` <span class="muted small">${esc(l.owner_phone_type)}</span>` : ""))}
          ${prop("Business phone", telLink(l.business_phone))}
          ${prop("Email", usable(l.owner_email) ? `<a href="mailto:${esc(l.owner_email)}">${esc(l.owner_email)}</a>${usable(l.owner_email_status) ? ` <span class="muted small">${esc(l.owner_email_status)}</span>` : ""}` : "")}
          ${prop("Address", txt(l.business_address))}
          ${prop("Website", link(l.website) || txt(l.website) || txt(l.website_status))}
          ${usable(l.website_notes) ? prop("Website notes", `${txt(l.website_status)} ${esc(l.website_notes)}`) : ""}
          ${l.google_rating ? prop("Google rating", `${esc(l.google_rating)}★ <span class="muted small">(${esc(l.review_count || 0)} reviews)</span>`) : ""}
          ${usable(l.facebook) ? prop("Facebook", link(l.facebook)) : ""}
          ${usable(l.linkedin) ? prop("LinkedIn", link(l.linkedin)) : ""}
          ${prop("Researched", l.date_researched ? fmtDate(l.date_researched) : "")}
          ${prop("Created", l.created_at ? fmtTime(l.created_at) : "")}
        </dl>
      </section>

      <section class="card pad" id="lc-box">
        <h3 class="sec-h">Contacts at this company</h3>
        <p class="muted small">Add more people here, each with their own phone and email. The owner above stays as the main contact.</p>
        <div id="lc-list" class="muted small">Loading…</div>
        <button type="button" class="btn ghost" id="lc-add-btn">＋ Add contact</button>
        <form id="lc-form" class="add-email" hidden>
          <input name="name" required placeholder="Name" autocomplete="off" aria-label="Contact name">
          <input name="title" placeholder="Title (optional)" autocomplete="off" aria-label="Title">
          <input name="phone" type="tel" placeholder="Phone" autocomplete="off" aria-label="Phone">
          <input name="email" type="email" placeholder="Email" autocomplete="off" aria-label="Email">
          <button class="btn">Save contact</button>
          <button type="button" class="btn ghost" id="lc-cancel">Cancel</button>
        </form>
      </section>

      <details class="card pad" id="edit-box"><summary><b>✏️ Edit contact info</b> <span class="muted small">(name, owner, phone, email, address…)</span></summary>
        <form id="edit">${formHtml(l)}<div class="row-btns"><button class="btn">Save changes</button><button type="button" class="btn danger" id="del">Delete lead</button></div></form>
      </details>
      </aside>

      <div class="rec-mid">
      <form class="card pad" id="log">
        <h3>Log activity</h3>
        <div class="grid">
          <label>Type<select name="kind">${KINDS.map((k) => `<option>${k}</option>`).join("")}</select></label>
          <label>Outcome<select name="outcome">${OUTCOMES.map((o) => `<option value="${o}">${o || "—"}</option>`).join("")}</select></label>
          <label>New call status<select name="call_status">${[...CALL_STATUSES, NO_ENGLISH].map((s) => `<option ${s === (l.call_status === "New" ? "Called" : l.call_status) ? "selected" : ""}>${s}</option>`).join("")}</select></label>
          <label>Follow up on<input type="date" name="follow_up_date" value="${esc(l.follow_up_date || "")}"></label>
          <label class="wide">Notes<textarea name="note" rows="3" placeholder="What happened? What's next?"></textarea></label>
        </div>
        <button class="btn">Save</button>
      </form>

      <section class="card timeline">
        <div class="tl-tabs" role="tablist">${TL_TABS.map(([k, t]) => `<button type="button" role="tab" data-tl="${k}">${t} <span>${(acts || []).filter((a) => tlKind(a, k)).length}</span></button>`).join("")}</div>
        <div class="tl-add">
          <button type="button" class="btn ghost small" id="tl-add-btn">＋ Add note</button>
          <form id="tl-add-form" class="tl-edit-form" hidden>
            <label class="small">New note<textarea name="note" rows="3" placeholder="Write a note about ${esc(l.business_name)}"></textarea></label>
            <div class="tl-edit-btns"><button type="submit" class="btn small">Save note</button><button type="button" class="btn ghost small" id="tl-add-cancel">Cancel</button></div>
          </form>
        </div>
        <div id="tl"></div>
      </section>
      </div>

      <aside class="rec-right">
      <section class="card pad meets">
        <div class="meets-head"><h3>📅 Meetings</h3>${mErr ? "" : `<button type="button" class="btn small" id="meet-btn">Book a meeting</button>`}</div>
        ${mErr ? `<p class="muted small">Meetings aren't set up yet: run <code>meetings.sql</code> in Supabase.</p>` : `
        <form id="meet-form" class="meet-form" hidden>
          <div class="grid">
            <label>Date<input type="date" name="date" required value="${today()}"></label>
            <label>Time<input type="time" name="time" required value="10:00" step="900"></label>
            <label>Length<select name="duration">${[15, 30, 45, 60, 90].map((n) => `<option value="${n}" ${n === 30 ? "selected" : ""}>${n} min</option>`).join("")}</select></label>
            <label>Type<select name="kind">${MEETING_KINDS.map((k) => `<option>${k}</option>`).join("")}</select></label>
            <label class="wide">Where <span class="muted small">(address, video link or phone; optional)</span><input name="location" autocomplete="off" placeholder="${esc(usable(l.business_address) ? l.business_address : "Zoom / Google Meet link, address or phone")}"></label>
            <label class="wide">Notes<textarea name="note" rows="2" placeholder="What's the meeting for?"></textarea></label>
          </div>
          <div class="row-btns"><button class="btn">Book meeting</button><button type="button" class="btn ghost" id="meet-cancel">Cancel</button></div>
        </form>
        ${upcoming.length ? upcoming.map((m) => `<div class="meet ${m.starts_at < nowIso ? "late" : ""}">
            <div><b>${m.kind === GOOGLE ? "🗓️" : MEETING_ICON[m.kind] || "📅"} ${esc(isAllDay(m) ? new Date(m.starts_at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + ", all day" : fmtMeeting(m))}</b> · ${m.kind === GOOGLE ? "From Google Calendar" : esc(m.kind)}${isAllDay(m) ? "" : ` · ${m.duration_min} min`}${m.starts_at < nowIso ? ` <span class="pill warn">Past, not marked done</span>` : ""}${m.google_error ? ` <span class="pill warn" title="${esc(m.google_error)}">Not in Google Calendar yet</span>` : ""}
              ${m.location ? `<div class="muted small">${/^https?:\/\//i.test(m.location) ? `<a href="${esc(m.location)}" target="_blank" rel="noopener">${esc(m.location)}</a>` : esc(m.location)}</div>` : ""}
              ${m.note ? `<div class="small">${esc(m.note)}</div>` : ""}
              ${byWho(m) ? `<div class="muted small">Booked ${byHtml(m)}</div>` : ""}
              ${meetLinkHtml(m)}</div>
            <div class="meet-btns">${m.google_event_id ? `<span class="muted small" title="Synced with Google Calendar">🗓️ In Google</span>` : `<a class="btn ghost small" target="_blank" rel="noopener" href="${esc(gcalLink(m, l))}">+ Google Calendar</a>`}
              <button type="button" class="btn ghost small" data-meet-move="${m.id}">Move</button><button type="button" class="btn ghost small" data-meet-done="${m.id}">✓ Done</button><button type="button" class="btn ghost small" data-meet-cancel="${m.id}">Cancel</button></div>
            <form class="meet-move" data-move-form="${m.id}" hidden>
              <label>New date<input type="date" name="date" required value="${localDay(m.starts_at)}"></label>
              <label>Time<input type="time" name="time" required step="900" value="${new Date(m.starts_at).toTimeString().slice(0, 5)}"></label>
              <button class="btn small">Save</button><button type="button" class="btn ghost small" data-move-cancel="${m.id}">Cancel</button>
            </form>
          </div>`).join("") : `<p class="muted small">No meetings booked.</p>`}
        ${pastMeets.length ? `<p class="muted small" style="margin-top:8px">Earlier: ${pastMeets.map((m) => `${esc(fmtMeeting(m))} (${m.status === "done" ? "done" : "canceled"}${byWho(m) ? `, by ${esc(byWho(m))}` : ""})`).join(" · ")}</p>` : ""}`}
      </section>

      ${mErr ? "" : `<section class="card pad meets cbs">
        <div class="meets-head"><h3>☎️ Schedule a call back</h3><button type="button" class="btn small cb-btn" id="cb-btn">Schedule</button></div>
        <form id="cb-form" class="meet-form" hidden>
          <div class="grid">
            <label>Date<input type="date" name="date" required value="${today()}" min="${today()}"></label>
            <label>Time<input type="time" name="time" required value="10:00" step="900"></label>
            <label class="wide">Note <span class="muted small">(optional)</span><textarea name="note" rows="2" placeholder="e.g. Asked to call after 3, wants pricing"></textarea></label>
          </div>
          <div class="row-btns"><button class="btn cb-btn">Schedule call back</button><button type="button" class="btn ghost" id="cb-cancel">Cancel</button></div>
        </form>
        ${cbOpen.length ? cbOpen.map((m) => `<div class="meet cb ${m.starts_at < nowIso ? "late" : ""}">
            <div><b>☎️ ${esc(fmtMeeting(m))}</b>${m.starts_at < nowIso ? ` <span class="pill cb-late">Past, not marked done</span>` : ""}
              ${m.note ? `<div class="small">${esc(m.note)}</div>` : ""}
              ${byWho(m) ? `<div class="muted small">Scheduled ${byHtml(m)}</div>` : ""}</div>
            <div class="meet-btns">${m.google_event_id ? `<span class="muted small" title="Synced with Google Calendar">🗓️ In Google</span>` : `<a class="btn ghost small" target="_blank" rel="noopener" href="${esc(gcalLink(m, l))}">+ Google Calendar</a>`}
              <button type="button" class="btn ghost small" data-cb-done="${m.id}">✓ Done</button><button type="button" class="btn ghost small" data-cb-cancel="${m.id}">Cancel</button></div>
          </div>`).join("") : `<p class="muted small">No call back scheduled.</p>`}
        ${cbPast.length ? `<p class="muted small" style="margin-top:8px">Earlier: ${cbPast.map((m) => `${esc(fmtMeeting(m))} (${m.status === "done" ? "done" : "canceled"}${byWho(m) ? `, by ${esc(byWho(m))}` : ""})`).join(" · ")}</p>` : ""}
      </section>`}

      ${(window.AWD_PAYMENT_LINKS || []).length ? `<section class="card pad pay">
        <h3>💳 Send payment link</h3>
        <div class="pay-row">
          <select id="pay-pkg" aria-label="Package">${window.AWD_PAYMENT_LINKS.map((p) => `<option value="${p.key}" ${p.key === (l.list === "B" ? "website_upgrade" : "new_website") ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select>
          <button type="button" class="btn" id="pay-copy">Copy links</button>
          ${usable(phones[0] && phones[0][0]) ? `<a class="btn ghost" id="pay-text" href="#">Text it</a>` : ""}
          ${usable(l.owner_email) && l.owner_email_status !== "Inferred" ? `<a class="btn ghost" id="pay-email" href="#">Email it (Gmail)</a>` : `<button type="button" class="btn ghost" id="pay-add-email">＋ Add email to send it</button>`}
        </div>
        <p class="muted small" id="pay-detail"></p>
        <p class="muted small">They pay on Stripe's secure page, by card (+3% fee) or from their bank account (no fee). You never see their card or bank details. Bank payments take a few business days to clear.</p>
        <div id="pay-status"></div>
      </section>` : ""}

      <section class="card pad dex">
        <h3>🎨 Free design by Dex</h3>
        ${builtHtml}
        ${seoHtml}
        ${cardHtml}
        ${dexOpen
          ? `<p><b>${dexOpen.status === "in_progress" ? "Dex is building it" : dexOpen.status === "build_requested" ? "Build requested" : dexOpen.status === "build_failed" ? "Build didn't finish" : "Queued for Dex"}</b> since ${fmtTime(dexOpen.created_at)}.${isAdmin() ? ` Tell Claude “Dex, check the queue” to start it. Track it in <a href="#/designs">Designs</a>.` : ` Johnny will start it.`}</p>`
          : `${dexDone && !built.length ? `<p class="muted small">Dex already built one (requested ${fmtTime(dexDone.created_at)}).${isAdmin() ? ` See <a href="#/designs">Designs</a>.` : ""}</p>` : ""}
            <p class="muted small">Adds ${esc(l.business_name)} to Dex's queue with this lead's details. Dex never contacts the business.</p>
            <button type="button" class="btn" id="dex-btn">${dexDone || built.length ? "Have Dex build another design" : "Have Dex build a free design"}</button>`}
      </section>
      </aside>
      </div>`;

    // ---------- activity timeline (filter tabs, grouped by month, newest first) ----------
    // Edit a logged note or call (2026-12-06). Admin can edit any; an employee only the ones they logged.
    const sess = await session();
    const myEmail = ((sess && sess.user && sess.user.email) || "").toLowerCase();
    let myName = "";
    try { const { data: me } = await sb.from("crm_users").select("name").eq("user_id", sess.user.id).maybeSingle(); myName = ((me && me.name) || "").trim().toLowerCase(); } catch (e) { /* email check still works */ }
    const canEdit = (a) => (a.kind === "Note" || a.kind === "Call") &&
      (isAdmin() || (!!a.created_by && [myEmail, myName].includes(String(a.created_by).trim().toLowerCase())));
    let tlTab = "all";
    const drawTimeline = (k) => {
      tlTab = k;
      app.querySelectorAll("[data-tl]").forEach((b) => b.classList.toggle("on", b.dataset.tl === k));
      const items = (acts || []).filter((a) => tlKind(a, k));
      let month = "";
      document.getElementById("tl").innerHTML = items.map((a) => {
        const m = new Date(a.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" });
        const head = m !== month ? `<div class="tl-month">${(month = m)}</div>` : "";
        return `${head}<div class="tl-item" data-act="${a.id}"><div class="tl-ico">${TL_ICON[a.kind] || "•"}</div><div class="tl-body">
          <div class="tl-top"><b>${esc(a.kind)}</b>${a.outcome ? ` <span class="pill">${esc(a.outcome)}</span>` : ""}<span class="muted small">${byWho(a) ? `${esc(byWho(a))} · ` : ""}${fmtTime(a.created_at)}</span>${canEdit(a) ? `<button type="button" class="tl-edit" data-edit-act="${a.id}" aria-label="Edit this ${a.kind.toLowerCase()}">✏️ Edit</button>` : ""}</div>
          ${a.note ? `<div class="tl-note">${esc(a.note).replace(/\n/g, "<br>")}</div>` : ""}</div></div>`;
      }).join("") + (k === "all" && l.created_at ? `<div class="tl-item tl-created"><div class="tl-ico">✨</div><div class="tl-body"><div class="tl-top"><b>Lead created</b><span class="muted small">${fmtTime(l.created_at)}</span></div></div></div>` : "")
        || `<p class="muted pad">No ${TL_TABS.find(([x]) => x === k)[1].toLowerCase()} yet.</p>`;
    };
    app.querySelectorAll("[data-tl]").forEach((b) => b.onclick = () => drawTimeline(b.dataset.tl));
    drawTimeline("all");
    // ＋ Add note right on the timeline (2026-12-06): saves a Note activity; doesn't change the lead's status.
    const noteAddBtn = document.getElementById("tl-add-btn"), noteAddForm = document.getElementById("tl-add-form");
    noteAddBtn.onclick = () => { noteAddBtn.hidden = true; noteAddForm.hidden = false; noteAddForm.elements.note.focus(); };
    document.getElementById("tl-add-cancel").onclick = () => { noteAddForm.reset(); noteAddForm.hidden = true; noteAddBtn.hidden = false; };
    noteAddForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const note = noteAddForm.elements.note.value.trim();
      if (!note) return toast("Write the note first");
      noteAddForm.querySelector('[type="submit"]').disabled = true;
      const { error: ne } = await sb.from("activities").insert({ lead_id: id, kind: "Note", note });
      if (ne) { noteAddForm.querySelector('[type="submit"]').disabled = false; return fail(ne); }
      toast("Note added"); leadView(id);
    };
    // Edit button on a note or call: swap the entry for a small form (note text, and the outcome for a call).
    document.getElementById("tl").onclick = (e) => {
      const eb = e.target.closest("[data-edit-act]"); if (!eb) return;
      const a = (acts || []).find((x) => x.id === eb.dataset.editAct); if (!a || !canEdit(a)) return;
      const body = eb.closest(".tl-body");
      const outs = [...new Set([...OUTCOMES, ...CALL_OUTCOMES, a.outcome || ""])];
      body.innerHTML = `<form class="tl-edit-form">
        <div class="tl-top"><b>Edit ${esc(a.kind.toLowerCase())}</b><span class="muted small">${byWho(a) ? `${esc(byWho(a))} · ` : ""}${fmtTime(a.created_at)}</span></div>
        ${a.kind === "Call" ? `<label class="small">Outcome<select name="outcome">${outs.map((o) => `<option value="${esc(o)}"${o === (a.outcome || "") ? " selected" : ""}>${esc(o) || "—"}</option>`).join("")}</select></label>` : ""}
        <label class="small">${a.kind === "Call" ? "Call notes" : "Note"}<textarea name="note" rows="4">${esc(a.note || "")}</textarea></label>
        <div class="tl-edit-btns"><button type="submit" class="btn small">Save</button><button type="button" class="btn ghost small" data-edit-cancel>Cancel</button></div>
      </form>`;
      const f = body.querySelector("form");
      f.elements.note.focus();
      f.querySelector("[data-edit-cancel]").onclick = () => drawTimeline(tlTab);
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const note = f.elements.note.value.trim();
        const patch = { note: note || null };
        if (a.kind === "Call") patch.outcome = f.elements.outcome.value || null;
        if (a.kind === "Note" && !note) return toast("A note can't be empty");
        f.querySelector('[type="submit"]').disabled = true;
        const { error: ue } = await sb.from("activities").update(patch).eq("id", a.id);
        if (ue) { f.querySelector('[type="submit"]').disabled = false; return fail(ue); }
        Object.assign(a, patch);
        toast(a.kind === "Call" ? "Call updated" : "Note updated");
        drawTimeline(tlTab);
      };
    };
    // Quick actions under the name: jump to the matching box.
    app.querySelectorAll("[data-quick]").forEach((b) => b.onclick = () => {
      const q = b.dataset.quick;
      if (q === "note") { const f = document.getElementById("log"); f.elements.kind.value = "Note"; f.scrollIntoView({ block: "center", behavior: "smooth" }); f.elements.note.focus({ preventScroll: true }); }
      else if (q === "meet") { const mb = document.getElementById("meet-btn"); if (mb && !mb.hidden) mb.click(); else document.querySelector(".meets").scrollIntoView({ block: "center", behavior: "smooth" }); }
      else if (q === "edit") { const box = document.getElementById("edit-box"); box.open = true; box.scrollIntoView({ block: "start", behavior: "smooth" }); const f = document.getElementById("edit").elements.business_name; if (f) f.focus({ preventScroll: true }); }
      else document.querySelector(".dex").scrollIntoView({ block: "center", behavior: "smooth" });
    });

    // ---------- book / finish / cancel a meeting ----------
    const meetBtn = document.getElementById("meet-btn"), meetForm = document.getElementById("meet-form");
    if (meetBtn && meetForm) {
      meetBtn.onclick = () => { meetBtn.hidden = true; meetForm.hidden = false; meetForm.scrollIntoView({ block: "center", behavior: "smooth" }); };
      document.getElementById("meet-cancel").onclick = () => { meetForm.hidden = true; meetBtn.hidden = false; };
      meetForm.onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(meetForm);
        const start = new Date(`${f.get("date")}T${f.get("time")}`);
        if (isNaN(start)) return toast("Pick a date and time", true);
        const m = { lead_id: id, starts_at: start.toISOString(), duration_min: +f.get("duration") || 30, kind: f.get("kind"),
          location: f.get("location").trim() || null, note: f.get("note").trim() || null };
        const btn = meetForm.querySelector("button.btn"); btn.disabled = true; btn.textContent = "Booking…";
        const { error: e1 } = await sb.from("meetings").insert(m);
        if (e1) { btn.disabled = false; btn.textContent = "Book meeting"; return fail(e1); }
        if (l.call_status === "New") await sb.from("leads").update({ call_status: "Called" }).eq("id", id); // booked = reached (2026-12-05)
        await sb.from("activities").insert({ lead_id: id, kind: "Note", note: `Meeting booked: ${fmtMeeting(m)}, ${m.kind}, ${m.duration_min} min${m.location ? ` (${m.location})` : ""}${m.note ? `\n${m.note}` : ""}` });
        toast(`Meeting booked for ${fmtMeeting(m)}`); leadView(id);
      };
    }
    app.querySelectorAll("[data-meet-done], [data-meet-cancel]").forEach((b) => b.onclick = async () => {
      const done = !!b.dataset.meetDone, mid = b.dataset.meetDone || b.dataset.meetCancel;
      const m = (meets || []).find((x) => x.id === mid);
      if (!done && !confirm(`Cancel the meeting on ${fmtMeeting(m)}?`)) return;
      const { error: e1 } = await sb.from("meetings").update({ status: done ? "done" : "canceled" }).eq("id", mid);
      if (e1) return fail(e1);
      await sb.from("activities").insert({ lead_id: id, kind: "Note", note: `Meeting ${done ? "held" : "canceled"}: ${fmtMeeting(m)}, ${m.kind}` });
      toast(done ? "Marked done" : "Meeting canceled"); leadView(id);
    });
    // Move (reschedule) a meeting (2026-11-18). Its saved meeting link stays the same.
    app.querySelectorAll("[data-meet-move], [data-move-cancel]").forEach((b) => b.onclick = () => {
      const fm = app.querySelector(`[data-move-form="${b.dataset.meetMove || b.dataset.moveCancel}"]`);
      fm.hidden = !!b.dataset.moveCancel;
      if (!fm.hidden) fm.elements.date.focus();
    });
    app.querySelectorAll("[data-move-form]").forEach((fm) => fm.onsubmit = async (e) => {
      e.preventDefault();
      const m = (meets || []).find((x) => x.id === fm.dataset.moveForm);
      const start = new Date(`${fm.elements.date.value}T${fm.elements.time.value}`);
      if (isNaN(start)) return toast("Pick a date and time", true);
      const moved = { ...m, starts_at: start.toISOString() };
      const { error: e1 } = await sb.from("meetings").update({ starts_at: moved.starts_at }).eq("id", m.id);
      if (e1) return fail(e1);
      await sb.from("activities").insert({ lead_id: id, kind: "Note", note: `Meeting moved: ${fmtMeeting(m)} → ${fmtMeeting(moved)}, ${m.kind}` });
      toast(`Meeting moved to ${fmtMeeting(moved)}`); leadView(id);
    });
    bindLinkButtons(app);

    // ---------- schedule / finish / cancel a call back (meetings row with kind "Callback") ----------
    // Saving also sets the lead's follow-up date to that day (so it lands on Follow-ups / Spanish Ready and Tasks when
    // it's due) and the next step to "Call back <when>". Done or Cancel clears those again if they still point at it.
    const cbBtn = document.getElementById("cb-btn"), cbForm = document.getElementById("cb-form");
    if (cbBtn && cbForm) {
      cbBtn.onclick = () => { cbBtn.hidden = true; cbForm.hidden = false; cbForm.scrollIntoView({ block: "center", behavior: "smooth" }); };
      document.getElementById("cb-cancel").onclick = () => { cbForm.hidden = true; cbBtn.hidden = false; };
      cbForm.onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(cbForm);
        const start = new Date(`${f.get("date")}T${f.get("time")}`);
        if (isNaN(start)) return toast("Pick a date and time", true);
        const m = { lead_id: id, starts_at: start.toISOString(), duration_min: 15, kind: CALLBACK, location: usable(l.owner_phone) ? l.owner_phone : usable(l.business_phone) ? l.business_phone : null, note: f.get("note").trim() || null };
        const { error: e1 } = await sb.from("meetings").insert(m);
        if (e1) return fail(e1);
        const next = `Call back ${fmtMeeting(m)}`;
        const { error: e2 } = await sb.from("leads").update({ follow_up_date: f.get("date"), next_step: next, ...(l.call_status === "New" ? { call_status: CALLBACK } : {}) }).eq("id", id);
        if (e2) return fail(e2);
        await sb.from("activities").insert({ lead_id: id, kind: "Note", note: `Callback scheduled: ${fmtMeeting(m)}${m.note ? `\n${m.note}` : ""}` });
        toast(`Call back scheduled for ${fmtMeeting(m)}`); leadView(id);
      };
    }
    app.querySelectorAll("[data-cb-done], [data-cb-cancel]").forEach((b) => b.onclick = async () => {
      const done = !!b.dataset.cbDone, mid = b.dataset.cbDone || b.dataset.cbCancel;
      const m = cbs.find((x) => x.id === mid);
      if (!done && !confirm(`Cancel the call back on ${fmtMeeting(m)}?`)) return;
      const { error: e1 } = await sb.from("meetings").update({ status: done ? "done" : "canceled" }).eq("id", mid);
      if (e1) return fail(e1);
      const clear = {};
      if (l.follow_up_date === localDay(m.starts_at)) clear.follow_up_date = null;
      if ((l.next_step || "") === `Call back ${fmtMeeting(m)}`) clear.next_step = null;
      if (Object.keys(clear).length) await sb.from("leads").update(clear).eq("id", id);
      await sb.from("activities").insert({ lead_id: id, kind: "Note", note: `Callback ${done ? "done" : "canceled"}: ${fmtMeeting(m)}` });
      toast(done ? "Call back marked done" : "Call back canceled"); leadView(id);
    });

    // ---------- Have Dex build a free design: queue a design_requests row from this lead ----------
    document.querySelectorAll(".dex [data-copy]").forEach((b) => (b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); toast("Preview link copied"); } catch { prompt("Copy the preview link:", b.dataset.copy); }
    }));
    // ---------- Design tailored SEO: log an "SEO requested" activity; dex_watcher.py starts Dex SEO for it ----------
    const seoBtn = document.getElementById("seo-btn");
    if (seoBtn) seoBtn.onclick = async () => {
      if (!confirm(`Have Dex SEO do tailored SEO on ${l.business_name}'s site?

This uses credits, so do it once they're ready to move forward.`)) return;
      seoBtn.disabled = true;
      // Re-check so a second tap (or another device) can't queue it twice.
      const { data: last } = await sb.from("activities").select("note").eq("lead_id", id).eq("kind", "SEO").order("created_at", { ascending: false }).limit(1);
      if (last && last[0] && /^SEO (requested|started)/.test(last[0].note || "")) { toast("Already queued for Dex SEO"); return leadView(id); }
      const { error: e1 } = await sb.from("activities").insert({ lead_id: id, kind: "SEO", note: `SEO requested: ${seoPrev}` });
      if (e1) { seoBtn.disabled = false; return fail(e1); }
      toast("Queued for Dex SEO. It starts within about 5 minutes."); leadView(id);
    };
    // ---------- Generate business card: log a "Card requested" activity; dex_watcher.py starts Dex Cards for it ----------
    const cardBtn = document.getElementById("card-btn");
    if (cardBtn) cardBtn.onclick = async () => {
      if (!confirm(`Have Dex Cards design a business card for ${l.business_name}?

It uses credits, so it only runs when you press this.`)) return;
      cardBtn.disabled = true;
      // Re-check so a second tap (or another device) can't queue it twice.
      const { data: last } = await sb.from("activities").select("note").eq("lead_id", id).eq("kind", "Card").order("created_at", { ascending: false }).limit(1);
      if (last && last[0] && /^Card (requested|started)/.test(last[0].note || "")) { toast("Already queued for Dex Cards"); return leadView(id); }
      const { error: e1 } = await sb.from("activities").insert({ lead_id: id, kind: "Card", note: `Card requested: ${seoPrev}` });
      if (e1) { cardBtn.disabled = false; return fail(e1); }
      toast("Queued for Dex Cards. It starts within about 5 minutes."); leadView(id);
    };
    const dexBtn = document.getElementById("dex-btn");
    if (dexBtn) dexBtn.onclick = async () => {
      if (!confirm(`Have Dex build a free website design for ${l.business_name}?`)) return;
      dexBtn.disabled = true;
      // Re-check so a second tap (or another device) can't queue it twice.
      const { data: open } = await sb.from("design_requests").select("id").ilike("business", sameBusiness).neq("status", "done");
      if (open && open.length) { toast("Already queued for Dex"); return leadView(id); }
      const pick = (...v) => v.filter(usable).join(" / ");
      const extra = [`From CRM lead ${location.origin}/#/lead/${l.id}`, usable(l.city) && `City: ${l.city}`, usable(l.business_address) && `Address: ${l.business_address}`,
        usable(l.list) && `List ${l.list}`, usable(l.website_status) && `Website: ${l.website_status}`, usable(l.website_notes) && `Website notes: ${l.website_notes}`,
        usable(l.rapport_note) && `Rapport: ${l.rapport_note}`, l.google_rating && `Google: ${l.google_rating}★ (${l.review_count || 0} reviews)`].filter(Boolean).join("\n");
      const { error: e1 } = await sb.from("design_requests").insert({
        business: l.business_name, contact: usable(l.owner_name) ? l.owner_name : null,
        phone: pick(l.owner_phone, l.business_phone) || null, email: usable(l.owner_email) ? l.owner_email : null,
        industry: usable(l.trade) ? l.trade : null, links: pick(l.website, l.facebook, l.linkedin) || null, style: extra
      });
      if (e1) { dexBtn.disabled = false; return fail(e1); }
      await sb.from("activities").insert({ lead_id: id, kind: "Note", note: "Asked Dex to build a free design (queued in Designs)" });
      toast(isAdmin() ? "Queued for Dex. Tell Claude “Dex, check the queue”." : "Queued for Dex. Johnny will see it."); leadView(id);
    };

    // New leads default to "Called" in the Log a call form, since logging a call is what moves them from Ready to Called.
    let statusTouched = false;
    document.querySelector('#log [name="call_status"]').onchange = () => { statusTouched = true; };
    document.getElementById("log").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const note = f.get("note").trim(), outcome = f.get("outcome");
      let status = f.get("call_status"), fu = f.get("follow_up_date") || null;
      // They asked not to be called again → disqualify the company (reason line first, so the Disqualified tab shows it).
      const dnc = (outcome === "Asked not to call" || status === "Do Not Call") && l.call_status !== "Disqualified";
      if (dnc) { status = "Disqualified"; fu = null; }
      // They don't speak English → disqualify the company with that reason.
      const noEnglish = !dnc && status === NO_ENGLISH;
      if (noEnglish) { status = "Disqualified"; fu = null; }
      const dqLine = dnc ? `Disqualified: ${DNC_REASON}` : noEnglish && l.call_status !== "Disqualified" ? `Disqualified: ${NO_ENGLISH}` : "";
      // A logged call means the lead has been called: never leave it "New" (that kept it in Ready instead of Called).
      // A text, email or note on a New lead keeps it New unless a status was picked on purpose.
      if (f.get("kind") === "Call" && status === "New") status = "Called";
      else if (f.get("kind") !== "Call" && l.call_status === "New" && status === "Called" && !statusTouched) status = "New";
      // 3rd call (2026-11-03): with an email the lead moves to Only email and the weekly email; without one,
      // Abby rechecks for an email and the next call is exactly 30 days out.
      const thirdCall = f.get("kind") === "Call" && callsOf(l) + 1 >= CALLS_MAX && !CLOSED.includes(status);
      let outLine = "";
      if (thirdCall && usable(l.owner_email)) outLine = `Called ${callsOf(l) + 1} times: moved to Only email (weekly email)`;
      else if (thirdCall) {
        const d = new Date(); d.setDate(d.getDate() + 30); fu = d.toLocaleDateString("en-CA");
        outLine = `Called ${callsOf(l) + 1} times, no email: Abby rechecks for one. Next call ${fu}`;
      }
      const statusChanged = status !== l.call_status;
      const parts = [dqLine, note, statusChanged ? `Status: ${l.call_status} → ${status}` : "", outLine].filter(Boolean);
      if (!parts.length && !outcome && fu === (l.follow_up_date || null)) return toast("Nothing to save", true);
      if (parts.length || outcome) {
        const { error: e1 } = await sb.from("activities").insert({ lead_id: id, kind: f.get("kind"), outcome: outcome || null, note: parts.join("\n") });
        if (e1) return fail(e1);
      }
      const { error: e2 } = await sb.from("leads").update({ call_status: status, follow_up_date: fu }).eq("id", id);
      if (e2) return fail(e2);
      toast(dnc ? `${l.business_name} disqualified (asked not to be called)` : dqLine ? `${l.business_name} disqualified (does not speak English)` : "Saved"); leadView(id);
    };
    // ---------- disqualify / restore ----------
    const dqBtn = document.getElementById("dq-btn"), dqForm = document.getElementById("dq-form");
    if (dqBtn) {
      dqBtn.onclick = () => { dqBtn.hidden = true; dqForm.hidden = false; dqForm.scrollIntoView({ block: "center", behavior: "smooth" }); };
      document.getElementById("dq-cancel").onclick = () => { dqForm.hidden = true; dqBtn.hidden = false; };
      const dqSel = document.getElementById("dq-reason"), dqNote = document.getElementById("dq-note");
      // "Other" needs the details typed in, so every disqualify has a real reason.
      dqSel.onchange = () => { dqNote.required = dqSel.value === "Other"; dqNote.placeholder = dqNote.required ? "Details (required for Other)" : "Details (optional)"; };
      dqForm.onsubmit = async (e) => {
        e.preventDefault();
        const note = dqNote.value.trim();
        if (!dqSel.value) return toast("Pick a reason first", true);
        if (dqSel.value === "Other" && !note) { dqNote.focus(); return toast("Type the reason", true); }
        const reason = [dqSel.value, note].filter(Boolean).join(" · ");
        if (await disqualify(l, reason)) leadView(id);
      };
    }
    const rq = document.getElementById("requal-btn");
    if (rq) rq.onclick = async () => { rq.disabled = true; if (await requalify(l)) leadView(id); else rq.disabled = false; };

    // ---------- add / correct the owner's email ----------
    // ---------- move to the email list (can't get through by phone) / back to calling ----------
    const toEmailBtn = document.getElementById("to-email-btn"), toEmailForm = document.getElementById("to-email");
    if (toEmailBtn && toEmailForm) {
      toEmailBtn.onclick = () => { toEmailBtn.hidden = true; toEmailForm.hidden = false; document.getElementById("to-email-input").focus(); };
      document.getElementById("to-email-cancel").onclick = () => { toEmailForm.hidden = true; toEmailBtn.hidden = false; };
      toEmailForm.onsubmit = async (e) => {
        e.preventDefault();
        const typed = document.getElementById("to-email-input").value.trim().toLowerCase();
        if (typed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed)) return toast("That doesn't look like an email address", true);
        const hasEmail = usable(l.owner_email) && l.owner_email_status !== "Inferred";
        if (typed && typed !== String(l.owner_email || "").toLowerCase()) {
          const { error: e1 } = await sb.from("leads").update({ owner_email: typed, owner_email_status: "Verified" }).eq("id", id);
          if (e1) return fail(e1);
        }
        const lines = ["Couldn't get through by phone: moved to the email list (off the Ready tabs)."];
        if (typed) lines.push(`Email: ${typed}`);
        else if (!hasEmail) lines.push("No email yet: Claude looks for one on the next daily email run.");
        if (usable(l.website)) lines.push("Has a website, so the weekly no-website email skips it.");
        const { error: e2 } = await sb.from("activities").insert({ lead_id: id, kind: "Note", outcome: TO_EMAIL, note: lines.join("\n") });
        if (e2) return fail(e2);
        await sb.from("leads").update({ next_step: typed || hasEmail ? "On the weekly email list" : "Email list: find an email" }).eq("id", id);
        toast(`${l.business_name} moved to the email list`); leadView(id);
      };
    }
    // Switch a lead between the English and Spanish lists by hand (2026-11-16). The lists are split by the
    // "Language: Spanish" tag in Sources (see isSpanish), so this adds or removes that tag and logs a note.
    const langBtn = document.getElementById("lang-btn");
    if (langBtn) langBtn.onclick = async () => {
      const toSpanish = !isSpanish(l);
      if (!confirm(toSpanish ? `Move ${l.business_name} to the Spanish list?` : `Move ${l.business_name} to the English list?`)) return;
      const src = l.sources || "";
      const next = toSpanish
        ? "Language: Spanish; Spanish evidence: marked Spanish-speaking by hand in the CRM" + (src.trim() ? "; " + src : "")
        : src.replace(/\bLanguage:\s*Spanish\b/gi, "Language: English (was marked Spanish, switched by hand in the CRM)");
      langBtn.disabled = true;
      const { error: e4 } = await sb.from("leads").update({ sources: next }).eq("id", id);
      if (e4) { langBtn.disabled = false; return fail(e4); }
      await sb.from("activities").insert({ lead_id: id, kind: "Note", note: toSpanish ? "Moved to the Spanish list (Spanish-speaking, for the bilingual caller)." : "Moved to the English list." });
      toast(`${l.business_name} moved to the ${toSpanish ? "Spanish" : "English"} list`); leadView(id);
    };
    const toCallsBtn = document.getElementById("to-calls-btn");
    if (toCallsBtn) toCallsBtn.onclick = async () => {
      const { error: e3 } = await sb.from("activities").insert({ lead_id: id, kind: "Note", outcome: TO_CALLS, note: "Moved back to the call list." });
      if (e3) return fail(e3);
      await sb.from("leads").update({ next_step: "Call" }).eq("id", id);
      toast(`${l.business_name} is back on the call list`); leadView(id);
    };

    // Extra contacts on this company (2026-12-14, Johnathon). Table lead_contacts (lead_contacts.sql); loads on its own.
    (async function initContacts() {
      const list = document.getElementById("lc-list"), form = document.getElementById("lc-form"), addB = document.getElementById("lc-add-btn");
      if (!list) return;
      const draw = async () => {
        const { data, error } = await sb.from("lead_contacts").select("*").eq("lead_id", l.id).order("created_at");
        if (error) { list.innerHTML = /lead_contacts/.test(error.message || "") ? "Contacts aren't switched on yet: run <b>lead_contacts.sql</b> once in Supabase." : esc(error.message); return; }
        list.innerHTML = (data || []).length ? data.map((c) => `<div class="lc-row" style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:6px 0;border-top:1px solid var(--line,#e5e7eb)">
          <div><b>${esc(c.name)}</b>${usable(c.title) ? ` <span class="muted small">${esc(c.title)}</span>` : ""}
            <div class="small">${usable(c.phone) ? `<a href="tel:${esc(tel(c.phone))}">📞 ${esc(c.phone)}</a> ` : ""}${usable(c.email) ? `<a href="mailto:${esc(c.email)}">✉ ${esc(c.email)}</a>` : ""}</div></div>
          <button type="button" class="callbox-x" data-lc-del="${esc(c.id)}" aria-label="Remove ${esc(c.name)}" title="Remove this contact">×</button></div>`).join("") : "No extra contacts yet.";
        list.querySelectorAll("[data-lc-del]").forEach((b) => b.onclick = async () => {
          if (!confirm("Remove this contact?")) return;
          const { error: e } = await sb.from("lead_contacts").delete().eq("id", b.dataset.lcDel);
          if (e) return fail(e); toast("Contact removed"); draw();
        });
      };
      addB.onclick = () => { form.hidden = false; addB.hidden = true; form.elements.name.focus(); };
      document.getElementById("lc-cancel").onclick = () => { form.hidden = true; addB.hidden = false; form.reset(); };
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const f = form.elements, row = { lead_id: l.id, name: f.name.value.trim(), title: f.title.value.trim() || null, phone: f.phone.value.trim() || null, email: f.email.value.trim() || null };
        if (!row.name) return;
        const { error: e } = await sb.from("lead_contacts").insert(row);
        if (e) return fail(e);
        await sb.from("activities").insert({ lead_id: l.id, kind: "Note", note: `Contact added: ${row.name}${row.title ? " (" + row.title + ")" : ""}${row.phone ? ", " + row.phone : ""}${row.email ? ", " + row.email : ""}` });
        toast("Contact added"); form.reset(); form.hidden = true; addB.hidden = false; draw();
      };
      draw();
    })();

    const addBtn = document.getElementById("add-email-btn"), addForm = document.getElementById("add-email");
    if (addBtn && addForm) {
      const openAdd = () => { addBtn.hidden = true; addForm.hidden = false; const i = document.getElementById("add-email-input"); i.focus(); addForm.scrollIntoView({ block: "center", behavior: "smooth" }); };
      addBtn.onclick = openAdd;
      const pa = document.getElementById("pay-add-email"); if (pa) pa.onclick = openAdd;
      document.getElementById("add-email-cancel").onclick = () => { addForm.hidden = true; addBtn.hidden = false; };
      addForm.onsubmit = async (e) => {
        e.preventDefault();
        const email = document.getElementById("add-email-input").value.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast("That doesn't look like an email address", true);
        const before = usable(l.owner_email) ? l.owner_email : "none";
        const { error: e1 } = await sb.from("leads").update({ owner_email: email, owner_email_status: "Verified" }).eq("id", id);
        if (e1) return fail(e1);
        await sb.from("activities").insert({ lead_id: id, kind: "Note", note: `Email added by hand: ${email} (was: ${before})` });
        toast("Email saved"); leadView(id);
      };
    }

    // ---------- payment link (Stripe) ----------
    const payBox = document.getElementById("pay-pkg");
    if (payBox) {
      // Each link carries this contact's id, so Stripe's payment comes back to the right contact (api/stripe/webhook.js, 2026-12-31).
      const tagged = (u) => (u ? `${u}?client_reference_id=${id}` : u);
      const pkg = () => { const p = window.AWD_PAYMENT_LINKS.find((x) => x.key === payBox.value); return { ...p, url: tagged(p.url), bank_url: tagged(p.bank_url) }; };
      const first = usable(l.owner_name) ? l.owner_name.split(" ")[0].split("(")[0].trim() : "there";
      // Every package has a card link (3% fee) and a no-fee bank link; the customer picks.
      const links = () => pkg().bank_url ? `Pay by card (3% card fee): ${pkg().url}
Pay from your bank account (no fee): ${pkg().bank_url}` : pkg().url;
      const msg = () => `Hi ${first}, it's Johnny with Affordable Web Designs. Here are the secure links to get your website going (${pkg().label}: ${pkg().detail}).
${links()}`;
      const showDetail = () => { document.getElementById("pay-detail").textContent = pkg().detail + (pkg().fee_line ? ". " + pkg().fee_line : ""); };
      const logSent = async (how) => {
        const row = { lead_id: id, kind: how === "Email" ? "Email" : how === "Text" ? "Text" : "Note", note: `Payment link ${how === "Copied" ? "copied" : how === "Email" ? "opened in Gmail to send" : "opened in a text to send"}: ${pkg().label}, ${pkg().detail}` };
        const { error: se } = await sb.from("activities").insert(row);
        if (se) return fail(se);
        payActs.push({ ...row, created_at: new Date().toISOString() }); drawPay();
      };
      // Who has paid: one line per link sent, with Mark paid / Undo.
      const payActs = [...(acts || [])], payStatus = document.getElementById("pay-status");
      let payRows = [];
      const drawPay = () => {
        payRows = paymentsOf(payActs);
        payStatus.innerHTML = payRows.length ? `<h4>Links sent</h4>${payRows.map((p, i) => `<div class="pay-item">
          <div><b>${esc(payAmount(p))}</b> <span class="pill ${p.paidAt ? "paid" : "warn"}">${p.paidAt ? "✓ Paid" : "Not paid yet"}</span>
            <div class="muted small">${esc(p.label)}</div>
            <div class="muted small">Sent ${fmtTime(p.sentAt)}${p.paidAt ? ` · Marked paid ${fmtTime(p.paidAt)}${p.by ? ` by ${esc(p.by)}` : ""}` : ""}</div></div>
          <button type="button" class="btn ${p.paidAt ? "ghost " : ""}small" data-pay="${i}">${p.paidAt ? "Undo" : "Mark paid"}</button></div>`).join("")}` : "";
      };
      payStatus.onclick = async (e) => {
        const b = e.target.closest("[data-pay]"); if (!b || b.disabled) return;
        const p = payRows[+b.dataset.pay], paid = !p.paidAt;
        b.disabled = true;
        const { error: pe } = await sb.from("activities").insert({ lead_id: id, kind: "Payment", note: `${paid ? "Paid" : "Not paid"}: ${p.label}, ${p.detail}` });
        if (pe) { b.disabled = false; return fail(pe); }
        // Keep the deal in step (admins only: employees can't see deals). Paid = Won, at the price of the link that was paid.
        if (isAdmin() && (paid || !payRows.some((x) => x !== p && x.paidAt))) {
          const { data: ds, error: de } = await sb.from("deals").select("id,stage").eq("lead_id", id).in("stage", paid ? DEAL_OPEN : ["Won"]).order("updated_at", { ascending: false }).limit(1);
          const d = (ds || [])[0], now = new Date().toISOString();
          const { error: ue } = d ? await sb.from("deals").update(paid ? { stage: "Won", package: p.label, upfront: p.upfront, monthly: p.monthly, updated_at: now, closed_at: now }
            : { stage: "Payment link sent", updated_at: now, closed_at: null }).eq("id", d.id) : { error: null };
          if (de || ue) { fail(de || ue); return leadView(id); }
        }
        toast(paid ? `Marked paid: ${payAmount(p)}` : "Marked as not paid"); leadView(id);
      };
      drawPay();
      payBox.onchange = showDetail; showDetail();
      document.getElementById("pay-copy").onclick = async () => {
        try { await navigator.clipboard.writeText(links()); toast(pkg().bank_url ? "Card + bank links copied" : "Payment link copied"); } catch (e) { prompt("Copy this:", links()); }
        await logSent("Copied");
      };
      const t = document.getElementById("pay-text");
      if (t) t.onclick = async (e) => { e.preventDefault(); await logSent("Text"); location.href = `sms:${tel(phones[0][0])}?&body=${encodeURIComponent(msg())}`; };
      const m = document.getElementById("pay-email");
      // Branded email: preview, then copy + open a Gmail draft from the AWD account (payemail.js).
      if (m) m.onclick = (e) => {
        e.preventDefault();
        window.AWDPayEmail({ to: l.owner_email, first, business: usable(l.business_name) ? l.business_name : "", pkg: pkg(), onSent: () => logSent("Email") });
      };
    }

    document.getElementById("edit").onsubmit = async (e) => {
      e.preventDefault();
      const { error: e3 } = await sb.from("leads").update(readForm(e.target)).eq("id", id);
      if (e3) return fail(e3);
      toast("Changes saved"); leadView(id);
    };
    document.getElementById("del").onclick = async () => {
      if (!confirm(`Delete ${l.business_name} and its history? This can't be undone.`)) return;
      const { error: e4 } = await sb.from("leads").delete().eq("id", id);
      if (e4) return fail(e4);
      toast("Lead deleted"); location.hash = "#/leads";
    };
  }

  function importView() {
    app.innerHTML = `
      <section class="card pad narrow">
        <h2>Import Abby's call list</h2>
        <p class="muted">Choose <b>List A - No Website.csv</b> or <b>List B - Has Website.csv</b> from <code>Documents\\AWD\\Abby\\Call Lists</code>. Leads already in the CRM (same business name and phone) are skipped.</p>
        <input type="file" id="file" accept=".csv">
        <div id="preview"></div>
      </section>`;
    document.getElementById("file").onchange = (e) => {
      const file = e.target.files[0]; if (!file) return;
      Papa.parse(file, {
        header: true, skipEmptyLines: true, complete: async (res) => {
          const rows = res.data.map((r) => {
            const o = {}; let notes = "";
            for (const [col, val] of Object.entries(r)) {
              const key = CSV_MAP[col.trim()]; if (!key) continue;
              let v = (val ?? "").trim();
              if (key === "_call_notes") { notes = v; continue; }
              if (["google_rating", "review_count"].includes(key)) v = isNaN(parseFloat(v)) ? null : (key === "review_count" ? parseInt(v, 10) : parseFloat(v));
              else if (key === "date_researched") v = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
              else if (v === "") v = null;
              o[key] = v;
            }
            if (!o.call_status) o.call_status = "New";
            return { row: o, notes };
          }).filter((x) => x.row.business_name);
          const { data: existing, error } = await allRows(() => sb.from("leads").select("business_name,business_phone,owner_phone"));
          if (error) return fail(error);
          const seen = new Set(existing.map((x) => slug(x.business_name) + "|" + tel(x.owner_phone || x.business_phone)));
          const fresh = rows.filter((x) => !seen.has(slug(x.row.business_name) + "|" + tel(x.row.owner_phone || x.row.business_phone)));
          document.getElementById("preview").innerHTML = `
            <p><b>${rows.length}</b> leads in file · <b>${fresh.length}</b> new · ${rows.length - fresh.length} already in CRM</p>
            ${fresh.length ? `<button class="btn" id="go">Import ${fresh.length} leads</button>` : ""}`;
          const go = document.getElementById("go");
          if (go) go.onclick = async () => {
            go.disabled = true; go.textContent = "Importing…";
            for (const x of fresh) {
              const { data, error: e1 } = await sb.from("leads").insert(x.row).select("id").single();
              if (e1) return fail(e1);
              if (x.notes) await sb.from("activities").insert({ lead_id: data.id, kind: "Note", note: "Imported call notes: " + x.notes });
            }
            toast(`Imported ${fresh.length} leads`); location.hash = "#/leads";
          };
        }
      });
    };
  }

  // ---------- Google Calendar card on the Team page (2026-11-24): connect Johnny's personal Gmail calendar ----------
  async function gcalCard() {
    const box = document.getElementById("gcal-card");
    if (!box) return;
    const s = await session();
    const call = (path, body) => fetch("/api/gcal/" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
    const st = await call("status").catch((e) => ({ error: e.message }));
    const q = new URLSearchParams(location.search);
    if (q.get("gcal")) { toast(q.get("gcal") === "connected" ? "Google Calendar connected" : `Google Calendar: ${q.get("why") || "didn't connect"}`, q.get("gcal") !== "connected"); history.replaceState(null, "", location.pathname + location.hash); }
    const intro = `<p class="muted small">Two-way sync with Johnny's Google Calendar (johnny.ghormley@gmail.com, main calendar). Meetings and call backs booked, moved, done or canceled here show up there, and events made or changed there show up on the CRM Calendar (attached to a lead when the title names the business or has its phone; the rest only admins see). Nobody is invited or emailed.</p>`;
    if (!st.configured) {
      box.innerHTML = `${intro}<p><span class="pill warn">Not set up yet</span> Missing in Vercel: <code>${esc((st.missing || []).join(", ") || st.error || "?")}</code>.</p>
        <p class="muted small">Google OAuth client redirect URI: <code>${esc(st.redirect_uri || "https://awd-crm.vercel.app/api/gcal/callback")}</code>. Steps are in the vault note CRM App/Google Calendar Sync.</p>`;
      return;
    }
    if (st.code === "no_table") { box.innerHTML = `${intro}<p><span class="pill warn">Run gcal.sql in Supabase first.</span></p>`; return; }
    box.innerHTML = st.connected
      ? `${intro}<p>✅ Connected as <b>${esc(st.account_email || "Google account")}</b> since ${fmtTime(st.connected_at)}.${st.last_sync_at ? ` Last sync ${fmtTime(st.last_sync_at)}.` : ""}</p>
         ${st.last_error ? `<p><span class="pill warn">Last problem: ${esc(st.last_error)}</span></p>` : ""}${st.meetings_with_errors ? `<p><span class="pill warn">${st.meetings_with_errors} meeting(s) couldn't be sent to Google; they retry on every sync.</span></p>` : ""}
         <div class="row-btns"><button class="btn small" id="gcal-sync">Sync now</button><button class="btn ghost small" id="gcal-connect">Reconnect</button><button class="btn ghost small" id="gcal-off">Disconnect</button></div>`
      : `${intro}${st.error ? `<p><span class="pill warn">${esc(st.error)}</span></p>` : ""}<div class="row-btns"><button class="btn small" id="gcal-connect">Connect Google Calendar</button></div>
         <p class="muted small">Sign in with johnny.ghormley@gmail.com and allow calendar access.</p>`;
    const c = document.getElementById("gcal-connect"), off = document.getElementById("gcal-off"), now = document.getElementById("gcal-sync");
    if (c) c.onclick = async () => { const j = await call("connect", {}); if (j.url) location.href = j.url; else toast(j.error || "Couldn't start the Google sign-in", true); };
    if (off) off.onclick = async () => { if (!confirm("Stop syncing with Google Calendar? Events already there stay.")) return; const j = await call("connect", { disconnect: true }); toast(j.ok ? "Google Calendar disconnected" : j.error, !j.ok); gcalOff = true; gcalCard(); };
    if (now) now.onclick = async () => { now.disabled = true; now.textContent = "Syncing…"; gcalOff = false; const j = await gcalSync(true); toast(j && j.ok ? `Synced: ${j.pushed} sent to Google, ${j.pulled} from Google` : `Sync problem: ${(j && (j.error || j.errors?.[0])) || "no answer"}`, !(j && j.ok)); gcalCard(); };
  }

  // ---------- Team (admins only): who can sign in, and admin vs employee ----------
  async function teamView() {
    const { data: users, error } = await sb.from("crm_users").select("*").order("created_at");
    if (error) return fail(error);
    const me = (await session()).user.id;
    app.innerHTML = `
      <div class="pad"><h2>Team</h2>
      <p class="muted small tab-hint">Everyone who can sign in to the CRM. <b>Employees</b> see and work the leads (Today, Search, Inquired, every lead tab, Tasks, Calendar, Script, Add lead, Import) but not Campaigns-Email, Campaigns-Text, Texts, Designs, Deals, Pipeline or this page; the database blocks campaign, design and deal data for them too.
      To add someone, tell Claude “invite <i>their email</i> to the CRM” (runs <code>CRM App/sync/crm_invite.py</code>), or in Supabase go to Authentication → Users → Invite user. They get an email, click the link, and choose their own password. New logins start as Employee.</p>
      <div class="card">${(users || []).map((u) => `
        <div class="row"><div class="row-main"><b>${esc(u.email || u.user_id)}</b><span class="muted">Added ${fmtTime(u.created_at)}${u.user_id === me ? " · you" : ""}</span></div>
        <div class="row-side"><select data-role="${u.user_id}" ${u.user_id === me ? "disabled" : ""}>
          <option value="employee" ${u.role === "employee" ? "selected" : ""}>Employee</option>
          <option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin</option></select></div></div>`).join("") || `<p class="muted pad">No one yet.</p>`}
      </div>
      <h2 class="h" style="margin-top:20px">🗓️ Google Calendar</h2>
      <div class="card pad" id="gcal-card"><p class="muted small">Checking…</p></div></div>`;
    gcalCard();
    app.querySelectorAll("[data-role]").forEach((sel) => (sel.onchange = async () => {
      const { error: e } = await sb.from("crm_users").update({ role: sel.value }).eq("user_id", sel.dataset.role);
      if (e) return fail(e);
      toast("Role saved");
    }));
  }

  // ---------- Automated Outreach (2026-12-12, Johnathon) ----------
  // One tab for every automated channel (texts, emails, Facebook, Instagram): who we reached out to, who replied,
  // and the back-and-forth. Replaces the Texts, Campaigns-Email and Campaigns-Text tabs. Read-only; sending still
  // happens from the sync scripts and the lead page's 💬 Text box.
  const OUT_CH = [["texts", "💬 Texts"], ["emails", "✉️ Emails"], ["facebook", "📘 Facebook"], ["instagram", "📸 Instagram"]];
  async function pageAll(build) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await build().range(from, from + 999);
      if (error) throw error;
      out.push(...(data || []));
      if (!data || data.length < 1000) return out;
    }
  }
  async function outreachView(h) {
    const ch = (h.split("/")[2] || "texts");
    const channel = OUT_CH.some((c) => c[0] === ch) ? ch : "texts";
    const sel = (h.split("/")[3] || "");
    const people = new Map(); // lead_id -> { name, owner, sent, first, last, replied, thread: [{at, dir, body, note}] }
    const person = (id, l, fallback) => { if (!people.has(id)) people.set(id, { id, name: (l && l.business_name) || fallback || "Lead", owner: (l && l.owner_name) || "", sent: 0, replied: false, thread: [] }); return people.get(id); };
    const quoted = (t) => { const m = /"([\s\S]*)"\s*$/.exec(t || ""); return m ? m[1] : (t || ""); };
    let err = null;
    try {
      if (channel === "texts") {
        const msgs = await pageAll(() => sb.from("sms_messages").select("lead_id,direction,body,status,created_at,leads(business_name,owner_name)").not("lead_id", "is", null).order("created_at", { ascending: true }));
        msgs.forEach((m) => { const p = person(m.lead_id, m.leads); p.thread.push({ at: m.created_at, dir: m.direction === "in" ? "in" : "out", body: m.body, note: m.direction === "out" ? (SMS_STATUS[m.status] || "") : "" }); if (m.direction === "out") p.sent++; else p.replied = true; });
      } else if (channel === "emails") {
        const sends = await pageAll(() => sb.from("campaign_sends").select("lead_id,email,step,sent_at,replied_at,bounced_at,unsubscribed_at,leads(business_name,owner_name)").eq("status", "sent").not("lead_id", "is", null).order("sent_at", { ascending: true }));
        sends.forEach((s) => { const p = person(s.lead_id, s.leads); p.sent++; p.thread.push({ at: s.sent_at, dir: "out", body: `Email #${s.step || 1} to ${s.email}`, note: s.bounced_at ? "Bounced" : "" }); if (s.replied_at) p.replied = true; });
        const acts = await pageAll(() => sb.from("activities").select("lead_id,note,outcome,created_at").eq("kind", "Email").in("outcome", ["Replied", "Bounced"]).order("created_at", { ascending: true }));
        acts.forEach((a) => { const p = people.get(a.lead_id); if (p && a.outcome === "Replied") { p.replied = true; p.thread.push({ at: a.created_at, dir: "in", body: a.note || "Replied", note: "" }); } });
      } else {
        const label = channel === "facebook" ? "Facebook" : "Instagram";
        const acts = await pageAll(() => sb.from("activities").select("lead_id,note,outcome,created_at,leads(business_name,owner_name)").eq("kind", "Note").or(`outcome.eq.${label} DM sent,note.ilike.%[ray:${channel}:%`).order("created_at", { ascending: true }));
        acts.forEach((a) => {
          const p = person(a.lead_id, a.leads);
          if (a.outcome === label + " DM sent") { p.sent++; p.thread.push({ at: a.created_at, dir: "out", body: quoted(a.note), note: /AWD Instagram/.test(a.note || "") ? "from @awd.houston" : "" }); }
          else { p.replied = true; p.thread.push({ at: a.created_at, dir: "in", body: (a.note || "").replace(/\s*\[ray:[^\]]*\]\s*$/, ""), note: "" }); }
        });
      }
    } catch (e) { err = e; }
    const list = [...people.values()].map((p) => ({ ...p, last: p.thread.length ? p.thread[p.thread.length - 1].at : "" })).filter((p) => p.sent > 0 || p.replied)
      .sort((a, b) => (b.replied - a.replied) || b.last.localeCompare(a.last));
    const reached = list.filter((p) => p.sent > 0).length, replied = list.filter((p) => p.replied).length, totalSent = list.reduce((n, p) => n + p.sent, 0);
    const bubble = (m) => `<div class="out-msg ${m.dir === "in" ? "in" : "out"}"><div class="muted small">${m.dir === "in" ? "Them" : "Us"} · ${esc(smsTime(m.at))}${m.note ? ` · ${esc(m.note)}` : ""}</div><div>${esc(m.body)}</div></div>`;
    app.innerHTML = `
      <h2 class="h">Automated Outreach</h2>
      <p class="muted small tab-hint">Everyone we've reached out to by text, email, Facebook and Instagram, and who replied. Click a business to see the conversation. Replies are sorted by Ray; the sync scripts do the sending.</p>
      <style>.out-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.out-tabs a{padding:6px 12px;border:1px solid #d0d7de;border-radius:16px;text-decoration:none;color:inherit}.out-tabs a.on{background:#2563eb;color:#fff;border-color:#2563eb}
      .out-stats{display:flex;gap:12px;flex-wrap:wrap;margin:8px 0 14px}.out-stats div{border:1px solid #d0d7de;border-radius:8px;padding:8px 14px}.out-stats b{font-size:1.3em;display:block}
      .out-thread{padding:6px 14px 12px;display:none}.out-open .out-thread{display:block}.out-msg{max-width:80%;margin:6px 0;padding:6px 10px;border-radius:10px;background:#eef2f7}.out-msg.in{background:#dcfce7;margin-left:auto}.trow[data-out]{cursor:pointer}</style>
      <div class="out-tabs">${OUT_CH.map((c) => `<a href="#/outreach/${c[0]}" class="${c[0] === channel ? "on" : ""}">${c[1]}</a>`).join("")}</div>
      ${err ? `<p class="pill warn">${esc(err.message || String(err))}</p>` : ""}
      ${channel === "emails" ? `<div id="out-campaign"></div><h3 class="sub-h">Who we emailed and who replied</h3>` : ""}
      <div class="out-stats"><div><b>${totalSent.toLocaleString()}</b>${channel === "emails" ? "Emails" : channel === "texts" ? "Texts" : "DMs"} sent</div><div><b>${reached.toLocaleString()}</b>Businesses reached</div><div><b>${replied}</b>Replied</div><div><b>${reached ? Math.round(100 * replied / reached) : 0}%</b>Reply rate</div></div>
      <div class="tlist">${list.map((p) => `<div class="out-row${sel === p.id ? " out-open" : ""}"><div class="trow${p.replied ? " unread" : ""}" data-out="${p.id}">
          <div class="trow-main"><span class="trow-name">${esc(p.name)}${p.replied ? ` <span class="pill text-unread">replied</span>` : ""}</span>
            <span class="trow-contact">${esc(p.owner)}${p.owner ? " · " : ""}${p.sent} sent · last ${esc(p.last ? smsTime(p.last) : "")}</span></div>
          <div class="trow-extra"><a class="btn ghost small" href="#/lead/${p.id}">Open lead</a></div></div>
          <div class="out-thread">${p.thread.map(bubble).join("")}</div></div>`).join("") || `<p class="muted pad">Nobody has been reached on this channel yet.</p>`}</div>`;
    app.querySelectorAll("[data-out]").forEach((r) => r.onclick = (ev) => { if (ev.target.closest("a")) return; r.parentElement.classList.toggle("out-open"); });
    // Emails: the original Campaigns-Email page (4 sending inboxes with their health cards, the weekly workflow, Up next) shown right here.
    const box = document.getElementById("out-campaign");
    if (box && window.AWDCampaigns) { try { await window.AWDCampaigns.view("/campaigns-email", { sb, app: box, esc, toast, fail, fmtTime, session }); } catch (e) { box.innerHTML = `<p class="pill warn">${esc(e.message || String(e))}</p>`; } }
  }

  // ---------- router ----------
  async function route() {
    const s = await session();
    if (!s) return loginView();
    if (authLink) return setPasswordView();
    await loadRole(s);
    nav.hidden = false;
    let h = location.hash.replace(/^#/, "") || "/";
    if (/^(access_token|error)=/.test(h)) { history.replaceState(null, "", "#/"); h = "/"; }
    if (ADMIN_ROUTE.test(h) && !isAdmin()) { toast("That page is for admins only", true); location.hash = "#/"; return; }
    // 2026-11-20: Campaigns-Me is now Campaigns-Email (old links still work); Campaigns-Dad (#/campaigns) was removed.
    // 2026-12-12: Texts, Campaigns-Email and Campaigns-Text were replaced by Automated Outreach (#/outreach).
    if (/^\/(campaigns(-me|-email|-text)?|texts)(\/|$)/.test(h)) { location.replace("#/outreach/" + (/text/.test(h) ? "texts" : "emails")); return; }
    nav.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + h || (h.startsWith("/lead/") && a.getAttribute("href") === "#/leads") || (h.startsWith("/deals") && a.getAttribute("href") === "#/deals") || (h.startsWith("/freelance") && a.getAttribute("href") === "#/freelance") || (h.startsWith("/outreach") && a.getAttribute("href") === "#/outreach/texts")));
    document.body.classList.toggle("full", h === "/designs");
    app.innerHTML = `<p class="muted pad">Loading…</p>`;
    refreshInquiryCount().catch(() => {});
    refreshTextCount();
    await Promise.all([loadMeetingLeads().catch(() => {}), loadCallCounts().catch(() => {})]);
    try {
      if (h === "/") await todayView();
      else if (h === "/inquired") await inquiredView();
      else if (["/ready", "/followups", "/spanish", "/missing", "/onlyemail", "/called", "/notinterested", "/disqualified"].includes(h)) await tabView(h.slice(1));
      else if (h === "/calendar") await calendarView();
      else if (h === "/pipeline") await pipelineView();
      else if (h === "/analytics") await window.AWDAnalytics.view({ sb, app, esc, toast, fail });
      else if (h === "/deals" || h.startsWith("/deals/new/")) await dealsView(h.startsWith("/deals/new/") ? h.slice(11) : null);
      else if (h === "/freelance" || h.startsWith("/freelance/")) await window.AWDFreelance.view({ sb, app, esc, toast, fail }, h.length > 11 ? decodeURIComponent(h.slice(11)) : "");
      else if (h === "/tasks") await tasksView();
      else if (h.startsWith("/outreach")) await outreachView(h);
      else if (h === "/designs") designsView();
      else if (h === "/script") scriptView();
      else if (h === "/team") await teamView();
      else if (h === "/search") await searchView();
      else if (h === "/leads") await leadsView();
      else if (h === "/new") newView();
      else if (h === "/import") importView();
      else if (h.startsWith("/lead/")) await leadView(h.slice(6));
      else location.hash = "#/";
    } catch (e) { fail(e); }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  route();

  // ---------- light / dark mode (2026-11-05): dark by default, saved per browser ----------
  const themeBtn = document.getElementById("theme");
  const drawTheme = () => {
    const dark = document.documentElement.dataset.theme === "dark";
    themeBtn.innerHTML = dark ? "<i>☀️</i>Light mode" : "<i>🌙</i>Dark mode";
    document.querySelector('meta[name="theme-color"]').content = dark ? "#161C25" : "#FFFFFF";
  };
  themeBtn.onclick = () => {
    const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("awd-theme", t); } catch (e) {}
    drawTheme();
  };
  drawTheme();

  // ---------- installable app (Chrome/Edge "Install app") ----------
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW", e));
  let installPrompt = null;
  const installBtn = document.getElementById("install");
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; installBtn.hidden = false; });
  installBtn.onclick = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null; installBtn.hidden = true;
  };
  window.addEventListener("appinstalled", () => { installBtn.hidden = true; toast("AWD CRM installed"); });
})();
