// The Catalysts tab over the site's stores (catalysts5). Store reads only, no outside request: the catalyst index
// (catalysts.server.ts: earnings, ex-dividend, splits, macro, FDA committees), the ClinicalTrials.gov feed kept by the
// warm "trials" step (read store-only here), lock-ups from stored SEC 424B4 filings, closes_daily, short interest, the
// Under $10 context store (offering papers), the catalyst identifier, sec_filings, small_deals, insider_trades, halts.
//
// The "catalysts5 calendar" collector step builds the Upcoming view once every few hours into kv "catalysts5-calendar";
// the page reads that one row. The forward record (register 2026-12-14-catalysts5-calendar-forward) is written by
// "catalysts5 forward" and graded by "grade catalysts5 forward".
import type { Sql } from "../db.ts";
import { addDays, lastClosedSession, newYorkNow, nextSession, previousSession, sessionsBetween } from "../nyse-calendar.ts";
import { catalysts5Study } from "./study-results.ts";
import { buildRows, lockupDate, normCompany, sponsorIndex, UPCOMING_DAYS, FORWARD_SESSIONS, type RawEvent, type StockFacts, type UpcomingRow } from "./calendar.ts";
import { filingTypes, TYPE_WORDS, type EventType } from "./study.ts";
import { historyLine, typeOfIdentified } from "./study-view.ts";
import { RELEASE_SECTORS } from "../catboll/catalyst-extras.ts";

const DAY_MS = 86_400_000;
export const VIEW_KEY = "catalysts5-calendar";
export const VIEW_EVERY_MS = 3 * 3600_000;
export const FORWARD_KIND = "c5-cal";
export const FORWARD_ID = "2026-12-14-catalysts5-calendar-forward";
export const FORWARD_VERSION = 1;
const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayStr = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

export type SourceLine = { id: string; name: string; readAt: string | null; through: string | null; rows: number; note: string; /** catalysts6: read / nothing in the window / not read yet / retired by rule / held back (sourceState). */ state?: string };
export type MarketDate = { date: string; kind: string; title: string; scope: string; source: string; /** catboll: the sectors it mostly touches ("all": the whole market). */ sectors?: readonly string[] };
/** catboll: one line per kind of event, with how many rows and, when none, why. */
export type KindLine = { kind: string; label: string; rows: number; why: string | null };
export type CalendarView = { builtAt: string; day: string; rows: UpcomingRow[]; market: MarketDate[]; sources: SourceLine[]; sectors: string[]; notes: string[]; /** catboll */ kinds?: KindLine[]; /** catboll: how many rows have an options move, and the run-up record's verdict. */ extras?: { withOptions: number; optionsFrom: string; runUpVerdict: string } };

type OfferingStore = { symbols?: Record<string, { filings?: { data?: { offerings?: Array<{ form: string; date: string }> } | null } }> };

async function listed(): Promise<Map<string, { n: string; sec: string; ind: string; cap: number | null }>> {
  const [u, c] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts")]);
  const out = new Map<string, { n: string; sec: string; ind: string; cap: number | null }>();
  for (const m of [...u.universe.markets, ...c.cheapUniverse.markets] as Array<{ s: string; n: string; sec: string; ind: string; cap?: number }>) {
    const s = m.s.toUpperCase();
    if (!out.has(s)) out.set(s, { n: m.n, sec: m.sec, ind: m.ind, cap: typeof m.cap === "number" ? m.cap : null });
  }
  return out;
}

/** Up to `n` closes (adjusted to the newest basis) for each symbol, oldest first. */
export async function closesOf(sql: Sql, symbols: readonly string[], n: number, through: string): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (!symbols.length) return out;
  const from = addDays(through, -Math.ceil(n * 1.5) - 5);
  for (let i = 0; i < symbols.length; i += 1500) {
    const part = symbols.slice(i, i + 1500) as string[];
    const rows = await sql<{ symbol: string; close: number }>`select symbol, close * adj_factor as close from closes_daily where symbol = any(${part}::text[]) and day >= ${from}::date and day <= ${through}::date order by symbol, day`.catch(() => []);
    for (const r of rows) {
      const a = out.get(r.symbol) ?? [];
      a.push(Number(r.close));
      out.set(r.symbol, a);
    }
  }
  for (const [s, a] of out) if (a.length > n) out.set(s, a.slice(a.length - n));
  return out;
}

/** Lock-up ends ahead: companies whose FIRST stored 424B4 is within the last 180 days (+ the window), estimated +180 days. */
async function lockups(sql: Sql, today: string, until: string): Promise<RawEvent[]> {
  const from = addDays(today, -180), to = addDays(until, -180);
  const rows = await sql<{ s: string; first: unknown }>`
    select upper(i.value) as s, f.first from (
      select cik, min(filed) as first from sec_filings where form = '424B4' group by cik
    ) f join securities sc on sc.cik = f.cik and sc.kind in ('s', 'a') join security_ids i on i.security_id = sc.security_id and i.scheme = 'yahoo' and i.valid_to is null
    where f.first >= ${from}::date and f.first <= ${to}::date`.catch(() => []);
  return rows.map((r) => {
    const first = dayStr(r.first);
    return { date: lockupDate(first), symbol: r.s, kind: "lockup" as const, title: `final prospectus (424B4) filed ${first}`, confidence: "estimated" as const, source: "SEC filing list as stored (sec_filings); 180 days is the usual term, the prospectus states the real one", url: null };
  });
}

/** Builds the Upcoming view from the stores. */
export async function buildCalendarView(sql: Sql, nowMs = Date.now()): Promise<CalendarView> {
  const notes: string[] = [];
  const { loadCatalystIndex } = await import("../catalysts.server.ts");
  const { macroCatalysts, marketCatalysts, KIND_WORD } = await import("../catalysts.ts");
  const idx = await loadCatalystIndex(sql, nowMs);
  const today = newYorkNow(nowMs).day;
  const until = addDays(today, UPCOMING_DAYS);
  const through = lastClosedSession(nowMs);
  const names = await listed();
  const events: RawEvent[] = [];
  const { sizeOfRow, expectedSize } = await import("../catalyst-size.ts");
  for (const [s, lite] of Object.entries(idx.recs)) {
    if (lite.e && lite.e[0] >= today) events.push({ date: lite.e[0], symbol: s, kind: "earnings", title: lite.e[1] === "b" ? "before the open" : lite.e[1] === "a" ? "after the close" : "time not given", confidence: lite.e[2] ? "confirmed" : "estimated", source: "earnings calendar (catalysts store)", url: null, size: expectedSize(sizeOfRow(idx.sizes[s])), asOf: idx.at ?? null });
    if (lite.x && lite.x >= today) events.push({ date: lite.x, symbol: s, kind: "ex-dividend", title: "", confidence: "scheduled", source: "dividend calendar (catalysts store)", url: null, asOf: idx.at ?? null });
    if (lite.s && lite.s[0] >= today) events.push({ date: lite.s[0], symbol: s, kind: "split", title: lite.s[1], confidence: "scheduled", source: "split calendar (catalysts store)", url: null, asOf: idx.at ?? null });
  }
  // trials, store-only (the warm "trials" step reads ClinicalTrials.gov)
  const { loadTrials5 } = await import("../free-sweep-2.server.ts");
  const trials = await loadTrials5({ sql, now: nowMs, storeOnly: true }).catch(() => null);
  const sponsors = sponsorIndex([...names.entries()].map(([s, x]) => ({ s, n: x.n })));
  let matched = 0;
  for (const t of trials?.data?.rows ?? []) {
    const s = sponsors.get(normCompany(t.sponsor));
    if (!s || t.date < today || t.date > until) continue;
    matched++;
    events.push({ date: t.date, symbol: s, kind: "trial", title: `${t.phase}: ${t.title}`.slice(0, 160), confidence: "name match", source: `ClinicalTrials.gov ${t.nct}, sponsor "${t.sponsor}" matched by name; primary completion${t.estimated ? " (estimated)" : ""} is when the main measurement ends, not when results are announced`, url: `https://clinicaltrials.gov/study/${t.nct}`, asOf: trials?.readAt ?? null });
  }
  const locks = await lockups(sql, today, until);
  events.push(...locks);
  // catalysts6: the whole earnings calendar, ex-dividend days, splits dated ahead, IPOs and lock-ups (stores only)
  const { moreEvents, enrich } = await import("../catalysts6/view.server.ts");
  const more = await moreEvents(sql, { today, until, have: events, listed: (s) => names.has(s) });
  events.push(...more.events);
  const mc = more.counts;
  for (const e of more.events) if (e.asOf == null) e.asOf = e.kind === "lockup" || e.kind === "ipo" ? mc.ipoReadAt ?? null : e.kind === "earnings" ? mc.avReadAt ?? idx.at ?? null : idx.at ?? null;
  // media7: FDA decision dates (PDUFA) companies state in their own releases, and S&P index changes with their
  // effective day, read from the stored headlines (media7/news-dates.ts; no request).
  const { storedNewsDates } = await import("../media7/news-dates.server.ts");
  const dated = await storedNewsDates(sql, today, nowMs).catch(() => []);
  for (const d of dated) {
    const s = d.symbols[0];
    if (!names.has(s) || d.date > until) continue;
    events.push({ date: d.date, symbol: s, kind: d.kind, title: d.title, confidence: "declared", source: d.kind === "fda-decision" ? "the company's own release, read for its PDUFA date (the FDA can act earlier or extend it)" : "S&P Dow Jones Indices release (as stored by the news reader), read for its effective day", url: d.url, asOf: d.asOf });
  }
  const inWindow = events.filter((e) => e.date >= today && e.date <= until);
  const symbols = [...new Set(inWindow.map((e) => e.symbol))];
  const near = new Set(inWindow.filter((e) => sessionsBetween(through, e.date) <= 20).map((e) => e.symbol));
  const [closes, spyC, si, ctx] = await Promise.all([
    closesOf(sql, [...near], 280, through),
    closesOf(sql, ["SPY"], 70, through),
    (async () => { try { return await (await import("../short-interest.server.ts")).newestStoredRows(sql); } catch { return null; } })(),
    sql<{ value: unknown }>`select value from kv where key = 'cheap-context'`.then((r) => asJson<OfferingStore>(r[0]?.value)).catch(() => null),
  ]);
  const last = await sql<{ symbol: string; close: number }>`select distinct on (symbol) symbol, close * adj_factor as close from closes_daily where symbol = any(${symbols}::text[]) and day >= ${addDays(through, -10)}::date order by symbol, day desc`.catch(() => []);
  const price = new Map(last.map((r) => [r.symbol, Number(r.close)]));
  const cutoff = addDays(today, -365);
  const facts = (s: string): StockFacts | null => {
    const x = names.get(s);
    const offers = ctx?.symbols?.[s]?.filings?.data?.offerings;
    const newest = offers?.filter((o) => o.date >= cutoff).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
    const dtc = si?.rows[s]?.[3];
    return { name: x?.n ?? "", sector: x?.sec ?? null, capM: x?.cap ?? null, price: price.get(s) ?? null, closes: closes.get(s) ?? [], dtc: typeof dtc === "number" && Number.isFinite(dtc) ? dtc : null, dilution: newest };
  };
  const rows = buildRows(inWindow, facts, spyC.get("SPY") ?? null, catalysts5Study, (d) => sessionsBetween(through, d))
    .sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));
  const extra = await enrich(sql, rows, today).catch(() => new Map());
  for (const r of rows) {
    const x = extra.get(r.symbol);
    if (x) { r.links = x.links; if (r.kind === "earnings") r.past = x.past; }
  }
  const cat = await (await import("../catboll/catalyst-extras.server.ts")).catalystExtras(sql, rows, today, through, nowMs).catch(() => null);
  // market-wide and sector dates (no ticker): computed and agency calendars
  const market: MarketDate[] = [
    ...macroCatalysts(today, UPCOMING_DAYS, idx.releases),
    ...marketCatalysts(today, UPCOMING_DAYS),
  ].map((c) => ({ date: c.date, kind: c.kind, title: c.title || KIND_WORD[c.kind], scope: c.scope, source: c.source ?? "", ...(RELEASE_SECTORS[c.kind] ? { sectors: RELEASE_SECTORS[c.kind] } : {}) }));
  for (const m of idx.fda) if (m.date <= until) market.push({ date: m.date, kind: "fda-adcomm", title: `FDA advisory committee: ${m.title}`, scope: "sector", source: "FDA advisory committee calendar (fda.gov)", sectors: RELEASE_SECTORS["fda-adcomm"] });
  market.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  if (!catalysts5Study.status || catalysts5Study.status !== "scored") notes.push("The explosion study (what came before past +50% runs) is registered and runs in GitHub Actions on the deployed stores; until it has run, only earnings carry a measured record.");
  const { sourceState } = await import("../catalysts6/calendar6.ts");
  const count = (k: string) => rows.filter((r) => r.kind === k).length;
  const { heldWords } = await import("../audit17/nasdaq-held.ts");
  const line = (x: Omit<SourceLine, "state"> & { retired?: boolean; held?: number; heldBy?: string | null }): SourceLine => ({ id: x.id, name: x.name, readAt: x.readAt, through: x.through, rows: x.rows, note: x.note, state: sourceState({ readAt: x.readAt, rows: x.rows, retired: !!x.retired, held: x.held ?? 0, heldBy: x.heldBy }) });
  const sources: SourceLine[] = [
    line({ id: "earnings", name: "Earnings dates (Alpha Vantage, whole market)", readAt: mc.avReadAt ?? idx.at, through: mc.avThrough ?? idx.calendarThrough, rows: count("earnings"), note: `Alpha Vantage's 6-month earnings calendar, one request a day, kept 120 days: ${mc.earningsExtra.toLocaleString("en-US")} of these dates are past the list pages' 45 days or for listings they do not cover. Dates are the vendor's expectation ("estimated") until a company confirms them.` }),
    line({ id: "nasdaq", name: "Nasdaq calendars (earnings, dividends, splits, IPOs)", readAt: null, through: null, rows: 0, retired: true, heldBy: heldWords("nasdaq-calendars", "api.nasdaq.com"), note: "Nasdaq refused this site on 2026-12-08; its reader is held (the owner keeps it held, 2026-12-24) and not asked again until the owner clears the host. Its last stored split and dividend rows still show where dated ahead." }),
    line({ id: "dividends", name: "Ex-dividend days", readAt: mc.divEstReadAt, through: null, rows: count("ex-dividend"), held: mc.divHeld, note: `${mc.divDeclared} declared by the company (Marketstack, read weekly for the payers due within 45 days), ${mc.divEstimated} estimated from each payer's past ex-days (the Dividends tab), the rest from older stored reads.${mc.divHeld ? ` ${mc.divHeld} declared dates are held back: ${mc.divWhy ?? "Marketstack's dividends have not passed their comparison"}.` : ""}` }),
    line({ id: "splits", name: "Splits", readAt: idx.at, through: null, rows: count("split"), held: mc.splitsHeld, note: `${mc.splitsAhead} dated ahead by Marketstack${mc.splitsHeld ? ` (${mc.splitsHeld} held back until Marketstack's splits pass their comparison)` : ""}; the rest from older stored reads.` }),
    line({ id: "ipos", name: "IPOs and lock-up ends (SEC)", readAt: mc.ipoReadAt, through: mc.ipoThrough, rows: count("lockup") + count("ipo"), note: `The SEC's daily form index and each filer's own filing list: ${mc.ipoLockups} lock-up ends (pricing day + 180 days, estimated; the prospectus states the real term) and ${mc.ipoMayPrice} registrations declared effective with no pricing yet. ${mc.ipoFilers.toLocaleString("en-US")} filers checked; ${locks.length} lock-ups also from the stored filing list.` }),
    line({ id: "trials", name: "Trial completions (ClinicalTrials.gov)", readAt: trials?.readAt ?? null, through: trials?.data?.to ?? null, rows: matched, note: trials?.note ?? `${trials?.data?.rows.length ?? 0} phase 2/3 industry trials read; ${matched} matched to a listed company by sponsor name.` }),
    line({ id: "fda", name: "FDA advisory committees", readAt: idx.at, through: null, rows: idx.fda.length, note: "fda.gov calendar; the meeting names a product, not a company: a sector date." }),
    line({ id: "macro", name: "Macro releases and market dates", readAt: idx.at, through: until, rows: market.length, note: "Fed, BEA, Census, Treasury tables; index and expiry dates computed." }),
    line({ id: "study", name: "Explosion study (history explorer)", readAt: catalysts5Study.status === "scored" ? catalysts5Study.ranAt : null, through: catalysts5Study.status === "scored" ? catalysts5Study.totals.lastDay : null, rows: catalysts5Study.status === "scored" ? catalysts5Study.totals.symbols : 0, note: catalysts5Study.status === "scored" ? "Scored once in GitHub Actions from the deployed stores." : "Not run yet: its one run is timed by the owner (after about 2 January)." }),
  ];
  const sectors = [...new Set(rows.map((r) => r.sector).filter((x): x is string => !!x))].sort();
  const { KIND_LABEL } = await import("./calendar.ts");
  const why: Record<string, string> = {
    earnings: "The earnings calendar has not been read yet (Data status names its last read).",
    trial: trials?.readAt ? "No phase 2/3 industry trial ending in the window matched a listed company's name." : "The ClinicalTrials.gov feed has not been read yet.",
    lockup: "No IPO in the stored SEC filings priced 180 days before a day in the window.",
    ipo: "No registration was declared effective in the last 30 days without a final prospectus.",
    split: "No split is dated ahead in the stores (Nasdaq's split calendar is retired; Marketstack's splits wait for their comparison).",
    "ex-dividend": "No ex-dividend day is stored in the window.",
    "dividend-pay": "Pay days are not listed as their own rows (they sit in the ex-dividend row's text).",
    "fda-adcomm": "FDA advisory committees name a product, not a company: they are under market dates (Health Care).",
    "fda-decision": "No company release stored in the last 180 days states a PDUFA date in the window. The FDA publishes no calendar of decision dates; only dates a company writes out in its own release are shown.",
    "index-change": "No stored S&P Dow Jones Indices release names a change taking effect in the window.",
  };
  const kinds: KindLine[] = (Object.keys(KIND_LABEL) as Array<keyof typeof KIND_LABEL>).map((k) => ({ kind: k, label: KIND_LABEL[k], rows: count(k), why: count(k) ? null : why[k] ?? "Nothing stored for this kind in the window." }));
  kinds.push(
    { kind: "economic", label: "Economic releases (with the sectors they touch)", rows: market.filter((m) => m.sectors).length, why: market.some((m) => m.sectors) ? null : "No release dated in the window." },
    { kind: "conference", label: "Investor and industry conferences", rows: 0, why: "No free, allowed source with dates and company lists: conference sites are not open data and most need sign-up; none is read." },
  );
  return { builtAt: new Date(nowMs).toISOString(), day: today, rows, market, sources, sectors, notes, kinds, ...(cat ? { extras: cat } : {}) };
}

/** The collector step: rebuilds the stored view when older than VIEW_EVERY_MS. */
export async function collectCalendarView(sql: Sql, nowMs = Date.now()): Promise<string> {
  const [have] = await sql<{ at: unknown }>`select at from kv where key = ${VIEW_KEY}`.catch(() => []);
  const at = have ? Date.parse(String(have.at instanceof Date ? have.at.toISOString() : have.at)) : 0;
  if (at && nowMs - at < VIEW_EVERY_MS) return "catalysts5 calendar: fresh";
  const v = await buildCalendarView(sql, nowMs);
  await sql`insert into kv (key, value, at) values (${VIEW_KEY}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // catboll: the earnings date check for Data status, on the same clock (a few cheap queries).
  let check = "";
  try {
    check = `; ${await (await import("../catboll/catalyst-extras.server.ts")).collectEarningsCheck(sql, nowMs)}`;
  } catch (e) {
    check = `; earnings date check could not run (${e instanceof Error ? e.message.slice(0, 80) : "error"})`;
  }
  // media7: the PDUFA run-up forward record (register 2026-12-20-media7-pdufa-runup-forward), on the same clock and from
  // the same stored headlines: new decision dates logged once, finished holds graded from closes_daily. Store only.
  try {
    const [{ storedNewsDates }, pf] = await Promise.all([import("../media7/news-dates.server.ts"), import("../media7/pdufa-forward.server.ts")]);
    const today = newYorkNow(nowMs).day;
    const wrote = await pf.recordPdufaForward(sql, today, await storedNewsDates(sql, today, nowMs));
    const graded = await pf.gradePdufaForward(sql, nowMs);
    check += `; PDUFA record: ${wrote} written, ${graded} graded`;
  } catch (e) {
    check += `; PDUFA record could not run (${e instanceof Error ? e.message.slice(0, 80) : "error"})`;
  }
  return `catalysts5 calendar: ${v.rows.length} company dates, ${v.market.length} market dates, ${v.extras?.withOptions ?? 0} with an options move${check}`;
}

export async function readCalendarView(sql: Sql): Promise<CalendarView | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${VIEW_KEY}`.catch(() => []);
  return r ? asJson<CalendarView>(r.value) : null;
}

// ------------------------------------------------------------------ just happened (72 hours)

export type JustRow = { symbol: string; name: string; type: EventType | null; label: string; day: string; source: string; title: string | null; before: number | null; now: number | null; move: number | null; history: string; /** catalysts6: the filing itself, for the reader's browser. */ url?: string | null };

/** A stored filing's own page on sec.gov (for the reader's browser; the site asks nothing). */
export function filingUrl(cik: string | null | undefined, accession: string | null | undefined, doc?: string | null): string | null {
  const c = String(Number(cik ?? ""));
  if (!/^\d+$/.test(c) || c === "0" || !accession || !/^\d{10}-\d{2}-\d{6}$/.test(accession)) return null;
  const file = doc && /^[A-Za-z0-9._-]{1,120}$/.test(doc) ? doc : `${accession}-index.htm`;
  return `https://www.sec.gov/Archives/edgar/data/${c}/${accession.replace(/-/g, "")}/${file}`;
}

export async function justHappened72(sql: Sql, nowMs = Date.now()): Promise<JustRow[]> {
  const since = new Date(nowMs - 72 * 3600_000);
  const sinceDay = since.toISOString().slice(0, 10);
  const names = await listed();
  const out = new Map<string, JustRow>();
  const add = (r: Omit<JustRow, "before" | "now" | "move" | "history" | "url"> & { url?: string | null }) => {
    const k = `${r.symbol}|${r.type ?? r.label}|${r.day}`;
    if (!out.has(k)) out.set(k, { ...r, url: r.url ?? null, before: null, now: null, move: null, history: "" });
  };
  // filings, typed by form and 8-K item
  const filings = await sql<{ s: string; form: string; items: string; filed: unknown; accepted_at: unknown; cik: string; accession: string; primary_doc: string }>`
    select upper(i.value) as s, f.form, f.items, f.filed, f.accepted_at, f.cik, f.accession, f.primary_doc from sec_filings f
    join securities sc on sc.cik = f.cik and sc.kind in ('s', 'a') join security_ids i on i.security_id = sc.security_id and i.scheme = 'yahoo' and i.valid_to is null
    where f.filed >= ${sinceDay}::date and f.form <> '4'`.catch(() => []);
  for (const f of filings) {
    const url = filingUrl(f.cik, f.accession, f.primary_doc);
    for (const t of filingTypes(f.form, f.items ?? "")) add({ symbol: f.s, name: names.get(f.s)?.n ?? "", type: t, label: TYPE_WORDS[t], day: dayStr(f.filed), source: `SEC ${f.form}${f.items ? ` (items ${f.items})` : ""}`, title: null, url });
  }
  // identified news and filing items (catalyst identifier)
  try {
    const { catalystIndex } = await import("../catalyst-id.server.ts");
    const idx = await catalystIndex(undefined, nowMs); // no sql: the identifier keeps a 5-minute copy for page views
    for (const c of Object.values(idx.bySymbol)) {
      if (!c.day || c.day < sinceDay || c.type === "solicitation") continue;
      const t = typeOfIdentified(c.type, c.subtype);
      add({ symbol: c.symbol, name: names.get(c.symbol)?.n ?? "", type: t, label: c.word, day: c.day, source: `identified (${c.basis === "code" ? "filing code" : "headline"})`, title: (c as { title?: string }).title ?? null });
    }
  } catch {
    /* identifier store not available */
  }
  const deals = await sql<{ symbol: string; cls: string; filed: unknown }>`select symbol, cls, filed from small_deals where filed >= ${sinceDay}::date and cls in ('strategic', 'financing')`.catch(() => []);
  for (const d of deals) { const t: EventType = d.cls === "strategic" ? "deal-strategic" : "deal-financing"; add({ symbol: d.symbol.toUpperCase(), name: names.get(d.symbol.toUpperCase())?.n ?? "", type: t, label: TYPE_WORDS[t], day: dayStr(d.filed), source: "small-company deals", title: null }); }
  const rows = [...out.values()];
  const through = lastClosedSession(nowMs);
  const cl = await closesOf(sql, [...new Set(rows.map((r) => r.symbol))], 8, through);
  const dayRows = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any(${[...new Set(rows.map((r) => r.symbol))]}::text[]) and day >= ${addDays(sinceDay, -10)}::date order by symbol, day`.catch(() => []);
  const bySym = new Map<string, Array<{ day: string; close: number }>>();
  for (const r of dayRows) bySym.set(r.symbol, [...(bySym.get(r.symbol) ?? []), { day: r.day, close: Number(r.close) }]);
  for (const r of rows) {
    const cs = bySym.get(r.symbol) ?? [];
    r.before = cs.filter((c) => c.day < r.day).pop()?.close ?? null;
    r.now = cs.length ? cs[cs.length - 1].close : (cl.get(r.symbol)?.at(-1) ?? null);
    r.move = r.before && r.now ? r.now / r.before - 1 : null;
    r.history = r.type ? historyLine(catalysts5Study, r.type, r.now).long : "No stored history for this kind of event.";
  }
  return rows.sort((a, b) => Math.abs(b.move ?? 0) - Math.abs(a.move ?? 0) || b.day.localeCompare(a.day) || a.symbol.localeCompare(b.symbol)).slice(0, 300);
}

// ------------------------------------------------------------------ per-ticker timeline

export type TimelineItem = { day: string; when: "past" | "next"; kind: string; label: string; source: string; move: number | null; url?: string | null };

export async function tickerTimeline(sql: Sql, symbolIn: string, nowMs = Date.now()): Promise<{ symbol: string; items: TimelineItem[]; explosions: Array<{ day: string; gain: number }>; notes: string[] }> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase().slice(0, 12);
  const items: TimelineItem[] = [];
  const notes: string[] = [];
  const today = newYorkNow(nowMs).day;
  const from = addDays(today, -730);
  const closes = await sql<{ day: string; close: number }>`select day::text as day, close * adj_factor as close from closes_daily where symbol = ${symbol} and day >= ${from}::date order by day`.catch(() => []);
  const moveAround = (day: string): number | null => {
    const i = closes.findIndex((c) => c.day >= day);
    if (i <= 0 || i + 1 >= closes.length) return null;
    return closes[i + 1].close / closes[i - 1].close - 1;
  };
  const filings = await sql<{ form: string; items: string; filed: unknown; accepted_at: unknown; cik: string; accession: string; primary_doc: string }>`
    select f.form, f.items, f.filed, f.accepted_at, f.cik, f.accession, f.primary_doc from sec_filings f
    join securities sc on sc.cik = f.cik and sc.kind in ('s', 'a') join security_ids i on i.security_id = sc.security_id and i.scheme = 'yahoo' and i.valid_to is null
    where upper(i.value) = ${symbol} and f.filed >= ${from}::date and f.form <> '4' order by f.filed desc limit 400`.catch(() => []);
  for (const f of filings) for (const t of filingTypes(f.form, f.items ?? "")) items.push({ day: dayStr(f.filed), when: "past", kind: t, label: TYPE_WORDS[t], source: `SEC ${f.form}`, move: moveAround(dayStr(f.filed)), url: filingUrl(f.cik, f.accession, f.primary_doc) });
  const deals = await sql<{ cls: string; filed: unknown }>`select cls, filed from small_deals where upper(symbol) = ${symbol} order by filed desc limit 50`.catch(() => []);
  for (const d of deals) items.push({ day: dayStr(d.filed), when: "past", kind: `deal-${d.cls}`, label: `Small-company deal (${d.cls})`, source: "small-company deals", move: moveAround(dayStr(d.filed)) });
  const buys = await sql<{ filed: unknown }>`select distinct filed from insider_trades where upper(symbol) = ${symbol} and code = 'P' and filed is not null order by filed desc limit 30`.catch(() => []);
  for (const b of buys) items.push({ day: dayStr(b.filed), when: "past", kind: "insider-buy", label: TYPE_WORDS["insider-buy"], source: "SEC Form 4", move: moveAround(dayStr(b.filed)) });
  const halts = await sql<{ halt_at: string; code: string }>`select halt_at, code from halts where upper(symbol) = ${symbol} order by halt_at desc limit 30`.catch(() => []);
  for (const h of halts) items.push({ day: h.halt_at.slice(0, 10), when: "past", kind: "halt", label: `Trading halt (${h.code || "code not given"})`, source: "Nasdaq Trader halts", move: null });
  const view = await readCalendarView(sql);
  for (const r of view?.rows.filter((x) => x.symbol === symbol) ?? []) items.push({ day: r.date, when: "next", kind: r.kind, label: r.kind === "trial" || r.kind === "lockup" || r.kind === "ipo" ? `${r.kind === "trial" ? "Trial completion" : r.kind === "ipo" ? "IPO may price" : "Lock-up ends"}: ${r.title}` : r.kind === "earnings" ? `Earnings (${r.title})` : r.kind === "ex-dividend" ? `Ex-dividend${r.title ? ` (${r.title})` : ""}, ${r.confidence}` : r.kind, source: r.source, move: null, url: r.url });
  // explosions in the stored closes (E5 placement of the onset-day addendum), for context
  const explosions: Array<{ day: string; gain: number }> = [];
  let last = -99;
  for (let t = 5; t < closes.length; t++) {
    let low = Infinity;
    for (let k = t - 5; k < t; k++) low = Math.min(low, closes[k].close);
    if (low >= 0.5 && closes[t].close / low >= 1.5 && t - last >= 20) { explosions.push({ day: closes[t].day, gain: closes[t].close / low - 1 }); last = t; }
  }
  if (!closes.length) notes.push("No stored closes for this ticker: moves around events are not shown.");
  notes.push("Past events: SEC filing list from 2019 (as stored), small-company deals, insider buys, halts. News-identified events are on the stock's news chips. Moves are close before to close after; size only.");
  items.sort((a, b) => (a.when === b.when ? (a.when === "next" ? a.day.localeCompare(b.day) : b.day.localeCompare(a.day)) : a.when === "next" ? -1 : 1));
  return { symbol, items: items.slice(0, 200), explosions: explosions.reverse(), notes };
}

// ------------------------------------------------------------------ forward record (registered 2026-12-14-catalysts5-calendar-forward)

const FORWARD_KINDS = new Set(["earnings", "lockup", "trial", "split", "ex-dividend"]);

/** Once per session at or after 16:30 New York: one row per company event in the next 10 sessions. Never rewrites. */
export async function recordCalendarForward(sql: Sql, nowMs = Date.now()): Promise<string> {
  const { day, minute } = newYorkNow(nowMs);
  const through = lastClosedSession(nowMs, 30);
  if (through !== day || minute < 16 * 60 + 30) return "catalysts5 forward: waits for 16:30 New York on a session day";
  const view = await readCalendarView(sql);
  if (!view) return "catalysts5 forward: no stored calendar view yet";
  const rows = view.rows.filter((r) => FORWARD_KINDS.has(r.kind) && r.date > day && r.sessionsAway <= FORWARD_SESSIONS);
  const earn = rows.filter((r) => r.kind === "earnings" && r.setup != null).sort((a, b) => (b.setup ?? 0) - (a.setup ?? 0));
  const rank = new Map(earn.map((r, i) => [r.symbol + r.date, i + 1]));
  let n = 0;
  for (const r of rows) {
    const k = rank.get(r.symbol + r.date) ?? null;
    const detail = { v: FORWARD_VERSION, registerId: FORWARD_ID, day, eventDate: r.date, kind: r.kind, confidence: r.confidence, price: r.price, share: r.history.share, n: r.history.n, interval: r.history.interval, tested: r.history.tested, setup: r.setup, rank: k, listSize: earn.length, topFifth: k != null ? k <= Math.ceil(earn.length / 5) : null, readings: r.readings.map((x) => ({ key: x.key, on: x.on, tested: x.tested })) };
    const due = `${nextSession(r.date)}T21:30:00Z`;
    const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${FORWARD_KIND}, ${r.symbol}, ${`${day}:${r.date}:${r.kind}`}, ${due}::timestamptz, ${r.history.share}, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    n += got.length;
  }
  return `catalysts5 forward: ${n} rows written for ${day} (${rows.length} events in the next ${FORWARD_SESSIONS} sessions)`;
}

/** Sessions that must close after the "after" session before a missing close voids the row (jobs1). */
export const CLOSE_WAIT_SESSIONS = 2;
/** Whether CLOSE_WAIT_SESSIONS sessions have closed since `after` (so the nightly scan has had its nights). */
export function closeWaitOver(after: string, through: string): boolean {
  let d = after;
  for (let i = 0; i < CLOSE_WAIT_SESSIONS; i++) d = nextSession(d);
  return d <= through;
}

/** audit13: a symbol as closes_daily keeps it (Yahoo's spelling: a class share with a dash, BRK-B). */
export const closesSymbol = (symbol: string): string => symbol.replace(/\./g, "-");

/** Grades each event once from its last row before the event day; earlier rows closed as superseded. */
export async function gradeCalendarForward(sql: Sql, nowMs = Date.now()): Promise<string> {
  const through = lastClosedSession(nowMs);
  const open = await sql<{ id: number; subject: string; slot: string }>`select id, subject, slot from estimates where kind = ${FORWARD_KIND} and graded_at is null and due_at <= ${new Date(nowMs).toISOString()}::timestamptz order by subject, slot limit 2000`;
  const byEvent = new Map<string, typeof open>();
  for (const r of open) {
    const [, date, kind] = r.slot.split(":");
    const k = `${r.subject}|${date}|${kind}`;
    byEvent.set(k, [...(byEvent.get(k) ?? []), r]);
  }
  let graded = 0, moved = 0;
  for (const [k, list] of byEvent) {
    const [symbol, date] = k.split("|");
    const after = nextSession(date);
    if (after > through) continue;
    const before = previousSession(date);
    const last = list.filter((r) => r.slot.split(":")[0] < date).sort((a, b) => a.slot.localeCompare(b.slot)).pop();
    // audit13: the calendar spells a class share with a dot (BRK.B), closes_daily with Yahoo's dash (BRK-B); both are
    // read, the calendar's spelling first, so such an event is graded instead of closed as "no close around it".
    const cs = await sql<{ day: string; close: number; symbol: string }>`select day::text as day, close * adj_factor as close, symbol from closes_daily where symbol in (${symbol}, ${closesSymbol(symbol)}) and day in (${before}::date, ${after}::date)`;
    const at = (d: string) => (cs.find((c) => c.day === d && c.symbol === symbol) ?? cs.find((c) => c.day === d))?.close ?? null;
    const a = at(before), b = at(after);
    const move = a && b ? Math.abs(Math.log(b / a)) : null;
    // jobs1 (2026-12-20): closes_daily gets a session's close from the NIGHTLY scan, but this grader runs from 16:15 New
    // York on the session after the event, so it found no close and voided the event for good. A missing close now
    // waits until CLOSE_WAIT_SESSIONS more sessions have closed; only then is the event closed as not gradable.
    if (move == null && !closeWaitOver(after, through)) continue;
    for (const r of list) {
      if (r === last && move != null) {
        await sql`update estimates set graded_at = now(), hit = ${move >= Math.log(1.25)}, outcome = ${JSON.stringify({ move, big: move >= Math.log(1.25), mid: move >= Math.log(1.1), before, after })}::jsonb where id = ${r.id}`;
        graded++;
      } else {
        if (r === last) moved++;
        await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ ungraded: r === last ? "date moved or no close around it" : "superseded by a later row before the event" })}::jsonb where id = ${r.id}`;
      }
    }
  }
  return `grade catalysts5 forward: ${graded} events graded, ${moved} not gradable`;
}

export type ForwardTally = { rows: number; events: number; graded: number; big: number; byKind: Record<string, { graded: number; big: number }>; firstDay: string | null };
export async function forwardTally(sql: Sql): Promise<ForwardTally> {
  const rows = await sql<{ subject: string; slot: string; outcome: unknown; graded: boolean }>`select subject, slot, outcome, graded_at is not null as graded from estimates where kind = ${FORWARD_KIND}`.catch(() => []);
  const t: ForwardTally = { rows: rows.length, events: 0, graded: 0, big: 0, byKind: {}, firstDay: null };
  const ev = new Set<string>();
  for (const r of rows) {
    const [d, date, kind] = r.slot.split(":");
    ev.add(`${r.subject}|${date}|${kind}`);
    if (!t.firstDay || d < t.firstDay) t.firstDay = d;
    const o = asJson<{ move?: number; big?: boolean }>(r.outcome);
    if (!r.graded || o?.move == null) continue;
    t.graded++;
    // algo22: 25% as the entry and the history figure beside it count it (0.25), not the row's own 0.223.
    const big = o.move >= 0.25;
    if (big) t.big++;
    const k = (t.byKind[kind] ??= { graded: 0, big: 0 });
    k.graded++;
    if (big) k.big++;
  }
  t.events = ev.size;
  return t;
}
