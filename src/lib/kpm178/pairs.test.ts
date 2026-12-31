// kpm178: the call-off line on a board's BUY that is two bets and on a kept set of bets, on made-up rows and an in-memory Postgres.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MarketBoard } from "../bets-board.server.ts";
import { madeRow, partOf } from "../kpm164/made-up.ts";
import { RULES_SHOWN } from "../kpm177/label.ts";
import { migratedDb } from "../test-pglite.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";

tsxImports();
const { MarketLine } = await import("../../components/bet-board.tsx");
const { boardWithCallOffs, setWhole, withCallOffs } = await import("../kpm177/whole.server.ts");

const NOW = Date.now(), AT = new Date(NOW - 5 * 60_000).toISOString(), CLOSES = new Date(NOW + 20 * 86_400_000).toISOString();
const quote = { price: 0.46, bid: 0.44, ask: 0.46, seenAt: AT, closesAt: CLOSES, bidSize: 90, askSize: 90, feeRate: null };
const edge = (kind: string, other: { venue: string; id: string } | null) => ({ kind, side: "yes", edge: 0.03, cost: 0.47, contracts: 10, reason: "A made-up reason.", flags: [], tested: false, record: "not tested yet", other: other ? { ...other, side: "no", price: 0.48, cost: 0.5 } : null });
const buy = (kind: string, other: { venue: string; id: string } | null) => ({ call: "BUY YES", kind, edge: 0.03, reason: "A made-up reason.", record: "not tested yet", flags: [], edges: [edge(kind, other)] });
const row = (id: string, verdict: unknown) => ({ venue: "kalshi", id, eventId: "E", event: "Will the ferry run?", outcome: "Yes", category: "Other", subject: "other", url: "", exclusive: false, volumeDay: 10, volume: 100, dollarsDay: 5, spread: 0.02, spreadAfterFees: 0.05, cal: null, other: null, openInterest: null, ...quote, verdict });
const board = () => {
  const rows = [row("CROSS", buy("cross", { venue: "polymarket", id: "pm1" })), row("STEP", buy("ladder", { venue: "kalshi", id: "STEP2" })), row("ONE", buy("cheap", null)), row("NONE", { call: "NO BET", kind: null, edge: null, reason: "", record: "", flags: [], edges: [edge("cross", { venue: "polymarket", id: "pm1" })] })];
  return { venue: "kalshi", rows, lead: { movers: [rows[0]], fresh: [], closing: [], volume: [rows[2], rows[1]], setAside: 3 }, picks: { rows: [], tests: [] }, total: 4 } as unknown as MarketBoard;
};
type Db = Awaited<ReturnType<typeof migratedDb>>;
const rule = (sql: Db, venue: string, id: string, text: string, event = "") => Promise.all([
  sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, volume, closes_at, url, seen_at) values ($1,$2,$3,'Made up','Yes','Other',0.4,1,1,$4,'',now())", [venue, id, event, CLOSES]),
  sql.query("insert into bet_rules (venue, id, rule) values ($1,$2,$3)", [venue, id, text]),
]);
const OFF = "If the event is cancelled, this market will resolve to No.";

test("a board: only a BUY that is two bets gets the line, only while kpm177's switch is on, and nothing else changes", async () => {
  const sql = await migratedDb(), was = board();
  await rule(sql, "kalshi", "CROSS", OFF);
  await rule(sql, "kalshi", "STEP", OFF);
  await rule(sql, "kalshi", "STEP2", OFF);
  assert.equal(await boardWithCallOffs(sql, was), was);
  await setWhole(sql, true);
  const now = await boardWithCallOffs(sql, was), line = Object.fromEntries(now.rows.map((r) => [r.id, r.callOff]));
  assert.match(line.CROSS ?? "", /^These are two bets\. .*Kalshi's rule: .*resolve to No\..*We hold no rule from Polymarket for this bet\./);
  assert.match(line.STEP ?? "", /^These are two bets on Kalshi, each with a rule of its own\. Their rules: /);
  assert.equal(line.STEP?.match(/resolve to No\./g)?.length, 1, "the same sentence in both rules is said once");
  assert.deepEqual([line.ONE, line.NONE], [undefined, undefined]);
  assert.deepEqual([now.lead.movers[0]?.callOff, now.lead.volume[0]?.callOff, now.lead.volume[1]?.callOff], [line.CROSS, undefined, line.STEP]);
  assert.deepEqual(JSON.parse(JSON.stringify(now, (k, v: unknown) => (k === "callOff" ? undefined : v))), JSON.parse(JSON.stringify(was)));
});

test("an opened row of a board shows the line, and is the row of before without it", () => {
  const draw = (r: unknown) => renderToStaticMarkup(h(MarketLine as unknown as ComponentType<Record<string, unknown>>, { row: r, open: true, onToggle: () => {} }));
  const r = board().rows[0], was = draw(r), now = draw({ ...r, callOff: "Made-up line." });
  assert.doesNotMatch(was, /If the event is called off/);
  assert.match(wordsOf(now), /If the event is called off: Made-up line\./);
  assert.equal(now.replace(/<p class="mt-1 text-sm"><span class="font-medium">If the event is called off.*?<\/p>/, ""), was);
});

test("a kept set: one site's own rule where the question is known, both rules across the sites, and no row changes", async () => {
  const sql = await migratedDb();
  await rule(sql, "kalshi", "EV-A", OFF, "KXFERRY-31");
  await rule(sql, "polymarket", "pm9", OFF);
  const set = (key: string, venue: "kalshi" | "polymarket", url: string) => ({ ...madeRow({ key, type: "lock-in", event: key, leg: { venue, side: "yes", id: "", url, price: 90, fee: 0, cost: 90, size: null, quoteAt: AT, ageMin: 5 }, set: { outlay: 90, pays: 95, legs: ["A: x", "B: x", "C: x"] } }) });
  const rows = [set("lock-in:set:field-yes:one", "kalshi", "https://kalshi.com/markets/kxferry/ferry/kxferry-31"), set("lock-in:set:field-yes:two", "polymarket", "https://polymarket.com/event/ferry"), set("lock-in:set:cross:three", "kalshi", ""), set("lock-in:set:cross:four", "kalshi", "")];
  const part = partOf(rows), pairs = { "lock-in:set:cross:three": { kalshi: "none", polymarket: "pm9" } };
  assert.equal(await withCallOffs(sql, part, pairs), part);
  await setWhole(sql, true);
  const { callOffs = {}, ...rest } = await withCallOffs(sql, part, pairs);
  assert.deepEqual(rest, part);
  assert.match(callOffs["lock-in:set:field-yes:one"] ?? "", /^These are 3 bets on Kalshi, .*The rule of one of them: .*resolve to No\./);
  assert.match(callOffs["lock-in:set:field-yes:two"] ?? "", /^These are 3 bets on Polymarket, .*We have not looked up their rules for this line\./);
  assert.match(callOffs["lock-in:set:cross:three"] ?? "", /We hold no rule from Kalshi for this bet\. Polymarket's rule: /);
  assert.equal(callOffs["lock-in:set:cross:four"], undefined, "a pair whose two listings are not known gets no line");
});

test("'Rules as listed' says when it stops, at the length the server cuts it to", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"), cuts = [...read("../bets-board.server.ts").matchAll(/out\.rules = .*\.slice\(0, (\d+)\)/g)].map((m) => Number(m[1]));
  assert.deepEqual(cuts, [RULES_SHOWN, RULES_SHOWN]);
  assert.match(read("../../components/bet-board.tsx"), /x\.rules\.length >= RULES_SHOWN \? .*This text stops at/);
});
