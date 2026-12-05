const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const number = (value, fallback = 0) =>
  value === null || value === undefined || value === "" ? fallback :
    (Number.isFinite(Number(value)) ? Number(value) : fallback);
const rate = (value) => {
  const raw = number(value, 0);
  return clamp(raw > 1 ? raw / 100 : raw, 0, 1);
};

function softmax(scores) {
  const max = Math.max(...scores);
  const exps = scores.map((score) => Math.exp(score - max));
  const total = exps.reduce((sum, value) => sum + value, 0);
  return exps.map((value) => value / total);
}

function styleFactor(style) {
  const value = String(style || "").replace(/[\s　]/g, "");
  if (/^(捲|捲り|まくり)$/.test(value)) return 0.16;
  if (/^(逃|逃げ|先行)$/.test(value)) return 0.12;
  if (/^(差|差し)$/.test(value)) return 0.10;
  if (/^(追|追込|追い込み)$/.test(value)) return 0.04;
  if (/^両/.test(value)) return 0.08;
  return 0;
}

function scoreRider(entry) {
  const rider = entry.stats || {};
  const points = clamp(number(rider.racePoints, 70), 45, 130);
  const winRate = rate(rider.winRate);
  const top2Rate = rate(rider.top2Rate);
  const top3Rate = rate(rider.top3Rate);
  const recent = Array.isArray(rider.recentFinishes) ? rider.recentFinishes.slice(0, 5) : [];
  const validRecent = recent.map((finish) => number(finish, NaN)).filter(Number.isFinite);
  const recentScore = validRecent.length
    ? validRecent.reduce((sum, finish, index) =>
        sum + (7 - clamp(finish, 1, 9)) * (validRecent.length - index), 0) /
      validRecent.reduce((sum, _, index) => sum + (validRecent.length - index), 0)
    : 0;
  const styleBonus = styleFactor(rider.style);
  const lineSize = clamp(number(entry.lineSize, 1), 1, 9);
  const linePosition = clamp(number(entry.linePosition, 1), 1, 9);
  const lineBonus = lineSize > 1 ? (lineSize - 1) * 0.045 + (linePosition === 2 ? 0.08 : 0) : 0;
  const raw = ((points - 70) / 14) + winRate * 1.4 + top2Rate * 0.7 +
    top3Rate * 0.35 + recentScore * 0.12 + styleBonus + lineBonus;
  return {score: raw, components: {points, winRate, top2Rate, top3Rate, recentScore, styleBonus, lineBonus}};
}

function rankRiders(entries) {
  if (!Array.isArray(entries) || entries.length < 3) {
    throw new Error("有効な出走選手が3名以上必要です");
  }
  const active = entries.filter((entry) => !entry.withdrawn);
  if (active.length < 3) throw new Error("欠場を除いた有効選手が3名未満です");
  const scored = active.map((entry) => ({...entry, ...scoreRider(entry)}));
  const probabilities = softmax(scored.map((entry) => entry.score));
  return scored.map((entry, index) => ({...entry, winProbability: probabilities[index]}))
    .sort((a, b) => b.winProbability - a.winProbability);
}

function trifectaProbabilities(ranked) {
  const output = [];
  const list = [...ranked];
  for (let i = 0; i < list.length; i++) {
    for (let j = 0; j < list.length; j++) {
      if (j === i) continue;
      for (let k = 0; k < list.length; k++) {
        if (k === i || k === j) continue;
        const first = list[i].winProbability;
        const remaining = 1 - first;
        const second = remaining > 0 ? list[j].winProbability / remaining : 0;
        const thirdPool = 1 - first - list[j].winProbability;
        const third = thirdPool > 0 ? list[k].winProbability / thirdPool : 0;
        output.push({
          combination: [list[i].number, list[j].number, list[k].number].join("-"),
          probability: clamp(first * second * third, 0, 1),
          expectedReturn: null
        });
      }
    }
  }
  return output.sort((a, b) => b.probability - a.probability);
}

function predictRace(entries, odds = []) {
  const ranked = rankRiders(entries);
  const oddsMap = new Map(odds.filter((item) => item.betType === "trifecta")
    .map((item) => [String(item.combination).replaceAll("-", ""), number(item.odds)]));
  const tickets = trifectaProbabilities(ranked).map((ticket, index) => {
    const oddsValue = oddsMap.get(ticket.combination.replaceAll("-", ""));
    return {...ticket, odds: oddsValue > 0 ? oddsValue : null,
      expectedReturn: oddsValue > 0 ? ticket.probability * oddsValue : null, rank: index + 1};
  });
  const top = tickets.slice(0, 5);
  const confidence = clamp(ranked[0].winProbability * 0.65 +
    (ranked[0].winProbability - ranked[1].winProbability) * 0.35, 0, 1);
  return {
    modelVersion: "oracle-baseline-0.1.1",
    method: "weighted-rider-score + Plackett-Luce ordering",
    confidence,
    rankedRiders: ranked,
    tickets: top,
    warnings: [
      "これは初期ベースラインであり、実測データによる学習済みモデルではありません。",
      "ライン情報・直近成績・オッズが欠ける場合、予測精度と期待値は限定的です。",
      "オッズが未取得の場合、期待値は算出しません。"
    ]
  };
}

module.exports = {predictRace, rankRiders, trifectaProbabilities, scoreRider};
