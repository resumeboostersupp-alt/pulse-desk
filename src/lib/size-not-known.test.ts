// kpm2-d: no money figure where the shares on offer were never read, and the count of Kalshi's catch-all rules.
//   node --experimental-strip-types --test src/lib/size-not-known.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fromGapLog, lockedHeadline } from "./mispriced.ts";
import { tsxImports } from "./test-tsx.ts";

tsxImports();
const { LockedPanel } = await import("../components/bet-wrong.tsx");
const { BetGapsPanel } = await import("../components/bet-gaps.tsx");
const html = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props));
const now = Date.now();
const at = new Date(now - 60_000).toISOString();

test("a set whose size is not known shows no money and no green", () => {
  const rows = fromGapLog([{ key: "field|polymarket|9", kind: "field", label: "Who wins the cup?", url: "", profit: 9, outlay: 300 }], at, {}, undefined, now);
  const part = { rows, headline: lockedHeadline(rows), cash: null, log: null, related: { liveAt: null, note: "", looked: { deadlineGroups: 0, thresholdGroups: 0, fields: 0 }, stored: 0, asked: 0, setAside: 0, incomplete: 0 } };
  const out = html(LockedPanel, { part });
  assert.match(out, /size not known/);
  assert.doesNotMatch(out, /\$9|\$300|text-up|locks? in money right now/);
  const kalshi = fromGapLog([{ key: "field|kalshi|KX-A", kind: "field", label: "K", url: "", profit: 9, outlay: 300 }], at, {}, undefined, now);
  assert.match(html(LockedPanel, { part: { ...part, rows: kalshi, headline: lockedHeadline(kalshi) } }), /\$9/);
});

test("the bids table gives cents only once the shares behind the bids were read", () => {
  const live = { legs: 3, bids: 1.2, fees: 0.02, net: 0.18, outlay: 1.82, net1: 0.18, outlay1: 1.82, contracts: 1, atSets: null };
  const field = (venue: string, sets: number | null) => ({ venue, event: `${venue} cup`, url: "", outcomes: 3, bids: 1.2, gap: 0.2, net: 0.18, volumeDay: 5, closesAt: null, ids: ["a"], live: { ...live, sets } });
  const gaps = (fields: unknown[]) => ({ ladders: [], laddersChecked: 0, cross: [], paired: 0, gapped: 0, netted: 0, tooWide: 0, fields, fieldsChecked: 1, liveAt: at, liveChecked: 0, liveNote: "", books: null, at, cash: null, log: null });
  const poly = html(BetGapsPanel, { gaps: gaps([field("polymarket", null)]), open: true, onToggle: () => {}, onReload: () => {} });
  assert.match(poly, /over 100, size not known/);
  assert.doesNotMatch(poly, /\+18\.0¢/);
  assert.match(html(BetGapsPanel, { gaps: gaps([field("kalshi", 40)]), open: true, onToggle: () => {}, onReload: () => {} }), /\+18\.0¢/);
});

test("the count of catch-all rules reads stored rows only, and gives the refused wordings", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const sql = await migratedDb();
  const { catchAllRules } = await import("./mispriced.server.ts");
  const add = async (id: string, outcome: string, rule: string | null) => {
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, url, exclusive, seen_at) values ('kalshi', $1, 'E', 'Who?', $2, '', 0.5, 0.4, 0.6, 1, now() + interval '9 days', '', true, now())`, [id, outcome]);
    if (rule) await sql.query(`insert into bet_rules (venue, id, rule) values ('kalshi', $1, $2)`, [id, rule]);
  };
  await add("A", "Other", "If a person not listed wins, then the market resolves to Yes.");
  await add("B", "Other", "If Other is the top film, then the market resolves to Yes.");
  await add("C", "The Field", "If Other is the top film, then the market resolves to Yes.");
  await add("D", "Someone else", null);
  await add("E", "Otherwise", "x");
  await add("F", "Alice", "If a person not listed wins, then the market resolves to Yes.");
  const got = await catchAllRules(sql);
  assert.deepEqual([got.labelled, got.withRule, got.accepted, got.refused], [4, 3, 1, 2]);
  assert.deepEqual(got.refusedRules, ["If Other is the top film, then the market resolves to Yes."]);
});
