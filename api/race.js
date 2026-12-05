module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const venue = String(req.query?.venue || "");
  const race = Math.max(1, Math.min(12, Number(req.query?.race || 1)));
  return res.status(503).json({
    ok: false,
    error: "このレースの検証済み出走表データはまだ接続されていません。未確認データから予想を生成しない設定です。",
    venue,
    race,
    dataStatus: "not_connected"
  });
};
