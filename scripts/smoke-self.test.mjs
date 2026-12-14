// The live check must not judge its own report line (12-14: every run after a red one stayed red on its own quotes).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the page text the live check judges leaves out the Last live check line", () => {
  const src = readFileSync(new URL("./smoke.mjs", import.meta.url), "utf8");
  assert.match(src, /querySelector\("#live-check"\)/);
  assert.match(readFileSync(new URL("../src/components/live-check-line.tsx", import.meta.url), "utf8"), /id="live-check"/);
});

test("a 503 from /api/health is the health alert's to report, not a failed page request; other 503s still fail", async () => {
  const { judgeLoad } = await import("./smoke-lib.mjs");
  const rec = { target: "today", viewport: "wide", status: 200, textLength: 5000, text: "", failedRequests: [
    { status: 503, url: "https://example.test/api/health" },
    { status: 503, url: "https://example.test/api/health?detail=1" },
    { status: 503, url: "https://example.test/api/snapshot" },
  ] };
  const { hard } = judgeLoad(rec);
  assert.deepEqual(hard.map((h) => h.text), ["HTTP 503 https://example.test/api/snapshot"]);
});
