// Deals → "Stripe needs a look": Johnathon picks the contact for a payment that couldn't be matched. Admins only.
const { send, requireAdmin, readJson } = require("../_lib");
const { assign } = require("../_stripe");

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  if (!(await requireAdmin(req, res))) return;
  try {
    const { id, lead_id } = await readJson(req);
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(lead_id || "")) return send(res, 400, { error: "Pick a contact first." });
    send(res, 200, { ok: true, count: await assign(id, lead_id) });
  } catch (e) { send(res, 500, { error: e.message }); }
};
