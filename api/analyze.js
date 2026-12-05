const {predictRace} = require("../lib/engine");

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ok:false,error:"POST only"});
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    if (!Array.isArray(body.entries) || body.entries.length < 3 || body.entries.length > 9) {
      return res.status(400).json({ok:false,error:"entriesには3〜9名の選手データが必要です。"});
    }
    const seen = new Set();
    const entries = body.entries.map((raw) => {
      const number = Number(raw.number ?? raw.car_number);
      if (!Number.isInteger(number) || number < 1 || number > 9 || seen.has(number)) {
        throw new Error("車番は重複のない1〜9の整数で指定してください。");
      }
      seen.add(number);
      const stats = raw.stats || raw;
      const racePoints = Number(stats.racePoints ?? stats.race_points);
      if (!Number.isFinite(racePoints) || racePoints < 0 || racePoints > 150) {
        throw new Error("全選手の競走得点を0〜150の数値で入力してください。");
      }
      const lineId = raw.lineId == null ? (raw.line_id == null ? null : String(raw.line_id)) : String(raw.lineId);
      const lineSize = lineId ? body.entries.filter((e) => String(e.lineId ?? e.line_id ?? "") === lineId).length : 1;
      return {
        number,
        name: String(raw.name || raw.rider?.name || ("車番" + number)).slice(0, 40),
        grade: String(raw.grade || raw.rider?.grade || "").slice(0, 12),
        style: String(stats.style || raw.style || raw.rider?.style || "").slice(0, 12),
        lineId,
        lineSize: Number(raw.lineSize ?? raw.line_size ?? lineSize),
        linePosition: Number(raw.linePosition ?? raw.line_position ?? 1),
        stats: {
          racePoints,
          winRate: stats.winRate ?? stats.win_rate ?? 0,
          top2Rate: stats.top2Rate ?? stats.top2_rate ?? 0,
          top3Rate: stats.top3Rate ?? stats.top3_rate ?? 0,
          recentFinishes: Array.isArray(stats.recentFinishes) ? stats.recentFinishes.slice(0, 5) :
            (Array.isArray(stats.recent_finishes) ? stats.recent_finishes.slice(0, 5) : []),
          style: String(stats.style || raw.style || raw.rider?.style || "")
        },
        withdrawn: Boolean(raw.withdrawn || raw.is_withdrawn)
      };
    });
    const odds = Array.isArray(body.odds) ? body.odds.slice(0, 300).map((o) => ({
      betType: "trifecta",
      combination: String(o.combination || "").replace(/[^1-9]/g, "").slice(0, 3),
      odds: Number(o.odds)
    })).filter((o) => o.combination.length === 3 && Number.isFinite(o.odds) && o.odds > 0) : [];
    const prediction = predictRace(entries, odds);
    return res.status(200).json({ok:true, prediction});
  } catch (error) {
    return res.status(400).json({ok:false,error:error.message || "入力データを確認してください。"});
  }
};
