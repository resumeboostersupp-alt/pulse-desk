// The Live tab's second-round blocks, read from the site's own store plus one kept Yahoo read (owner 2026-12-06: "keep
// upgrading the live tab also"). One call per page every five minutes, never faster:
//   - premarket-scan (kv): the before-the-open gaps the collector reads from Alpaca's IEX feed;
//   - today's trading halts (estimates kind "halt", written by the halts collector from Nasdaq Trader);
//   - options-flow-today or options-big-today (kv, the newer): big and unusual calls flagged on the chains read today, and
//     their put/call sums (Nasdaq's table stopped on 2026-12-08; the Alpaca table took its place, jobs1);
//   - explosive-board (kv) and the newest Under $10 lists (estimates cheap-a / cheap-b): the symbols for the live strip;
//   - alerts-today (kv): the day's alert events and when they were written;
//   - breadth on the stored universe (screen_days), worked out at most once an hour and kept in kv "live-now-breadth";
//   - SPY and QQQ five-minute bars and the sector funds' daily closes from query1.finance.yahoo.com, the host the site
//     already reads for charts, through the shared feed loader (kept in kv for five minutes; a refusal pauses it a day).
// No new outside host. A store that is missing gives null and the page shows "–".
import type { Sql } from "./db.ts";
import { FORWARD_KINDS, BASE_KIND } from "./cheap-forward.ts";
import { HALT_KIND, reasonWords, nyClock } from "./halts.ts";
import { PREMARKET_KEY, type PremarketScan } from "./premarket.ts";
import { SECTORS } from "./live-top.ts";
import { BIG_FLAG_WORDS, type BigFlag } from "./options-big.ts";
import { parseIntraday, parseSpark, putCallOf, squeezeStage, storedBreadth, up20Of, type BreadthInput, type Intraday, type SectorMove, type StoredBreadth } from "./live-now.ts";
import { sparkDaily } from "./fund-trends.ts";
import { closesOf } from "./pipeline10/dropped.ts";
import { fillDropped } from "./pipeline10/dropped.server.ts";
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";

export const BREADTH_KEY = "live-now-breadth";
export const BREADTH_EVERY_MS = 60 * 60_000;
export const INTRADAY_KEY = "feed:live-now-intraday";
export const YAHOO_CHART_HOST = "query1.finance.yahoo.com";
/** The short-squeeze watch's stored view and its day's new entries (written by the squeeze collector step). */
export const SQUEEZE_VIEW_KEY = "squeeze-watch";
export const SQUEEZE_ALERTS_KEY = "squeeze-alerts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type LiveHalt = { symbol: string; at: string; words: string; resumed: boolean };
export type LiveFlow = { symbol: string; readAt: string; strike: number; expiry: string; premium: number | null; volume: number; openInterest: number | null; flags: string[] };
export type LiveNow = {
  at: string;
  premarket: { day: string; at: string; traded: number; asked: number; rows: Array<{ symbol: string; gap: number; multiple: number; price: number; tradedAt: string }> } | null;
  halts: LiveHalt[] | null;
  flow: { readAt: string | null; calls: LiveFlow[]; putCall: { chains: number; byPremium: number | null; byVolume: number | null }; day: string | null } | null;
  explosive: { day: string | null; builtAt: string | null; rows: Array<{ symbol: string; price: number | null; rvol: number | null; rvolBasis: string | null }> } | null;
  under10: { day: string | null; rows: Array<{ symbol: string; close: number | null; volumeMultiple: number | null }> } | null;
  alerts: { at: string | null; day: string | null; events: Array<{ symbol: string; title: string }> } | null;
  /** Each strip symbol's squeeze-watch stage in words; null when the watch is not stored. */
  squeeze: Record<string, string> | null;
  /** The squeeze watch's new entries for its day, stamped when the collector wrote them. */
  squeezeNew: { at: string | null; day: string | null; events: Array<{ symbol: string; title: string }> } | null;
  breadth: (StoredBreadth & { at: string }) | null;
  intraday: FeedView<IntradayData>;
};

export type IntradayData = { charts: Intraday[]; sectors: Record<string, SectorMove> };

/** Breadth for the last stored session, from one grouped read of the stored daily closes (the last 366 calendar days). */
export async function computeBreadth(sql: Sql): Promise<StoredBreadth | null> {
  const [top] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  if (!top?.day) return null;
  // pipeline7: the 50-session average and the year's high and low come from the stored daily closes on today's share
  // basis (pipeline7/history-sql.ts); the scan's own row for the session gives its day and 20-session moves.
  const { HISTORY_WITH } = await import("./pipeline7/history-sql.ts");
  const rows = await sql.query<{ symbol: string; close: number; ret1: number | null; ret20: number | null; ma50: number | null; n50: number; hi: number | null; lo: number | null; n: number; today: boolean; h63: boolean | null; l63: boolean | null }>(
    `with ${HISTORY_WITH},
    w as (select symbol, day, close, row_number() over (partition by symbol order by day desc) as rn from hist),
    y as (
      select symbol,
        max(close) filter (where rn = 1) as close,
        avg(close) filter (where rn <= 50) as ma50,
        (count(*) filter (where rn <= 50))::int as n50,
        max(close) filter (where rn > 1) as hi,
        min(close) filter (where rn > 1) as lo,
        count(*)::int as n
      from w group by symbol
    )
    select s.symbol, coalesce(y.close, s.close) as close, s.ret1, s.ret20, y.ma50, coalesce(y.n50, 0) as n50, y.hi, y.lo, coalesce(y.n, 0) as n,
      true as today, s.high63 as h63, s.low63 as l63
    from screen_days s left join y on y.symbol = s.symbol where s.day = $1::date`,
    [top.day, 366],
  );
  const inputs: BreadthInput[] = rows.filter((r) => r.today).map((r) => ({ symbol: r.symbol, close: Number(r.close), ret1: r.ret1 == null ? null : Number(r.ret1), ma50: r.ma50 == null ? null : Number(r.ma50), n50: Number(r.n50), hi: r.hi == null ? null : Number(r.hi), lo: r.lo == null ? null : Number(r.lo), n: Number(r.n) }));
  const out = { ...storedBreadth(top.day, inputs), ...up20Of(rows.filter((r) => r.today).map((r) => (r.ret20 == null ? null : Number(r.ret20)))) };
  // No stock with a year of stored closes (the long store missed the session): fall back to the scan's own
  // 63-session high/low flags for the same session and say so.
  if (out.counted52 === 0) {
    const today = rows.filter((r) => r.today);
    return { ...out, highs: today.filter((r) => r.h63).length, lows: today.filter((r) => r.l63).length, counted52: today.length, highWindow: "63" };
  }
  return { ...out, highWindow: "252" };
}

/** The kept breadth, worked out again when it is over an hour old. */
export async function breadthKept(sql: Sql, now: number): Promise<(StoredBreadth & { at: string }) | null> {
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${BREADTH_KEY}`.catch(() => []);
  const v = kept ? asJson<StoredBreadth & { at: string }>(kept.value) : null;
  if (v && now - Date.parse(v.at) < BREADTH_EVERY_MS) return v;
  const fresh = await computeBreadth(sql).catch(() => null);
  if (!fresh) return v;
  const out = { ...fresh, at: new Date(now).toISOString() };
  await sql`insert into kv (key, value, at) values (${BREADTH_KEY}, ${JSON.stringify(out)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  return out;
}

/** SPY and QQQ five-minute bars for the day and the sector funds' daily closes: three requests, kept five minutes. */
export function loadIntraday(deps: FeedDeps = {}): Promise<FeedView<IntradayData>> {
  return safeFeed(
    loadFeed<IntradayData>(
      {
        key: INTRADAY_KEY,
        source: "Yahoo Finance charts",
        refreshMs: 5 * 60_000,
        read: async (get) => {
          const charts: Intraday[] = [];
          for (const s of ["SPY", "QQQ"]) {
            const c = parseIntraday(await get(`https://${YAHOO_CHART_HOST}/v8/finance/chart/${s}?interval=5m&range=1d`), s);
            if (c) charts.push(c);
          }
          const ids = ["SPY", ...SECTORS.map((x) => x.id)];
          const answer = await get(`https://${YAHOO_CHART_HOST}/v7/finance/spark?symbols=${ids.join(",")}&range=1mo&interval=1d`);
          // pipeline10: a session the answer left out (XLB's 2026-12-01 in the saved one) from the site's stored closes.
          const daily = new Map([...sparkDaily(answer)].map(([s, d]) => [s, closesOf(d)]));
          const spark = parseSpark(answer, (await fillDropped(daily, { sql: deps.sql, sessions: 6 })).series);
          if (!charts.length && !spark.size) return null;
          return { charts, sectors: Object.fromEntries(spark) };
        },
      },
      deps,
    ),
    "Yahoo Finance charts",
  );
}

type FlowEntry = { symbol: string; readAt: string; day: string; callPremium: number; putPremium: number; callVolume: number; putVolume: number; rows: unknown };

/** Every block's stored figures in a handful of small reads. */
export async function loadLiveNow(sql: Sql, now = Date.now(), deps: FeedDeps = {}): Promise<LiveNow> {
  const today = nyClock(now).day;
  const safe = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
  const kvRows = await safe(sql<{ key: string; value: unknown; at: string }>`select key, value, at::text as at from kv where key = any(${[PREMARKET_KEY, SQUEEZE_ALERTS_KEY]}::text[])`);
  const kv = new Map((kvRows ?? []).map((r) => [r.key, r]));
  const pre = kv.get(PREMARKET_KEY) ? asJson<PremarketScan>(kv.get(PREMARKET_KEY)!.value) : null;

  const [haltRows, flowRows, boardRow, cheapRows, alertRow, breadth, intraday, squeezeRows] = await Promise.all([
    safe(sql<{ detail: unknown }>`select detail from estimates where kind = ${HALT_KIND} and slot >= ${today} order by slot desc limit 200`),
    safe(sql<FlowEntry>`
      select e.key as symbol, e.value->>'readAt' as "readAt", e.value->>'day' as day,
        coalesce((e.value->>'callPremium')::float8, 0) as "callPremium", coalesce((e.value->>'putPremium')::float8, 0) as "putPremium",
        coalesce((e.value->>'callVolume')::float8, 0) as "callVolume", coalesce((e.value->>'putVolume')::float8, 0) as "putVolume",
        coalesce((select jsonb_agg(r) from jsonb_array_elements(case when jsonb_typeof(e.value->'rows') = 'array' then e.value->'rows' else '[]'::jsonb end) r where r->>'type' = 'C'), '[]'::jsonb) as rows
      from kv, jsonb_each(case when jsonb_typeof(kv.value->'symbols') = 'object' then kv.value->'symbols' else '{}'::jsonb end) e
      -- jobs1: the newer of Nasdaq's table and the Alpaca table that replaced it (Nasdaq stopped answering on 12-08).
      where kv.key = (select k.key from kv k where k.key in ('options-flow-today', 'options-big-today') order by k.at desc limit 1)`),
    safe(sql<{ day: string | null; built: string | null; rows: unknown }>`select value->>'day' as day, value->>'builtAt' as built, jsonb_path_query_array(value, '$.rows[0 to 39]') as rows from kv where key = 'explosive-board'`),
    safe(sql<{ subject: string; detail: unknown; slot: string }>`
      select subject, detail, slot from estimates where kind in (${FORWARD_KINDS.A}, ${FORWARD_KINDS.B})
        and slot = (select max(slot) from estimates where kind = ${BASE_KIND})`),
    safe(sql<{ at: string | null; day: string | null; events: unknown }>`
      select value->>'at' as at, value->>'day' as day,
        coalesce((select jsonb_agg(jsonb_build_object('symbol', e->>'symbol', 'title', e->>'title')) from (select e from jsonb_array_elements(case when jsonb_typeof(value->'events') = 'array' then value->'events' else '[]'::jsonb end) e limit 20) x), '[]'::jsonb) as events
      from kv where key = 'alerts-today'`),
    safe(breadthKept(sql, now)),
    loadIntraday({ sql, ...deps }),
    safe(sql<{ s: string; stages: unknown; watch: boolean | null }>`
      select e->>'s' as s, e->'stages' as stages, (e->>'watch')::boolean as watch
      from kv, jsonb_array_elements(case when jsonb_typeof(kv.value->'rows') = 'array' then kv.value->'rows' else '[]'::jsonb end) e where kv.key = ${SQUEEZE_VIEW_KEY}`),
  ]);

  const halts: LiveHalt[] | null = haltRows
    ? haltRows
        .map((r) => asJson<{ symbol: string; haltAt: string; code: string; resumption: unknown }>(r.detail))
        .filter((h) => h && typeof h.haltAt === "string")
        .map((h) => ({ symbol: h.symbol, at: h.haltAt, words: reasonWords(h.code), resumed: h.resumption != null }))
    : null;

  let flow: LiveNow["flow"] = null;
  if (flowRows) {
    const entries = flowRows.map((e) => ({ ...e, callPremium: Number(e.callPremium), putPremium: Number(e.putPremium), callVolume: Number(e.callVolume), putVolume: Number(e.putVolume) }));
    const day = entries.reduce<string | null>((a, e) => (e.day && (!a || e.day > a) ? e.day : a), null);
    const calls: LiveFlow[] = [];
    for (const e of entries) {
      for (const r of asJson<Array<Record<string, unknown>>>(e.rows) ?? []) {
        const flags = Array.isArray(r.flags) ? (r.flags as unknown[]).map((f) => BIG_FLAG_WORDS[String(f) as BigFlag] ?? String(f)) : [];
        if (!flags.length) continue;
        calls.push({ symbol: e.symbol, readAt: e.readAt, strike: Number(r.strike), expiry: String(r.expiry ?? ""), premium: typeof r.premium === "number" ? r.premium : null, volume: Number(r.volume ?? 0), openInterest: typeof r.openInterest === "number" ? r.openInterest : null, flags });
      }
    }
    calls.sort((a, b) => b.readAt.localeCompare(a.readAt) || (b.premium ?? 0) - (a.premium ?? 0));
    flow = { readAt: entries.reduce<string | null>((a, e) => (e.readAt && (!a || e.readAt > a) ? e.readAt : a), null), calls: calls.slice(0, 40), putCall: putCallOf(entries, day ?? today), day };
  }

  const board = boardRow?.[0];
  const explosive: LiveNow["explosive"] = board
    ? {
        day: board.day,
        builtAt: board.built,
        rows: (asJson<Array<{ s: string; price?: number; rvol?: number | null; rvolBasis?: string | null }>>(board.rows) ?? []).map((r) => ({ symbol: r.s, price: r.price ?? null, rvol: r.rvol ?? null, rvolBasis: r.rvolBasis ?? null })),
      }
    : null;
  const under10: LiveNow["under10"] = cheapRows
    ? {
        day: cheapRows[0]?.slot ?? null,
        rows: cheapRows
          .map((r) => ({ symbol: r.subject, d: asJson<{ close?: number; volumeMultiple?: number; rank?: number }>(r.detail) ?? {} }))
          .sort((a, b) => (a.d.rank ?? 99) - (b.d.rank ?? 99))
          .map((r) => ({ symbol: r.symbol, close: r.d.close ?? null, volumeMultiple: r.d.volumeMultiple ?? null })),
      }
    : null;
  const a = alertRow?.[0];
  const alerts: LiveNow["alerts"] = a ? { at: a.at, day: a.day, events: asJson<Array<{ symbol: string; title: string }>>(a.events) ?? [] } : alertRow ? { at: null, day: null, events: [] } : null;
  const inStrip = new Set([...(explosive?.rows ?? []).map((r) => r.symbol.toUpperCase()), ...(under10?.rows ?? []).map((r) => r.symbol.toUpperCase())]);
  let squeeze: Record<string, string> | null = null;
  if (squeezeRows && squeezeRows.length) {
    squeeze = {};
    for (const r of squeezeRows) {
      const k = String(r.s ?? "").toUpperCase();
      if (!inStrip.has(k)) continue;
      const words = squeezeStage(asJson<Array<{ id: string; on: boolean | null }>>(r.stages), r.watch === true);
      if (words) squeeze[k] = words;
    }
  }
  const sqa = kv.get(SQUEEZE_ALERTS_KEY);
  const sqv = sqa ? asJson<{ at?: string; day?: string; events?: Array<{ symbol?: string; title?: string; kind?: string }> }>(sqa.value) : null;

  return {
    at: new Date(now).toISOString(),
    premarket: pre ? { day: pre.day, at: pre.at, traded: pre.traded, asked: pre.asked, rows: pre.rows.slice(0, 20).map((r) => ({ symbol: r.symbol, gap: r.gap, multiple: r.multiple, price: r.price, tradedAt: r.tradedAt })) } : null,
    halts,
    flow,
    explosive,
    under10,
    alerts,
    squeeze,
    squeezeNew: sqv ? { at: sqv.at ?? null, day: sqv.day ?? null, events: (sqv.events ?? []).filter((e) => typeof e.symbol === "string").slice(0, 20).map((e) => ({ symbol: e.symbol!, title: e.title ?? "" })) } : null,
    breadth,
    intraday,
  };
}
