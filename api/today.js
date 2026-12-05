module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(503).json({
    ok: false,
    disabled: true,
    error: "開催情報の自動転載はデータ利用許諾を確認できるまで停止しています。開催場・出走表は利用許諾のあるデータまたは手入力で指定してください。",
    fetchedAt: new Date().toISOString()
  });
};
