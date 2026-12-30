// IPOs and lock-ups from the SEC (catalysts6; migration 0150; pure parts in calendar6.ts).
//
//   "catalysts6 ipos"  the collector step (stocks lane). Each pass, inside its deadline:
//     1. the SEC's daily form index, one day a request, from 190 days back (once) up to the newest published day,
//        at most DAYS_PER_RUN a pass; only the days the quarter's listing (index.json) names are asked, because EDGAR
//        answers a missing file with 403, the same status as a refusal. Rows under 424B4, EFFECT, S-1, F-1 (and their
//        amendments) for EVERY filer are kept in ipo_filings; each 424B4 or EFFECT filer gets an ipo_companies row.
//     2. each unchecked filer's own filing list (data.sec.gov submissions, one request a company, at most
//        CHECKS_PER_RUN a pass): IPO or later offering (classifyIpo), and the ticker the SEC lists for it.
//   Every request goes through the site's one SEC helper (secRequest: declared contact; nothing asked without it),
//   250 ms apart. A 403 or 429 writes the shared SEC pause (noteSecRefusal) and the step stops; while any SEC reader's
//   pause stands (secPausedAt) nothing is asked. No other host, never api.nasdaq.com or nasdaq.com.
//   The page reads only the two tables (loadIpoCompanies).
import type { Sql } from "../db.ts";
import { addDays, isSession, newYorkNow } from "../nyse-calendar.ts";
import { ipoIndexRows, type IpoCompany, classifyIpo } from "./calendar6.ts";

export const STATE_KEY = "catalysts6-ipos";
export const BACK_DAYS = 190;
export const DAYS_PER_RUN = 6;
export const CHECKS_PER_RUN = 12;
const RECHECK_MS = 7 * 86_400_000;

type State = { refusedDay?: string; next?: string; firstRunAt?: string; lastRunAt?: string; noIndex?: string[]; note?: string; through?: string };
export type IposDeps = {
  now?: number;
  /** One SEC text answer (index or listing), null when not 200; throws SecRefused on 403/429. */
  text?: (url: string, accept?: string) => Promise<string | null>;
  submissions?: (cik10: string) => Promise<unknown | null>;
  pace?: () => Promise<void>;
  /** Tests: skip the contact-header check. */
  contact?: boolean;
};

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? asJson<T>(r.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

async function defaultText(url: string, accept = "text/plain,application/json"): Promise<string | null> {
  const { secRequest } = await import("../outside/sec-facts.ts");
  const res = await secRequest(url, fetch, 20_000, accept);
  return res ? (await res.text()).slice(0, 8_000_000) : null;
}

/** The collector step. */
export async function runIpos(sql: Sql, until: number, deps: IposDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const label = "catalysts6 ipos";
  const { secPausedAt, noteSecRefusal } = await import("../company-fundamentals.server.ts");
  if ((await secPausedAt(sql, now)) != null) return `${label}: the SEC paused reads after a refusal; nothing asked`;
  if (!(deps.contact ?? (await import("../outside/sec-contact.ts")).secHeaders() != null)) return `${label}: not asked (no SEC contact header set)`;
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const edgar = await import("../smalldeals/edgar.ts");
  const { newestIndexDay } = await import("../smalldeals/reader.server.ts");
  const text = deps.text ?? defaultText;
  const submissions = deps.submissions ?? (async (cik10: string) => (await import("../outside/sec-form4.ts")).fetchSubmissions(cik10));
  const pace = deps.pace ?? (await import("../outside/sec-form4.ts")).makePacer(250);
  const state = (await kvGet<State>(sql, STATE_KEY)) ?? {};
  state.firstRunAt ??= new Date(now).toISOString();
  state.lastRunAt = new Date(now).toISOString();
  const newest = newestIndexDay(now, isSession, newYorkNow);
  let next = state.next ?? addDays(newest, -BACK_DAYS);
  while (!isSession(next) && next < newest) next = addDays(next, 1);
  const notes: string[] = [];
  let days = 0, kept = 0, checks = 0, ipos = 0;
  let stop = "";
  // audit32: what a 403 sets aside, or the same first day or company would stop every SEC reader again each day.
  let setAside: (() => Promise<string>) | null = null;
  try {
    const listings = new Map<string, Set<string> | null>();
    while (next <= newest && days < DAYS_PER_RUN && until - Date.now() > 8_000) {
      const listUrl = edgar.dailyListingUrl(next);
      if (!listUrl) break;
      if (!listings.has(listUrl)) {
        await pace();
        const body = await text(listUrl, "application/json");
        listings.set(listUrl, body == null ? null : edgar.parseDailyListing(body));
      }
      const listed = listings.get(listUrl);
      if (!listed) { notes.push(`the SEC's daily index listing for ${next.slice(0, 7)} was not read`); break; }
      const advance = () => { let d = addDays(next, 1); for (let i = 0; i < 10 && !isSession(d); i++) d = addDays(d, 1); next = d; };
      if (!listed.has(next)) {
        if ([...listed].some((d) => d > next)) { state.noIndex = [...(state.noIndex ?? []), next].slice(-20); advance(); continue; }
        notes.push(`${next} not published yet`);
        break;
      }
      await pace();
      const refusedDay = next;
      // A day holds many papers, so it is asked once more before it is passed over.
      setAside = async () => {
        if (state.refusedDay !== refusedDay) return (state.refusedDay = refusedDay), `; ${refusedDay} is asked once more`;
        state.noIndex = [...(state.noIndex ?? []), refusedDay].slice(-20);
        advance();
        return `; ${refusedDay} was refused twice and is passed over`;
      };
      const body = await text(edgar.dailyIndexUrl(next)!);
      setAside = null;
      days++;
      if (body != null) {
        const rows = ipoIndexRows(edgar.parseDailyIndex(body));
        if (rows.length) {
          await sql`insert into ipo_filings (accession, cik, company, form, filed) select r.accession, r.cik, r.company, r.form, r.day::date from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(accession text, cik text, company text, form text, day text) on conflict (accession) do nothing`;
          kept += rows.length;
        }
        for (const r of rows.filter((x) => x.form === "424B4" || x.form === "EFFECT")) {
          const priced = r.form === "424B4" ? r.day : null;
          const effective = r.form === "EFFECT" ? r.day : null;
          // A 424B4 sets the pricing day once (the first one stored); an EFFECT notice moves the effective day on.
          await sql`insert into ipo_companies (cik, company, priced, effective, accession) values (${r.cik}, ${r.company}, ${priced}::date, ${effective}::date, ${priced ? r.accession : null})
            on conflict (cik) do update set company = excluded.company,
              priced = coalesce(ipo_companies.priced, excluded.priced),
              accession = coalesce(ipo_companies.accession, excluded.accession),
              effective = greatest(ipo_companies.effective, excluded.effective),
              checked_at = case when ipo_companies.priced is null and excluded.priced is not null then null when excluded.effective > coalesce(ipo_companies.effective, '1900-01-01'::date) then null else ipo_companies.checked_at end`;
        }
      } else notes.push(`no index for ${next}`);
      state.through = next;
      advance();
    }
    // Each unchecked filer's filing list, newest first; IPOs without a ticker yet looked at again weekly.
    const due = await sql<{ cik: string; priced: string | null; effective: string | null }>`
      select cik, priced::text as priced, effective::text as effective from ipo_companies
      where checked_at is null or (ipo and ticker is null and checked_at < ${new Date(now - RECHECK_MS).toISOString()}::timestamptz)
      order by greatest(coalesce(priced, '1900-01-01'::date), coalesce(effective, '1900-01-01'::date)) desc limit ${CHECKS_PER_RUN}`;
    for (const c of due) {
      if (until - Date.now() < 5_000) break;
      await pace();
      // A company set aside is looked at again when it files a new pricing or effect notice.
      setAside = async () => {
        await sql`update ipo_companies set why = ${"the SEC refused this company's list (403)"}, checked_at = now() where cik = ${c.cik}`;
        return "; that company's list is set aside";
      };
      const json = await submissions(String(Number(c.cik)).padStart(10, "0"));
      setAside = null;
      const day = (c.priced ?? c.effective ?? "").slice(0, 10);
      const k = classifyIpo(json, day);
      if (k.ipo) ipos++;
      await sql`update ipo_companies set ipo = ${json == null ? null : k.ipo}, why = ${k.why}, ticker = ${k.ticker}, exchange = ${k.exchange}, company = coalesce(${k.name}, company), checked_at = now() where cik = ${c.cik}`;
      checks++;
    }
  } catch (e) {
    if (!(e instanceof SecRefused)) throw e;
    await noteSecRefusal(sql, now, e.status);
    const aside = e.status === 403 && setAside ? await (setAside as () => Promise<string>)() : "";
    stop = `; the SEC answered ${e.status}: every SEC reader pauses for a day${aside}`;
  }
  state.next = next;
  state.note = notes.slice(-3).join("; ");
  await kvSet(sql, STATE_KEY, state);
  return `${label}: ${days} index day${days === 1 ? "" : "s"} read (through ${state.through ?? "none yet"}), ${kept} IPO-form filings kept, ${checks} filers checked (${ipos} IPOs)${stop}${notes.length ? `; ${notes.slice(-2).join("; ")}` : ""}`;
}

export type IpoStore = { rows: IpoCompany[]; through: string | null; readAt: string | null; filers: number };

/** The page's read: filers checked as IPOs, with the index day read through. Store only. */
export async function loadIpoCompanies(sql: Sql, today: string): Promise<IpoStore> {
  const state = await kvGet<State>(sql, STATE_KEY).catch(() => null);
  const rows = await sql<{ cik: string; company: string; ticker: string | null; priced: string | null; effective: string | null; accession: string | null; ipo: boolean | null }>`
    select cik, company, ticker, priced::text as priced, effective::text as effective, accession, ipo from ipo_companies
    where ipo and (priced >= ${addDays(today, -200)}::date or effective >= ${addDays(today, -40)}::date)`.catch(() => []);
  const [n] = await sql<{ n: number }>`select count(*)::int as n from ipo_companies`.catch(() => [{ n: 0 }]);
  return {
    rows: rows.map((r) => ({ cik: r.cik, company: r.company, ticker: r.ticker, priced: r.priced?.slice(0, 10) ?? null, effective: r.effective?.slice(0, 10) ?? null, accession: r.accession, ipo: !!r.ipo })),
    through: state?.through ?? null, readAt: state?.lastRunAt ?? null, filers: Number(n?.n ?? 0),
  };
}

