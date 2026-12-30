// "What the evidence says": the store reads, the page's one read, and the forward record's collector step (rules in
// evidence.ts; register 2026-12-12-confluence-forward). NO OUTSIDE HOST: every reading comes from a store another
// step already fills:
//   screen_days                         the nightly scan's flags for the session (price and volume);
//   estimates kind "revgrowth-est"      the growth card's forward estimates (revenue growth);
//   estimates kind "options-day"        OCC call and put volume by symbol; kv "squeeze-watch" (positioning);
//   congress_trades; kv "sec-form4:*"   House disclosures; Form 4 reads kept by the insider card (insiders);
//   kv "sentiment-news:*", "cheap-growth-news:*", "coverage-spikes"   stored headlines and coverage counts (news);
//   kv "catalysts-next"                 the stored earnings calendar (catalyst ahead);
//   kv "explosive4-view", "swing2-today"   shown beside the families, never counted (a model built from them; the market backdrop);
//   closes_daily                        the grader's closes.
// Each run the step (1) writes the last closed session's record once (estimates kind "confluence-day", subject
// "stocks", slot = the session; on conflict do nothing: a row is never edited except to record its outcome),
// (2) grades records whose outcome close is stored, (3) keeps the running tally in kv "confluence-tally".
import { testedOn } from "./sig24/tested-on.ts";
import { fundWords, CONFLUENCE_ID, CONFLUENCE_KIND, CONFLUENCE_TALLY_KEY, EVIDENCE_RULE, FAMILIES, FAMILY_IDS, catalystFamily, confluenceOf, gradeDay, growthBeside, growthFamily, type GrowthCardSays, headline, insidersFamily, newsFamily, ownSigma, packLeans, positioningFamily, priceFamily, tallyOf, unpackLeans, whatWouldChange, type Confluence, type ConfluenceTally, type DayDetail, type DayOutcome, type FamilyMeta, type FamilyReading, type GrowthIn, type InsidersIn, type NewsIn, type PositioningIn, type PriceIn, type RecRow, type StockOutcome } from "./evidence.ts";
import { neweyWestT, normCdf } from "./harness.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { lastClosedSession, nextSession } from "./nyse-calendar.ts";
import { mediaFactor, rankDay, type DayRank, type MediaRecord } from "./sentiment.ts";
import { insiderTotals, type Form4Doc, type Form4Filing } from "./outside/sec-form4.ts";
import type { RegisterEntry } from "./test-ledger.ts";
import type { Tab } from "./nav.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);
const num = (x: unknown): number | null => (x == null ? null : Number.isFinite(Number(x)) ? Number(x) : null);
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;

/** The session `n` sessions after `day`. */
export function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
}

// ------------------------------------------------------------------ the shared (whole-market) reads of one session

type Shared = {
  day: string;
  /** The universe: every stock the nightly scan holds for the session. */
  price: Map<string, NonNullable<PriceIn>>;
  options: { day: string; rank: Map<string, DayRank> } | null;
  squeeze: Map<string, { day: string | null; watch: boolean; score: number | null }> | null;
  congress: Map<string, { buys: number; sells: number; newest: string | null }> | null;
  spikes: { at: string; by: Map<string, { z: number; n24: number }> } | null;
  next: { at: string | null; read: Set<string>; recs: Record<string, { e?: [string, string, 0 | 1] }> } | null;
};

let sharedCache: { day: string; at: number; value: Shared } | null = null;
const SHARED_TTL_MS = 10 * 60_000;

export async function readShared(sql: Sql, day: string, now = Date.now(), fresh = false): Promise<Shared> {
  if (!fresh && sharedCache && sharedCache.day === day && now - sharedCache.at < SHARED_TTL_MS && now >= sharedCache.at) return sharedCache.value;
  const R = EVIDENCE_RULE;
  const [scan, occ, squeeze, congress, coverage, next] = await Promise.all([
    safe(sql<{ symbol: string; surge: boolean; plunge: boolean; high63: boolean; low63: boolean; ret1: number; ret20: number }>`select symbol, surge, plunge, high63, low63, ret1, ret20 from screen_days where day = ${day}::date`, []),
    safe(sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'options-day' and subject = 'occ' and slot <= ${day} order by slot desc limit 1`, []),
    safe(sql<{ value: unknown }>`select value from kv where key = 'squeeze-watch'`, null),
    safe(
      sql<{ t: string; buys: number; sells: number; newest: string | null }>`
        select upper(ticker) as t, (count(*) filter (where tx = 'buy'))::int as buys, (count(*) filter (where tx in ('sell', 'partial sale')))::int as sells, max(filing_date)::text as newest
        from congress_trades where ticker is not null and tx in ('buy', 'sell', 'partial sale') and filing_date > ${day}::date - ${R.congressDays}::int and filing_date <= ${day}::date group by 1`,
      null,
    ),
    safe(sql<{ value: unknown }>`select value from kv where key = 'coverage-spikes'`, null),
    safe(sql<{ value: unknown }>`select value from kv where key = 'catalysts-next'`, null),
  ]);
  const price = new Map<string, NonNullable<PriceIn>>();
  for (const r of scan) price.set(String(r.symbol).toUpperCase(), { day, surge: !!r.surge, plunge: !!r.plunge, high63: !!r.high63, low63: !!r.low63, ret1: num(r.ret1), ret20: num(r.ret20) });
  let options: Shared["options"] = null;
  if (occ[0]) {
    const d = asJson<{ v?: Record<string, unknown> }>(occ[0].detail);
    options = { day: occ[0].slot, rank: rankDay(d?.v ?? {}, [...price.keys()]) };
  }
  let sq: Shared["squeeze"] = null;
  if (squeeze && squeeze[0]) {
    const v = asJson<{ day?: string | null; rows?: Array<{ s?: string; watch?: boolean; score?: number | null }> }>(squeeze[0].value);
    sq = new Map((v?.rows ?? []).filter((r) => typeof r.s === "string").map((r) => [String(r.s).toUpperCase(), { day: v?.day ?? null, watch: !!r.watch, score: num(r.score) }]));
  }
  let spikes: Shared["spikes"] = null;
  if (coverage && coverage[0]) {
    const v = asJson<{ at?: string; spikes?: Array<{ subject?: string; z?: number; n24?: number; spike?: boolean }> }>(coverage[0].value);
    if (v?.at) spikes = { at: v.at, by: new Map((v.spikes ?? []).filter((s) => typeof s.subject === "string" && s.subject.startsWith("t:")).map((s) => [s.subject!.slice(2).toUpperCase(), { z: Number(s.z) || 0, n24: Number(s.n24) || 0 }])) };
  }
  let nx: Shared["next"] = null;
  if (next && next[0]) {
    const v = asJson<{ at?: string; read?: string[]; recs?: Record<string, { e?: [string, string, 0 | 1] }> }>(next[0].value);
    if (v) nx = { at: v.at ?? null, read: new Set((v.read ?? []).map((s) => String(s).toUpperCase())), recs: v.recs ?? {} };
  }
  const value: Shared = { day, price, options, squeeze: sq, congress: congress ? new Map(congress.map((r) => [r.t, { buys: Number(r.buys) || 0, sells: Number(r.sells) || 0, newest: r.newest }])) : null, spikes, next: nx };
  sharedCache = { day, at: now, value };
  return value;
}

// ------------------------------------------------------------------ the per-stock reads

type Kept = { at?: number; ok?: boolean; cik?: string | null; refs?: Array<{ accession: string; filed: string }>; docs?: Record<string, Form4Doc | null> };
type PerStock = { growth: Map<string, NonNullable<GrowthIn>>; media: Map<string, MediaRecord>; form4: Map<string, NonNullable<InsidersIn["form4"]>> };

/** `symbols` null reads every stock that has a row (the recorder). */
export async function readPerStock(sql: Sql, symbols: readonly string[] | null, day: string, now = Date.now()): Promise<PerStock> {
  const R = EVIDENCE_RULE;
  const syms = symbols ? [...new Set(symbols.map((s) => s.toUpperCase()))] : null;
  const [growth, media, form4] = await Promise.all([
    safe(
      syms
        ? sql<Record<string, unknown>>`select distinct on (subject) upper(subject) as s, slot, made_at::text as made, detail->>'cls' as cls, detail->>'growthNow' as g, detail->>'pGrow' as pg, detail->>'pPace' as pp from estimates where kind = 'revgrowth-est' and upper(subject) = any(${syms}::text[]) order by subject, made_at desc`
        : sql<Record<string, unknown>>`select distinct on (subject) upper(subject) as s, slot, made_at::text as made, detail->>'cls' as cls, detail->>'growthNow' as g, detail->>'pGrow' as pg, detail->>'pPace' as pp from estimates where kind = 'revgrowth-est' order by subject, made_at desc`,
      [],
    ),
    safe(
      syms
        ? sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${syms.flatMap((s) => [`sentiment-news:${s}`, `cheap-growth-news:${s}`])}::text[])`
        : sql<{ key: string; value: unknown }>`select key, value from kv where (key like 'sentiment-news:%' or key like 'cheap-growth-news:%') and at >= now() - interval '10 days'`,
      [],
    ),
    safe(
      syms
        ? sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${syms.map((s) => `sec-form4:${s}`)}::text[])`
        : sql<{ key: string; value: unknown }>`select key, value from kv where key like 'sec-form4:%' and at >= now() - interval '10 days'`,
      [],
    ),
  ]);
  const out: PerStock = { growth: new Map(), media: new Map(), form4: new Map() };
  for (const r of growth) out.growth.set(String(r.s), { slot: String(r.slot), madeAt: new Date(String(r.made)).toISOString(), cls: (r.cls as string | null) ?? null, growthNow: num(r.g), pGrow: num(r.pg), pPace: num(r.pp) });
  for (const r of media) {
    const s = r.key.slice(r.key.indexOf(":") + 1).toUpperCase();
    const rec = asJson<MediaRecord>(r.value);
    if (!rec?.readAt || !Number.isFinite(Date.parse(rec.readAt))) continue;
    const had = out.media.get(s);
    if (!had || Date.parse(rec.readAt) > Date.parse(had.readAt)) out.media.set(s, rec);
  }
  for (const r of form4) {
    const s = r.key.slice("sec-form4:".length).toUpperCase();
    const k = asJson<Kept>(r.value);
    if (!k?.ok || !k.at || now - k.at > R.form4FreshDays * 86400_000 || !k.cik) continue;
    const filings: Form4Filing[] = [];
    for (const ref of k.refs ?? []) {
      const d = k.docs?.[ref.accession];
      if (d) filings.push({ ...d, accession: ref.accession, filed: ref.filed, page: null } as Form4Filing);
    }
    const t = insiderTotals(filings, day).m3;
    out.form4.set(s, { bought: t.bought.trades, sold: t.sold.trades, readAt: new Date(k.at).toISOString() });
  }
  return out;
}

/** The six families' readings for one stock, from the reads. Pure given the reads. */
export function readingsFor(symbol: string, shared: Shared, per: PerStock): FamilyReading[] {
  const s = symbol.toUpperCase();
  const day = shared.day;
  const rank = shared.options?.rank.get(s) ?? null;
  const positioning: PositioningIn = {
    options: shared.options && rank ? { day: shared.options.day, fifth: rank.fifth, share: rank.share } : null,
    optionsDay: shared.options?.day ?? null,
    squeeze: shared.squeeze?.get(s) ?? null,
  };
  const insiders: InsidersIn = { congress: shared.congress ? shared.congress.get(s) ?? { buys: 0, sells: 0, newest: null } : null, form4: per.form4.get(s) ?? null };
  const m = per.media.get(s) ?? null;
  const f = m ? mediaFactor(m) : null;
  const spike = shared.spikes?.by.get(s) ?? null;
  const news: NewsIn = { tone: m && f ? { label: f.tone, count: f.count, readAt: m.readAt } : null, spike: spike && shared.spikes ? { ...spike, at: shared.spikes.at } : null, coverageRead: !!shared.spikes };
  const e = shared.next?.recs[s]?.e;
  const catalyst = { earnings: e?.[0] ? { date: e[0], confirmed: e[2] === 1 } : null, read: !!shared.next && (shared.next.read.has(s) || !!e), at: shared.next?.at ?? null, windowEnd: sessionsAfter(day, EVIDENCE_RULE.horizon) };
  return [priceFamily(shared.price.get(s) ?? null), growthFamily(per.growth.get(s) ?? null, day), positioningFamily(positioning), insidersFamily(insiders), newsFamily(news, day), catalystFamily(catalyst, day)];
}

// ------------------------------------------------------------------ the page's read

export type FamilyRow = FamilyReading & Pick<FamilyMeta, "label" | "reads" | "record" | "tab"> & { testId: string; verdict: string };
export type BesideLine = { label: string; text: string; note: string; asOf: string | null; tab: Tab };
export type EvidenceView = {
  symbol: string;
  /** The session the readings are for; null when the nightly scan holds none. */
  day: string | null;
  inUniverse: boolean;
  families: FamilyRow[];
  confluence: Confluence;
  headline: string;
  wouldChange: string[];
  /** Shown beside the families and never counted: a model built from their inputs, and the market backdrop. */
  beside: BesideLine[];
  tally: ConfluenceTally | null;
  testId: string;
};

let registerCache: RegisterEntry[] | null = null;
const verdictCache = new Map<string, string>();
export async function familyVerdicts(register?: () => Promise<RegisterEntry[]>): Promise<Map<string, string>> {
  const ids = FAMILY_IDS.map((f) => FAMILIES[f].registerIds[0]);
  if (ids.every((id) => verdictCache.has(id))) return verdictCache;
  registerCache ??= register ? await register() : (JSON.parse((await import("../../research/register.json?raw")).default as string) as { entries: RegisterEntry[] }).entries;
  const { verdictFor } = await import("./test-ledger.ts");
  for (const id of ids) if (!verdictCache.has(id)) verdictCache.set(id, (await verdictFor(id, registerCache)).verdict);
  return verdictCache;
}

async function besideFor(sql: Sql, symbol: string): Promise<BesideLine[]> {
  const out: BesideLine[] = [];
  // Only the parts needed: this stock's row of the big-move list, and the swing view's market reading.
  const [e4, sw] = await Promise.all([
    safe(sql<{ row: unknown; day: string | null }>`select (select r from jsonb_array_elements(value->'stocks'->'rows') r where upper(r->>'id') = ${symbol} limit 1) as row, value->'stocks'->>'day' as day from kv where key = 'explosive4-view'`, []),
    safe(sql<{ market: unknown; day: string | null; context: string | null }>`select value->'market' as market, value->>'day' as day, value->'asOf'->>'context' as context from kv where key = 'swing2-today'`, []),
  ]);
  const row = e4[0]?.row == null ? null : asJson<{ p?: number; barDay?: string }>(e4[0].row);
  if (row && typeof row.p === "number") out.push({ label: "Big-move model", text: `${Math.round(row.p * 100)} in 100 for a 25% move either way within 10 sessions.`, note: `Passed on history for size, not direction. ${testedOn("big-move").short} Built from price bars, short data and the earnings date, so it is not counted as a separate family.`, asOf: row.barDay ?? e4[0]?.day ?? null, tab: "exploder" });
  const market = sw[0]?.market == null ? null : asJson<Record<string, unknown>>(sw[0].market);
  if (market) {
    const { regimeWords } = await import("./swing2-live.ts");
    const words = regimeWords(market as Parameters<typeof regimeWords>[0]);
    if (words && words !== "not read") out.push({ label: "Market backdrop", text: `${words}.`, note: "The same for every stock, so it is not counted as a family. Background, not a tested call.", asOf: sw[0]?.context ?? sw[0]?.day ?? null, tab: "swing" });
  }
  // The typed catalyst identifier's newest reading for this stock (catalysts4). Display only: confluence-v1 reads an
  // earnings date and nothing else, and this line changes no family, lean or count.
  try {
    const { stockCatalystIds } = await import("./catalyst-id.server.ts");
    const ids = await stockCatalystIds(sql, symbol);
    const e = ids.events[0];
    if (e) out.push({ label: "Latest identified catalyst", text: `${e.word}${e.day ? ` on ${e.day}` : ""}${e.matched ? `, decided by "${e.matched}"` : ""}.`, note: "A label from the catalyst identifier, with the usual direction of that kind of news. Not counted as evidence: no direction call from a catalyst type has passed a test.", asOf: e.day, tab: "events" });
  } catch { /* the store could not be read: no line */ }
  return out;
}

/** What the growth card on the same page reads, through its one loader. Display only; never throws. */
async function growthCardSays(sql: Sql, symbol: string): Promise<GrowthCardSays | null> {
  try {
    const card = await (await import("./growth-card.server.ts")).growthCardFor(symbol, { sql: sql as never });
    if (!card) return null;
    const o = card.row?.outlook ?? null;
    return { verdict: o?.verdict ?? null, chance: o?.chance ?? null, range: o?.range ?? null, why: card.row ? null : card.why, readAt: card.readAt };
  } catch {
    return null;
  }
}

export async function readTally(sql: Sql): Promise<ConfluenceTally | null> {
  const rows = await safe(sql<{ value: unknown }>`select value from kv where key = ${CONFLUENCE_TALLY_KEY}`, []);
  return rows[0] ? asJson<ConfluenceTally>(rows[0].value) : null;
}

/** The newest session the nightly scan holds, not after the last closed session. */
export async function evidenceDay(sql: Sql, now = Date.now()): Promise<string | null> {
  const rows = await safe(sql<{ day: string | null }>`select max(day)::text as day from screen_days where day <= ${lastClosedSession(now)}::date`, []);
  return rows[0]?.day ?? null;
}

/** Whether a listing is a fund: Marketstack's work list marks funds; else a fund's name in the listing directory. Never throws. */
export async function isFundListing(sql: Sql, symbol: string): Promise<boolean> {
  try {
    const [q] = await sql<{ etf: boolean }>`select etf from marketstack_queue where symbol = ${symbol} limit 1`.catch(() => []);
    if (q) return Boolean(q.etf);
    const [u] = await sql<{ name: string }>`select name from universe_names where symbol = ${symbol} limit 1`.catch(() => []);
    return !!u && /\b(ETF|ETN|Index Fund|Trust Series|Fund)\b/i.test(u.name);
  } catch {
    return false;
  }
}

export async function evidenceFor(sql: Sql, symbolIn: string, now = Date.now(), register?: () => Promise<RegisterEntry[]>): Promise<EvidenceView | null> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  if (!SYMBOL.test(symbol)) return null;
  const day = await evidenceDay(sql, now);
  const empty = confluenceOf(FAMILY_IDS.map(() => "unread" as const));
  if (!day) return { symbol, day: null, inUniverse: false, families: [], confluence: empty, headline: "The nightly scan has stored no session yet.", wouldChange: [], beside: [], tally: null, testId: CONFLUENCE_ID };
  const [shared, per, verdicts, beside, tally, card, fund] = await Promise.all([readShared(sql, day, now), readPerStock(sql, [symbol], day, now), familyVerdicts(register).catch(() => new Map<string, string>()), besideFor(sql, symbol).catch(() => []), readTally(sql), growthCardSays(sql, symbol), isFundListing(sql, symbol)]);
  // The leans, the count and the headline are rule confluence-v1's, exactly as the recorder reads them. Only the
  // growth family's WORDS are set beside the growth card's (growthBeside): the lean is untouched.
  const readings = readingsFor(symbol, shared, per);
  const families: FamilyRow[] = readings.map((r0) => {
    const r = fundWords(growthBeside(r0, card), fund);
    const m = FAMILIES[r.id];
    return { ...r, label: m.label, reads: m.reads, record: m.record, tab: m.tab, testId: m.registerIds[0], verdict: verdicts.get(m.registerIds[0]) ?? "see results file" };
  });
  const c = confluenceOf(readings.map((r) => r.lean));
  return { symbol, day, inUniverse: shared.price.has(symbol), families, confluence: c, headline: headline(c), wouldChange: whatWouldChange(fund ? readings.filter((r) => !(r.lean === "unread" && (r.id === "fundamentals" || r.id === "catalyst"))) : readings), beside, tally, testId: CONFLUENCE_ID };
}

/** The count alone for several stocks (pick rows): one shared read and one per-stock read for the lot. */
export type EvidenceCount = { symbol: string; active: number; up: number; down: number; either: number; read: number; agree: "up" | "down" | null; headline: string };
export async function evidenceCounts(sql: Sql, symbolsIn: readonly string[], now = Date.now()): Promise<{ day: string | null; rows: EvidenceCount[] }> {
  const symbols = [...new Set(symbolsIn.map((s) => String(s ?? "").trim().toUpperCase()).filter((s) => SYMBOL.test(s)))].slice(0, 60);
  const day = symbols.length ? await evidenceDay(sql, now) : null;
  if (!day) return { day: null, rows: [] };
  const [shared, per] = await Promise.all([readShared(sql, day, now), readPerStock(sql, symbols, day, now)]);
  return {
    day,
    rows: symbols.map((symbol) => {
      const c = confluenceOf(readingsFor(symbol, shared, per).map((r) => r.lean));
      return { symbol, active: c.active, up: c.up, down: c.down, either: c.either, read: c.read, agree: c.agree, headline: headline(c) };
    }),
  };
}

/** The stock's next stored earnings date from kv "catalysts-next" (one row's one field), or null. */
export async function earningsAhead(sql: Sql, symbolIn: string): Promise<{ date: string; confirmed: boolean } | null> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  if (!SYMBOL.test(symbol)) return null;
  const rows = await safe(sql<{ e: unknown }>`select value->'recs'->${symbol}->'e' as e from kv where key = 'catalysts-next'`, []);
  const e = rows[0]?.e == null ? null : asJson<[string, string, 0 | 1]>(rows[0].e);
  return Array.isArray(e) && typeof e[0] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e[0]) ? { date: e[0], confirmed: e[2] === 1 } : null;
}

// ------------------------------------------------------------------ the forward record

/** Writes session D's record once, for every stock the scan holds. Returns a note for the collector. */
export async function writeConfluenceDay(sql: Sql, now = Date.now()): Promise<string> {
  const day = await evidenceDay(sql, now);
  if (!day) return "confluence: no scanned session stored";
  if (day !== lastClosedSession(now)) return `confluence: waits for the scan of ${lastClosedSession(now)} (newest is ${day})`;
  const had = await sql<{ id: number }>`select id from estimates where kind = ${CONFLUENCE_KIND} and subject = 'stocks' and slot = ${day} limit 1`;
  if (had.length) return `confluence: ${day} already written`;
  const [shared, per] = await Promise.all([readShared(sql, day, now, true), readPerStock(sql, null, day, now)]);
  // The session's own option volume lands hours after the close: wait for it until 12:00 UTC of the next session's day
  // (before the US open), then write with the newest stored day, as the entry's rule allows.
  if (shared.options?.day !== day && now < Date.parse(`${nextSession(day)}T12:00:00Z`)) return `confluence: ${day} waits for the session's option volume (newest stored ${shared.options?.day ?? "none"})`;
  if (shared.price.size < EVIDENCE_RULE.minQuiet) return `confluence: only ${shared.price.size} scanned stocks for ${day}; not written`;
  const rows: RecRow[] = [];
  const rest: string[] = [];
  let big = 0;
  for (const symbol of [...shared.price.keys()].sort()) {
    const leans = readingsFor(symbol, shared, per).map((r) => r.lean);
    const c = confluenceOf(leans);
    if (c.big) big++;
    if (c.active) rows.push([symbol, packLeans(leans)]);
    else rest.push(symbol);
  }
  const unread = [shared.options ? null : "option volume", shared.squeeze ? null : "squeeze watch", shared.congress ? null : "House disclosures", shared.spikes ? null : "coverage counts", shared.next ? null : "earnings calendar"].filter((x): x is string => !!x);
  const detail: DayDetail = { v: EVIDENCE_RULE.version, day, rows, rest: rest.join(" "), families: FAMILY_IDS, note: unread.length ? `not read for this session: ${unread.join(", ")}` : null, writtenAt: new Date(now).toISOString() };
  const due = new Date(Date.parse(`${sessionsAfter(day, EVIDENCE_RULE.horizon + 1)}T21:30:00Z`)).toISOString();
  const wrote = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${CONFLUENCE_KIND}, 'stocks', ${day}, ${due}::timestamptz, ${big}::float8, ${JSON.stringify({ test: CONFLUENCE_ID, ...detail })}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
  return wrote.length ? `confluence: ${day} written (${rows.length + rest.length} stocks, ${rows.length} with a family active, ${big} with ${EVIDENCE_RULE.activeMin} or more families active${detail.note ? `; ${detail.note}` : ""})` : `confluence: ${day} already written`;
}

/** Grades due records from stored closes, then refreshes the tally. A day waits until the outcome session's closes are stored. */
export async function gradeConfluence(sql: Sql, now = Date.now()): Promise<string> {
  const R = EVIDENCE_RULE;
  const due = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${CONFLUENCE_KIND} and subject = 'stocks' and graded_at is null and due_at <= ${new Date(now).toISOString()}::timestamptz order by slot limit 3`;
  let graded = 0;
  let waiting = 0;
  for (const rec of due) {
    const d = asJson<DayDetail>(rec.detail);
    const entryDay = nextSession(rec.slot);
    const outDay = sessionsAfter(entryDay, R.horizon);
    const have = await sql<{ n: number }>`select count(*)::int as n from closes_daily where day = ${outDay}::date`;
    // algo12: "after the outcome session's closes are stored" is the session's list, not its first 30 names: nine in ten of
    // the entry session's count, or a week on whatever there is.
    const [entered] = await sql<{ n: number }>`select count(*)::int as n from closes_daily where day = ${entryDay}::date`;
    const late = now - Date.parse(`${outDay}T00:00:00Z`) > 7 * 86_400_000;
    if ((have[0]?.n ?? 0) < Math.max(R.minQuiet, late ? 0 : 0.9 * (entered?.n ?? 0))) {
      waiting++;
      continue;
    }
    const series = await sql<{ symbol: string; d: string[]; c: number[] }>`
      select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as c
      from closes_daily where day > ${rec.slot}::date - 130 and day <= ${outDay}::date group by symbol`;
    const by = new Map(series.map((s) => [String(s.symbol).toUpperCase(), s]));
    const stocks: StockOutcome[] = [];
    let dropped = 0;
    const quietLeans = packLeans(FAMILY_IDS.map(() => "quiet" as const));
    const universe: RecRow[] = [...(d.rows ?? []), ...String(d.rest ?? "").split(" ").filter(Boolean).map((s): RecRow => [s, quietLeans])];
    for (const [symbol, packed] of universe) {
      const s = by.get(symbol);
      const iD = s ? s.d.indexOf(rec.slot) : -1;
      const iE = s ? s.d.indexOf(entryDay) : -1;
      const iO = s ? s.d.indexOf(outDay) : -1;
      if (!s || iD < 0 || iE !== iD + 1 || iO !== iE + R.horizon) {
        dropped++;
        continue;
      }
      const sigma = ownSigma(s.c.slice(0, iD + 1).map(Number));
      const path = s.c.slice(iE, iO + 1).map(Number);
      const jump = path.some((c, i) => i > 0 && (!(c > 0) || c / path[i - 1] > R.splitFactor || c / path[i - 1] < 1 / R.splitFactor));
      if (sigma == null || jump || !(path[0] > 0)) {
        dropped++;
        continue;
      }
      const ret = path[path.length - 1] / path[0] - 1;
      stocks.push({ symbol, leans: unpackLeans(packed), ret, size: Math.abs(Math.log(1 + ret)) / (sigma * Math.sqrt(R.horizon)) });
    }
    const out = gradeDay(rec.slot, outDay, stocks, dropped);
    await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify(out)}::jsonb where id = ${rec.id} and graded_at is null`;
    graded++;
  }
  const all = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${CONFLUENCE_KIND} and subject = 'stocks' and graded_at is not null and outcome is not null`;
  const written = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${CONFLUENCE_KIND} and subject = 'stocks'`;
  const fresh = tallyOf(all.map((r) => asJson<DayOutcome>(r.outcome)), written[0]?.n ?? 0, (xs, lag) => { const r = neweyWestT(xs, lag); return { t: r.t, mean: xs.length ? r.mean : null }; }, new Date(now).toISOString().slice(0, 10), (t) => 1 - normCdf(t));
  // algo12: judged once; the first verdict stands.
  const tally = await keepVerdict(sql, CONFLUENCE_ID, fresh, (x) => x.status !== "filling in");
  await sql`insert into kv (key, value, at) values (${CONFLUENCE_TALLY_KEY}, ${JSON.stringify(tally)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `confluence graded ${graded}${waiting ? `, ${waiting} waiting for closes` : ""}; ${tally.line}`;
}

/** The collector step: write, then grade. Never throws past its own note. */
export async function runConfluence(sql: Sql, now = Date.now()): Promise<string> {
  const wrote = await writeConfluenceDay(sql, now).catch((e) => `confluence write failed: ${e instanceof Error ? e.message : String(e)}`);
  const graded = await gradeConfluence(sql, now).catch((e) => `confluence grade failed: ${e instanceof Error ? e.message : String(e)}`);
  return `${wrote}; ${graded}`;
}
