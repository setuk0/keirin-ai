module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ok:false,error:"POST only"});
  const secret = process.env.ORACLE_CRON_SECRET;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!secret || !url || !key) return res.status(503).json({ok:false,error:"取込APIの接続設定が未完了です。"});
  if (req.headers.authorization !== "Bearer " + secret) return res.status(401).json({ok:false,error:"Unauthorized"});
  try {
    const payload = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.races)) {
      return res.status(400).json({ok:false,error:"source と races 配列を含むJSONが必要です。"});
    }
    const response = await fetch(url.replace(/\/$/,"") + "/functions/v1/oracle-import", {
      method:"POST",
      headers:{apikey:key,Authorization:"Bearer "+secret,"Content-Type":"application/json"},
      body:JSON.stringify(payload)
    });
    const result = await response.json();
    return res.status(response.status).json(result);
  } catch (error) {
    console.error("KEIRIN ORACLE import proxy:", error.message);
    return res.status(502).json({ok:false,error:"データ取込処理に接続できませんでした。"});
  }
};
