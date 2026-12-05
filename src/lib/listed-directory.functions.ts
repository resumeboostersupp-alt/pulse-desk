import { createServerFn } from "@tanstack/react-start";
import type { DirectoryPage, DirectoryQuery, ListedKind } from "@/lib/listed-directory";

export type DirectoryView = DirectoryPage & {
  /** When Nasdaq Trader's symbol files were read. */
  builtAt: string;
  /** Every listing in the directory, before any filter. */
  listed: number;
  byKind: Record<ListedKind, number>;
  byExchange: Record<string, number>;
  /** How many listings are in the site's daily scan of US stocks worth $1 billion or more. */
  scannedCount: number;
};

let scannedMemo: Promise<Set<string>> | null = null;
/** Symbols in the daily scan's universe, in the form the price pages use. */
const scannedSymbols = () =>
  (scannedMemo ??= import("@/lib/universe-data").then(({ universe }) => new Set(universe.markets.map((m) => m.s.toUpperCase()))));

/** One page of every US-listed stock and fund. The data file (about 13,000 rows) loads on the server only. */
export const loadListedDirectory = createServerFn({ method: "POST" })
  .validator((input: DirectoryQuery | undefined) => ({
    q: typeof input?.q === "string" ? input.q.slice(0, 40) : "",
    kind: typeof input?.kind === "string" ? input.kind.slice(0, 12) : "",
    exchange: typeof input?.exchange === "string" ? input.exchange.slice(0, 2) : "",
    page: Number.isFinite(Number(input?.page)) ? Number(input?.page) : 1,
    pageSize: Number.isFinite(Number(input?.pageSize)) ? Number(input?.pageSize) : 50,
  }))
  .handler(async ({ data }): Promise<DirectoryView> => {
    const [{ listedDirectory }, lib, scanned] = await Promise.all([import("@/lib/listed-directory-data"), import("@/lib/listed-directory"), scannedSymbols()]);
    const page = lib.queryDirectory(listedDirectory.rows, data, scanned);
    const counts = lib.directoryCounts(listedDirectory.rows);
    let scannedCount = 0;
    for (const t of listedDirectory.rows) if (scanned.has(lib.pageSymbol(t[0]))) scannedCount += 1;
    return { ...page, builtAt: listedDirectory.builtAt, listed: counts.total, byKind: counts.byKind, byExchange: counts.byExchange, scannedCount };
  });
