const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/analyze");

function response() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("manual analyze returns ranked riders and trifecta tickets", async () => {
  const res = response();
  await handler({method:"POST",body:{entries:[
    {number:1,name:"A",lineId:"L1",linePosition:1,stats:{racePoints:100,winRate:30,top2Rate:55,top3Rate:70,style:"逃"}},
    {number:2,name:"B",lineId:"L1",linePosition:2,stats:{racePoints:95,winRate:20,top2Rate:45,top3Rate:60,style:"追"}},
    {number:3,name:"C",lineId:"L2",linePosition:1,stats:{racePoints:90,winRate:15,top2Rate:35,top3Rate:50,style:"捲"}}
  ],odds:[{combination:"1-2-3",odds:12.5}]}},res);
  assert.equal(res.statusCode,200);
  assert.equal(res.body.ok,true);
  assert.equal(res.body.prediction.rankedRiders.length,3);
  assert.equal(res.body.prediction.tickets[0].combination,"1-2-3");
  assert.equal(res.body.prediction.tickets[0].odds,12.5);
});

test("manual analyze rejects fewer than three riders", async () => {
  const res = response();
  await handler({method:"POST",body:{entries:[]}},res);
  assert.equal(res.statusCode,400);
  assert.equal(res.body.ok,false);
});

test("manual analyze rejects duplicate car numbers", async () => {
  const res = response();
  await handler({method:"POST",body:{entries:[
    {number:1,stats:{racePoints:90}},
    {number:1,stats:{racePoints:80}},
    {number:3,stats:{racePoints:70}}
  ]}},res);
  assert.equal(res.statusCode,400);
  assert.match(res.body.error,/重複/);
});
