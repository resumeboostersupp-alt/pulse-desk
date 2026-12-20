// Collector step "bb squeeze" (bbsqueeze stage a, 2026-12-14; rules in src/lib/bb-squeeze.ts): the Swing setups tab's
// "Tightest Bollinger bands" list, from the store only. No outside host is asked.
//
// Reads: every scanned stock's stored closes over the last 430 days (the same union of screen_days and closes_daily the
// Swing ranking reads, closes-daily.server.ts loadUnion), and the last 20 stored daily volumes from marketstack_eod
// where that store holds the stock (closes_daily carries no volume), else the Screener's packs (universe_bars). Writes: kv "bb-squeeze", once per stored session
// (rebuilt when the newest stored session changes). Nothing is recorded as a forecast: the list is descriptive.
import type { Sql } from "./db.ts";
import { BB_VIEW_KEY, BB_VIEW_SHAPE, buildView, meanVolume20, type BbKind, type BbView, type VolSeries } from "./bb-squeeze.ts";
import { toMs } from "./marketstack.ts";
import { BB_ASSETS_KEY } from "./catboll/bb-keys.ts";
import type { BbAssetsStore } from "./catboll/bb-assets.ts";

type Market = { s: string; n: string; sec: string };
type Opts = { now?: Date; /** Tests pass a small universe; default src/lib/universe-data.ts. */ markets?: readonly Market[]; force?: boolean; /** Tests: only the universe (the pre-catboll list). */ universeOnly?: boolean };

/** True when Marketstack's store does NOT hold 20 volumes for the stock (so FINRA's figure is asked for). */
const lacksVolume = (v: VolSeries | undefined): boolean => meanVolume20((v?.v ?? []).filter((x): x is number => x != null)) == null;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/**
 * Stored volumes by session from marketstack_eod, the last 45 sessions through `day` (catboll: a break up to 20
 * sessions back needs its own volume and the 20 before). An empty map when the store is not there.
 */
async function volumesFor(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, VolSeries>> {
  const out = new Map<string, VolSeries>();
  if (!symbols.length) return out;
  const back = new Map(symbols.map((s) => [toMs(s), s]));
  try {
    const rows = await sql<{ symbol: string; d: string[]; v: number[] }>`
      select symbol, array_agg(day::text order by day) as d, array_agg(volume order by day) as v from (
        select symbol, day, volume, row_number() over (partition by symbol order by day desc) as k
        from marketstack_eod where symbol = any(${[...back.keys()]}::text[]) and day <= ${day}::date and day > ${day}::date - 75 and volume is not null
      ) x where k <= 45 group by symbol`;
    for (const r of rows) {
      const s = back.get(r.symbol);
      if (s) out.set(s, { d: (r.d ?? []).map((x) => String(x).slice(0, 10)), v: (r.v ?? []).map(Number) });
    }
  } catch {
    /* the Marketstack store is not there: no volume column values */
  }
  // tabs14: where Marketstack's store lacks 20 volumes, the Screener's packs (universe_bars: the nightly Yahoo scans'
  // session volumes, one a session since 2026-12-18; Yahoo's daily volume is the basis the BUY rule was tested on) are
  // used when they hold more. They reach 21 sessions in mid-January; until then this changes nothing.
  const lacking = symbols.filter((s) => lacksVolume(out.get(s)));
  if (lacking.length) {
    try {
      const { readPacks } = await import("./screener-every.server.ts");
      const packs = await readPacks(sql, lacking);
      for (const s of lacking) {
        const p = packs.get(s)?.pack;
        if (!p) continue;
        const kept = packVolumes(p, day);
        const had = (out.get(s)?.v ?? []).filter((x) => x != null).length;
        if (kept.v.length > had) out.set(s, kept);
      }
    } catch {
      /* no packs: the row keeps what it had */
    }
  }
  return out;
}

/** A pack's stored session volumes through `day`, the last 45 that carry one (the shape volumesFor returns). */
export function packVolumes(p: { d: readonly string[]; v: ReadonlyArray<number | null> }, day: string): VolSeries {
  const d: string[] = [];
  const v: number[] = [];
  for (let i = 0; i < p.d.length; i++) {
    const x = p.v[i];
    if (p.d[i] <= day && typeof x === "number" && Number.isFinite(x) && x > 0) {
      d.push(p.d[i]);
      v.push(x);
    }
  }
  return { d: d.slice(-45), v: v.slice(-45) };
}

/** SPY's closes by session for the trend filter: the stored union, else Marketstack's store, else the assets view's tail. */
async function spyCloses(sql: Sql, union: ReadonlyMap<string, { d: readonly string[]; c: readonly number[] }>, day: string): Promise<{ spy: Map<string, number> | null; from: string | null }> {
  const u = union.get("SPY");
  if (u && u.c.length >= 70) return { spy: new Map(u.d.map((d, i) => [d, u.c[i]])), from: "the stored daily closes" };
  try {
    const rows = await sql<{ day: string; c: number }>`select day::text as day, coalesce(adj_close, close) as c from marketstack_eod where symbol = 'SPY' and day <= ${day}::date and day > ${day}::date - 430 order by day`;
    if (rows.length >= 70) return { spy: new Map(rows.map((r) => [String(r.day).slice(0, 10), Number(r.c)])), from: "Marketstack's daily store" };
  } catch {
    /* not there */
  }
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${BB_ASSETS_KEY}`;
    const tail = row ? asJson<{ spy?: { d: string[]; c: number[] } }>(row.value).spy : undefined;
    if (tail && tail.c.length >= 70) return { spy: new Map(tail.d.map((d, i) => [d, tail.c[i]])), from: "the breakout reader's SPY chart" };
  } catch {
    /* not there */
  }
  return { spy: null, from: null };
}

/** Names, sectors and kinds of listings outside the universe file: the site's US listing list and its added funds. */
async function namer(): Promise<(s: string) => { n: string; sec: string; k: BbKind } | null> {
  const [{ EVERY_US_LISTING }, { ADDED_ETFS }] = await Promise.all([import("./every-stock-data.ts"), import("./market-lists.ts")]);
  const by = new Map<string, { n: string; sec: string; k: BbKind }>();
  for (const [t, n, group, type] of EVERY_US_LISTING) by.set(t, { n, sec: type === "f" || type === "l" || type === "n" ? "Funds (ETFs)" : group.replace(/^US stocks: /, ""), k: type === "f" || type === "l" || type === "n" ? "etf" : "stock" });
  for (const e of ADDED_ETFS) by.set(e.symbol, { n: e.name, sec: "Funds (ETFs)", k: "etf" });
  return (s) => by.get(s) ?? null;
}

/**
 * dataaudit8 A2: FINRA's average daily volume from each stock's newest short-interest report settled in the last 40 days
 * (short_interest_reports, written by the history keeper from the stored FINRA files). An empty map when the store is not there.
 */
async function finraVolumes(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, { v: number; day: string }>> {
  const out = new Map<string, { v: number; day: string }>();
  if (!symbols.length) return out;
  const back = new Map(symbols.map((s) => [s.replace(/-/g, "."), s]));
  try {
    const rows = await sql<{ symbol: string; v: number; day: string }>`
      select distinct on (symbol) symbol, avg_daily_volume as v, settle_date::text as day from short_interest_reports
      where symbol = any(${[...back.keys()]}::text[]) and settle_date <= ${day}::date and settle_date > ${day}::date - 40 and avg_daily_volume > 0
      order by symbol, settle_date desc`;
    for (const r of rows) {
      const s = back.get(r.symbol);
      if (s) out.set(s, { v: Number(r.v), day: String(r.day).slice(0, 10) });
    }
  } catch {
    /* the store is not there */
  }
  return out;
}

export async function collectBbSqueeze(sql: Sql, opts: Opts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return "bb squeeze: no scan stored yet";
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${BB_VIEW_KEY}`;
  const had = prev ? asJson<BbView>(prev.value) : null;
  // tabs11: a view an older writer stored for this session lacks fields the page reads, so it is rebuilt once.
  if (had?.day === day && had.shape === BB_VIEW_SHAPE && !opts.force) return `bb squeeze done for ${day}`;
  const markets = opts.markets ?? (await import("./universe-data.ts")).universe.markets;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${day}::date`;
  if (Number(have?.n ?? 0) < markets.length * 0.6) return `bb squeeze waits for the scan of ${day} (${have?.n ?? 0} of ${markets.length} stored)`;
  const { loadUnion } = await import("./closes-daily.server.ts");
  const union = await loadUnion(sql, day);
  const { spy, from: spyFrom } = await spyCloses(sql, union.series, day);
  const { breakRecord } = await import("./catboll/bb-break-record.ts");
  const record = breakRecord();
  const vopts = { record, spy, spyFrom, everyStored: !opts.universeOnly, nameOf: opts.universeOnly ? undefined : await namer() };
  const first = buildView(union.series, markets, day, new Map(), now, new Map(), vopts);
  const kept = [...first.rows, ...(first.extra ?? [])];
  const vols = await volumesFor(sql, kept.map((r) => r.s), day);
  const finra = await finraVolumes(sql, kept.filter((r) => lacksVolume(vols.get(r.s))).map((r) => r.s), day);
  const view: BbView = vols.size || finra.size ? buildView(union.series, markets, day, vols, now, finra, vopts) : first;
  await sql`insert into kv (key, value, at) values (${BB_VIEW_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `bb squeeze ${day}: ${view.eligible} of ${view.scanned} stocks and funds read (${view.short} short of a year, ${view.under5} under $5, ${view.suspect} with an unexplained jump); ${view.inSqueeze} in their narrowest 20%; ${vols.size} with stored volume, ${finra.size} more with FINRA's average daily volume; broke up ${view.broke?.up ?? 0}, down ${view.broke?.down ?? 0}, BUY rule met ${view.broke?.ruleMet ?? 0}, BUY ${view.broke?.buy ?? 0}${spy ? "" : "; SPY's closes not stored, trend not read"}`;
}

/** The page's one read. */
export async function readBbSqueeze(sql: Sql): Promise<BbView | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${BB_VIEW_KEY}`;
  return row ? asJson<BbView>(row.value) : null;
}

/** catboll: the breakout reader's rows (coins, futures, funds, large stocks), when stored; SPY's closes left out. */
export async function readBbAssets(sql: Sql): Promise<Omit<BbAssetsStore, "spy"> | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${BB_ASSETS_KEY}`;
    if (!row) return null;
    const { spy: _spy, ...rest } = asJson<BbAssetsStore>(row.value);
    return rest;
  } catch {
    return null;
  }
}
