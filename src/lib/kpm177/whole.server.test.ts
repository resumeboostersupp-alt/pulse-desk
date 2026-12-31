// kpm177 against an in-memory Postgres: the switch, what the bets run stores with it off and on, that every reader of the kept rule
// text gets what it got before, the two-site line, the card line, and the counts. Made-up bets; no request is made.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { BestBetsPart } from "../best-bets.ts";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { sixRows } from "../card20/made-up.ts";

aliasImports();
const { writeBetRules } = await import("../bets.server.ts"), { fromKalshi } = await import("../bets.ts"), { rulesOf } = await import("../card20/easy.server.ts");
const { setWhole, wholeOn, wholeStatus, withCallOffs, WHOLE_SWITCH_KEY } = await import("./whole.server.ts"), { shownTerms } = await import("./shown.server.ts");

const NOW = Date.now(), at = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
const MUST = "If the Bears win the Foxes vs Bears hockey game, then the market resolves to Yes.", MORE = "If this game is postponed, the market will remain open until the game has been completed. If the game is cancelled after it began, the leader is paid.";
const game = (series: string) => ({ event_ticker: `${series}-X`, series_ticker: series, title: "Bears vs Foxes", category: "Sports", markets: [{ ticker: `${series}-X-BEA`, status: "active", yes_sub_title: "Bears", yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", volume_24h_fp: "10", close_time: at(2), rules_primary: MUST, rules_secondary: MORE }] });
type Row = { id: string; rule: string; terms: Record<string, unknown> };
async function store(sql: Sql, points?: number): Promise<Row[]> {
  const all = ["KXNHLGAME", "KXDARTSMATCH"].flatMap((s) => fromKalshi(game(s), points));
  for (const b of all) await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, volume, closes_at, url, seen_at) values ($1,$2,$3,$4,$5,'Sports',0.41,10,10,$6,'',now()) on conflict (venue, id) do nothing`, [b.venue, b.id, b.eventId, b.event, b.outcome, b.closesAt]);
  await writeBetRules(sql, all);
  return (await sql.query(`select id, rule, terms from bet_rules order by id`)) as unknown as Row[];
}

test("off by default; on, only a card's game keeps more, and the rule text and kpm4's terms are the same; the row goes with its bet", async () => {
  const sql = await migratedDb();
  assert.equal(await wholeOn(sql), false);
  const before = await store(sql), after = await store(sql, NOW);
  assert.deepEqual(after.map((r) => r.rule), before.map((r) => r.rule));
  assert.deepEqual(after.map((r) => { const { more: _m, all: _a, ...t } = r.terms; return t; }), before.map((r) => r.terms));
  assert.deepEqual(after.map((r) => [r.id, r.terms.more ?? null, r.terms.all ?? null]), [["KXDARTSMATCH-X-BEA", null, null], ["KXNHLGAME-X-BEA", ["If the game is cancelled after it began, the leader is paid."], true]]);
  assert.equal(await writeBetRules(sql, fromKalshi(game("KXNHLGAME"), NOW)), 0, "an unchanged rule is not written again");

  const card = [{ venue: "kalshi", id: "KXNHLGAME-X-BEA" }] as Parameters<typeof rulesOf>[1], line = async () => (await rulesOf(sql, card)).lines["kalshi|KXNHLGAME-X-BEA"];
  const off = await line();
  assert.match(off!, /The part of the rule we hold from Kalshi does not say/);
  assert.doesNotMatch(off!, /leader is paid/);
  const shut = (await shownTerms(sql, "kalshi"))({ v: 1, more: ["x"], all: true });
  assert.deepEqual(shut, { v: 1 });
  await setWhole(sql, true);
  assert.equal(await wholeOn(sql), true);
  assert.match((await line())!, /leader is paid.* We read all of the rule shown with this bet on Kalshi\. We found nothing in it on overtime or a tie\./);
  assert.equal((await shownTerms(sql, "kalshi"))({ v: 1, must: MUST }, { rules_primary: MUST, rules_secondary: MORE })?.all, true);

  const s = await wholeStatus(sql) as { ok: boolean; on: boolean; failed: string | null; counts: Array<Record<string, unknown>> };
  assert.deepEqual([s.ok, s.on, s.failed], [true, true, null]);
  assert.deepEqual(s.counts.map((c) => [c.kind, c.stored, c.cut_at_400, c.read_whole, c.every_sentence, c.says_over, c.says_moved, c.says_off]), [["Sports: who wins", 2, 0, 2, 1, 0, 2, 1]]);
  await sql.query("delete from bets");
  await writeBetRules(sql, []);
  assert.equal((await sql.query("select 1 from bet_rules") as unknown[]).length, 0);
  assert.equal(WHOLE_SWITCH_KEY, "kpm177-whole-rules");
});

test("two bets on two sites get their line only while on; no row, order or amount changes", async () => {
  const sql = await migratedDb(), part: BestBetsPart = sixRows();
  assert.equal(await withCallOffs(sql, part), part);
  await setWhole(sql, true);
  const got = await withCallOffs(sql, part), { callOffs, ...rest } = got;
  assert.deepEqual(rest, part);
  assert.deepEqual(Object.keys(callOffs ?? {}), part.rows.filter((r) => r.second).map((r) => r.key));
  assert.match(Object.values(callOffs ?? {})[0] ?? "", /^These are two bets\. .*We hold no rule from Kalshi for this bet\. We hold no rule from Polymarket for this bet\./);
});

test("no record, grader or pair check reads the added fields: only this round's files name them", () => {
  const root = new URL("../", import.meta.url), files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f));
  const added = files.filter((f) => { const src = readFileSync(new URL(f, root), "utf8"); return /bet-terms|bet_rules/.test(src) && /terms\??\.(?:more|all)\b|\bt\.(?:more|all)\b|terms->>?'(?:more|all)'/.test(src); }).sort();
  assert.deepEqual(added, ["card20/rules.ts", "kpm177/points.ts", "kpm177/whole.server.ts", "plain/bet-terms-words.ts"]);
});
