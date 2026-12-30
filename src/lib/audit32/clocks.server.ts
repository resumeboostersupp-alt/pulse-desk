// audit32: what each daily chart the site reads says about the moment of its closes, kept as the charts pass (no request
// of its own) and read by the Data status page. Rule and bars: 2026-12-30-audit32-price-clock-rule.
import type { Sql } from "../db.ts";
import { CLOCKS_KEY, clockOf, type OBar } from "./price-clock.ts";

export type ClockKept = { kind: string; says: "start" | "too few" | "end"; n: number; atOpen: number | null; before: number | null; own: number | null; at: string };

/** The finished bars of a Yahoo daily answer; its newest bar may still be running and is left out. */
export function barsOf(answer: unknown): { kind: string; bars: OBar[] } | null {
  const r = (answer as { chart?: { result?: Array<{ meta?: { instrumentType?: string }; timestamp?: number[]; indicators?: { quote?: Array<Record<"open" | "high" | "low" | "close", Array<number | null> | undefined>> } }> } } | null)?.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0];
  if (!r?.timestamp?.length || !q?.open || !q.close || !q.high || !q.low) return null;
  const no = (x: number | null | undefined) => (typeof x === "number" ? x : Number.NaN);
  const bars = r.timestamp.slice(0, -1).map((_, i) => ({ o: no(q.open?.[i]), h: no(q.high?.[i]), l: no(q.low?.[i]), c: no(q.close?.[i]) })).filter((b) => b.c > 0);
  return { kind: r.meta?.instrumentType ?? "unknown", bars };
}

/** Notes of one run: `see` each answer, then `keep` them together. A failure never stops the reader that called it. */
export function clockNotes(now: number) {
  const seen: Record<string, ClockKept> = {};
  return {
    see(answer: unknown, yahoo: string): void {
      try {
        const got = barsOf(answer);
        if (!got) return;
        const c = clockOf(got.bars);
        seen[yahoo] = { kind: got.kind, says: c.says, n: c.n, atOpen: c.atOpen, before: c.withYesterday, own: c.withToday, at: new Date(now).toISOString().slice(0, 16) + "Z" };
      } catch {
        // a chart in another form says nothing here
      }
    },
    async keep(sql: Sql): Promise<number> {
      const n = Object.keys(seen).length;
      if (n) await sql`insert into kv (key, value, at) values (${CLOCKS_KEY}, ${JSON.stringify(seen)}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`.catch(() => undefined);
      return n;
    },
  };
}

/** A fetcher that shows each good answer to `see` and hands it on unread. */
export function seeing<F extends (url: string, init: never) => Promise<Response>>(fetcher: F, see: (answer: unknown, yahoo: string) => void): F {
  return (async (url: string, init: never) => {
    const res = await fetcher(url, init);
    if (!res.ok || !/json/i.test(res.headers.get("content-type") ?? "")) return res;
    const body = await res.text();
    try {
      see(JSON.parse(body), decodeURIComponent(/\/chart\/([^?]+)/.exec(url)?.[1] ?? ""));
    } catch {
      // the caller meets the same fault and names it
    }
    return new Response(body, { status: res.status, headers: { "content-type": "application/json" } });
  }) as F;
}

type Closed = { sym: string[]; day: string; close: number };
const MAJORS = ["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDJPY", "USDCAD", "USDCHF"];
const HOUR = 3_600_000, FROM = -30, TO = 54;
const json = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/**
 * At which hour the site's own half-hour prices stood nearest to each stored daily close: the moment the close was taken,
 * shown from the store alone (/api/jobs?clock=closes). Hours count from 00:00 UTC of the close's day. Distances only,
 * never which way a price went; no record's call, grade or gain is read.
 */
export async function closesAgainstStored(sql: Sql, days = 8) {
  const kinds: Record<string, Closed[]> = { currencies: [], "currencies, end of day": [], coins: [], futures: [] };
  for (const r of await sql<{ day: string; rows: unknown }>`select slot as day, detail->'rows' as rows from estimates where kind = 'sig23-fx-day' and subject = 'day' order by slot desc limit ${days}`)
    for (const [id, , close, end] of json<Array<[string, number | null, number, number?]>>(r.rows)) {
      if (!MAJORS.includes(id)) continue;
      const sym = [`${id}=X`, ...(id.startsWith("USD") ? [`${id.slice(3)}=X`] : [])];
      kinds.currencies.push({ sym, day: r.day, close });
      if (end) kinds["currencies, end of day"].push({ sym, day: r.day, close: end });
    }
  for (const r of await sql<{ d: unknown }>`select jsonb_build_object('ids', detail->'ids', 'days', detail->'barDays', 'closes', detail->'closes', 'kinds', detail->'kinds') as d from estimates where kind = 'breakout-day' and subject = 'day' order by slot desc limit ${days}`) {
    const d = json<{ ids: string[] | null; days: string[] | null; closes: number[] | null; kinds: string[] | null }>(r.d);
    (d.ids ?? []).forEach((id, i) => {
      const k = d.kinds?.[i], day = d.days?.[i], close = Number(d.closes?.[i]);
      if ((k === "crypto" || k === "futures") && day && close > 0) kinds[k === "crypto" ? "coins" : "futures"].push({ sym: [id], day, close });
    });
  }
  const all = Object.values(kinds).flat();
  if (!all.length) return { ok: true, note: "no stored closes yet", kinds: {} };
  const at = (day: string, h: number) => Date.parse(`${day}T00:00:00Z`) + h * HOUR;
  const first = Math.min(...all.map((c) => at(c.day, FROM))), last = Math.max(...all.map((c) => at(c.day, TO)));
  const points = await sql<{ symbol: string; at: string | Date; price: number }>`select symbol, at, price from price_points where symbol = any(${[...new Set(all.flatMap((c) => c.sym))]}::text[]) and at >= ${new Date(first).toISOString()}::timestamptz and at < ${new Date(last).toISOString()}::timestamptz`;
  const by = new Map<string, Array<[number, number]>>();
  for (const p of points) (by.get(p.symbol) ?? by.set(p.symbol, []).get(p.symbol)!).push([new Date(p.at).getTime(), Number(p.price)]);
  const mid = (x: number[]) => x.sort((a, b) => a - b)[x.length >> 1];
  const said = Object.fromEntries(Object.entries(kinds).map(([kind, closes]) => {
    const hours = new Map<number, number[]>();
    let compared = 0;
    for (const c of closes) {
      const near = new Map<number, number>();
      for (const [t, price] of c.sym.flatMap((s) => by.get(s) ?? [])) {
        const h = Math.floor((t - at(c.day, 0)) / HOUR), gap = Math.abs(Math.log(price / c.close)) * 1e4;
        if (h >= FROM && h < TO && gap < (near.get(h) ?? Infinity)) near.set(h, gap);
      }
      if (near.size) compared++;
      for (const [h, gap] of near) (hours.get(h) ?? hours.set(h, []).get(h)!).push(gap);
    }
    const table = [...hours].filter(([, x]) => x.length >= Math.max(3, compared / 2)).map(([hour, x]) => ({ hour, closes: x.length, middleGapBp: Math.round(mid(x) * 10) / 10 })).sort((a, b) => a.middleGapBp - b.middleGapBp);
    return [kind, { closes: closes.length, compared, nearestHours: table.slice(0, 4) }];
  }));
  return { ok: true, note: "hours from 00:00 UTC of the close's own day; 24 is the end of that UTC day", kinds: said };
}
