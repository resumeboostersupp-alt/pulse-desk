// Small-company deals: what the JSON route reads (smalldeals stage B). Store only.
import { BAND_WORDS } from "./band.ts";
import { SAMPLE_KEY, SAMPLE_PLAN_KEY, STATE_KEY, type SampleDoc } from "./reader.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

async function kvValue<T>(sql: Sql, key: string): Promise<{ value: T | null; at: string | null }> {
  const [row] = await sql<{ value: unknown; at: string | null }>`select value, at::text as at from kv where key = ${key}`;
  const v = row?.value;
  return { value: (typeof v === "string" ? JSON.parse(v) : v ?? null) as T | null, at: row?.at ?? null };
}

export type Counts = {
  at: string | null;
  band: string;
  switches: Array<{ name: string; on: boolean; words: string }>;
  byClass: Record<string, number>;
  byMonth: Array<{ month: string; cls: string; confidence: string; n: number }>;
  queued: number;
  nextDay: string | null;
  /** What the reader has done so far (smalldeals-2): shown on the tab whether or not deals are stored. */
  status: import("./deals-view.ts").DealsStatus;
};

export async function loadCounts(sql: Sql): Promise<Counts> {
  const { switchLines } = await import("../history/switches.ts");
  const switches = (await switchLines(sql)).filter((s) => /^Small-company/.test(s.name));
  const byMonth = await sql<{ month: string; cls: string; confidence: string; n: number }>`
    select to_char(filed, 'YYYY-MM') as month, cls, confidence, count(*)::int as n from small_deals group by 1, 2, 3 order by 1 desc, 2, 3`;
  const byClass: Record<string, number> = {};
  for (const r of byMonth) byClass[r.cls] = (byClass[r.cls] ?? 0) + r.n;
  const state = await kvValue<import("./reader.server.ts").State>(sql, STATE_KEY);
  const [last] = await sql<{ at: string | null }>`select max(first_seen)::text as at from small_deals`;
  const status = await loadStatus(sql, switches, byClass, state.value);
  return { at: last?.at ?? state.at, band: BAND_WORDS, switches, byClass, byMonth, queued: state.value?.queue?.length ?? 0, nextDay: state.value?.next ?? null, status };
}

async function loadStatus(sql: Sql, switches: Counts["switches"], byClass: Record<string, number>, st: import("./reader.server.ts").State | null, now = Date.now()): Promise<import("./deals-view.ts").DealsStatus> {
  const { BACKFILL_DAYS, bandByCik } = await import("./reader.server.ts");
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  const paused = await secPausedAt(sql, now).catch(() => null);
  const band = await bandByCik(sql).catch(() => ({ byCik: new Map<string, unknown>() }));
  const ciks = [...band.byCik.keys()];
  const [lists] = ciks.length ? await sql<{ n: number }>`select count(distinct cik)::int as n from sec_filings where cik in (select jsonb_array_elements_text(${JSON.stringify(ciks)}::jsonb))` : [{ n: 0 }];
  const listed = new Set([...(st?.listed ?? [])]);
  const [checks] = await sql<{ n: number; oldest: string | null }>`select count(*)::int as n, min(filed)::text as oldest from small_deal_checks`;
  const [deals] = await sql<{ oldest: string | null }>`select min(filed)::text as oldest from small_deals`;
  const oldest = [checks?.oldest, deals?.oldest].filter((x): x is string => !!x).sort()[0] ?? null;
  const on = (name: RegExp) => switches.some((s) => name.test(s.name) && s.on);
  return {
    mainOn: on(/^Small-company deals$/),
    sampleOn: on(/labelling sample/),
    pausedAt: paused != null ? new Date(paused).toISOString() : null,
    pauseLifts: paused != null ? new Date(paused + 86_400_000).toISOString() : null,
    firstRunAt: st?.firstRunAt ?? null,
    lastRunAt: st?.lastRunAt ?? null,
    lastNote: st?.lastNote ?? null,
    stored: Object.values(byClass).reduce((a, b) => a + b, 0),
    checked: checks?.n ?? 0,
    listsRead: Math.max(Number(lists?.n ?? 0), Math.min(ciks.length, listed.size)),
    band: ciks.length,
    oldest,
    since: new Date(now - BACKFILL_DAYS * 86_400_000).toISOString().slice(0, 10),
    queued: st?.queue?.length ?? 0,
  };
}

export type Sample = { at: string | null; planned: number; stored: number; items: SampleDoc[]; note: string };

export async function loadSample(sql: Sql): Promise<Sample> {
  const plan = await kvValue<{ rows: unknown[] }>(sql, SAMPLE_PLAN_KEY);
  const kept = await kvValue<{ items: SampleDoc[] }>(sql, SAMPLE_KEY);
  const items = kept.value?.items ?? [];
  return {
    at: kept.at,
    planned: plan.value?.rows?.length ?? 0,
    stored: items.length,
    items,
    note: "Public SEC text kept for hand labelling; labels are written before any classifier rule is scored on it. Split: accession ending in an even digit = dev, odd = held out.",
  };
}

// ---------------------------------------------------------------- the tab and the company block (stage C)

/** Rows the tab loads at most (newest first); the counts above say how many are stored in all. */
export const DEALS_LIMIT = 600;

export type DealsLoad = {
  counts: Counts;
  rows: import("./deals-view.ts").DealRow[];
  stored: number;
  limit: number;
  precision: import("./labels.ts").ClassPrecision[];
  labelled: number;
  /** The registered forward test (smalldeals-4): counts only until judged; null when its table is not there yet. */
  forward: import("./forward.server.ts").ForwardLoad | null;
};

/** Precision per class from the hand labels, and every row of a class that has not earned "firm" shown as "possible". */
async function earned(sql: Sql): Promise<{ precision: import("./labels.ts").ClassPrecision[]; labelled: number; firmOk: (cls: string) => boolean }> {
  const { LABELS, precisionOf } = await import("./labels.ts");
  const accs = LABELS.map((l) => l.accession);
  const rows = accs.length ? await sql<{ accession: string; cls: string }>`select accession, cls from small_deals where accession in (select jsonb_array_elements_text(${JSON.stringify(accs)}::jsonb))` : [];
  const precision = precisionOf(LABELS, new Map(rows.map((r) => [r.accession, r.cls as import("./classify.ts").DealClass])));
  const ok = new Set(precision.filter((p) => p.earned).map((p) => p.cls as string));
  return { precision, labelled: rows.length, firmOk: (cls) => ok.has(cls) };
}


/** The tab's read: the counts and switches, and the newest stored deals. Store only: no host is asked. */
export async function loadDeals(sql: Sql, limit = DEALS_LIMIT): Promise<DealsLoad> {
  const { rowFromDb } = await import("./deals-view.ts");
  const counts = await loadCounts(sql);
  const raw = await sql<Record<string, unknown>>`
    select accession, symbol, cik, form, filed::text as filed, items, cls, confidence, reasons, counterparty, terms, numbers, docs,
      prior_close, prior_close_day::text as prior_close_day, sector, benchmark, first_seen::text as first_seen
    from small_deals order by filed desc, accession limit ${limit}`;
  const stored = Object.values(counts.byClass).reduce((a, b) => a + b, 0);
  const e = await earned(sql);
  const rows = raw.map(rowFromDb).filter((r): r is NonNullable<typeof r> => r != null).map((r) => (r.confidence === "firm" && !e.firmOk(r.cls) ? { ...r, confidence: "possible" as const } : r));
  const forward = await (await import("./forward.server.ts")).loadForward(sql).catch(() => null);
  return { counts, rows, stored, limit, precision: e.precision, labelled: e.labelled, forward };
}

/** One company's stored deals, newest first, for its market page. */
export async function loadDealsFor(sql: Sql, symbol: string, limit = 40): Promise<import("./deals-view.ts").DealRow[]> {
  const { rowFromDb } = await import("./deals-view.ts");
  const raw = await sql<Record<string, unknown>>`
    select accession, symbol, cik, form, filed::text as filed, items, cls, confidence, reasons, counterparty, terms, numbers, docs,
      prior_close, prior_close_day::text as prior_close_day, sector, benchmark, first_seen::text as first_seen
    from small_deals where symbol = ${symbol} order by filed desc, accession limit ${limit}`;
  const e = await earned(sql);
  return raw.map(rowFromDb).filter((r): r is NonNullable<typeof r> => r != null).map((r) => (r.confidence === "firm" && !e.firmOk(r.cls) ? { ...r, confidence: "possible" as const } : r));
}

/**
 * The company page's Deals block (smalldeals-4, backlog 12-14): the company's stored deals, and when it has none but is
 * priced in the band, why (reader off, SEC pause, list not reached, or N filings checked and none was a deal).
 */
export async function loadCompanyDeals(sql: Sql, symbol: string): Promise<{ rows: import("./deals-view.ts").DealRow[]; empty: string | null }> {
  const rows = await loadDealsFor(sql, symbol);
  if (rows.length) return { rows, empty: null };
  const { companyEmptyWhy } = await import("./deals-view.ts");
  const { inBand } = await import("./band.ts");
  const { WIDE_VIEW_KEY } = await import("../under10-wide.ts");
  const view = await kvValue<{ day: string; rows: Array<{ s: string; p: number | null }> }>(sql, WIDE_VIEW_KEY);
  const price = view.value?.rows?.find((r) => r.s === symbol)?.p ?? null;
  if (!inBand(price)) return { rows, empty: null };
  const { SEC_TICKERS_KEY, secSymbol, secPausedAt } = await import("../company-fundamentals.server.ts");
  const tickers = await kvValue<{ map?: Record<string, string> }>(sql, SEC_TICKERS_KEY);
  const sym = secSymbol(symbol);
  const cikRaw = sym ? tickers.value?.map?.[sym] : undefined;
  const cik = cikRaw ? String(Number(cikRaw)) : null;
  const [list] = cik ? await sql<{ n: number }>`select count(*)::int as n from sec_filings where cik = ${cik}` : [{ n: 0 }];
  const [checks] = cik ? await sql<{ n: number; oldest: string | null }>`select count(*)::int as n, min(filed)::text as oldest from small_deal_checks where cik = ${cik}` : [{ n: 0, oldest: null }];
  const { readSwitch } = await import("../history/switches.ts");
  const mainOn = await readSwitch(sql, "smalldeals").catch(() => false);
  const paused = await secPausedAt(sql, Date.now()).catch(() => null);
  const { BACKFILL_DAYS } = await import("./reader.server.ts");
  const empty = companyEmptyWhy({
    inBand: true,
    listRead: Number(list?.n ?? 0) > 0,
    checked: Number(checks?.n ?? 0),
    oldest: checks?.oldest ?? null,
    status: { mainOn, pauseLifts: paused != null ? new Date(paused + 86_400_000).toISOString() : null, since: new Date(Date.now() - BACKFILL_DAYS * 86_400_000).toISOString().slice(0, 10) },
  });
  return { rows, empty };
}
