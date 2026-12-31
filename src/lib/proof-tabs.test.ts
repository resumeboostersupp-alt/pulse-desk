import { test } from "node:test";
import assert from "node:assert/strict";
import { changelogDays, countdownWords, econGlance, econLeadSentence, fundsLeadSentence, holdingsAgainstRule, ledgerCounts, ledgerSentence, macroLead, matchBoard, mergeOecd, moversSince, mostNamed, parsePrice, wouldFlip, type GlanceEvent } from "./proof-tabs.ts";
import { fakeFetch, fixtureText, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadOecdMacro } from "./global-macro.server.ts";

const NOW = Date.parse("2026-12-07T22:00:00Z");
const HOUR = 3600_000;

test("countdown words: minutes, hours, days, out, and a dash when there is no time", () => {
  assert.equal(countdownWords(new Date(NOW + 44 * 60_000).toISOString(), NOW), "in 44 min");
  assert.equal(countdownWords(new Date(NOW + 44 * HOUR).toISOString(), NOW), "in 44 h");
  assert.equal(countdownWords(new Date(NOW + 72 * HOUR).toISOString(), NOW), "in 3 days");
  assert.equal(countdownWords(new Date(NOW - 1000).toISOString(), NOW), "out");
  assert.equal(countdownWords(null, NOW), "–");
});

const ev = (id: string, hoursAhead: number | null, extra: Partial<GlanceEvent> = {}): GlanceEvent => ({
  id,
  title: `Release ${id}`,
  when: hoursAhead == null ? null : new Date(NOW + hoursAhead * HOUR).toISOString(),
  volume: 1000,
  readAt: new Date(NOW).toISOString(),
  crowdPick: { kind: "middle", value: 2.84 },
  ourPick: { basis: "crowd", kind: "middle", value: null, label: null, source: null, agrees: true, partial: false },
  ...extra,
});

test("economy glance: soonest first, past releases dropped, no-time last; only a source's own pick is shown as the source's", () => {
  const rows = econGlance(
    [
      ev("later", 72),
      ev("gone", -2),
      ev("notime", null),
      ev("fed", 44, { crowdPick: { kind: "favorite", label: "Hike 25bps", chance: 0.98 }, ourPick: { basis: "source", kind: "favorite", value: null, label: "Hike 25bps", source: "Fed funds futures", agrees: true, partial: false } }),
      ev("partial", 60, { ourPick: { basis: "source", kind: "middle", value: 2.9, label: null, source: "Cleveland Fed", agrees: true, partial: true } }),
    ],
    NOW,
  );
  assert.deepEqual(rows.map((r) => r.id), ["fed", "partial", "later", "notime"]);
  assert.equal(rows[0].crowd, "Hike 25bps (98%)");
  assert.equal(rows[0].source, "Hike 25bps");
  assert.equal(rows[0].sourceName, "Fed funds futures");
  assert.equal(rows[1].source, null, "a source that speaks on too few lines is not shown as having its own pick");
  assert.equal(rows[2].crowd, "2.84 (even money)");
  const s = econLeadSentence(rows);
  assert.match(s, /^Next out: Release fed, in 44 h\. The crowd's pick: Hike 25bps \(98%\)\. The outside source \(Fed funds futures\) agrees: Hike 25bps\. Then Release partial \(in 3 days\) and Release later \(in 3 days\)\.$/);
  assert.equal(econLeadSentence([]), "No economic release with a listed market is coming up right now.");
});

test("OECD tables: an empty table keeps the last good rows; incomplete while any is empty; nothing at all is null", () => {
  const prev = { cli: [1, 2], unemployment: [3], cpi: [4] };
  assert.deepEqual(mergeOecd(prev, { cli: [9], unemployment: [], cpi: [] }), { cli: [9], unemployment: [3], cpi: [4], incomplete: false });
  assert.deepEqual(mergeOecd(null, { cli: [9], unemployment: [], cpi: [] }), { cli: [9], unemployment: [], cpi: [], incomplete: true });
  assert.equal(mergeOecd(null, null), null);
});

test("OECD loader: a table that fails is asked once more; a second failure keeps the last good table and re-reads in two hours", async () => {
  const sql = await memory();
  const CLI = fixtureText("oecd-cli.csv");
  const UNE = fixtureText("oecd-une.csv");
  const CPI = fixtureText("oecd-cpi.csv");
  let uneFails = 0;
  const ff = fakeFetch([
    [/DF_CLI/, CLI],
    [/DF_IALFS_UNE_M/, () => (uneFails-- > 0 ? status(503)() : new Response(UNE, { status: 200 }))],
    [/DF_PRICES_ALL/, CPI],
  ]);
  uneFails = 1;
  const a = await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 4, "the failed table was asked once more, one request at a time");
  assert.equal(a.data!.unemployment.length, 9);
  // A day later the unemployment table fails twice: the last good rows stay, and the feed is read again within hours.
  uneFails = 2;
  const b = await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW + 25 * HOUR });
  assert.equal(ff.calls.length, 8);
  assert.equal(b.data!.unemployment.length, 9, "the last good table is kept");
  assert.equal(b.data!.cli.length, 10);
  // A store with an empty table (as the live page had) is read again after two hours, not a day.
  await (sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)`update kv set value = jsonb_set(value, '{data,cpi}', '[]'::jsonb) where key = 'feed:oecd-macro'`;
  await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW + 26 * HOUR });
  assert.equal(ff.calls.length, 8, "an hour later: still kept");
  const c = await loadOecdMacro({ sql, fetch: ff.fetch, now: NOW + 27.5 * HOUR });
  assert.equal(ff.calls.length, 11, "two and a half hours later: read again because a table was empty");
  assert.equal(c.data!.cpi.length > 0, true);
  // Every table failing is a failed read: the kept figures stay with a note, not a new time.
  const ff2 = fakeFetch([[/sdmx/, status(503)]]);
  const d = await loadOecdMacro({ sql, fetch: ff2.fetch, now: NOW + 60 * HOUR });
  assert.match(d.note!, /could not be read just now; the figures below are the last ones read/);
  assert.equal(d.readAt, new Date(NOW + 27.5 * HOUR).toISOString());
});

test("macro lead: no edge names the states on now and says none is a call; a passed pair says whether it is on", () => {
  const readings = [
    { name: "Dollar", date: "2026-12-03", states: [{ id: "usd200", label: "Dollar above its 200-session average", on: true }] },
    { name: "VIX", date: "2026-12-04", states: [{ id: "vix25", label: "VIX at 25 or more", on: false }] },
  ];
  const a = macroLead({ readings, kept: 0, keptStates: [], states: 13 });
  assert.equal(a.trust, "no edge");
  assert.equal(a.asOf, "2026-12-04");
  assert.equal(a.sentence, "1 of 13 written-down states is on now (dollar above its 200-session average). None of them moved markets the same way in both halves of history, so none is a call on any market.");
  const b = macroLead({ readings, kept: 2, keptStates: ["vix25"], states: 13 });
  assert.equal(b.trust, "passed");
  assert.match(b.sentence, /2 state-market pairs held in both halves of history; none of the states on now is among them/);
  assert.equal(macroLead({ readings: null, kept: 0, keptStates: [], states: 13 }).sentence, "The latest readings are loading.");
});

test("register counts and sentence", () => {
  const c = ledgerCounts([{ verdict: "passed" }, { verdict: "did not pass" }, { verdict: "did not pass" }, { verdict: "running" }, { verdict: "passed in part" }, { verdict: "void" }, { verdict: "too few to tell" }]);
  assert.deepEqual(c, { total: 7, passed: 1, part: 1, failed: 2, tooFew: 1, open: 1, other: 1 });
  assert.equal(ledgerSentence(c), "Of 7 tests written down before their data was read, 1 passed, 1 passed in part, 2 did not pass, 1 had too few cases to tell, 1 is still collecting or not yet run and 1 is void, withdrawn, closed or a plain record.");
  assert.equal(ledgerSentence(ledgerCounts([{ verdict: "did not pass" }])), "Of 1 tests written down before their data was read, 0 passed and 1 did not pass.");
  assert.equal(ledgerSentence(ledgerCounts([])), "No registered test could be read.");
});

const funds = [
  { symbol: "SPY", price: 721.14, up: true, exit: 735.7, line: 730.2 },
  { symbol: "VNQ", price: 96.25, up: true, exit: 93.77, line: 93.7 },
  { symbol: "IWM", price: 271.44, up: false, exit: 280.71, line: 278.6 },
  { symbol: "GLD", price: 400, up: false, exit: 387.58, line: 397 },
];

test("fund rule: would-flip at the last close, the lead sentence, and an account out of step with the reading", () => {
  assert.deepEqual(wouldFlip(funds).map((f) => `${f.symbol}:${f.to}`), ["SPY:out", "GLD:in"]);
  assert.equal(
    fundsLeadSentence(funds, 0.5, "2026-12-31"),
    "The tested uptrend rule holds 2 of 4 funds (SPY, VNQ), 50% in cash. If the month ended at the last close, SPY would go out, GLD would come in; the reading changes only at the 2026-12-31 check.",
  );
  assert.match(fundsLeadSentence(funds.slice(1, 3), null, null), /No fund is on the other side of its line/);
  assert.deepEqual(holdingsAgainstRule(["VNQ", "IWM", "SPY", "XYZ"], funds), { extra: ["IWM"], missing: [] });
  assert.deepEqual(holdingsAgainstRule(["VNQ"], funds), { extra: [], missing: ["SPY"] });
});

test("movers since a close: best and worst, unpriced rows left out", () => {
  const m = moversSince(
    [
      { symbol: "A", close: 10 },
      { symbol: "B", close: 10 },
      { symbol: "C", close: 10 },
      { symbol: "D", close: null },
      { symbol: "E", close: 10 },
    ],
    (s) => ({ A: 12, B: 9, C: 10.5, D: 5, E: null })[s] ?? null,
    2,
  );
  assert.deepEqual(m.best.map((x) => x.symbol), ["A", "C"]);
  assert.deepEqual(m.worst.map((x) => x.symbol), ["B"]);
  assert.equal(m.priced, 3);
});

test("news: most named over the last day counts high-confidence tickers and coins once per story, two or more", () => {
  const at = (h: number) => new Date(NOW - h * HOUR).toISOString();
  const items = [
    { at: at(1), tags: [{ symbol: "NVDA", confidence: "high" }, { symbol: "NVDA", confidence: "high" }], coins: [] },
    { at: at(2), tags: [{ symbol: "NVDA", confidence: "high" }, { symbol: "AMD", confidence: "medium" }], coins: ["BTC"] },
    { at: at(3), tags: [{ symbol: "AMD", confidence: "medium" }], coins: ["BTC"] },
    { at: at(30), tags: [{ symbol: "TSLA", confidence: "high" }], coins: [] },
    { at: at(31), tags: [{ symbol: "TSLA", confidence: "high" }], coins: [] },
  ];
  const r = mostNamed(items, NOW, 24, 5);
  assert.deepEqual(r.rows, [{ symbol: "BTC", count: 2 }, { symbol: "NVDA", count: 2 }]);
  assert.equal(r.items, 3);
});

test("holdings: board search ranks the exact symbol first; a typed price reads plain or with $ and commas", () => {
  const board = [
    { id: "AAPL", symbol: "AAPL", name: "Apple Inc.", kind: "equity", price: 190 },
    { id: "AAP", symbol: "AAP", name: "Advance Auto Parts", kind: "equity", price: 50 },
    { id: "BTC-USD", symbol: "BTC-USD", name: "Bitcoin", kind: "crypto", price: 90000 },
    { id: "PINE", symbol: "PINE", name: "Alpine Income (apple farms)", kind: "equity", price: 15 },
  ];
  assert.deepEqual(matchBoard(board, "aap").map((r) => r.id), ["AAP", "AAPL"]);
  assert.deepEqual(matchBoard(board, "apple").map((r) => r.id), ["AAPL", "PINE"]);
  assert.deepEqual(matchBoard(board, "btc").map((r) => r.id), ["BTC-USD"]);
  assert.deepEqual(matchBoard(board, "  "), []);
  assert.equal(parsePrice("$1,200.50"), 1200.5);
  assert.equal(parsePrice("0"), null);
  assert.equal(parsePrice("abc"), null);
});

test("changelog: grouped by day newest first, filtered by words and kind", () => {
  const log = [
    { date: "2026-12-07", title: "Holdings box", changes: [{ kind: "feature", text: "Add a holding" }, { kind: "fix", text: "OECD tables" }] },
    { date: "2026-12-07", title: "Other", changes: [{ kind: "fix", text: "Something" }] },
    { date: "2026-12-06", title: "Older", changes: [{ kind: "feature", text: "OECD added" }] },
  ];
  const all = changelogDays(log, "", "all");
  assert.deepEqual(all.map((d) => [d.date, d.releases.length, d.changes]), [["2026-12-07", 2, 3], ["2026-12-06", 1, 1]]);
  const oecd = changelogDays(log, "oecd", "all");
  assert.deepEqual(oecd.map((d) => [d.date, d.changes]), [["2026-12-07", 1], ["2026-12-06", 1]]);
  assert.deepEqual(changelogDays(log, "", "fix").map((d) => d.changes), [2]);
  assert.deepEqual(changelogDays(log, "nothing here", "all"), []);
});
