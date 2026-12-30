// The filings search's reads (earn1). The store only: no outside host is asked. With words it reads the kept sentences
// (filing_changes, filing_events); without, the list of filings (sec_filings). Newest first, a page of rows.
import { acceptedAt, trueAcceptedSql } from "./clock.ts";
import { FORMS, FROM_WORDS, sqlPattern, terms, whatWords, type SearchAnswer, type SearchCoverage, type SearchInput, type SearchRow } from "./search.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export const ROWS = 40;
const COMPANIES = 25;
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
const list = (v: unknown): string[] => { const x = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(x) ? x.map(String) : []; };

/** The companies a ticker or a part of a name stands for. A ticker met exactly is the only answer. */
async function companies(sql: Sql, text: string): Promise<string[]> {
  const up = text.toUpperCase(), forms = [...new Set([up, up.replace(/\./g, "-"), up.replace(/-/g, ".")])];
  const exact = await sql<{ cik: string }>`
    select distinct ltrim(s.cik, '0') as cik from security_ids i join securities s on s.security_id = i.security_id
    where i.scheme = 'ticker' and i.valid_to is null and i.value = any(${forms}::text[]) and s.active and s.kind in ('s', 'a') and coalesce(ltrim(s.cik, '0'), '') <> ''`;
  if (exact.length) return exact.map((r) => r.cik);
  if (text.length < 3) return [];
  const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const named = await sql<{ cik: string }>`
    select ltrim(cik, '0') as cik from securities where active and kind in ('s', 'a') and coalesce(ltrim(cik, '0'), '') <> '' and name ilike ${like}
    group by 1 order by min(length(name)) limit ${COMPANIES}`;
  return named.map((r) => r.cik);
}

type Found = { accession: string; cik: string; form: string; items: string; filed: unknown; accepted_at: unknown };

export async function searchFilings(sql: Sql, input: SearchInput, now = Date.now()): Promise<SearchAnswer> {
  const ts = terms(input.words), forms = [...FORMS[input.kind]];
  const none = (note: string): SearchAnswer => ({ rows: [], more: false, note, terms: ts, coverage: null });
  if (input.words && !ts.length) return none("Type a word of two letters or more.");
  const ciks = input.company ? await companies(sql, input.company) : null;
  if (ciks && !ciks.length) return none(`No listed company here goes by "${input.company}". Try its ticker.`);
  const from = new Date(now - input.days * 86_400_000).toISOString().slice(0, 10);
  // 2.02 is the SEC's item for results: the one thing that splits the 8-Ks between "results" and "news".
  const where = `f.filed >= $1::date and f.form = any($2::text[]) and ($3::text[] is null or f.cik = any($3::text[]))${input.kind === "results" ? " and f.items ~ '(^|[, ])2\\.02'" : input.kind === "news" ? " and f.items !~ '(^|[, ])2\\.02'" : ""}`;
  const newest = `order by f.filed desc, f.accepted_at desc nulls last, f.accession desc`, at = `${trueAcceptedSql("f")} as accepted_at`;
  // With words: the filings of the days asked are put in order first (offset 0 keeps that step whole), then each one's kept
  // sentences are looked at until the page is full, so a year of filings is not searched to show the newest forty.
  const found = ts.length
    ? await sql.query<Found>(
        `select f.accession, f.cik, f.form, f.items, f.filed, ${at} from (select f.* from filing_queue f where ${where} ${newest} offset 0) f
         where exists (select 1 from filing_changes c, jsonb_array_elements_text(c.added) s where c.accession = f.accession and s ~* all($4::text[]))
            or exists (select 1 from filing_events e where e.accession = f.accession and e.quote ~* all($4::text[]))
         ${newest} limit ${ROWS + 1}`,
        [from, forms, ciks, ts.map(sqlPattern)],
      )
    : await sql.query<Found>(`select f.accession, f.cik, f.form, f.items, f.filed, ${at} from sec_filings f where ${where} ${newest} limit ${ROWS + 1}`, [from, forms, ciks]);
  const rows = found.slice(0, ROWS), accs = rows.map((r) => r.accession), of = [...new Set(rows.map((r) => r.cik))];
  const [names, changes, events, queue] = await Promise.all([
    sql<{ cik: string; name: string; symbol: string | null }>`
      select distinct on (ltrim(s.cik, '0')) ltrim(s.cik, '0') as cik, s.name, coalesce(c.symbol, i.value) as symbol
      from securities s left join security_ids i on i.security_id = s.security_id and i.scheme = 'ticker' and i.valid_to is null left join filing_companies c on c.cik = ltrim(s.cik, '0')
      where ltrim(s.cik, '0') = any(${of}::text[]) and s.active and s.kind in ('s', 'a') order by ltrim(s.cik, '0'), (i.value is distinct from c.symbol), i.value`,
    sql<{ accession: string; section: string; added: unknown }>`select accession, section, added from filing_changes where accession = any(${accs}::text[]) order by accession, section`,
    sql<{ accession: string; quote: string | null }>`select accession, quote from filing_events where accession = any(${accs}::text[]) and quote is not null order by accession, arm`,
    sql<{ accession: string; status: string }>`select accession, status from filing_queue where accession = any(${accs}::text[])`,
  ]);
  const nameOf = new Map(names.map((n) => [n.cik, n])), statusOf = new Map(queue.map((q) => [q.accession, q.status]));
  const hit = ts.map((t) => new RegExp(sqlPattern(t).replace(/^\\m/, "(?:^|[^a-z0-9])").replace(/\\M$/, "(?![a-z0-9])"), "i"));
  const { filingPageUrl } = await import("../smalldeals/edgar.ts");
  return {
    rows: rows.map((r): SearchRow => {
      const kept = [
        ...events.filter((e) => e.accession === r.accession).map((e) => ({ from: FROM_WORDS.WARN, text: String(e.quote) })),
        ...changes.filter((c) => c.accession === r.accession).flatMap((c) => list(c.added).map((text) => ({ from: FROM_WORDS[c.section] ?? "Kept from the paper", text }))),
      ].filter((s) => hit.every((h) => h.test(s.text)));
      const n = nameOf.get(r.cik), st = statusOf.get(r.accession);
      return {
        cik: r.cik, symbol: n?.symbol ?? null, name: n?.name || `Company ${r.cik}`, form: r.form, what: whatWords(r.form, r.items), filed: day(r.filed), acceptedAt: iso(r.accepted_at), url: filingPageUrl(r.cik, r.accession),
        read: st === "done" ? "yes" : st === "due" || st === "served" ? "waiting" : "not read here", sentences: kept.slice(0, ts.length ? 3 : 1),
      };
    }),
    more: found.length > ROWS, note: null, terms: ts, coverage: await coverage(sql, now),
  };
}

let kept: { at: number; v: SearchCoverage } | null = null;
/** How much there is to search, read at most every ten minutes. */
export async function coverage(sql: Sql, now = Date.now()): Promise<SearchCoverage | null> {
  if (kept && now - kept.at < 600_000 && now >= kept.at) return kept.v;
  const { keptLateness } = await import("./new.server.ts");
  const { LIMITS } = await import("./new.ts");
  const l = await keptLateness(sql, now).catch(() => null);
  const late = l?.on && l.listed.n >= LIMITS.least && l.listed.median != null && l.listed.worst != null ? { n: l.listed.n, median: l.listed.median, worst: l.listed.worst } : null;
  const [r] = await sql<{ companies: number; read: number; sentences: number; newest: unknown; oldest: unknown }>`
    select (select count(*) from filing_companies)::int as companies, (select count(*) from filing_companies where pass1_done)::int as read,
      (select count(distinct accession) from filing_changes where added <> '[]'::jsonb)::int as sentences,
      (select accepted_raw from sec_filings where form = '8-K' and filed >= (now() - interval '20 days')::date and accepted_raw is not null order by accepted_raw desc limit 1) as newest, (select min(lists1_at) from filing_companies where facts_status = 'ok') as oldest`;
  if (!r) return null;
  const v = { companies: Number(r.companies), companiesRead: Number(r.read), withSentences: Number(r.sentences), newestAccepted: acceptedAt(r.newest), oldestListRead: iso(r.oldest), late };
  kept = { at: now, v };
  return v;
}
/** For the tests. */
export const forgetCoverage = () => { kept = null; };
