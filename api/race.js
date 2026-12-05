function jstDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}
function dbConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("DATABASE_NOT_CONFIGURED");
  return {url: url.replace(/\/$/, ""), key};
}
async function dbGet(path) {
  const {url, key} = dbConfig();
  const response = await fetch(url + "/rest/v1/" + path, {
    headers: {apikey: key, Authorization: "Bearer " + key}
  });
  if (!response.ok) throw new Error("DATABASE_QUERY_FAILED_" + response.status);
  return response.json();
}
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const venue = String(req.query?.venue || "");
  const race = Number(req.query?.race || 1);
  if (!/^[a-z0-9-]{2,32}$/.test(venue) || !Number.isInteger(race) || race < 1 || race > 12) {
    return res.status(400).json({ok: false, error: "開催場またはレース番号が不正です。"});
  }
  try {
    const date = jstDate();
    const filter = "select=id,race_key,race_date,venue_id,race_number,grade,title,start_at,status,source_url,keirin_entries(id,car_number,frame_number,race_points,recent_form,season_stats,line_id,line_position,is_withdrawn,keirin_riders(id,name,grade,style,home_prefecture))" +
      "&venue_id=eq." + encodeURIComponent(venue) +
      "&race_date=eq." + date +
      "&race_number=eq." + race +
      "&limit=1";
    const races = await dbGet("keirin_races?" + filter);
    if (!races.length) return res.status(404).json({ok: false, error: "本日のレースデータはまだ登録されていません。"});
    const row = races[0];
    const entries = (row.keirin_entries || []).filter((entry) => !entry.is_withdrawn);
    const lineCounts = {};
    for (const entry of entries) if (entry.line_id) lineCounts[entry.line_id] = (lineCounts[entry.line_id] || 0) + 1;
    const players = entries.map((entry) => ({
      number: entry.car_number,
      name: entry.keirin_riders?.name || "選手名未登録",
      grade: entry.keirin_riders?.grade || "—",
      style: entry.keirin_riders?.style || "—",
      aiScore: null,
      stats: {
        racePoints: entry.race_points,
        winRate: entry.season_stats?.winRate ?? entry.season_stats?.win_rate ?? 0,
        top2Rate: entry.season_stats?.top2Rate ?? entry.season_stats?.top2_rate ?? 0,
        top3Rate: entry.season_stats?.top3Rate ?? entry.season_stats?.top3_rate ?? 0,
        recentFinishes: (Array.isArray(entry.recent_form) ? entry.recent_form : [])
          .map((item) => typeof item === "number" ? item : item ? Number(item.finish ?? item.rank) : NaN)
          .filter(Number.isFinite),
        style: entry.keirin_riders?.style || ""
      },
      lineId: entry.line_id,
      lineSize: entry.line_id ? lineCounts[entry.line_id] : 1,
      linePosition: entry.line_position || 1
    }));
    const lineGroups = {};
    for (const player of players) {
      const key = player.lineId || "単騎-" + player.number;
      (lineGroups[key] ||= []).push(player.number);
    }
    const lineText = Object.values(lineGroups).map((group) => group.join("-")).join(" / ");
    const predictionRows = await dbGet(
      "keirin_predictions?select=id,model_version,generated_at,confidence,explanation,keirin_prediction_tickets(combination,probability,odds,expected_return,rank)" +
      "&race_id=eq." + row.id +
      "&status=in.(published,locked,evaluated)&is_pre_race=eq.true&order=generated_at.desc&limit=1"
    );
    const prediction = predictionRows[0] || null;
    return res.status(200).json({
      ok: true,
      data: {
        raceId: row.id, raceKey: row.race_key, date: row.race_date, venue: row.venue_id,
        raceNumber: row.race_number, grade: row.grade, title: row.title, startAt: row.start_at,
        source: "KEIRIN ORACLE database", sourceUrl: row.source_url, players, lineText,
        prediction: prediction ? {
          modelVersion: prediction.model_version,
          generatedAt: prediction.generated_at,
          confidence: prediction.confidence,
          explanation: prediction.explanation,
          tickets: prediction.keirin_prediction_tickets || []
        } : null
      }
    });
  } catch (error) {
    const missing = error.message === "DATABASE_NOT_CONFIGURED";
    console.error("KEIRIN ORACLE race API:", error.message);
    return res.status(missing ? 503 : 502).json({
      ok: false,
      error: missing ? "競輪専用データベースの接続設定が完了していません。" : "出走表データの取得に失敗しました。"
    });
  }
};
