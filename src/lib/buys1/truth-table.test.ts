// buys1 item 1: the truth table reads stored records and types no figure.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { beatsOf, OWN_CLOSE, SOURCES, truthMarkdown, truthTable, type Past } from "./truth-table.ts";
import { CARDS } from "../learn/report-card.ts";

const src = readFileSync(new URL("./truth-table.ts", import.meta.url), "utf8");
const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8"));
const entries = (Array.isArray(reg) ? reg : reg.entries) as Array<{ id: string; passRule?: string }>;
const past = (o: Partial<Past>): Past => ({ n: 1, unit: "calls", dates: 1, from: "a", to: "b", horizon: "", hit: null, baseHit: null, net: null, baseNet: null, gap: null, gapT: null, meanT: null, against: "", registerId: "x", ...o });

test("no result figure is typed in the module", () => {
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/**")).join("\n");
  assert.deepEqual(code.match(/-?\d+\.\d+/g) ?? [], []);
});

test("every surface the owner sees a BUY on is in the table, with a registered live record or none", async () => {
  for (const s of ["Signal card, older rule", "Every stock, older rule", "Best buys", "Opportunities", "Undervalued", "Model rating", "Swing setups", "Under $10", "Coins", "Futures", "FX", "Kalshi, history at this price", "Polymarket, history at this price", "Props"]) assert.ok(SOURCES.some((r) => r.surface === s), s);
  const ids = new Set(entries.map((e) => e.id));
  for (const s of SOURCES) {
    if (s.forward) assert.ok(ids.has(s.forward), s.forward);
    if (s.card) assert.ok(CARDS.some((c: { id: string }) => c.id === s.card), s.card);
    assert.ok(s.past || s.whyNoPast, s.id);
  }
});

test("a judge date is the one its register entry names", () => {
  for (const s of SOURCES) {
    if (!s.judgedBy) continue;
    const e = entries.find((x) => x.id === s.forward)!;
    assert.ok(String(e.passRule).includes(s.judgedBy), `${s.id}: ${s.judgedBy}`);
  }
});

test("each row's figures come from its own stored file", async () => {
  const rows = await truthTable(null, async () => "running");
  const { learn8Bases } = await import("../learn/learn8-arms.ts");
  const strong = learn8Bases!.ratings.find((r: { rating: string; h: number }) => r.rating === "Signal card STRONG BUY" && r.h === 20);
  const got = rows.find((r) => r.id === "signal-card-strong")!;
  assert.equal(got.past!.n, strong.n);
  assert.equal(got.past!.gapT, strong.gapT);
  const { swingHistory } = await import("../swing-results.ts");
  assert.equal(rows.find((r) => r.id === "swing-V")!.past!.net, swingHistory!.families.find((f: { id: string }) => f.id === "V")!.full.meanExcess);
  assert.ok(rows.every((r) => (r.past ? r.whyNoPast === null : !!r.whyNoPast)));
  assert.ok(!/NaN|undefined|Infinity/.test(truthMarkdown(rows)));
});

test("ahead needs a positive gap and a t of 2; nothing stored is not measured, never no", () => {
  assert.equal(beatsOf(null), "not measured");
  assert.equal(beatsOf(past({ gap: 0.01, gapT: 2 })), "yes");
  assert.equal(beatsOf(past({ gap: 0.01, gapT: 1.9 })), "no");
  assert.equal(beatsOf(past({ gap: -0.01, gapT: 2.5 })), "no");
  assert.equal(beatsOf(past({ net: 0.02, meanT: 2.4 })), "yes");
  assert.equal(beatsOf(past({ gap: 0.01 })), "not measured");
  assert.equal(beatsOf(past({ net: 0.01, meanT: 0.5, tooFew: true })), "too few");
});

test("a live card with nothing graded shows no rate", async () => {
  const card = { rows: [{ id: "stocks-indicator-buy", names: 0, sessions: 0, hitRate: 0.5, mean: 0.1, t: 3, asOf: "2026-12-21" }] } as never;
  const row = (await truthTable(card, async () => "running")).find((r) => r.id === "signal-card")!;
  assert.deepEqual([row.live!.graded, row.live!.hit, row.live!.net, row.live!.t], [0, null, null, null]);
});

test("a live record with its minimum graded answers over the past one; under it the past one stands", async () => {
  const of = async (tooFew: boolean) => (await truthTable({ rows: [{ id: "bets-polymarket-history", names: 900, sessions: 11, hitRate: 0.4, mean: -0.02, t: -7, tooFew, asOf: "2026-12-27" }] } as never, async () => "running")).find((r) => r.id === "polymarket")!;
  const [live, few] = [await of(false), await of(true)];
  assert.deepEqual([live.beats, live.beatsFrom], ["no", "live"]);
  assert.deepEqual([few.beats, few.beatsFrom], ["too few", "past"]);
});

test("audit29: the stricter rule the pages call a stock BUY by is the first row, judged against SPY from its own stored run", async () => {
  const rows = await truthTable(null, async () => "running");
  const { buys1Results } = await import("./results.ts");
  const c = buys1Results!.strict.confirmation;
  const got = rows[0];
  assert.equal(got.id, "strict");
  assert.equal(got.past!.net, c.spy.mean);
  assert.equal(got.past!.n, c.names);
  assert.equal(got.beats, "no", "it trailed SPY, and its test did not pass");
  assert.match(got.note!, /did not pass/);
  // No row says a list follows the Signal card or Every stock when its record grades the older rule.
  for (const s of SOURCES) assert.doesNotMatch(s.rule, /The Signal card's rule|^Every stock's BUYs/, s.id);
});

test("buytest1: a past record that counts from the BUY's own close says so, one that waits a session does not, and no reading moves", async () => {
  const rows = await truthTable(null, async () => "running");
  assert.deepEqual(rows.filter((r) => r.priceNote).map((r) => r.id), ["strict", "signal-card", "signal-card-strong", "every-stock", "formula", "picks", "coins", "futures", "fx"]);
  for (const r of rows) if (r.priceNote) assert.ok(r.past && r.priceNote.startsWith(OWN_CLOSE), r.id);
  const { learn8Ties } = await import("../learn/learn8-arms.ts");
  const next = learn8Ties!.horizons.find((h: { h: number }) => h.h === 20).described.nextClose.mean as number;
  const formula = rows.find((r) => r.id === "formula")!;
  assert.ok(formula.priceNote!.includes(`from the next day's close: +${(next * 100).toFixed(2)}% over SPY`), formula.priceNote!);
  assert.equal(formula.beats, "yes", "the reading of the record is the one it had");
  assert.match(truthMarkdown(rows), new RegExp(OWN_CLOSE));
});
