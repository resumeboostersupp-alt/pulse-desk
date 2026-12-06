import { createServerFn } from "@tanstack/react-start";
import type { DirectoryPage, DirectoryQuery, ListedKind } from "@/lib/listed-directory";
import type { ListingQuote, WideScanSummary } from "@/lib/symbol-master";

export type DirectoryView = DirectoryPage & {
  /** When Nasdaq Trader's symbol files were read. */
  builtAt: string;
  /** "daily read": the collector's stored copy; "built-in copy": the file shipped with the site, used until then. */
  source: "daily read" | "built-in copy";
  /** Every listing in the directory, before any filter. */
  listed: number;
  byKind: Record<ListedKind, number>;
  byExchange: Record<string, number>;
  /** How many listings are in the site's daily scan of US stocks worth $1 billion or more. */
  scannedCount: number;
  /** The wider nightly scan of every other listed common stock and ADR (null when none is stored). */
  wide: Omit<WideScanSummary, "flagged"> | null;
};

let scannedMemo: Promise<Set<string>> | null = null;
/** Symbols in the daily scan's universe, in the form the price pages use. */
const scannedSymbols = () =>
  (scannedMemo ??= import("@/lib/universe-data").then(({ universe }) => new Set(universe.markets.map((m) => m.s.toUpperCase()))));

/** One page of every US-listed security: the collector's daily read of Nasdaq Trader's files, or the built-in copy. */
export const loadListedDirectory = createServerFn({ method: "POST" })
  .validator((input: DirectoryQuery | undefined) => ({
    q: typeof input?.q === "string" ? input.q.slice(0, 40) : "",
    kind: typeof input?.kind === "string" ? input.kind.slice(0, 12) : "",
    exchange: typeof input?.exchange === "string" ? input.exchange.slice(0, 2) : "",
    page: Number.isFinite(Number(input?.page)) ? Number(input?.page) : 1,
    pageSize: Number.isFinite(Number(input?.pageSize)) ? Number(input?.pageSize) : 50,
  }))
  .handler(async ({ data }): Promise<DirectoryView> => {
    const [master, lib, scanned] = await Promise.all([import("@/lib/symbol-master.server"), import("@/lib/listed-directory"), scannedSymbols()]);
    const [dir, wide] = await Promise.all([master.readDirectory(), master.readWideScan()]);
    const page = lib.queryDirectory(dir.rows, data, scanned);
    const counts = lib.directoryCounts(dir.rows);
    let scannedCount = 0;
    for (const t of dir.rows) if (scanned.has(lib.pageSymbol(t[0]))) scannedCount += 1;
    const { flagged: _flagged, ...wideCounts } = wide ?? ({} as WideScanSummary);
    void _flagged;
    return { ...page, builtAt: dir.builtAt, source: dir.source, listed: counts.total, byKind: counts.byKind, byExchange: counts.byExchange, scannedCount, wide: wide ? wideCounts : null };
  });

// ------------------------------------------------------------------ quotes for the rows on screen

const quoteMemo = new Map<string, { at: number; quote: ListingQuote | null }>();
const QUOTE_MEMO_CAP = 3000;

/**
 * Latest prices for the listings on screen (at most 50 a call), from Yahoo's batched read (the host and request the
 * price board uses, 20 symbols a request). Each answer is kept for as long as feed-freshness allows a stock quote to be
 * shared (one minute while the market trades, ten while it is shut), so a page turned twice asks once. A symbol Yahoo
 * does not answer comes back null and the row shows "–". Every price carries the source's own trade time.
 */
export const loadListingQuotes = createServerFn({ method: "POST" })
  .validator((input: { symbols?: unknown } | undefined) => ({ symbols: Array.isArray(input?.symbols) ? input.symbols.slice(0, 60).map((s) => String(s).slice(0, 14)) : [] }))
  .handler(async ({ data }): Promise<{ quotes: Record<string, ListingQuote | null>; readAt: number }> => {
    const [{ parseSparkQuotes, quoteSymbols, QUOTE_BATCH }, { quoteKeepMs }] = await Promise.all([import("@/lib/symbol-master"), import("@/lib/feed-freshness")]);
    const now = Date.now();
    const keep = quoteKeepMs("equity", now);
    const wanted = quoteSymbols(data.symbols);
    const missing = wanted.filter((s) => {
      const hit = quoteMemo.get(s);
      return !hit || now - hit.at >= keep;
    });
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += QUOTE_BATCH) batches.push(missing.slice(i, i + QUOTE_BATCH));
    await Promise.all(
      batches.map(async (batch) => {
        try {
          const res = await fetch(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${batch.map(encodeURIComponent).join(",")}&range=1d&interval=1m`, {
            headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
            signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok || /text\/html/i.test(res.headers.get("content-type") ?? "")) {
            await res.body?.cancel().catch(() => undefined);
            return;
          }
          const got = parseSparkQuotes(await res.json());
          for (const s of batch) quoteMemo.set(s, { at: Date.now(), quote: got.get(s) ?? null });
        } catch {
          /* the rows show "–" */
        }
      }),
    );
    if (quoteMemo.size > QUOTE_MEMO_CAP) for (const k of [...quoteMemo.keys()].slice(0, quoteMemo.size - QUOTE_MEMO_CAP)) quoteMemo.delete(k);
    const quotes: Record<string, ListingQuote | null> = {};
    for (const s of wanted) quotes[s] = quoteMemo.get(s)?.quote ?? null;
    return { quotes, readAt: now };
  });
