// kpm182: the count over the stored rules gives the same answer in one part, in many, and over several calls, as the one statement it
// replaces. The clock is made up: nothing here hangs on how fast the machine is.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { countOn, PARTS, type Part } from "./parts.server.ts";

aliasImports();
const { KIND, SAID, setWhole, WHOLE_COUNT_KEY, wholeStatus, WORDS } = await import("../kpm177/whole.server.ts");
const EVENTS = ["Bears vs Foxes", "Who wins the seat?", "Total goals: Bears vs Foxes o/u", "Spread"], CATS = ["Sports", "Politics", "", "Sports"], SAYS = ["If it ends in a tie, both are paid half.", "If postponed, it stays open.", "Overtime counts.", "If cancelled, No.", "A player who does not play is No.", "Plain."];
/** 230 rules over both sites, ids whose order by bytes and by letters differ, two in ten without a bet, some cut, some never read whole. */
async function filled(): Promise<Sql> {
  const sql = await migratedDb();
  const rows = Array.from({ length: 230 }, (_, i) => ({ venue: i % 3 ? "kalshi" : "polymarket", id: `${["KXNHLGAME", "kxa", "KXNFLSPREAD", "Zed"][i % 4]}-${i}`, event: EVENTS[i % 4], category: CATS[(i >> 2) % 4], rule: i % 7 ? SAYS[i % 6] : `${"x".repeat(399)}…`, terms: i % 5 ? { v: 1, must: SAYS[(i >> 1) % 6], ...(i % 11 ? {} : { more: [`Sentence ${i}.`], all: true }) } : null, m: i }));
  await sql.query(`insert into bet_rules (venue, id, rule, terms, at) select venue, id, rule, nullif(terms, 'null'::jsonb), '2026-12-30T00:00:00Z'::timestamptz + make_interval(mins => m) from jsonb_to_recordset($1::jsonb) as x(venue text, id text, rule text, terms jsonb, m int)`, [JSON.stringify(rows)]);
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, volume, closes_at, url, seen_at) select venue, id, 'E', event, 'Yes', category, 0.4, 1, 1, now() + interval '9 days', '', now() from jsonb_to_recordset($1::jsonb) as x(venue text, id text, event text, category text, m int) where m % 10 < 8`, [JSON.stringify(rows)]);
  return sql;
}
/** The statement of kpm177, as it was. */
const asBefore = async (sql: Sql) => (await sql.query(
  `select b.venue, ${KIND} as kind, count(*)::int as stored, (count(*) filter (where right(r.rule, 1) = '…' and length(r.rule) > 350))::int as cut_at_400,
     (count(*) filter (where r.terms is not null))::int as read_whole, (count(*) filter (where r.terms->>'all' = 'true'))::int as every_sentence,
     ${Object.entries(WORDS).map(([k, w]) => `(count(*) filter (where r.terms is not null and ${SAID} ~* '${w}'))::int as says_${k}`).join(", ")},
     coalesce(sum(length(r.terms->>'more')), 0)::int as letters_added
   from bet_rules r join bets b on b.venue = r.venue and b.id = r.id group by 1, 2`)) as Array<Record<string, unknown>>;
const flat = (rows: ReadonlyArray<Record<string, unknown>>) => rows.map((r) => JSON.stringify(Object.entries(r).sort(([a], [b]) => a.localeCompare(b)))).sort();

test("in parts of any size the count is that of the one statement before, and the newest examples are the same", async () => {
  const sql = await filled(), was = flat(await asBefore(sql)), examples = (await sql.query(`select venue, id, terms->'more' as more from bet_rules where terms->'more' is not null order by at desc limit 25`)) as unknown[];
  assert.ok(was.length > 5);
  for (const size of [1000, 230, 100, 7]) {
    const s = await wholeStatus(sql, { fresh: true, size, clock: () => 0 });
    assert.deepEqual([s.ok, s.done, s.next, s.counted?.rulesRead], [true, true, null, 230], `size ${size}`);
    assert.deepEqual(flat(s.counts), was, `size ${size}`);
    assert.deepEqual(s.examples, examples);
  }
});

test("a call stops at its time and the next goes on from there; the switch alone counts nothing", async () => {
  const sql = await filled(), was = flat(await asBefore(sql));
  let t = Date.parse("2026-12-31T18:35:00Z");
  // Every look at the clock is a second later, so a call has room for a few parts only.
  const clock = () => (t += 1000);
  let calls = 0, s = await wholeStatus(sql, { size: 10, clock });
  assert.equal(s.done, false);
  assert.match(s.next ?? "", /again/);
  const at = s.counted?.rulesRead;
  await setWhole(sql, true);
  const only = await wholeStatus(sql, { count: false });
  assert.deepEqual([only.on, only.counted?.rulesRead, only.done], [true, at, false]);
  for (; !s.done && calls < 50; calls += 1) s = await wholeStatus(sql, { size: 10, clock });
  assert.ok(calls > 1);
  assert.deepEqual(flat(s.counts), was);
  // Finished: given again for an hour, then counted anew.
  const parts = s.counted?.parts, end = s.counted?.to;
  assert.equal((await wholeStatus(sql, { size: 10, clock })).counted?.to, end);
  t += PARTS.keepMs;
  assert.ok(((await wholeStatus(sql, { size: 10, clock })).counted?.parts ?? 0) < parts!);
  const [kept] = (await sql.query(`select length(value::text)::int as n from kv where key = $1`, [WHOLE_COUNT_KEY])) as Array<{ n: number }>;
  assert.ok(kept.n < 20_000);
});

test("a part that fails is read again smaller; nothing is counted twice; slow parts shrink and quick ones grow", async () => {
  const sql = await migratedDb();
  let t = 0, fail = true;
  const sizes: number[] = [], one = async (from: { id: string }, limit: number): Promise<Part> => {
    sizes.push(limit);
    if (from.id === "500" && fail) { fail = false; throw new Error("statement timeout"); }
    t += limit > 900 ? 4000 : 500;
    const read = Math.min(limit, 5000 - Number(from.id));
    return { read, last: { venue: "k", id: String(Number(from.id) + read) }, rows: [{ venue: "k", kind: "x", stored: read }], examples: [] };
  };
  const clock = () => t, a = await countOn(sql, "t", one, { clock });
  assert.deepEqual([a.failed, a.progress.rulesRead, a.progress.done], ["statement timeout", 500, false]);
  let b = await countOn(sql, "t", one, { clock });
  while (!b.progress.done) b = await countOn(sql, "t", one, { clock });
  assert.equal(b.progress.rows[0].stored, 5000);
  assert.deepEqual(sizes.slice(0, 5), [500, 1000, 500, 1000, 500]);
});
