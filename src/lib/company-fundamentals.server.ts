// "Company figures from its filings": one company's revenue, profit, cash, debt and share count as it filed them with
// the SEC, with a few ratios worked out from those figures and the share price. Facts for display; since value1
// (2026-12-14) the kept copy also feeds the Undervalued tab's ranking (src/lib/value/), described as ranked cheap on
// those measures, not tested, and never a pick or a prediction.
//
// Requests: the SEC's ticker list once every 30 days (kept in the store under `sec-tickers`, shared with the insider
// filings block), and ONE facts file per company a day (data.sec.gov, kept parsed under `sec-fundamentals:<SYM>`).
// The one file fetched is the one parsed; nothing is fetched twice. A read that fails is tried again after an hour.
// A 403 or 429 from the SEC (SecRefused) is written to the shared key `sec-refusal`, and every SEC read on the site
// that checks that key stops for a day. Without the SEC contact header nothing is asked of the SEC at all.
//
// No live SEC answer was seen on the machine this was written on (sec.gov is unreachable from it); the parser is
// built from the SEC's documented shapes and the tests use hand-written fixtures and a fake fetch.
import type { ListedCount } from "./audit31/share-count.ts";
import { listedCounts } from "./audit31/share-count.server.ts";
import { SecRefused, fetchCompanyFactsJson, fetchTickers, parseFundamentals, valuation, type Fundamentals, type Valuation } from "./outside/sec-facts.ts";
import { valueFacts, type ValueFacts } from "./value/facts.ts";
import { checkedCopy } from "./sig19/revenue.server.ts";
import type { Split } from "./value/score.ts";

export type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const DAY = 86400_000;
const HOUR = 3600_000;
export const SEC_REFUSAL_KEY = "sec-refusal";
export const SEC_TICKERS_KEY = "sec-tickers";
export const SEC_PAUSED_NOTE = "The SEC turned a request from this site down, so the site is not asking it for anything for a day.";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
export async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** A stock symbol as the SEC's list writes it (BRK.B -> BRK-B), or null when it cannot be a listed company's ticker. */
export function secSymbol(raw: string): string | null {
  const s = String(raw ?? "").trim().toUpperCase().slice(0, 12).replace(/\./g, "-");
  return /^[A-Z0-9][A-Z0-9-]{0,11}$/.test(s) ? s : null;
}

/**
 * The time the SEC last refused this site, when that was under a day ago; otherwise null. The older SEC check
 * (sec-check.server.ts) keeps its own pause under `sec-pause` as { until }; it is read here too (never written), so a
 * refusal seen by either reader stops both.
 */
export async function secPausedAt(sql: Sql, now: number): Promise<number | null> {
  const r = await kvGet<{ at?: number }>(sql, SEC_REFUSAL_KEY).catch(() => null);
  if (r && typeof r.at === "number" && now - r.at < DAY && now >= r.at - HOUR) return r.at;
  const old = await kvGet<{ until?: string }>(sql, "sec-pause").catch(() => null);
  const until = old && typeof old.until === "string" ? Date.parse(old.until) : NaN;
  return Number.isFinite(until) && now < until && until - now <= DAY + HOUR ? until - DAY : null;
}
export async function noteSecRefusal(sql: Sql, now: number, status: number, what: { url?: string | null; said?: string | null } = {}): Promise<void> {
  await kvSet(sql, SEC_REFUSAL_KEY, { at: now, status, ...(what.url ? { url: what.url } : {}), ...(what.said ? { said: what.said } : {}) }).catch(() => undefined);
}

export type TickerReader = (only?: ReadonlySet<string>) => Promise<Record<string, string> | null>;

/**
 * A ticker's ten-digit CIK from the SEC's list, read at most once every 30 days. A string when found, null when the
 * list does not hold the ticker, undefined when the list could not be read. Only the one ticker is pulled from the store.
 */
export async function cikFor(sql: Sql, symbol: string, now: number, tickers: TickerReader): Promise<string | null | undefined> {
  const [row] = await sql<{ cik: string | null; at: string | number | null }>`select value->'map'->>(${symbol}::text) as cik, value->>'at' as at from kv where key = ${SEC_TICKERS_KEY}`;
  const at = row ? Number(row.at) : NaN;
  if (row && Number.isFinite(at) && now - at < 30 * DAY) return row.cik ?? null;
  const map = await tickers();
  if (map && Object.keys(map).length) {
    await kvSet(sql, SEC_TICKERS_KEY, { at: now, map }).catch(() => undefined);
    return map[symbol] ?? null;
  }
  // The list could not be read: an older copy still answers for a ticker it holds.
  return row?.cik ?? undefined;
}

/**
 * `value` (value1, 2026-12-14): the Undervalued tab's extra figures from the same file (src/lib/value/facts.ts): past
 * fiscal years, Altman Z's balance-sheet lines and the filings test's quality measures. Absent on a copy read before
 * that day; the company's next read fills it. No extra request.
 */
type Kept = { at: number; ok: boolean; cik: string | null; data: Fundamentals | null; value?: ValueFacts | null };

export type FundamentalsView = {
  symbol: string;
  /** "ok": figures to show. "none": the SEC has no such company or no figures the site can read. "unread": nothing read yet. */
  status: "ok" | "none" | "unread";
  note: string | null;
  paused: boolean;
  data: Fundamentals | null;
  /** The ratios at the price handed in; the page works them out again when the price moves. */
  valuation: Valuation;
  /** dataaudit11 V1: the splits the site holds for the company (ratio = new shares per old), for the ratios' share basis. */
  splits?: Split[];
  /** audit31: the exchange list's own share count, the check on the filed one. */
  listed?: ListedCount | null;
  readAt: string | null;
};

export type FundamentalsDeps = {
  sql?: Sql;
  tickers?: TickerReader;
  /** The raw facts file for a CIK; null when the SEC has none or the read failed. */
  factsJson?: (cik: string) => Promise<unknown | null>;
};

/** The value figures of a facts file; a failure here never stops the copy from being kept. */
function keptValue(json: unknown, now: number): ValueFacts | null {
  try {
    return valueFacts(json, new Date(now).toISOString().slice(0, 10));
  } catch {
    return null;
  }
}

const hasFigures = (d: Fundamentals | null): d is Fundamentals => !!d && d.quarters.length + d.years.length > 0;

/** Everything the block shows for one symbol. Reads the SEC only when the stored copy is over a day old. */
/**
 * The splits the site holds for one company: Marketstack's splits table and the Dividends tab's Yahoo splits (as the
 * holdings batch reads them; splitMultiple treats one split dated twice as one). Empty when neither store answers.
 */
export async function splitsHeld(sql: Sql, secSym: string): Promise<Split[]> {
  const dot = secSym.replace(/-/g, ".");
  const rows = await sql<{ day: string; factor: number }>`
    select day::text as day, factor from marketstack_splits where symbol = ${dot} and factor > 0
    union all
    select e->>'day', (e->>'ratio')::float8
      from dividend_profiles p, jsonb_array_elements(case when jsonb_typeof(p.splits) = 'array' then p.splits else '[]'::jsonb end) e
      where replace(p.symbol, '-', '.') = ${dot}`.catch(() => [] as Array<{ day: string; factor: number }>);
  return rows.filter((r) => Number(r.factor) > 0 && /^\d{4}-\d{2}-\d{2}/.test(String(r.day))).map((r) => ({ day: String(r.day).slice(0, 10), ratio: Number(r.factor) }));
}

/**
 * pipeline4: the guard library on the parsed figures before they are kept (guards/fundamentals.ts): an impossible share
 * count (FBYD's cover page read 10 shares) or a step from the kept count no split explains is taken out and kept in
 * ingest_quarantine with its reason; the other figures are kept as read. Never throws.
 */
async function guardedFundamentals(sql: Sql, sym: string, data: Fundamentals, prev: { value: number; asOf: string } | null, splits: readonly Split[], now: number): Promise<Fundamentals> {
  try {
    const [{ guardFiledCounts }, { quarantine }] = await Promise.all([import("./guards/fundamentals.ts"), import("./ingest/door.server.ts")]);
    const g = guardFiledCounts(sym, data, prev, splits, null, now);
    if (g.bad.length) await quarantine(sql, "sec-fundamentals", "sec-companyfacts", g.bad, now);
    return g.data;
  } catch {
    return data;
  }
}

export async function loadFundamentals(symbol: string, price: number | null, now: number = Date.now(), deps: FundamentalsDeps = {}): Promise<FundamentalsView> {
  const sym = secSymbol(symbol);
  let splits: Split[] = [];
  let listed: ListedCount | null = null;
  const today = new Date(now).toISOString().slice(0, 10);
  const view = (status: FundamentalsView["status"], note: string | null, data: Fundamentals | null, at: number | null, paused = false): FundamentalsView => ({
    symbol: sym ?? String(symbol ?? "").slice(0, 12), status, note, paused, data: hasFigures(data) ? data : null, valuation: valuation(hasFigures(data) ? data : null, price, splits, today, listed), splits, listed, readAt: at ? new Date(at).toISOString() : null,
  });
  if (!sym) return view("none", "The SEC's figures are for companies listed in the US; this symbol is not one.", null, null);
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  splits = await splitsHeld(sql, sym);
  listed = (await listedCounts().catch(() => null))?.get(sym) ?? null;
  const tickers = deps.tickers ?? ((only) => fetchTickers(only));
  const factsJson = deps.factsJson ?? ((cik) => fetchCompanyFactsJson(cik));
  const key = `sec-fundamentals:${sym}`;
  let kept = await kvGet<Kept>(sql, key);
  let note: string | null = null;
  let paused = false;
  const fresh = kept != null && now - kept.at < (kept.ok ? DAY : HOUR) && now >= kept.at - HOUR;
  if (!fresh) {
    if ((await secPausedAt(sql, now)) != null) {
      paused = true;
      note = `${SEC_PAUSED_NOTE}${hasFigures(kept?.data ?? null) ? " The figures below are the last ones read." : ""}`;
    } else {
      try {
        const cik = kept?.cik ?? (await cikFor(sql, sym, now, tickers));
        if (cik === undefined) note = "The SEC's company list could not be read (the site sends the SEC a contact header, and asks it nothing without one).";
        else if (cik === null) kept = { at: now, ok: true, cik: null, data: null };
        else {
          const json = await factsJson(cik);
          if (json) {
            // sig19 (register 2026-12-28-sig19-revenue-not-known-when-wrong): part-only revenue is set aside before the copy is kept.
            kept = await checkedCopy(sql, sym, { at: now, ok: true, cik, data: await guardedFundamentals(sql, sym, parseFundamentals(json), kept?.data?.shares ?? null, splits, now), value: keptValue(json, now) }, splits);
          }
          else {
            kept = { at: now, ok: false, cik, data: kept?.data ?? null, value: kept?.value ?? null };
            note = "The SEC's file for this company could not be read just now; the site tries again in an hour.";
          }
        }
        if (kept && kept.at === now) await kvSet(sql, key, kept).catch(() => undefined);
      } catch (e) {
        if (e instanceof SecRefused) {
          await noteSecRefusal(sql, now, e.status);
          paused = true;
          note = SEC_PAUSED_NOTE;
        } else note = "The SEC's file for this company could not be read just now.";
      }
    }
  }
  if (!kept) return view("unread", note ?? "Nothing has been read from the SEC for this company yet.", null, null, paused);
  if (kept.cik == null) return view("none", "The SEC's list of companies has no entry for this symbol, so there are no filings to read. Funds, coins and foreign listings are usually not on it.", null, kept.at, paused);
  if (!hasFigures(kept.data)) return view(kept.ok ? "none" : "unread", note ?? "The SEC's file for this company holds no quarterly or yearly figures in US dollars that the site can read. Companies that file as foreign issuers report on other forms.", null, kept.at, paused);
  return view("ok", note, kept.data, kept.at, paused);
}
