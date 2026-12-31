// kpm182: an opened event card whose BUY is two bets says what the rules hold on a call-off, only while kpm177's switch is on; no card,
// verdict or order changes. Made-up cards on an in-memory Postgres.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ValueBoard } from "../bet-value.server.ts";
import { migratedDb } from "../test-pglite.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";

tsxImports();
const { Card } = await import("../../components/bet-value.tsx"), { setWhole, valueWithCallOffs } = await import("../kpm177/whole.server.ts");
const AT = new Date(Date.now() - 5 * 60_000).toISOString(), CLOSES = new Date(Date.now() + 20 * 86_400_000).toISOString();
const edge = (other: { venue: string; id: string } | null) => ({ kind: "cross", side: "yes", edge: 0.03, cost: 0.47, contracts: 10, reason: "A made-up reason.", flags: [], tested: false, record: "not tested yet", other: other ? { ...other, side: "no", price: 0.48, cost: 0.5 } : null });
const verdict = (call: string, marketId: string, other: { venue: string; id: string } | null) => ({ call, kind: "cross", edge: 0.03, reason: "A made-up reason.", record: "not tested yet", flags: [], edges: [edge(other)], outcome: "Yes", marketId });
const card = (key: string) => ({ key, venue: "kalshi", eventId: key, title: `Will the ferry ${key} run?`, subject: "Other", url: "", closesAt: CLOSES, exclusive: false, dollarsDay: 5, openInterest: null, outcomes: [], outcomeCount: 1, onBoth: false, seenAt: AT, pick: null, record: null, site: { state: "none" }, money: [], aged: [] });
const board = () => ({ venue: "kalshi", cards: ["A", "B", "C", "D"].map(card), paths: {}, readings: {}, verdicts: { A: verdict("BUY YES", "KA", { venue: "polymarket", id: "pm1" }), B: verdict("BUY YES", "KB", { venue: "kalshi", id: "KB2" }), C: verdict("BUY YES", "KC", null), D: verdict("NO BET", "KD", { venue: "polymarket", id: "pm1" }) } }) as unknown as ValueBoard;

test("only a card whose BUY is two bets gets the line, only while the switch is on, and the rest of the board is as it came", async () => {
  const sql = await migratedDb(), was = board();
  await sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, volume, closes_at, url, seen_at) values ('kalshi','KA','A','Made up','Yes','Other',0.4,1,1,$1,'',now())", [CLOSES]);
  await sql.query("insert into bet_rules (venue, id, rule) values ('kalshi','KA','If the event is cancelled, this market will resolve to No.')");
  assert.equal(await valueWithCallOffs(sql, was), was);
  await setWhole(sql, true);
  const { callOffs = {}, ...rest } = await valueWithCallOffs(sql, was);
  assert.deepEqual(rest, was);
  assert.deepEqual(Object.keys(callOffs), ["A", "B"]);
  assert.match(callOffs.A, /^These are two bets\. .*Kalshi's rule: .*resolve to No\..*We hold no rule from Polymarket for this bet\./);
  assert.match(callOffs.B, /^These are two bets on Kalshi, .*We hold no rule from Kalshi for these bets\./);
});

test("an opened card draws the line, and is the card of before without it", () => {
  const draw = (callOff?: string) => renderToStaticMarkup(h(Card as unknown as ComponentType<Record<string, unknown>>, { card: card("A"), paths: {}, showVenue: false, verdict: board().verdicts!.A, callOff }));
  const was = draw(), now = draw("Made-up line.");
  assert.doesNotMatch(was, /If the event is called off/);
  assert.match(wordsOf(now), /If the event is called off: Made-up line\./);
  assert.equal(now.replace(/<p class="mt-1 text-sm"><span class="font-medium">If the event is called off.*?<\/p>/, ""), was);
});

test("the line is added to the answer, never to the board that is kept", () => {
  const src = readFileSync(new URL("../bet-value.functions.ts", import.meta.url), "utf8");
  assert.ok(src.indexOf("m.keepBoard(sql, query.venue, board, timings)") < src.indexOf("return await told(board)"));
  assert.doesNotMatch(readFileSync(new URL("../bet-value.server.ts", import.meta.url), "utf8"), /valueWithCallOffs/);
});
