// audit24 (audit track round 13 of 40, 2026-12-25): the stored stock charts' missing sessions (register
// 2026-12-25-audit24-bar-volume-gaps), the proposed second bar parser (register 2026-12-25-audit24-bars-b2-proposal,
// not wired) and the /api/feeds words for a feed whose hosts the owner paused. Run through scripts/audit24-suite.test.mjs
// (no-real-fetch preloaded). No test reads a live state: each builds its own rows, answers and clock.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { FED_RECORDS, judgePairs, missingInSpan, newestBehind, sessionsFromTo, tallyGaps, type DayList } from "./bar-gaps.ts";
import { keptByB2, parseYahooBarsB2 } from "./bars-b2.ts";
import { parseYahooBars } from "../breakout-rules.ts";
import { feedsSentence, judgeFeed, judgeFeeds } from "../feed-cadence.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const HOUR = 3600_000;

// ------------------------------------------------------------------ Data: the feeds' words for an owner pause

test("an owner-paused feed says it is paused by the owner and not asked, never 'paused after a refusal ... asked again a day after it'", () => {
  const now = Date.parse("2027-01-04T15:00:00Z");
  // The gate re-stamps the pause each day, so pausedAt is always recent (live 12-25: 3 hours, last read 12-18).
  const owner = judgeFeed({ key: "feed:eia-weekly", value: { at: now - 7 * 24 * HOUR, every: 6 * HOUR, pausedAt: now - 3 * HOUR } }, now);
  assert.equal(owner.state, "paused");
  assert.equal(owner.status, "paused-by-us");
  assert.doesNotMatch(owner.text, /after a refusal|asked again/);
  assert.match(owner.text, /^feed:eia-weekly: not asked: api\.eia\.gov paused \(owner 2026-12-24\); no request is made until the owner clears it; last read 7 days ago\.$/);
  // The text and the reason line beside it now say the same thing.
  assert.match(owner.reason!, /paused \(owner 2026-12-24\); no request is made until the owner clears it/);
  // A feed paused after a real refusal (its hosts are not gated) keeps its words and its next try.
  const refused = judgeFeed({ key: "macro-extra:bls", value: { at: now - 10 * HOUR, every: 6 * HOUR, pausedAt: now - 9 * HOUR } }, now);
  assert.equal(refused.status, "refused");
  assert.equal(refused.text, "macro-extra:bls: paused after a refusal 9 hours ago; asked again a day after it.");
});

test("the feeds sentence counts owner pauses apart from refusals", () => {
  const now = Date.parse("2027-01-04T15:00:00Z");
  const v = judgeFeeds(
    [
      { key: "feed:eia-weekly", value: { at: now - 7 * 24 * HOUR, every: 6 * HOUR, pausedAt: now - 3 * HOUR } },
      { key: "macro-extra:eia", value: { at: now - 7 * 24 * HOUR, every: 3 * HOUR, pausedAt: now - 6 * HOUR } },
      { key: "macro-extra:bls", value: { at: now - 10 * HOUR, every: 6 * HOUR, pausedAt: now - 9 * HOUR } },
    ],
    now,
  );
  assert.equal(v.counts.paused, 3);
  assert.equal(v.pausedByUs, 2);
  const s = feedsSentence(v);
  assert.match(s, /, 1 paused after a refusal, 2 not asked until the owner clears them \(an owner pause or the refused list\)/);
  assert.doesNotMatch(s, /3 paused after a refusal/);
  // Without the field (an older caller), the sentence reads as before.
  assert.match(feedsSentence({ counts: v.counts, total: v.total }), /3 paused after a refusal/);
});

// ------------------------------------------------------------------ Formulas: missing sessions in a stored chart

test("sessions in a span follow the NYSE calendar: weekends and Christmas are not sessions", () => {
  assert.deepEqual(sessionsFromTo("2026-12-23", "2026-12-29"), ["2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29"]);
  assert.deepEqual(sessionsFromTo("2026-12-29", "2026-12-23"), []);
  assert.deepEqual(missingInSpan(["2026-12-22", "2026-12-23", "2026-12-28"]), ["2026-12-24"]);
  assert.deepEqual(missingInSpan(["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"]), []);
  assert.deepEqual(missingInSpan(["2026-12-22"]), []);
});

test("the newest bar is behind when it is older than the read's last closed session (20 minutes settled)", () => {
  // 2026-12-22 is a Tuesday; 16:20 New York is 21:20Z.
  assert.equal(newestBehind({ days: ["2026-12-21"], at: Date.parse("2026-12-22T21:25:00Z") }), "2026-12-22");
  assert.equal(newestBehind({ days: ["2026-12-21"], at: Date.parse("2026-12-22T21:10:00Z") }), null, "before the settle minutes the session is not yet due");
  assert.equal(newestBehind({ days: ["2026-12-22"], at: Date.parse("2026-12-23T15:00:00Z") }), null, "a read during the next session wants the session before");
  assert.equal(newestBehind({ days: ["2026-12-22"], at: null }), null);
});

test("the tally counts missing sessions per store and lists every pair for the second store", () => {
  const at = Date.parse("2026-12-24T19:00:00Z"); // half day: closed 13:00 New York, 18:00Z
  const lists: DayList[] = [
    { symbol: "AAA", store: "breakout", days: ["2026-12-21", "2026-12-23", "2026-12-24"], at, newest: "2026-12-24" },
    { symbol: "AAA", store: "volumes", days: ["2026-12-21", "2026-12-23", "2026-12-24"], at, newest: "2026-12-24" },
    { symbol: "BBB", store: "breakout", days: ["2026-12-21", "2026-12-22", "2026-12-23"], at, newest: "2026-12-23" },
    { symbol: "CCC", store: "breakout", days: [], at, newest: null },
  ];
  const { byStore, pairs } = tallyGaps(lists);
  assert.equal(byStore.breakout.lists, 2);
  assert.equal(byStore.breakout.sessions, 7);
  assert.equal(byStore.breakout.missing, 1);
  assert.equal(byStore.breakout.listsWithMissing, 1);
  assert.equal(byStore.breakout.newestBehind, 1);
  assert.equal(byStore.volumes.missing, 1);
  assert.deepEqual(pairs.map((p) => `${p.symbol}:${p.store}:${p.day}:${p.where}`), ["AAA:breakout:2026-12-22:span", "AAA:volumes:2026-12-22:span", "BBB:breakout:2026-12-24:newest"]);
  const j = judgePairs(pairs, new Map([["AAA|2026-12-22", "yahoo-spark"]]));
  assert.deepEqual([j.withClose, j.noClose, j.bySource["yahoo-spark"]], [2, 1, 2]);
});

test("every record the trace names is a registered entry", () => {
  const ids = new Set((JSON.parse(read("research/register.json")) as { entries: Array<{ id: string }> }).entries.map((e) => e.id));
  assert.ok(FED_RECORDS.length >= 8);
  for (const r of FED_RECORDS) assert.ok(ids.has(r.id), `${r.id} is registered`);
  // The trace's readers do call the parser (a reader that stops calling it must leave the list).
  for (const f of ["src/lib/breakout-forward.server.ts", "src/lib/explosive-board.server.ts", "src/lib/explosive-forward.ts", "src/lib/cheap-breakout.ts"]) assert.match(read(f), /parseYahooBars\(/, f);
});

// ------------------------------------------------------------------ Edges: the proposed second parser (not wired)

const chart = (rows: Array<[string, number | null, number | null]>) => ({
  chart: { result: [{ timestamp: rows.map(([d]) => Date.parse(`${d}T14:30:00Z`) / 1000), indicators: { quote: [{ close: rows.map((r) => r[1]), open: rows.map((r) => r[1]), high: rows.map((r) => r[1]), low: rows.map((r) => r[1]), volume: rows.map((r) => r[2]) }] } }] },
});

test("b1 drops a bar with a good close and no volume; b2 keeps it with its volume not known", () => {
  const json = chart([["2026-12-21", 2, 100], ["2026-12-22", 2.1, null], ["2026-12-23", 2.2, 300], ["2026-12-24", null, 50]]);
  const b1 = parseYahooBars(json, "equity")!;
  const b2 = parseYahooBarsB2(json, "equity")!;
  assert.deepEqual(b1.days, ["2026-12-21", "2026-12-23"], "b1 (as registered) leaves the session out");
  assert.deepEqual(b2.days, ["2026-12-21", "2026-12-22", "2026-12-23"], "b2 keeps it; a bar with no close stays out");
  assert.deepEqual(b2.close, [2, 2.1, 2.2]);
  assert.ok(Number.isNaN(b2.volume![1]));
  assert.deepEqual(b2.noVolume, ["2026-12-22"]);
  assert.deepEqual(keptByB2(b1, b2), ["2026-12-22"]);
});

test("b2 reads exactly as b1 when every bar has a volume, and for kinds whose bars need none", () => {
  const json = chart([["2026-12-21", 2, 100], ["2026-12-22", 2.1, 0], ["2026-12-23", 2.2, 300]]);
  const b1 = parseYahooBars(json, "equity")!;
  const { version, noVolume, ...rest } = parseYahooBarsB2(json, "equity")!;
  assert.equal(version, "b2");
  assert.deepEqual(noVolume, []);
  assert.deepEqual(rest, b1);
  const fut = chart([["2026-12-21", 2, null], ["2026-12-22", 2.1, null]]);
  const { version: _v, noVolume: nv, ...futRest } = parseYahooBarsB2(fut, "futures")!;
  assert.deepEqual(futRest, parseYahooBars(fut, "futures"));
  assert.deepEqual(nv, []);
  assert.equal(parseYahooBarsB2({}, "equity"), null);
});

test("the proposed parser is wired to nothing: only this round's test imports it", () => {
  const r = read("src/lib/breakout-rules.ts");
  assert.match(r, /if \(out\.volume && \(!fin\(v\) \|\| v < 0\)\) return;/, "b1 is unchanged in place");
  const src = new URL("../../", import.meta.url);
  const users = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx)$/.test(f) && /from ["'][^"']*bars-b2/.test(readFileSync(new URL(f, src), "utf8")));
  assert.deepEqual(users.map((f) => f.replaceAll("\\", "/")).sort(), ["lib/audit24/audit24.test.ts"]);
});

// ------------------------------------------------------------------ The route: selects only, inside the window

test("the bars route reads the context store and closes_daily with selects only, and answers inside the window only", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const at = Date.parse("2026-12-24T19:00:00Z");
  const ctx = {
    symbols: {
      AAA: { breakout: { at, data: { day: "2026-12-24", daily: [["2026-12-21", 2, null], ["2026-12-23", 2.2, null], ["2026-12-24", 2.3, null]] } }, chart: { at, data: { lastDay: "2026-12-24", volumes: [["2026-12-21", 5], ["2026-12-23", 6], ["2026-12-24", 7]] } } },
      BBB: { breakout: { at, data: { day: "2026-12-23", daily: [["2026-12-22", 1, null], ["2026-12-23", 1.1, null]] } } },
    },
    finra: null,
    ranAt: at,
    note: null,
  };
  await sql.query(`insert into kv (key, value, at) values ('cheap-context', $1::jsonb, now())`, [JSON.stringify(ctx)]);
  await sql.query(`insert into closes_daily (symbol, day, close, source) values ('AAA', '2026-12-22', 2.1, 'yahoo-spark')`);
  const { readBarGaps } = await import("./bar-gaps.server.ts");
  const r = (await readBarGaps(sql)) as { ok: boolean; symbols: number; byStore: Record<string, { missing: number; newestBehind: number }>; secondStore: { span: { withClose: number; noClose: number }; newest: { withClose: number; noClose: number } } };
  assert.equal(r.ok, true);
  assert.equal(r.symbols, 2);
  assert.equal(r.byStore.breakout.missing, 1);
  assert.equal(r.byStore.volumes.missing, 1);
  assert.equal(r.byStore.breakout.newestBehind, 1);
  // AAA's 12-22 is one pair across both stores, and closes_daily holds it; BBB's 12-24 has no stored close.
  assert.deepEqual([r.secondStore.span.withClose, r.secondStore.span.noClose], [1, 0]);
  assert.deepEqual([r.secondStore.newest.withClose, r.secondStore.newest.noClose], [0, 1]);
  const route = read("src/routes/api/collect.ts");
  const block = route.slice(route.indexOf('params.get("only") === "audit24"'), route.indexOf('params.get("only") === "db-audit"'));
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /step === "bars"/);
  assert.doesNotMatch(read("src/lib/audit24/bar-gaps.server.ts"), /\b(insert|update|delete)\s+(into|from)?\s*\w/i, "only selects");
});
