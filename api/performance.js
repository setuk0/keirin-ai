function config() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("DATABASE_NOT_CONFIGURED");
  return {url: url.replace(/\/$/, ""), key};
}
async function dbGet(path) {
  const {url, key} = config();
  const response = await fetch(url + "/rest/v1/" + path, {
    headers: {apikey: key, Authorization: "Bearer " + key, Prefer: "count=exact"},
  });
  if (!response.ok) throw new Error("DB_" + response.status);
  return response.json();
}
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  try {
    const rows = await dbGet("keirin_evaluations?select=hit,stake_yen,payout_yen,return_rate,evaluated_at,keirin_races(venue_id)&order=evaluated_at.desc&limit=10000");
    const total = rows.length;
    const hits = rows.filter((row) => row.hit).length;
    const stake = rows.reduce((sum, row) => sum + Number(row.stake_yen || 0), 0);
    const payout = rows.reduce((sum, row) => sum + Number(row.payout_yen || 0), 0);
    const venues = new Map();
    for (const row of rows) {
      const name = row.keirin_races?.venue_id || "unknown";
      const item = venues.get(name) || {venue: name, races: 0, hits: 0, stakeYen: 0, payoutYen: 0};
      item.races += 1;
      item.hits += row.hit ? 1 : 0;
      item.stakeYen += Number(row.stake_yen || 0);
      item.payoutYen += Number(row.payout_yen || 0);
      venues.set(name, item);
    }
    return res.status(200).json({
      ok: true,
      sampleCount: total,
      hitCount: hits,
      hitRate: total ? hits / total : null,
      stakeYen: stake,
      payoutYen: payout,
      profitYen: payout - stake,
      returnRate: stake ? payout / stake : null,
      venueBreakdown: [...venues.values()].map((item) => ({
        ...item, hitRate: item.races ? item.hits / item.races : null,
        returnRate: item.stakeYen ? item.payoutYen / item.stakeYen : null
      })).sort((a, b) => b.returnRate - a.returnRate),
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    const missing = error.message === "DATABASE_NOT_CONFIGURED";
    return res.status(missing ? 503 : 502).json({
      ok: false,
      error: missing ? "競輪専用データベースが未接続です。" : "成績データを取得できませんでした。"
    });
  }
};
