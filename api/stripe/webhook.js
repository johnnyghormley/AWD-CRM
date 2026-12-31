// Stripe calls this when someone pays. Setup steps: CRM App - Overview.md → "Stripe payments mark themselves".
// Anything that fails here returns 500, so Stripe sends the same event again later (for up to 3 days).
const { env, send } = require("../_lib");
const { verified, handle } = require("../_stripe");

async function rawBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (chunks.length) return Buffer.concat(chunks).toString("utf8");
  return typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
}

module.exports = async (req, res) => {
  if (req.method === "GET") return send(res, 200, { ready: !!(env("STRIPE_WEBHOOK_SECRET") && env("SUPABASE_SECRET_KEY")) });
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  const body = await rawBody(req);
  if (!verified(req.headers["stripe-signature"], body)) return send(res, 401, { error: "Bad signature" });
  try { send(res, 200, { ok: true, result: await handle(JSON.parse(body)) }); }
  catch (e) { console.error("Stripe webhook", e.message); send(res, 500, { error: "Couldn't save it" }); }
};
