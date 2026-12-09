// Business growth and headlines for the "Under $10" page (register
// 2026-12-02-cheap-growth-forward): the collector, the grader and the loader.
// Runs after the cheap collector (cheap-forward.server.ts) and reads its newest
// "cheap-base" session for the cheap group and its "cheap-a" / "cheap-b" rows for
// the price-flagged stocks.
//
// Figures: each cheap-group company's filed quarters from the Nasdaq site API
// (api.nasdaq.com, keyless), at most once every 7 days a company, a bounded number
// a pass inside a time budget (both set in cheap-growth-pace.ts, with the reading
// order and the reasoning), stored in kv under "cheap-growth-figs:<SYMBOL>"
// with the read date. Headlines: Yahoo's per-company RSS feed
// (feeds.finance.yahoo.com, keyless, the feed loadCompanyNews reads), only for
// stocks in arm G or E or flagged by the price arms that session, stored in kv
// under "cheap-growth-news:<SYMBOL>".
//
// Rows, in the estimates table under their own kinds (no new table):
//   cheap-growth-g / -e / -n   one row per counted flag (first per arm per 60 sessions),
//   cheap-growth-nflip         arm N with the headline score's sign flipped, kept only for N's check,
//                              subject = symbol, slot = session day, quoted = the close.
//   cheap-growth-base          one row per session, subject = "group": the cheap group and its
//                              closes, today's lists, the counted flags and the coverage counts.
// Written after the close and before the next session opens, so before any outcome
// exists; a session missed in that window is skipped, never written late. A
// repeat run is harmless: (kind, subject, slot) is unique and inserts do nothing
// on a conflict. Graded once 60 later sessions are known; each arm is judged once
// and the judgement is kept in kv under "cheap-growth-verdicts".
//
// A 403, a 429 or a web page from any host is a refusal: it is written to kv under
// "cheap-growth-refusal" and reads from that host by this record STOP for good (the
// affected arm waits) until a person has looked and deletes that host's entry from
// the kv key; no other client is tried. The cheap collector's own Yahoo refusal is
// honoured too while it is in force.
import { cashPile, mergeFlows, type CashPile } from "./cash-pile.ts";
import { chaseSet, loadReported } from "./financials-fresh.server.ts";
import { newerReported, reportedOf } from "./financials-fresh.ts";
import { getSql, type Sql } from "@/lib/db";
import {
  GROWTH_ARMS,
  GROWTH_BASE_KIND,
  GROWTH_KINDS,
  GROWTH_RULE,
  GROWTH_SEED,
  ageNote,
  armE,
  armG,
  armN,
  armNFlipped,
  computeFacts,
  gradeBase60,
  gradeFlag60,
  growthBaseTally,
  growthDecisionEnd,
  growthDueAt,
  growthGivenUp,
  growthSummary,
  growthTally,
  judgeArm,
  judgeN,
  mergeFigures,
  newsLean,
  parseRevenuePage,
  parseStatements,
  parseYahooRss,
  usable,
  type Facts,
  type Figures,
  type GrowthArm,
  type GrowthBaseAggregate,
  type GrowthFlag,
  type GrowthTally,
  type Judgement,
  type Lean,
  type NewsItem,
  type QuarterFig,
  type Tri,
} from "@/lib/cheap-growth";
import { businessNote, figureDoubts, noteSentence, type BusinessNote, type NoteFigures } from "@/lib/business-note";
import { BASE_KIND as CHEAP_BASE_KIND, FORWARD_KINDS as CHEAP_KINDS } from "@/lib/cheap-forward";
import type { BaseRecord, BaseTally } from "@/lib/cheap-forward";
import type { Obs } from "@/lib/cheap-screen";
import { FIGURES_PASS_MS, FIGURES_PER_PASS, SESSION_OWN_MS, figuresOrder, finishEstimate, type FinishEstimate } from "@/lib/cheap-growth-pace";
import { gradeCheapAccelWith, loadAccelBoard, sharesFor, writeAccelSessionWith, type AccelBoard } from "@/lib/cheap-accel.server";
import { rowTrend, type RowTrend } from "@/lib/growth-row";
import { closerRead, outlook, type Outlook } from "@/lib/revgrowth-card";
import { revgrowthA, revgrowthB, revgrowthC, revgrowthD, revgrowthResults } from "@/lib/revgrowth-results";
import { EVIDENCE_PREFIX, type Evidence } from "@/lib/revgrowth-evidence";

const NASDAQ = "api.nasdaq.com";
const RSS = "feeds.finance.yahoo.com";
const CHART = "query1.finance.yahoo.com";
const NASDAQ_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
};
const YAHOO_HEADERS = { Accept: "application/json, application/rss+xml, application/xml, text/xml", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };

const FIGS = "cheap-growth-figs:";
const NEWS = "cheap-growth-news:";
const REFUSAL_KEY = "cheap-growth-refusal";
const CHEAP_REFUSAL_KEY = "cheap-refusal";
const VERDICTS_KEY = "cheap-growth-verdicts";
const COOL_OFF_MS = 24 * 3600 * 1000;
/** Polite spacing between requests to one host. */
const GAP_MS = 300;
/** At most this many companies' figures a pass, whatever the budget (80; it was 40). */
const MAX_COMPANIES = FIGURES_PER_PASS;
/** At most this many headline feeds a pass, whatever the budget; the rest wait for the next pass. */
const MAX_HEADLINE_READS = 60;

class Refused extends Error {
  constructor(
    readonly host: string,
    readonly status: number,
  ) {
    super(`${host} refused (${status})`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Fetch with refusal detection. `json` answers must not be web pages; RSS must not be HTML either. */
async function fetchFrom(host: string, url: string, headers: Record<string, string>, as: "json" | "text", ms = 15000): Promise<unknown> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`${host} ${res.status}`);
  }
  return as === "json" ? res.json() : res.text();
}

type Refusals = Record<string, { status: number; at: string }>;

async function refusals(sql: Sql): Promise<Refusals> {
  return (await readKv<Refusals>(sql, REFUSAL_KEY))?.value ?? {};
}

async function noteRefusal(sql: Sql, e: Refused): Promise<void> {
  const all = await refusals(sql);
  all[e.host] = { status: e.status, at: new Date().toISOString() };
  await writeKv(sql, REFUSAL_KEY, all);
}

/**
 * True once this record has been refused by the host, at any time: the stop is for
 * good, until a person removes the host's entry from "cheap-growth-refusal". The
 * cheap collector's own Yahoo refusal also stops the chart host while that
 * collector honours it (a day).
 */
async function cooling(sql: Sql, host: string, now: Date): Promise<boolean> {
  const all = await refusals(sql);
  if (all[host]) return true;
  // The other readers of the same host (analyst-insider.server.ts, and the on-demand earnings reader) record their
  // refusals under "analyst-insider-refusal". One reader per host: a refusal any of them met stops this one too,
  // until a person clears it, as analyst-insider.server.ts itself treats that record.
  if (host === NASDAQ) {
    const other = (await readKv<{ host?: string }>(sql, "analyst-insider-refusal"))?.value;
    if (other && typeof other === "object" && (other.host == null || other.host === NASDAQ)) return true;
  }
  if (host === CHART) {
    const at = (await readKv<{ at?: string }>(sql, CHEAP_REFUSAL_KEY))?.value?.at;
    const t = at ? Date.parse(at) : NaN;
    return Number.isFinite(t) && now.getTime() - t < COOL_OFF_MS;
  }
  return false;
}

// ------------------------------------------------------------------ reads

/** The cheap list writes a share class with a dash (BRK-B); the Nasdaq pages use a dot. */
const nasdaqSymbol = (s: string) => s.replace(/-/g, ".");

type StoredFigs = { readAt: string; status: "ok" | "none" | "error"; figures: NoteFigures | null; note?: string };
type StoredNews = { readAt: string; items: NewsItem[] };

/** One company's figures from the two Nasdaq pages. Throws Refused. */
async function readFigures(symbol: string): Promise<StoredFigs> {
  const readAt = new Date().toISOString();
  const base = `https://${NASDAQ}/api/company/${encodeURIComponent(nasdaqSymbol(symbol))}`;
  // The company's two pages are asked for together, which halves the time a company takes; companies are still read one at a time.
  const [statementsBody, pageBody] = await Promise.all([fetchFrom(NASDAQ, `${base}/financials?frequency=2`, NASDAQ_HEADERS, "json"), fetchFrom(NASDAQ, `${base}/revenue?limit=1`, NASDAQ_HEADERS, "json")]);
  const statements = parseStatements(statementsBody);
  if (!statements) return { readAt, status: "none", figures: null };
  const page = parseRevenuePage(pageBody);
  const figures = mergeFigures(statements, page);
  // Every statement quarter's cash and operating cash flow is kept too, so the page can say cash use over a year.
  return { readAt, status: figures ? "ok" : "none", figures: figures ? { ...figures, flows: statements.map((q) => ({ end: q.end, cash: q.cash, shortTerm: q.shortTerm, ocf: q.ocf, debt: q.debt ?? null, grossProfit: q.grossProfit ?? null })) } : null };
}

/** One company's recent headlines (14 days, at most 20). Throws Refused. */
async function readNews(symbol: string, now: Date): Promise<StoredNews> {
  const xml = String(await fetchFrom(RSS, `https://${RSS}/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`, YAHOO_HEADERS, "text", 10000));
  const since = now.getTime() - GROWTH_RULE.nWindowDays * 86400000;
  return { readAt: now.toISOString(), items: parseYahooRss(xml).filter((i) => Date.parse(i.date) > since).slice(0, 20) };
}

type Dated = { days: string[]; closes: number[] };

/** A year of daily closes with dates, twenty symbols a request, five requests at a time. Throws Refused. */
async function sparkSeries(symbols: string[]): Promise<Map<string, Dated>> {
  const out = new Map<string, Dated>();
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  let refused: Refused | null = null;
  for (let i = 0; i < chunks.length && !refused; i += 5) {
    await Promise.all(
      chunks.slice(i, i + 5).map(async (chunk) => {
        try {
          const url = `https://${CHART}/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=1y&interval=1d`;
          const data = (await fetchFrom(CHART, url, YAHOO_HEADERS, "json", 20000)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
          for (const row of data.spark?.result ?? []) {
            const stamps = row.response?.[0]?.timestamp ?? [];
            const raw = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
            const days: string[] = [];
            const closes: number[] = [];
            raw.forEach((c, k) => {
              if (c == null || !Number.isFinite(c) || !(c > 0) || !stamps[k]) return;
              const day = new Date(stamps[k] * 1000).toISOString().slice(0, 10);
              if (days.length && days[days.length - 1] === day) closes[closes.length - 1] = c;
              else {
                days.push(day);
                closes.push(c);
              }
            });
            if (row.symbol && closes.length) out.set(row.symbol, { days, closes });
          }
        } catch (error) {
          if (error instanceof Refused) refused = error;
          /* otherwise one batch can fail */
        }
      }),
    );
  }
  if (refused) throw refused;
  return out;
}

// ------------------------------------------------------------------ stored state

async function figsIndex(sql: Sql): Promise<Map<string, { readAt: string; status: string; flows: boolean }>> {
  const rows = await sql<{ key: string; read_at: string | null; status: string | null; flows: boolean | null }>`select key, value->>'readAt' as read_at, value->>'status' as status, (value->'figures'->'flows') is not null as flows from kv where key like ${`${FIGS}%`}`;
  return new Map(rows.map((r) => [r.key.slice(FIGS.length), { readAt: r.read_at ?? "", status: r.status ?? "", flows: r.flows === true }]));
}

async function loadPrefixed<T>(sql: Sql, prefix: string, only?: Set<string>): Promise<Map<string, T>> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${`${prefix}%`}`;
  const out = new Map<string, T>();
  for (const r of rows) {
    const s = r.key.slice(prefix.length);
    if (!only || only.has(s)) out.set(s, asJson<T>(r.value));
  }
  return out;
}

type CheapBaseDetail = { day: string; members: Array<[string, number]> };

async function latestCheapSession(sql: Sql): Promise<{ day: string; members: Array<[string, number]>; priceFlagged: string[] } | null> {
  const [row] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${CHEAP_BASE_KIND} order by slot desc limit 1`;
  if (!row) return null;
  const detail = asJson<CheapBaseDetail>(row.detail);
  const flagged = await sql<{ subject: string }>`select distinct subject from estimates where kind in (${CHEAP_KINDS.A}, ${CHEAP_KINDS.B}) and slot = ${row.slot}`;
  return { day: row.slot, members: detail.members ?? [], priceFlagged: flagged.map((f) => f.subject).sort() };
}

/** The next weekday after `day`. */
function nextWeekday(day: string): string {
  let t = Date.parse(`${day}T00:00:00Z`) + 86400000;
  while ([0, 6].includes(new Date(t).getUTCDay())) t += 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** A session may be written from its close until before the next weekday's open (13:30 UTC, the earliest US open of the year). */
export const writeWindowOpen = (day: string, now: Date): boolean => now.getTime() >= Date.parse(`${day}T21:00:00Z`) && now.getTime() < Date.parse(`${nextWeekday(day)}T13:30:00Z`);

// ------------------------------------------------------------------ collector

/** What the site's lists name now: the newest growth session's lists, the Picks lists, the model portfolio and the spike scan. A store that cannot be read names nothing. */
async function listedNow(sql: Sql): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    const [row] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${GROWTH_BASE_KIND} order by slot desc limit 1`;
    const lists = row ? asJson<{ lists?: Record<string, string[]> }>(row.detail).lists : null;
    for (const list of Object.values(lists ?? {})) for (const s of Array.isArray(list) ? list : []) out.add(String(s));
  } catch { /* no session yet */ }
  try {
    const stores = await (await import("@/lib/stock-lists.server")).loadListStores(sql);
    for (const s of [...(stores.picks?.buy ?? []), ...(stores.picks?.avoid ?? []), ...(stores.portfolio?.holdings ?? []), ...(stores.spikes?.rows ?? [])]) out.add(s.symbol.toUpperCase());
  } catch { /* the lists are a reading order only; without them the old order stands */ }
  return out;
}

/** Figures for as many due companies as the budget allows: price-flagged first, then never read (those on one of the site's lists before the rest), then the oldest. */
async function rotateFigures(sql: Sql, members: string[], priority: string[], until: number, now: Date, maxCompanies: number): Promise<string> {
  if (await cooling(sql, NASDAQ, now)) return `figures stopped: ${NASDAQ} refused this server`;
  const index = await figsIndex(sql);
  const weekAgo = now.getTime() - GROWTH_RULE.rereadDays * 86400000;
  const dayAgo = now.getTime() - 86400000;
  const first = new Set(priority);
  // A company that reported a quarter newer than the one stored is asked again once a day until it appears
  // (financials-fresh.ts chaseDue); it goes first among the price-flagged ones, at the same pace.
  const chase = await chaseSet(sql, FIGS, now.getTime());
  const due = (s: string) => {
    const r = index.get(s);
    if (!r) return true;
    if (chase.has(s)) return true;
    // A flagged company read before the yearly cash figures were kept is read once more, so its note is complete.
    if (first.has(s) && r.status === "ok" && !r.flows) return true;
    const t = Date.parse(r.readAt);
    if (!Number.isFinite(t)) return true;
    return r.status === "error" ? t < dayAgo : t < weekAgo;
  };
  const order = figuresOrder(members, [...members.filter((s) => chase.has(s)), ...priority], await listedNow(sql), index).filter(due);
  let read = 0;
  let failed = 0;
  let streak = 0;
  for (const symbol of order) {
    if (Date.now() >= until || read + failed >= maxCompanies) break;
    try {
      const stored = await readFigures(symbol);
      // Older quarters the source no longer shows are kept (up to eight), so a year-ago cash pile can be given.
      if (stored.figures?.flows && index.has(symbol)) {
        const prior = (await readKv<StoredFigs>(sql, `${FIGS}${symbol}`))?.value;
        stored.figures.flows = mergeFlows(prior?.figures?.flows, stored.figures.flows);
      }
      await writeKv(sql, `${FIGS}${symbol}`, stored);
      read += 1;
      streak = 0;
    } catch (error) {
      if (error instanceof Refused) {
        await noteRefusal(sql, error);
        return `figures stopped: ${error.message} after ${read} read`;
      }
      await writeKv(sql, `${FIGS}${symbol}`, { readAt: new Date().toISOString(), status: "error", figures: index.has(symbol) ? ((await readKv<StoredFigs>(sql, `${FIGS}${symbol}`))?.value?.figures ?? null) : null, note: error instanceof Error ? error.message.slice(0, 120) : "failed" } satisfies StoredFigs);
      failed += 1;
      streak += 1;
      // Three failures in a row is a host that is not answering this server; stop the pass rather than hammer it.
      if (streak >= 3) break;
    }
    await sleep(GAP_MS);
  }
  const left = order.length - read - failed;
  return `figures read ${read}${failed ? `, ${failed} failed` : ""}, ${Math.max(0, left)} due`;
}

type GrowthBaseDetail = {
  day: string;
  members: Array<[string, number]>;
  /** Everyone meeting each arm today, counted or not. */
  lists: Record<GrowthArm, string[]>;
  /** The flags counted (first per arm per 60 sessions) and written as rows. */
  counted: Record<GrowthArm, string[]>;
  facts: Record<string, Facts>;
  news: Record<string, Lean>;
  coverage: { group: number; usable: number; noFigures: number; stale: number; problem: number; unclearG: number; unclearE: number; headlineEligible: number; noHeadlines: number; newsWaited: boolean };
};

type FlagDetail = { day: string; close: number; name: string; facts: Facts; summary: string; ageNote: string; ageDays: number; figuresReadAt: string | null; news: Lean | null };

/** Today's session: lists, counted flags and the base, once headlines are in. */
async function writeSession(sql: Sql, cheap: { day: string; members: Array<[string, number]>; priceFlagged: string[] }, until: number, now: Date): Promise<string> {
  const day = cheap.day;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${GROWTH_BASE_KIND} and slot = ${day}`;
  if (Number(have?.n)) return `session ${day} already written`;
  if (!writeWindowOpen(day, now)) return `session ${day} not written: outside the window between its close and the next open`;
  if (!cheap.members.length) return `session ${day}: no cheap group`;

  const symbols = cheap.members.map(([s]) => s);
  const figs = await loadPrefixed<StoredFigs>(sql, FIGS, new Set(symbols));
  const facts = new Map<string, Facts>();
  const tri: Record<"G" | "E", Map<string, Tri>> = { G: new Map(), E: new Map() };
  const cov = { group: symbols.length, usable: 0, noFigures: 0, stale: 0, problem: 0, unclearG: 0, unclearE: 0, headlineEligible: 0, noHeadlines: 0, newsWaited: false };
  for (const s of symbols) {
    const stored = figs.get(s);
    const f = stored?.figures ? computeFacts(stored.figures, day) : null;
    if (!stored?.figures || !f) {
      cov.noFigures += 1;
      continue;
    }
    if (stored.figures.problem) {
      cov.problem += 1;
      continue;
    }
    if (!usable(f, stored.figures)) {
      cov.stale += 1;
      continue;
    }
    cov.usable += 1;
    facts.set(s, f);
    const g = armG(f);
    const e = armE(f);
    tri.G.set(s, g);
    tri.E.set(s, e);
    if (g === "unclear") cov.unclearG += 1;
    if (e === "unclear") cov.unclearE += 1;
  }
  const G = symbols.filter((s) => tri.G.get(s) === "yes");
  const E = symbols.filter((s) => tri.E.get(s) === "yes");
  const inGE = new Set([...G, ...E]);
  const eligible = [...new Set([...G, ...E, ...cheap.priceFlagged])].sort();
  cov.headlineEligible = eligible.length;

  // Headlines read after this session's close, for every eligible stock.
  const closeAt = Date.parse(`${day}T21:00:00Z`);
  const news = await loadPrefixed<StoredNews>(sql, NEWS, new Set(eligible));
  const need = eligible.filter((s) => {
    const t = Date.parse(news.get(s)?.readAt ?? "");
    return !(Number.isFinite(t) && t >= closeAt);
  });
  if (need.length && (await cooling(sql, RSS, now))) cov.newsWaited = true;
  else {
    for (const [k, s] of need.entries()) {
      if (Date.now() >= until || k >= MAX_HEADLINE_READS) return `session ${day}: headlines read for ${eligible.length - need.length + k} of ${eligible.length}, the rest next pass`;
      try {
        const n = await readNews(s, new Date());
        news.set(s, n);
        await writeKv(sql, `${NEWS}${s}`, n);
      } catch (error) {
        if (error instanceof Refused) {
          await noteRefusal(sql, error);
          cov.newsWaited = true;
          break;
        }
        // One feed failing leaves that stock without headlines today.
        news.set(s, { readAt: new Date().toISOString(), items: [] });
      }
      await sleep(GAP_MS);
    }
  }
  const lean = new Map<string, Lean>();
  for (const s of eligible) {
    const n = news.get(s);
    if (!n || cov.newsWaited) continue;
    lean.set(s, newsLean(n.items, n.readAt));
  }
  cov.noHeadlines = eligible.filter((s) => (lean.get(s)?.count ?? 0) === 0).length;
  const N = cov.newsWaited ? [] : [...inGE].filter((s) => armN(true, lean.get(s) ?? null)).sort();
  const F = cov.newsWaited ? [] : [...inGE].filter((s) => armNFlipped(true, lean.get(s) ?? null)).sort();

  // First flag per arm per 60 sessions: skip a stock counted in the same arm in the 59 market sessions
  // before this one. Sessions are counted on the cheap collector's calendar (one row per market session),
  // not on this record's written sessions, so a session this record missed does not stretch the block.
  const calendar = await sql<{ slot: string }>`select slot from estimates where kind = ${CHEAP_BASE_KIND} and slot < ${day} order by slot desc limit ${GROWTH_RULE.horizon - 1}`;
  const from = calendar.length ? calendar[calendar.length - 1].slot : day;
  const prior = await sql<{ detail: unknown }>`select detail from estimates where kind = ${GROWTH_BASE_KIND} and slot < ${day} and slot >= ${from}`;
  const recent: Record<GrowthArm, Set<string>> = { G: new Set(), E: new Set(), N: new Set(), F: new Set() };
  for (const row of prior) {
    const d = asJson<GrowthBaseDetail>(row.detail);
    for (const arm of ["G", "E", "N", "F"] as GrowthArm[]) for (const s of d.counted?.[arm] ?? []) recent[arm].add(s);
  }
  const lists: Record<GrowthArm, string[]> = { G, E, N, F };
  const counted = Object.fromEntries((Object.keys(lists) as GrowthArm[]).map((a) => [a, lists[a].filter((s) => !recent[a].has(s))])) as Record<GrowthArm, string[]>;
  const shown = new Set([...eligible]);
  const detail: GrowthBaseDetail = {
    day,
    members: cheap.members,
    lists,
    counted,
    facts: Object.fromEntries([...shown].filter((s) => facts.has(s)).map((s) => [s, facts.get(s)!])),
    news: Object.fromEntries([...lean]),
    coverage: cov,
  };
  const due = growthDueAt(day);
  const { cheapUniverse } = await import("@/lib/cheap-universe-data");
  const names = new Map(cheapUniverse.markets.map((m) => [m.s, m.n]));
  const closes = new Map(cheap.members);
  type Row = { kind: string; subject: string; slot: string; due_at: string; quoted: number; detail: unknown };
  const rows: Row[] = [];
  for (const arm of ["G", "E", "N", "F"] as GrowthArm[]) {
    for (const s of counted[arm]) {
      const f = facts.get(s)!;
      const l = lean.get(s) ?? null;
      const d: FlagDetail = { day, close: closes.get(s)!, name: names.get(s) ?? s, facts: f, summary: growthSummary(f, l), ageNote: ageNote(f), ageDays: f.ageDays, figuresReadAt: figs.get(s)?.readAt ?? null, news: l };
      rows.push({ kind: GROWTH_KINDS[arm], subject: s, slot: day, due_at: due, quoted: d.close, detail: d });
    }
  }
  rows.push({ kind: GROWTH_BASE_KIND, subject: "group", slot: day, due_at: due, quoted: symbols.length, detail });
  // One statement, so the session's flags and its base row are written together or not at all: a pass
  // that dies half-way cannot leave a base row whose counted flags are missing, and a session whose base
  // row exists is never written again.
  await sql`
    insert into estimates (kind, subject, slot, due_at, quoted, detail)
    select r.kind, r.subject, r.slot, r.due_at::timestamptz, r.quoted, r.detail
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(kind text, subject text, slot text, due_at text, quoted float8, detail jsonb)
    where not exists (select 1 from estimates e where e.kind = ${GROWTH_BASE_KIND} and e.slot = ${day})
    on conflict (kind, subject, slot) do nothing`;
  return `session ${day} written: group ${symbols.length}, usable figures ${cov.usable}, G ${counted.G.length}/${G.length}, E ${counted.E.length}/${E.length}, N ${cov.newsWaited ? "waits (headline feed refused)" : `${counted.N.length}/${N.length}`}`;
}

/**
 * After the cheap collector: the SEC cross-check for the flagged stocks, then the
 * figures rotation for up to a minute (FIGURES_PASS_MS, counted from when the SEC
 * check has finished, so that check no longer eats the rotation's time), then
 * today's session if it is due and in its window. While a session waits, the
 * rotation gets half its time and the session the other half plus SESSION_OWN_MS.
 * `budgetMs` is the rotation's time; the request rate to the host is unchanged.
 */
export async function collectCheapGrowth(sql: Sql, opts: { now?: Date; budgetMs?: number; maxCompanies?: number } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const budget = opts.budgetMs ?? FIGURES_PASS_MS;
  const cheap = await latestCheapSession(sql);
  if (!cheap) return "cheap growth waits for the first cheap session";
  const notes: string[] = [];
  const symbols = cheap.members.map(([s]) => s);
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${GROWTH_BASE_KIND} and slot = ${cheap.day}`;
  const sessionPending = !Number(have?.n) && writeWindowOpen(cheap.day, now);
  try {
    // While a session is waiting, the rotation gets half the budget, price-flagged stocks first.
    notes.push(await (await import("@/lib/sec-check.server")).collectSecCheck(sql, cheap.priceFlagged, now).catch((e) => `sec check failed: ${e instanceof Error ? e.message : "unknown"}`));
    const started = Date.now();
    notes.push(await rotateFigures(sql, symbols, cheap.priceFlagged, started + (sessionPending ? budget / 2 : budget), now, opts.maxCompanies ?? MAX_COMPANIES));
    if (sessionPending) notes.push(await writeSession(sql, cheap, started + budget + SESSION_OWN_MS, now));
    // The acceleration record (2026-12-07-cheap-accel-forward) writes its own rows for a day the growth record wrote.
    notes.push(await writeAccelSessionWith(sql, now, { windowOpen: writeWindowOpen }).catch((e) => `accel failed: ${e instanceof Error ? e.message : "unknown"}`));
    // The revenue-continuation record (2026-12-08-revgrowth-forward): one estimate per company and reported quarter, graded
    // at its next report. Store only; silent until the history run has produced a scored model.
    const fwd = await import("@/lib/revgrowth-forward.server");
    notes.push(await fwd.gradeRevgrowthForward(sql, now).catch((e) => `revgrowth grading failed: ${e instanceof Error ? e.message : "unknown"}`));
    notes.push(await fwd.writeRevgrowthForward(sql, revgrowthResults, now).catch((e) => `revgrowth forward failed: ${e instanceof Error ? e.message : "unknown"}`));
  } catch (error) {
    if (error instanceof Refused) {
      await noteRefusal(sql, error);
      notes.push(`stopped: ${error.message}`);
    } else throw error;
  }
  return `cheap growth: ${notes.join("; ")}`;
}

// ------------------------------------------------------------------ grading

type Verdicts = Partial<Record<GrowthArm, Judgement & { judgedAt: string }>>;

const ALL_KINDS = [GROWTH_KINDS.G, GROWTH_KINDS.E, GROWTH_KINDS.N, GROWTH_KINDS.F];
const armOfKind = (kind: string): GrowthArm => (Object.entries(GROWTH_KINDS).find(([, k]) => k === kind)?.[0] ?? "G") as GrowthArm;

/** Grades rows whose 60 later sessions are known, then judges any arm whose decision point has come. */
export async function gradeCheapGrowth(sql: Sql, now: Date = new Date()): Promise<string> {
  if (await cooling(sql, CHART, now)) return "cheap growth grading paused after a refusal";
  const due = await sql<{ id: number; kind: string; subject: string; slot: string; detail: unknown }>`
    select id, kind, subject, slot, case when kind = ${GROWTH_BASE_KIND} then detail else null end as detail from estimates
    where kind in (${GROWTH_KINDS.G}, ${GROWTH_KINDS.E}, ${GROWTH_KINDS.N}, ${GROWTH_KINDS.F}, ${GROWTH_BASE_KIND}) and graded_at is null and due_at < ${now.toISOString()}::timestamptz
    order by slot limit 400`;
  let graded = 0;
  let closed = 0;
  if (due.length) {
    const symbols = new Set<string>();
    const bases: Array<{ id: number; slot: string; members: Array<[string, number]> }> = [];
    for (const row of due) {
      if (row.kind === GROWTH_BASE_KIND) {
        // A few sessions of the base at a time; each is hundreds of symbols.
        if (bases.length >= 3) continue;
        const members = asJson<GrowthBaseDetail>(row.detail).members ?? [];
        bases.push({ id: row.id, slot: row.slot, members });
        for (const [s] of members) symbols.add(s);
      } else symbols.add(row.subject);
    }
    let series: Map<string, Dated>;
    try {
      series = await sparkSeries([...symbols]);
    } catch (error) {
      if (error instanceof Refused) {
        await noteRefusal(sql, error);
        return `cheap growth grading stopped: ${error.message}`;
      }
      throw error;
    }
    for (const row of due) {
      if (row.kind === GROWTH_BASE_KIND) continue;
      const o = gradeFlag60(row.slot, series.get(row.subject));
      if (o) {
        await sql`update estimates set graded_at = now(), hit = ${o.jump}, outcome = ${JSON.stringify(o)}::jsonb where id = ${row.id} and graded_at is null`;
        graded += 1;
      } else if (growthGivenUp(row.slot, now)) {
        await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ noPrice: true })}::jsonb where id = ${row.id} and graded_at is null`;
        closed += 1;
      }
    }
    for (const b of bases) {
      const agg = gradeBase60(b.slot, b.members, series);
      if (agg) {
        await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(agg)}::jsonb where id = ${b.id} and graded_at is null`;
        graded += 1;
      } else if (growthGivenUp(b.slot, now)) {
        await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ noPrice: true })}::jsonb where id = ${b.id} and graded_at is null`;
        closed += 1;
      }
    }
  }
  const judged = await judgeDue(sql, now);
  const accel = await gradeCheapAccelWith(sql, now, {
    paused: () => cooling(sql, CHART, now),
    series: (symbols) => sparkSeries(symbols),
    refused: async (e) => {
      if (!(e instanceof Refused)) return false;
      await noteRefusal(sql, e);
      return true;
    },
  }).catch((e) => `accel grading failed: ${e instanceof Error ? e.message : "unknown"}`);
  return `cheap growth graded ${graded}${closed ? `, ${closed} closed without prices` : ""}${judged ? `; ${judged}` : ""}; ${accel}`;
}

/** Each arm is judged once, at its decision point, and the judgement is kept. N is judged together with its flipped twin. */
async function judgeDue(sql: Sql, now: Date): Promise<string> {
  const verdicts = (await readKv<Verdicts>(sql, VERDICTS_KEY))?.value ?? {};
  const todo = (["G", "E", "N"] as const).filter((a) => !verdicts[a]);
  if (!todo.length) return "";
  const today = now.toISOString().slice(0, 10);
  const flags = await sql<{ kind: string; subject: string; slot: string; outcome: unknown; graded_at: string | null }>`
    select kind, subject, slot, outcome, graded_at::text as graded_at from estimates where kind in (${GROWTH_KINDS.G}, ${GROWTH_KINDS.E}, ${GROWTH_KINDS.N}, ${GROWTH_KINDS.F})`;
  const baseRows = await sql<{ slot: string; graded_at: string | null }>`select slot, graded_at::text as graded_at from estimates where kind = ${GROWTH_BASE_KIND} order by slot`;
  const baseDays = baseRows.map((b) => b.slot);
  const obsOf = (arm: GrowthArm): Obs[] =>
    flags
      .filter((f) => armOfKind(f.kind) === arm && f.outcome != null)
      .map((f) => ({ f, o: asJson<{ jump?: boolean; drop?: boolean; ret?: number; noPrice?: boolean }>(f.outcome) }))
      .filter(({ o }) => !o.noPrice && typeof o.ret === "number")
      .map(({ f, o }) => ({ symbol: f.subject, day: f.slot, jump: !!o.jump, drop: !!o.drop, ret: o.ret! }));
  const notes: string[] = [];
  let base: Array<{ day: string; agg: GrowthBaseAggregate | null }> | null = null;
  for (const arm of todo) {
    const obs = obsOf(arm);
    const end = growthDecisionEnd(obs.map((o) => o.day), baseDays, today);
    if (!end) continue;
    const pending = flags.some((f) => (armOfKind(f.kind) === arm || (arm === "N" && armOfKind(f.kind) === "F")) && f.slot <= end && !f.graded_at) || baseRows.some((b) => b.slot <= end && !b.graded_at);
    if (pending) {
      notes.push(`${arm} due, waiting for grading to ${end}`);
      continue;
    }
    if (!base) {
      const rows = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${GROWTH_BASE_KIND} and slot <= ${end} order by slot`;
      base = rows.map((r) => {
        const o = r.outcome == null ? null : asJson<GrowthBaseAggregate & { noPrice?: boolean }>(r.outcome);
        return { day: r.slot, agg: o && !o.noPrice ? o : null };
      });
    }
    const theBase = base.filter((b) => b.day <= end);
    const seed = GROWTH_SEED + { G: 1, E: 2, N: 3, F: 4 }[arm];
    let j = judgeArm(obs, theBase, end, seed);
    if (arm === "N") {
      const flipped = judgeArm(obsOf("F"), theBase, end, GROWTH_SEED + 4);
      verdicts.F = { ...flipped, judgedAt: now.toISOString() };
      j = judgeN(j, flipped);
    }
    verdicts[arm] = { ...j, judgedAt: now.toISOString() };
    notes.push(`${arm} judged ${j.verdict}`);
  }
  await writeKv(sql, VERDICTS_KEY, verdicts);
  return notes.join(", ");
}

// ------------------------------------------------------------------ the page

export type GrowthRow = {
  symbol: string;
  name: string;
  close: number;
  summary: string;
  ageNote: string | null;
  counted: boolean;
  /** The figures the rule read for this company on the list's day, as stored with the session. Display only. */
  facts: Facts | null;
  /** The quarters on file for the company up to the list's day, oldest first. Display only. */
  quarters: QuarterFig[];
  /** Revenue bars with year-on-year change and acceleration, margins, cash from the business, runway, share count change
   * and the scored headlines (growth-row.ts). Display only; absent on copies saved before 2026-12-07. */
  trend?: RowTrend;
  /** The headline lean the session stored for the row (net word score and count), for sorting. */
  lean?: Lean | null;
  /** "Will revenue growth continue?": the card's top line (revgrowth-card.ts). Absent on copies saved before 2026-12-09. */
  outlook?: Outlook;
  /** What the latest report's tagged figures beyond revenue say (revgrowth-evidence.ts); null until the SEC file has been read. */
  evidence?: Evidence | null;
};

/** One stored quarter of cash figures, as read from the source. */
export type GrowthFlow = { end: string; cash: number | null; shortTerm: number | null; ocf: number | null };

/** What the page shows beside one price-flagged stock. */
export type GrowthNoteData = {
  symbol: string;
  name: string;
  summary: string;
  ageNote: string | null;
  status: BusinessNote["status"];
  detail: BusinessNote;
  /** The stored quarters behind the note (revenue, then cash figures), oldest first. Display only. */
  quarters: QuarterFig[];
  flows: GrowthFlow[];
  /** The SEC's own copy of the quarterly revenue, when it has been read: quarters, the filing day and the reporting tag. */
  sec: { readAt: string | null; quarters: Array<{ end: string; val: number; form: string }>; filed: string | null; tag: string | null } | null;
  /** Cash pile now against the quarter before and a year ago, net cash, runway (cash-pile.ts). Display only. */
  pile?: CashPile | null;
  /** A report newer than the quarter shown, not yet in the source (financials-fresh.ts). */
  newerReported?: string | null;
};

export type GrowthBoard = {
  registerId: string;
  /** The newest session written for this record, and its group size. */
  day: string | null;
  groupSize: number;
  lists: Array<{ id: "G" | "E" | "N"; label: string; blurb: string; rows: GrowthRow[]; forward: GrowthTally }>;
  /** N with the headline score flipped: a check, not a list of its own. */
  flipped: GrowthTally;
  /** The stocks meeting the flipped check on the newest session. */
  flippedRows: GrowthRow[];
  base: BaseTally;
  /** For the price arms' newest session: a note per flagged stock. */
  priceDay: string | null;
  notes: Record<string, GrowthNoteData>;
  coverage: {
    /** Cheap-group companies in the newest price session. */
    group: number;
    /** Read at least once, read in the last 7 days, with figures on file, with nothing on file. */
    everRead: number;
    readThisWeek: number;
    withFigures: number;
    nothingOnFile: number;
    /** From the newest written session. */
    session: GrowthBaseDetail["coverage"] | null;
    /** When the unread companies are expected to be done, from the pace actually kept. null before any price session. */
    finish: FinishEstimate | null;
  };
  refusals: Array<{ host: string; status: number; at: string }>;
  /** The revenue-acceleration record (2026-12-07-cheap-accel-forward); absent on copies saved before it existed. */
  accel?: AccelBoard;
  /** How many listed rows carry each richer part, for the coverage line. */
  /** The revenue-continuation tests' state in plain words (revgrowth-results.ts), for the note above the lists. */
  revgrowth?: { status: "not run" | "scored"; headline: string; lines: string[]; forward?: string | null };
  rowCoverage?: { rows: number; withFigures: number; withHeadlines: number; withShares: number; withMargins: number; withOutlook?: number; notATrend?: number; withEvidence?: number; evidenceItems?: Record<string, number> };
};

export async function loadCheapGrowth(now: Date = new Date()): Promise<GrowthBoard> {
  const sql = await getSql();
  const today = now.toISOString().slice(0, 10);
  const flagRows = await sql<{ kind: string; subject: string; slot: string; detail: unknown; outcome: unknown }>`
    select kind, subject, slot, detail, outcome from estimates where kind in (${GROWTH_KINDS.G}, ${GROWTH_KINDS.E}, ${GROWTH_KINDS.N}, ${GROWTH_KINDS.F}) order by slot`;
  // The base's per-member outcomes are only needed to judge; the page reads the totals.
  const baseRows = await sql<{ slot: string; outcome: unknown }>`select slot, (outcome - 'o') as outcome from estimates where kind = ${GROWTH_BASE_KIND} order by slot`;
  const [latestRow] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${GROWTH_BASE_KIND} order by slot desc limit 1`;
  const latest = latestRow ? asJson<GrowthBaseDetail>(latestRow.detail) : null;
  const verdicts = (await readKv<Verdicts>(sql, VERDICTS_KEY))?.value ?? {};

  const flags: GrowthFlag[] = [];
  const todays = new Map<string, FlagDetail>();
  for (const r of flagRows) {
    const d = asJson<FlagDetail>(r.detail);
    const o = r.outcome == null ? null : asJson<Record<string, unknown>>(r.outcome);
    const noPrice = o?.noPrice === true;
    flags.push({ arm: armOfKind(r.kind), symbol: r.subject, day: r.slot, outcome: o && !noPrice ? (o as unknown as GrowthFlag["outcome"]) : null, noPrice, ageDays: d.ageDays ?? null });
    if (latestRow && r.slot === latestRow.slot) todays.set(r.subject, d);
  }
  const base: BaseRecord[] = baseRows.map((r) => {
    const o = r.outcome == null ? null : asJson<Record<string, unknown>>(r.outcome);
    return { day: r.slot, agg: o && !o.noPrice ? (o as unknown as BaseRecord["agg"]) : null };
  });
  const baseDays = baseRows.map((r) => r.slot);
  const tally = (arm: GrowthArm) => growthTally(arm, flags, baseDays, today, verdicts[arm] ?? null);

  const { cheapUniverse } = await import("@/lib/cheap-universe-data");
  const names = new Map(cheapUniverse.markets.map((m) => [m.s, m.n]));
  const closes = new Map(latest?.members ?? []);
  const listed = new Set(latest ? (["G", "E", "N", "F"] as const).flatMap((a) => latest.lists?.[a] ?? []) : []);
  const listFigs = listed.size ? await loadPrefixed<StoredFigs>(sql, FIGS, listed) : new Map<string, StoredFigs>();
  const listNews = listed.size ? await loadPrefixed<StoredNews>(sql, NEWS, listed) : new Map<string, StoredNews>();
  const listShares = await sharesFor(sql, [...listed]);
  const listEvidence = listed.size ? await loadPrefixed<Evidence>(sql, EVIDENCE_PREFIX, listed).catch(() => new Map<string, Evidence>()) : new Map<string, Evidence>();
  const rowCache = new Map<GrowthArm, GrowthRow[]>();
  const rowsFor = (arm: GrowthArm): GrowthRow[] => {
    if (!rowCache.has(arm)) rowCache.set(arm, buildRows(arm));
    return rowCache.get(arm)!;
  };
  const buildRows = (arm: GrowthArm): GrowthRow[] => {
    if (!latest) return [];
    const counted = new Set(latest.counted?.[arm] ?? []);
    return (latest.lists?.[arm] ?? []).map((s) => {
      const f = latest.facts?.[s] ?? null;
      const l = latest.news?.[s] ?? null;
      const doubts = latestRow && listFigs.get(s)?.figures ? figureDoubts(listFigs.get(s)!.figures!, latestRow.slot) : [];
      const quarters = latestRow ? (listFigs.get(s)?.figures?.quarters ?? []).filter((q) => q.end <= latestRow.slot) : [];
      const flows = latestRow ? (listFigs.get(s)?.figures?.flows ?? []).filter((q) => q.end <= latestRow.slot) : [];
      const trend = rowTrend({ quarters, flows, facts: f, shares: listShares.get(s) ?? null, news: listNews.get(s) ?? null });
      const name = todays.get(s)?.name ?? names.get(s) ?? s;
      // One lean in the summary: the closer read of the same 14 days of headlines, with the reason where the frozen word count differs.
      const closer = closerRead(listNews.get(s) ?? null, s, name, GROWTH_RULE.nWindowDays);
      const look = outlook({ quarters, results: revgrowthResults, small: true, facts: f ? { runway: f.runway, noBurn: f.noBurn } : null, shareGrowth: trend.dilution?.growth ?? null, rounded: quarters.slice(-8).some((q) => !!q.revenue && q.revenue.lo !== q.revenue.hi), bars: trend.bars });
      return { symbol: s, name, close: closes.get(s) ?? NaN, summary: `${doubts.length ? `Caution, the source's figures look unreliable: ${doubts.join("; ")}. As the source shows them: ` : ""}${growthSummary(f, l, { closer })}`, ageNote: f ? ageNote(f) : null, counted: counted.has(s), facts: f, quarters, trend, lean: l, outlook: look, evidence: listEvidence.get(s) ?? null };
    });
  };

  // Notes for the price arms' newest session, from what is stored now.
  const cheap = await latestCheapSession(sql);
  const notes: Record<string, GrowthNoteData> = {};
  let coverage: GrowthBoard["coverage"] = { group: 0, everRead: 0, readThisWeek: 0, withFigures: 0, nothingOnFile: 0, session: latest?.coverage ?? null, finish: null };
  if (cheap) {
    const want = new Set(cheap.priceFlagged);
    const figs = await loadPrefixed<StoredFigs>(sql, FIGS, want);
    const news = await loadPrefixed<StoredNews>(sql, NEWS, want);
    const markets = new Map(cheapUniverse.markets.map((m) => [m.s, m]));
    const { SEC_FACTS } = await import("@/lib/sec-check.server");
    const secOn = (await import("@/lib/outside/sec-contact")).secContact() != null;
    const secs = secOn ? await loadPrefixed<{ readAt?: string; facts: import("@/lib/outside/sec-facts").SecFacts | null }>(sql, SEC_FACTS, want) : null;
    const reportedMap = await loadReported(sql);
    for (const s of cheap.priceFlagged) {
      const detail = businessNote({ symbol: s, name: names.get(s) ?? null, day: cheap.day, market: markets.get(s) ?? null, stored: figs.get(s) ?? null, news: news.get(s) ?? null, ...(secs && secs.has(s) ? { sec: secs.get(s)!.facts } : {}) });
      const stored = figs.get(s)?.figures ?? null;
      const sec = secs?.get(s) ?? null;
      notes[s] = {
        symbol: s,
        name: names.get(s) ?? s,
        summary: noteSentence(detail),
        ageNote: detail.age,
        status: detail.status,
        detail,
        quarters: (stored?.quarters ?? []).filter((q) => q.end <= cheap.day),
        flows: (stored?.flows ?? (stored?.balance ? [stored.balance] : [])).filter((f) => f.end <= cheap.day).map((f) => ({ end: f.end, cash: f.cash, shortTerm: f.shortTerm, ocf: f.ocf })),
        sec: sec?.facts ? { readAt: sec.readAt ?? null, quarters: sec.facts.quarters, filed: sec.facts.filed, tag: sec.facts.tag } : null,
        pile: cashPile(stored?.flows ?? (stored?.balance ? [stored.balance] : null), today),
        newerReported: newerReported([stored?.quarters?.[stored.quarters.length - 1]?.end, stored?.balance?.end].filter((x): x is string => !!x).sort().pop() ?? null, reportedOf(reportedMap, s), today),
      };
    }
    const index = await figsIndex(sql);
    const weekAgo = now.getTime() - GROWTH_RULE.rereadDays * 86400000;
    const group = cheap.members.map(([s]) => s);
    coverage = {
      group: group.length,
      everRead: group.filter((s) => index.has(s)).length,
      readThisWeek: group.filter((s) => Date.parse(index.get(s)?.readAt ?? "") >= weekAgo).length,
      withFigures: group.filter((s) => index.get(s)?.status === "ok").length,
      nothingOnFile: group.filter((s) => index.get(s)?.status === "none").length,
      session: latest?.coverage ?? null,
      finish: null,
    };
    coverage.finish = finishEstimate(group.map((s) => index.get(s)?.readAt ?? "").filter(Boolean), coverage.group - coverage.everRead, now.getTime(), await cooling(sql, NASDAQ, now));
  }
  const refused = await refusals(sql);
  const accel = await loadAccelBoard(sql).catch(() => undefined);
  const shownRows = [...new Map(GROWTH_ARMS.flatMap((a) => rowsFor(a.id)).map((r) => [r.symbol, r])).values()];
  const rowCoverage = {
    rows: shownRows.length,
    withFigures: shownRows.filter((r) => r.facts).length,
    withHeadlines: shownRows.filter((r) => (r.trend?.headlines.length ?? 0) > 0).length,
    withShares: shownRows.filter((r) => r.trend?.dilution?.growth != null).length,
    withMargins: shownRows.filter((r) => (r.trend?.margins.length ?? 0) > 0).length,
    withOutlook: shownRows.filter((r) => r.outlook?.cls === "ok").length,
    notATrend: shownRows.filter((r) => !!r.outlook?.notATrend).length,
    withEvidence: shownRows.filter((r) => (r.evidence?.items.length ?? 0) > 0).length,
    evidenceItems: Object.fromEntries((["deferred", "rpo", "receivables", "inventory", "margin", "acquired", "oneOff"] as const).map((k) => [k, shownRows.filter((r) => r.evidence?.items.some((i) => i.key === k)).length])),
  };
  const revgrowthForward = revgrowthResults.status === "scored" ? await (await import("@/lib/revgrowth-forward.server")).readRevgrowthForward(sql).then((t) => t.words).catch(() => null) : null;
  // Until the results file is on the site, the note says where the history run stands on the server (revgrowth-history.server.ts).
  const revgrowthProgressText = revgrowthResults.status === "scored" ? null : await (await import("@/lib/revgrowth-history.server")).revgrowthProgress(sql).then((p) => (p ? (p.stage === "scored" ? "Scored on the deployed server; the chances show on the cards when the results file is added to the site." : p.text) : null)).catch(() => null);
  return {
    accel,
    revgrowth: { status: revgrowthResults.status, headline: revgrowthProgressText ?? revgrowthResults.headline, lines: revgrowthResults.status === "scored" ? [revgrowthA, revgrowthB, revgrowthC, revgrowthD].map((x) => x.headline) : [], forward: revgrowthForward },
    rowCoverage,
    registerId: GROWTH_RULE.registerId,
    day: latestRow?.slot ?? null,
    groupSize: latest?.members.length ?? 0,
    lists: GROWTH_ARMS.map((a) => ({ ...a, rows: rowsFor(a.id), forward: tally(a.id) })),
    flipped: tally("F"),
    flippedRows: rowsFor("F"),
    base: growthBaseTally(base),
    priceDay: cheap?.day ?? null,
    notes,
    coverage,
    // Every refusal stands until a person clears it, so all are shown.
    refusals: Object.entries(refused).map(([host, v]) => ({ host, ...v })),
  };
}

export const CHEAP_GROWTH_HOSTS = { figures: NASDAQ, headlines: RSS, prices: CHART } as const;
