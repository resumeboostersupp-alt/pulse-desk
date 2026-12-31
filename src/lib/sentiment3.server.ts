// "What people are saying": the store reads (sentiment3, 2026-12-12). STORE ONLY: nothing here asks an outside
// host. Every figure is read from what the collector and the existing readers already keep:
//   news_items                    the news pipeline's stored headlines (title, 200 characters of summary, link)
//   kv sentiment-news:<SYM>       the Yahoo company-feed headlines the sentiment card stored (title, link, date)
//   kv supply-shock-store         the commodity supply-shock headlines
//   estimates options-day/occ     the OCC day file (through evidence.server's shared read)
//   kv short-interest:<date>      FINRA short interest (through short-interest.server)
//   kv sec-form4:<SYM>            stored Form 4 filings
//   kv feed:commod-cftc, feed:macro-cftc-tff, feed:hyperliquid-funding, feed:tftc-etf-flows, feed:okx-positioning
// A reader that is stale or has nothing is named with its age on the block; it is never silently dropped.
import type { Sql } from "@/lib/db";
import { fundEntity, fundUnderlying, macroEntity, macroId, macroWords, outletOf, STANCE_MEASURED, RELEVANCE_MEASURED, type ExpertPart } from "./sentiment-core/index.ts";
import { buildView, classOf, type BuildIn, type StoreMix, cotPart, entityFor, etfPart, fundingPart, insiderPart, optionsPart, shortPart, type RawHeadline, type ReaderState, type S3Kind, type S3View } from "./sentiment3.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);
const DAY = 86_400_000;
const WINDOW_DAYS = 37;

async function kvGet<T>(sql: Sql, key: string): Promise<{ value: T; at: string | null } | null> {
  const rows = await safe(sql<{ value: unknown; at: string | null }>`select value, at::text as at from kv where key = ${key}`, []);
  return rows[0] ? { value: asJson<T>(rows[0].value), at: rows[0].at ? new Date(rows[0].at).toISOString() : null } : null;
}
type Feed<T> = { data?: T | null; at?: number | null };
const feedAt = (f: { value: Feed<unknown>; at: string | null } | null): string | null => (f?.value?.at ? new Date(f.value.at).toISOString() : (f?.at ?? null));

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const reader = (name: string, readAt: string | null, now: number, staleHours: number, note: string): ReaderState => {
  const age = readAt && Number.isFinite(Date.parse(readAt)) ? Math.max(0, (now - Date.parse(readAt)) / 3_600_000) : null;
  return { name, readAt, ageHours: age == null ? null : Math.round(age * 10) / 10, stale: age == null || age > staleHours, note };
};

type NewsRow = { source: string; url: string; title: string; snippet: string | null; at: string; undated?: boolean };
/** The outlet a stored row names: Google News rows (media5) keep the reporting outlet in the snippet, "Reported by X." */
export const rowOutlet = (r: { source: string; snippet: string | null }, names: ReadonlyMap<string, string>): string =>
  (r.source === "google-news" ? /^Reported by (.{2,80})\.$/.exec(String(r.snippet ?? ""))?.[1] : undefined) ?? names.get(r.source) ?? r.source;
const toRaw = (rows: NewsRow[], names: ReadonlyMap<string, string>): RawHeadline[] => rows.map((r) => ({ title: r.title, snippet: r.source === "google-news" ? null : r.snippet, url: r.url, at: new Date(r.at).toISOString(), outlet: rowOutlet(r, names), source: r.source, ...(r.undated ? { undated: true } : {}) }));

async function sourceNames(): Promise<ReadonlyMap<string, string>> {
  const { NEWS_SOURCE_NAMES } = await import("./news-pipeline.ts");
  return NEWS_SOURCE_NAMES;
}

const SYMBOL = /^[A-Z0-9^][A-Z0-9.=^-]{0,14}$/;

export type S3Ask = { symbol: string; kind: S3Kind; name?: string | null; reader?: import("./sentiment3.ts").S3Reader };

/** The view, with media6's stored features for the asset attached (store only; null when none are stored yet). */
export async function sentiment3For(sql: Sql, ask: S3Ask, now = Date.now()): Promise<S3View | null> {
  const view = await sentiment3View(sql, ask, now);
  if (!view) return view;
  try {
    const { latestFeatures, featureKey } = await import("./media6/entity.server.ts");
    const key = featureKey(view.kind, view.symbol);
    const row = key ? await latestFeatures(sql, key.kind, key.entity) : null;
    view.features = row ? { asOf: row.as_of, knownAt: row.known_at, reader: row.reader, level: row.level, levelPrev: row.level_prev, change: row.change, surprise: row.surprise, buzz: row.buzz, novel24h: row.novel_24h, usualPerDay: row.usual_per_day, stories7d: row.stories_7d, sources7d: row.sources_7d, drivers: row.drivers.slice(0, 3) } : null;
  } catch {
    view.features = null;
  }
  return view;
}

/** sent3: the page's view with the outside views read out of the same headlines (src/lib/views). The daily records never carry it. */
async function withViews(input: BuildIn): Promise<S3View> {
  const view = buildView(input);
  try {
    const [{ saidOf }, { viewsPart }, { readerResults }] = await Promise.all([import("./views/said.ts"), import("./views/part.ts"), import("./views/reader-results.ts")]);
    const e = input.kind === "equity" && input.fund ? fundEntity(input.symbol, input.name) : entityFor(input.kind, input.symbol, input.name);
    view.views = e ? viewsPart(input.raw.flatMap((r) => saidOf(r, e, input.symbol) ?? []), input.now, readerResults.classes) : null;
  } catch {
    view.views = null;
  }
  return view;
}

async function sentiment3View(sql: Sql, ask: S3Ask, now = Date.now()): Promise<S3View | null> {
  const symbol = String(ask.symbol ?? "").trim().toUpperCase();
  const kind = ask.kind;
  if (!SYMBOL.test(symbol) || !["equity", "crypto", "futures", "fx"].includes(kind)) return null;
  const since = new Date(now - WINDOW_DAYS * DAY).toISOString();
  const names = await sourceNames();
  const raw: RawHeadline[] = [];
  const readers: ReaderState[] = [];
  const experts: ExpertPart[] = [];
  const crowd: ExpertPart[] = [];
  const notRead: string[] = [];
  let name = String(ask.name ?? "").trim();
  let lookedFor = "";

  const [newest, mix] = await Promise.all([safe(sql<{ at: string | null }>`select max(fetched)::text as at from news_items`, []), storeMix(sql, since, names, now)]);
  readers.push(reader("News store (the site's own feed readers)", newest[0]?.at ? new Date(newest[0].at).toISOString() : null, now, 6, "press wires, Nasdaq.com by ticker, Benzinga, CNBC, crypto trade press, agencies"));

  if (kind === "equity") {
    const store = await loadEquityStore(sql, [symbol], since, now);
    // The page may only know the ticker: the listing files give the company's name, which the matching needs.
    if (!name || name.toUpperCase() === symbol) {
      const sym = symbol.replace(/-/g, ".");
      const listed = await safe(import("./news-pipeline.server.ts").then((m) => m.listingIndex()), null);
      name = listed?.index.info.get(symbol)?.name ?? listed?.index.info.get(sym)?.name ?? (store.si.get(symbol)?.name as string | undefined) ?? name ?? symbol;
    }
    const built = await assembleEquity(symbol, name, store, names, readers, now, mix);
    // sentiment6 (register rule 3): a fund that holds one market is read as that market on its page, plus the stories
    // tagged with its own ticker. The daily record (equityViews) keeps the company matcher.
    const row = fundUnderlying(symbol);
    const holds = row ? macroEntity(row) : null;
    if (row && holds) {
      const words = macroWords(row).slice(0, 24).map((w) => `%${w.replace(/[%_]/g, "")}%`);
      const rows = await safe(sql<NewsRow>`select source, url, title, left(snippet, 300) as snippet, coalesce(published, fetched)::text as at, (published is null) as undated from news_items where fetched > ${since}::timestamptz and title ilike any(${words}::text[]) order by coalesce(published, fetched) desc limit 400`, []);
      const seen = new Set(built.raw.map((r) => r.url));
      for (const r of toRaw(rows, names)) if (!seen.has(r.url)) { seen.add(r.url); built.raw.push(r); }
      built.lookedFor = `${symbol} holds ${holds.short}, so this reads the stored headlines of the last ${WINDOW_DAYS} days whose title names ${holds.short} (as that market's own page does) and the stories tagged ${symbol}. The news store is built for companies and coins, so coverage of ${holds.short} is whatever those feeds happened to carry.`;
      return withViews({ ...built, fund: row, reader: ask.reader });
    }
    return withViews({ ...built, reader: ask.reader });
  } else if (kind === "crypto") {
    const coin = symbol.replace(/^X:/, "").replace(/[-/]?(USD|USDT|USDC)$/, "");
    const [rows, funding, etf, okx, tff] = await Promise.all([
      safe(sql<NewsRow>`select source, url, title, left(snippet, 300) as snippet, coalesce(published, fetched)::text as at, (published is null) as undated from news_items where coins @> array[${coin}]::text[] and fetched > ${since}::timestamptz order by coalesce(published, fetched) desc limit 200`, []),
      kvGet<Feed<{ focus?: Array<{ coin: string; venues: Array<{ rate8h: number }> }> }>>(sql, "feed:hyperliquid-funding"),
      coin === "BTC" ? kvGet<Feed<{ days?: Array<{ date: string; net: number }> }>>(sql, "feed:tftc-etf-flows") : Promise.resolve(null),
      kvGet<Feed<Array<{ coin: string; day: string | null; ratio: number | null; ratioWeekAgo: number | null }>>>(sql, "feed:okx-positioning"),
      kvGet<Feed<Array<{ code: string; date: string; levNet: number; levPercentile: number | null; levChange: number | null }>>>(sql, "feed:macro-cftc-tff"),
    ]);
    raw.push(...toRaw(rows, names));
    if (!name) name = entityFor("crypto", coin, "")?.short ?? coin;
    const f = funding?.value?.data?.focus?.find((c) => c.coin?.toUpperCase() === coin);
    experts.push(fundingPart(f ? f.venues.map((v) => Number(v.rate8h)).filter(Number.isFinite) : null, feedAt(funding), now));
    if (coin === "BTC") experts.push(etfPart(etf?.value?.data?.days ?? null, now));
    const code = coin === "BTC" ? "133741" : coin === "ETH" ? "146021" : null;
    if (code) {
      const r = tff?.value?.data?.find((x) => x.code === code) ?? null;
      experts.push(cotPart(r ? { date: r.date, net: r.levNet, percentile: r.levPercentile, change: r.levChange } : null, "Leveraged funds", `CME ${coin === "BTC" ? "bitcoin" : "ether"} futures`, now));
    }
    const o = okx?.value?.data?.find((x) => x.coin === coin);
    if (o?.ratio != null) crowd.push({ key: "okx-accounts", label: "Exchange accounts (OKX)", value: null, detail: `${o.ratio.toFixed(2)} accounts hold a long futures position for each one that is short${o.ratioWeekAgo != null ? ` (${o.ratioWeekAgo.toFixed(2)} a week earlier)` : ""}. One exchange's customers; shown as it is, in no score.`, asOf: o.day });
    notRead.push("Exchange inflows and outflows, and analyst research: not read (paid sources).");
    lookedFor = `Stories the news store tagged ${coin} in the last ${WINDOW_DAYS} days (CoinDesk, The Block, Decrypt, Benzinga and the wires), each checked for naming ${name}.`;
  } else {
    const id = macroId(symbol);
    const entity = entityFor(kind, symbol, name);
    if (!name) name = entity?.short ?? symbol;
    if (id && entity) {
      const words = macroWords(symbol).slice(0, 24).map((w) => `%${w.replace(/[%_]/g, "")}%`);
      const [rows, shock] = await Promise.all([
        safe(sql<NewsRow>`select source, url, title, left(snippet, 300) as snippet, coalesce(published, fetched)::text as at, (published is null) as undated from news_items where fetched > ${since}::timestamptz and title ilike any(${words}::text[]) order by coalesce(published, fetched) desc limit 400`, []),
        kvGet<{ items?: Array<{ title: string; outlet: string; url: string; at: string; via: string; ids: string[] }>; lastRun?: string | null }>(sql, "supply-shock-store"),
      ]);
      raw.push(...toRaw(rows, names));
      const root = id.replace(/=F$/, "");
      for (const i of shock?.value?.items ?? []) if (Array.isArray(i.ids) && i.ids.includes(root) && i.title && Number.isFinite(Date.parse(i.at))) raw.push({ title: i.title, snippet: "", url: i.url, at: new Date(i.at).toISOString(), outlet: i.outlet || hostOf(i.url), source: "supply-shock" });
      if (entity.cls === "commodity") readers.push(reader("Supply-shock headlines", shock?.value?.lastRun ?? shock?.at ?? null, now, 36, "the Google News half of this reader makes a few searches a day at most and pauses after a refusal; the news store half still runs"));
    }
    // Funds in the futures report.
    const { COMMODITIES } = await import("./outside/commodities.ts");
    const com = COMMODITIES.find((c) => c.yahoo === id);
    const TFF: Record<string, [string, string]> = { "ES=F": ["13874A", "S&P 500 futures"], "ZN=F": ["043602", "10-year Treasury note futures"], "DX-Y.NYB": ["098662", "US dollar index futures"], "EURUSD=X": ["099741", "euro futures"], "JPY=X": ["097741", "yen futures"], "GBPUSD=X": ["096742", "pound futures"], "AUDUSD=X": ["232741", "Australian dollar futures"], "CAD=X": ["090741", "Canadian dollar futures"], "CHF=X": ["092741", "Swiss franc futures"], "MXN=X": ["095741", "Mexican peso futures"] };
    const direct: Record<string, [string, string]> = { "NQ=F": ["209742", "Nasdaq 100 futures"], "RTY=F": ["239742", "Russell 2000 futures"], "ZT=F": ["042601", "2-year Treasury note futures"], "ZB=F": ["020601", "Treasury bond futures"] };
    const fin = direct[symbol] ?? (id ? TFF[id] : undefined);
    if (com?.cftc) {
      const cot = await kvGet<Feed<Array<{ code: string; date: string; mmNet: number; mmPercentile: number | null; mmChange: number | null }>>>(sql, "feed:commod-cftc");
      const r = cot?.value?.data?.find((x) => x.code === com.cftc) ?? null;
      experts.push(cotPart(r ? { date: r.date, net: r.mmNet, percentile: r.mmPercentile, change: r.mmChange } : null, "Managed money", `${com.name} futures`, now));
      readers.push(reader("CFTC positions (commodities)", feedAt(cot), now, 24 * 9, "weekly: counted Tuesday, published Friday"));
    } else if (fin) {
      const tff = await kvGet<Feed<Array<{ code: string; date: string; levNet: number; levPercentile: number | null; levChange: number | null }>>>(sql, "feed:macro-cftc-tff");
      const r = tff?.value?.data?.find((x) => x.code === fin[0]) ?? null;
      experts.push(cotPart(r ? { date: r.date, net: r.levNet, percentile: r.levPercentile, change: r.levChange } : null, "Leveraged funds", fin[1], now));
      readers.push(reader("CFTC positions (financial futures)", feedAt(tff), now, 24 * 9, "weekly: counted Tuesday, published Friday"));
      if (kind === "fx" && /JPY|CAD|CHF|MXN|CNY/.test(id ?? "")) notRead.push(`The futures position is in the ${name.replace(/^the /, "")}'s own future: net long means funds are positioned for it to rise against the dollar, whichever way this page quotes the pair.`);
    } else experts.push(cotPart(null, "Funds", name, now));
    notRead.push("Analyst and bank research notes, and central bankers' words as a stance: not read. Agency figures (EIA, USDA) are on this page's other cards as figures, not as opinion.");
    lookedFor = entity ? `Stored headlines of the last ${WINDOW_DAYS} days whose title names ${entity.short}${entity.cls === "commodity" ? ", plus the supply-shock headlines stored for it" : ""}. The news store is built for companies and coins, so coverage of ${entity.short} is whatever those feeds happened to carry.` : `The site has no list of names for ${symbol}, so no stored headline can be matched to it.`;
  }
  return withViews({ symbol, kind, name, raw, experts, crowd, notRead, readers, lookedFor, now, mix, reader: ask.reader });
}

/**
 * tabs31: the store-wide mix is the same for every market page and moves slowly over a 37-day window, yet each page
 * view counted every stored story of the window again. One server keeps its count this long.
 */
export const STORE_MIX_KEEP_MS = 10 * 60_000;
/** Per database handle, so a test's own database never reads another's count. */
let mixMemo = new WeakMap<object, { at: number; value: StoreMix }>();
/** Tests: forget the kept counts. */
export function forgetStoreMix(): void {
  mixMemo = new WeakMap();
}

/** Who speaks in the whole store over the window, counted per feed (one grouped count; a feed's voice is its outlet's). */
async function storeMix(sql: Sql, since: string, names: ReadonlyMap<string, string>, now = Date.now()): Promise<StoreMix | null> {
  const kept = mixMemo.get(sql);
  if (kept && now - kept.at >= 0 && now - kept.at < STORE_MIX_KEEP_MS) return kept.value;
  const value = await countStoreMix(sql, since, names);
  if (value) mixMemo.set(sql, { at: now, value });
  return value;
}

async function countStoreMix(sql: Sql, since: string, names: ReadonlyMap<string, string>): Promise<StoreMix | null> {
  const rows = await safe(sql<{ source: string; url: string; n: number }>`select source, min(url) as url, count(*)::int as n from news_items where fetched > ${since}::timestamptz group by source`, []);
  if (!rows.length) return null;
  let stories = 0, own = 0, media = 0;
  for (const r of rows) {
    const o = outletOf(names.get(r.source) ?? r.source, r.source, r.url ?? "");
    const n = Number(r.n) || 0;
    stories += n;
    if (o.voice === "company" || o.voice === "promoter") own += n;
    else if (o.voice === "media") media += n;
  }
  return { stories, own, media, windowDays: WINDOW_DAYS };
}

// ---------------------------------------------------------------- stocks: one store read for one stock or thousands

type SiRow = { date: string; change: number | null; daysToCover: number | null; daysToCoverBefore: number | null; split: boolean; name?: string | null };
type Form4Rec = { at?: number; ok?: boolean; refs?: Array<{ accession: string; filed: string }>; docs?: Record<string, { plan: boolean | null; transactions: unknown[] } | null> };
export type EquityStore = {
  news: Map<string, NewsRow[]>;
  yahoo: Map<string, Array<{ value: unknown }>>;
  si: Map<string, SiRow & Record<string, unknown>>;
  form4: Map<string, Form4Rec>;
  options: { day: string | null; rank: Map<string, { calls: number; puts: number; pct: number }> | null };
};

/** Everything the EXPERTS and PUBLIC columns of a stock read, for a list of stocks, in a handful of queries. */
/** `evidenceAt` (default `now`): the instant whose last closed session the options rank is read for (dataaudit10 F1: a
 *  record read as of D's close still reads session D's evidence). */
export async function loadEquityStore(sql: Sql, symbols: readonly string[], since: string, now: number, evidenceAt = now): Promise<EquityStore> {
  const want = [...new Set(symbols.map((s) => s.toUpperCase()))];
  const [rows, yahoo, si, form4, dayRow] = await Promise.all([
    safe(sql<NewsRow & { tickers: string[] }>`select source, url, title, left(snippet, 300) as snippet, coalesce(published, fetched)::text as at, (published is null) as undated, tickers from news_items where tickers && ${want}::text[] and fetched > ${since}::timestamptz order by coalesce(published, fetched) desc limit ${Math.max(200, want.length * 60)}`, []),
    safe(sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${want.flatMap((s) => [`sentiment-news:${s}`, `cheap-growth-news:${s}`])}::text[])`, []),
    safe(import("./short-interest.server.ts").then((m) => m.readingsFor(want)), new Map()),
    safe(sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${want.map((s) => `sec-form4:${s}`)}::text[])`, []),
    safe(import("./evidence.server.ts").then(async (m) => ({ m, day: await m.evidenceDay(sql, evidenceAt) })), null),
  ]);
  const wanted = new Set(want);
  const news = new Map<string, NewsRow[]>();
  for (const r of rows) {
    for (const t of r.tickers ?? []) {
      if (!wanted.has(t)) continue;
      const l = news.get(t) ?? [];
      if (l.length < 200) l.push(r);
      news.set(t, l);
    }
  }
  const ys = new Map<string, Array<{ value: unknown }>>();
  for (const r of yahoo) {
    const s = r.key.slice(r.key.indexOf(":") + 1);
    ys.set(s, [...(ys.get(s) ?? []), { value: r.value }]);
  }
  const f4 = new Map<string, Form4Rec>();
  for (const r of form4) f4.set(r.key.slice("sec-form4:".length), asJson<Form4Rec>(r.value));
  let options: EquityStore["options"] = { day: null, rank: null };
  if (dayRow?.day) {
    const shared = await safe(dayRow.m.readShared(sql, dayRow.day, now), null);
    options = { day: shared?.options?.day ?? null, rank: (shared?.options?.rank as EquityStore["options"]["rank"]) ?? null };
  }
  return { news, yahoo: ys, si: si as EquityStore["si"], form4: f4, options };
}

/** One stock's inputs to buildView from the shared store read. */
export async function assembleEquity(symbol: string, name: string, store: EquityStore, names: ReadonlyMap<string, string>, readersIn: ReaderState[], now: number, mix: StoreMix | null): Promise<BuildIn> {
  const sym = symbol.replace(/-/g, ".");
  const raw: RawHeadline[] = toRaw(store.news.get(symbol) ?? [], names);
  const readers = [...readersIn];
  const experts: ExpertPart[] = [];
  const notRead: string[] = [];
  let yahooAt: string | null = null;
  for (const r of store.yahoo.get(symbol) ?? []) {
    const rec = asJson<{ readAt?: string; items?: Array<{ title: string; url: string; date: string }> }>(r.value);
    if (!rec?.readAt || !Array.isArray(rec.items)) continue;
    if (!yahooAt || rec.readAt > yahooAt) yahooAt = rec.readAt;
    for (const i of rec.items) if (i?.title && i.url && Number.isFinite(Date.parse(i.date)) && now - Date.parse(i.date) <= WINDOW_DAYS * DAY) raw.push({ title: i.title, snippet: "", url: i.url, at: new Date(i.date).toISOString(), outlet: hostOf(i.url), source: "yahoo-company" });
  }
  readers.push(reader("Yahoo company feed (stored by the sentiment card)", yahooAt, now, 48, yahooAt ? "read when this stock's sentiment card is opened, and for the lists the collector walks" : "never read for this stock: it is read when the stock's sentiment card is opened"));
  const r = store.options.rank?.get(sym) ?? store.options.rank?.get(symbol) ?? null;
  experts.push(optionsPart(r ? { calls: r.calls, puts: r.puts, pct: r.pct } : null, store.options.day, now));
  experts.push(shortPart((store.si.get(symbol) as SiRow | undefined) ?? null, now));
  // Insiders: stored Form 4 documents, open-market buys and sells in 91 days, planned sales left out.
  let ins: Parameters<typeof insiderPart>[0] = null;
  const form4 = store.form4.get(symbol);
  if (form4?.ok && form4.at) {
    const { insiderTotals } = await import("./outside/sec-form4.ts");
    type F = Parameters<typeof insiderTotals>[0][number];
    const filings: F[] = [];
    for (const ref of form4.refs ?? []) {
      const d = form4.docs?.[ref.accession];
      if (d) filings.push({ ...(d as object), accession: ref.accession, filed: ref.filed, page: null } as F);
    }
    const today = new Date(now).toISOString().slice(0, 10);
    const allT = insiderTotals(filings, today).m3;
    const free = insiderTotals(filings.filter((f) => f.plan !== true), today).m3;
    ins = { bought: allT.bought.dollars, sold: free.sold.dollars, boughtTrades: allT.bought.trades, soldTrades: free.sold.trades, planSales: allT.sold.trades - free.sold.trades, readAt: new Date(form4.at).toISOString() };
  }
  experts.push(insiderPart(ins, now));
  notRead.push("Analyst consensus, estimate revisions and price-target averages: not read. Nasdaq's analyst pages refused on Dec 8 and no other source is cleared; only actions that reach a headline are shown.");
  notRead.push("13F holders and borrow fees: not read.");
  const lookedFor = `Stories the news store tagged ${symbol} in the last ${WINDOW_DAYS} days, and the Yahoo company-feed headlines stored for it, each checked for naming ${name}.`;
  return { symbol, kind: "equity", name, raw, experts, crowd: [], notRead, readers, lookedFor, now, mix };
}

/** Many stocks at once (the daily record): one store read, then one view per stock. Names come from the caller. */
export async function equityViews(sql: Sql, list: ReadonlyArray<{ symbol: string; name: string }>, now = Date.now(), evidenceAt = now, /** sentiment7: the live record reads as the pages do (v4); the daily record keeps the default (v3). */ stanceReader?: import("./sentiment3.ts").S3Reader): Promise<S3View[]> {
  const since = new Date(now - WINDOW_DAYS * DAY).toISOString();
  const names = await sourceNames();
  const [newest, mix, store] = await Promise.all([
    safe(sql<{ at: string | null }>`select max(fetched)::text as at from news_items`, []),
    // The daily record may be read as of an earlier close: its window's own count, never the page's kept one.
    countStoreMix(sql, since, names),
    loadEquityStore(sql, list.map((l) => l.symbol), since, now, evidenceAt),
  ]);
  const readers = [reader("News store (the site's own feed readers)", newest[0]?.at ? new Date(newest[0].at).toISOString() : null, now, 6, "press wires, Nasdaq.com by ticker, Benzinga, CNBC, crypto trade press, agencies")];
  const out: S3View[] = [];
  for (const l of list) out.push(buildView({ ...(await assembleEquity(l.symbol.toUpperCase(), l.name || l.symbol, store, names, readers, now, mix)), ...(stanceReader ? { reader: stanceReader } : {}) }));
  return out;
}

/**
 * sentiment7 (register 2026-12-22-sentiment7-corpus-pool-widened): one MACRO row's stored headlines exactly as its own
 * store query returns them (newest first, at most 400, 37 days), with NO rules fields (no level, stance or match
 * reason), so a hand-labelled corpus can be drawn from more than the 60 a page lists. Read only.
 */
export async function corpusRows(sql: Sql, symbolIn: string, now = Date.now()): Promise<{ row: string; cls: string; items: Array<{ title: string; url: string; outlet: string; at: string }> } | null> {
  const id = macroId(String(symbolIn ?? "").trim().toUpperCase());
  const e = id ? macroEntity(id) : null;
  if (!id || !e) return null;
  const since = new Date(now - WINDOW_DAYS * DAY).toISOString();
  const names = await sourceNames();
  const words = macroWords(id).slice(0, 24).map((w) => `%${w.replace(/[%_]/g, "")}%`);
  const rows = await sql<NewsRow>`select source, url, title, left(snippet, 300) as snippet, coalesce(published, fetched)::text as at, (published is null) as undated from news_items where fetched > ${since}::timestamptz and title ilike any(${words}::text[]) order by coalesce(published, fetched) desc limit 400`;
  return { row: id, cls: e.cls, items: toRaw(rows, names).map((r) => ({ title: r.title.replace(/\s+/g, " ").trim().slice(0, 240), url: r.url, outlet: r.outlet, at: r.at })) };
}

// ---------------------------------------------------------------- whole-store coverage (/api/sentiment3?part=coverage)

export type S3Coverage = {
  at: string;
  windowDays: number;
  stories: number;
  byVoice: Record<string, number>;
  byTier: Record<string, number>;
  ownVoiceShare: number | null;
  stocks: { tagged: number; withIndependent: number; withThreeIndependent: number };
  coins: { tagged: number; withIndependent: number; withThreeIndependent: number };
  yahooRecords: { stored: number; within48h: number };
  note: string;
  measured: { stance: typeof STANCE_MEASURED; relevance: typeof RELEVANCE_MEASURED };
};

/** How much of the store each column can stand on. Tags only (no relevance pass), so "independent" is an upper bound per asset. */
export async function sentiment3Coverage(sql: Sql, now = Date.now()): Promise<S3Coverage> {
  const since = new Date(now - WINDOW_DAYS * DAY).toISOString();
  const rows = await sql<{ source: string; url: string; title: string; snippet: string | null; tickers: string[] | null; coins: string[] | null }>`select source, url, title, left(snippet, 200) as snippet, tickers, coins from news_items where fetched > ${since}::timestamptz`;
  const names = await sourceNames();
  const byVoice: Record<string, number> = {};
  const byTier: Record<string, number> = {};
  const tally = (m: Map<string, [number, number]>, key: string, independent: boolean) => {
    const c = m.get(key) ?? [0, 0];
    c[0]++;
    if (independent) c[1]++;
    m.set(key, c);
  };
  const stocks = new Map<string, [number, number]>();
  const coins = new Map<string, [number, number]>();
  for (const r of rows) {
    const o = outletOf(names.get(r.source) ?? r.source, r.source, r.url, r.title, r.snippet ?? "");
    byVoice[o.voice] = (byVoice[o.voice] ?? 0) + 1;
    if (o.voice === "media") byTier[`tier ${o.tier}`] = (byTier[`tier ${o.tier}`] ?? 0) + 1;
    const independent = o.voice === "media" && o.tier > 0;
    for (const t of r.tickers ?? []) tally(stocks, t, independent);
    for (const c of r.coins ?? []) tally(coins, c, independent);
  }
  const sum = (m: Map<string, [number, number]>) => ({ tagged: m.size, withIndependent: [...m.values()].filter((c) => c[1] >= 1).length, withThreeIndependent: [...m.values()].filter((c) => c[1] >= 3).length });
  const yahoo = await safe(sql<{ n: number; fresh: number }>`select count(*)::int as n, (count(*) filter (where at > now() - interval '48 hours'))::int as fresh from kv where key like 'sentiment-news:%'`, []);
  const own = (byVoice.company ?? 0) + (byVoice.promoter ?? 0);
  return {
    at: new Date(now).toISOString(),
    windowDays: WINDOW_DAYS,
    stories: rows.length,
    byVoice,
    byTier,
    ownVoiceShare: rows.length ? Math.round((1000 * own) / rows.length) / 1000 : null,
    stocks: sum(stocks),
    coins: sum(coins),
    yahooRecords: { stored: Number(yahoo[0]?.n ?? 0), within48h: Number(yahoo[0]?.fresh ?? 0) },
    note: "Counts are by the store's own ticker and coin tags over the window, before the about/mention check, so an asset's independent count here is an upper bound on what its page counts. Yahoo company-feed headlines are stored per stock when its sentiment card is read and are counted separately. Futures and currencies carry no tag: their pages match stored titles by name.",
    measured: { stance: STANCE_MEASURED, relevance: RELEVANCE_MEASURED },
  };
}

export { classOf };
