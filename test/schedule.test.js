const test = require("node:test");
const assert = require("node:assert/strict");
const {parseToday} = require("../api/today");

test("parses date and only today's venue list in source order", () => {
  const html = `
    <h2>本日 2026年12月5日 開催一覧</h2>
    <nav>競輪場 昨日の開催 本日の開催 明日の開催</nav>
    <ul><li>玉野Ｆ１</li><li>前橋Ｆ２</li><li>和歌山Ｆ１</li></ul>
    <h2>明日 2026年12月6日 開催一覧</h2>
    <li>岐阜Ｆ２</li>
  `;
  const result = parseToday(html);
  assert.equal(result.date, "2026-12-05");
  assert.deepEqual(result.venues.map(v => v.name), ["玉野", "前橋", "和歌山"]);
});
test("fails closed when upstream layout changes", () => {
  assert.throws(() => parseToday("<html><body>maintenance</body></html>"), /today marker/);
});
