import { test } from "node:test";
import assert from "node:assert/strict";
import { fileUrl, lastWeekdays, newYorkDate, parseShortFile, summarise } from "./finra-short.ts";

// Trimmed from cdn.finra.org/equity/regsho/daily/CNMSshvol20261130.txt (the file ends with a bare record count).
const FILE = `Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market
20261130|A|258942.522010|22|436298.899075|B,Q,N
20261130|AAPL|8220683.096500|41897|14056599.129408|B,Q,N
20261130|SPY|7555215.572484|2553|17673880.745771|B,Q,N
20261130|ZERO|5|0|0|Q
12376
`;

test("parseShortFile: symbols to short and total; header, count line and zero-volume rows skipped", () => {
  const m = parseShortFile(FILE);
  assert.equal(m.size, 3);
  assert.deepEqual(m.get("SPY"), { short: 7555215.572484, total: 17673880.745771 });
  assert.equal(m.has("ZERO"), false);
  assert.equal(m.has("SYMBOL"), false);
});

test("parseShortFile: the filter keeps only wanted symbols; a near-miss symbol must NOT match", () => {
  const m = parseShortFile(FILE, new Set(["AAPL", "AAP"]));
  assert.deepEqual([...m.keys()], ["AAPL"]);
  assert.equal(parseShortFile("<html>Access denied</html>").size, 0);
});

test("lastWeekdays: skips today and weekends, newest first", () => {
  // Tuesday 2026-12-01 at noon New York time.
  const now = Date.UTC(2026, 11, 1, 17);
  assert.deepEqual(lastWeekdays(5, now), ["20261130", "20261127", "20261126", "20261125", "20261124"]);
  // Just after midnight UTC on Dec 2 is still Dec 1 in New York.
  assert.equal(newYorkDate(Date.UTC(2026, 11, 2, 2)), "20261201");
  assert.deepEqual(lastWeekdays(0, now), []);
  assert.equal(fileUrl("20261130"), "https://cdn.finra.org/equity/regsho/daily/CNMSshvol20261130.txt");
});

test("summarise: volume-weighted average, newest first, missing symbol said plainly", () => {
  const days = [
    { date: "2026-11-30", rows: new Map([["SPY", { short: 40, total: 100 }]]) },
    { date: "2026-11-27", rows: new Map([["SPY", { short: 60, total: 100 }]]) },
  ];
  const [spy, nope] = summarise(["spy", "NOPE"], days);
  assert.equal(spy.symbol, "SPY");
  assert.equal(spy.average, 0.5);
  assert.deepEqual(spy.daily.map((d) => d.shortShare), [0.4, 0.6]);
  assert.match(spy.sentence, /last 2 sessions, 50% of SPY's off-exchange volume .*\(latest session 40%\)/);
  assert.equal(nope.average, null);
  assert.match(nope.sentence, /was not in FINRA's/);
});

test("shortVolume: holdings read the same day's file once between them (apiaudit 2026-12-08)", async () => {
  const { shortVolume, resetShortFiles } = await import("./finra-short.ts");
  resetShortFiles();
  const original = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    if (url.includes("20261204")) return new Response(null, { status: 403 });
    return new Response("Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market\n20261207|AAA|10|0|100|B,Q,N\n20261207|BBB|30|0|60|B,Q,N\n2\n", { status: 200 });
  }) as typeof fetch;
  try {
    const now = Date.UTC(2026, 11, 8, 15);
    const a = await shortVolume(["AAA"], 3, now);
    const first = asked.length;
    const b = await shortVolume(["BBB"], 3, now + 60_000);
    assert.ok(a && b);
    assert.equal(a.symbols[0].symbol, "AAA");
    assert.equal(b.symbols[0].symbol, "BBB");
    assert.ok(first >= 2);
    assert.equal(asked.length, first, "the second holding made no request: kept files and the kept miss answered it");
  } finally {
    globalThis.fetch = original;
    resetShortFiles();
  }
});
