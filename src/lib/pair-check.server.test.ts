// kpm5: a pair across the two exchanges that the rule check does not accept as one bet is never called a lock-in.
//   node --experimental-strip-types --test src/lib/pair-check.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import { buildBest } from "./best-bets.server.ts";
import { heldSets, type BestBetsPart } from "./best-bets.ts";
import { fromGapLog, lockedHeadline, splitLocked } from "./mispriced.ts";
import { notLockIn } from "./pair-check.ts";
import { checkPairs, withPairChecks } from "./pair-check.server.ts";
import { putWholeRules } from "./test-whole-rules.ts";
import { tsxImports } from "./test-tsx.ts";

tsxImports();
const { keptLocks, valueBoard } = await import("./bet-value.server.ts");
const { boardVerdicts, displayBoard, recordVerdicts } = await import("./bets-board.server.ts");
const { BestBets } = await import("../components/best-bets.tsx");
const { LockedPanel } = await import("../components/bet-wrong.tsx");
const html = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props));
const PROMISE = /whichever way it settles|locks? in \$|same settlement source and close within/;

const NOW = Date.now();
const DAY = 86400_000;
const day = (n: number) => new Date(NOW + n * DAY).toISOString();
const put = (sql: Sql, venue: string, id: string, key: string, bid: number, ask: number, settles: string, closes: string) =>
  sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
     values ($1, $2, $3, $4, $5, 'Politics', $6, $7, $8, 500000, 0, $9, 'https://x.example', $10, $11, $12, 300, 120, 0, false, now() - interval '1 minute')`,
    [venue, id, `EV-${venue}-${id.slice(2)}`, `Who wins the ${key} vote?`, key, (bid + ask) / 2, bid, ask, closes, key, venue === "kalshi" ? null : 0, settles],
  );

/** Three pairs the regular check kept as paying: one check accepts, one names no source on Polymarket, one closes a year apart. */
async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  for (const [name, source, closes] of [["Same", "AP", day(30)], ["Unnamed", "", day(30)], ["Later", "AP", day(402)]] as const) {
    await put(sql, "kalshi", `K-${name}`, name, 0.38, 0.4, "AP", day(30));
    await put(sql, "polymarket", `P-${name}`, name, 0.5, 0.52, source, closes);
    await putWholeRules(sql, name, `K-${name}`, `P-${name}`);
  }
  const gap = (name: string) => ({ question: `Who wins the ${name} vote?`, outcome: name, ids: { kalshi: `K-${name}`, polymarket: `P-${name}` }, kalshi: { event: `Who wins the ${name} vote?`, url: "k" }, polymarket: { event: "other words", url: "p" }, differs: null, flags: [], years: 0.1, live: { net: 0.08, yesAsk: 0.4, noCost: 0.5, fees: 0.02, walk: { profit: 8, outlay: 92 }, cash: 0.1 } });
  await sql.query(`insert into kv (key, value, at) values ('bet-gaps-last', $1::jsonb, now())`, [JSON.stringify({ liveAt: new Date(NOW).toISOString(), cross: [gap("Same"), gap("Unnamed"), gap("Later"), gap("Gone")] })]);
  return sql;
}

test("a kept pair is a lock-in in Best bets only when the rule check accepts it; the others are named with the reason", async () => {
  const sql = await seeded();
  const part = await buildBest(sql, [], NOW);
  const kept = part.rows.filter((r) => r.key.startsWith("lock-in:set:"));
  assert.deepEqual(kept.map((r) => r.outcome || r.name), ["Who wins the Same vote?: Same"]);
  assert.equal(kept[0].pairChecked, true);
  for (const r of part.rows.filter((x) => x.reason.type === "lock-in")) assert.match(r.name, /Same/);
  const apart = new Map((part.notLockIns ?? []).map((x) => [x.name.split(": ")[1], x.why]));
  assert.deepEqual([...apart.keys()].sort(), ["Gone", "Later", "Unnamed"]);
  assert.match(apart.get("Unnamed")!, /Polymarket's stored rule names no settlement source/);
  assert.match(apart.get("Later")!, /the two close 372 days apart/);
  assert.match(apart.get("Gone")!, /no longer on the stored list/);
  const page = html(BestBets, { part: { ...part, rows: [], total: 0 } });
  assert.match(page, /Not lock-ins: 3 pairs under \$1/);
  assert.match(page, /372 days apart/);
});

test("Today's opportunities and the event cards: the same rule, and no promise in words for a pair not accepted", async () => {
  const sql = await seeded();
  const b = await valueBoard(sql, { venue: "both" });
  assert.deepEqual(b.opportunities.filter((o) => o.kind === "lock-in set").map((o) => o.title), ["Who wins the Same vote?: Same"]);
  for (const name of ["Unnamed", "Later"]) {
    const o = b.opportunities.find((x) => x.kind === "cross gap" && x.title.includes(name));
    assert.ok(o, `${name} is still shown`);
    assert.match(o.detail, name === "Later" ? /close 372 days apart/ : /names no settlement source/);
    assert.doesNotMatch(o.detail, PROMISE);
    const card = b.cards.find((c) => c.title.includes(name));
    assert.ok(card?.money.length);
    assert.equal(b.verdicts?.[card.key]?.call ?? "NO BET", "NO BET", "no BUY rests on it");
    for (const m of card.money) {
      assert.notEqual(m.kind, "lock-in set");
      assert.match(m.text, /Not a lock-in\./);
      assert.ok(m.unsure);
      assert.doesNotMatch(m.text, PROMISE);
    }
  }
});

test("a list stored before pairs were checked is corrected when it is read", () => {
  const old = { v: 1, at: new Date(NOW).toISOString(), total: 2, note: null, header: { lockIns: 2, line: "2 true lock-ins; 0 outside-view gaps" }, setAside: [{ name: "Q: A", reason: "Cannot be shown to be the same bet: X." }], rows: ["Q: A", "Q: B"].map((name) => ({ key: `lock-in:set:cross:${name}`, name, setLegs: ["a", "b"], leg: { quoteAt: new Date(NOW).toISOString() }, reason: { type: "lock-in" } })) } as unknown as BestBetsPart;
  const seen = heldSets(old, NOW);
  assert.equal(seen.rows.length, 0);
  assert.equal(seen.header.lockIns, 0);
  assert.match(seen.header.line, /^No true lock-in right now/);
  assert.deepEqual(seen.notLockIns?.map((x) => x.why), ["Cannot be shown to be the same bet: X.", "The two listings' rules have not been set side by side here."]);
  assert.equal(old.rows.length, 2, "the stored list is not changed");
});

test("the list of provably wrong prices counts only accepted pairs, and the gaps list says why a pair is not", async () => {
  const sql = await seeded();
  const ids = ["Same", "Unnamed", "Later"].map((n) => ({ kalshi: `K-${n}`, polymarket: `P-${n}` }));
  const at = new Date(NOW).toISOString();
  const found = fromGapLog(ids.map((p) => ({ key: `cross|${p.kalshi}|${p.polymarket}`, kind: "cross", label: p.kalshi, url: "", profit: 8, outlay: 92 })), at, {}, undefined, NOW);
  const { rows, unsure } = splitLocked(found, await checkPairs(sql, ids, NOW));
  assert.deepEqual([rows.map((r) => r.title), unsure.map((r) => r.title)], [["K-Same"], ["K-Unnamed", "K-Later"]]);
  assert.equal(splitLocked(found, null).rows.length, 0, "a check that could not be read accepts nothing");
  const none = splitLocked(found, null);
  const page = html(LockedPanel, { part: { ...none, headline: lockedHeadline(none.rows), cash: null, log: null, related: { liveAt: null, note: "", looked: { deadlineGroups: 0, thresholdGroups: 0, fields: 0 }, stored: 0, asked: 0, setAside: 0, incomplete: 0 } } });
  assert.match(page, /3 pairs under \$1 that are not proof/);
  assert.doesNotMatch(page, /locks? in money right now/);
  const shown = await withPairChecks(sql, { cross: ids.map((x) => ({ ids: x })) }, NOW);
  assert.deepEqual(shown.cross.map((g) => (g as { unsure?: string | null }).unsure == null), [true, false, false]);
});

test("one exchange: two questions matched on their words are not a lock-in; one question's own outcomes and rungs are", async () => {
  assert.match(notLockIn({ kind: "deadline" }) ?? "", /matched on their words; their rules were not compared/);
  for (const kind of ["threshold", "ladder", "field-yes", "field-no"]) assert.equal(notLockIn({ kind }), null, kind);
  assert.ok(notLockIn({ kind: "cross" }), "a pair nobody checked is not accepted");
  const sql = await seeded();
  assert.equal((await keptLocks(sql, NOW)).filter((l) => !notLockIn(l)).length, 1);
});

test("the boards: no BUY rests on a pair not accepted, the reason is said, and the forward record's own verdicts stay", async () => {
  const sql = await seeded();
  const now = Date.now();
  const s = await displayBoard(sql, now);
  const said = boardVerdicts(s, null, now);
  const kept = recordVerdicts(s, null, now);
  assert.equal(said.get("kalshi|K-Same")?.call, kept.get("kalshi|K-Same")?.call, "an accepted pair is judged as before");
  for (const key of ["kalshi|K-Unnamed", "polymarket|P-Unnamed", "kalshi|K-Later"]) {
    assert.equal(kept.get(key)?.kind, "cross", `${key}: the registered rule is unchanged`);
    assert.equal(said.get(key)?.call, "NO BET");
    assert.match(said.get(key)?.reason ?? "", /under \$1 after fees, but this is not a lock-in\. (Not confirmed as the same bet|Not the same bet|Cannot be shown)/);
    assert.ok(!said.get(key)?.edges.some((e) => e.kind === "cross"));
  }
});
