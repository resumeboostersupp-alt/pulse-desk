// The typed catalyst identifier over the site's own stores (catalysts4 stage A). Reads only: stored headlines
// (news_items), the newest 8-K and offering forms kept for tracked Under $10 names (kv cheap-context), and stored
// halts. No outside request. What each store holds, and how little history that is, is in research/catalysts4-design.md.
import { foldEvents } from "./catalyst-id/dedupe.ts";
import { identify } from "./catalyst-id/identify.ts";
import { ACCURACY } from "./catalyst-id/accuracy-results.ts";
import { chipWord, type CatalystEvent, type CatalystType, type Confidence, type Direction, type Identified, type Magnitude, type SizeContext, type SourceKind } from "./catalyst-id/types.ts";
import type { Sql } from "./db.ts";

export const ID_WINDOW_DAYS = 14;
const DAY_MS = 86_400_000;

/** One identified event as a page shows it. */
export type IdChip = {
  symbol: string;
  type: CatalystType;
  subtype: string;
  word: string;
  direction: Direction;
  confidence: Confidence;
  day: string | null;
  /** The words (or code) that decided the type. */
  matched: string;
  /** How the type was decided: "text rules" or the code that fixed it. */
  basis: "text" | "code";
  sources: number;
  sourceKinds: SourceKind[];
  title: string | null;
  url: string | null;
  magnitude: Magnitude;
  pumpPattern: boolean;
  echo: boolean;
  scheduled: boolean;
};

export type IdIndex = { at: string; days: number; bySymbol: Record<string, IdChip>; events: number; notices: number };

const asJson = <T>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v === "string") { try { return JSON.parse(v) as T; } catch { return null; } }
  return v as T;
};
const safe = async <T>(p: PromiseLike<T>, fallback: T): Promise<T> => { try { return await p; } catch { return fallback; } };

let capCache: Map<string, number> | null = null;
/** Market value in dollars by symbol from the two generated universe lists (today's value, $100M and up). */
export async function capMap(): Promise<Map<string, number>> {
  if (capCache) return capCache;
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")]);
  const m = new Map<string, number>();
  for (const x of (cheapUniverse as { markets: Array<{ s: string; cap: number }> }).markets ?? []) if (x.cap > 0) m.set(x.s, x.cap * 1e6);
  for (const x of universe.markets) if (x.cap > 0) m.set(x.s, x.cap * 1e6);
  capCache = m;
  return m;
}

type NewsRow = { id: string; source: string; lane: string; url: string; title: string; snippet: string; at: unknown; tickers: string[]; tags: unknown };
type FilingsLite = { lastEightK?: { form: string; date: string; url: string | null; items: string[] } | null; listingNotice?: { form: string; date: string; url: string | null } | null; offerings?: Array<{ form: string; date: string; url: string | null }> };

/** The stock a headline's event belongs to: the first ticker the release itself names (a high-confidence tag), else none. */
export function eventSymbol(tickers: readonly string[], tags: ReadonlyArray<{ symbol: string; confidence: string }>): string | null {
  for (const t of tickers) if (tags.some((g) => g.symbol === t && g.confidence === "high")) return t;
  return null;
}

type Meta = Map<string, { title: string | null; url: string | null }>;

/** Every identified, folded event in the window, newest first. `symbols` null = every stock. */
export async function catalystEvents(sql: Sql, opts: { symbols?: readonly string[] | null; days?: number; nowMs?: number } = {}): Promise<{ events: CatalystEvent[]; meta: Meta }> {
  const nowMs = opts.nowMs ?? Date.now();
  const days = opts.days ?? ID_WINDOW_DAYS;
  const since = new Date(nowMs - days * DAY_MS).toISOString();
  const sinceDay = since.slice(0, 10);
  const want = opts.symbols ? [...new Set(opts.symbols.map((s) => s.toUpperCase()))] : null;
  const caps = await safe(capMap(), new Map<string, number>());
  const ctx = (s: string | null): SizeContext => ({ capUsd: s ? caps.get(s) ?? null : null });
  const found: Identified[] = [];
  const meta: Meta = new Map();

  const news = await safe(
    want
      ? sql<NewsRow>`select id, source, lane, url, title, snippet, coalesce(published, fetched) as at, tickers, tags from news_items where tickers && ${want}::text[] and fetched > ${since}::timestamptz order by coalesce(published, fetched) desc limit 600`
      : sql<NewsRow>`select id, source, lane, url, title, snippet, coalesce(published, fetched) as at, tickers, tags from news_items where cardinality(tickers) > 0 and fetched > ${since}::timestamptz order by coalesce(published, fetched) desc limit 20000`,
    [] as NewsRow[],
  );
  for (const r of news) {
    const symbol = eventSymbol(r.tickers ?? [], asJson<Array<{ symbol: string; confidence: string }>>(r.tags) ?? []);
    if (!symbol || (want && !want.includes(symbol))) continue;
    const at = new Date(r.at as string);
    const got = identify({ kind: "news", id: r.id, title: r.title, snippet: r.snippet ?? "", source: r.source, lane: r.lane, at: Number.isFinite(at.getTime()) ? at.toISOString() : null, tickers: [symbol] }, ctx(symbol));
    if (!got) continue;
    found.push(got);
    meta.set(got.sourceId, { title: r.title, url: r.url || null });
  }

  const filings = await safe(
    want
      ? sql<{ symbol: string; f: unknown }>`select s.key as symbol, s.value->'filings'->'data' as f from kv, jsonb_each(value->'symbols') s where kv.key = 'cheap-context' and s.key = any(${want}::text[])`
      : sql<{ symbol: string; f: unknown }>`select s.key as symbol, s.value->'filings'->'data' as f from kv, jsonb_each(value->'symbols') s where kv.key = 'cheap-context'`,
    [] as Array<{ symbol: string; f: unknown }>,
  );
  for (const row of filings) {
    const f = asJson<FilingsLite>(row.f);
    if (!f) continue;
    const add = (form: string, items: string[], day: string, url: string | null) => {
      if (!day || day < sinceDay) return;
      const got = identify({ kind: "filing", symbol: row.symbol, form, items, day, url }, ctx(row.symbol));
      if (!got) return;
      found.push(got);
      meta.set(got.sourceId, { title: null, url });
    };
    if (f.lastEightK) add(f.lastEightK.form || "8-K", f.lastEightK.items ?? [], f.lastEightK.date, f.lastEightK.url ?? null);
    if (f.listingNotice && f.listingNotice.date !== f.lastEightK?.date) add("8-K", ["3.01"], f.listingNotice.date, f.listingNotice.url ?? null);
    for (const o of f.offerings ?? []) add(o.form, [], o.date, o.url ?? null);
  }

  const halts = await safe(
    want
      ? sql<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = 'halt' and slot > ${sinceDay} and subject = any(${want}::text[])`
      : sql<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = 'halt' and slot > ${sinceDay}`,
    [] as Array<{ subject: string; detail: unknown }>,
  );
  for (const h of halts) {
    const d = asJson<{ symbol?: string; code?: string; haltDate?: string }>(h.detail);
    if (!d?.code || !d.haltDate) continue;
    const got = identify({ kind: "halt", symbol: (d.symbol ?? h.subject).toUpperCase(), code: d.code, day: d.haltDate });
    if (got) found.push(got);
  }

  const events = foldEvents(found).sort((a, b) => (b.day ?? "").localeCompare(a.day ?? ""));
  return { events, meta };
}

export function chipOf(e: CatalystEvent, meta: Meta): IdChip {
  const last = e.matched[e.matched.length - 1];
  const withTitle = e.sources.map((s) => meta.get(s.id)).find((m) => m?.title) ?? meta.get(e.sourceId) ?? null;
  return {
    symbol: e.symbol ?? "", type: e.type, subtype: e.subtype, word: chipWord(e), direction: e.direction, confidence: e.confidence, day: e.day,
    matched: last?.text ?? "", basis: e.sourceKind === "press" || e.sourceKind === "news" || e.sourceKind === "regulator" ? "text" : "code",
    sources: e.sources.length, sourceKinds: [...new Set(e.sources.map((s) => s.kind))], title: withTitle?.title ?? null, url: withTitle?.url ?? meta.get(e.sourceId)?.url ?? null,
    magnitude: e.magnitude, pumpPattern: e.pumpPattern, echo: e.echo, scheduled: e.timing === "scheduled",
  };
}

/** Which event leads a stock's chip: a volatility pause and a law-firm notice give way to anything else; then the newest. */
const LOW: ReadonlySet<string> = new Set(["solicitation", "halt/volatility_pause"]);
const lead = (a: IdChip, b: IdChip): IdChip => {
  const la = LOW.has(a.type) || LOW.has(`${a.type}/${a.subtype}`), lb = LOW.has(b.type) || LOW.has(`${b.type}/${b.subtype}`);
  if (la !== lb) return la ? b : a;
  return (b.day ?? "") > (a.day ?? "") ? b : a;
};

let indexCache: { at: number; value: IdIndex } | null = null;
/** One lead chip per stock over the window, for lists. Kept in memory for five minutes. */
export async function catalystIndex(sqlIn?: Sql, nowMs = Date.now()): Promise<IdIndex> {
  if (!sqlIn && indexCache && nowMs - indexCache.at < 5 * 60_000) return indexCache.value;
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const { events, meta } = await catalystEvents(sql, { nowMs });
  const bySymbol: Record<string, IdChip> = {};
  let notices = 0;
  for (const e of events) {
    if (!e.symbol) continue;
    if (e.type === "solicitation") { notices++; continue; }
    const chip = chipOf(e, meta);
    bySymbol[e.symbol] = bySymbol[e.symbol] ? lead(bySymbol[e.symbol], chip) : chip;
  }
  const value: IdIndex = { at: new Date(nowMs).toISOString(), days: ID_WINDOW_DAYS, bySymbol, events: events.length - notices, notices };
  if (!sqlIn) indexCache = { at: nowMs, value };
  return value;
}

export type StockIds = { symbol: string; days: number; events: IdChip[]; notices: number; measured: { fixtureItems: number; heldoutAccuracy: number; oldRulesAccuracy: number; scoredOn: string } };

/** One stock's identified events, newest first; law-firm notices are counted, not listed as events. */
export async function stockCatalystIds(sql: Sql, symbol: string, nowMs = Date.now()): Promise<StockIds> {
  const s = symbol.toUpperCase();
  const { events, meta } = await catalystEvents(sql, { symbols: [s], nowMs });
  const own = events.filter((e) => e.symbol === s);
  return {
    symbol: s, days: ID_WINDOW_DAYS,
    events: own.filter((e) => e.type !== "solicitation").map((e) => chipOf(e, meta)),
    notices: own.filter((e) => e.type === "solicitation").reduce((n, e) => n + e.sources.length, 0),
    measured: { fixtureItems: ACCURACY.fixtureItems, heldoutAccuracy: ACCURACY.heldout.accuracy, oldRulesAccuracy: ACCURACY.oldRulesHeldout.accuracy, scoredOn: ACCURACY.scoredOn },
  };
}
