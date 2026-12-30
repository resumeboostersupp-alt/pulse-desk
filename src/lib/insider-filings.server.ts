// "Insider filings (Form 4)": what a company's officers, directors and large owners reported buying and selling, from
// the SEC's own files. Facts for display only: nothing here feeds a ranking, a pick, a prediction or any stored value
// elsewhere on the site.
//
// Requests, per symbol per day: the company's filing list once (data.sec.gov) and then each of its newest 12 Form 4
// documents at most once (www.sec.gov), so 13 at most. A document already read is kept and never asked for again.
// Request starts are spaced 250 ms apart (at most 4 a second) across every symbol this server process is reading.
// The result is kept a day under `sec-form4:<SYM>`. A view that runs out of time keeps what it read and a later view
// reads the rest, still inside the day's 13. A 403 or 429 from the SEC is written to the shared key `sec-refusal`
// (see company-fundamentals.server.ts) and every SEC read that checks it stops for a day.
//
// No live SEC answer was seen on the machine this was written on; see src/lib/outside/sec-form4.ts.
import { SecRefused, fetchTickers } from "./outside/sec-facts.ts";
import { fetchForm4, fetchSubmissions, form4Page, insiderTotals, makePacer, parseSubmissions, type Form4Doc, type Form4Filing, type Form4Ref, type InsiderTotals } from "./outside/sec-form4.ts";
import { SEC_PAUSED_NOTE, cikFor, kvGet, kvSet, noteSecRefusal, secPausedAt, secSymbol, type Sql, type TickerReader } from "./company-fundamentals.server.ts";

const DAY = 86400_000;
const HOUR = 3600_000;
export const FORM4_MAX_FILINGS = 12;
export const FORM4_MAX_REQUESTS = 13;
export const FORM4_GAP_MS = 250;

type Kept = {
  /** When the filing list was last asked for, and whether it answered. */
  at: number;
  /** screener4: the company's SIC code and its words, as the same filing list states them (no other request). */
  sic?: string | null;
  sicText?: string | null;
  ok: boolean;
  cik: string | null;
  /** Requests made to the SEC for this symbol since `windowAt`; the count starts again a day after it. */
  windowAt: number;
  requests: number;
  refs: Form4Ref[];
  form4Days: string[];
  /** Forms the SEC refused (403): null in docs for good. */
  refused?: string[];
  /** When the SEC refused this company's list (403): not asked again for a week. */
  listRefusedAt?: number;
  /** By accession number: the parsed document, or null when it was asked for and could not be read. */
  docs: Record<string, Form4Doc | null>;
};

export type InsiderView = {
  symbol: string;
  /** "ok": the filing list was read (there may be no Form 4s). "none": no such company at the SEC. "unread": nothing read yet. */
  status: "ok" | "none" | "unread";
  note: string | null;
  paused: boolean;
  /** Newest first. */
  filings: Form4Filing[];
  totals: InsiderTotals;
  coverage: {
    /** Form 4s read, and how many of the newest the site looks at. */
    read: number;
    listed: number;
    /** Form 4s the company's list shows in the last 3 and 12 months, read or not. */
    filedIn3: number;
    filedIn12: number;
    /** The filing day of the oldest Form 4 read. */
    oldest: string | null;
    /** Filings asked for that could not be read, and filings not asked for yet. */
    unreadable: number;
    waiting: number;
  };
  readAt: string | null;
};

export type InsiderDeps = {
  sql?: Sql;
  tickers?: TickerReader;
  submissions?: (cik: string) => Promise<unknown | null>;
  form4?: (cik: string, ref: Form4Ref) => Promise<Form4Doc | null>;
  /** Waits until the next request may start. */
  pace?: () => Promise<void>;
  budgetMs?: number;
  clock?: () => number;
};

const sharedPace = makePacer(FORM4_GAP_MS);
const dayBack = (now: number, days: number) => new Date(now - days * DAY).toISOString().slice(0, 10);

/** Everything the block shows for one symbol. Reads the SEC only for what is missing or over a day old. */
export async function loadInsiderFilings(symbol: string, now: number = Date.now(), deps: InsiderDeps = {}): Promise<InsiderView> {
  const sym = secSymbol(symbol);
  const today = new Date(now).toISOString().slice(0, 10);
  const build = (status: InsiderView["status"], note: string | null, kept: Kept | null, paused: boolean): InsiderView => {
    const refs = kept?.refs ?? [];
    const filings: Form4Filing[] = [];
    for (const r of refs) {
      const d = kept?.docs[r.accession];
      if (d) filings.push({ ...d, accession: r.accession, filed: r.filed, page: kept?.cik ? form4Page(kept.cik, r) : null });
    }
    const days = kept?.form4Days ?? [];
    return {
      symbol: sym ?? String(symbol ?? "").slice(0, 12), status, note, paused, filings, totals: insiderTotals(filings, today),
      coverage: {
        read: filings.length, listed: refs.length,
        filedIn3: days.filter((d) => d >= dayBack(now, 91)).length, filedIn12: days.filter((d) => d >= dayBack(now, 365)).length,
        oldest: filings.length ? filings[filings.length - 1].filed : null,
        unreadable: refs.filter((r) => kept?.docs[r.accession] === null).length,
        waiting: refs.filter((r) => kept?.docs[r.accession] === undefined).length,
      },
      readAt: kept?.at ? new Date(kept.at).toISOString() : null,
    };
  };
  if (!sym) return build("none", "Form 4 is filed for companies listed in the US; this symbol is not one.", null, false);
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const tickers = deps.tickers ?? ((only) => fetchTickers(only));
  const submissions = deps.submissions ?? ((cik) => fetchSubmissions(cik));
  const form4 = deps.form4 ?? ((cik, ref) => fetchForm4(cik, ref));
  const pace = deps.pace ?? sharedPace;
  const clock = deps.clock ?? (() => Date.now());
  const started = clock();
  const budget = deps.budgetMs ?? 12_000;
  const key = `sec-form4:${sym}`;
  let kept = await kvGet<Kept>(sql, key);
  let note: string | null = null;
  let paused = false;
  let changed = false;
  const listFresh = kept != null && now - kept.at < (kept.ok ? DAY : HOUR) && now >= kept.at - HOUR;
  const unread = (k: Kept | null) => (k && k.cik ? k.refs.filter((r) => k.docs[r.accession] === undefined) : []);
  if (!listFresh || unread(kept).length) {
    if ((await secPausedAt(sql, now)) != null) {
      paused = true;
      note = `${SEC_PAUSED_NOTE}${kept?.refs.length ? " What is below is the last read." : ""}`;
    } else {
      try {
        if (!listFresh) {
          const cik = kept?.cik ?? (await cikFor(sql, sym, now, tickers));
          if (cik === undefined) note = "The SEC's company list could not be read (the site sends the SEC a contact header, and asks it nothing without one).";
          else if (cik === null) {
            kept = { at: now, ok: true, cik: null, windowAt: now, requests: 0, refs: [], form4Days: [], docs: {} };
            changed = true;
          } else if (kept?.listRefusedAt != null && now - kept.listRefusedAt < 7 * DAY) {
            note = "The SEC turned down the list of this company's filings; the site asks for it again a week later.";
          } else if (kept && now - kept.windowAt < DAY && kept.requests >= FORM4_MAX_REQUESTS) {
            note = "The site has asked the SEC about this company as often as it allows itself in a day; it asks again tomorrow.";
          } else {
            const inWindow = kept != null && now - kept.windowAt < DAY && now >= kept.windowAt;
            const windowAt = inWindow ? kept!.windowAt : now;
            const requests = (inWindow ? kept!.requests : 0) + 1;
            await pace();
            const json = await submissions(cik).catch((e: unknown) => {
              // audit32: a refused list waits a week, or it would stop every SEC reader again each day.
              if (e instanceof SecRefused && e.status === 403) {
                kept = { at: kept?.at ?? now - DAY, ok: kept?.ok ?? false, cik, windowAt, requests, refs: kept?.refs ?? [], form4Days: kept?.form4Days ?? [], docs: kept?.docs ?? {}, ...(kept?.refused ? { refused: kept.refused } : {}), listRefusedAt: now, sic: kept?.sic, sicText: kept?.sicText };
                changed = true;
              }
              throw e;
            });
            const old: Record<string, Form4Doc | null> = kept?.docs ?? {};
            if (json) {
              const { refs, form4Days } = parseSubmissions(json, FORM4_MAX_FILINGS);
              // A document read on an earlier day is kept; one that could not be read is asked for again today.
              const docs: Record<string, Form4Doc | null> = {};
              for (const r of refs) if (old[r.accession]) docs[r.accession] = old[r.accession];
              else if (kept?.refused?.includes(r.accession)) docs[r.accession] = null;
              const head = json as { sic?: unknown; sicDescription?: unknown };
              const sic = typeof head.sic === "string" && /^\d{3,4}$/.test(head.sic.trim()) ? head.sic.trim() : typeof head.sic === "number" ? String(head.sic) : null;
              kept = { at: now, ok: true, cik, windowAt, requests, refs, form4Days, docs, ...(kept?.refused ? { refused: kept.refused } : {}), sic, sicText: typeof head.sicDescription === "string" ? head.sicDescription.slice(0, 80) : null };
            } else {
              kept = { at: now, ok: false, cik, windowAt, requests, refs: kept?.refs ?? [], form4Days: kept?.form4Days ?? [], docs: old };
              note = "The SEC's list of this company's filings could not be read just now; the site tries again in an hour.";
            }
            changed = true;
          }
        }
        if (kept && kept.ok && kept.cik) {
          for (const ref of unread(kept)) {
            if (kept.requests >= FORM4_MAX_REQUESTS || clock() - started >= budget) break;
            await pace();
            kept.requests += 1;
            changed = true;
            // A document that fails to load or to parse is recorded as unreadable; one bad filing does not stop the rest.
            const k: Kept = kept;
            k.docs[ref.accession] = await form4(kept.cik, ref).catch((e) => {
              if (e instanceof SecRefused) {
                // audit32: a form refused with 403 is not asked for again, or it would stop every SEC reader each day.
                if (e.status === 403) {
                  k.refused = [...(k.refused ?? []), ref.accession].slice(-40);
                  k.docs[ref.accession] = null;
                }
                throw e;
              }
              return null;
            });
          }
        }
      } catch (e) {
        if (e instanceof SecRefused) {
          await noteSecRefusal(sql, now, e.status);
          paused = true;
          note = SEC_PAUSED_NOTE;
        } else note ??= "The SEC's files for this company could not be read just now.";
      }
    }
  }
  if (changed && kept) {
    await kvSet(sql, key, kept).catch(() => undefined);
    // datafound stage C: every parsed Form 4 transaction kept as history (insider_trades); the kv copy holds the 12 newest.
    if (kept.cik) await (await import("./history/sec-filings.server.ts")).keepInsider(sql, sym, kept.cik, kept.refs, kept.docs).catch(() => 0);
  }
  if (!kept) return build("unread", note ?? "Nothing has been read from the SEC for this company yet.", null, paused);
  if (kept.cik == null) return build("none", "The SEC's list of companies has no entry for this symbol, so there are no insider filings to read. Funds, coins and foreign listings are usually not on it.", kept, paused);
  if (!kept.ok && !kept.refs.length) return build("unread", note, kept, paused);
  const left = unread(kept).length;
  if (left && !note) note = `${left} of the ${kept.refs.length} newest filings ${left === 1 ? "has" : "have"} not been read yet; ${left === 1 ? "it is" : "they are"} read on a later view.`;
  return build("ok", note, kept, paused);
}
