// Reads for the price-target card: Yahoo's monthly closes for one stock and Nasdaq's analyst target. Asked only
// when a person opens a stock, kept for hours, and silent for a day after any refusal by either host (including a
// refusal recorded by the site's other readers of the same host). No other host is tried.
import { ownTarget, parseNasdaqTarget, parseYahooMonthly, type AnalystTarget, type OwnTarget } from "./price-target.ts";
import { ruleFlags, type RuleFlags } from "./rule-flags.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Fetcher = typeof fetch;
export type PriceTargetView = { symbol: string; own: OwnTarget | null; ownNote: string | null; analyst: AnalystTarget | null; analystNote: string | null; price: number | null; rules?: RuleFlags | null };

const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const DAY = 86400_000;
const YAHOO_REFUSALS = ["price-target-refusal", "picks-refusal", "model-portfolio-refusal", "exploder-forward-refusal"];
const NASDAQ_REFUSAL = "analyst-insider-refusal";
const SYMBOL = /^[A-Z]{1,5}(-[A-Z])?$/;
const kept = new Map<string, { at: number; view: PriceTargetView }>();

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function fresh(sql: Sql, key: string, now: number): Promise<boolean> {
  const row = await readKv<{ at?: string }>(sql, key);
  const at = row?.at ? Date.parse(row.at) : NaN;
  return Number.isFinite(at) && now - at < DAY;
}

type Got = { json: unknown } | { refused: number } | null;
async function get(url: string, fetchImpl: Fetcher): Promise<Got> {
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(8000) });
    const type = res.headers.get("content-type") ?? "";
    if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) return { refused: res.status };
    if (res.status !== 200) return null;
    return { json: await res.json() };
  } catch {
    return null;
  }
}

let sectors: Promise<Map<string, string>> | null = null;
/** The stock's sector as the site's stock lists give it, or null. */
async function sectorOf(symbol: string): Promise<string | null> {
  sectors ??= Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")])
    .then(([{ universe }, { cheapUniverse }]) => new Map([...cheapUniverse.markets, ...universe.markets].map((m) => [m.s, m.sec] as [string, string])))
    .catch(() => new Map<string, string>());
  return (await sectors).get(symbol) ?? null;
}

/** The card's data for one stock. Never throws. `sqlIn` null means no database: nothing is kept or logged. */
export async function loadPriceTarget(symbolIn: string, now: Date = new Date(), fetchImpl: Fetcher = fetch, sqlIn?: Sql | null): Promise<PriceTargetView> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const empty: PriceTargetView = { symbol, own: null, ownNote: "No range: this is not a plain stock symbol.", analyst: null, analystNote: null, price: null };
  if (!SYMBOL.test(symbol)) return empty;
  const hit = kept.get(symbol);
  if (hit && now.getTime() - hit.at < 6 * 3600_000) return hit.view;
  let sql: Sql | null = sqlIn ?? null;
  if (sqlIn === undefined) {
    try {
      sql = await (await import("@/lib/db")).getSql();
    } catch {
      sql = null;
    }
  }
  const t = now.getTime();
  const view: PriceTargetView = { symbol, own: null, ownNote: null, analyst: null, analystNote: null, price: null };

  // The site's own range, from Yahoo's monthly closes.
  let yahooPaused = false;
  if (sql) for (const key of YAHOO_REFUSALS) if (await fresh(sql, key, t).catch(() => false)) yahooPaused = true;
  if (yahooPaused) view.ownNote = "No range right now: the price source refused a request in the last day, so the site is not asking it.";
  else {
    const got = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1mo&range=5y`, fetchImpl);
    if (got && "refused" in got) {
      if (sql) await writeKv(sql, YAHOO_REFUSALS[0], { status: got.refused, at: now.toISOString() }).catch(() => undefined);
      view.ownNote = "No range right now: the price source refused the request. The site will not ask again for a day.";
    } else if (!got) view.ownNote = "No range right now: the price source did not answer.";
    else {
      const bars = parseYahooMonthly(got.json, now.toISOString().slice(0, 7));
      view.own = ownTarget(bars);
      view.rules = ruleFlags(bars, await sectorOf(symbol));
      const live = (got.json as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown } }> } })?.chart?.result?.[0]?.meta?.regularMarketPrice;
      view.price = typeof live === "number" && live > 0 ? live : null;
      if (!view.own) view.ownNote = "No range: it needs three full years of monthly prices with no gaps, and this stock does not have them.";
      // The range's forward record (register 2026-12-12-m5-shown-ranges-forward, model 3): one row per stock and set month,
      // written the first time the page is read in that month; never rewritten. Never fails the card.
      else if (sql) await (await import("./range-record.server.ts")).writeOwnRange(sql, symbol, view.own, now).catch(() => undefined);
    }
  }

  // Analysts' average target, from Nasdaq; kept a day per stock.
  if (/^[A-Z]{1,5}$/.test(symbol)) {
    const key = `analyst-target:${symbol}`;
    const stored = sql ? await readKv<{ at: string; target: AnalystTarget | null }>(sql, key).catch(() => null) : null;
    if (stored && t - Date.parse(stored.at) < DAY) view.analyst = stored.target;
    else if (sql && (await fresh(sql, NASDAQ_REFUSAL, t).catch(() => false))) view.analystNote = "Analysts' target not read: the source refused a request in the last day.";
    else {
      const got = await get(`https://api.nasdaq.com/api/analyst/${symbol}/targetprice`, fetchImpl);
      if (got && "refused" in got) {
        if (sql) await writeKv(sql, NASDAQ_REFUSAL, { host: "api.nasdaq.com", status: got.refused, at: now.toISOString() }).catch(() => undefined);
        view.analystNote = "Analysts' target not read: the source refused the request.";
      } else if (got) {
        view.analyst = parseNasdaqTarget(got.json, now.toISOString());
        if (sql) {
          await writeKv(sql, key, { at: now.toISOString(), target: view.analyst }).catch(() => undefined);
          // One row a stock a month, never edited, so analysts' targets can be graded in a year.
          const a = view.analyst;
          const price = view.price ?? view.own?.setClose ?? null;
          if (a && price) {
            const due = new Date(t + 365 * DAY).toISOString();
            await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('analyst-target', ${symbol}, ${now.toISOString().slice(0, 7)}, ${now.toISOString()}::timestamptz, ${due}::timestamptz, ${a.mean}::float8, ${JSON.stringify({ price, low: a.low, high: a.high, buy: a.buy, hold: a.hold, sell: a.sell, ownTarget: view.own?.target ?? null })}::jsonb) on conflict (kind, subject, slot) do nothing`.catch(() => undefined);
          }
        }
      } else view.analystNote = "Analysts' target not read: the source did not answer.";
    }
    if (!view.analyst && !view.analystNote) view.analystNote = "Nasdaq lists no analysts' target for this stock.";
  }
  if (view.own || view.analyst) kept.set(symbol, { at: t, view });
  return view;
}
