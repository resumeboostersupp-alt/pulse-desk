// Trading halts: the collector step, the loader and per-stock notes (pure parts in src/lib/halts.ts).
//
// ONE HOST, ONE READER. Only www.nasdaqtrader.com, one GET of the halts feed per read, plain "PulseDesk/1.0"
// User-Agent. A read is claimed atomically in kv "halts-state" (lastTry), so two collector runs at once cannot both
// read; it is allowed at most every 5 minutes on weekdays from 4:00 a.m. to 8:00 p.m. New York time and hourly
// otherwise (the collector is nudged every 15 to 30 minutes, so in practice that is the pace).
//
// REFUSALS. A 403, a 429, a redirect or a web page (a block or a challenge page) writes `paused` into kv "halts-state"
// and the host is NEVER asked again by this file until someone removes that field by hand. No retry, no other client,
// header set or host. A server error or an odd answer is just noted; the next allowed read tries again.
//
// BOUNDED. One request with a 15-second timeout and a handful of statements: well inside about 20 seconds a run.
//
// STORAGE. One estimates row per halt: kind "halt", subject = symbol, slot = `${haltDate}T${haltTime}` (New York time,
// as the feed gives it), made_at = when this site first saw it, detail = the parsed halt plus firstSeen and, once a
// restart time is posted, resumptionFirstSeen. A row is inserted once and never replaced; the only later change is
// filling in (or correcting) the restart time, which keeps resumptionFirstSeen from the first time one was seen and
// stamps resumptionUpdatedAt. Rows are written already graded so no grader touches them. A row first seen more than
// 60 days ago is deleted unless the latest read still lists it (old unlifted halts stay; otherwise a re-listed halt
// would come back with a new, wrong first-seen time). kv "halts-feed" holds the latest read's time and its keys.
//
// IMPORTS. The database type is imported as a type only and getSql() is loaded when a page asks, and the pure part
// and the stock list are imported by relative ".ts" paths, so halts.server.test.ts can run this file under plain
// Node against PGlite (the same pattern as exploder-forward.server.ts).
import type { Sql } from "@/lib/db";
import {
  answerVerdict,
  HALT_KEEP_DAYS,
  HALT_KIND,
  HALTS_HOST,
  HALTS_URL,
  haltNote,
  newestFirst,
  nyClock,
  parseHaltFeed,
  readEveryMs,
  reasonGroup,
  reasonWords,
  refusalWhy,
  restartWords,
  symbolKey,
  type HaltGroup,
  type StoredHalt,
} from "./halts.ts";
import { isChallenge } from "./polite-fetch.ts";

async function dbSql(sqlIn?: Sql): Promise<Sql> {
  return sqlIn ?? (await (await import("@/lib/db")).getSql());
}

const UA = "PulseDesk/1.0";
const STATE_KEY = "halts-state";
const FEED_KEY = "halts-feed";
const FETCH_TIMEOUT_MS = 15_000;
const DAY_MS = 86400_000;

/** audit20: with the answer's content type and the start of a web page's text, so the next pause can be judged from what was sent. */
type Paused = { status: number; at: string; why: string; type?: string; sample?: string };
type HaltState = { lastTry?: string; lastOk?: string; lastNote?: string; paused?: Paused };
type FeedState = { at: string; pubDate: string | null; numItems: number | null; items: number; keys: string[] };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}

async function mergeState(sql: Sql, patch: HaltState): Promise<void> {
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify(patch)}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`;
}

/** Claims this read: true only if the host is not paused and the last try is old enough. Atomic. */
async function claimRead(sql: Sql, now: Date): Promise<boolean> {
  const cutoff = new Date(now.getTime() - readEveryMs(now.getTime()) + 5_000).toISOString();
  const rows = await sql<{ key: string }>`
    insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify({ lastTry: now.toISOString() })}::jsonb, now())
    on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at
    where coalesce(kv.value->'paused', 'null'::jsonb) = 'null'::jsonb
      and (kv.value->>'lastTry' is null or (kv.value->>'lastTry')::timestamptz <= ${cutoff}::timestamptz)
    returning key`;
  return rows.length > 0;
}

const mins = (ms: number) => Math.max(1, Math.round(ms / 60_000));

/** The collector step. Returns one line for the run log. */
export async function collectHalts(sql: Sql, now: Date = new Date(), fetchImpl: typeof fetch = fetch): Promise<string> {
  const state = (await readKv<HaltState>(sql, STATE_KEY)) ?? {};
  if (state.paused) return `halts: ${HALTS_HOST} paused since ${state.paused.at.slice(0, 16)} (${state.paused.why}); not asked again until the pause is cleared by hand`;
  if (!(await claimRead(sql, now))) {
    const last = state.lastTry ? Date.parse(state.lastTry) : NaN;
    return `halts: read ${Number.isFinite(last) ? `${mins(now.getTime() - last)} min ago` : "recently"}, next allowed after ${mins(readEveryMs(now.getTime()))} min`;
  }

  const started = Date.now();
  let status = 0;
  let type = "";
  let text = "";
  let challenge = false;
  try {
    const res = await fetchImpl(HALTS_URL, { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml" }, redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    status = res.status;
    type = res.headers.get("content-type") ?? "";
    challenge = isChallenge(res);
    const verdictFromHead = answerVerdict(status, type, "", challenge);
    // audit20: a web page sent in place of the feed is read (it is already here) so a pause keeps its first words.
    if (/text\/html/i.test(type)) text = await res.text().catch(() => "");
    else if (verdictFromHead === "refused" || status !== 200) await res.body?.cancel().catch(() => undefined);
    else text = await res.text();
  } catch (error) {
    const note = `halts: no answer (${error instanceof Error ? error.name : "error"}); tried again at the next allowed time`;
    await mergeState(sql, { lastNote: note });
    return note;
  }

  const verdict = answerVerdict(status, type, text, challenge);
  if (verdict === "refused") {
    const why = refusalWhy(status, challenge);
    const sample = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
    await mergeState(sql, { paused: { status, at: new Date().toISOString(), why, ...(type ? { type: type.slice(0, 80) } : {}), ...(sample ? { sample } : {}) }, lastNote: `refused: the feed ${why}` });
    return `halts: ${HALTS_HOST} ${why}; paused, nothing else tried`;
  }
  if (verdict === "failed") {
    const note = `halts: unexpected answer (${status}, ${type || "no type"}); tried again at the next allowed time`;
    await mergeState(sql, { lastNote: note });
    return note;
  }

  const seen = new Date(now.getTime() + (Date.now() - started));
  const seenIso = seen.toISOString();
  const feed = parseHaltFeed(text);
  const rows = feed.halts.map((h) => {
    const detail: StoredHalt = { ...h, firstSeen: seenIso, resumptionFirstSeen: h.resumption ? seenIso : null };
    return { subject: h.symbol, slot: `${h.haltDate}T${h.haltTime}`, detail };
  });
  const json = JSON.stringify(rows);
  const due = new Date(seen.getTime() + HALT_KEEP_DAYS * DAY_MS).toISOString();

  const added = await sql<{ subject: string }>`
    insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at)
    select ${HALT_KIND}, r.subject, r.slot, ${seenIso}::timestamptz, ${due}::timestamptz, null, r.detail, ${seenIso}::timestamptz
    from jsonb_to_recordset(${json}::jsonb) as r(subject text, slot text, detail jsonb)
    on conflict (kind, subject, slot) do nothing
    returning subject`;

  const restarts = JSON.stringify(rows.filter((r) => r.detail.resumption).map((r) => ({ subject: r.subject, slot: r.slot, resumption: r.detail.resumption })));
  const updated = await sql<{ subject: string }>`
    update estimates e set detail = e.detail || jsonb_build_object(
      'resumption', r.resumption,
      'resumptionFirstSeen', coalesce(nullif(e.detail->'resumptionFirstSeen', 'null'::jsonb), to_jsonb(${seenIso}::text)),
      'resumptionUpdatedAt', to_jsonb(${seenIso}::text))
    from jsonb_to_recordset(${restarts}::jsonb) as r(subject text, slot text, resumption jsonb)
    where e.kind = ${HALT_KIND} and e.subject = r.subject and e.slot = r.slot
      and (e.detail->'resumption') is distinct from r.resumption
    returning e.subject`;

  const keys = rows.map((r) => `${r.subject}|${r.slot}`);
  const cutoff = new Date(seen.getTime() - HALT_KEEP_DAYS * DAY_MS).toISOString();
  const dropped = await sql<{ id: number }>`
    delete from estimates where kind = ${HALT_KIND} and made_at < ${cutoff}::timestamptz
      and not ((subject || '|' || slot) = any(${keys}::text[]))
    returning id`;

  const feedState: FeedState = { at: seenIso, pubDate: feed.pubDate, numItems: feed.numItems, items: feed.halts.length, keys };
  await sql`insert into kv (key, value, at) values (${FEED_KEY}, ${JSON.stringify(feedState)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const note = `halts: ${feed.halts.length} listed, ${added.length} new, ${updated.length} restart times filled in, ${dropped.length} older than ${HALT_KEEP_DAYS} days removed`;
  await mergeState(sql, { lastOk: seenIso, lastNote: note });
  return note;
}

// ------------------------------------------------------------------ reading back

let universeMemo: Promise<Set<string>> | null = null;
/** The site's stock list (src/lib/universe-data.ts), as symbolKey() spellings ("BRK-B"). */
function universeSymbols(): Promise<Set<string>> {
  universeMemo ??= import("./universe-data.ts").then(({ universe }) => new Set(universe.markets.map((m) => symbolKey(m.s))));
  return universeMemo;
}

/** The spellings a symbol may have in the feed: as given, and with a dash read as a dot ("BRK-B" -> "BRK.B"). */
const feedSpellings = (s: string) => [...new Set([s, s.replace(/-/g, "."), s.replace(/-/g, "/")])];

async function storedRows(sql: Sql, where: { since?: string; keys?: string[]; symbols?: string[] }): Promise<StoredHalt[]> {
  const since = where.since ?? "9999-12-31";
  const keys = where.keys ?? [];
  const symbols = where.symbols ?? [];
  const rows = await sql<{ made_at: string; detail: unknown }>`
    select made_at::text as made_at, detail from estimates
    where kind = ${HALT_KIND}
      and (slot >= ${since} or (subject || '|' || slot) = any(${keys}::text[]) or subject = any(${symbols}::text[]))
    order by slot desc limit 2000`;
  return rows.map((r) => {
    const d = asJson<StoredHalt>(r.detail);
    return { ...d, firstSeen: d.firstSeen ?? new Date(r.made_at).toISOString(), resumptionFirstSeen: d.resumptionFirstSeen ?? null };
  });
}

async function recordSince(sql: Sql): Promise<string | null> {
  const [row] = await sql<{ first: string | null }>`select min(made_at)::text as first from estimates where kind = ${HALT_KIND}`;
  return row?.first ? nyClock(Date.parse(row.first)).day : null;
}

export type HaltRow = StoredHalt & { words: string; group: HaltGroup; restart: string; inUniverse: boolean; stillListed: boolean };

/** One stored halt in the 60-day history, kept short: the page puts the code into words itself. */
export type HaltHistoryRow = { symbol: string; time: string; code: string; group: HaltGroup; threshold: number | null; restartDate: string | null; restartTime: string | null; onList: boolean };
export type HaltHistoryDay = { day: string; halts: number; stocks: number; onList: number; groups: Partial<Record<HaltGroup, number>>; rows: HaltHistoryRow[] };
/** The most stored halts the history carries to the page in one load. */
export const HISTORY_ROWS = 20000;

/** Every stored halt of the last 60 days, grouped by the New York day it started, newest day first. Reads the site's own store only. */
async function haltHistory(sql: Sql, since: string, until: string, uni: Set<string>): Promise<{ days: HaltHistoryDay[]; capped: boolean }> {
  const rows = await sql<{ detail: unknown }>`select detail from estimates where kind = ${HALT_KIND} and slot >= ${since} order by slot desc limit ${HISTORY_ROWS}`;
  const days = new Map<string, HaltHistoryDay>();
  const stocks = new Map<string, Set<string>>();
  const listed = new Map<string, Set<string>>();
  for (const r of rows) {
    const h = asJson<StoredHalt>(r.detail);
    if (!h?.haltDate || h.haltDate < since || h.haltDate > until) continue;
    let d = days.get(h.haltDate);
    if (!d) {
      d = { day: h.haltDate, halts: 0, stocks: 0, onList: 0, groups: {}, rows: [] };
      days.set(h.haltDate, d);
      stocks.set(h.haltDate, new Set());
      listed.set(h.haltDate, new Set());
    }
    const group = reasonGroup(h.code);
    const onList = uni.has(symbolKey(h.symbol));
    d.halts += 1;
    d.groups[group] = (d.groups[group] ?? 0) + 1;
    stocks.get(h.haltDate)!.add(h.symbol);
    if (onList) listed.get(h.haltDate)!.add(h.symbol);
    d.rows.push({ symbol: h.symbol, time: h.haltTime, code: h.code, group, threshold: h.pauseThreshold ?? null, restartDate: h.resumption?.date ?? null, restartTime: h.resumption ? (h.resumption.tradeTime ?? h.resumption.quoteTime ?? null) : null, onList });
  }
  for (const d of days.values()) {
    d.stocks = stocks.get(d.day)!.size;
    d.onList = listed.get(d.day)!.size;
    d.rows.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  }
  return { days: [...days.values()].sort((a, b) => (a.day < b.day ? 1 : -1)), capped: rows.length >= HISTORY_ROWS };
}

export type HaltsBoard = {
  /** The New York day the main list is for: today, or the latest day with stored halts in the past week. */
  day: string | null;
  isToday: boolean;
  /** Halts that started on `day`, newest first. */
  halts: HaltRow[];
  /** Halts from earlier days still listed in the latest read with no restart time. */
  stillHalted: HaltRow[];
  lastRead: { at: string; pubDate: string | null; items: number } | null;
  paused: Paused | null;
  lastNote: string | null;
  /** First New York day this site stored a halt. */
  recordSince: string | null;
  /** The stored halts of the last 60 days by day, newest first; `historyCapped` when there were more than one load carries. */
  history: HaltHistoryDay[];
  historyCapped: boolean;
};

export async function loadHalts(now: Date = new Date(), sqlIn?: Sql): Promise<HaltsBoard> {
  const sql = await dbSql(sqlIn);
  const [state, feed, since, uni] = [await readKv<HaltState>(sql, STATE_KEY), await readKv<FeedState>(sql, FEED_KEY), await recordSince(sql), await universeSymbols()];
  const today = nyClock(now.getTime()).day;
  const weekAgo = nyClock(now.getTime() - 7 * DAY_MS).day;
  const listed = new Set(feed?.keys ?? []);
  const rows = await storedRows(sql, { since: weekAgo, keys: feed?.keys ?? [] });
  const view = (h: StoredHalt): HaltRow => {
    const key = `${h.symbol}|${h.haltDate}T${h.haltTime}`;
    return { ...h, words: reasonWords(h.code), group: reasonGroup(h.code), restart: restartWords(h, today, now.getTime()), inUniverse: uni.has(symbolKey(h.symbol)), stillListed: listed.has(key) };
  };
  const recentDays = [...new Set(rows.map((r) => r.haltDate).filter((d) => d >= weekAgo && d <= today))].sort();
  const day = recentDays.includes(today) ? today : (recentDays[recentDays.length - 1] ?? null);
  const halts = day ? newestFirst(rows.filter((r) => r.haltDate === day)).map(view) : [];
  const history = await haltHistory(sql, nyClock(now.getTime() - HALT_KEEP_DAYS * DAY_MS).day, today, uni);
  const stillHalted = newestFirst(rows.filter((r) => r.haltDate !== day && r.resumption == null && listed.has(`${r.symbol}|${r.haltDate}T${r.haltTime}`))).map(view);
  return {
    day,
    isToday: day === today,
    halts,
    stillHalted,
    lastRead: feed ? { at: feed.at, pubDate: feed.pubDate, items: feed.items } : null,
    paused: state?.paused ?? null,
    lastNote: state?.lastNote ?? null,
    recordSince: since,
    history: history.days,
    historyCapped: history.capped,
  };
}

/**
 * A plain-words note per symbol, for showing beside a stock elsewhere (a pick card): the newest halt this site first
 * saw for it in the last 60 days, or null when there is none. At most 200 symbols a call. "BRK-B" also finds the
 * feed's "BRK.B". The count of stops starts at the later of the site's first stored halt and 60 days ago, because
 * only that window is counted.
 */
export async function notesFor(symbols: readonly string[], now: Date = new Date(), sqlIn?: Sql): Promise<Record<string, string | null>> {
  const wanted = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9.\-/]{1,10}$/.test(s)))].slice(0, 200);
  const out: Record<string, string | null> = {};
  if (!wanted.length) return out;
  const sql = await dbSql(sqlIn);
  const windowStart = now.getTime() - HALT_KEEP_DAYS * DAY_MS;
  const rows = (await storedRows(sql, { symbols: wanted.flatMap(feedSpellings) })).filter((r) => Date.parse(r.firstSeen) >= windowStart);
  const first = await recordSince(sql);
  const windowDay = nyClock(windowStart).day;
  const since = first == null ? null : first > windowDay ? first : windowDay;
  // sig6: while the reader is paused, a halt with no posted restart says when reading stopped.
  const pausedAt = (await readKv<HaltState>(sql, STATE_KEY))?.paused?.at ?? null;
  for (const s of wanted) out[s] = haltNote(s, rows, now.getTime(), since, pausedAt);
  return out;
}
