// bets14: the bet-stance trade after costs (register 2026-12-23-bets14-stance-first-seen-history and -forward). Pure
// rules on made-up stances and quotes, the results script's correction, the job end to end against an in-memory
// Postgres with every migration (no network), and the surfaces.
//   node --experimental-strip-types --test src/lib/bets14/bets14.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { IDS, MODEL, RULE, clustered, firstQuote, placeboT, recordView, rng, scoreCell, tradeOf, unitsOf, upperTail, type Quote, type StanceRow, type Trade, type Unit } from "./stance-edge.ts";
import { feeAt } from "../outside-ledger.ts";
import { migratedDb } from "../test-pglite.ts";
import { KEYS, runStanceJob } from "./stance-edge.server.ts";
import { bh, resultOf, wordOf } from "../../../scripts/bets14-results.mjs";

const H = 3_600_000;
const root = new URL("../../../", import.meta.url);
const src = (p: string) => readFileSync(new URL(p, root), "utf8");
const register = (JSON.parse(src("research/register.json")) as { entries: Array<Record<string, unknown>> }).entries;

test("both entries are registered, in their own family, before this code, with the expected answer written first", () => {
  const h = register.find((e) => e.id === IDS.history) as Record<string, string> | undefined;
  const f = register.find((e) => e.id === IDS.forward) as Record<string, string> | undefined;
  assert.ok(h && f);
  assert.equal(h.family, "bets14-2026-12-23");
  assert.match(h.why, /NO EDGE AFTER COSTS/);
  assert.match(h.data, /the later of sent_links\.first_seen and sent_bet_stance\.scored_at/);
  assert.match(h.passRule, /at least 60 events in each half/);
  assert.match(h.passRule, /clustered t >= 2\.0/);
  assert.match(h.passRule, /more than 5% of placebo draws/);
  assert.match(f.data, /T at or after 2026-12-24T00:00Z/);
  assert.equal(Date.parse(`${h.registeredAt.replace("Z", ":00Z")}`), RULE.historyBefore);
  assert.equal(RULE.forwardFrom, Date.parse("2026-12-24T00:00:00Z"));
  assert.equal(RULE.judgeOn, "2027-06-30");
  assert.equal(RULE.minEventsHalf, 60);
  assert.equal(RULE.placeboSeed, 20261223);
});

const T0 = RULE.historyBefore - 10 * 24 * H;
const row = (over: Partial<StanceRow>): StanceRow => ({ venue: "kalshi", event: "E1", outcome: "E1-A", news: "n1", stance: "yes", seen: T0, scored: T0, ...over });
const q = (at: number, bid: number, ask: number, from: Quote["from"] = "tick", sizes: [number | null, number | null] = [null, null]): Quote => ({ at, bid, ask, bidSize: sizes[0], askSize: sizes[1], from });

test("units: one per event, outcome and day of T; the first yes/no story; T is the later of seen and scored", () => {
  const us = unitsOf([
    row({ news: "b", seen: T0 + 2 * H }),
    row({ news: "a", seen: T0 + 1 * H, scored: T0 + 3 * H, stance: "no" }),
    row({ news: "c", seen: T0 + 2.5 * H, stance: "neutral" }),
    row({ news: "d", outcome: "", seen: T0 }),
    row({ news: "e", seen: T0 + 30 * H }),
  ]);
  assert.equal(us.length, 2);
  assert.equal(us[0].news, "b", "a's stance was known only at 3 h, after b's at 2 h");
  assert.equal(us[0].side, "yes");
  assert.equal(us[0].known, T0 + 2 * H);
  assert.equal(us[1].day, new Date(T0 + 30 * H).toISOString().slice(0, 10));
});

test("entry at the first two-sided quote at or after T (ask of the side), exit a day on at the bid, fees both legs", () => {
  const u: Unit = unitsOf([row({ seen: T0 })])[0];
  const quotes = [q(T0 - H, 0.4, 0.42), q(T0 + 0.5 * H, 0, 0.5), q(T0 + H, 0.5, 0.53, "tick", [10, 25]), q(T0 + 20 * H, 0.6, 0.62), q(T0 + 25 * H, 0.58, 0.6)];
  const r = tradeOf(u, quotes, null, T0 + 100 * H);
  assert.ok("trade" in r);
  const t = r.trade;
  assert.equal(t.entryAt, T0 + H, "the stale quote before T and the one-sided quote are skipped");
  assert.equal(t.exitAt, T0 + 25 * H, "the exit is at least 24 h after the entry");
  assert.equal(t.yes.paid, 0.53);
  assert.equal(t.yes.value, 0.58);
  assert.ok(Math.abs(t.yes.net - (0.58 - feeAt("kalshi", 0.58) - 0.53 - feeAt("kalshi", 0.53))) < 1e-12);
  assert.equal(t.yes.size, 25, "a Yes buy takes the ask's size");
  assert.ok(Math.abs(t.no.paid - 0.5) < 1e-12 && Math.abs(t.no.value - 0.4) < 1e-12, "No: 1 - bid in, 1 - ask out");
  assert.equal(t.no.size, 10);
  // Gross is mid to mid.
  assert.ok(Math.abs(t.yes.gross - (0.59 - 0.515)) < 1e-12);
});

test("no exit quote: settlement when the result is stored, else waiting or dropped; no entry within 24 h is dropped", () => {
  const u: Unit = unitsOf([row({ seen: T0 })])[0];
  const quotes = [q(T0 + H, 0.5, 0.53)];
  const s = tradeOf(u, quotes, true, T0 + 100 * H);
  assert.ok("trade" in s && s.trade.settled && s.trade.yes.value === 1 && s.trade.yes.feeOut === 0 && s.trade.no.value === 0);
  const w = tradeOf(u, quotes, null, T0 + 30 * H);
  assert.ok("dropped" in w && w.dropped === "exit not due");
  const d = tradeOf(u, quotes, null, T0 + 60 * H);
  assert.ok("dropped" in d && d.dropped === "no exit");
  const late = tradeOf(u, [q(T0 + 25 * H, 0.5, 0.53)], null, T0 + 100 * H);
  assert.ok("dropped" in late && late.dropped === "no entry quote");
  assert.equal(firstQuote([q(1, 0.1, 0.2), q(5, 0.1, 0.2)], 2, 4), null);
});

test("clustered SE: CR1 by event, and a single event has no SE", () => {
  const c = clustered([{ g: "a", x: 1 }, { g: "a", x: 3 }, { g: "b", x: -1 }, { g: "c", x: 1 }]);
  // mean 1; group sums of deviations: a 2, b -2, c 0; se = sqrt(3/2 * 8) / 4.
  assert.equal(c.mean, 1);
  assert.ok(Math.abs((c.se ?? 0) - Math.sqrt(1.5 * 8) / 4) < 1e-12);
  assert.equal(clustered([{ g: "a", x: 1 }, { g: "a", x: 2 }]).se, null);
  assert.ok(Math.abs(upperTail(1.96) - 0.025) < 1e-4 && Math.abs(upperTail(0) - 0.5) < 1e-7);
});

function synth(n: number, edge: number, seed = 7): Trade[] {
  const R = rng(seed);
  const out: Trade[] = [];
  for (let i = 0; i < n; i++) {
    const known = T0 + i * 6 * H;
    const side = R() < 0.5 ? "yes" : "no";
    const move = (R() - 0.5) * 0.1 + (side === "yes" ? edge : -edge);
    const u: Unit = { venue: "kalshi", event: `E${i % 150}`, outcome: `E${i % 150}-${i}`, day: new Date(known).toISOString().slice(0, 10), known, news: `n${i}`, side, category: "Sports" };
    const r = tradeOf(u, [q(known + H, 0.49, 0.51, "tick", [5, 7]), q(known + 26 * H, 0.49 + move, 0.51 + move)], null, Infinity);
    if ("trade" in r) out.push(r.trade);
  }
  return out;
}

test("scoring: no edge fails or is too few; a large edge meets the bar and survives the placebo", () => {
  const none = scoreCell("K24", synth(600, 0), { draws: 50 });
  assert.notEqual(none.before, "meets the bar before the correction");
  const big = scoreCell("K24", synth(600, 0.12), { draws: 50 });
  assert.equal(big.before, "meets the bar before the correction", big.reasons.join("; "));
  assert.ok((big.placebo.share ?? 1) <= 0.05);
  assert.ok([5, 6, 7].includes(big.capacity.medianContracts ?? 0), "sizes are 5 (a No buy takes the bid's) and 7 (a Yes buy the ask's)");
  assert.equal(big.capacity.share, 1);
  assert.ok(big.costMeanCents != null && big.costMeanCents > 2, "spread + two Kalshi fees");
  const few = scoreCell("K24", synth(40, 0.12), { draws: 10 });
  assert.equal(few.before, "too few to tell");
  // The placebo keeps each event-day's mix of sides.
  const t = placeboT(synth(200, 0), rng(1));
  assert.ok(t == null || Number.isFinite(t));
});

test("results script: the whole-register correction decides a cell that met its bar; K24 is the entry's word", () => {
  assert.deepEqual(bh([0.01, 0.04, 0.03]).map((x) => Math.round(x * 1e4) / 1e4), [0.03, 0.04, 0.04]);
  assert.equal(wordOf({ before: "meets the bar before the correction" }, 0.04), "passed");
  assert.equal(wordOf({ before: "meets the bar before the correction" }, 0.2), "did not pass");
  assert.equal(wordOf({ before: "too few to tell" }, 0.001), "too few to tell");
  const cell = (c: string, before: string, p: number) => ({ cell: c, before, p, units: 100, events: 80, meanCents: 1, t: 2.5, halves: { later: { meanCents: 0.5 } }, placebo: { reach: 0, draws: 200 }, reasons: [] });
  const answer = { registerId: IDS.history, scoredAt: "2026-12-24T00:05:00Z", scored: { cells: [cell("K24", "meets the bar before the correction", 0.006), cell("P24", "did not pass", 0.3)], dropped: {} } };
  const onePass = resultOf("history", answer, new Array(600).fill(1));
  assert.equal(onePass.verdict, "did not pass", "0.006 x 602 is far above 0.05");
  const alone = resultOf("history", answer, []);
  assert.equal(alone.verdict, "passed");
  assert.match(alone.headline, /Expected: no edge after costs/);
});

test("the record line names no side and says when the tests are judged", () => {
  const empty = recordView(null, null, null, null);
  assert.equal(empty.word, "not tested yet");
  assert.match(empty.line, /scored once on the stored history after the next deploy/);
  assert.match(empty.line, /judged 2027-06-30\. Not a pick\.$/);
  const kept = recordView({ scoredAt: "2026-12-24T00:05:00Z", scored: { cells: [{ cell: "K24", units: 300, events: 120, meanCents: -1.4, t: -2.1 }] } }, { graded: 12, waiting: 3, kalshi: { units: 10, events: 9, meanCents: -0.5, t: null }, firstGrade: "2026-12-25", judgeOn: "2027-06-30" }, { verdict: "did not pass" }, null);
  assert.equal(kept.word, "did not pass");
  assert.match(kept.line, /made −1\.4¢ a contract on Kalshi after the spread and fees \(300 trades on 120 events, t -2\.1\): did not pass\./);
  assert.match(kept.line, /Forward record: 12 graded, −0\.5¢ a contract on Kalshi so far/);
  assert.doesNotMatch(kept.line, /\b(buy|sell) (yes|no)\b/i);
});

async function seed(sql: Awaited<ReturnType<typeof migratedDb>>, at: number, event: string, outcome: string, news: string, stance: string) {
  const iso = (ms: number) => new Date(ms).toISOString();
  await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, $2, $3::timestamptz)`, [event, news, iso(at)]);
  await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, $3, $4, 1, $5, 'r', $6::timestamptz)`, [event, outcome, news, MODEL, stance, iso(at + 0.5 * H)]);
  for (const [dt, bid, ask] of [[-2, 0.4, 0.42], [1, 0.5, 0.52], [26, 0.6, 0.62]] as const) await sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size) values ('kalshi', $1, $2::timestamptz, $3, $4, 3, 4) on conflict do nothing`, [outcome, iso(at + dt * H), bid, ask]);
}

test("the job: dry run writes nothing; the history is scored once and kept; the forward record writes and grades paper rows", async () => {
  const sql = await migratedDb();
  // History: two stories before the registration, one after the forward start; another model's row is ignored.
  await seed(sql, RULE.historyBefore - 5 * 24 * H, "EH", "EH-A", "h1", "yes");
  await seed(sql, RULE.historyBefore - 4 * 24 * H, "EH2", "EH2-A", "h2", "no");
  await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id) values ('kalshi', 'EH', 'EH-A', 'h1', 'other-model', 1, 'no', 'r')`);
  const F = RULE.forwardFrom + 2 * H;
  await seed(sql, F, "EF", "EF-A", "f1", "yes");

  const dry = await runStanceJob(sql, { now: F + 3 * H, dry: true });
  assert.equal(dry.ran, false);
  assert.match(dry.history.note, /dry run: history not scored yet; 2 yes\/no stances, 2 units/);
  assert.equal(dry.history.answer, null);
  assert.equal(((await sql.query(`select count(*)::int as n from kv where key like 'bets14-%'`)) as Array<{ n: number }>)[0].n, 0);
  assert.equal(((await sql.query(`select count(*)::int as n from bet_stance_paper`)) as Array<{ n: number }>)[0].n, 0);

  const first = await runStanceJob(sql, { now: F + 3 * H });
  assert.equal(first.history.already, false);
  const k = first.history.answer!.scored.cells.find((c) => c.cell === "K24")!;
  assert.equal(k.units, 2);
  assert.equal(k.before, "too few to tell");
  assert.equal(first.forward.written, 1, "the forward unit's entry quote (1 h after T) is stored");
  assert.equal(first.forward.graded, 0);
  // Called again: the history is not re-scored, even with new rows.
  await seed(sql, RULE.historyBefore - 3 * 24 * H, "EH3", "EH3-A", "h3", "yes");
  const again = await runStanceJob(sql, { now: F + 30 * H });
  assert.equal(again.history.already, true);
  assert.equal(again.history.answer!.scored.cells.find((c) => c.cell === "K24")!.units, 2);
  assert.equal(again.forward.graded, 1, "the exit quote 26 h on is stored now");
  const [p] = (await sql.query(`select state, side, entry_ask, exit_bid, net from bet_stance_paper`)) as Array<{ state: string; side: string; entry_ask: number; exit_bid: number; net: number }>;
  assert.equal(p.state, "graded");
  assert.equal(p.side, "yes");
  assert.ok(Math.abs(p.net - (0.6 - feeAt("kalshi", 0.6) - 0.52 - feeAt("kalshi", 0.52))) < 1e-9);
  const tally = ((await sql.query(`select value from kv where key = $1`, [KEYS.tally])) as Array<{ value: { graded: number; firstGrade: string } }>)[0].value;
  assert.equal(tally.graded, 1);
  assert.ok(tally.firstGrade >= "2026-12-25");
  // Nothing judged before the judge day.
  assert.equal(((await sql.query(`select count(*)::int as n from kv where key = $1`, [KEYS.judged])) as Array<{ n: number }>)[0].n, 0);
});

test("surfaces: the route is a cron-secret job in its own function, the workflow warns, the news row and edge table show it", () => {
  const route = src("src/routes/api/bets14.ts");
  assert.match(route, /Bearer \$\{secret\}/);
  assert.match(route, /tickWindowOpen/);
  assert.match(src("src/lib/function-limits.ts"), /"\/api\/bets14"\] as const/);
  const wf = src(".github/workflows/bets-grade.yml");
  assert.match(wf, /api\/bets14\?mode=stance/);
  assert.match(wf, /::warning::bets14 stance answered/);
  assert.doesNotMatch(wf, /::error::bets14/);
  assert.equal((wf.match(/cron: /g) ?? []).length, 1, "no new schedule");
  assert.match(src("src/components/bet-media-sections.tsx"), /\{stance && stance\.balance\.word !== "none" && <StanceRecordLine \/>\}/);
  const pm = src("src/lib/pm-edge.ts");
  assert.ok(pm.includes(`id: "${IDS.history}"`) && pm.includes(`id: "${IDS.forward}"`));
  // Client code never imports the server module.
  assert.doesNotMatch(src("src/components/stance-record-line.tsx"), /\.server/);
  assert.match(src("migrations/0351_bets14_stance_paper.sql"), /create table if not exists bet_stance_paper/);
});
