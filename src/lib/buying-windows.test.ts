// Buying windows, the pure parts (src/lib/buying-windows.ts) and the evidence lines read from the results files
// (src/lib/buying-windows-evidence.ts). No network, no database.
//
//   node --experimental-strip-types --test src/lib/buying-windows.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  NO_FILTERS,
  WINDOW_SIGNALS,
  barFraction,
  baseRate,
  cardsOf,
  endOf,
  monthAfterEnd,
  passesFilters,
  positionIn,
  ranks,
  signalDef,
  stageInputs,
  stepWindows,
  tallyOf,
  timeLeftWords,
  typicalMove,
  weekStrip,
  zoneOf,
  type Evidence,
  type Leg,
  type Naming,
  type Series,
  type StageEvidence,
} from "./buying-windows.ts";
import { evidenceFor, partPassed, REGISTER_OF } from "./buying-windows-evidence.ts";
import { ruleIdsOf, namingsOf, gateEvidence } from "./buying-windows.server.ts";
import { LEDGER } from "./test-ledger.ts";
import { readFileSync } from "node:fs";

const ev = (signalId: string, over: Partial<Evidence> = {}): Evidence => ({
  signalId,
  name: signalDef(signalId)?.name ?? signalId,
  registerId: REGISTER_OF[signalId] ?? "x",
  verdict: "passed",
  partPassed: true,
  tier: signalDef(signalId)?.tier ?? 2,
  strength: 3,
  plain: "In 100 past cases …",
  against: "SPY",
  cases: 100,
  period: "2020 to 2025",
  horizonWords: "the next 20 sessions",
  caveat: null,
  ...over,
});

/** Sessions from 2026-10-01 (weekdays, the calendar's own holidays aside), closes rising 0.5% a day from 100. */
function series(days: number, start = 100, step = 0.005, from = "2026-09-01"): Series {
  const out: { days: string[]; closes: number[] } = { days: [], closes: [] };
  let d = from;
  let c = start;
  while (out.days.length < days) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6 && d !== "2026-11-26" && d !== "2026-09-07") {
      out.days.push(d);
      out.closes.push(+c.toFixed(4));
      c *= 1 + step;
    }
    d = new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  }
  return out;
}

const withClose = (s: Series, day: string, close: number): Series => {
  const i = s.days.indexOf(day);
  if (i >= 0) {
    const closes = [...s.closes];
    closes[i] = close;
    return { days: s.days, closes };
  }
  return { days: [...s.days, day], closes: [...s.closes, close] };
};

// ------------------------------------------------------------------ the gate

test("only a passed test (or a passed part) ranks; failed, untested, void and running never do", () => {
  assert.equal(ranks(ev("a", { verdict: "passed" })), true);
  assert.equal(ranks(ev("a", { verdict: "passed in part", partPassed: true })), true);
  assert.equal(ranks(ev("a", { verdict: "passed in part", partPassed: false })), false);
  assert.equal(ranks(ev("a", { verdict: "passed", partPassed: false })), false, "a whole pass whose own rule failed does not rank");
  for (const v of ["did not pass", "too few to tell", "void", "withdrawn", "descriptive record", "running", "not yet run", "see results file", "PASS", ""]) assert.equal(ranks(ev("a", { verdict: v })), false, v);
  assert.equal(ranks(null), false);
  assert.equal(ranks(undefined), false);
});

test("a signal whose test failed never opens a window and never appears on a card", () => {
  const s = series(60);
  const named: Naming[] = [{ signalId: "options-calls-top-fifth", symbol: "AAA", name: "A", kind: "stock", sector: "Tech", asOf: null }];
  const day = s.days[s.days.length - 1];
  const r = stepWindows([], { day, named, evidence: { "options-calls-top-fifth": ev("options-calls-top-fifth", { verdict: "did not pass" }) }, series: new Map([["AAA", s]]) });
  assert.equal(r.opened.length, 0);
  assert.equal(r.skipped[0].why, "its test does not pass on the ledger");
  // A leg stored earlier (made up) still never reaches a card when its evidence does not rank.
  const ok = stepWindows([], { day, named, evidence: { "options-calls-top-fifth": ev("options-calls-top-fifth") }, series: new Map([["AAA", s]]) });
  assert.equal(cardsOf(ok.legs, { "options-calls-top-fifth": ev("options-calls-top-fifth", { verdict: "running" }) }).length, 0);
  assert.equal(cardsOf(ok.legs, { "options-calls-top-fifth": ev("options-calls-top-fifth") }).length, 1);
});

test("an open window closes when its test stops passing", () => {
  const s = series(60);
  const day0 = s.days[50];
  const named: Naming[] = [{ signalId: "options-calls-top-fifth", symbol: "AAA", name: "A", kind: "stock", sector: null, asOf: null }];
  const good = { "options-calls-top-fifth": ev("options-calls-top-fifth") };
  const a = stepWindows([], { day: day0, named, evidence: good, series: new Map([["AAA", s]]) });
  const b = stepWindows(a.legs, { day: s.days[51], named, evidence: { "options-calls-top-fifth": ev("options-calls-top-fifth", { verdict: "void" }) }, series: new Map([["AAA", s]]) });
  assert.equal(b.closed.length, 1);
  assert.equal(b.closed[0].closedWhy, "no longer passes");
});

test("the real results files: every window signal's evidence ranks only through the ledger's verdict", async () => {
  const entries = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;
  const verdicts: Record<string, { verdict: string; parts?: { passed: string[] } | null }> = {};
  for (const id of new Set(Object.values(REGISTER_OF))) verdicts[id] = await LEDGER[id].read(entries as never);
  const e = evidenceFor(verdicts);
  for (const def of WINDOW_SIGNALS.filter((d) => d.boardId != null)) {
    assert.ok(e[def.id], `${def.id} has an evidence line`);
    assert.ok(e[def.id].plain.length > 20 && !/undefined|NaN/.test(e[def.id].plain), `${def.id}: ${e[def.id].plain}`);
    assert.equal(e[def.id].registerId, REGISTER_OF[def.id]);
  }
  // With every verdict failed, nothing ranks.
  const failed = Object.fromEntries(Object.keys(verdicts).map((k) => [k, { verdict: "did not pass", parts: null }]));
  assert.ok(Object.values(evidenceFor(failed)).every((x) => !ranks(x)));
  // A part pass that lists another part does not carry this one.
  assert.equal(partPassed("cheap-arm-b", { verdict: "passed in part", parts: { passed: ["A on history"] } }), false);
  assert.equal(partPassed("cheap-arm-a", { verdict: "passed in part", parts: { passed: ["A on history"] } }), true);
  assert.equal(partPassed("rule-sweep-buy:B12", { verdict: "passed in part", parts: { passed: ["B12"] } }), false, "a rule-sweep rule needs the whole test to pass");
});

// ------------------------------------------------------------------ zone maths

test("typical move, zone and position", () => {
  assert.equal(typicalMove([100, 101]), null, "too short");
  const closes = Array.from({ length: 21 }, (_, i) => (i % 2 ? 102 : 100));
  assert.ok(Math.abs((typicalMove(closes) ?? 0) - (0.02 + 2 / 102) / 2) < 1e-9);
  const z = zoneOf(100, 0.02)!;
  assert.deepEqual([z.low, z.top, z.past].map((x) => +x.toFixed(6)), [96, 102, 104]);
  assert.equal(positionIn(99, z), "inside");
  assert.equal(positionIn(103, z), "near the top");
  assert.equal(positionIn(104.5, z), "past");
  assert.equal(positionIn(95, z), "below");
  assert.equal(positionIn(null, z), null);
  assert.equal(barFraction(96, z), 0);
  assert.equal(barFraction(104, z), 1);
  assert.equal(barFraction(200, z), 1);
  assert.equal(barFraction(100, z), 0.5);
  assert.equal(zoneOf(0, 0.02), null);
  assert.equal(zoneOf(100, 0), null);
  assert.ok(zoneOf(1, 0.6)!.low > 0, "a wild stock's zone never reaches zero");
});

// ------------------------------------------------------------------ calendar and closing rules

test("horizons: sessions for daily signals, the month after for monthly rules", () => {
  assert.equal(endOf(signalDef("options-calls-top-fifth")!, "2026-12-01", null), "2026-12-30");
  assert.equal(monthAfterEnd("2026-11"), "2026-12-31");
  assert.equal(monthAfterEnd("2026-11-28"), "2026-12-31");
  assert.equal(endOf(signalDef("rule-sweep-buy:B14")!, "2026-12-01", "2026-11"), "2026-12-31");
  assert.equal(endOf(signalDef("breakout-htf-stocks")!, "2026-12-01", null) > "2027-02-20", true);
});

test("time-left words", () => {
  assert.equal(timeLeftWords("2026-12-07", "2026-12-07"), "ends today");
  assert.equal(timeLeftWords("2026-12-07", "2026-12-08"), "1 session left");
  assert.equal(timeLeftWords("2026-12-07", "2026-12-10"), "3 sessions left");
  assert.equal(timeLeftWords("2026-12-07", "2026-12-21"), "about 2 weeks left");
  assert.equal(timeLeftWords("2026-12-07", "2026-12-23"), "about 2–3 weeks left");
  assert.match(timeLeftWords("2026-12-01", "2027-02-27"), /months left/);
});

test("a window opens with its anchor and zone, then closes on time, on running past, below the zone, and when the signal turns off", () => {
  const s = series(90);
  const good = Object.fromEntries(WINDOW_SIGNALS.map((d) => [d.id, ev(d.id)]));
  const n = (signalId: string, symbol = "AAA"): Naming => ({ signalId, symbol, name: symbol, kind: "stock", sector: "Tech", asOf: null });
  const d0 = s.days[60];
  const open = stepWindows([], { day: d0, named: [n("options-calls-top-fifth"), n("breakout-htf-stocks")], evidence: good, series: new Map([["AAA", s]]) });
  assert.equal(open.opened.length, 2);
  const leg = open.opened[0];
  assert.equal(leg.opened, d0);
  assert.equal(leg.zone.anchor, s.closes[60]);
  assert.ok(Math.abs(leg.zone.move - 0.005) < 1e-4);
  assert.equal(leg.spark.length, 60);

  // Time: still named every day, the price flat, closes on the horizon's last session.
  const flat: Series = { days: s.days, closes: s.closes.map((c, i) => (i > 60 ? s.closes[60] : c)) };
  let legs: Leg[] = open.legs;
  let closedOn: string | null = null;
  for (let i = 61; i < 90 && !closedOn; i++) {
    const r = stepWindows(legs, { day: s.days[i], named: [n("options-calls-top-fifth")], evidence: good, series: new Map([["AAA", flat]]) });
    legs = r.legs;
    const c = r.closed.find((l) => l.signalId === "options-calls-top-fifth");
    if (c) {
      closedOn = c.closedOn;
      assert.equal(c.closedWhy, "time");
    }
  }
  assert.equal(closedOn, leg.endsOn);

  // Ran past: a close above `past`.
  const jump = withClose(s, s.days[61], leg.zone.past * 1.01);
  const r1 = stepWindows(open.legs, { day: s.days[61], named: [n("options-calls-top-fifth")], evidence: good, series: new Map([["AAA", jump]]) });
  assert.deepEqual(r1.closed.map((l) => l.closedWhy).sort(), ["ran past", "ran past"]);

  // Fell below: closes the breakout, not the options window (it does not close on a fall).
  const drop = withClose(s, s.days[61], leg.zone.low * 0.99);
  const r2 = stepWindows(open.legs, { day: s.days[61], named: [n("options-calls-top-fifth"), n("breakout-htf-stocks")], evidence: good, series: new Map([["AAA", drop]]) });
  assert.deepEqual(r2.closed.map((l) => [l.signalId, l.closedWhy]), [["breakout-htf-stocks", "fell below"]]);

  // Signal off: not named for more than its grace (2 sessions).
  let off: Leg[] = open.legs;
  const whys: string[] = [];
  for (let i = 61; i <= 64; i++) {
    const r = stepWindows(off, { day: s.days[i], named: [], evidence: good, series: new Map([["AAA", flat]]) });
    off = r.legs;
    whys.push(...r.closed.map((l) => `${s.days.indexOf(l.closedOn!)}:${l.closedWhy}`));
  }
  assert.deepEqual(whys, ["63:signal off", "63:signal off"]);
});

test("a pair does not reopen before its previous window's end; it may after", () => {
  const s = series(80);
  const good = { "cheap-arm-a": ev("cheap-arm-a") };
  const named: Naming[] = [{ signalId: "cheap-arm-a", symbol: "PNY", name: null, kind: "stock", sector: null, asOf: null }];
  const a = stepWindows([], { day: s.days[40], named, evidence: good, series: new Map([["PNY", s]]) });
  const jump = withClose(s, s.days[41], a.opened[0].zone.past * 1.2);
  const b = stepWindows(a.legs, { day: s.days[41], named, evidence: good, series: new Map([["PNY", jump]]) });
  assert.equal(b.closed[0].closedWhy, "ran past");
  assert.equal(b.opened.length, 0, "not reopened the next session at a higher anchor");
  const after = stepWindows(b.legs, { day: s.days[61], named, evidence: good, series: new Map([["PNY", s]]) });
  assert.equal(after.opened.length, 1, "reopened once the first window's horizon ended");
});

test("no closes or too few: nothing opens, and the reason is kept", () => {
  const named: Naming[] = [
    { signalId: "cheap-arm-a", symbol: "NONE", name: null, kind: "stock", sector: null, asOf: null },
    { signalId: "cheap-arm-a", symbol: "SHORT", name: null, kind: "stock", sector: null, asOf: null },
  ];
  const r = stepWindows([], { day: "2026-12-04", named, evidence: { "cheap-arm-a": ev("cheap-arm-a") }, series: new Map([["SHORT", series(10)]]) });
  assert.equal(r.opened.length, 0);
  assert.deepEqual(r.skipped.map((x) => x.why), ["no daily closes", "fewer than 21 daily closes"]);
});

// ------------------------------------------------------------------ cards, sorting and filters

test("cards: average-return evidence first, then by the weaker half's t; several signals side by side, no combined score", () => {
  const s = series(60);
  const day = s.days[59];
  const evidence = {
    "options-calls-top-fifth": ev("options-calls-top-fifth", { tier: 1, strength: 2.5 }),
    "rule-sweep-buy:B14": ev("rule-sweep-buy:B14", { tier: 1, strength: 2.17 }),
    "breakout-htf-stocks": ev("breakout-htf-stocks", { tier: 2, strength: 5.4 }),
  };
  const named: Naming[] = [
    { signalId: "breakout-htf-stocks", symbol: "HTF", name: null, kind: "stock", sector: "Tech", asOf: null },
    { signalId: "rule-sweep-buy:B14", symbol: "RUL", name: null, kind: "stock", sector: "Energy", asOf: "2026-11" },
    { signalId: "options-calls-top-fifth", symbol: "OPT", name: null, kind: "stock", sector: "Tech", asOf: null },
    { signalId: "breakout-htf-stocks", symbol: "OPT", name: null, kind: "stock", sector: "Tech", asOf: null },
  ];
  const map = new Map(["HTF", "RUL", "OPT"].map((x) => [x, s]));
  const r = stepWindows([], { day, named, evidence, series: map });
  const cards = cardsOf(r.legs, evidence);
  assert.deepEqual(cards.map((c) => c.symbol), ["OPT", "RUL", "HTF"]);
  assert.deepEqual(cards[0].legs.map((l) => l.signalId), ["options-calls-top-fifth", "breakout-htf-stocks"]);
  assert.equal(cards[0].strength, 2.5, "the card's strength is its strongest single line, not a sum");

  assert.deepEqual(cards.filter((c) => passesFilters(c, { ...NO_FILTERS, sector: "Energy" }, day)).map((c) => c.symbol), ["RUL"]);
  assert.deepEqual(cards.filter((c) => passesFilters(c, { ...NO_FILTERS, horizon: "months" }, day)).map((c) => c.symbol), ["OPT", "HTF"]);
  assert.deepEqual(cards.filter((c) => passesFilters(c, { ...NO_FILTERS, kind: "fund" }, day)), []);
  assert.equal(cards.filter((c) => passesFilters(c, { ...NO_FILTERS, justOpened: true }, day)).length, 3);
  assert.equal(cards.filter((c) => passesFilters(c, { ...NO_FILTERS, under10: true }, day, 120)).length, 0);
  assert.equal(cards.filter((c) => passesFilters(c, { ...NO_FILTERS, under10: true }, day, 9.5)).length, 3, "the live price decides Under $10");
  const strip = weekStrip(cards, day);
  assert.ok(strip.length >= 1 && strip[0].opened === 4);
});

// ------------------------------------------------------------------ the forward tally

test("tally: filling in, too few, then judged on session means against SPY", () => {
  assert.equal(tallyOf(3, []).status, "filling in");
  const few = tallyOf(5, [{ opened: "2026-12-07", r: 0.05, spyR: 0.01, baseR: 0.02 }]);
  assert.equal(few.status, "too few to tell");
  assert.equal(few.beatSpy, 1);
  assert.ok(Math.abs((few.meanVsBase ?? 0) - 0.03) < 1e-12);
  const many = Array.from({ length: 240 }, (_, i) => ({ opened: `d${i % 48}`, r: 0.02 + (i % 7) * 0.001, spyR: 0.01, baseR: 0.0 }));
  const t = tallyOf(240, many);
  assert.equal(t.sessions, 48);
  assert.equal(t.status, "passed");
  const lose = tallyOf(240, many.map((g) => ({ ...g, r: g.spyR! - 0.01 + (Number(g.opened.slice(1)) % 3) * 0.001 })));
  assert.equal(lose.status, "did not pass");
});

test("base rate: the mean return over every horizon-long stretch", () => {
  const closes = Array.from({ length: 40 }, (_, i) => 100 * 1.01 ** i);
  assert.ok(Math.abs((baseRate(closes, 5) ?? 0) - (1.01 ** 5 - 1)) < 1e-9);
  assert.equal(baseRate(closes.slice(0, 10), 5), null);
});

// ------------------------------------------------------------------ reading the board

test("board firings become namings; rule-sweep firings split per rule", () => {
  assert.deepEqual(ruleIdsOf("rules B12, B14"), ["B12", "B14"]);
  assert.deepEqual(ruleIdsOf("rule B20"), ["B20"]);
  assert.deepEqual(ruleIdsOf("close 12"), []);
  const board = {
    at: "2026-12-07T22:00:00Z",
    signals: [
      { id: "rule-sweep-buy", name: "Rules", asOf: "2026-11", firings: [{ symbol: "XYZ", name: "X", kind: "stock", detail: "rules B12, B14" }, { symbol: "QQQ", name: "Q", kind: "stock", detail: "rule B99" }] },
      { id: "breakout-trend-futures", name: "TT", asOf: "2026-12-07", firings: [{ symbol: "GC=F", name: "Gold", kind: "future", detail: "close 1" }] },
      { id: "kalshi-maker-dear", name: "K", asOf: null, firings: [{ symbol: "KX1", name: "k", kind: "contract", detail: "" }] },
      { id: "options-calls-top-fifth", name: "O", asOf: "2026-12-05", firings: [{ symbol: "SPY", name: "S&P", kind: "stock", detail: "" }] },
    ],
  };
  const n = namingsOf(board, new Map([["XYZ", "Energy"]]));
  assert.deepEqual(n.map((x) => [x.signalId, x.symbol, x.kind, x.sector]), [
    ["rule-sweep-buy:B12", "XYZ", "stock", "Energy"],
    ["rule-sweep-buy:B14", "XYZ", "stock", "Energy"],
    ["breakout-trend-futures", "GC=F", "future", "Futures"],
    ["options-calls-top-fifth", "SPY", "fund", "Funds"],
  ]);
  // A signal off the board does not gate, even when its evidence ranks.
  const evidence = Object.fromEntries(WINDOW_SIGNALS.map((d) => [d.id, ev(d.id)]));
  const { gate, signals } = gateEvidence(evidence, { ...board, dropped: [{ id: "cheap-arm-a", why: "Its forward record failed its registered test." }] });
  assert.ok(gate["rule-sweep-buy:B12"] && gate["options-calls-top-fifth"]);
  assert.equal(gate["cheap-arm-a"], undefined);
  assert.equal(signals.find((s) => s.id === "cheap-arm-a")?.why, "Its forward record failed its registered test.");
});

// ------------------------------------------------------------------ the lifecycle-stage seam

test("stage seam: only Accumulation and Pre-breakout with a passed stage test open a window, on the stage test's own horizon", () => {
  const s = series(90);
  const day = s.days[70];
  const row = (stage: StageEvidence["stage"], verdict: string, symbol: string): StageEvidence => ({ symbol, name: symbol, kind: "stock", sector: "Tech", stage, since: s.days[66], registerId: "2026-12-08-stage-history", verdict, partPassed: true, effect: 0.012, against: "the same-day average stock", n: 900, strength: 2.4, horizonSessions: 10, period: "2021 to 2026" });
  const { named, evidence } = stageInputs([row("Accumulation", "passed", "ACC"), row("Pre-breakout", "passed", "PRE"), row("Ignition", "passed", "IGN"), row("Exhaustion", "passed", "EXH")]);
  assert.deepEqual(named.map((n) => n.symbol), ["ACC", "PRE"]);
  assert.match(evidence["stage:Accumulation"].plain, /900 past cases .* \+1\.2% against the same-day average stock over the next 10 sessions/);
  const map = new Map(["ACC", "PRE"].map((x) => [x, s]));
  const r = stepWindows([], { day, named, evidence, series: map });
  assert.equal(r.opened.length, 2);
  assert.equal(r.opened[0].endsOn, s.days[80], "10 sessions, from the stage test");
  assert.equal(r.opened[0].opened, day, "the window opens on the newest close, not back-dated to the stage start");
  assert.equal(r.opened[0].conditionSince, s.days[66]);
  // A stage whose test did not pass opens nothing.
  const failed = stageInputs([row("Accumulation", "did not pass", "ACC")]);
  assert.equal(stepWindows([], { day, ...failed, series: map }).opened.length, 0);
});
