// kpm2 (2026-12-30): a shown price carries its OWN read time. Every surface below is given prices read at different
// times; the test fails when one is drawn with another's.
//   node --experimental-strip-types --test src/lib/own-read-time.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "./test-tsx.ts";

tsxImports();
const { Question } = await import("../components/bets.tsx");
const { BestBets } = await import("../components/best-bets.tsx");
const { lineReads, readSpan, sameRead } = await import("./quote-age.ts");
const { shownBest } = await import("./best-bets-shown.ts");
const { buildBestBets } = await import("./best-bets.ts");
const { bestPickRows } = await import("./best-bets-record.ts");
const { withHot, leadLists } = await import("./bets-board.ts");
const { storedSpan, otherAge, ownStored } = await import("../components/bet-detail-words.ts");
const { migratedDb } = await import("./test-pglite.ts");
const { searchQuestions } = await import("./bets.server.ts");

const MIN = 60_000;
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * MIN).toISOString();
const draw = (c: unknown, props: Record<string, unknown>) => wordsOf(renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props)));

const question = (top: Array<Record<string, unknown>>) => ({ venue: "kalshi", key: "EV", title: "Who wins the seat?", url: "https://x", closesAt: new Date(NOW + 9e8).toISOString(), volumeDay: 900, volume: 5000, outcomes: top.length, exclusive: true, top });
const out = (id: string, outcome: string, price: number, at: string | null) => ({ id, outcome, other: "", price, bid: price - 0.01, ask: price + 0.01, change: null, at });
const rowProps = (row: unknown, more: Record<string, unknown> = {}) => ({ row, rank: 1, open: false, onToggle: () => {}, watched: false, onWatch: () => {}, stored: false, ...more });

test("Questions: the age on a row is the shown outcome's, and a runner-up read at another time says its own", () => {
  const words = draw(Question, rowProps(question([out("A", "Alice", 0.6, ago(180)), out("B", "Bob", 0.3, ago(12))])));
  assert.match(words, /Kalshi stale: as of 3 hours ago/);
  assert.match(words, /then Bob 30% · as of 12 min ago/);
  // The same row with the two times exchanged must say the other thing.
  const turned = draw(Question, rowProps(question([out("A", "Alice", 0.6, ago(12)), out("B", "Bob", 0.3, ago(180))])));
  assert.match(turned, /Kalshi as of 12 min ago/);
  assert.match(turned, /then Bob .*as of 3 hours ago/);
  // Read together: one age is enough.
  const one = draw(Question, rowProps(question([out("A", "Alice", 0.6, ago(12)), out("B", "Bob", 0.3, ago(13))])));
  assert.equal(one.match(/as of/g)?.length, 1);
});

test("Questions: a live row says live, and a time that is not stored is never made up", () => {
  assert.match(draw(Question, rowProps(question([out("A", "Alice", 0.6, ago(180)), out("B", "Bob", 0.3, ago(180))]), { live: true })), /live/);
  const unknown = draw(Question, rowProps(question([out("A", "Alice", 0.6, null), out("B", "Bob", 0.3, ago(1))])));
  assert.doesNotMatch(unknown, /Kalshi (stale: |late: )?as of/);
});

test("the question search gives each outcome its own time, not the newest in the list", async () => {
  const sql = await migratedDb();
  const add = (id: string, outcome: string, price: number, at: string) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, seen_at)
       values ('kalshi', $1, 'EV', 'Who wins the seat?', $2, 'Politics', $3::float8, $3::float8 - 0.01, $3::float8 + 0.01, 50000, 90000, $4, 'https://x', true, '', '', $5)`,
      [id, outcome, price, new Date(NOW + 5 * 86400_000).toISOString(), at],
    );
  await add("A", "Alice", 0.6, ago(180));
  await add("B", "Bob", 0.3, ago(12));
  const page = await searchQuestions(sql, {});
  const top = page.rows[0].top;
  for (const [id, min] of [["A", 180], ["B", 12]] as const) assert.ok(Math.abs(Date.parse(top.find((o) => o.id === id)!.at!) - Date.parse(ago(min))) < 1000, id);
});

test("line and span rules", () => {
  const top = [{ id: "A", at: ago(100) }, { id: "B", at: ago(98) }, { id: "C", at: ago(10) }];
  assert.deepEqual(lineReads("A", ["B"], top), { at: ago(100), nextAt: null, nextUnknown: false });
  assert.deepEqual(lineReads("C", ["A", "B"], top), { at: ago(10), nextAt: ago(100), nextUnknown: false });
  assert.deepEqual(lineReads("A", ["Z"], top), { at: ago(100), nextAt: null, nextUnknown: true });
  assert.deepEqual(readSpan([ago(3), ago(90), null]), { from: ago(90), to: ago(3) });
  assert.deepEqual(readSpan([ago(3), ago(4)]), { from: ago(4), to: null });
  assert.equal(readSpan([null]), null);
  assert.equal(sameRead(null, null), false);
});

test("an opened question: each stored outcome its own time, and the other exchange's price is never 'now'", () => {
  const detail = { storedAt: "2026-12-30 01:00", storedTo: "2026-12-30 04:00", at: "2026-12-30 01:00" };
  assert.equal(ownStored({ storedAt: "2026-12-30 04:00" }, detail), "2026-12-30 04:00");
  assert.match(storedSpan(detail), /^between .+ and .+; each outcome shows its own time$/);
  assert.equal(otherAge(ago(95), NOW), "2 hours ago");
  assert.equal(otherAge(null, NOW), "at a time not known");
});

// ---- Best bets
const fact = (venue: "kalshi" | "polymarket", id: string, bid: number, ask: number, seenAt: string) => ({
  venue, id, eventId: `E${id}`, event: "Will the bill pass?", outcome: "", other: "", price: (bid + ask) / 2, bid, ask, bidSize: 900, askSize: 900, feeRate: venue === "kalshi" ? null : 0, settles: "Congress.gov", rules: "Resolves per Congress.gov.",
  closesAt: new Date(NOW + 5 * 86400_000).toISOString(), url: "https://x", seenAt, dollarsDay: 9000, changeDay: 0,
});
const built = (kalshiAge: number, polyAge: number, at = NOW) =>
  buildBestBets({ pairs: [{ key: "bill", kalshi: fact("kalshi", "K", 0.38, 0.4, ago(kalshiAge)), polymarket: fact("polymarket", "P", 0.6, 0.62, ago(polyAge)) }], flags: [], outside: [], moved: [], media: new Map(), locks: [], facts: new Map(), paths: new Map() } as never, at);

test("Best bets: a list worked out 30 minutes ago says each quote's age now, not its age then", () => {
  const part = built(32, 31, NOW - 30 * MIN);
  assert.ok(part.rows.length > 0);
  assert.equal(Math.round(part.rows[0].leg.ageMin as number) <= 2, true, "the stored age is the one at build time");
  const words = draw(BestBets, { part });
  assert.match(words, /quote 3[12] min ago/);
  assert.doesNotMatch(words, /[^r] quote [12] min ago/);
});

test("Best bets: a pair whose price is past the limit is said with both ages, not ranked; the record's rows are untouched", () => {
  const part = built(90, 2);
  const before = JSON.stringify(bestPickRows(part, "2026-12-30", NOW));
  const shown = shownBest(part, NOW);
  assert.ok(part.rows.length > 0);
  assert.equal(shown.part.rows.length, 0);
  assert.equal(shown.aged.length, part.rows.length);
  assert.match(shown.aged[0].why, /Kalshi's price is 90 min old, Polymarket's 2 min old/);
  assert.equal(shown.part.header.lockIns, 0);
  assert.match(shown.part.header.line, /^No true lock-in right now; /);
  assert.match(shown.part.header.line, /; 0 price savings; /);
  assert.equal(JSON.stringify(bestPickRows(part, "2026-12-30", NOW)), before);
  assert.match(draw(BestBets, { part }), /not ranked, because a price is over 45 minutes old/);
});

// ---- the boards
test("a newer price laid over a row does not keep the older price's day move beside it", () => {
  const r = { ...fact("kalshi", "K", 0.52, 0.54, ago(120)), category: "Politics", volumeDay: 90000, openInterest: null, changeDay: 0.27, changeHour: null, listedAt: null, matchKey: "", exclusive: false };
  const hot = new Map([["kalshi|K", { price: 0.45, bid: 0.44, ask: 0.46, at: ago(1) }]]);
  const [now] = withHot([r], hot as never);
  assert.equal(now.price, 0.45);
  assert.equal((now as { storedPrice?: number }).storedPrice, 0.53);
  assert.equal(leadLists([r] as never, NOW).movers.length, 1);
  assert.equal(leadLists([now] as never, NOW).movers.length, 0);
});
