// Small-company deals, keyword discovery: the job and the tab's reads (owneryes, owner 2026-12-14: "There must be deals
// use strategic investments and partnerships as example key words"). Pure parts in keywords.ts.
//
//   news     no outside request: the site's stored headlines (news_items) of the last 30 days, from allowed sources only,
//            scanned for the deal phrases and a band company; each hit stored as a news lead.
//   filings  the SEC's full-text search, through the site's one SEC helper (secRequest: the declared contact, nothing
//            asked without it), 300 ms apart, at most MAX_REQUESTS pages a call. It never runs while the site's SEC pause
//            holds (kv sec-refusal; never cleared here) and starts by itself on the first call after it lifts. A 403 or
//            429 writes the pause and stops. Hits whose filer is a band company are stored as filing leads; the deal
//            reader (reader.server.ts) reads the 8-K, 6-K and 13D ones next, newest first, and the classifier decides.
// sec.gov refuses the machine this was written on: everything here is tested with fakes only.
import { DEAL_PHRASES, EFTS_MAX_FROM, EFTS_PAGE, headlineName, joinBand, keywordQueryUrl, mergeLeads, newsMatch, newsSourceAllowed, nextQuery, type KeywordState, type Lead } from "./keywords.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const KEYWORD_STATE_KEY = "smalldeals-keywords-state";
/** Full-text search pages a call at most (the call's time budget usually stops it first). */
export const MAX_REQUESTS = 24;
const GAP_MS = 300;
const NEWS_DAYS = 30;
/** News rows the tab shows at most. */
export const AWAITING_LIMIT = 80;

type State = KeywordState & { lastRunAt?: string; lastNote?: string; asked?: number; hits?: number; refused?: { at: string; status: number } };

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

/** The band for matching: by CIK (the reader's join), every band symbol, and band names as headlines print them. */
async function bandForLeads(sql: Sql): Promise<{ byCik: Map<string, { symbol: string }>; symbols: Set<string>; names: Map<string, string>; note: string | null }> {
  const { bandByCik } = await import("./reader.server.ts");
  const { inBand } = await import("./band.ts");
  const { WIDE_VIEW_KEY } = await import("../under10-wide.ts");
  const b = await bandByCik(sql);
  const view = await kvGet<{ rows?: Array<{ s: string; n?: string; p: number | null }> }>(sql, WIDE_VIEW_KEY);
  const symbols = new Set<string>();
  const names = new Map<string, string>();
  for (const r of view?.rows ?? []) {
    if (!inBand(r.p)) continue;
    symbols.add(r.s);
    const n = r.n ? headlineName(r.n) : null;
    if (n && !names.has(n)) names.set(n, r.s);
  }
  return { byCik: b.byCik, symbols, names, note: b.note };
}

/** Stored headlines of the last 30 days from allowed sources that hold a deal phrase and name a band company. */
export async function scanNews(sql: Sql, now: number, band: Awaited<ReturnType<typeof bandForLeads>>): Promise<number> {
  if (!band.symbols.size) return 0;
  const { NEWS_SOURCES } = await import("../news-pipeline.ts");
  const { refusedHost } = await import("../ingest/refused-hosts.ts");
  const hostOf = new Map(NEWS_SOURCES.map((s) => [s.id, s.host] as const));
  const allowed = NEWS_SOURCES.filter((s) => newsSourceAllowed({ id: s.id, host: s.host }, now, (h) => refusedHost(h) != null)).map((s) => s.id);
  if (!allowed.length) return 0;
  const pats = DEAL_PHRASES.map((p) => `%${p}%`);
  const since = new Date(now - NEWS_DAYS * 86_400_000).toISOString();
  const rows = await sql<{ id: string; source: string; url: string; title: string; snippet: string; day: string; tickers: string[] }>`
    select n.id, n.source, n.url, n.title, n.snippet, coalesce(n.published, n.fetched)::date::text as day, n.tickers from news_items n
    where coalesce(n.published, n.fetched) >= ${since}::timestamptz
      and n.source in (select jsonb_array_elements_text(${JSON.stringify(allowed)}::jsonb))
      and exists (select 1 from jsonb_array_elements_text(${JSON.stringify(pats)}::jsonb) p where (n.title || ' ' || n.snippet) ilike p)
    order by coalesce(n.published, n.fetched) desc limit 3000`;
  let n = 0;
  for (const r of rows) {
    if (!hostOf.has(r.source)) continue;
    const m = newsMatch({ title: r.title, snippet: r.snippet ?? "", tickers: r.tickers ?? [] }, band);
    if (!m) continue;
    const got = await sql<{ id: string }>`
      insert into small_deal_leads (id, kind, symbol, day, phrase, url, title, source)
      values (${`n:${r.id}`}, 'news', ${m.symbol}, ${r.day}::date, ${m.phrase}, ${r.url}, ${r.title.slice(0, 300)}, ${r.source})
      on conflict (id) do nothing returning id`;
    n += got.length;
  }
  return n;
}

export type KeywordDeps = { fetchImpl?: typeof fetch; pace?: () => Promise<void>; until?: number; maxRequests?: number; /** The clock the time budget is read against (tests). */ clock?: () => number };
export type KeywordRun = { ok: boolean; note: string; summary: { newsAdded: number; asked: number; filingsAdded: number; refused: boolean; paused: boolean } };

/** One call: the news scan, then full-text search pages while the SEC pause is not on. */
export async function runKeywordJob(sql: Sql, now = Date.now(), deps: KeywordDeps = {}): Promise<KeywordRun> {
  const label = "deal keywords";
  const band = await bandForLeads(sql);
  const newsAdded = await scanNews(sql, now, band).catch(() => 0);
  const parts = [`${newsAdded} new news hit${newsAdded === 1 ? "" : "s"}`];
  const summary = { newsAdded, asked: 0, filingsAdded: 0, refused: false, paused: false };
  const done = async (note: string, ok = true): Promise<KeywordRun> => {
    const st = (await kvGet<State>(sql, KEYWORD_STATE_KEY)) ?? {};
    await kvSet(sql, KEYWORD_STATE_KEY, { ...st, lastRunAt: new Date(now).toISOString(), lastNote: note.slice(0, 400) });
    return { ok, note, summary };
  };
  const { secHeaders } = await import("../outside/sec-contact.ts");
  if (!secHeaders()) return done(`${label}: ${parts.join("; ")}; full-text search not asked (no SEC contact header set)`);
  const { noteSecRefusal, secPausedAt } = await import("../company-fundamentals.server.ts");
  const paused = await secPausedAt(sql, now);
  if (paused != null) {
    summary.paused = true;
    return done(`${label}: ${parts.join("; ")}; SEC reads are paused until ${new Date(paused + 86_400_000).toISOString().slice(0, 16)}Z after a refusal; the full-text search starts by itself on the first call after that`);
  }
  if (band.note && !band.byCik.size) return done(`${label}: ${parts.join("; ")}; full-text search not asked (${band.note})`);
  const { secRequest, SecRefused } = await import("../outside/sec-facts.ts");
  const { parseEfts } = await import("../outside/edgar-search.ts");
  const state = (await kvGet<State>(sql, KEYWORD_STATE_KEY)) ?? {};
  state.done ??= {};
  const today = new Date(now).toISOString().slice(0, 10);
  const pace = deps.pace ?? (() => new Promise<void>((r) => setTimeout(r, GAP_MS)));
  const until = deps.until ?? now + 40_000;
  const max = deps.maxRequests ?? MAX_REQUESTS;
  let stop = "";
  let on: string | null = null;
  try {
    const clock = deps.clock ?? Date.now;
    while (summary.asked < max && until - clock() > 6_000) {
      const q = nextQuery(state, now);
      if (!q) {
        stop = "; every phrase and month of the 12 is read for today";
        break;
      }
      if (summary.asked > 0) await pace();
      on = q.key;
      summary.asked++;
      const res = await secRequest(keywordQueryUrl(q), deps.fetchImpl ?? fetch, 15_000, "application/json");
      const parsed = res ? parseEfts(await res.json().catch(() => null)) : null;
      if (!parsed) {
        stop = `; a search page did not answer ("${q.phrase}", ${q.start}); asked again next call`;
        break;
      }
      for (const h of joinBand(parsed.filings, band)) {
        const form = h.form ?? null;
        const got = await sql<{ id: string }>`
          insert into small_deal_leads (id, kind, symbol, cik, accession, form, day, phrase, url, title, source, items, joined_by)
          values (${`f:${h.adsh}`}, 'filing', ${h.symbol}, ${String(Number(h.cik))}, ${h.adsh}, ${form}, ${h.date}::date, ${q.phrase}, ${h.url}, ${h.filer.slice(0, 200)}, 'sec-efts',
            ${h.items.length ? h.items.join(",") : null}, ${h.joinedBy})
          on conflict (id) do nothing returning id`;
        summary.filingsAdded += got.length;
      }
      const total = Math.min(parsed.documents, EFTS_MAX_FROM + EFTS_PAGE);
      if (q.from + EFTS_PAGE >= total) {
        state.done[q.key] = today;
        state.cursor = null;
      } else state.cursor = { key: q.key, from: q.from + EFTS_PAGE };
    }
  } catch (e) {
    if (e instanceof SecRefused) {
      await noteSecRefusal(sql, now, e.status);
      summary.refused = true;
      // audit32: this phrase and month waits for its next turn, or it would be asked first again after the pause.
      if (e.status === 403 && on) {
        state.done[on] = today;
        state.cursor = null;
      }
      state.refused = { at: new Date(now).toISOString(), status: e.status };
      stop = `; the SEC refused (${e.status}): every SEC reader paused for a day`;
    } else stop = `; stopped: ${e instanceof Error ? e.message.slice(0, 80) : "a read failed"}`;
  }
  state.asked = (state.asked ?? 0) + summary.asked;
  state.hits = (state.hits ?? 0) + summary.filingsAdded;
  parts.push(`${summary.asked} search page${summary.asked === 1 ? "" : "s"} asked, ${summary.filingsAdded} band filing${summary.filingsAdded === 1 ? "" : "s"} found`);
  const note = `${label}: ${parts.join("; ")}${stop}`;
  await kvSet(sql, KEYWORD_STATE_KEY, { ...state, lastRunAt: new Date(now).toISOString(), lastNote: note.slice(0, 400) });
  return { ok: true, note, summary };
}

/** Filing leads the deal reader reads next (8-K, 6-K, Schedule 13D), newest first, not yet read. */
export async function leadQueue(sql: Sql, limit: number): Promise<Array<{ cik: string; accession: string; form: string; filed: string; symbol: string; items?: string; foundBy: "keyword" }>> {
  const rows = await sql<{ cik: string; accession: string; form: string; filed: string; symbol: string; items: string | null }>`
    select l.cik, l.accession, l.form, l.day::text as filed, l.symbol, l.items from small_deal_leads l
    where l.kind = 'filing' and l.accession is not null and l.cik is not null and l.form ~ '^(8-K|6-K|SC 13D|SCHEDULE 13D)(/A)?$'
      and not exists (select 1 from small_deals d where d.accession = l.accession)
      and not exists (select 1 from small_deal_checks c where c.accession = l.accession)
    order by l.day desc, l.accession limit ${limit}`;
  return rows.map((r) => ({ cik: String(Number(r.cik)), accession: r.accession, form: r.form, filed: r.filed, symbol: r.symbol, ...(r.items ? { items: r.items } : {}), foundBy: "keyword" as const }));
}

export type LeadsView = {
  counts: { keywordHits: number; keywordCompanies: number; newsHits: number; filingsConfirmed: number; waitingForReader: number };
  /** News rows not yet backed by a filing of the same company, newest first. */
  awaiting: Lead[];
  replaced: number;
  /** Filing hits not read as deals yet (S-1 and 424B included: the reader does not read those), newest first. */
  filingHits: Lead[];
  phraseByAccession: Record<string, string>;
  lastNote: string | null;
  lastRunAt: string | null;
  /** Companies' own newsrooms (newsrooms.server.ts): sites known, newsrooms found, refused; null before migration 0142. */
  newsrooms: import("./newsrooms.server.ts").NewsroomCounts | null;
};

const asLead = (r: Record<string, unknown>): Lead => ({
  id: String(r.id), kind: r.kind === "news" ? "news" : "filing", symbol: String(r.symbol), day: String(r.day), phrase: String(r.phrase), url: String(r.url),
  title: (r.title as string | null) ?? null, source: String(r.source), accession: (r.accession as string | null) ?? null, form: (r.form as string | null) ?? null,
});

export async function loadLeads(sql: Sql): Promise<LeadsView> {
  const leads = (await sql<Record<string, unknown>>`
    select id, kind, symbol, day::text as day, phrase, url, title, source, accession, form from small_deal_leads order by day desc, id limit 5000`).map(asLead);
  const filings = leads.filter((l) => l.kind === "filing");
  const news = leads.filter((l) => l.kind === "news");
  const accs = filings.map((l) => l.accession).filter((x): x is string => !!x);
  const deals = await sql<{ accession: string; symbol: string; day: string }>`select accession, symbol, filed::text as day from small_deals where accession in (select jsonb_array_elements_text(${JSON.stringify(accs)}::jsonb)) or found_by = 'keyword'`;
  const checked = new Set((await sql<{ accession: string }>`select accession from small_deal_checks where accession in (select jsonb_array_elements_text(${JSON.stringify(accs)}::jsonb))`).map((r) => r.accession));
  const dealAcc = new Set(deals.map((d) => d.accession));
  // Every stored deal of a band company can back a news row, whichever way the reader found it.
  const newsSyms = [...new Set(news.map((l) => l.symbol))];
  const allDeals = newsSyms.length ? await sql<{ symbol: string; day: string }>`select symbol, filed::text as day from small_deals where symbol in (select jsonb_array_elements_text(${JSON.stringify(newsSyms)}::jsonb))` : [];
  const merged = mergeLeads(news, [...allDeals, ...filings.map((f) => ({ symbol: f.symbol, day: f.day }))]);
  const phraseByAccession: Record<string, string> = {};
  for (const f of filings) if (f.accession && !phraseByAccession[f.accession]) phraseByAccession[f.accession] = f.phrase;
  const st = await kvGet<State>(sql, KEYWORD_STATE_KEY);
  return {
    counts: {
      keywordHits: filings.length,
      keywordCompanies: new Set(filings.map((f) => f.symbol)).size,
      newsHits: news.length,
      filingsConfirmed: dealAcc.size,
      waitingForReader: filings.filter((f) => f.accession && !dealAcc.has(f.accession) && !checked.has(f.accession)).length,
    },
    awaiting: merged.awaiting.slice(0, AWAITING_LIMIT),
    replaced: merged.replaced,
    filingHits: filings.filter((f) => f.accession && !dealAcc.has(f.accession) && !checked.has(f.accession)).slice(0, AWAITING_LIMIT),
    phraseByAccession,
    lastNote: st?.lastNote ?? null,
    lastRunAt: st?.lastRunAt ?? null,
    newsrooms: await (await import("./newsrooms.server.ts")).newsroomCounts(sql).catch(() => null),
  };
}
