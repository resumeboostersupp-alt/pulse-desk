// Small-company deals: the collector steps (smalldeals stage B; migration 0091; pure parts in this folder).
//
//   "small deals"         OFF until the owner switches it on (/api/jobs?mode=smalldeals-on). Each weekday's EDGAR form
//                         index (one request), the deal forms of band companies in it queued (8-K, 6-K, Form D, Schedule
//                         13D), then for each queued filing: the company's filing list for the 8-K item numbers (one
//                         request, also kept in sec_filings), the filing index page, the main paper and at most two
//                         exhibits (or Form D's XML), and the company's SEC figures through the site's existing
//                         fundamentals reader (its own day-long copy). About 80 to 120 SEC requests a weekday in all.
//                         Classified and stored in small_deals; no raw text is kept.
//   "small deals sample"  OFF (/api/jobs?mode=smalldeals-sample-on). The one-off labelling sample (research/smalldeals-plan.md
//                         section 4): 60 8-Ks with item 3.02, 60 with 1.01 only, 30 with both, 50 Form Ds, 25 Schedule
//                         13Ds of band companies in the last 12 months, picked from sec_filings by accession hash; the
//                         first 12 KB of text of the main paper and of up to two exhibits kept in kv "smalldeals-sample"
//                         for hand labelling. About 560 requests once.
//   "small deal prices"   no outside request: each session's close of every deal stock recorded in the last 200 days and
//                         of every open forward-test entry (from the Under $10 wide list, else universe_names or
//                         closes_daily) and of the benchmark funds (from closes_daily) into small_deal_prices; first it
//                         writes the forward test's entries (smalldeals-4, forward.server.ts, small_deal_entries).
//
// Every SEC request goes through the site's one SEC helper (contact header; nothing is asked without it), 250 ms apart;
// a 403 or 429 writes the shared SEC pause and every SEC reader stops for a day. sec.gov refuses the machine this was
// written on: everything here is tested with fakes only.
import { trueAccepted } from "../filings/clock.ts";
import { BAND, BENCHMARKS, benchmarkFor, inBand } from "./band.ts";
import { classify, normName } from "./classify.ts";
import { DEAL_FORMS, dailyIndexUrl, dailyListingUrl, parseDailyListing, dealExhibits, documentUrl, filingIndexUrl, htmlToText, itemSections, mainDocument, parseDailyIndex, parseFilingIndex, parseFormD, parseThirteenD, type IndexDoc } from "./edgar.ts";
import { readDeal, type CompanyFacts } from "./perks.ts";
import { readTerms, type Terms } from "./terms.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const STATE_KEY = "smalldeals-state";
export const SAMPLE_KEY = "smalldeals-sample";
export const SAMPLE_PLAN_KEY = "smalldeals-sample-plan";
export const RULES = "smalldeals-rules-1";
/** Filings read a run at most (each is 2 to 5 requests); the run's time budget usually stops it first. */
export const FILINGS_PER_RUN = 40;
/** Band companies whose filing list (data.sec.gov submissions) the backfill reads a run, when not stored yet. */
export const LISTS_PER_RUN = 12;
/** How far back the backfill goes (owner 2026-12-14: the last year of deals). */
export const BACKFILL_DAYS = 365;
/** Index days read a run. */
const DAYS_PER_RUN = 1;
/** The daily index covers new days only (the backfill covers the year before): the first run starts at the newest day. */
const START_SESSIONS = 1;
const QUEUE_MAX = 400;
/** Text kept per document read (characters after HTML is stripped). */
const TEXT_MAX = 60_000;
export const SAMPLE_TEXT = 12_000;
export const SAMPLE_PLAN = Object.freeze({ k302: 60, k101: 60, both: 30, d: 50, d13: 25 });
const PRICE_DAYS = 200;
/**
 * Foreign issuers report deals on 6-K, which also carries every routine notice: reading them costs 3 to 4 requests each
 * for many non-deals. Owner decision 2b (2026-12-13, "yes do all of those"): read them. A 6-K with no deal words is
 * still read and dropped by the classifier's 6-K rule (no equity or agreement wording: not stored).
 */
export const READ_6K = true;
/** A foreign issuer's 6-K is read as a deal only when its papers name an equity term or a commercial agreement. */
export const sixKDeal = (t: Terms): boolean => !!(t.shares || t.warrants || t.convertible || t.preferred || t.prefunded || t.equityLine || t.atm || t.registeredDirect || t.inducement || t.commercial || t.newMarket);
/** 8-K items a deal can be reported under: agreements, unregistered sales, and press releases (7.01, 8.01). */
export const DEAL_ITEMS: readonly string[] = ["1.01", "3.02", "7.01", "8.01"];
const wanted = (form: string) => DEAL_FORMS.test(form) && (READ_6K || !/^6-K/.test(form));

export type FetchText = (url: string, accept?: string) => Promise<string | null>;
export type Deps = {
  force?: boolean;
  /** Caps for one call (the job route's own run reads more than a collector step: smalldeals-3). */
  maxFilings?: number;
  maxLists?: number;
  contact?: boolean;
  now?: number;
  pace?: () => Promise<void>;
  text?: FetchText;
  submissions?: (cik10: string) => Promise<unknown | null>;
  /** The sec_filings size cap in bytes (tests); default SIZE_CAP_BYTES of history/sec-filings.server.ts. */
  filingsCapBytes?: number;
  /** The company's figures (tests); default: the site's fundamentals reader. */
  facts?: (symbol: string, price: number | null) => Promise<Pick<CompanyFacts, "sharesOut" | "sharesAsOf" | "cash" | "burnPerQuarter"> | null>;
};

type QueueItem = { cik: string; accession: string; form: string; filed: string; symbol: string; /** From the stored filing list, when known (no request needed). */ items?: string; acceptedAt?: string | null; /** the SEC's own text of that time */ acceptedRaw?: string | null; /** "keyword" when a deal phrase found it (keywords.server.ts; register 2026-12-14-smalldeals-keyword-discovery). */ foundBy?: "keyword" };
export type State = {
  next?: string;
  queue?: QueueItem[];
  done?: number;
  skipped?: number;
  /** The index day last refused (403); passed over when refused a second time. */
  refusedDay?: string;
  noIndex?: string[];
  refused?: { at: string; status: number; path: string };
  /** When the step first and last asked the SEC, and its last note. */
  firstRunAt?: string;
  lastRunAt?: string;
  lastNote?: string;
  /** Band companies whose filing list this step read itself (the rest were already stored by "sec filings"). */
  listed?: string[];
  /** When every band company's list was stored and no filing of the 12 months was left to read (smalldeals-3). */
  backfillDoneAt?: string | null;
  /** When the 12-month backfill paused at the sec_filings size cap (null while under it). */
  capPausedAt?: string | null;
  /** The last run's figures, for the job route's summary. */
  lastRun?: { at: string; read: number; kept: number; lists: number; refused: boolean };
};

/** One small-deals reader at a time (the collector step and the job route): a 90-second lease in kv. */
export const LEASE_KEY = "smalldeals-lease";
async function takeLease(sql: Sql, now: number, ms = 90_000): Promise<boolean> {
  const got = await sql<{ key: string }>`
    insert into kv (key, value, at) values (${LEASE_KEY}, ${JSON.stringify({ until: now + ms })}::jsonb, now())
    on conflict (key) do update set value = excluded.value, at = excluded.at
    where coalesce((kv.value->>'until')::bigint, 0) < ${now}
    returning key`;
  return got.length > 0;
}
async function dropLease(sql: Sql): Promise<void> {
  await sql`update kv set value = ${JSON.stringify({ until: 0 })}::jsonb where key = ${LEASE_KEY}`.catch(() => undefined);
}

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  const v = row?.value;
  if (v == null) return null;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return null;
    }
  }
  return v as T;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ---------------------------------------------------------------- the band, from the site's own stores

export type BandRow = { symbol: string; cik: string; price: number; sector: string | null; day: string };

/** Band companies by CIK: the Under $10 wide list's newest view (price, sector) and the stored SEC ticker list. */
export async function bandByCik(sql: Sql, band = BAND): Promise<{ byCik: Map<string, BandRow>; day: string | null; note: string | null }> {
  const { WIDE_VIEW_KEY } = await import("../under10-wide.ts");
  const { SEC_TICKERS_KEY, secSymbol } = await import("../company-fundamentals.server.ts");
  const view = await kvGet<{ day: string; rows: Array<{ s: string; p: number | null; sec?: string }> }>(sql, WIDE_VIEW_KEY);
  const tickers = await kvGet<{ map?: Record<string, string> }>(sql, SEC_TICKERS_KEY);
  const byCik = new Map<string, BandRow>();
  if (!view?.rows?.length) return { byCik, day: null, note: "the Under $10 wide list is not stored" };
  if (!tickers?.map) return { byCik, day: view.day, note: "the SEC ticker list is not stored yet" };
  for (const r of view.rows) {
    if (!inBand(r.p, band)) continue;
    const sym = secSymbol(r.s);
    const cik = sym ? tickers.map[sym] : undefined;
    if (!cik) continue;
    const c = String(Number(cik));
    if (!byCik.has(c)) byCik.set(c, { symbol: r.s, cik: c, price: r.p as number, sector: r.sec || null, day: view.day });
  }
  return { byCik, day: view.day, note: null };
}

/** Listed companies by normalised name (the security master), for "is the partner listed?". */
async function listedNames(sql: Sql): Promise<Map<string, string>> {
  const rows = await sql<{ name: string; symbol: string }>`
    select s.name, i.value as symbol from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'ticker' and i.valid_to is null
    where s.active and s.kind in ('s', 'a') and s.name <> ''`.catch(() => [] as Array<{ name: string; symbol: string }>);
  const out = new Map<string, string>();
  for (const r of rows) {
    const n = normName(r.name);
    if (n.length >= 4 && !out.has(n)) out.set(n, r.symbol);
  }
  return out;
}

// ---------------------------------------------------------------- outside reads (through the SEC helper)

async function defaultText(url: string, accept = "text/html,application/xml,text/plain"): Promise<string | null> {
  const { secRequest } = await import("../outside/sec-facts.ts");
  const res = await secRequest(url, fetch, 20_000, accept);
  if (!res) return null;
  const body = await res.text();
  return body.slice(0, 2_000_000);
}

type Ctx = { sql: Sql; text: FetchText; pace: () => Promise<void>; submissions: (cik10: string) => Promise<unknown | null>; /** sec_filings is past its size cap: read lists are used, not stored. */ listsFull?: boolean };

async function getText(ctx: Ctx, url: string | null): Promise<string | null> {
  if (!url) return null;
  await ctx.pace();
  return ctx.text(url);
}

/** The papers of one filing: the index page, the main paper, up to two exhibits (or the XML of Form D / 13D). */
async function readPapers(ctx: Ctx, q: Pick<QueueItem, "cik" | "accession" | "form">, maxChars = TEXT_MAX): Promise<{ docs: IndexDoc[]; main: { name: string; raw: string; text: string } | null; exhibits: Array<{ name: string; type: string; text: string }> } | null> {
  const page = await getText(ctx, filingIndexUrl(q.cik, q.accession));
  if (page == null) return null;
  const docs = parseFilingIndex(page);
  const form = q.form.toUpperCase().replace(/\/A$/, "");
  const xmlFirst = form === "D" || form === "SCHEDULE 13D";
  const mainDoc = xmlFirst ? docs.find((d) => /primary_doc\.xml$/i.test(d.name)) ?? mainDocument(docs, q.form) : mainDocument(docs, q.form);
  let main: { name: string; raw: string; text: string } | null = null;
  if (mainDoc) {
    const raw = await getText(ctx, documentUrl(q.cik, q.accession, mainDoc.name));
    if (raw != null) main = { name: mainDoc.name, raw: raw.slice(0, 400_000), text: (/\.xml$/i.test(mainDoc.name) ? raw : htmlToText(raw)).slice(0, maxChars) };
  }
  const exhibits: Array<{ name: string; type: string; text: string }> = [];
  if (form === "8-K" || form === "6-K") {
    for (const ex of dealExhibits(docs)) {
      const raw = await getText(ctx, documentUrl(q.cik, q.accession, ex.name));
      if (raw != null) exhibits.push({ name: ex.name, type: ex.type, text: htmlToText(raw).slice(0, maxChars) });
    }
  }
  return { docs, main, exhibits };
}

/** The 8-K item numbers and acceptance time from the company's filing list (and the list kept in sec_filings). */
async function itemsOf(ctx: Ctx, cik: string, accession: string, cache: Map<string, unknown>): Promise<{ items: string[]; acceptedAt: string | null; acceptedRaw: string | null } | null> {
  if (!cache.has(cik)) {
    await ctx.pace();
    const json = await ctx.submissions(cik.padStart(10, "0"));
    cache.set(cik, json);
    if (json && !ctx.listsFull) await (await import("../history/sec-filings.server.ts")).keepFilings(ctx.sql, cik, json).catch(() => 0);
  }
  const json = cache.get(cik);
  if (!json) return null;
  const { digestFilings } = await import("../history/digest.ts");
  const row = digestFilings(cik, json).find((r) => r.accession === accession);
  if (row) return { items: row.items.split(",").map((s) => s.trim()).filter(Boolean), acceptedAt: row.accepted_at, acceptedRaw: row.accepted_raw };
  // A 6-K is not in the kept forms' list for every company; read the raw list for its acceptance time.
  return { items: [], acceptedAt: null, acceptedRaw: null };
}

async function defaultFacts(sql: Sql, ctx: Ctx, symbol: string, price: number | null): Promise<Pick<CompanyFacts, "sharesOut" | "sharesAsOf" | "cash" | "burnPerQuarter"> | null> {
  const { loadFundamentals } = await import("../company-fundamentals.server.ts");
  const { fetchCompanyFactsJson, fetchTickers } = await import("../outside/sec-facts.ts");
  const v = await loadFundamentals(symbol, price, Date.now(), {
    sql,
    tickers: async (only) => {
      await ctx.pace();
      return fetchTickers(only);
    },
    factsJson: async (cik) => {
      await ctx.pace();
      return fetchCompanyFactsJson(cik);
    },
  });
  const d = v.data;
  if (!d) return null;
  const q = d.quarters[d.quarters.length - 1];
  const ocf = q?.operatingCashFlow;
  return { sharesOut: d.shares?.value ?? null, sharesAsOf: d.shares?.asOf ?? null, cash: d.latest?.cash ?? null, burnPerQuarter: typeof ocf === "number" && ocf < 0 ? -ocf : null };
}

/** The company's Under $10 risk flags (u10explode's riskFlags over the stored wide row and setup view), as they are. */
async function flagsOf(sql: Sql, symbol: string): Promise<CompanyFacts["flags"]> {
  const { WIDE_VIEW_KEY } = await import("../under10-wide.ts");
  const { SETUP_VIEW_KEY, inputsOf, riskFlags } = await import("../under10-setup.ts");
  const view = await kvGet<{ rows: Array<Record<string, unknown> & { s: string }> }>(sql, WIDE_VIEW_KEY);
  const setup = await kvGet<{ rows?: Record<string, unknown> }>(sql, SETUP_VIEW_KEY);
  const row = view?.rows?.find((r) => r.s === symbol);
  if (!row) return [];
  return riskFlags(row as never, inputsOf((setup?.rows?.[symbol] ?? null) as never));
}

// ---------------------------------------------------------------- one filing to one deal row

export async function readOne(ctx: Ctx, q: QueueItem, band: BandRow | undefined, names: Map<string, string>, factsOf: NonNullable<Deps["facts"]>, cache: Map<string, unknown>): Promise<{ stored: boolean; why: string }> {
  const form = q.form.toUpperCase().replace(/\/A$/, "");
  let items: string[] = [];
  let acceptedAt: string | null = null, acceptedRaw: string | null = null;
  if (form === "8-K") {
    const it = q.items != null ? { items: q.items.split(",").map((x) => x.trim()).filter(Boolean), acceptedAt: q.acceptedAt ?? null, acceptedRaw: q.acceptedRaw ?? null } : await itemsOf(ctx, q.cik, q.accession, cache);
    if (!it) return { stored: false, why: "filing list not read" };
    items = it.items;
    acceptedAt = it.acceptedAt;
    acceptedRaw = it.acceptedRaw;
    if (!DEAL_ITEMS.some((i) => items.includes(i))) return { stored: false, why: "no deal item" };
  }
  const papers = await readPapers(ctx, q);
  if (!papers) return { stored: false, why: "filing index not read" };
  const mainText = papers.main?.text ?? "";
  let dealText = mainText;
  if (form === "8-K") {
    const s = itemSections(mainText);
    dealText = [s["1.01"], s["3.02"], s["8.01"], s["7.01"]].filter(Boolean).join("\n") || mainText;
  }
  const allText = [dealText, ...papers.exhibits.map((e) => e.text)].join("\n");
  // owneryes (companies' own newsrooms): the "About" paragraph of the company's own release names its website.
  {
    const nr = await import("./newsrooms.server.ts");
    await nr.noteSite(ctx.sql, q.cik, nr.siteFromText(papers.exhibits.map((e) => e.text).join("\n")) ?? null, "release", q.symbol).catch(() => undefined);
  }
  const terms = readTerms(allText);
  // A 6-K also carries every routine notice: keep it only when its papers name shares, warrants, a convertible or an agreement.
  if (form === "6-K" && !sixKDeal(terms)) return { stored: false, why: "6-K with no deal words" };
  const formD = form === "D" && papers.main ? parseFormD(papers.main.raw) : null;
  const thirteen = form === "SC 13D" || form === "SCHEDULE 13D" ? (papers.main ? parseThirteenD(papers.main.raw) : null) : null;
  const cp = terms.counterparty?.value ?? thirteen?.persons[0] ?? null;
  const listedSymbol = cp ? names.get(normName(cp)) ?? null : null;
  const verdict = classify({ form: q.form, items, terms, formD, thirteen, counterpartyListed: !!listedSymbol });
  // A press release or a 6-K that names no deal is checked, not kept (they also carry every routine notice).
  const pressOnly = form === "6-K" || (form === "8-K" && !items.includes("1.01") && !items.includes("3.02"));
  if (pressOnly && verdict.cls === "other") return { stored: false, why: "a press release with no deal named" };
  const price = band?.price ?? null;
  const facts = (await factsOf(q.symbol, price).catch(() => null)) ?? { sharesOut: null, sharesAsOf: null, cash: null, burnPerQuarter: null };
  const flags = await flagsOf(ctx.sql, q.symbol).catch(() => []);
  // The close before the filing: the wide list's stored session when it is before the filing day.
  const priorDay = band && band.day < q.filed ? band.day : null;
  const company: CompanyFacts = { ...facts, priorClose: priorDay ? price : null, priorCloseDay: priorDay, flags };
  const reading = readDeal(verdict, terms, company, { name: cp, listedSymbol, sector: null }, q.filed);
  const sector = band?.sector ?? null;
  await ctx.sql`
    insert into small_deals (accession, symbol, cik, form, filed, accepted_at, accepted_raw, items, cls, confidence, reasons, counterparty, terms, numbers, company, docs, prior_close, prior_close_day, sector, benchmark, rules, found_by)
    values (${q.accession}, ${q.symbol}, ${q.cik}, ${q.form}, ${q.filed}::date, ${acceptedAt}::timestamptz, ${acceptedRaw}, ${items.join(",")}, ${verdict.cls}, ${verdict.confidence},
      ${JSON.stringify(verdict.reasons)}::jsonb, ${cp}, ${JSON.stringify({ terms, formD, thirteen: thirteen ? { ...thirteen, purpose: thirteen.purpose?.slice(0, 600) ?? null } : null })}::jsonb,
      ${JSON.stringify({ ...reading.numbers, partnerSymbol: listedSymbol, perks: reading.perks, cons: reading.cons, notStated: reading.notStated, claim: reading.claim })}::jsonb,
      ${JSON.stringify({ ...facts, flags })}::jsonb, ${JSON.stringify([papers.main?.name, ...papers.exhibits.map((e) => e.name)].filter(Boolean))}::jsonb,
      ${company.priorClose}, ${company.priorCloseDay}::date, ${sector}, ${benchmarkFor(sector).symbol}, ${RULES}, ${q.foundBy ?? null})
    on conflict (accession) do nothing`;
  return { stored: true, why: verdict.cls };
}

// ---------------------------------------------------------------- the daily step

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The newest day whose EDGAR index is complete: today after 23:00 New York time, else the day before (weekdays). */
export function newestIndexDay(nowMs: number, isSession: (d: string) => boolean, nyNow: (ms: number) => { day: string; minute: number }): string {
  const { day, minute } = nyNow(nowMs);
  let d = minute >= 23 * 60 ? day : addDays(day, -1);
  for (let i = 0; i < 10 && !isSession(d); i++) d = addDays(d, -1);
  return d;
}

async function gate(sql: Sql, id: "smalldeals" | "smalldeals-sample", deps: Deps, now: number, label: string): Promise<string | null> {
  const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
  if (!deps.force && !(await readSwitch(sql, id))) return `${label}: ${OFF_WORDS} (switch: /api/jobs?mode=${id}-on)`;
  if (!(deps.contact ?? (await import("../outside/sec-contact.ts")).secHeaders() != null)) return `${label}: not asked (no SEC contact header set)`;
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  if ((await secPausedAt(sql, now)) != null) return `${label}: the SEC paused reads after a refusal`;
  return null;
}

function context(sql: Sql, deps: Deps): Ctx {
  return {
    sql,
    text: deps.text ?? defaultText,
    pace: deps.pace ?? (() => Promise.resolve()),
    submissions: deps.submissions ?? (async (cik10) => (await import("../outside/sec-form4.ts")).fetchSubmissions(cik10)),
  };
}

/** The collector step "small deals". */
export async function runSmallDeals(sql: Sql, until: number, deps: Deps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const label = "small deals";
  const off = await gate(sql, "smalldeals", deps, now, label);
  if (off) return off;
  const { isSession, newYorkNow, previousSession } = await import("../nyse-calendar.ts");
  const band = await bandByCik(sql);
  if (band.note) return `${label}: ${band.note}`;
  if (!(await takeLease(sql, now))) return `${label}: another small-deals read is running; not asked twice at once`;
  try {
    return await runLeased(sql, until, deps, now, label, band, isSession, newYorkNow, previousSession);
  } finally {
    await dropLease(sql);
  }
}

async function runLeased(
  sql: Sql, until: number, deps: Deps, now: number, label: string, band: Awaited<ReturnType<typeof bandByCik>>,
  isSession: (d: string) => boolean, newYorkNow: (ms: number) => { day: string; minute: number }, previousSession: (d: string) => string,
): Promise<string> {
  const pace = deps.pace ?? (await import("../outside/sec-form4.ts")).makePacer(250);
  const base = context(sql, { ...deps, pace });
  // The address being asked, so a refusal note says which one the SEC refused.
  let asking = "";
  const ctx: Ctx = {
    ...base,
    text: (url, accept) => ((asking = url), base.text(url, accept)),
    submissions: (cik10) => ((asking = `https://data.sec.gov/submissions/CIK${cik10}.json`), base.submissions(cik10)),
  };
  const state = (await kvGet<State>(sql, STATE_KEY)) ?? {};
  state.firstRunAt ??= new Date(now).toISOString();
  state.lastRunAt = new Date(now).toISOString();
  const queue = state.queue ?? [];
  const newest = newestIndexDay(now, isSession, newYorkNow);
  let next = state.next;
  if (!next) {
    next = newest;
    for (let i = 1; i < START_SESSIONS; i++) next = previousSession(next);
  }
  const notes: string[] = [];
  let daysRead = 0;
  let stop = "";
  // audit32: what a 403 sets aside by name, or the same first paper, list or day would stop every SEC reader again each day.
  let setAside: (() => Promise<string>) | null = null;
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const { noteSecRefusal } = await import("../company-fundamentals.server.ts");
  try {
    const listings = new Map<string, Set<string> | null>();
    while (next <= newest && daysRead < DAYS_PER_RUN && until - Date.now() > 5_000) {
      // Ask only for a day the quarter's listing names: EDGAR answers a missing file with 403, read as a refusal.
      const listUrl = dailyListingUrl(next);
      if (!listUrl) break;
      if (!listings.has(listUrl)) {
        await ctx.pace();
        listings.set(listUrl, parseDailyListing(await ctx.text(listUrl, "application/json")));
      }
      const listed = listings.get(listUrl)!;
      if (!listed) {
        notes.push(`the SEC's daily index listing for ${next.slice(0, 4)} was not read`);
        break;
      }
      const advance = () => {
        let d = addDays(next!, 1);
        for (let i = 0; i < 10 && !isSession(d); i++) d = addDays(d, 1);
        next = d;
      };
      if (!listed.has(next)) {
        if ([...listed].some((d) => d > next!)) {
          state.noIndex = [...(state.noIndex ?? []), next].slice(-20);
          notes.push(`no index published for ${next}`);
          advance();
          continue;
        }
        notes.push(`${next} not published yet`);
        break;
      }
      const refusedDay = next;
      // A day holds many papers, so it is asked once more before it is passed over.
      setAside = async () => {
        if (state.refusedDay !== refusedDay) return (state.refusedDay = refusedDay), `; ${refusedDay} is asked once more`;
        state.noIndex = [...(state.noIndex ?? []), refusedDay].slice(-20);
        advance();
        return `; ${refusedDay} was refused twice and is passed over`;
      };
      const text = await getText(ctx, dailyIndexUrl(next));
      setAside = null;
      daysRead++;
      if (text == null) {
        state.noIndex = [...(state.noIndex ?? []), next].slice(-20);
        notes.push(`no index for ${next}`);
      } else {
        const rows = parseDailyIndex(text).filter((r) => wanted(r.form) && band.byCik.has(r.cik));
        for (const r of rows) if (!queue.some((x) => x.accession === r.accession)) queue.push({ cik: r.cik, accession: r.accession, form: r.form, filed: r.day, symbol: band.byCik.get(r.cik)!.symbol });
        notes.push(`${next}: ${rows.length} band filing${rows.length === 1 ? "" : "s"} queued`);
      }
      advance();
    }
    // ---------- the 12-month backfill, from each band company's own filing list (owner 2026-12-14)
    const since = new Date(now - BACKFILL_DAYS * 86_400_000).toISOString().slice(0, 10);
    const bandCiks = [...band.byCik.keys()];
    const stored = new Set((await sql<{ cik: string }>`select distinct cik from sec_filings where cik in (select jsonb_array_elements_text(${JSON.stringify(bandCiks)}::jsonb))`).map((r) => String(Number(r.cik))));
    const listed = new Set(state.listed ?? []);
    const toList = bandCiks.filter((c) => !stored.has(c) && !listed.has(c));
    let lists = 0;
    const { keepFilings, secFilingsCap } = await import("../history/sec-filings.server.ts");
    // The same size cap as the history backfill (pipeline2): past it no list is asked or stored, and the note says so.
    const cap = await secFilingsCap(sql, deps.filingsCapBytes);
    ctx.listsFull = cap.full;
    if (cap.full && toList.length) notes.push(`12-month backfill paused: ${cap.words}; ${toList.length} company list${toList.length === 1 ? "" : "s"} not read`);
    state.capPausedAt = cap.full ? (state.capPausedAt ?? new Date(now).toISOString()) : null;
    for (const c of cap.full ? [] : toList) {
      if (lists >= (deps.maxLists ?? LISTS_PER_RUN) || until - Date.now() < 12_000) break;
      await ctx.pace();
      setAside = async () => (state.listed = [...listed, c], "; this company's list is set aside");
      const json = await ctx.submissions(c.padStart(10, "0"));
      setAside = null;
      if (json) await keepFilings(sql, c, json).catch(() => 0);
      listed.add(c);
      lists++;
    }
    state.listed = [...listed];
    if (lists) notes.push(`${lists} company filing list${lists === 1 ? "" : "s"} read (${toList.length - lists} left)`);

    // ---------- read: new days' filings first, then the backfill newest first (agreements and share sales before press releases)
    const names = await listedNames(sql);
    const factsOf = deps.facts ?? ((symbol: string, price: number | null) => defaultFacts(sql, ctx, symbol, price));
    const cache = new Map<string, unknown>();
    const back = await sql<{ cik: string; accession: string; form: string; filed: string; items: string; accepted_at: string | null; accepted_raw: string | null }>`
      select f.cik, f.accession, f.form, f.filed::text as filed, f.items, f.accepted_at::text as accepted_at, f.accepted_raw from sec_filings f
      where f.cik in (select jsonb_array_elements_text(${JSON.stringify(bandCiks)}::jsonb)) and f.filed >= ${since}::date
        and f.form ~ '^(8-K|6-K|D|SC 13D|SCHEDULE 13D)(/A)?$'
        and (f.form !~ '^8-K' or f.items ~ '(^|,)\s*(1\.01|3\.02|7\.01|8\.01)')
        and not exists (select 1 from small_deals d where d.accession = f.accession)
        and not exists (select 1 from small_deal_checks c where c.accession = f.accession)
      order by case when f.form ~ '^8-K' and f.items ~ '1\.01|3\.02' then 0 when f.form ~ '^(D|SC 13D|SCHEDULE 13D)' then 0 else 1 end, f.filed desc, f.accession
      limit ${deps.maxFilings ?? FILINGS_PER_RUN}`;
    const todo: QueueItem[] = [...queue];
    // Filings a deal phrase found (keywords.server.ts), newest first, before the backfill (owner 2026-12-14).
    const { leadQueue } = await import("./keywords.server.ts");
    for (const l of await leadQueue(sql, deps.maxFilings ?? FILINGS_PER_RUN).catch(() => [])) if (!todo.some((x) => x.accession === l.accession)) todo.push(l);
    for (const b of back) {
      const c = String(Number(b.cik));
      if (READ_6K || !/^6-K/.test(b.form)) if (!todo.some((x) => x.accession === b.accession)) todo.push({ cik: c, accession: b.accession, form: b.form, filed: b.filed, symbol: band.byCik.get(c)!.symbol, items: b.items, acceptedAt: trueAccepted(b), acceptedRaw: b.accepted_raw });
    }
    let n = 0;
    const tally: Record<string, number> = {};
    for (const q of todo) {
      if (n >= (deps.maxFilings ?? FILINGS_PER_RUN) || until - Date.now() < 6_000) break;
      const [have] = await sql<{ n: number }>`select (select count(*) from small_deals where accession = ${q.accession}) + (select count(*) from small_deal_checks where accession = ${q.accession}) as n`;
      if (!Number(have?.n)) {
        setAside = async () => {
          await sql`insert into small_deal_checks (accession, cik, form, filed, why) values (${q.accession}, ${q.cik}, ${q.form}, ${q.filed}::date, ${REFUSED_WHY}) on conflict (accession) do nothing`;
          const i = queue.findIndex((x) => x.accession === q.accession);
          if (i >= 0) queue.splice(i, 1);
          return "; that paper is set aside";
        };
        const r = await readOne(ctx, q, band.byCik.get(q.cik), names, factsOf, cache);
        setAside = null;
        tally[r.why] = (tally[r.why] ?? 0) + 1;
        if (r.stored) state.done = (state.done ?? 0) + 1;
        else {
          state.skipped = (state.skipped ?? 0) + 1;
          await sql`insert into small_deal_checks (accession, cik, form, filed, why) values (${q.accession}, ${q.cik}, ${q.form}, ${q.filed}::date, ${r.why}) on conflict (accession) do nothing`;
        }
      }
      const at = queue.findIndex((x) => x.accession === q.accession);
      if (at >= 0) queue.splice(at, 1);
      n++;
    }
    if (n) notes.push(`${n} read (${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(", ")})`);
    const left = toList.length - lists;
    if (left <= 0 && back.length < (deps.maxFilings ?? FILINGS_PER_RUN) && !queue.length) {
      if (!state.backfillDoneAt) notes.push("the 12-month backfill is done");
      state.backfillDoneAt ??= new Date(now).toISOString();
    } else state.backfillDoneAt = null;
    state.lastRun = { at: new Date(now).toISOString(), read: n, kept: tally.strategic ?? 0, lists, refused: false };
    state.lastRun.kept = Object.entries(tally).filter(([k]) => ["strategic", "commercial", "financing", "insider", "other"].includes(k)).reduce((a, [, v]) => a + v, 0);
  } catch (e) {
    if (e instanceof SecRefused) {
      await noteSecRefusal(sql, now, e.status);
      const path = asking.replace(/^https?:\/\/[^/]+/, "").slice(0, 120);
      state.refused = { at: new Date(now).toISOString(), status: e.status, path };
      const aside = e.status === 403 && setAside ? await (setAside as () => Promise<string>)() : "";
      stop = `; the SEC refused (${e.status}) at ${path || "an unknown address"}: every SEC reader paused for a day${aside}`;
      state.lastRun = { at: new Date(now).toISOString(), read: 0, kept: 0, lists: 0, refused: true };
    } else stop = `; stopped: ${e instanceof Error ? e.message.slice(0, 80) : "a read failed"}`;
  }
  const note = `${label}: ${notes.join("; ") || "nothing due"}; ${queue.length} queued${stop}`;
  await kvSet(sql, STATE_KEY, { ...state, next, queue: queue.slice(0, QUEUE_MAX), lastNote: note.slice(0, 400) });
  return note;
}

// ---------------------------------------------------------------- the labelling sample

/** A stable pick order: the accession's FNV-1a hash. */
export function accessionHash(acc: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < acc.length; i++) {
    h ^= acc.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export type SampleRow = { accession: string; cik: string; symbol: string; form: string; items: string; filed: string; stratum: string };
export type SampleDoc = SampleRow & { split: "dev" | "heldout"; docs: Array<{ name: string; type: string; text: string }>; readAt: string };

/** The sample plan from stored filing lists: stratified, by accession hash, band companies, last 12 months. */
export function planSample(rows: ReadonlyArray<Omit<SampleRow, "stratum">>, plan = SAMPLE_PLAN): SampleRow[] {
  const strata: Array<[string, number, (r: Omit<SampleRow, "stratum">) => boolean]> = [
    ["8-K 3.02 only", plan.k302, (r) => /^8-K/.test(r.form) && r.items.includes("3.02") && !r.items.includes("1.01")],
    ["8-K 1.01 only", plan.k101, (r) => /^8-K/.test(r.form) && r.items.includes("1.01") && !r.items.includes("3.02")],
    ["8-K 1.01 and 3.02", plan.both, (r) => /^8-K/.test(r.form) && r.items.includes("1.01") && r.items.includes("3.02")],
    ["Form D", plan.d, (r) => /^D(\/A)?$/.test(r.form)],
    ["Schedule 13D", plan.d13, (r) => /^(SC 13D|SCHEDULE 13D)(\/A)?$/.test(r.form)],
  ];
  const out: SampleRow[] = [];
  for (const [name, n, test] of strata) {
    const pick = rows.filter(test).sort((a, b) => accessionHash(a.accession) - accessionHash(b.accession) || a.accession.localeCompare(b.accession)).slice(0, n);
    for (const r of pick) out.push({ ...r, stratum: name });
  }
  return out;
}

/** dev when the accession's last digit is even, held out when odd (fixed before labelling). */
export const splitOf = (accession: string): "dev" | "heldout" => (Number(accession.slice(-1)) % 2 === 0 ? "dev" : "heldout");

/** The note of a paper the SEC refused (403): it is not asked for again (as src/lib/filings/reader.server.ts does). */
export const REFUSED_WHY = "the SEC refused this paper (403)";

/** The collector step "small deals sample". */
export async function runSmallDealsSample(sql: Sql, until: number, deps: Deps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const label = "small deals sample";
  const off = await gate(sql, "smalldeals-sample", deps, now, label);
  if (off) return off;
  let plan = await kvGet<{ at: string; rows: SampleRow[] }>(sql, SAMPLE_PLAN_KEY);
  if (!plan) {
    // smalldeals-2: the labelling set is drawn from the deals the reader stored (labels.ts planLabelSet), once there are
    // enough to fill every list, and written down here before any label exists.
    const { LABEL_MIN_STORED, planLabelSet } = await import("./labels.ts");
    const stored = await sql<{ accession: string; cik: string; symbol: string; form: string; items: string; filed: string; cls: string }>`
      select accession, cik, symbol, form, items, filed::text as filed, cls from small_deals`;
    if (stored.length < LABEL_MIN_STORED) return `${label}: ${stored.length} deals stored; the labelling set of 60 is drawn once ${LABEL_MIN_STORED} are (waits for the backfill)`;
    const picked: SampleRow[] = planLabelSet(stored.map((r) => ({ ...r, cls: r.cls as import("./classify.ts").DealClass }))).map((r) => ({ accession: r.accession, cik: r.cik, symbol: r.symbol, form: r.form, items: r.items, filed: r.filed, stratum: r.list }));
    plan = { at: new Date(now).toISOString(), rows: picked };
    await kvSet(sql, SAMPLE_PLAN_KEY, plan);
  }
  const kept = (await kvGet<{ items: SampleDoc[] }>(sql, SAMPLE_KEY)) ?? { items: [] };
  const have = new Set(kept.items.map((i) => i.accession));
  const todo = plan.rows.filter((r) => !have.has(r.accession));
  if (!todo.length) return `${label}: complete, ${kept.items.length} filings stored for labelling`;
  const pace = deps.pace ?? (await import("../outside/sec-form4.ts")).makePacer(250);
  const ctx = context(sql, { ...deps, pace });
  const { SecRefused } = await import("../outside/sec-facts.ts");
  let read = 0;
  let stop = "";
  let on: SampleRow | null = null;
  try {
    for (const r of todo) {
      if (until - Date.now() < 5_000) break;
      on = r;
      const p = await readPapers(ctx, r, SAMPLE_TEXT);
      const docs = p ? [...(p.main ? [{ name: p.main.name, type: r.form, text: p.main.text.slice(0, SAMPLE_TEXT) }] : []), ...p.exhibits.map((e) => ({ name: e.name, type: e.type, text: e.text.slice(0, SAMPLE_TEXT) }))] : [];
      kept.items.push({ ...r, split: splitOf(r.accession), docs, readAt: new Date().toISOString() });
      read++;
    }
  } catch (e) {
    if (e instanceof SecRefused) {
      await (await import("../company-fundamentals.server.ts")).noteSecRefusal(sql, now, e.status);
      // Kept without papers, so the same first filing does not stop the queue again tomorrow.
      if (e.status === 403 && on) kept.items.push({ ...on, split: splitOf(on.accession), docs: [], readAt: new Date().toISOString() });
      stop = `; the SEC refused (${e.status}): every SEC reader paused for a day`;
    } else stop = "; a read did not answer";
  }
  await kvSet(sql, SAMPLE_KEY, kept);
  return `${label}: ${read} read, ${kept.items.length} of ${plan.rows.length} stored${stop}`;
}

// ---------------------------------------------------------------- prices for the forward test (store reads only)

/**
 * The collector step "small deal prices" (store only). smalldeals-4: it first writes the forward test's entries
 * (forward.server.ts writeEntries), then records the session's close of every deal stock of the last 200 days and of
 * every open forward entry, from the Under $10 wide list; a stock the wide list no longer carries (it rose past $10 or
 * left the list) is priced from universe_names or closes_daily, labelled by source; and the benchmark funds.
 */
export async function runSmallDealPrices(sql: Sql, deps: { now?: number } = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const [{ n } = { n: 0 }] = await sql<{ n: number }>`select count(*)::int as n from small_deals`;
  if (!n) return "small deal prices: no deal recorded yet";
  const fwd = await import("./forward.server.ts");
  const entriesNote = await fwd.writeEntries(sql, now).catch((e: unknown) => `forward entries failed: ${e instanceof Error ? e.message.slice(0, 120) : "error"}`);
  const { WIDE_VIEW_KEY } = await import("../under10-wide.ts");
  const view = await kvGet<{ day: string; rows: Array<{ s: string; p: number | null }> }>(sql, WIDE_VIEW_KEY);
  if (!view?.day) return `small deal prices: the Under $10 wide list is not stored; ${entriesNote}`;
  const since = new Date(now - PRICE_DAYS * 86_400_000).toISOString().slice(0, 10);
  const recent = (await sql<{ symbol: string }>`select distinct symbol from small_deals where filed >= ${since}::date and cls in ('strategic', 'financing', 'insider')`).map((r) => r.symbol);
  const open = await fwd.openEntrySymbols(sql, now).catch(() => [] as string[]);
  const syms = [...new Set([...recent, ...open])];
  const price = new Map(view.rows.map((r) => [r.s, r.p]));
  const rows: Array<{ symbol: string; day: string; close: number; source: string }> = [];
  const missing: string[] = [];
  for (const s of syms) {
    const p = price.get(s);
    if (typeof p === "number" && Number.isFinite(p) && p > 0) rows.push({ symbol: s, day: view.day, close: p, source: "under10-wide" });
    else missing.push(s);
  }
  const fallback = await fwd.fallbackCloses(sql, missing, view.day).catch(() => [] as Array<{ symbol: string; day: string; close: number; source: string }>);
  rows.push(...fallback);
  const funds = await sql<{ symbol: string; close: number }>`
    select symbol, close::float8 as close from closes_daily where day = ${view.day}::date and symbol in (select jsonb_array_elements_text(${JSON.stringify(BENCHMARKS)}::jsonb))`.catch(() => [] as Array<{ symbol: string; close: number }>);
  for (const f of funds) if (Number(f.close) > 0) rows.push({ symbol: f.symbol, day: view.day, close: Number(f.close), source: "closes_daily" });
  if (!rows.length) return `small deal prices: no close for ${view.day}; ${entriesNote}`;
  const got = await sql.query(
    `insert into small_deal_prices (symbol, day, close, source) select symbol, day, close, source from jsonb_to_recordset($1::jsonb) as x(symbol text, day date, close float8, source text)
     on conflict (symbol, day) do nothing returning symbol`,
    [JSON.stringify(rows)],
  );
  return `small deal prices: ${(got as unknown[]).length} new closes for ${view.day} (${syms.length} deal stocks, ${funds.length} funds of ${BENCHMARKS.length}; ${fallback.length} priced off the wide list, ${missing.length - fallback.length} with no close); ${entriesNote}`;
}

// ---------------------------------------------------------------- the job route's own run (smalldeals-3)

/** The database's write window: the first ten minutes of each half hour (the same rule as /api/tick's tickWindowOpen). */
export const inWriteWindow = (ms: number): boolean => new Date(ms).getUTCMinutes() % 30 < 10;
/** The end of the current write window, in ms. */
const windowEnd = (ms: number): number => {
  const d = new Date(ms);
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes() < 30 ? 0 : 30);
  return base + 10 * 60_000;
};
/** One job-route call: up to 50 seconds of reading. */
export const JOB_RUN_MS = 50_000;

export type JobRun = {
  ok: boolean;
  ran: boolean;
  note: string;
  /** The figures the workflow's step summary prints. */
  summary: { checked: number; kept: number; oldest: string | null; since: string; listsLeft: number | null; backfillDone: boolean; refused: boolean; pauseLifts: string | null; read: number };
};

/**
 * /api/jobs?mode=smalldeals-run: the small-deals reader alone, for up to 50 s, inside the write window only. Once the
 * 12-month backfill is done it runs every other half hour (the collector step still reads new days every run).
 */
export async function runSmallDealsJob(sql: Sql, nowMs = Date.now(), deps: Deps = {}): Promise<JobRun> {
  const summaryOf = async (refusedNow: boolean): Promise<JobRun["summary"]> => {
    const st = (await kvGet<State>(sql, STATE_KEY)) ?? {};
    const [c] = await sql<{ checks: number; deals: number; oldest: string | null }>`
      select (select count(*)::int from small_deal_checks) as checks, (select count(*)::int from small_deals) as deals,
        (select min(x)::text from (select min(filed) as x from small_deal_checks union all select min(filed) from small_deals) m) as oldest`;
    const { secPausedAt } = await import("../company-fundamentals.server.ts");
    const paused = await secPausedAt(sql, nowMs).catch(() => null);
    return {
      checked: Number(c?.checks ?? 0) + Number(c?.deals ?? 0), kept: Number(c?.deals ?? 0), oldest: c?.oldest ?? null,
      since: new Date(nowMs - BACKFILL_DAYS * 86_400_000).toISOString().slice(0, 10), listsLeft: null, backfillDone: !!st.backfillDoneAt,
      refused: refusedNow, pauseLifts: paused != null ? new Date(paused + 86_400_000).toISOString() : null, read: st.lastRun?.read ?? 0,
    };
  };
  if (!inWriteWindow(nowMs)) return { ok: true, ran: false, note: "outside the database's write window (the first ten minutes of each half hour): nothing done", summary: await summaryOf(false) };
  const st = (await kvGet<State>(sql, STATE_KEY)) ?? {};
  if (st.backfillDoneAt && Math.floor(nowMs / 1_800_000) % 2 === 1) return { ok: true, ran: false, note: "the 12-month backfill is done: this job now runs every other half hour", summary: await summaryOf(false) };
  // `until` is a wall-clock deadline (runSmallDeals compares it with Date.now()); its length comes from the logical
  // time nowMs, so a test or a late call with another nowMs still gets its seconds (ops1 time-bomb fix, 2026-12-19).
  const until = Date.now() + Math.min(JOB_RUN_MS, windowEnd(nowMs) - 10_000 - nowMs);
  const note = await runSmallDeals(sql, until, { maxFilings: 80, maxLists: 40, ...deps, now: nowMs });
  const refused = /the SEC refused/.test(note);
  return { ok: !refused, ran: true, note, summary: await summaryOf(refused) };
}
