const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/today");

test("schedule endpoint fails closed while data reuse permission is unavailable", async () => {
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
  await handler({method:"GET"},res);
  assert.equal(res.statusCode,503);
  assert.equal(res.body.ok,false);
  assert.equal(res.body.disabled,true);
  assert.match(res.body.error,/利用許諾/);
});
