// Freelance tab (2026-12-31): Johnathon's contract work for individuals. Admins only (route + database rule in freelance.sql).
window.AWDFreelance = (() => {
  const STATUS = ["Not started", "Working", "Waiting for payment", "Paid"];
  const money = (n) => "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: Number(n || 0) % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const day = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const now = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const missing = (e) => e && (e.code === "42P01" || e.code === "PGRST205");

  async function view(ctx) {
    const { sb, app, esc, toast, fail } = ctx;
    const { data, error } = await sb.from("freelance_jobs").select("*").order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
    if (missing(error)) {
      app.innerHTML = `<h2 class="h">Freelance</h2><section class="card pad"><p><b>One-time setup needed.</b> Copy the setup text, paste it into Supabase → SQL Editor → New query, and press Run. Then reload this page.</p>
        <div class="actions"><button type="button" class="btn" id="fl-copy">Copy setup text</button></div></section>`;
      document.getElementById("fl-copy").onclick = async () => {
        try { const r = await fetch("freelance.sql"); if (!r.ok) throw new Error(); await navigator.clipboard.writeText(await r.text()); toast("Copied. Paste it into Supabase and press Run."); }
        catch { toast("Couldn't copy it. Ask Claude for the setup text.", true); }
      };
      return;
    }
    if (error) return fail(error);
    const jobs = data || [], sum = (l) => l.reduce((s, j) => s + Number(j.amount || 0), 0);
    const open = jobs.filter((j) => j.status !== "Paid"), owed = jobs.filter((j) => j.status === "Waiting for payment");
    const year = now().slice(0, 4), paid = jobs.filter((j) => j.status === "Paid" && (j.paid_on || "").startsWith(year));
    const opts = (cur) => STATUS.map((s) => `<option${s === cur ? " selected" : ""}>${s}</option>`).join("");
    const form = (j = {}) => `<form class="deal-form card pad" data-job="${j.id || ""}"><h3 class="sec-h" style="margin-top:0">${j.id ? "Edit job" : "New job"}</h3><div class="deal-grid">
      <label>Client<input name="client" required maxlength="120" value="${esc(j.client || "")}" autocomplete="off"></label>
      <label>Status<select name="status">${opts(j.status || STATUS[0])}</select></label>
      <label class="span2">Work<input name="work" maxlength="200" value="${esc(j.work || "")}" placeholder="What you're doing for them" autocomplete="off"></label>
      <label>Price ($)<input name="amount" type="number" min="0" step="0.01" value="${j.amount ?? ""}"></label>
      <label>Due<input name="due_date" type="date" value="${j.due_date || ""}"></label>
      <label>Phone<input name="phone" type="tel" value="${esc(j.phone || "")}" autocomplete="off"></label>
      <label>Email<input name="email" type="email" value="${esc(j.email || "")}" autocomplete="off"></label>
      <label class="span2">Link<input name="link" type="url" value="${esc(j.link || "")}" placeholder="https://" autocomplete="off"></label>
      <label class="span2">Notes<textarea name="notes" rows="3">${esc(j.notes || "")}</textarea></label></div>
      <div class="actions"><button class="btn">${j.id ? "Save" : "Add job"}</button><button type="button" class="btn ghost" data-cancel>Cancel</button>${j.id ? `<button type="button" class="btn ghost danger" data-del>Delete job</button>` : ""}</div></form>`;
    const row = (j) => {
      const late = j.due_date && j.due_date < now() && !["Paid", "Waiting for payment"].includes(j.status);
      return `<tr><td><b>${esc(j.client)}</b>${j.phone ? `<div class="small"><a href="tel:${esc(j.phone.replace(/[^\d+]/g, ""))}">${esc(j.phone)}</a></div>` : ""}${j.email ? `<div class="small"><a href="mailto:${esc(j.email)}">${esc(j.email)}</a></div>` : ""}</td>
        <td>${esc(j.work || "")}${/^https?:\/\//i.test(j.link || "") ? `<div class="small"><a href="${esc(j.link)}" target="_blank" rel="noopener">Open link</a></div>` : ""}${j.notes ? `<div class="muted small" style="white-space:pre-wrap">${esc(j.notes)}</div>` : ""}</td>
        <td><select data-status="${j.id}" aria-label="Status for ${esc(j.client)}">${opts(j.status)}</select></td>
        <td>${j.amount == null ? `<span class="muted small">Not set</span>` : money(j.amount)}</td>
        <td class="${late ? "late" : ""}">${j.status === "Paid" && j.paid_on ? `Paid ${day(j.paid_on)}` : j.due_date ? day(j.due_date) + (late ? `<div class="small">Overdue</div>` : "") : `<span class="muted small">No date</span>`}</td>
        <td><button type="button" class="linkbtn small" data-edit="${j.id}">Edit</button></td></tr>`;
    };
    const table = (l, none) => `<div class="card table-wrap"><table class="tbl"><thead><tr><th>Client</th><th>Work</th><th>Status</th><th>Price</th><th>Due</th><th></th></tr></thead><tbody>${l.map(row).join("") || `<tr><td colspan="6" class="muted pad">${none}</td></tr>`}</tbody></table></div>`;
    const done = jobs.filter((j) => j.status === "Paid").sort((a, b) => (b.paid_on || "").localeCompare(a.paid_on || ""));
    app.innerHTML = `<div class="page-head"><h2 class="h">Freelance</h2><div class="page-tools"><button type="button" class="btn" id="fl-new">＋ New job</button></div></div>
      <p class="muted small tab-hint">Your contract work for individual clients. Only admins can see this page. These jobs don't count toward Deals.</p>
      <section class="stats"><div class="stat"><span>Open jobs</span><b>${open.length}</b></div><div class="stat"><span>Waiting for payment</span><b>${money(sum(owed))}</b></div><div class="stat"><span>Paid in ${year}</span><b>${money(sum(paid))}</b></div></section>
      <div id="fl-form"></div>${table(open, "No open jobs. Add one with New job.")}${done.length ? `<h3 class="sec-h">Paid</h3>${table(done, "")}` : ""}`;
    const box = document.getElementById("fl-form");
    const show = (j) => {
      box.innerHTML = form(j); const f = box.querySelector("form"); f.elements.client.focus(); f.scrollIntoView({ block: "nearest" });
      f.querySelector("[data-cancel]").onclick = () => { box.innerHTML = ""; };
      const del = f.querySelector("[data-del]");
      if (del) del.onclick = async () => { if (!confirm(`Delete the job for ${j.client}? This can't be undone.`)) return; const { error: e } = await sb.from("freelance_jobs").delete().eq("id", j.id); if (e) return fail(e); toast("Job deleted"); view(ctx); };
      f.onsubmit = async (ev) => {
        ev.preventDefault(); const r = {}; new FormData(f).forEach((v, k) => { r[k] = String(v).trim() || null; });
        if (!r.client) return toast("Enter the client's name", true);
        if (r.amount != null) r.amount = Number(r.amount);
        r.paid_on = r.status === "Paid" ? (j && j.paid_on) || now() : null;
        const b = f.querySelector(".btn"); b.disabled = true;
        const { error: e } = j ? await sb.from("freelance_jobs").update(r).eq("id", j.id) : await sb.from("freelance_jobs").insert(r);
        if (e) { b.disabled = false; return fail(e); }
        toast(j ? "Job saved" : "Job added"); view(ctx);
      };
    };
    document.getElementById("fl-new").onclick = () => show();
    app.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => show(jobs.find((j) => j.id === b.dataset.edit)));
    app.querySelectorAll("[data-status]").forEach((s) => s.onchange = async () => {
      s.disabled = true; const { error: e } = await sb.from("freelance_jobs").update({ status: s.value, paid_on: s.value === "Paid" ? now() : null }).eq("id", s.dataset.status);
      if (e) { s.disabled = false; return fail(e); } toast("Moved to " + s.value); view(ctx);
    });
  }
  return { view };
})();
