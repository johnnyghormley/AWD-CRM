// /api/gcal/status and /api/gcal/connect share one function: Vercel's free plan allows 12 per deploy, and the CRM uses all 12.
// callback.js and sync.js keep their own files, which win over this one.
const routes = { status: require("../_gcal_status"), connect: require("../_gcal_connect") };
module.exports = (req, res) => {
  const name = new URL(req.url, "http://x").pathname.split("/").filter(Boolean).pop();
  if (Object.hasOwn(routes, name)) return routes[name](req, res);
  res.statusCode = 404; res.end("Not found");
};
