// "What the filings say": one company's panel, and the filing flags for list rows (filings, 2026-12-14). Store reads
// only; never asks an outside host. Facts in plain words: how much the latest 10-K and 10-Q changed from the same paper a
// year earlier against the typical company, the sentences that changed with a link to the filing, the registered flags
// (going-concern doubt, material weakness, restatement notice, late filing, auditor resignation), the latest results
// release's guidance, and a few measures from the filed figures. Every reading carries its register entry's verdict;
// until a test passes it is "untested" and is never worded as a lean.
import { VERSION } from "./define.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type Verdicts = Record<string, string>;
export const READING_TESTS = {
  similarity: "2026-12-14-filings-a1-lazy-prices-daily",
  similarityLong: "2026-12-14-filings-a2-lazy-prices-long",
  flags: "2026-12-14-filings-b1-event-flags",
  guidance: "2026-12-14-filings-b2-guidance",
  measures: "2026-12-14-filings-c1-fundamental-sorts",
  forward: "2026-12-14-filings-d1-forward",
} as const;

export const ARM_WORDS: Record<string, string> = {
  GC_NEW: "Going-concern doubt (new)",
  MW_NEW: "Material weakness in controls (new)",
  RESTATE: "Earlier results no longer to be relied on (restatement notice)",
  LATE: "Late-filing notice",
  AUD_RESIGN: "Auditor resigned",
};
export const SECTION_WORDS: Record<string, string> = { "1A": "Risk factors", "3": "Legal proceedings", "7": "Management's discussion", "9A": "Controls", Q2: "Management's discussion", QII1: "Legal proceedings", QII1A: "Risk factors", PR: "Results release" };

export type PaperView = {
  form: string; filed: string; accession: string; url: string | null;
  simDoc: number | null; simRf: number | null; typicalDoc: number | null; typicalN: number;
  changes: Array<{ section: string; label: string; shareNew: number | null; added: string[]; removed: string[] }>;
};
export type FilingsView = {
  symbol: string;
  status: "ok" | "unread" | "none";
  note: string | null;
  /** earn2: the company's newest papers of the last 90 days, whatever has been read of them, newest first. */
  newest: Array<{ accession: string; what: string; form: string; filed: string; acceptedAt: string | null; url: string | null; waiting: boolean }>;
  papers: PaperView[];
  events: Array<{ arm: string; label: string; filed: string; url: string | null; quote: string | null }>;
  /** The release's own sentence only. The stored label (raised, cut, kept) is not sent: "cut" was right 24 times in 109 (register 2026-12-30-earn6-document-words). */
  guidance: { filed: string; url: string | null; sentence: string | null } | null;
  measures: { asOf: string | null; share_chg_12m: number | null; accruals: number | null; gross_prof: number | null; asset_growth: number | null; fscore: number | null; runway_months: number | null; interest_cover: number | null; debt_assets: number | null };
  verdicts: Verdicts;
};

const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * earn11 (register 2026-12-31-earn11-signs-of-trouble): the stored sentence behind "Material weakness" said so 8 times in 102; most are
 * the auditor's standing words. While the switch is on, that label and the one on doubt stand only where the sentence states it.
 * Display only: no stored event, running record or judge changes.
 */
async function stands(sql: Sql): Promise<(e: { arm: string; quote: string | null }) => boolean> {
  const { readSwitch } = await import("../history/switches.ts");
  // earn12: the finders that passed (ws3 for doubt, ws4 for weak controls; research/earn/round12.md), behind their own switch.
  if (await readSwitch(sql, "company-signs-said")) {
    const [{ statesDoubt }, { statesWeakness }] = await Promise.all([import("../trends/sign-words3.ts"), import("../trends/sign-words4.ts")]);
    return (e) => (e.arm === "MW_NEW" ? statesWeakness(e.quote) : e.arm === "GC_NEW" ? statesDoubt(e.quote) : true);
  }
  if (!(await readSwitch(sql, "filing-label-strict"))) return () => true;
  const { states } = await import("../trends/sign-words.ts");
  return (e) => (e.arm === "MW_NEW" ? states("weak", e.quote) : e.arm === "GC_NEW" ? states("doubt", e.quote) : true);
}

async function urlOf(cik: string, accession: string): Promise<string | null> {
  const { filingPageUrl } = await import("../smalldeals/edgar.ts");
  return filingPageUrl(cik, accession);
}

/** The register's verdict word for each reading (from the test ledger; "not yet run" until a results file says more). */
export async function readingVerdicts(): Promise<Verdicts> {
  const out: Verdicts = {};
  try {
    const { LEDGER } = await import("../test-ledger.ts");
    for (const [k, id] of Object.entries(READING_TESTS)) {
      const src = LEDGER[id];
      out[k] = src ? (await src.read([])).verdict : "not yet run";
    }
  } catch {
    for (const k of Object.keys(READING_TESTS)) out[k] = "not yet run";
  }
  return out;
}

export async function filingsView(sql: Sql, symbol: string, now = Date.now()): Promise<FilingsView> {
  const sym = symbol.toUpperCase();
  const base: FilingsView = { symbol: sym, status: "unread", note: null, newest: [], papers: [], events: [], guidance: null, measures: { asOf: null, share_chg_12m: null, accruals: null, gross_prof: null, asset_growth: null, fscore: null, runway_months: null, interest_cover: null, debt_assets: null }, verdicts: await readingVerdicts() };
  const [co] = await sql<{ cik: string; pass1_done: boolean }>`select cik, pass1_done from filing_companies where upper(symbol) = ${sym} limit 1`;
  if (!co) return { ...base, note: "This company's filings have not been read yet." };
  const { trueAcceptedSql } = await import("./clock.ts");
  const { FORMS, whatWords } = await import("./search.ts");
  const newRows = await sql.query<{ accession: string; form: string; items: string; filed: unknown; at: unknown; status: string | null }>(
    `select f.accession, f.form, f.items, f.filed, ${trueAcceptedSql("f")} as at, q.status from sec_filings f left join filing_queue q on q.accession = f.accession
     where f.cik = $1 and f.form = any($2::text[]) and f.filed > ($3::date - 90) order by f.filed desc, f.accepted_at desc nulls last, f.accession desc limit 4`,
    [co.cik, [...FORMS.all], new Date(now).toISOString().slice(0, 10)],
  );
  const newest = await Promise.all(newRows.map(async (r) => ({ accession: r.accession, what: whatWords(r.form, r.items), form: r.form, filed: day(r.filed), acceptedAt: r.at == null ? null : new Date(r.at as string).toISOString(), url: await urlOf(co.cik, r.accession), waiting: r.status === "due" || r.status === "served" })));
  const latest = await sql<{ accession: string; form: string; filed: unknown; f: unknown }>`
    select distinct on (case when q.form like '10-Q%' then 'Q' else 'K' end) q.accession, q.form, q.filed, f.f
    from filing_queue q join filing_features f on f.accession = q.accession and f.version = ${VERSION}
    where q.cik = ${co.cik} and q.kind = 'periodic' and f.f ? 'words_doc'
    order by case when q.form like '10-Q%' then 'Q' else 'K' end, q.filed desc`;
  const papers: PaperView[] = [];
  for (const p of latest.sort((a, b) => (day(a.filed) < day(b.filed) ? 1 : -1))) {
    const f = asJson<Record<string, unknown>>(p.f);
    const isQ = p.form.startsWith("10-Q");
    // The typical company: the median similarity of the same form filed in the 365 days before this one.
    const [typ] = await sql<{ med: number | null; n: number }>`
      select percentile_cont(0.5) within group (order by (f.f->>'sim_doc_yoy')::float8) as med, count(*)::int as n
      from filing_features f join filing_queue q on q.accession = f.accession
      where f.version = ${VERSION} and f.f ? 'sim_doc_yoy' and q.kind = 'periodic' and (q.form like '10-Q%') = ${isQ}
        and q.filed > (${day(p.filed)}::date - 365) and q.filed <= ${day(p.filed)}::date`;
    const ch = await sql<{ section: string; share_new: number | null; added: unknown; removed: unknown }>`select section, share_new, added, removed from filing_changes where accession = ${p.accession} order by section`;
    papers.push({
      form: p.form, filed: day(p.filed), accession: p.accession, url: await urlOf(co.cik, p.accession),
      simDoc: num(f.sim_doc_yoy), simRf: num(f.sim_rf_yoy), typicalDoc: num(typ?.med), typicalN: Number(typ?.n ?? 0),
      changes: ch.map((c) => ({ section: c.section, label: SECTION_WORDS[c.section] ?? c.section, shareNew: num(c.share_new), added: asJson<string[]>(c.added), removed: asJson<string[]>(c.removed) })),
    });
  }
  const evs = await sql<{ accession: string; arm: string; quote: string | null; filed: unknown }>`
    select e.accession, e.arm, e.quote, q.filed from filing_events e join filing_queue q on q.accession = e.accession
    where e.cik = ${co.cik} and q.filed > (now() - interval '3 years')::date order by q.filed desc limit 12`;
  const keep = await stands(sql), events = await Promise.all(evs.filter(keep).map(async (e) => ({ arm: e.arm, label: ARM_WORDS[e.arm] ?? e.arm, filed: day(e.filed), url: await urlOf(co.cik, e.accession), quote: e.quote })));
  const [pr] = await sql<{ accession: string; filed: unknown }>`
    select q.accession, q.filed from filing_queue q join filing_features f on f.accession = q.accession and f.version = ${VERSION}
    where q.cik = ${co.cik} and q.kind = 'pr' order by q.filed desc limit 1`;
  let guidance: FilingsView["guidance"] = null;
  if (pr) {
    const [s] = await sql<{ added: unknown }>`select added from filing_changes where accession = ${pr.accession} and section = 'PR'`;
    guidance = { filed: day(pr.filed), url: await urlOf(co.cik, pr.accession), sentence: s ? (asJson<string[]>(s.added)[0] ?? null) : null };
  }
  const [m] = await sql<{ f: unknown; filed: unknown }>`
    select f.f, q.filed from filing_features f join filing_queue q on q.accession = f.accession
    where f.cik = ${co.cik} and f.version = ${VERSION} and f.f ? 'xbrl_end' order by q.filed desc limit 1`;
  const mf = m ? asJson<Record<string, unknown>>(m.f) : {};
  const measures = { asOf: m ? day(m.filed) : null, share_chg_12m: num(mf.share_chg_12m), accruals: num(mf.accruals), gross_prof: num(mf.gross_prof), asset_growth: num(mf.asset_growth), fscore: num(mf.fscore), runway_months: num(mf.runway_months), interest_cover: num(mf.interest_cover), debt_assets: num(mf.debt_assets) };
  const any = papers.length || events.length || guidance || measures.asOf;
  return { ...base, status: any ? "ok" : co.pass1_done ? "none" : "unread", note: any ? null : co.pass1_done ? "No 10-K, 10-Q or results release on file from 2018 on." : "This company's filings are being read.", newest, papers, events, guidance, measures };
}

/** Active flags per symbol for list rows: a registered B1 event filed in the last 365 days. */
export async function filingFlags(sql: Sql, symbols: readonly string[]): Promise<Record<string, Array<{ arm: string; label: string; filed: string }>>> {
  const syms = [...new Set(symbols.map((s) => s.toUpperCase()))].slice(0, 500);
  if (!syms.length) return {};
  const keep = await stands(sql);
  const rows = await sql<{ symbol: string; arm: string; filed: unknown; quote: string | null }>`
    select upper(c.symbol) as symbol, e.arm, q.filed, e.quote from filing_events e
    join filing_companies c on c.cik = e.cik join filing_queue q on q.accession = e.accession
    where upper(c.symbol) = any(${syms}::text[]) and q.filed > (now() - interval '365 days')::date order by q.filed desc`;
  const out: Record<string, Array<{ arm: string; label: string; filed: string }>> = {};
  for (const r of rows.filter(keep)) (out[r.symbol] ??= []).push({ arm: r.arm, label: ARM_WORDS[r.arm] ?? r.arm, filed: day(r.filed) });
  return out;
}
