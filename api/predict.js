const {predictRace} = require("../lib/engine");

function dbConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("DATABASE_NOT_CONFIGURED");
  return {url: url.replace(/\/$/, ""), key};
}
async function dbRequest(path, options = {}) {
  const {url, key} = dbConfig();
  const response = await fetch(url + "/rest/v1/" + path, {
    ...options,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  if (!response.ok) throw new Error("DATABASE_REQUEST_FAILED_" + response.status + ": " + body.slice(0, 300));
  return body ? JSON.parse(body) : null;
}
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ok: false, error: "POST only"});
  const secret = process.env.ORACLE_CRON_SECRET;
  if (!secret || req.headers.authorization !== "Bearer " + secret) {
    return res.status(401).json({ok: false, error: "Unauthorized"});
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const raceId = String(body.raceId || "");
    if (!/^[0-9a-f-]{36}$/i.test(raceId)) return res.status(400).json({ok: false, error: "raceId is invalid"});
    const races = await dbRequest("keirin_races?select=id,start_at,status,source_url&id=eq." + raceId + "&limit=1");
    const race = races[0];
    if (!race) return res.status(404).json({ok: false, error: "Race not found"});
    if (!race.start_at || new Date(race.start_at).getTime() <= Date.now()) {
      return res.status(409).json({ok: false, error: "発走時刻が未登録または発走後のため、事前予想を保存できません。"});
    }
    const prior = await dbRequest("keirin_predictions?select=id&race_id=eq." + raceId +
      "&model_version=eq.oracle-baseline-0.1.1&is_pre_race=eq.true&limit=1");
    if (prior.length) return res.status(409).json({ok: false, error: "このモデルの事前予想はすでに保存されています。", predictionId: prior[0].id});
    const entries = await dbRequest("keirin_entries?select=car_number,race_points,recent_form,season_stats,line_id,line_position,is_withdrawn,keirin_riders(name,grade,style)&race_id=eq." + raceId);
    const active = entries.filter((entry) => !entry.is_withdrawn);
    const lineCounts = {};
    for (const entry of active) if (entry.line_id) lineCounts[entry.line_id] = (lineCounts[entry.line_id] || 0) + 1;
    const modelEntries = active.map((entry) => ({
      number: entry.car_number,
      withdrawn: entry.is_withdrawn,
      lineSize: entry.line_id ? lineCounts[entry.line_id] : 1,
      linePosition: entry.line_position || 1,
      stats: {
        racePoints: entry.race_points,
        winRate: Number(entry.season_stats?.winRate ?? entry.season_stats?.win_rate ?? 0),
        top2Rate: Number(entry.season_stats?.top2Rate ?? entry.season_stats?.top2_rate ?? 0),
        top3Rate: Number(entry.season_stats?.top3Rate ?? entry.season_stats?.top3_rate ?? 0),
        recentFinishes: (Array.isArray(entry.recent_form) ? entry.recent_form : [])
          .map((item) => typeof item === "number" ? item : Number(item.finish ?? item.rank))
          .filter(Number.isFinite),
        style: entry.keirin_riders?.style || ""
      }
    }));
    const oddsRows = await dbRequest("keirin_odds_snapshots?select=bet_type,combination,odds,captured_at&race_id=eq." + raceId +
      "&bet_type=eq.trifecta&order=captured_at.desc&limit=500");
    const latest = new Map();
    for (const item of oddsRows) if (!latest.has(item.combination)) latest.set(item.combination, item);
    const result = predictRace(modelEntries, [...latest.values()].map((item) => ({
      betType: item.bet_type, combination: item.combination, odds: item.odds
    })));
    const saved = await dbRequest("keirin_predictions", {
      method: "POST",
      headers: {"Prefer": "return=representation"},
      body: JSON.stringify([{
        race_id: raceId,
        model_version: result.modelVersion,
        generated_at: new Date().toISOString(),
        cutoff_at: race.start_at,
        status: "published",
        confidence: result.confidence,
        explanation: {method: result.method, warnings: result.warnings},
        feature_snapshot: {rankedRiders: result.rankedRiders},
        is_pre_race: true
      }])
    });
    const predictionId = saved[0].id;
    await dbRequest("keirin_prediction_tickets", {
      method: "POST",
      headers: {"Prefer": "return=minimal"},
      body: JSON.stringify(result.tickets.map((ticket) => ({
        prediction_id: predictionId,
        bet_type: "trifecta",
        combination: ticket.combination,
        probability: ticket.probability,
        odds: ticket.odds,
        expected_return: ticket.expectedReturn,
        rank: ticket.rank,
        stake_yen: 100
      })))
    });
    return res.status(201).json({ok: true, predictionId, modelVersion: result.modelVersion, confidence: result.confidence, tickets: result.tickets, warnings: result.warnings});
  } catch (error) {
    const missing = error.message === "DATABASE_NOT_CONFIGURED";
    console.error("KEIRIN ORACLE prediction API:", error.message);
    return res.status(missing ? 503 : 502).json({
      ok: false,
      error: missing ? "競輪専用データベースが未接続です。" : "予想の生成・保存に失敗しました。"
    });
  }
};
