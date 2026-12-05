const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("dashboard inline JavaScript parses without syntax errors", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
  assert.ok(scripts.length > 0, "inline application script exists");
  for (const source of scripts) new vm.Script(source, {filename: "index.html:inline-script"});
});
