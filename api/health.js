module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return res.status(503).json({
      ok: false,
      database: "not_configured",
      missingEnvironment: [
        ...(!url ? ["SUPABASE_URL"] : []),
        ...(!key ? ["SUPABASE_SERVICE_ROLE_KEY or SUPABASE_PUBLISHABLE_KEY"] : [])
      ],
      message: "競輪専用データベースの接続設定が完了していません。"
    });
  }

  try {
    const response = await fetch(
      url.replace(/\/$/, "") + "/rest/v1/keirin_venues?select=id&limit=1",
      {headers: {apikey: key, Authorization: "Bearer " + key}}
    );
    if (!response.ok) {
      return res.status(503).json({
        ok: false,
        database: "unavailable",
        status: response.status,
        message: "データベースの疎通確認に失敗しました。"
      });
    }
    return res.status(200).json({
      ok: true,
      database: "connected",
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(503).json({
      ok: false,
      database: "unavailable",
      message: "データベースに接続できませんでした。"
    });
  }
};
