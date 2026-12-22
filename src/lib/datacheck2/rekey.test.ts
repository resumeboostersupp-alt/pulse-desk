// datacheck2 item 4: a stored row still on its pre-datacheck1 key gets, from its own stored words, exactly the key the
// reader writes now, so a quiet Polymarket question that is never re-read gets its partner back. Checked on the 50
// stored pairs datacheck1 hand-checked (src/lib/datacheck1/pairs-sample.json, bets12-pairs 2026-12-22 19:30Z).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fromKalshi, fromPolymarket, matchKey } from "../bets.ts";
import { pairCount, rekeyed } from "./rekey.ts";

type Row = [kEvent: string, kOutcome: string, kCloses: string, pEvent: string, pOutcome: string, pCloses: string, wrong: boolean];
const sample = JSON.parse(readFileSync(new URL("../datacheck1/pairs-sample.json", import.meta.url), "utf8")) as { rows: Row[] };

function splitKalshi(event: string): { title: string; sub: string } {
  if (!event.endsWith(")")) return { title: event, sub: "" };
  let depth = 0;
  for (let i = event.length - 1; i >= 0; i--) {
    if (event[i] === ")") depth++;
    else if (event[i] === "(" && --depth === 0) return { title: event.slice(0, i).trimEnd(), sub: event.slice(i + 1, -1) };
  }
  return { title: event, sub: "" };
}

/** What the reader stores today for each side (event, close, key), and the key it stored before datacheck1. */
function stored(r: Row) {
  const { title, sub } = splitKalshi(r[0]);
  const k = fromKalshi({ event_ticker: "KX-1", series_ticker: "KX", title, sub_title: sub, markets: [{ ticker: "KX-1-A", status: "active", yes_sub_title: r[1], yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", volume_fp: "10", close_time: r[2] }] })[0];
  const p = fromPolymarket({ id: 9, title: r[3], markets: [{ id: "91", groupItemTitle: r[4], outcomes: '["Yes", "No"]', outcomePrices: '["0.4", "0.6"]', bestBid: 0.4, bestAsk: 0.42, volumeNum: 10, endDate: r[5] }] } as never)[0];
  return { k, p, kOld: matchKey(title, r[1]), pOld: matchKey(r[3], r[4]) };
}

test("an old key re-keyed from the stored row equals the key the reader writes now, on both exchanges (50 of 50)", () => {
  for (const r of sample.rows) {
    const s = stored(r);
    assert.equal(rekeyed(s.kOld, s.k.event, s.k.closesAt ?? null), s.k.matchKey, `Kalshi ${r[0]}`);
    assert.equal(rekeyed(s.pOld, s.p.event, s.p.closesAt ?? null), s.p.matchKey, `Polymarket ${r[3]}`);
  }
});

test("a Kalshi row re-read on the new key and a quiet Polymarket row left on the old one pair again once re-keyed (failing first: 0 of 46)", () => {
  const rows = sample.rows.flatMap((r, i) => {
    const s = stored(r);
    return [{ venue: "kalshi", id: `K${i}`, key: s.k.matchKey }, { venue: "polymarket", id: `P${i}`, key: s.pOld }];
  });
  assert.equal(pairCount(rows), 0, "the night of 2026-12-22: no Kalshi row on the new key meets a Polymarket row on the old one");
  const after = rows.map((x, j) => (x.venue === "polymarket" ? { ...x, key: rekeyed(x.key, stored(sample.rows[j >> 1]).p.event, stored(sample.rows[j >> 1]).p.closesAt ?? null) } : x));
  assert.equal(pairCount(after), 46, "the 46 one-question pairs, and none of the four over another year");
});

test("a key that already has its year, or none, is left as it is", () => {
  assert.equal(rekeyed("a | b | y2027", "A in 2028", null), "a | b | y2027");
  assert.equal(rekeyed("", "A in 2028", null), "");
  assert.equal(rekeyed("a | b", "No year and no close", null), "a | b");
});

test("the route re-keys only open rows still on an old key, and a dry run writes nothing", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  // A one-question pair both of whose bets close after 2028 began (open under the 120-days-ahead clock too).
  const row = sample.rows.find((r) => !r[6] && r[2] > "2028" && r[5] > "2028")!;
  const s = stored(row);
  const ins = (venue: string, id: string, event: string, closes: string, key: string) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, closes_at, seen_at, url, match_key) values ($1, $2, 'E', $3, 'o', $4, now(), 'u', $5)`, [venue, id, event, closes, key]);
  const far = "2028-05-30T14:00:00Z";
  await ins("kalshi", "K0", s.k.event, s.k.closesAt!, s.k.matchKey);
  await ins("polymarket", "P0", s.p.event, s.p.closesAt!, s.pOld);
  await ins("polymarket", "P-settled", s.p.event, "2020-01-01T00:00:00Z", s.pOld);
  await ins("polymarket", "P-new", "Some question in 2027", far, "a | b | y2027");
  const { rekeyPairs } = await import("./rekey.server.ts");
  const dry = await rekeyPairs(sql, { apply: false, now: () => Date.parse("2026-12-22T23:00:00Z") });
  assert.deepEqual(dry.rekeyed, { kalshi: 0, polymarket: 1 });
  assert.deepEqual(dry.pairs, { now: 0, after: 1 });
  assert.equal(dry.wrote, 0);
  assert.equal((await sql.query<{ match_key: string }>(`select match_key from bets where id = 'P0'`))[0].match_key, s.pOld);
  const wet = await rekeyPairs(sql, { apply: true, now: () => Date.parse("2026-12-22T23:00:00Z") });
  assert.equal(wet.wrote, 1);
  const keys = await sql.query<{ id: string; match_key: string }>(`select id, match_key from bets order by id`);
  assert.deepEqual(Object.fromEntries(keys.map((r) => [r.id, r.match_key])), { K0: s.k.matchKey, P0: s.p.matchKey, "P-new": "a | b | y2027", "P-settled": s.pOld });
});
