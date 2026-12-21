// The desk's open market, set from the price list and from the address (tabs7, 2026-12-14). Pure.
//
// React keeps an update that waits (the address's own update is queued from the mount effect at a low priority) and
// re-applies every later update from the base state on each render until it lands. An updater that builds a new object
// each time it runs hands the desk a new `selected` on every render, and every effect keyed on it starts over: on a
// slow machine the currency page asked for its price history 16 times in 16 s and threw each answer away (live checks
// 49312574573, 49321145684, 49324452306). Each object here is built once, outside the updater, so re-applying it gives
// the same object. Tested in tabs7.test.ts.

import { askedMarket, type AskedMarket } from "./market-address.ts";
import type { Quote } from "./market.functions.ts";

/**
 * After the price list loads: keep an open market; else the address's market (its list row when it has one), SPY, the
 * first row. tabs22: the address's own bare entry for the same market (addressMarketUpdate: no price, the symbol as its
 * name) gives way to that list row. The address's update waits at an idle lane and lands only when the page goes quiet
 * (7-9 s into a stock page in live check 50713420589); React then re-applies it under this one, and keeping the bare
 * entry renamed "Apple" back to "AAPL" at that moment, so the Breakout checklist, the Saying block, the attention card
 * and the context card each read their data a second time and the page settled seconds late. Now the re-applied result
 * is this same row: no change, no second read.
 */
export function firstMarketUpdate(rows: readonly Quote[], search: string, pathname: string): (cur: Quote | null) => Quote | null {
  const asked = askedMarket(search, pathname);
  const pick: Quote | null = (asked ? (rows.find((r) => r.id === asked.id) ?? asked) : null) ?? rows.find((r) => r.symbol === "SPY") ?? rows[0] ?? null;
  return (cur) => (cur && !(asked && pick && isBareEntryOf(cur, pick)) ? cur : pick);
}

/** The address's own entry for `row`'s market: same id and kind, no price read yet (tabs22). */
export function isBareEntryOf(cur: Quote, row: Quote): boolean {
  return cur !== row && cur.id === row.id && cur.kind === row.kind && !cur.price && !cur.change;
}

/** The address names a market (?s=, with ?k=, ?sym=, ?n=): the same market already open is kept, else this one. */
export function addressMarketUpdate(params: URLSearchParams, id: string, kind: AskedMarket["kind"]): (cur: Quote | null) => Quote {
  const next: Quote = { id, symbol: params.get("sym") ?? id, name: params.get("n") ?? id, kind, price: 0, change: 0 };
  return (cur) => (cur?.id === id && cur.kind === kind ? cur : next);
}

/** What the open market's reads are keyed on: its id and kind, never the object (a new object for the same market is the same market). */
export function marketKey(m: { id: string; kind: string } | null | undefined): string {
  return m ? `${m.kind}:${m.id}` : "";
}
