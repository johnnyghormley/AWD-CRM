// /api/stripe/webhook and /api/stripe/assign share one function: Vercel's free plan allows 12 per deploy, and the CRM uses all 12.
const routes = { webhook: require("../_stripe_webhook"), assign: require("../_stripe_assign") };
module.exports = (req, res) => {
  const name = new URL(req.url, "http://x").pathname.split("/").filter(Boolean).pop();
  if (Object.hasOwn(routes, name)) return routes[name](req, res);
  res.statusCode = 404; res.end("Not found");
};
