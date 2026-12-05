function config() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("DATABASE_NOT_CONFIGURED");
  return {url: url.replace(/\/$/, ""), key};
}
async function db(path, options = {}) {
  const {url, key} = config();
  const response = await fetch(url + "/rest/v1/" + path, {
    ...options,
    headers: {apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(options.headers || {})}
  });
  const body = await response.text();
  if (!response.ok) throw new Error("DB_" + response.status + "_" + body.slice(0, 200));
  return body ? JSON.parse(body) : null;
}
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ok: false, error: "POST only"});
  const secret = process.env.ORACLE_CRON_SECRET;
  if (!secret || req.headers.authorization !== "Bearer " + secret) return res.status(401).json({ok: false, error: "Unauthorized"});
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const raceId = String(body.raceId || "");
    if (!/^[0-9a-f-]{36}$/i.test(raceId)) return res.status(400).json({ok: false, error: "raceId is invalid"});
    const results = await db("keirin_results?select=race_id,confirmed_at,first_place,second_place,third_place,status&race_id=eq." + raceId + "&limit=1");
    const result = results[0];
    if (!result || result.status !== "confirmed" || !result.first_place || !result.second_place || !result.third_place) {
      return res.status(409).json({ok: false, error: "確定着順がまだ登録されていません。"});
    }
    const predictions = await db("keirin_predictions?select=id,generated_at,cutoff_at,status&race_id=eq." + raceId +
      "&is_pre_race=eq.true&status=in.(published,locked)&order=generated_at.asc");
    const evaluated = [];
    for (const prediction of predictions) {
      if (new Date(prediction.generated_at).getTime() >= new Date(result.confirmed_at).getTime()) continue;
      if (prediction.cutoff_at && new Date(prediction.generated_at).getTime() >= new Date(prediction.cutoff_at).getTime()) continue;
      const existing = await db("keirin_evaluations?select=id&prediction_id=eq." + prediction.id + "&limit=1");
      if (existing.length) continue;
      const tickets = await db("keirin_prediction_tickets?select=combination,rank,stake_yen&prediction_id=eq." + prediction.id);
      if (!tickets.length) continue;
      const winning = [result.first_place, result.second_place, result.third_place].join("-");
      const hitTicket = tickets.find((ticket) => ticket.combination === winning);
      const stake = tickets.reduce((sum, ticket) => sum + Number(ticket.stake_yen ?? 100), 0);
      const payouts = hitTicket ? await db("keirin_payouts?select=payout_yen&race_id=eq." + raceId +
        "&bet_type=eq.trifecta&combination=eq." + encodeURIComponent(winning) + "&limit=1") : [];
      if (hitTicket && !payouts.length) continue;
      const payout = payouts.length ? Number(payouts[0].payout_yen) : 0;
      const hit = Boolean(hitTicket);
      await db("keirin_evaluations", {
        method: "POST",
        headers: {"Prefer": "return=minimal"},
        body: JSON.stringify([{
          prediction_id: prediction.id,
          race_id: raceId,
          evaluated_at: new Date().toISOString(),
          hit,
          hit_rank: hitTicket?.rank ?? null,
          stake_yen: stake,
          payout_yen: payout,
          return_rate: stake > 0 ? payout / stake : null,
          details: {winningCombination: winning, ticketCount: tickets.length, resultConfirmedAt: result.confirmed_at}
        }])
      });
      await db("keirin_predictions?id=eq." + prediction.id, {
        method: "PATCH",
        headers: {"Prefer": "return=minimal"},
        body: JSON.stringify({status: "evaluated"})
      });
      evaluated.push({predictionId: prediction.id, hit, stakeYen: stake, payoutYen: payout});
    }
    return res.status(200).json({ok: true, raceId, evaluatedCount: evaluated.length, evaluated});
  } catch (error) {
    const missing = error.message === "DATABASE_NOT_CONFIGURED";
    console.error("KEIRIN ORACLE evaluation API:", error.message);
    return res.status(missing ? 503 : 502).json({ok: false, error: missing ? "競輪専用データベースが未接続です。" : "結果照合に失敗しました。"});
  }
};
