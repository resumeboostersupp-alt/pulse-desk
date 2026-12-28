// growthCardFor(symbol): the ONE loader of a growth card for any US stock (under10all, 2026-12-12). Store only: it
// reads what the site already keeps and contacts no host. The card's parts and where each comes from:
//
//   revenue quarters, cash, cash flow, gross profit   the stored figures with the newest filed quarter: the company's
//                         own SEC filings (kv "sec-fundamentals:<SYMBOL>", written by the "sec figures" step and the
//                         Company figures block on the deployed server) or a Nasdaq-era read where one is newer
//                         (growth-any.server.ts figuresFor; that host is gated and those reads are frozen);
//   shares in a year      the Under $10 context's digest when it has one (it knows about splits), else worked out
//                         from the same SEC copy (cheap-context.ts digestShares);
//   headlines             the Under $10 lists' stored feed for the company when it has one, else the news store's
//                         stories tagged with the ticker (news-pipeline.server.ts), 14 days;
//   evidence              kv "revgrowth-evidence:<SYMBOL>", written by the "sec figures" step from the file it reads;
//   last close            the day's listing store (kv "day-quotes", the nightly scans' regular-session closes), else
//                         the long store of closes (closes_daily).
//
// A company whose SEC copy has never been read, or whose evidence has not been read, is put in a queue
// (kv "growth-card-queue") that the "sec figures" step serves first; the page says so. Nothing is fetched for a
// visitor's click, and nothing here writes to a registered record or its inputs.
import type { Sql } from "./db.ts";
import { computeFacts, newsLean, type NewsItem } from "./cheap-growth.ts";
import { figureDoubts } from "./business-note.ts";
import { digestShares } from "./cheap-context.ts";
import { CARD_QUEUE_KEY, businessLine, cardRow, cardSymbol, cleanQueue, isStaleQuarter, queueAdd, smallFor, whyNoCard, whyStale, type CardQueue, type CardRow, type CardStatus, type ListedAs } from "./growth-card.ts";
import { WHY_WORDS } from "./sig19/revenue.ts";
import { EVIDENCE_PREFIX, type Evidence } from "./revgrowth-evidence.ts";
import { EVIDENCE_TRIED_KEY, SEC_FIGS_SOURCE } from "./sec-figures.ts";
import type { Fundamentals } from "./outside/sec-facts.ts";
import type { RevgrowthResults } from "./revgrowth-score.ts";
import type { SharesLike } from "./growth-row.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const NEWS = "cheap-growth-news:";
const SEC = "sec-fundamentals:";
const SOURCE_WORDS = { "sec-filings": SEC_FIGS_SOURCE, "under-10": "Nasdaq's company pages (the Under $10 reader; not updated since 2026-12-08)", "any-price": "Nasdaq's company pages (not updated since 2026-12-08)" } as const;

export type GrowthCard = {
  symbol: string;
  name: string;
  status: CardStatus;
  /** One line when there is no card: why, in plain words. */
  why: string | null;
  /** True when the company waits in the SEC step's queue (for its figures, or for its latest report's evidence). */
  queued: boolean;
  row: CardRow | null;
  /** The second line of the compact summary (growth-card.ts businessLine). */
  business: string | null;
  /** Where the figures came from and when they were read. */
  source: string | null;
  readAt: string | null;
  /** The session the row's close is from, and where it was read. */
  closeDay: string | null;
  closeSource: string | null;
  /** True when the card is read against the small-filer results (growth-card.ts smallFor). */
  small: boolean;
  /** Quarters with revenue on file, for "only N quarters on file". */
  quartersOnFile: number;
};

export type GrowthCardDeps = {
  now?: number;
  results?: RevgrowthResults;
  /** What the listing master says the symbol is (default: the stored directory). */
  listed?: (symbol: string) => Promise<ListedAs & { name?: string } | null>;
  /** The news store's stories for a ticker (default: news-pipeline.server.ts loadAssetNews). */
  stories?: (symbol: string) => Promise<NewsItem[]>;
};

type Kept = { at?: number; ok?: boolean; cik?: string | null; data?: Fundamentals | null };

async function kv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

/** The last regular-session close on file for a symbol: the day's listing store, else the long store. */
export async function lastClose(sql: Sql, symbol: string): Promise<{ close: number; day: string; source: string } | null> {
  try {
    const [row] = await sql<{ day: string | null; q: unknown }>`select value->>'day' as day, value->'rows'->(${symbol}::text) as q from kv where key = 'day-quotes'`;
    const q = row?.q == null ? null : asJson<unknown>(row.q);
    const close = Array.isArray(q) && typeof q[0] === "number" && Number.isFinite(q[0]) && q[0] > 0 ? q[0] : null;
    if (close != null && row?.day) return { close, day: row.day, source: "the nightly scans' regular-session close" };
  } catch { /* no listing store yet */ }
  try {
    const [row] = await sql<{ day: string; close: number }>`select day::text as day, close * adj_factor as close from closes_daily where symbol = ${symbol} order by day desc limit 1`;
    if (row && Number.isFinite(Number(row.close)) && Number(row.close) > 0) return { close: Number(row.close), day: row.day.slice(0, 10), source: "the stored daily closes" };
  } catch { /* no long store yet */ }
  return null;
}

async function listedDefault(symbol: string, sql: Sql): Promise<(ListedAs & { name?: string }) | null> {
  try {
    const dir = await (await import("./symbol-master.server.ts")).readDirectory(sql);
    const { listingSymbol } = await import("./day-listing.ts");
    const r = dir.rows.find((x) => listingSymbol(x[0]) === symbol);
    return r ? { kind: r[3], etf: r[4] === 1, name: r[1] } : null; // the directory's names are already cleaned (symbol-master.ts cleanName)
  } catch {
    return null;
  }
}

/** Puts a company in the SEC step's queue. Returns whether it is waiting there now. Never throws. */
export async function queueCard(sql: Sql, symbol: string, nowMs: number): Promise<boolean> {
  try {
    const q = cleanQueue((await kv<CardQueue>(sql, CARD_QUEUE_KEY))?.value ?? null, nowMs);
    const next = queueAdd(q, symbol, nowMs);
    if (next.added) await sql`insert into kv (key, value, at) values (${CARD_QUEUE_KEY}, ${JSON.stringify(next.queue)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return next.waiting;
  } catch {
    return false;
  }
}

type Parts = {
  symbol: string;
  givenName: string | null;
  picked: { stored: { readAt: string; figures: import("./business-note.ts").NoteFigures | null }; from: keyof typeof SOURCE_WORDS } | null;
  kept: Kept | null;
  close: { close: number; day: string; source: string } | null;
  listed: (ListedAs & { name?: string }) | null;
  evidence: Evidence | null;
  news: { readAt: string; items: NewsItem[] } | null;
  ctxShares: SharesLike;
  results: RevgrowthResults;
  today: string;
};

/** A card from its stored parts (no query, no queue): the one place a card is put together, for one company or many. */
function assemble(p: Parts): GrowthCard {
  const { symbol, kept, close, listed } = p;
  const keptRead = !!kept && typeof kept.at === "number";
  // The page's own name for the company, unless it is only the ticker again; then the listing master's, then the SEC's.
  const given = (p.givenName ?? "").trim().slice(0, 80);
  const name = (given && given.toUpperCase() !== symbol ? given : "") || listed?.name || kept?.data?.entity || symbol;
  // sig19: revenue set aside is not shown as growth. Nasdaq's figures, where they are the ones picked, stand under their name.
  const held = kept?.data?.held ?? null;
  const figures = p.picked?.stored.figures ?? null;
  const quartersOnFile = (figures?.quarters ?? []).filter((q) => q.revenue).length;
  const base = { symbol, name, row: null, business: null, source: null, readAt: p.picked?.stored.readAt ?? null, closeDay: close?.day ?? null, closeSource: close?.source ?? null, small: true, quartersOnFile, queued: false } as const;
  if (held && p.picked?.from === "sec-filings") return { ...base, status: "no-quarters", why: `Revenue not known: ${WHY_WORDS[held.why]}.` };
  const hasAnything = !!figures && ((figures.quarters ?? []).some((q) => q.revenue) || (figures.flows ?? []).some((f) => f.cash != null || f.ocf != null));
  if (!hasAnything) {
    const w = whyNoCard({ symbol, listed: listed ?? null, kept: { read: keptRead, onSecList: kept?.cik != null, ok: kept?.ok !== false, quarters: kept?.data?.quarters?.length ?? 0, years: kept?.data?.years?.length ?? 0 } });
    return { ...base, status: w.status, why: w.why };
  }
  const quarters = (figures!.quarters ?? []).filter((q) => q.end <= p.today);
  const flows = (figures!.flows ?? (figures!.balance ? [figures!.balance] : [])).filter((f) => f.end <= p.today);
  // A newest quarter older than about 200 days is not "the latest quarter": no reading is made from it.
  const lastEnd = [...quarters.filter((q) => q.revenue).map((q) => q.end), ...flows.filter((f) => f.cash != null || f.ocf != null).map((f) => f.end)].sort().pop() ?? null;
  if (lastEnd && isStaleQuarter(lastEnd, p.today)) {
    const yearlySince = (kept?.data?.years ?? []).some((y) => y.end > lastEnd);
    return { ...base, status: "no-quarters", why: whyStale(lastEnd, yearlySince) };
  }
  const facts = computeFacts(figures!, p.today);
  const lean = p.news ? newsLean(p.news.items, p.news.readAt) : null;
  const shares: SharesLike = p.ctxShares ?? (kept?.data ? digestShares(kept.data) : null);
  const small = smallFor(close?.close ?? null, facts?.ttm ?? null);
  const row = cardRow({ symbol, name, close: close?.close ?? NaN, counted: true, facts, lean, quarters, flows, shares, news: p.news, evidence: held ? null : p.evidence, doubts: figureDoubts(figures!, p.today), results: p.results, small });
  return { ...base, status: "ok", why: null, row, business: businessLine(row), source: p.picked ? SOURCE_WORDS[p.picked.from] : null, small };
}

/** True when a card's "evidence from the latest report" is worth asking the SEC step for. */
const wantsEvidence = (card: GrowthCard): boolean => !!card.row?.outlook && card.row.outlook.cls !== "too-few" && card.row.outlook.cls !== "no-revenue";

/** One company's growth card from the store. Null only for a symbol that cannot be a US stock's. */
export async function growthCardFor(symbolIn: string, opts: { sql?: Sql; name?: string | null; deps?: GrowthCardDeps } = {}): Promise<GrowthCard | null> {
  const symbol = cardSymbol(symbolIn);
  if (!symbol) return null;
  const deps = opts.deps ?? {};
  const now = deps.now ?? Date.now();
  const sql = opts.sql ?? (await (await import("./db.ts")).getSql());
  const results = deps.results ?? (await import("./revgrowth-results.ts")).revgrowthResults;
  const today = (await import("./nyse-calendar.ts")).newYorkNow(now).day;

  const [{ figuresFor }, { sharesFor }] = await Promise.all([import("./growth-any.server.ts"), import("./cheap-accel.server.ts")]);
  const [picked, keptRow, close, listed, evidenceRow, storedNews, ctxShares] = await Promise.all([
    figuresFor(sql, [symbol]).then((m) => m.get(symbol) ?? null).catch(() => null),
    kv<Kept>(sql, `${SEC}${symbol}`).catch(() => null),
    lastClose(sql, symbol),
    (deps.listed ?? ((s) => listedDefault(s, sql)))(symbol).catch(() => null),
    kv<Evidence>(sql, `${EVIDENCE_PREFIX}${symbol}`).catch(() => null),
    kv<{ readAt: string; items: NewsItem[] }>(sql, `${NEWS}${symbol}`).catch(() => null),
    sharesFor(sql, [symbol]).then((m) => m.get(symbol) ?? null).catch(() => null),
  ]);
  const kept = keptRow?.value ?? null;
  // Headlines: the Under $10 feed's stored copy when there is one, else the news store's stories tagged with the ticker.
  let news: { readAt: string; items: NewsItem[] } | null = storedNews?.value && Array.isArray(storedNews.value.items) ? storedNews.value : null;
  if (!news && picked?.stored.figures) {
    const stories = await (deps.stories ?? (async (s: string) => (await (await import("./news-pipeline.server.ts")).loadAssetNews(s, "equity", sql, now)).map((i) => ({ title: i.title, url: i.url, date: i.at }))))(symbol).catch(() => null);
    if (stories) news = { readAt: new Date(now).toISOString(), items: stories.filter((i) => Date.parse(i.date) > now - 14 * 86_400_000).slice(0, 20) };
  }
  const card = assemble({ symbol, givenName: opts.name ?? null, picked, kept, close, listed: listed ?? null, evidence: evidenceRow?.value ?? null, news, ctxShares, results, today });
  if (!card.row) {
    // Only a company the SEC step could still read is queued: never a fund or a symbol the SEC's list does not hold.
    const queued = card.status === "unread" ? await queueCard(sql, symbol, now) : false;
    const neverRead = !(kept && typeof kept.at === "number");
    return { ...card, queued, why: card.status === "unread" && neverRead && !queued ? "Figures not read yet: nothing has been read from the SEC for this company, and the queue for the next reads is full just now. It is read when its turn comes." : card.why };
  }
  // Evidence is read from the same SEC file by the "sec figures" step; a card without it waits in the queue once
  // (the step notes a company it tried and found nothing to keep for, so it does not wait for ever).
  let queued = false;
  if (!evidenceRow && wantsEvidence(card)) {
    const tried = (await kv<Record<string, number>>(sql, EVIDENCE_TRIED_KEY).catch(() => null))?.value ?? {};
    if (!(typeof tried[symbol] === "number" && now - tried[symbol] < 7 * 86_400_000)) queued = await queueCard(sql, symbol, now);
  }
  return { ...card, queued };
}

/** What the wide list hands in for each company: its name, close and what the listing master says it is. */
export type CardAsk = { symbol: string; name?: string | null; close?: { close: number; day: string; source: string } | null; listed?: (ListedAs & { name?: string }) | null };

/**
 * Many companies' cards in a handful of queries (the "All stocks under $10" table): the same parts and the same
 * assembly as growthCardFor, without headlines (a table row shows none) and without queueing (the SEC step orders the
 * wide list itself). `evidenceSettled` says whether a card's evidence is kept or was tried and had none.
 */
export async function growthCardsFor(sql: Sql, asks: readonly CardAsk[], opts: { now?: number; results?: RevgrowthResults } = {}): Promise<Map<string, { card: GrowthCard; evidenceSettled: boolean }>> {
  const out = new Map<string, { card: GrowthCard; evidenceSettled: boolean }>();
  const now = opts.now ?? Date.now();
  const symbols = [...new Set(asks.map((a) => a.symbol))];
  if (!symbols.length) return out;
  const results = opts.results ?? (await import("./revgrowth-results.ts")).revgrowthResults;
  const today = (await import("./nyse-calendar.ts")).newYorkNow(now).day;
  const [{ figuresFor }, { sharesFor }] = await Promise.all([import("./growth-any.server.ts"), import("./cheap-accel.server.ts")]);
  const keys = (prefix: string) => symbols.map((s) => `${prefix}${s}`);
  const [picked, keptRows, evidenceRows, ctxShares, triedRow] = await Promise.all([
    figuresFor(sql, symbols),
    sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys(SEC)}::text[])`,
    sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys(EVIDENCE_PREFIX)}::text[])`.catch(() => []),
    sharesFor(sql, symbols).catch(() => new Map()),
    kv<Record<string, number>>(sql, EVIDENCE_TRIED_KEY).catch(() => null),
  ]);
  const kept = new Map(keptRows.map((r) => [r.key.slice(SEC.length), asJson<Kept>(r.value)]));
  const evidence = new Map(evidenceRows.map((r) => [r.key.slice(EVIDENCE_PREFIX.length), asJson<Evidence>(r.value)]));
  const tried = triedRow?.value ?? {};
  for (const a of asks) {
    if (out.has(a.symbol)) continue;
    const card = assemble({ symbol: a.symbol, givenName: a.name ?? null, picked: picked.get(a.symbol) ?? null, kept: kept.get(a.symbol) ?? null, close: a.close ?? null, listed: a.listed ?? null, evidence: evidence.get(a.symbol) ?? null, news: null, ctxShares: ctxShares.get(a.symbol) ?? null, results, today });
    const settled = evidence.has(a.symbol) || (typeof tried[a.symbol] === "number" && now - tried[a.symbol] < 7 * 86_400_000) || !wantsEvidence(card);
    out.set(a.symbol, { card, evidenceSettled: settled });
  }
  return out;
}
