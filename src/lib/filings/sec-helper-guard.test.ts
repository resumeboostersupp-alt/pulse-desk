// filings (2026-12-14, api-audit OD6): every data.sec.gov / www.sec.gov request in market.functions.ts goes through the
// site's one SEC helper (secRequest), so no request leaves without the declared contact, while the shared pause is
// on, or without a refusal being written down. A source-level guard: it reads the file's code with comments removed.
//
//   node --experimental-strip-types --test src/lib/filings/sec-helper-guard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const code = readFileSync(new URL("../market.functions.ts", import.meta.url), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .map((l) => l.replace(/(^|[^:"'`])\/\/.*$/, "$1"))
  .join("\n");

test("market.functions.ts never fetches an SEC host directly", () => {
  for (const m of code.matchAll(/fetch\(\s*[`"']https:\/\/(?:data|www|efts)\.sec\.gov/g)) assert.fail(`direct SEC fetch at offset ${m.index}`);
});

test("loadGrowth asks the SEC only through secRequest, after the pause check, and records a refusal", () => {
  const at = code.indexOf("export const loadGrowth");
  assert.ok(at >= 0);
  const body = code.slice(at, at + 4000);
  assert.match(body, /secRequest\(`https:\/\/data\.sec\.gov\/api\/xbrl\/companyfacts\//);
  assert.match(body, /secPausedAt\(/);
  assert.match(body, /noteSecRefusal\(/);
  assert.ok(body.indexOf("secPausedAt(") < body.indexOf("secRequest(`"), "the pause is read before any request");
  assert.doesNotMatch(body, /example\.com/);
});
