// datacheck1: the Kalshi-Polymarket pairing rule on the 50 stored pairs bets12-pairs sampled at 19:30Z on 2026-12-22,
// hand-checked one by one (pairs-sample.json). Four were the same words over another year: "Who will Trump pardon in
// 2027?" against Polymarket's "before 2027", and three Putin-Zelenskyy meeting places, Kalshi's to the end of 2028 against
// Polymarket's to the end of 2027. The other 46 are one question each, though 22 of them close more than three days apart
// (Kalshi's close is the latest date its rules allow). Failing first: on main's bets.ts every one of the 50 makes one key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fromKalshi, fromPolymarket, matchKey, periodYear } from "../bets.ts";
import { pairFlags, pairSummary, type PairRow } from "../bets12-pairs.ts";

type Row = [kEvent: string, kOutcome: string, kCloses: string, pEvent: string, pOutcome: string, pCloses: string, wrong: boolean];
const sample = JSON.parse(readFileSync(new URL("./pairs-sample.json", import.meta.url), "utf8")) as { rows: Row[] };

/** The stored Kalshi event is "title (sub_title)": the last balanced bracket group is the sub-title. */
function splitKalshi(event: string): { title: string; sub: string } {
  if (!event.endsWith(")")) return { title: event, sub: "" };
  let depth = 0;
  for (let i = event.length - 1; i >= 0; i--) {
    if (event[i] === ")") depth++;
    else if (event[i] === "(" && --depth === 0) return { title: event.slice(0, i).trimEnd(), sub: event.slice(i + 1, -1) };
  }
  return { title: event, sub: "" };
}

function keysOf(r: Row): { k: string; p: string } {
  const { title, sub } = splitKalshi(r[0]);
  const k = fromKalshi({ event_ticker: "KX-1", series_ticker: "KX", title, sub_title: sub, markets: [{ ticker: "KX-1-A", status: "active", yes_sub_title: r[1], yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", volume_fp: "10", close_time: r[2] }] });
  const p = fromPolymarket({ id: 9, title: r[3], markets: [{ id: "91", groupItemTitle: r[4], outcomes: '["Yes", "No"]', outcomePrices: '["0.4", "0.6"]', bestBid: 0.4, bestAsk: 0.42, volumeNum: 10, endDate: r[5] }] } as never);
  assert.equal(k.length, 1, r[0]);
  assert.equal(p.length, 1, r[3]);
  return { k: k[0].matchKey, p: p[0].matchKey };
}

test("the 50 hand-checked pairs: the four over another year no longer pair, the 46 one-question pairs still do", () => {
  assert.equal(sample.rows.length, 50);
  const wrongPaired: string[] = [];
  const rightLost: string[] = [];
  for (const r of sample.rows) {
    const { k, p } = keysOf(r);
    assert.ok(k && p, `both sides keyed: ${r[0]} / ${r[1]}`);
    if (r[6] && k === p) wrongPaired.push(`${r[0]} / ${r[1]}`);
    if (!r[6] && k !== p) rightLost.push(`${r[0]} / ${r[1]}: ${k} vs ${p}`);
  }
  assert.deepEqual(wrongPaired, []);
  assert.deepEqual(rightLost, []);
});

test("the pairs read flags the four as periods differ and none of the 46", () => {
  const rows: PairRow[] = sample.rows.map((r, i) => ({ kalshi: `K${i}`, polymarket: `P${i}`, key: `k${i}`, kEvent: r[0], kOutcome: r[1], pEvent: r[3], pOutcome: r[4], kCloses: r[2], pCloses: r[5], kPrice: null, pPrice: null, kSame: 1, pSame: 1 }));
  const flagged = rows.filter((r) => pairFlags(r).includes("periods differ")).map((r) => Number(r.kalshi.slice(1)));
  assert.deepEqual(flagged, sample.rows.flatMap((r, i) => (r[6] ? [i] : [])));
  assert.equal(pairSummary(rows).flagged["periods differ"], 4);
});

test("periodYear reads a stated deadline, then a named year, then the close in New York", () => {
  assert.equal(periodYear("Who will Trump pardon in 2027? (Grants before Jan 1, 2028)", "2028-01-01T15:00:00Z"), "2027");
  assert.equal(periodYear("Who will Trump pardon before 2027?", "2027-01-01T04:59:00Z"), "2026");
  assert.equal(periodYear("Where will Putin and Zelenskyy next meet? (Before Dec 31, 2028)", "2028-12-31T04:59:00Z"), "2028");
  // No year in the words: the close, in New York (04:59 UTC on 1 January is 31 December there).
  assert.equal(periodYear("Where will Putin and Zelenskyy meet next?", "2028-01-01T04:59:00Z"), "2027");
  assert.equal(periodYear("NHL Ted Lindsay Award (2026-27 NHL season)", "2027-07-07T14:00:00Z"), "2027");
  assert.equal(periodYear("Something by March 15th, 2027", null), "2027");
  assert.equal(periodYear("Something by 2030", null), "2029");
  assert.equal(periodYear("No year and no close", null), "");
  // The two-argument key is unchanged.
  assert.equal(matchKey("Democratic Presidential Nominee 2028", "Ro Khanna"), "2028 democratic nominee presidential | khanna ro");
  assert.equal(matchKey("Democratic Presidential Nominee 2028", "Ro Khanna", "2028"), "2028 democratic nominee presidential | khanna ro | y2028");
});
