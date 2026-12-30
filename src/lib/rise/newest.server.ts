// rise8c: one stock's stored daily closes to the newest full session, for "Its big one-day rises". The long history comes
// first; the sessions after its last are added from the stores the site fills every night (closes_daily and the packs), only
// while those agree with it within 1% on the newest days both hold, so two share bases are never joined. The whole series
// then goes through the one reader (bars.ts), so a new day meets the same checks and doubts as an old one. Store reads only.
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import type { Pack } from "../marketstack.ts";
import { checkedBars, doubtsOf, sessionNumber } from "./bars.ts";
import { joined } from "./bars.server.ts";
import type { Closes } from "./in-falls.ts";
import { type Closed, dailyCloses, filled } from "./movers.server.ts";

type EodRow = Parameters<typeof joined>[1][number];
/** Days back from the long history's end that the two are compared on: enough for ten sessions. */
const OVERLAP = 45;
/** `apart`: newer closes are stored and do not fit the long history, so the series ends where that does. */
export type Newest = Closes & { apart: boolean };

/** Null when no long price history of the stock is stored. */
export async function closesToNewest(sql: Sql, symbol: string): Promise<Newest | null> {
  const [long] = await sql<{ body: unknown; last: string }>`select body, last_day::text as last from marketstack_bars where symbol = ${symbol}`;
  if (!long) return null;
  const names = [...new Set([symbol, symbol.replace(/\./g, "-")])], from = new Date(Date.parse(String(long.last).slice(0, 10)) - OVERLAP * 86_400_000).toISOString().slice(0, 10);
  const [{ readPacks }, { packParts }] = await Promise.all([import("../screener-every.server.ts"), import("../screener-every.ts")]);
  const [eod, daily, packs, splits] = await Promise.all([
    sql<EodRow>`select symbol, day::text as day, open, high, low, close, volume, split_factor from marketstack_eod where symbol = ${symbol} and day > ${long.last}::date order by day`,
    dailyCloses(sql, names, from),
    readPacks(sql, names),
    sql<{ day: string; factor: number }>`select effective::text as day, factor from price_adjustments where symbol = any(${names}::text[])`,
  ]);
  const input = joined(JSON.parse(gunzipSync(Buffer.from(long.body as Uint8Array)).toString("utf8")) as Pack, eod), last = input.d.at(-1) ?? "";
  const scan: Closed = names.map((s) => daily.get(s)).find((m) => m) ?? new Map(), bars = packParts(names.map((s) => packs.get(s)?.pack).find((p) => p) ?? null).bars, own: Closed = new Map(bars.filter((b) => b.close > 0).map((b) => [b.day, b.close]));
  // the nightly scan's closes first, where there are any; its packs hold only the last weeks
  const newer = scan.size ? filled(scan, own) : own, shares = new Map(bars.map((b) => [b.day, b.volume == null ? null : (b.close * b.volume) / (newer.get(b.day) ?? b.close)]));
  const add = [...newer.keys()].filter((d) => d > last).sort(), fits = add.length > 0 && filled(new Map(input.d.map((d, i) => [d, input.c[i]])), newer).has(add[0]);
  const old = checkedBars(symbol, input);
  if (!old.d.length) return null;
  if (!fits) return { d: old.d, c: old.c, doubts: old.doubts, apart: add.length > 0 };
  for (const d of add) { input.d.push(d); input.o?.push(null); input.h?.push(null); input.l?.push(null); input.c.push(newer.get(d) as number); input.vol.push(shares.get(d) ?? null); input.sf.push(1); }
  const b = checkedBars(symbol, input);
  // a new day that makes the reader cut or rescale the old ones is not added: the study's own days stay as they were
  if (b.d.length < old.d.length || old.d.some((d, i) => b.d[i] !== d || Math.abs(b.c[i] / old.c[i] - 1) > 1e-6)) return { d: old.d, c: old.c, doubts: old.doubts, apart: true };
  // the nightly stores name a split in a table of its own: a step of its size within two sessions of it is a doubt here too
  const named = splits.map((r) => ({ day: String(r.day).slice(0, 10), factor: Number(r.factor) })).filter((r) => r.day > last);
  const more = named.length ? doubtsOf(b.d, b.c, b.d.map(() => null), named, sessionNumber).filter((x) => x.kind === "split-size step") : [];
  return { d: b.d, c: b.c, doubts: [...b.doubts, ...more], apart: false };
}
