// Free-data sweep, Politics tab (2026-12-06): the public trade tape of Polymarket's busiest politics events. Two
// requests, both to hosts the site already reads, no key:
//   1. gamma-api.polymarket.com/events?tag_slug=politics&closed=false&order=volume24hr — the five politics events with
//      the most money traded in the last day, and each one's markets (condition ids);
//   2. data-api.polymarket.com/v2/trades?condition=<up to 20 ids>&filter_type=CASH&filter_amount=1000 — the newest
//      trades of $1,000 or more in those markets.
// Shapes confirmed with one live request each on 2026-12-05. v2 trades rows: { side, condition_id, size, price,
// timestamp (seconds), title, slug, event_slug, outcome, outcome_index, ... plus the trader's wallet, name and
// pseudonym, which this reader drops and never stores }; pagination { has_more, next_cursor }. The old /trades (v1)
// route answers 410 and is not used. Facts only: who traded is not shown. Pure: no request here.
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export const POLITICS_EVENTS_URL = "https://gamma-api.polymarket.com/events?tag_slug=politics&closed=false&order=volume24hr&ascending=false&limit=5";
export const POLY_TRADE_FLOOR = 1000;
export const politicsTradesUrl = (conditions: string[]) =>
  `https://data-api.polymarket.com/v2/trades?condition=${conditions.slice(0, 20).join(",")}&filter_type=CASH&filter_amount=${POLY_TRADE_FLOOR}&limit=200`;
export const polyEventPage = (slug: string) => `https://polymarket.com/event/${encodeURIComponent(slug)}`;

export type PoliticsEvent = { slug: string; title: string; volume24h: number | null; conditions: string[] };

/** The events and, for each, the four open markets with the most volume in the last day. Pure. */
export function parsePoliticsEvents(json: unknown, perEvent = 4): PoliticsEvent[] | null {
  if (!Array.isArray(json)) return null;
  const out: PoliticsEvent[] = [];
  for (const e of json as Array<Record<string, unknown>>) {
    if (!e || e.closed === true || typeof e.slug !== "string" || typeof e.title !== "string" || !Array.isArray(e.markets)) continue;
    const ms = (e.markets as Array<Record<string, unknown>>)
      .filter((m) => m && m.closed !== true && typeof m.conditionId === "string" && /^0x[0-9a-f]{64}$/i.test(m.conditionId as string))
      .sort((a, b) => (num(b.volume24hr) ?? 0) - (num(a.volume24hr) ?? 0))
      .slice(0, perEvent);
    if (!ms.length) continue;
    out.push({ slug: e.slug, title: e.title.slice(0, 140), volume24h: num(e.volume24hr), conditions: ms.map((m) => m.conditionId as string) });
  }
  return out.length ? out : null;
}

export type TapeTrade = { eventSlug: string; market: string; outcome: string; side: "BUY" | "SELL"; usd: number; price: number; time: number };
export type EventTape = { slug: string; title: string; count: number; bought: number; sold: number; largest: TapeTrade[] };
export type PoliticsTape = { events: EventTape[]; tradesSeen: number; hoursCovered: number | null; coversDay: boolean };

/** The last 24 hours' trades of $1,000 or more, per event: count, money bought and sold, the three largest. Pure. */
export function buildPoliticsTape(events: PoliticsEvent[], json: unknown, now: number): PoliticsTape | null {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return null;
  const hasMore = (json as { pagination?: { has_more?: unknown } }).pagination?.has_more === true;
  const bySlug = new Map(events.map((e) => [e.slug, e]));
  const trades: TapeTrade[] = [];
  let oldest = Infinity;
  for (const r of data as Array<Record<string, unknown>>) {
    const side = r?.side === "BUY" || r?.side === "SELL" ? r.side : null;
    const size = num(r?.size);
    const price = num(r?.price);
    const ts = num(r?.timestamp);
    const slug = typeof r?.event_slug === "string" ? r.event_slug : "";
    if (!side || size == null || price == null || ts == null || !(size > 0) || !(price > 0 && price < 1)) continue;
    const time = ts > 1e12 ? ts : ts * 1000;
    oldest = Math.min(oldest, time);
    if (!bySlug.has(slug) || time < now - 86400_000 || time > now + 600_000) continue;
    trades.push({
      eventSlug: slug,
      market: typeof r.title === "string" ? r.title.slice(0, 120) : "",
      outcome: typeof r.outcome === "string" ? r.outcome.slice(0, 40) : "",
      side,
      usd: Math.round(size * price),
      price,
      time,
    });
  }
  const tapes: EventTape[] = events.map((e) => {
    const xs = trades.filter((t) => t.eventSlug === e.slug);
    return {
      slug: e.slug,
      title: e.title,
      count: xs.length,
      bought: xs.filter((t) => t.side === "BUY").reduce((s, t) => s + t.usd, 0),
      sold: xs.filter((t) => t.side === "SELL").reduce((s, t) => s + t.usd, 0),
      largest: [...xs].sort((a, b) => b.usd - a.usd).slice(0, 3),
    };
  });
  const hours = Number.isFinite(oldest) ? Math.round(((now - oldest) / 3600_000) * 10) / 10 : null;
  return { events: tapes, tradesSeen: data.length, hoursCovered: hours, coversDay: !hasMore || (hours != null && hours >= 24) };
}
