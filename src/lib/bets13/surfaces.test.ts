// bets13: the earnings-beat record says "not grading: source refused since …" on every surface, from the refused list's
// own date, and asks nothing; the coverage-spike and maker records name their graders.
//   node --experimental-strip-types --test src/lib/bets13/surfaces.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KIND_LINKS, whyOf, type KindRow } from "../call-scorecard.ts";
import { earningsHeldNote, loadEarningsOutlook } from "../earnings-outlook.server.ts";
import { gatedHost } from "../ingest/refused-hosts.ts";

const now = Date.parse("2026-12-22T19:00:00Z");
const row = (kind: string): KindRow => ({ kind, written: 13, closed: 0, scored: 0, hits: 0, waiting: 13, overdue: 1, oldestOverdue: "2026-12-12T00:00:00.000Z", nextDue: null, lastWritten: "2026-12-08T19:11:47.000Z", lastGraded: null }) as KindRow;

test("the Track record line: since the refused list's date, not the pause row's re-write date", () => {
  const since = gatedHost("api.nasdaq.com")?.since;
  assert.equal(since, "2026-12-08");
  const why = whyOf(row("earnings-beat"), "not grading", [{ key: "analyst-insider-refusal", source: "Nasdaq analyst forecasts", at: "2026-12-21T19:50:44.560Z" }], [], 340, now) as string;
  assert.match(why, /Not grading: source refused since 2026-12-08 \(api\.nasdaq\.com\)/);
  assert.match(why, /never switches to another host/);
  assert.doesNotMatch(why, /2026-12-21/);
  assert.doesNotMatch(why, /does not say why/);
});

test("the coverage-spike record names its grader", () => {
  assert.match(KIND_LINKS["coverage-spike-day"].note as string, /bets13-coverage-grade/);
  const why = whyOf(row("coverage-spike-day"), "not grading", [], [], 340, now) as string;
  assert.match(why, /past due/);
});

test("the stock page's earnings card and the grader: nothing asked, the same line", async () => {
  const realFetch = globalThis.fetch;
  let asked = 0;
  // The gate is checked only for the real fetch; count any call that slips through.
  globalThis.fetch = (async () => {
    asked += 1;
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  try {
    const o = await loadEarningsOutlook("AAPL", new Date(now), globalThis.fetch, null);
    assert.equal(asked, 0);
    assert.equal(o.status, "paused");
    assert.match(o.note as string, /^Not grading: source refused since 2026-12-08/);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.match(earningsHeldNote("2026-12-08", { graded: 0, open: 13 }), /13 stored chances wait to be graded, 0 graded/);
  const src = readFileSync(new URL("../earnings-outlook.server.ts", import.meta.url), "utf8");
  assert.match(src, /grade earnings beat stopped: not grading: source refused since/);
});
