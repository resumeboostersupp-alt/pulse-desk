// sentiment7 items 3 and 4, the store reads of the two descriptive records (registered first:
// 2026-12-22-sentiment7-event-score-change, 2026-12-22-sentiment7-bet-stance-lead-or-follow). STORE ONLY and READ
// ONLY: no outside host, no write. Served by /api/sentiment3?part=events and ?part=betstance, database window only.
import type { Sql } from "@/lib/db";
import { trueAcceptedSql } from "../filings/clock.ts";
import { eventScoreChange, leadOrFollow, movesAround, type DatedEvent, type EventChange, type LeadFollow, type Quote, type ScoreDay, type StanceMove } from "./descriptive.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);

export type EventsRead = { at: string; change: EventChange; sources: Record<string, number>; note: string };

/** The media score's change across dated company events, on every stored sentiment3-day record. */
export async function eventsRead(sql: Sql, now = Date.now()): Promise<EventsRead> {
  const [{ eventSession }, { stanceOf }] = await Promise.all([import("../sentiment4/events.ts"), import("../sentiment-core/stance.ts")]);
  const recs = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'sentiment3-day' and subject = 'day' and (detail->>'skipped') is null order by slot`;
  const days: ScoreDay[] = recs.map((r) => {
    const d = asJson<{ rows?: Array<[string, string, number | null]> }>(r.detail);
    return { day: r.slot, scores: new Map((d.rows ?? []).filter((x) => x[1] === "e").map((x) => [x[0], x[2]])) };
  });
  const first = days[0]?.day ?? "2026-12-14";
  const events: DatedEvent[] = [];
  const sources: Record<string, number> = { "sentiment4-events": 0, "news earnings": 0, "8-K filings": 0 };
  // 1. sentiment4's event records: [ticker, kind, firstFetched, stance, band, news id], slot = the event session.
  for (const r of await safe(sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'sentiment4-events' and subject = 'day' and slot >= ${first} order by slot`, [])) {
    for (const e of asJson<{ events?: Array<[string, string, string, number]> }>(r.detail).events ?? []) {
      events.push({ ticker: e[0], kind: e[1], session: r.slot, stance: (Math.sign(e[3]) as 1 | -1 | 0) });
      sources["sentiment4-events"]++;
    }
  }
  // 2. Earnings stories of the news store (ingest kind 'earnings'), high-confidence tickers, one per ticker and session.
  const seen = new Set<string>();
  for (const r of await safe(sql<{ title: string; snippet: string | null; fetched: string; tags: unknown }>`select title, snippet, fetched::text as fetched, tags from news_items where fetched >= ${`${first}T00:00:00Z`}::timestamptz and kinds && array['earnings']::text[] order by fetched`, [])) {
    const session = eventSession(new Date(r.fetched).toISOString());
    const st = stanceOf("equity", r.title, r.snippet ?? "").stance;
    for (const t of asJson<Array<{ symbol?: string; confidence?: string }>>(r.tags) ?? []) {
      const s = String(t?.symbol ?? "").toUpperCase();
      if (t?.confidence !== "high" || !s || seen.has(`${s}|${session}`)) continue;
      seen.add(`${s}|${session}`);
      events.push({ ticker: s, kind: "earnings", session, stance: st === "positive" ? 1 : st === "negative" ? -1 : 0 });
      sources["news earnings"]++;
    }
  }
  // 3. 8-K filings the site stores (the filings reader's queue and the catalyst identifier's list), unsigned.
  const filings = [
    ...(await safe(sql.query<{ symbol: string | null; at: string | null }>(`select c.symbol, coalesce(${trueAcceptedSql("q")}, q.filed::timestamptz)::text as at from filing_queue q join filing_companies c on c.cik = q.cik where q.form = '8-K' and q.filed >= $1::date`, [first]), [])),
    ...(await safe(sql<{ symbol: string | null; at: string | null }>`select symbol, coalesce(accepted_at, day::timestamptz)::text as at from catalyst_filings where form = '8-K' and day >= ${first}::date`, [])),
  ];
  const seenF = new Set<string>();
  for (const f of filings) {
    if (!f.symbol || !f.at) continue;
    const session = eventSession(new Date(f.at).toISOString());
    const k = `${f.symbol.toUpperCase()}|${session}`;
    if (seenF.has(k)) continue;
    seenF.add(k);
    events.push({ ticker: f.symbol.toUpperCase(), kind: "8-K", session, stance: 0 });
    sources["8-K filings"]++;
  }
  const change = eventScoreChange(days, events);
  return { at: new Date(now).toISOString(), change, sources, note: "Descriptive only (register 2026-12-22-sentiment7-event-score-change): the raw media score of the daily record (stance reader v3) across each event, against the same stocks' sessions with none. Not a test and not a trading claim." };
}

export type BetStanceRead = { at: string; models: Array<{ model: string; claimVersion: number; result: LeadFollow }>; note: string };

/** Does a scored story's stance agree with the outcome's price move before the site saw it, or after? */
export async function betStanceRead(sql: Sql, now = Date.now()): Promise<BetStanceRead> {
  const rows = await sql<{ venue: string; event_id: string; outcome_id: string; stance: "yes" | "no" | "neutral"; model: string; claim_version: number; seen: string }>`
    select s.venue, s.event_id, s.outcome_id, s.stance, s.model, s.claim_version, l.first_seen::text as seen
    from sent_bet_stance s join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
    where s.outcome_id <> '' and l.first_seen < now() - interval '1 day'`;
  const keys = [...new Set(rows.map((r) => `${r.venue}|${r.outcome_id}`))];
  const quotes = new Map<string, Quote[]>();
  const add = (k: string, q: Quote) => {
    if (!quotes.has(k)) quotes.set(k, []);
    quotes.get(k)!.push(q);
  };
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  for (let i = 0; i < keys.length; i += 500) {
    const part = keys.slice(i, i + 500);
    const venues = part.map((k) => k.split("|")[0]);
    const ids = part.map((k) => k.slice(k.indexOf("|") + 1));
    const ticks = await safe(sql.query(`select t.venue, t.id, extract(epoch from t.at) * 1000 as at, t.bid, t.ask from bet_ticks t join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = t.venue and k.id = t.id`, [venues, ids]) as Promise<Array<{ venue: string; id: string; at: number; bid: unknown; ask: unknown }>>, []);
    for (const t of ticks) add(`${t.venue}|${t.id}`, { at: Number(t.at), bid: num(t.bid), ask: num(t.ask), price: null });
    const marks = await safe(sql.query(`select m.venue, m.id, extract(epoch from coalesce(m.marked_at, (m.day + 1)::timestamptz)) * 1000 as at, m.bid, m.ask, m.price from bet_marks m join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = m.venue and k.id = m.id`, [venues, ids]) as Promise<Array<{ venue: string; id: string; at: number; bid: unknown; ask: unknown; price: unknown }>>, []);
    for (const m of marks) add(`${m.venue}|${m.id}`, { at: Number(m.at), bid: num(m.bid), ask: num(m.ask), price: num(m.price) });
  }
  const byModel = new Map<string, StanceMove[]>();
  for (const r of rows) {
    const mv = movesAround(quotes.get(`${r.venue}|${r.outcome_id}`) ?? [], Date.parse(r.seen));
    const k = `${r.model}#${r.claim_version}`;
    if (!byModel.has(k)) byModel.set(k, []);
    byModel.get(k)!.push({ venue: r.venue, event: r.event_id, stance: r.stance, ...mv });
  }
  const models = [...byModel.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, xs]) => ({ model: k.slice(0, k.lastIndexOf("#")), claimVersion: Number(k.slice(k.lastIndexOf("#") + 1)), result: leadOrFollow(xs) }));
  return { at: new Date(now).toISOString(), models, note: "Descriptive only (register 2026-12-22-sentiment7-bet-stance-lead-or-follow): a story's stance toward an outcome against the outcome's stored price move in the 24 hours before the site first saw the story and the 24 hours after. No fee is taken: not a trade." };
}
