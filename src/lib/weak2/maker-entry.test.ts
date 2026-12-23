// weak2 (W2): the maker-entry variant of bets14's stance trade. Registered first (weak2-a) with its expected answer;
// pure rules on made-up quotes and prints, then the job end to end on an in-memory Postgres with every migration.
// No network: fetch is replaced by one that throws on any request.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { feeAt } from "../outside-ledger.ts";
import { migratedDb } from "../test-pglite.ts";
import { MODEL, type Quote, type Unit } from "../bets14/stance-edge.ts";
import { MAKER, MAKER_IDS, fillOf, makerFeeAt, makerTradeOf, scoreMaker, type Print } from "./maker-entry.ts";
import { MAKER_KEYS, runMakerEntry } from "./maker-entry.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const H = 3_600_000;
const root = new URL("../../../", import.meta.url);
const src = (p: string) => readFileSync(new URL(p, root), "utf8");
const register = (JSON.parse(src("research/register.json")) as { entries: Array<Record<string, string>> }).entries;
const T = MAKER.historyBefore - 5 * 24 * H;
const unit: Unit = { venue: "kalshi", event: "E", outcome: "E-A", day: "2026-12-18", known: T, news: "n", side: "yes", category: "Sports" };
const q = (dt: number, bid: number, ask: number, from: Quote["from"] = "tick"): Quote => ({ at: T + dt * H, bid, ask, bidSize: 5, askSize: 6, from });
const p = (dt: number, yesPrice: number, taker: Print["taker"], size = 2): Print => ({ at: T + dt * H, yesPrice, size, taker });

test("registered before the scorer, in its own family, the expected answer first, only the buying changed", () => {
  const h = register.find((e) => e.id === MAKER_IDS.history);
  const f = register.find((e) => e.id === MAKER_IDS.forward);
  assert.ok(h && f);
  assert.equal(h.family, "weak2-2026-12-23");
  assert.match(h.why, /Expected answer, written before any fill, exit or return under this rule is read: TOO FEW TO TELL .* or NO EDGE AFTER COSTS/);
  assert.match(h.data, /strictly below b with taker_side 'no'/);
  assert.match(h.data, /strictly above a with taker_side 'yes'/);
  assert.match(h.data, /Kalshi 0\.0175 x P x \(1 - P\)/);
  assert.match(h.test, /an unfilled order pays and earns nothing/);
  assert.match(h.passRule, /at least 60 events in each half/);
  assert.match(h.planItem, /No register entry asks whether the stance signal pays when entered as a resting order/);
  assert.match(f.data, /T at or after 2026-12-24T00:00:00Z and before 2027-06-27T00:00:00Z/);
  assert.equal(MAKER.historyBefore, Date.parse("2026-12-23T00:10:00Z"));
});

test("fill: strictly through the resting price, the taker on the other side, within 24 hours of the post", () => {
  const post = T + 0.5 * H;
  // Yes resting at b = 0.40: a print at 0.40 does not fill (not through), a taker buying yes does not fill, 0.39 sold does.
  assert.equal(fillOf("yes", 0.4, 0.42, post, [p(0.6, 0.4, "no"), p(0.7, 0.39, "yes")]), null);
  assert.equal(fillOf("yes", 0.4, 0.42, post, [p(0.6, 0.4, "no"), p(0.8, 0.39, "no")])?.at, T + 0.8 * H);
  assert.equal(fillOf("yes", 0.4, 0.42, post, [p(0.4, 0.3, "no")]), null, "a print before the post is not a fill");
  assert.equal(fillOf("yes", 0.4, 0.42, post, [p(25, 0.3, "no")]), null, "past 24 hours");
  // No resting at 1 - a: filled by a taker buying yes above a.
  assert.equal(fillOf("no", 0.4, 0.42, post, [p(1, 0.42, "yes"), p(2, 0.43, "yes")])?.at, T + 2 * H);
  assert.ok(Math.abs(makerFeeAt("kalshi", 0.4) - 0.0175 * 0.4 * 0.6) < 1e-15);
  assert.equal(makerFeeAt("polymarket", 0.4), 0);
});

test("the trade: posted at the first TICK within 60 minutes, paid at the bid plus the maker fee, exited 24-48 h after the fill as a taker", () => {
  const now = T + 200 * H;
  const quotes = [q(0.2, 0.3, 0.32, "snap"), q(0.5, 0.4, 0.42), q(27, 0.5, 0.52, "snap"), q(28, 0.55, 0.57, "mark")];
  const r = makerTradeOf(unit, quotes, [p(3, 0.38, "no", 7)], null, now);
  assert.ok("trade" in r);
  assert.equal(r.postAt, T + 0.5 * H);
  assert.equal(r.trade.entryAt, T + 3 * H, "the fill time");
  assert.equal(r.trade.exitAt, T + 28 * H, "the snap is skipped; the mark 25 h after the fill exits");
  const y = r.trade.yes;
  assert.equal(y.paid, 0.4);
  assert.ok(Math.abs(y.net - (0.55 - feeAt("kalshi", 0.55) - 0.4 - makerFeeAt("kalshi", 0.4))) < 1e-12);
  assert.equal(y.size, 7);
  assert.equal(r.trade.no.net, 0, "the other side's order never filled: it pays and earns nothing");
  // No tick within 60 minutes; not filled; settled when there is no exit quote.
  assert.deepEqual(makerTradeOf(unit, [q(2, 0.4, 0.42)], [], null, now), { dropped: "no tick within 60 min", posted: false });
  assert.deepEqual(makerTradeOf(unit, [q(0.5, 0.4, 0.42)], [p(3, 0.41, "no")], null, now), { dropped: "not filled", posted: true });
  const s = makerTradeOf(unit, [q(0.5, 0.4, 0.42)], [p(3, 0.38, "no")], true, now);
  assert.ok("trade" in s && s.trade.settled && s.trade.yes.value === 1 && s.trade.yes.feeOut === 0);
  assert.deepEqual(makerTradeOf(unit, [q(0.5, 0.4, 0.42)], [], null, T + 5 * H), { dropped: "fill not due", posted: true });
});

test("scoreMaker: bets14's cells renamed KM and PM, with the fill share and the wait", () => {
  const units = [unit, { ...unit, outcome: "E-B" }, { ...unit, outcome: "E-C" }];
  const quotesOf = (_v: string, o: string) => (o === "E-C" ? [] : [q(0.5, 0.4, 0.42), q(30, 0.5, 0.52)]);
  const printsOf = (_v: string, o: string) => (o === "E-A" ? [p(2.5, 0.39, "no")] : []);
  const s = scoreMaker(units, quotesOf, printsOf, () => null, T + 200 * H, 3, { draws: 10 });
  assert.deepEqual(s.cells.map((c) => c.cell), ["KM", "PM"]);
  assert.equal(s.cells[0].units, 1);
  assert.equal(s.cells[0].posted, 2);
  assert.equal(s.cells[0].fillShare, 0.5);
  assert.equal(s.cells[0].fillWaitMinutesP50, 120);
  assert.deepEqual(s.dropped, { "no tick within 60 min": 1, "not filled": 1, "fill not due": 0, "no exit": 0, "exit not due": 0 });
  assert.equal(s.cells[0].before, "too few to tell");
});

async function seed(sql: Awaited<ReturnType<typeof migratedDb>>, at: number, event: string, outcome: string, news: string, ticks: ReadonlyArray<readonly [number, number, number]>, prints: ReadonlyArray<readonly [number, number, "yes" | "no"]>) {
  const iso = (ms: number) => new Date(ms).toISOString();
  await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, $2, $3::timestamptz)`, [event, news, iso(at)]);
  await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, $3, $4, 1, 'yes', 'r', $5::timestamptz)`, [event, outcome, news, MODEL, iso(at + 0.1 * H)]);
  for (const [dt, bid, ask] of ticks) await sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size) values ('kalshi', $1, $2::timestamptz, $3, $4, 3, 4) on conflict do nothing`, [outcome, iso(at + dt * H), bid, ask]);
  for (const [i, [dt, price, taker]] of prints.entries()) await sql.query(`insert into bet_trades (venue, id, trade_id, at, yes_price, size, taker_side) values ('kalshi', $1, $2, $3::timestamptz, $4, 2, $5)`, [outcome, `${outcome}-${i}`, iso(at + dt * H), price, taker]);
}

test("the job: a dry run counts posts and taped markets and writes nothing; the history is scored once and kept; the forward part waits", async () => {
  const sql = await migratedDb();
  await seed(sql, T, "E1", "E1-A", "a", [[0.5, 0.4, 0.42], [30, 0.6, 0.62]], [[2, 0.39, "no"]]);
  await seed(sql, T + 24 * H, "E2", "E2-A", "b", [[0.5, 0.4, 0.42], [30, 0.6, 0.62]], []);
  await seed(sql, T + 48 * H, "E3", "E3-A", "c", [[3, 0.4, 0.42]], [[4, 0.3, "no"]]);
  const now = MAKER.historyBefore + 80 * H;
  const dry = await runMakerEntry(sql, { now, dry: true });
  assert.equal(dry.answer, null);
  assert.match(dry.note, /dry run: history not scored; 3 yes\/no stances, 3 units \(kalshi 3\) on 3 events; 2 units \(kalshi 2\) have a tick to post at within 60 minutes of T; 1 units \(kalshi 1\) have any tape print in the 24 hours after it/);
  assert.doesNotMatch(dry.note, /¢|net|mean|fill share/i, "no return is printed on a dry run");
  assert.equal(((await sql.query(`select count(*)::int as n from kv where key like 'weak2-%'`)) as Array<{ n: number }>)[0].n, 0);
  const first = await runMakerEntry(sql, { now });
  assert.equal(first.already, false);
  assert.equal(first.answer!.registerId, MAKER_IDS.history);
  assert.equal(first.answer!.scored.cells[0].units, 1);
  assert.equal(first.answer!.scored.cells[0].posted, 2);
  assert.equal(first.answer!.scored.dropped["not filled"], 1);
  assert.equal(first.answer!.scored.dropped["no tick within 60 min"], 1);
  const again = await runMakerEntry(sql, { now: now + H });
  assert.equal(again.already, true, "never re-scored");
  const fwd = await runMakerEntry(sql, { now, part: "forward" });
  assert.match(fwd.note, /judged once on or after 2027-06-30/);
  assert.equal(((await sql.query(`select count(*)::int as n from kv where key = $1`, [MAKER_KEYS.forward])) as Array<{ n: number }>)[0].n, 0);
});

test("the route serves it as a cron-secret, window-only mode of /api/bets14, and nothing schedules it", () => {
  const route = src("src/routes/api/bets14.ts");
  assert.match(route, /mode !== "maker-entry"/);
  assert.ok(route.indexOf("tickWindowOpen") < route.indexOf("runMakerEntry"), "the window is checked first");
  for (const wf of ["bets-grade.yml", "collect.yml"]) {
    let text = "";
    try {
      text = src(`.github/workflows/${wf}`);
    } catch {
      continue;
    }
    assert.doesNotMatch(text, /maker-entry/);
  }
});
