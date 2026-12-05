function jstDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ok:false,error:"GET only"});

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    return res.status(503).json({ok:false,error:"競輪データベースの接続設定がありません。"});
  }

  try {
    const base = url.replace(/\/$/, "") + "/rest/v1/";
    const headers = {apikey:key, Authorization:"Bearer " + key};
    const date = jstDate();
    const [raceResponse, venueResponse] = await Promise.all([
      fetch(base + "keirin_races?select=venue_id,race_number,grade,title,start_at,status&race_date=eq." + date + "&order=venue_id.asc,race_number.asc", {headers}),
      fetch(base + "keirin_venues?select=id,name&order=name.asc", {headers})
    ]);
    if (!raceResponse.ok || !venueResponse.ok) {
      throw new Error("DATABASE_QUERY_FAILED_" + (!raceResponse.ok ? raceResponse.status : venueResponse.status));
    }
    const [races, venueRows] = await Promise.all([raceResponse.json(), venueResponse.json()]);
    if (!Array.isArray(races) || !Array.isArray(venueRows)) throw new Error("INVALID_DATABASE_RESPONSE");
    if (!races.length) {
      return res.status(503).json({
        ok:false, disabled:false, date, venues:[],
        error:"本日の競輪レースデータはまだデータベースに登録されていません。",
        dataStatus:"empty"
      });
    }
    const names = new Map(venueRows.map((v) => [v.id, v.name]));
    const ids = [...new Set(races.map((r) => r.venue_id).filter(Boolean))];
    const venues = ids.map((id) => ({slug:id, name:names.get(id) || id}));
    return res.status(200).json({
      ok:true, date, venues, raceCount:races.length,
      races:races.map((r) => ({
        venue:r.venue_id, venueName:names.get(r.venue_id) || r.venue_id,
        raceNumber:r.race_number, grade:r.grade, title:r.title,
        startAt:r.start_at, status:r.status
      })),
      dataStatus:"database"
    });
  } catch (error) {
    console.error("KEIRIN ORACLE today API:", error.message);
    return res.status(502).json({ok:false,error:"開催スケジュールの取得に失敗しました。"});
  }
};
