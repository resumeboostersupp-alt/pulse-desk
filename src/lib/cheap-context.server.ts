// Context for the "Under $10" page: the collector step that reads the outside sources, and the loader a page view
// calls. Pure parts in cheap-context.ts. DISPLAY ONLY: nothing here is read by the cheap lists, the growth lists,
// their rules, their grading or their verdicts, and nothing here writes to the estimates table.
//
// WHO IS READ, AND WHEN. Never on a page view: the loader reads the site's own store only (one kv value, the stored
// flag and group rows, the stored OCC days). The collector step reads, inside its own time budget (25 s at most):
//   cdn.finra.org             one daily short-sale file a run at most, at most hourly: the list's session until it
//                             is posted, then the newest missing of the four sessions before it (each read once,
//                             for the 5-day short-sale share). 403/404 is "not posted yet" (for an older session,
//                             "no file", recorded and not asked again); 418/429/451 is a refusal.
//   query1.finance.yahoo.com  one two-year daily chart per stock (with splits), each at most once a day, at most
//                             CHARTS_PER_RUN a run, four at a time. A 403, 418, 429, 451 or a web page is a refusal.
//                             The cheap writer's own Yahoo refusal ("cheap-refusal") also stops these reads.
//   SEC (data.sec.gov, www.sec.gov, efts.sec.gov)  for at most SEC_PER_RUN companies a run, each at most once a
//                             day: the filing list, the company-facts file (through company-fundamentals.server.ts,
//                             which keeps its own day-long copy), the Form 4s (through insider-filings.server.ts,
//                             handed the filing list already read so it is not asked for twice), and once a week a
//                             full-text search for going-concern words. Requests start 250 ms apart. Nothing is
//                             asked without the SEC contact header (SEC_CONTACT). A 403 or 429 is written to the
//                             shared "sec-refusal" key, which stops every SEC read on the site for a day.
// A refusal from FINRA or Yahoo is written to kv "cheap-context-refusals" and that host is not asked by this step
// for a day; no other host or client is tried in its place.
//
// sec.gov refuses the machine this was written on: the SEC parts are built from the documented shapes and tested with
// fakes. The Yahoo chart shape was checked against one live answer (2026-12-05).
import type { ListedCount } from "./audit31/share-count.ts";
import { listedCounts } from "./audit31/share-count.server.ts";
import { listingSymbol } from "./day-listing.ts";
import type { Sql } from "./company-fundamentals.server.ts";
import { cikFor, kvGet, kvSet, loadFundamentals, noteSecRefusal, secPausedAt, secSymbol, type TickerReader } from "./company-fundamentals.server.ts";
import { loadInsiderFilings } from "./insider-filings.server.ts";
import { SecRefused, fetchCompanyFactsJson, fetchTickers, secRequest } from "./outside/sec-facts.ts";
import { EVIDENCE_PREFIX, evidenceFromFacts } from "./revgrowth-evidence.ts";
import { fetchForm4, fetchSubmissions, makePacer, type Form4Doc, type Form4Ref } from "./outside/sec-form4.ts";
import { fileUrl, parseShortFile } from "./outside/finra-short.ts";
import type { SymbolWeeks } from "./outside/finra-ats.ts";
import { secHeaders } from "./outside/sec-contact.ts";
import { lastClosedSession, previousSession, sessionsBetween } from "./nyse-calendar.ts";
import { chartDue } from "./audit26/chart-due.ts";
import { breakoutDigest, finraWanted, keepFinraDays, nextFinraDay } from "./cheap-breakout.ts";
import { BASE_KIND, FORWARD_KINDS } from "./cheap-forward.ts";
import { GROWTH_KINDS } from "./cheap-growth.ts";
import {
  concernSearchUrl,
  contextRow,
  digestConcern,
  digestShares,
  digestSubmissions,
  emptyContext,
  listMoves,
  optionsLean,
  optionsOn,
  parseChart,
  RUN_HORIZON,
  runningFlags,
  type ContextRow,
  type FlagHist,
  type InsiderDigest,
  type ListMove,
  type OptionsDay,
  type RunningFlag,
  type Split,
  type StoredContext,
  type SymbolContext,
} from "./cheap-context.ts";

const DAY = 86400_000;
const HOUR = 3600_000;
export const CONTEXT_KEY = "cheap-context";
export const VIEW_KEY = "cheap-context-view";
export const REFUSALS_KEY = "cheap-context-refusals";
/** The cheap writer's own Yahoo refusal (cheap-forward.server.ts): read here, never written. */
export const CHEAP_YAHOO_REFUSAL_KEY = "cheap-refusal";
export const STEP_BUDGET_MS = 25_000;
export const CHARTS_PER_RUN = 24;
export const SEC_PER_RUN = 6;
export const CONCERN_EVERY_MS = 7 * DAY;
export const REFUSED_AGAIN_MS = 7 * DAY;
const YAHOO = "query1.finance.yahoo.com";
const FINRA = "cdn.finra.org";
const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };

type Refusals = Partial<Record<typeof YAHOO | typeof FINRA, { status: number; at: number }>>;

export type ContextDeps = {
  sql?: Sql;
  /** Yahoo and FINRA requests. */
  fetch?: typeof fetch;
  /** SEC reads, each null when there is nothing (or no contact header); each may throw SecRefused. */
  tickers?: TickerReader;
  submissions?: (cik: string) => Promise<unknown | null>;
  factsJson?: (cik: string) => Promise<unknown | null>;
  form4?: (cik: string, ref: Form4Ref) => Promise<Form4Doc | null>;
  concern?: (url: string) => Promise<unknown | null>;
  pace?: () => Promise<void>;
  clock?: () => number;
};

/** A shared SEC reader met a refusal and has already written the pause. */
class Paused extends Error {}

const isRefusal = (status: number, type: string) => status === 403 || status === 418 || status === 429 || status === 451 || /text\/html/i.test(type);

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The symbols the page shows context for, most wanted first: the newest price lists, then the flags still running, then the growth lists. */
async function trackedSymbols(sql: Sql, marketLast: string): Promise<{ latest: string | null; lists: string[]; running: string[]; growth: string[] }> {
  const [base] = await sql<{ slot: string }>`select slot from estimates where kind = ${BASE_KIND} order by slot desc limit 1`;
  const latest = base?.slot ?? null;
  const flags = await sql<{ subject: string; slot: string }>`
    select subject, slot from estimates where kind in (${FORWARD_KINDS.A}, ${FORWARD_KINDS.B}) and graded_at is null and slot >= ${new Date(Date.parse(`${marketLast}T00:00:00Z`) - 40 * DAY).toISOString().slice(0, 10)} order by slot desc`;
  const lists = [...new Set(flags.filter((f) => f.slot === latest).map((f) => f.subject))];
  const running = [...new Set(flags.filter((f) => f.slot !== latest && sessionsBetween(f.slot, marketLast) <= RUN_HORIZON).map((f) => f.subject))].filter((s) => !lists.includes(s));
  const growthRows = await sql<{ subject: string }>`
    select subject from estimates where kind in (${GROWTH_KINDS.G}, ${GROWTH_KINDS.E}, ${GROWTH_KINDS.N})
      and slot = (select max(slot) from estimates where kind in (${GROWTH_KINDS.G}, ${GROWTH_KINDS.E}, ${GROWTH_KINDS.N}))`;
  const growth = [...new Set(growthRows.map((r) => r.subject))].filter((s) => !lists.includes(s) && !running.includes(s));
  return { latest, lists, running, growth };
}

/**
 * The collector step. Reads what is missing or stale for the tracked stocks inside its budget and writes one kv value.
 * Returns a short note for the run log. One line to add to runCollector's steps in ledger.server.ts:
 *   "cheap context": async (until) => (await import("@/lib/cheap-context.server")).collectCheapContext(sql, until),
 */
export async function collectCheapContext(sqlIn: Sql | null = null, until: number = Date.now() + STEP_BUDGET_MS, nowMs: number = Date.now(), deps: ContextDeps = {}): Promise<string> {
  const sql = deps.sql ?? sqlIn ?? ((await (await import("@/lib/db")).getSql()) as unknown as Sql);
  const clock = deps.clock ?? Date.now;
  const started = clock();
  const stopAt = Math.min(until, started + STEP_BUDGET_MS);
  const timeLeft = () => stopAt - clock();
  const doFetch = deps.fetch ?? fetch;
  const marketLast = lastClosedSession(nowMs, 20);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const tracked = await trackedSymbols(sql, marketLast);
  const ordered = [...tracked.lists, ...tracked.running, ...tracked.growth];
  if (!ordered.length) return "cheap context: no flagged stock to read for yet";
  const stored: StoredContext = { ...emptyContext(), ...((await kvGet<StoredContext>(sql, CONTEXT_KEY)) ?? {}) };
  const refusals: Refusals = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
  const refusedRecently = (h: keyof Refusals) => {
    const r = refusals[h];
    return !!r && nowMs - r.at < DAY && nowMs >= r.at - HOUR;
  };
  const notes: string[] = [];
  const part = (sym: string): SymbolContext => (stored.symbols[sym] ??= {});

  // ---- FINRA: one file a run, at most hourly: the list's session first, then the newest missing of the four before
  // it (the 5-day short-sale share). Each file is read once; a day FINRA has no file for is recorded and not asked again.
  const finraDay = tracked.latest;
  const finraTried = stored.finraTriedAt ?? 0;
  const finraWant = finraDay ? finraWanted(finraDay, previousSession) : [];
  stored.finraDays = keepFinraDays(stored.finraDays ?? [], finraWant);
  const finraNext = nextFinraDay(finraWant, stored.finraDays);
  if (finraNext && !refusedRecently(FINRA) && nowMs - finraTried >= HOUR && timeLeft() > 5_000) {
    stored.finraTriedAt = nowMs;
    try {
      const res = await doFetch(fileUrl(finraNext.replace(/-/g, "")), { headers: { "User-Agent": "PulseDesk/1.0", Accept: "text/plain" }, signal: AbortSignal.timeout(Math.min(12_000, Math.max(2_000, timeLeft() - 2_000))) });
      const type = res.headers.get("content-type") ?? "";
      if (res.status === 403 || res.status === 404) {
        await res.body?.cancel().catch(() => undefined);
        if (finraNext === finraDay) notes.push(`FINRA file for ${finraDay} not posted yet`);
        else {
          stored.finraDays = keepFinraDays([...stored.finraDays, { day: finraNext, v: null }], finraWant);
          notes.push(`FINRA has no file for ${finraNext}`);
        }
      } else if (res.status === 200 && !/text\/html/i.test(type)) {
        // The whole cheap group, so the filter works for any row on the page.
        const [members] = await sql<{ m: unknown }>`select detail->'members' as m from estimates where kind = ${BASE_KIND} and slot = ${finraDay}`;
        const group = new Set<string>([...ordered, ...(asJson<Array<[string, number]>>(members?.m ?? []) ?? []).map((m) => m[0])]);
        const rows = parseShortFile(await res.text(), group);
        if (finraNext === finraDay) {
          const shares: Record<string, number> = {};
          for (const [s, d] of rows) shares[s] = Math.round((d.short / d.total) * 10_000) / 10_000;
          stored.finra = { day: finraDay, shares };
        }
        const v: Record<string, [number, number]> = {};
        for (const s of ordered) {
          const d = rows.get(s);
          if (d) v[s] = [Math.round(d.short), Math.round(d.total)];
        }
        stored.finraDays = keepFinraDays([...stored.finraDays, { day: finraNext, v }], finraWant);
        notes.push(`FINRA ${finraNext}: ${rows.size} stocks`);
      } else if (isRefusal(res.status, type)) {
        await res.body?.cancel().catch(() => undefined);
        refusals[FINRA] = { status: res.status, at: nowMs };
        notes.push(`FINRA refused (${res.status}); paused a day`);
      } else {
        await res.body?.cancel().catch(() => undefined);
        notes.push(`FINRA answered ${res.status}; tried again in an hour`);
      }
    } catch {
      notes.push("FINRA did not answer; tried again in an hour");
    }
  }

  // ---- Yahoo charts.
  const cheapYahoo = await kvGet<{ at?: string }>(sql, CHEAP_YAHOO_REFUSAL_KEY).catch(() => null);
  const cheapYahooAt = cheapYahoo?.at ? Date.parse(cheapYahoo.at) : NaN;
  const yahooPaused = refusedRecently(YAHOO) || (Number.isFinite(cheapYahooAt) && nowMs - cheapYahooAt < DAY);
  if (yahooPaused) notes.push("Yahoo paused after a refusal");
  else {
    // audit26 (2026-12-26-audit26-squeeze-under10-chart-for-session): once per session, after it settled (was: every 20
    // hours at any hour, so a read during a session kept its unfinished bar and a read before the open was a session behind).
    const due = ordered.filter((s) => chartDue(stored.symbols[s]?.chart, marketLast)).slice(0, CHARTS_PER_RUN);
    let read = 0;
    let refused: number | null = null;
    for (let i = 0; i < due.length && refused == null && timeLeft() > 4_000; i += 4) {
      await Promise.all(due.slice(i, i + 4).map(async (sym) => {
        try {
          const res = await doFetch(`https://${YAHOO}/v8/finance/chart/${encodeURIComponent(sym)}?range=2y&interval=1d&events=split`, { headers: UA, signal: AbortSignal.timeout(Math.min(15_000, Math.max(2_000, timeLeft() - 1_000))) });
          const type = res.headers.get("content-type") ?? "";
          if (isRefusal(res.status, type)) {
            await res.body?.cancel().catch(() => undefined);
            refused = res.status;
            return;
          }
          if (res.status === 404) {
            await res.body?.cancel().catch(() => undefined);
            part(sym).chart = { at: nowMs, data: null, note: "Yahoo has no chart for this symbol" };
            return;
          }
          if (!res.ok) {
            await res.body?.cancel().catch(() => undefined);
            return;
          }
          const json = await res.json();
          const digest = parseChart(json);
          part(sym).chart = { at: nowMs, data: digest, note: digest ? null : "the chart was not in the known shape" };
          part(sym).breakout = { at: nowMs, data: digest ? breakoutDigest(json, marketLast) : null };
          read += 1;
        } catch {
          /* one stock's chart can fail; it is asked again next run */
        }
      }));
    }
    if (refused != null) {
      refusals[YAHOO] = { status: refused, at: nowMs };
      notes.push(`Yahoo refused (${refused}); paused a day`);
    }
    notes.push(`${read} charts read`);
  }

  // ---- SEC.
  const secAllowed = deps.submissions != null || secHeaders() != null;
  if (!secAllowed) notes.push("SEC not asked (no contact header set)");
  else if ((await secPausedAt(sql, nowMs)) != null) notes.push("SEC paused after a refusal");
  else {
    const pace = deps.pace ?? makePacer(250);
    const tickers: TickerReader = deps.tickers ?? ((only) => fetchTickers(only));
    const submissions = deps.submissions ?? ((cik: string) => fetchSubmissions(cik));
    const factsJson = deps.factsJson ?? ((cik: string) => fetchCompanyFactsJson(cik));
    const concernRead = deps.concern ?? (async (url: string) => {
      const res = await secRequest(url, fetch, 10_000);
      return res ? res.json() : null;
    });
    let filingsState: { on: boolean; since: string | null; updatedAt: string | null } | null = null;
    let filingsKept = 0;
    /** audit33: a company whose filing list was refused waits a week, or it would be asked first again after every pause. */
    const setAside = (at: number | undefined) => at != null && nowMs - at < REFUSED_AGAIN_MS;
    let asking: { sym: string; what: "list" | "search" } | null = null;
    const due = ordered.filter((s) => secSymbol(s) && !setAside(stored.symbols[s]?.refused?.list) && (!stored.symbols[s]?.filings || nowMs - (stored.symbols[s]!.filings!.at ?? 0) >= DAY)).slice(0, SEC_PER_RUN);
    let done = 0;
    try {
      for (const sym of due) {
        if (timeLeft() < 6_000) break;
        const p = part(sym);
        const cik = p.cik ?? (await cikFor(sql, secSymbol(sym)!, nowMs, async (only) => {
          await pace();
          return tickers(only);
        }));
        if (cik === undefined) {
          notes.push("SEC ticker list not read");
          break;
        }
        p.cik = cik;
        if (cik === null) {
          p.filings = { at: nowMs, data: null, note: "not on the SEC's list of companies" };
          done += 1;
          continue;
        }
        await pace();
        asking = { sym, what: "list" };
        const json = await submissions(cik);
        asking = null;
        // datafound stage C: the same answer kept as filing history (sec_filings); no extra request.
        if (json) await (await import("./history/sec-filings.server.ts")).keepFilings(sql, cik, json).catch(() => 0);
        p.filings = { at: nowMs, data: json ? digestSubmissions(json, today) : null, note: json ? null : "the filing list could not be read" };
        // catalysts4: the same answer's dated filing history for the catalyst event study, kept only while that step is
        // switched on (/api/jobs?mode=catalyst-filings-on). No request of its own; a failure here never stops this step.
        if (json) {
          filingsState ??= await (await import("./catalyst-filings.server.ts")).readFilingsState(sql).catch(() => ({ on: false, since: null, updatedAt: null }));
          if (filingsState.on) filingsKept += await (await import("./catalyst-filings.server.ts")).keepFilingHistory(sql, sym, json, today, filingsState).catch(() => 0);
        }
        // The same file also answers "what else does the latest report say about growth?" (revgrowth-evidence.ts):
        // kept when this pass actually fetched it; no request is made for it.
        let rawFacts: unknown = null;
        const facts = await loadFundamentals(sym, null, nowMs, { sql, tickers, factsJson: async (c) => {
          await pace();
          rawFacts = await factsJson(c);
          return rawFacts;
        } });
        if (facts.paused) throw new Paused();
        p.shares = { at: nowMs, data: digestShares(facts.data, p.chart?.data?.splits ?? null), note: facts.data ? null : facts.note };
        if (rawFacts != null) {
          const evidence = evidenceFromFacts(rawFacts);
          if (evidence) await sql`insert into kv (key, value, at) values (${EVIDENCE_PREFIX + sym}, ${JSON.stringify({ ...evidence, notRead: [] })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
        }
        if ((!p.concern || nowMs - p.concern.at >= CONCERN_EVERY_MS) && !setAside(p.refused?.search)) {
          await pace();
          asking = { sym, what: "search" };
          const raw = await concernRead(concernSearchUrl(cik, today));
          asking = null;
          p.concern = { at: nowMs, data: raw ? digestConcern(raw, cik, today) : null, note: raw ? null : "the search did not answer" };
        }
        if (timeLeft() > 5_000) {
          const insider = await loadInsiderFilings(sym, nowMs, { sql, tickers, submissions: async () => json, form4: deps.form4 ?? ((c, r) => fetchForm4(c, r)), pace, budgetMs: Math.max(0, Math.min(8_000, timeLeft() - 4_000)), clock });
          if (insider.paused) throw new Paused();
          const digest: InsiderDigest = {
            buys: insider.totals.m3.bought.trades, buyDollars: insider.totals.m3.bought.dollars, buyShares: insider.totals.m3.bought.shares,
            sells: insider.totals.m3.sold.trades, sellDollars: insider.totals.m3.sold.dollars, read: insider.coverage.read, listed: insider.coverage.listed,
          };
          p.insider = { at: nowMs, data: insider.status === "ok" ? digest : null, note: insider.note };
        }
        done += 1;
      }
    } catch (e) {
      if (e instanceof SecRefused) {
        await noteSecRefusal(sql, nowMs, e.status);
        // A 429 is a limit and says nothing about one company.
        if (asking && e.status === 403) part(asking.sym).refused = { ...part(asking.sym).refused, [asking.what]: nowMs };
        notes.push(`SEC refused (${e.status}); paused a day`);
      } else if (e instanceof Paused) notes.push("SEC refused; paused a day");
      else notes.push("an SEC read did not answer");
    }
    notes.push(`${done} companies read at the SEC`);
    if (filingsState?.on) notes.push(`${filingsKept} filings kept for the catalyst study`);
  }

  // Keep the stored value to what the page can show: the tracked stocks and anything read in the last week.
  const keep = new Set(ordered);
  for (const [s, c] of Object.entries(stored.symbols)) {
    const newest = Math.max(c.chart?.at ?? 0, c.filings?.at ?? 0);
    if (!keep.has(s) && nowMs - newest > 7 * DAY) delete stored.symbols[s];
  }
  // audit26: the tracked charts still due for the newest settled session; a session's squeeze records wait for 0 (at most 6 hours).
  stored.chartsFor = { session: marketLast, due: ordered.filter((s) => chartDue(stored.symbols[s]?.chart, marketLast)).length, tracked: ordered.length, at: nowMs };
  stored.ranAt = nowMs;
  stored.note = notes.join("; ");
  await kvSet(sql, CONTEXT_KEY, stored);
  await kvSet(sql, REFUSALS_KEY, refusals);
  return `cheap context: ${stored.note}`;
}

// ------------------------------------------------------------------ the loader

export type CheapContextView = {
  /** The newest list's session, and the one before it. */
  day: string | null;
  prevDay: string | null;
  marketLast: string;
  rows: Record<string, ContextRow>;
  moves: ListMove[];
  running: RunningFlag[];
  /** The newest stored OCC day, and the FINRA file's session. */
  optionsDay: string | null;
  finraDay: string | null;
  sectors: string[];
  collectedAt: string | null;
  note: string | null;
};

type Universe = Map<string, { sector: string | null; industry: string | null; capM: number | null; listed?: ListedCount | null }>;
let universe: Universe | null = null;
async function universeMap(): Promise<Universe> {
  if (universe) return universe;
  const { cheapUniverse } = await import("./cheap-universe-data.ts");
  const counts = await listedCounts();
  universe = new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), { sector: m.sec || null, industry: m.ind || null, capM: Number.isFinite(m.cap) ? m.cap : null, listed: counts.get(listingSymbol(m.s)) ?? null }]));
  return universe;
}

/** Everything the page's context needs, from the store only. Kept in kv until the lists, the OCC days or the collected context change. */
export async function loadCheapContext(nowMs: number = Date.now(), deps: { sql?: Sql; /** FINRA's weekly ATS rows for these stocks (default: the kept keyless read). */ finraWeeks?: (symbols: string[]) => Promise<Record<string, SymbolWeeks>> } = {}): Promise<CheapContextView> {
  const sql = deps.sql ?? ((await (await import("@/lib/db")).getSql()) as unknown as Sql);
  const marketLast = lastClosedSession(nowMs, 20);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const sessionRows = await sql<{ slot: string }>`select slot from estimates where kind = ${BASE_KIND} order by slot desc limit 30`;
  const sessions = sessionRows.map((r) => r.slot);
  const [opt] = await sql<{ slot: string | null }>`select max(slot) as slot from estimates where kind = 'options-day' and subject = 'occ'`;
  const [ctxRow] = await sql<{ at: string | null }>`select at::text as at from kv where key = ${CONTEXT_KEY}`;
  // FINRA's weekly ATS store (keyless, refreshed at most daily; see keyed-sources.server.ts loadFinraAts).
  const [finraRow] = await sql<{ at: string | null }>`select at::text as at from kv where key = 'feed:finra-otc-weekly'`;
  const fingerprint = `${today}|${marketLast}|${sessions[0] ?? ""}|${opt?.slot ?? ""}|${ctxRow?.at ?? ""}|${finraRow?.at ?? ""}`;
  const cached = await kvGet<{ key: string; view: CheapContextView }>(sql, VIEW_KEY).catch(() => null);
  if (cached && cached.key === fingerprint) return cached.view;

  const from = sessions[sessions.length - 1] ?? today;
  const flagRows = await sql<{ kind: string; subject: string; slot: string; rank: string | null; close: string | null; name: string | null; graded: boolean }>`
    select kind, subject, slot, detail->>'rank' as rank, detail->>'close' as close, detail->>'name' as name, graded_at is not null as graded
    from estimates where kind in (${FORWARD_KINDS.A}, ${FORWARD_KINDS.B}) and slot >= ${from}`;
  const flags: FlagHist[] = flagRows.map((r) => ({ arm: r.kind === FORWARD_KINDS.A ? "A" : "B", symbol: r.subject, day: r.slot, rank: Number(r.rank) }));
  const { day, prevDay, moves } = listMoves(flags, sessions);
  const running = flagRows
    .filter((r) => !r.graded && sessionsBetween(r.slot, marketLast) <= RUN_HORIZON && Number(r.close) > 0)
    .map((r) => ({ arm: (r.kind === FORWARD_KINDS.A ? "A" : "B") as "A" | "B", symbol: r.subject, name: r.name ?? r.subject, day: r.slot, close: Number(r.close) }));
  const growthRows = await sql<{ subject: string }>`
    select subject from estimates where kind in (${GROWTH_KINDS.G}, ${GROWTH_KINDS.E}, ${GROWTH_KINDS.N}, ${GROWTH_KINDS.F})
      and slot = (select max(slot) from estimates where kind in (${GROWTH_KINDS.G}, ${GROWTH_KINDS.E}, ${GROWTH_KINDS.N}, ${GROWTH_KINDS.F}))`;
  const symbols = [...new Set([...moves.map((m) => m.symbol), ...running.map((r) => r.symbol), ...growthRows.map((r) => r.subject)])].sort();
  const symJson = JSON.stringify(symbols);

  // The group's stored closes after the earliest running flag, cut down in the database to the stocks asked for.
  const runSyms = JSON.stringify([...new Set(running.map((r) => r.symbol))]);
  const earliest = running.reduce((m, r) => (r.day < m ? r.day : m), marketLast);
  const pathRows = running.length
    ? await sql<{ slot: string; m: unknown }>`
        select slot, (select jsonb_agg(x) from jsonb_array_elements(detail->'members') x where x->>0 in (select jsonb_array_elements_text(${runSyms}::jsonb))) as m
        from estimates where kind = ${BASE_KIND} and slot > ${earliest} order by slot`
    : [];
  const paths: Record<string, Array<[string, number]>> = {};
  for (const r of pathRows) for (const [s, c] of asJson<Array<[string, number]> | null>(r.m) ?? []) (paths[s] ??= []).push([r.slot, Number(c)]);

  // The stored OCC days, cut down to these stocks: enough before the earliest flag for its 20 prior days.
  const optFrom = new Date(Date.parse(`${earliest < (day ?? marketLast) ? earliest : day ?? marketLast}T00:00:00Z`) - 45 * DAY).toISOString().slice(0, 10);
  const optRows = symbols.length
    ? await sql<{ slot: string; v: unknown }>`
        select slot, (select jsonb_object_agg(k, detail->'v'->k) from jsonb_array_elements_text(${symJson}::jsonb) k where detail->'v' ? k) as v
        from estimates where kind = 'options-day' and subject = 'occ' and slot >= ${optFrom} order by slot`
    : [];
  const optDays: OptionsDay[] = optRows.map((r) => ({ day: r.slot, v: asJson<Record<string, [number, number]> | null>(r.v) ?? {} }));

  const stored: StoredContext = { ...emptyContext(), ...((await kvGet<StoredContext>(sql, CONTEXT_KEY)) ?? {}) };
  const uni = await universeMap();
  const rows: Record<string, ContextRow> = {};
  const finraWeeks = symbols.length
    ? await (deps.finraWeeks ?? (async (syms: string[]) => (await (await import("./keyed-sources.server.ts")).finraWeeksFor(syms)).weeks))(symbols).catch(() => ({}) as Record<string, SymbolWeeks>)
    : ({} as Record<string, SymbolWeeks>);
  for (const s of symbols) rows[s] = contextRow(s, stored.symbols[s], stored.finra, uni.get(s) ?? null, optionsLean(s, optDays), today, finraWeeks[s] ?? null);
  const splits: Record<string, Split[]> = {};
  for (const s of symbols) splits[s] = stored.symbols[s]?.chart?.data?.splits ?? [];
  const run = runningFlags(running, marketLast, paths, splits).map((f) => {
    const o = optionsOn(f.symbol, f.day, optDays);
    return { ...f, options: o && o.unusual ? { multiple: o.multiple, callShare: o.callShare, contracts: o.contracts } : null };
  });
  const view: CheapContextView = {
    day, prevDay, marketLast, rows, moves, running: run,
    optionsDay: optDays.length ? optDays[optDays.length - 1].day : null,
    finraDay: stored.finra?.day ?? null,
    sectors: [...new Set(Object.values(rows).map((r) => r.sector).filter((x): x is string => !!x))].sort(),
    collectedAt: stored.ranAt ? new Date(stored.ranAt).toISOString() : null,
    note: stored.note,
  };
  await kvSet(sql, VIEW_KEY, { key: fingerprint, view }).catch(() => undefined);
  return view;
}
