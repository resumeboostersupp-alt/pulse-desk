import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCEPTED_REFUSALS, countsSentence, flapping, judgeSources, newestTime, PAUSE_KEYS, pauseTimes, readPauses, recurCount, updateHistory, updatePauseDays, type PauseDays, type SourceHistory } from "./source-watch.ts";
import { CONNECTIONS, type ConnReport, type ConnState } from "./connections.ts";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const report = (states: Record<string, ConnState>, at: string): ConnReport => ({
  at, fresh: true, counts: { total: 0, ok: 0, down: 0, refusing: 0, needsKey: 0, coolingOff: 0, notProbed: 0 }, keyed: [],
  results: Object.entries(states).map(([id, state]) => ({ id, name: `Source ${id}`, host: `${id}.example`, file: "x.ts", needsKey: null, keySet: null, state, ok: state === "ok", status: null, ms: null, at, note: "" })),
});

test("history: 'since' holds while a source stays in trouble, resets when it recovers, and lastOk is remembered", () => {
  let h: SourceHistory = updateHistory({}, report({ a: "ok", b: "down" }, ago(30)));
  h = updateHistory(h, report({ a: "down", b: "refusing" }, ago(20)));
  assert.equal(h.a.since, ago(20));
  assert.equal(h.a.lastOk, ago(30));
  assert.equal(h.b.since, ago(30), "down then refusing is one stretch of trouble");
  assert.equal(h.b.lastOk, null);
  h = updateHistory(h, report({ a: "down", b: "ok" }, ago(1)));
  assert.equal(h.a.since, ago(20));
  assert.equal(h.b.since, ago(1));
});

test("judge: a day of trouble is an alarm, less is only watched, a missing key never alarms", () => {
  const h: SourceHistory = {
    old: { name: "Old", state: "down", since: ago(30), lastOk: ago(31) },
    fresh: { name: "Fresh", state: "refusing", since: ago(3), lastOk: null },
    key: { name: "Keyed", state: "needs key", since: ago(900), lastOk: null },
    fine: { name: "Fine", state: "ok", since: ago(900), lastOk: ago(0) },
    quiet: { name: "Quiet", state: "not probed", since: ago(900), lastOk: null },
  };
  const v = judgeSources(h, [], NOW);
  assert.equal(v.ok, false);
  assert.deepEqual(v.alarms.map((a) => a.id), ["old"]);
  assert.match(v.alarms[0].text, /has not answered for 30 hours\. It last answered 2026-12-02 05:00 UTC/);
  assert.deepEqual(v.watch.map((a) => a.id).sort(), ["fresh", "key"]);
  assert.deepEqual(v.counts, { total: 5, ok: 1, pausedReader: 0, trouble: 2, needsKey: 1, notProbed: 1 });
  assert.equal(judgeSources({ fine: h.fine, key: h.key }, [], NOW).ok, true);
});

test("pauses: a day-rule record expires by itself; a manual one alarms after a day and is lifted after a week", () => {
  const rows = [
    { key: "picks-refusal", value: { status: 429, at: ago(2) }, at: null },
    { key: "model-portfolio-refusal", value: { status: 429, at: ago(40) }, at: null },
    { key: "short-interest-pause", value: { status: 403, at: ago(50) }, at: null },
    { key: "analyst-insider-refusal", value: { host: "api.nasdaq.com", status: 403, at: ago(8 * 24) }, at: null },
    { key: "cheap-growth-refusal", value: {}, at: ago(1) },
    { key: "something-else", value: { at: ago(1) }, at: null },
  ];
  const p = readPauses(rows, NOW);
  assert.deepEqual(p.map((x) => [x.key, x.active, x.retry]), [["picks-refusal", true, false], ["model-portfolio-refusal", false, false], ["short-interest-pause", true, false], ["analyst-insider-refusal", true, true]]);
  const v = judgeSources({}, p.filter((x) => !x.retry), NOW, ["lifted one"]);
  assert.deepEqual(v.alarms.map((a) => a.id), ["short-interest-pause"]);
  assert.deepEqual(v.watch.map((a) => a.id), ["picks-refusal"]);
  assert.deepEqual(v.lifted, ["lifted one"]);
  assert.ok(Object.keys(PAUSE_KEYS).length >= 10);
});

test("newestTime: finds the newest time in nested records, ignores other numbers", () => {
  assert.equal(newestTime({ "api.nasdaq.com": { status: 403, at: ago(5) }, other: { at: ago(2) } }), NOW - 2 * 3600_000);
  assert.equal(newestTime({ until: NOW + 1000, status: 429 }), NOW + 1000);
  assert.equal(newestTime({ status: 403, n: 12 }), null);
});

test("stored: a reader that has stored nothing new past its limit is an alarm; nothing yet is only watched", () => {
  const v = judgeSources({}, [], NOW, [], [{ id: "halts", name: "Halts", hours: 130, limitHours: 100 }, { id: "si", name: "Short interest", hours: 30, limitHours: 480 }, { id: "new", name: "New", hours: null, limitHours: 100 }]);
  assert.deepEqual(v.alarms.map((a) => a.id), ["stored-halts"]);
  assert.match(v.alarms[0].text, /nothing new has been stored for 5 days \(it should be no more than 4 days\)/);
  assert.deepEqual(v.watch.map((a) => a.id), ["stored-new"]);
});

// ---------------------------------------------------------------- audit 2026-12 (H1, H2, M1, M2, M7)

test("H1: the option and weather readers never resume by themselves, so their pauses are manual and alarm after a day", () => {
  assert.equal(PAUSE_KEYS["options-refusals"].rule, "manual");
  assert.equal(PAUSE_KEYS["weather-forward-refusals"].rule, "manual");
  const p = readPauses([{ key: "options-refusals", value: { "marketdata.theocc.com": { status: 403, at: ago(30) } }, at: ago(30) }, { key: "weather-forward-refusals", value: { "api.weather.gov": ago(80) }, at: ago(80) }], NOW);
  assert.deepEqual(p.map((x) => x.active), [true, true]);
  const v = judgeSources({}, p, NOW);
  assert.deepEqual(v.alarms.map((a) => a.id).sort(), ["options-refusals", "weather-forward-refusals"]);
});

test("M1: a pause's start never reads its future 'until'; past 'until' it is no longer active", () => {
  const p = readPauses(
    [
      { key: "sec-pause", value: { until: new Date(NOW + 20 * 3600_000).toISOString(), status: 403 }, at: ago(4) },
      { key: "options-alpaca-pause", value: { status: 429, at: ago(2), until: new Date(NOW + 22 * 3600_000).toISOString() }, at: ago(2) },
      { key: "short-interest-pause", value: { status: 429, at: ago(50), until: ago(49), reason: "429" }, at: ago(50) },
    ],
    NOW,
  );
  const by = Object.fromEntries(p.map((x) => [x.key, x]));
  assert.equal(Math.round(by["sec-pause"].hours), 4);
  assert.equal(by["sec-pause"].active, true);
  assert.equal(Math.round(by["options-alpaca-pause"].hours), 2);
  assert.ok(p.every((x) => x.hours >= 0));
  assert.equal(by["short-interest-pause"].active, false, "a 429 pause whose until has passed is over");
  assert.equal(by["short-interest-pause"].retry, false);
  const v = judgeSources({}, p, NOW);
  assert.deepEqual(v.alarms, []);
  assert.match(v.watch.find((w) => w.id === "sec-pause")!.text, /4 hours ago and starts again by itself after 2026-12-04 08:00 UTC/);
  assert.doesNotMatch(JSON.stringify(v), /NaN|undefined|Invalid Date/);
});

test("M1: pauseTimes separates the start from the end", () => {
  assert.deepEqual(pauseTimes({ at: ago(3), until: new Date(NOW + 1000).toISOString() }), { at: NOW - 3 * 3600_000, until: NOW + 1000 });
  assert.deepEqual(pauseTimes({ status: 403 }), { at: null, until: null });
});

test("M2: a check that sent no request neither ends nor starts a spell of trouble", () => {
  let h: SourceHistory = updateHistory({}, report({ k: "down" }, ago(30)));
  h = updateHistory(h, report({ k: "not probed" }, ago(20)));
  assert.equal(h.k.state, "not probed");
  h = updateHistory(h, report({ k: "down" }, ago(10)));
  assert.equal(h.k.since, ago(30), "the spell began 30 hours ago and was never broken");
  const v = judgeSources(h, [], NOW);
  assert.deepEqual(v.alarms.map((a) => a.id), ["k"]);
});

test("M2: a source that flaps between down and ok raises an alarm on its share of trouble over the day", () => {
  let h: SourceHistory = {};
  for (let i = 23; i >= 0; i--) h = updateHistory(h, report({ f: i % 2 === 0 ? "down" : "ok" }, ago(i + 0.5)));
  assert.equal(h.f.state, "down");
  assert.ok(Date.parse(h.f.since) > NOW - 3600_000, "the current spell is under an hour");
  const v = judgeSources(h, [], NOW);
  assert.deepEqual(v.alarms.map((a) => a.id), ["f"]);
  assert.match(v.alarms[0].text, /in trouble on 12 of its 23 checks over the last day/);
  // (The first check answered, and an all-answering list is not kept, so 23 are counted.)
  // Never in trouble: nothing is kept, nothing alarms.
  let quiet: SourceHistory = {};
  for (let i = 23; i >= 0; i--) quiet = updateHistory(quiet, report({ q: "ok" }, ago(i)));
  assert.equal(quiet.q.recent, undefined);
  assert.equal(flapping(quiet.q, NOW), null);
});

test("jobs1: a flapping source whose newest three checks all answered is mended, not an alarm (VoteHub after its host move)", () => {
  let h: SourceHistory = {};
  for (let i = 23; i >= 3; i--) h = updateHistory(h, report({ v: i % 3 === 0 ? "ok" : "down" }, ago(i + 0.5)));
  assert.deepEqual(judgeSources(h, [], NOW).alarms.map((a) => a.id), ["v"], "still flapping");
  for (let i = 2; i >= 0; i--) h = updateHistory(h, report({ v: "ok" }, ago(i + 0.5)));
  assert.ok(h.v.recent && h.v.recent.length > 8, "the day's checks are still kept");
  assert.equal(flapping(h.v, NOW), null);
  assert.deepEqual(judgeSources(h, [], NOW).alarms, []);
});

test("H2: a source answering the check while a reader of it is paused is counted apart and named in the pause", () => {
  const h: SourceHistory = { "yahoo-chart": { name: "Yahoo Finance (prices)", state: "ok", since: ago(100), lastOk: ago(0) }, other: { name: "Other", state: "ok", since: ago(5), lastOk: ago(0) } };
  const p = readPauses([{ key: "picks-refusal", value: { status: 429, at: ago(2) }, at: ago(2) }], NOW);
  const v = judgeSources(h, p, NOW);
  assert.deepEqual(v.counts, { total: 2, ok: 1, pausedReader: 1, trouble: 0, needsKey: 0, notProbed: 0 });
  assert.match(v.watch[0].text, /still finds Yahoo Finance \(prices\) answering/);
});

test("H2: a day-rule pause set on 3 of the last 5 days needs a person", () => {
  const p = readPauses([{ key: "picks-refusal", value: { status: 429, at: ago(2) }, at: ago(2) }], NOW);
  let days: PauseDays = { "picks-refusal": ["2026-11-20", "2026-12-01", "2026-12-02"] };
  days = updatePauseDays(days, p, NOW);
  assert.deepEqual(days["picks-refusal"], ["2026-11-20", "2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.equal(recurCount(days["picks-refusal"], NOW), 3);
  const v = judgeSources({}, p, NOW, [], [], days);
  assert.deepEqual(v.alarms.map((a) => a.id), ["picks-refusal"]);
  assert.match(v.alarms[0].text, /stopped itself on 3 of the last 5 days/);
  // Two days is only watched.
  assert.equal(judgeSources({}, p, NOW, [], [], { "picks-refusal": ["2026-12-02", "2026-12-03"] }).alarms.length, 0);
  // Old days fall out after two weeks.
  assert.deepEqual(updatePauseDays({ x: ["2026-10-01"] }, [], NOW), {});
});

test("M7: the halts reader's own pause, kept inside its state record, is watched as a manual pause", () => {
  const rows = [
    { key: "halts-state", value: { lastTry: ago(0.1), lastOk: ago(3), paused: { status: 403, at: ago(30), why: "answered 403" } }, at: ago(0.1) },
  ];
  const p = readPauses(rows, NOW);
  assert.equal(p.length, 1);
  assert.equal(Math.round(p[0].hours), 30, "the start is the pause's own time, not the newer lastTry");
  assert.equal(judgeSources({}, p, NOW).alarms[0].id, "halts-state");
  assert.deepEqual(readPauses([{ key: "halts-state", value: { lastTry: ago(0.1) }, at: ago(0.1) }], NOW), []);
});

test("every pause names connections that exist, and a per-host record holds off only its own hosts", () => {
  const ids = new Set(CONNECTIONS.map((c) => c.id));
  for (const [key, def] of Object.entries(PAUSE_KEYS)) {
    assert.ok(def.connections.length > 0, key);
    for (const id of def.connections) assert.ok(ids.has(id), `${key} names ${id}, which is not in CONNECTIONS`);
  }
  const hostOf = (id: string) => CONNECTIONS.find((c) => c.id === id)?.host;
  const [p] = readPauses([{ key: "options-refusals", value: { "marketdata.theocc.com": { status: 403, at: ago(1) } }, at: ago(1) }], NOW, hostOf);
  assert.deepEqual(p.connections, ["occ"]);
  assert.ok(CONNECTIONS.some((c) => c.id === "guardian" && c.needsKey === "GUARDIAN_API_KEY"));
  assert.ok(CONNECTIONS.some((c) => c.id === "occ" && c.host === "marketdata.theocc.com"));
});

test("M8: the counts sentence separates probed sources from those never probed or waiting for a key", () => {
  assert.equal(countsSentence({ total: 106, ok: 70, pausedReader: 2, trouble: 10, needsKey: 12, notProbed: 12 }), "Of 106 sources: 82 probed (70 answering, 2 answering but with a reader of it paused, 10 not answering or refusing), 12 not probed, 12 waiting for a key.");
  assert.equal(countsSentence({ total: 5, ok: 5, trouble: 0, needsKey: 0, notProbed: 0 }), "Of 5 sources: 5 probed (5 answering, 0 not answering or refusing), 0 not probed, 0 waiting for a key.");
  assert.equal(countsSentence({ total: 5 }), "Of 5 sources: – probed (– answering, – not answering or refusing), – not probed, – waiting for a key.");
  assert.equal(countsSentence(null), "");
});

test("a refusal accepted for good is listed on the watch with its reason, never as an alarm, and drops out of a host-keyed pause", () => {
  const history: SourceHistory = {
    "fred-csv": { name: "FRED (public CSV)", state: "down", since: ago(80), lastOk: null },
    "tennis-abstract": { name: "Tennis Abstract (Elo)", state: "refusing", since: ago(34), lastOk: ago(35) },
    other: { name: "Other", state: "down", since: ago(30), lastOk: ago(31) },
  } as SourceHistory;
  const v = judgeSources(history, [], NOW);
  assert.deepEqual(v.alarms.map((a) => a.id), ["other"], "an unlisted host still alarms");
  assert.ok(v.watch.some((w) => w.id === "fred-csv" && /Accepted, not an alarm/.test(w.text)));
  assert.ok(v.watch.some((w) => w.id === "tennis-abstract"));
  assert.ok(ACCEPTED_REFUSALS["cboe-csv"]);
  // Cboe's permanent refusal alone no longer holds the options readers paused; an OCC refusal still does.
  assert.equal(readPauses([{ key: "options-refusals", value: { "cdn.cboe.com": { status: 403, at: ago(90) } }, at: ago(90) }], NOW).length, 0);
  const both = readPauses([{ key: "options-refusals", value: { "cdn.cboe.com": { status: 403, at: ago(90) }, "marketdata.theocc.com": { status: 403, at: ago(30) } }, at: ago(30) }], NOW);
  assert.equal(both.length, 1);
  assert.equal(both[0].active, true);
});

test("actionsgreen: a store whose only source is on the refused-host gate is listed, not an alarm", () => {
  const v = judgeSources({}, [], NOW, [], [
    { id: "analyst-insider", name: "Analyst forecasts and insider trades (Nasdaq)", hours: 120, limitHours: 100, hosts: ["api.nasdaq.com"] },
    { id: "halts", name: "Halts", hours: 130, limitHours: 100, hosts: ["www.nasdaqtrader.com"] },
  ]);
  assert.deepEqual(v.alarms.map((a) => a.id), ["stored-halts"]);
  const w = v.watch.find((x) => x.id === "stored-analyst-insider");
  assert.match(w?.text ?? "", /api\.nasdaq\.com\) refused this site and is on the refused list/);
});
