const test = require("node:test");
const assert = require("node:assert/strict");
const {predictRace, rankRiders, trifectaProbabilities} = require("../lib/engine");

const entries = [
  {number: 1, lineSize: 3, linePosition: 1, stats: {racePoints: 95, winRate: .32, top2Rate: .55, top3Rate: .72, recentFinishes: [1,2,1,3,2], style: "逃"}},
  {number: 2, lineSize: 3, linePosition: 2, stats: {racePoints: 91, winRate: .2, top2Rate: .5, top3Rate: .7, recentFinishes: [2,2,3,1,4], style: "差"}},
  {number: 3, lineSize: 3, linePosition: 3, stats: {racePoints: 84, winRate: .1, top2Rate: .3, top3Rate: .5, recentFinishes: [3,4,2,5,3], style: "追"}},
  {number: 4, lineSize: 2, linePosition: 1, stats: {racePoints: 88, winRate: .25, top2Rate: .4, top3Rate: .6, recentFinishes: [1,3,2,2,4], style: "捲"}},
  {number: 5, lineSize: 2, linePosition: 2, stats: {racePoints: 80, winRate: .08, top2Rate: .2, top3Rate: .4, recentFinishes: [5,4,3,6,2], style: "追"}},
  {number: 6, lineSize: 1, linePosition: 1, stats: {racePoints: 75, winRate: .04, top2Rate: .15, top3Rate: .3, recentFinishes: [6,5,4,7,5], style: "逃"}},
  {number: 7, lineSize: 1, linePosition: 1, stats: {racePoints: 72, winRate: .03, top2Rate: .1, top3Rate: .2, recentFinishes: [7,6,5,6,8], style: "追"}}
];

test("rank probabilities sum to one", () => {
  const ranked = rankRiders(entries);
  const total = ranked.reduce((sum, rider) => sum + rider.winProbability, 0);
  assert.ok(Math.abs(total - 1) < 1e-10);
});
test("trifecta combinations are unique and exclude same rider", () => {
  const tickets = trifectaProbabilities(rankRiders(entries));
  assert.equal(tickets.length, 7 * 6 * 5);
  assert.equal(new Set(tickets.map(x => x.combination)).size, tickets.length);
  assert.ok(tickets.every(x => new Set(x.combination.split("-")).size === 3));
});
test("prediction is deterministic and expected return requires odds", () => {
  const result = predictRace(entries);
  assert.equal(result.modelVersion, "oracle-baseline-0.1.0");
  assert.equal(result.tickets.length, 5);
  assert.ok(result.tickets.every(x => x.expectedReturn === null));
  assert.equal(predictRace(entries).tickets[0].combination, result.tickets[0].combination);
});
test("percentage stats are normalized and missing stats use neutral fallbacks", () => {
  const pct = rankRiders(entries.map((entry, index) => ({
    ...entry,
    stats: {...entry.stats, winRate: index === 0 ? 32 : 8, top2Rate: 40, top3Rate: 60}
  })));
  assert.ok(pct.every(r => r.components.winRate >= 0 && r.components.winRate <= 1));
  assert.ok(pct[0].components.winRate > pct[pct.length - 1].components.winRate);
  const missing = rankRiders(entries.map(entry => ({number: entry.number, stats: {racePoints: null}})));
  assert.ok(missing.every(r => Number.isFinite(r.score)));
});
test("invalid field size is rejected", () => {
  assert.throws(() => rankRiders(entries.slice(0, 2)), /3名以上/);
});
