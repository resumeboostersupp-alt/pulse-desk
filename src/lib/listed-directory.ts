// Searching, filtering and paging the directory of every US-listed stock and fund (src/lib/listed-directory-data.ts,
// built by scripts/build-listed-directory.mjs), plus the search box's merge of the directory with the site's own
// lists. Pure: the caller hands in the rows, so tests need no network and the data file is only loaded on the server.
// For browsing and search only: nothing here feeds a scan, screen, model or rule.

export type ListedKind = "stock" | "adr" | "fund" | "preferred" | "warrant" | "unit" | "right" | "note";
export type ListedRowTuple = [symbol: string, name: string, exchange: string, kind: string, etf: 0 | 1];

export const KIND_BY_CODE: Record<string, ListedKind> = { s: "stock", a: "adr", f: "fund", p: "preferred", w: "warrant", u: "unit", r: "right", n: "note" };
export const CODE_BY_KIND: Record<ListedKind, string> = { stock: "s", adr: "a", fund: "f", preferred: "p", warrant: "w", unit: "u", right: "r", note: "n" };
export const LISTED_KINDS: ListedKind[] = ["stock", "adr", "fund", "preferred", "warrant", "unit", "right", "note"];
export const KIND_LABEL: Record<ListedKind, string> = { stock: "Stock", adr: "ADR (foreign company's shares)", fund: "Fund", preferred: "Preferred", warrant: "Warrant", unit: "Unit", right: "Right", note: "Note" };
export const EXCHANGE_LABEL: Record<string, string> = {
  Q: "Nasdaq", N: "NYSE", A: "NYSE American", P: "NYSE Arca", Z: "Cboe BZX", V: "IEX", M: "NYSE Texas", F: "Texas Stock Exchange",
};
export const MAX_PAGE_SIZE = 100;

/**
 * The symbol a price page asks for (Yahoo's form), from the exchange's own form: a class letter after a dot becomes
 * a dash (BRK.B to BRK-B, as the site's stock list writes it), a preferred series after "$" becomes "-P" plus the
 * series (ABR$D to ABR-PD), and units, warrants and rights after a dot become -UN, -WT and -RI. Nasdaq's own
 * symbols carry no punctuation and pass through.
 */
export function pageSymbol(symbol: string): string {
  const s = String(symbol ?? "").trim().toUpperCase();
  const pref = s.match(/^([A-Z0-9]+)\$([A-Z]?)$/);
  if (pref) return `${pref[1]}-P${pref[2]}`;
  const dot = s.match(/^([A-Z0-9]+)\.([A-Z]+)$/);
  if (dot) {
    const tail = dot[2] === "U" ? "UN" : dot[2] === "W" || dot[2] === "WS" ? "WT" : dot[2] === "R" ? "RI" : dot[2];
    return `${dot[1]}-${tail}`;
  }
  return s;
}

export type DirectoryRow = {
  /** The exchange's own symbol, as listed. */
  symbol: string;
  /** The symbol the single-asset page uses. */
  id: string;
  name: string;
  exchange: string;
  exchangeName: string;
  kind: ListedKind;
  etf: boolean;
  /** In the site's daily scan of US stocks worth $1 billion or more. */
  scanned: boolean;
  /** A common stock or ADR outside that list: measured by the wider nightly scan (symbol-master.ts), browsing only. */
  wide?: boolean;
};

export type DirectoryQuery = { q?: string; kind?: string; exchange?: string; page?: number; pageSize?: number };

export type DirectoryPage = {
  rows: DirectoryRow[];
  /** Rows matching the query, over every page. */
  total: number;
  page: number;
  pages: number;
  pageSize: number;
};

const toRow = (t: ListedRowTuple, scanned: ReadonlySet<string>): DirectoryRow => {
  const id = pageSymbol(t[0]);
  const kind = KIND_BY_CODE[t[3]] ?? "stock";
  const inScan = scanned.has(id);
  return { symbol: t[0], id, name: t[1], exchange: t[2], exchangeName: EXCHANGE_LABEL[t[2]] ?? t[2], kind, etf: t[4] === 1, scanned: inScan, wide: !inScan && (kind === "stock" || kind === "adr") };
};

/** Cleans what a visitor sent. Unknown kinds and exchanges mean "all"; the page is clamped later. */
export function cleanQuery(input: DirectoryQuery | null | undefined): Required<DirectoryQuery> {
  const q = String(input?.q ?? "").trim().slice(0, 40);
  const kind = LISTED_KINDS.includes(input?.kind as ListedKind) ? (input?.kind as string) : "";
  const exchange = input?.exchange && EXCHANGE_LABEL[input.exchange] ? input.exchange : "";
  const page = Number.isFinite(Number(input?.page)) ? Math.max(1, Math.floor(Number(input?.page))) : 1;
  const size = Number.isFinite(Number(input?.pageSize)) ? Math.floor(Number(input?.pageSize)) : 50;
  return { q, kind, exchange, page, pageSize: Math.min(MAX_PAGE_SIZE, Math.max(10, size)) };
}

/**
 * One page of the directory. With a query: exact symbol first, then symbols starting with it, then names starting
 * with it, then (three letters or more) names containing it; each group in symbol order. Without one: symbol order.
 */
export function queryDirectory(tuples: readonly ListedRowTuple[], input: DirectoryQuery | null | undefined, scanned: ReadonlySet<string> = new Set()): DirectoryPage {
  const query = cleanQuery(input);
  const q = query.q.toLowerCase();
  const code = query.kind ? CODE_BY_KIND[query.kind as ListedKind] : "";
  const groups: ListedRowTuple[][] = [[], [], [], []];
  for (const t of tuples) {
    if (code && t[3] !== code) continue;
    if (query.exchange && t[2] !== query.exchange) continue;
    if (!q) {
      groups[0].push(t);
      continue;
    }
    const sym = t[0].toLowerCase();
    const id = pageSymbol(t[0]).toLowerCase();
    const name = t[1].toLowerCase();
    if (sym === q || id === q) groups[0].push(t);
    else if (sym.startsWith(q) || id.startsWith(q)) groups[1].push(t);
    else if (name.startsWith(q)) groups[2].push(t);
    else if (q.length >= 3 && name.includes(q)) groups[3].push(t);
  }
  const matched = groups.flat();
  const total = matched.length;
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, pages);
  const start = (page - 1) * query.pageSize;
  return { rows: matched.slice(start, start + query.pageSize).map((t) => toRow(t, scanned)), total, page, pages, pageSize: query.pageSize };
}

/** Rows by kind and by exchange, for the header. */
export function directoryCounts(tuples: readonly ListedRowTuple[]): { total: number; byKind: Record<ListedKind, number>; byExchange: Record<string, number> } {
  const byKind = Object.fromEntries(LISTED_KINDS.map((k) => [k, 0])) as Record<ListedKind, number>;
  const byExchange: Record<string, number> = {};
  for (const t of tuples) {
    const kind = KIND_BY_CODE[t[3]] ?? "stock";
    byKind[kind] += 1;
    byExchange[t[2]] = (byExchange[t[2]] ?? 0) + 1;
  }
  return { total: tuples.length, byKind, byExchange };
}

// ------------------------------------------------------------------ the search box

export type SearchKind = "equity" | "crypto" | "fx" | "futures";

/** The search box's answer row; s, n, sec, ind and cap are the shape the box already reads, k says which kind of page. */
export type SearchHit = { s: string; n: string; sec: string; ind: string; cap: number; k?: SearchKind };

/** A market from the board's lists (stocks and funds on the board, coins, currencies, futures). */
export type BoardMarket = { id: string; symbol: string; name: string; kind: SearchKind; group: string };

const BOARD_LABEL: Record<SearchKind, string> = { equity: "Stock", crypto: "Coin", fx: "Currency", futures: "Futures" };

/**
 * The ways people write a currency pair, for a board pair id such as "EURUSD" (debug2, 2026-12-13): "eur/usd",
 * "eur usd", "eur-usd", the Yahoo id "eurusd=x" the site's own addresses use, and for a dollar-based pair such as
 * USDJPY Yahoo's short "jpy=x". The palette sent these to the search and the search found none of them.
 */
export function fxAliases(id: string): string[] {
  const x = String(id ?? "").toLowerCase();
  if (!/^[a-z]{6}$/.test(x)) return [];
  const a = x.slice(0, 3);
  const b = x.slice(3);
  return [`${a}/${b}`, `${a} ${b}`, `${a}-${b}`, `${x}=x`, ...(a === "usd" ? [`${b}=x`] : [])];
}

/**
 * The search box across three sources, in this order inside each match group: the $1B+ stock list (its own order,
 * largest first), the board's markets, then the directory of every listing. Groups: exact symbol, then symbol or
 * name starting with the text, then (three letters or more) name containing it. A market already found earlier is
 * not repeated.
 */
export function searchEverything(
  text: string,
  universe: ReadonlyArray<{ s: string; n: string; sec: string; ind: string; cap: number }>,
  board: readonly BoardMarket[],
  directory: readonly ListedRowTuple[],
  limit = 15,
): SearchHit[] {
  const q = String(text ?? "").trim().toLowerCase().slice(0, 40);
  if (!q) return [];
  const exact: SearchHit[][] = [[], [], []];
  const starts: SearchHit[][] = [[], [], []];
  const within: SearchHit[][] = [[], [], []];
  const place = (source: number, hit: SearchHit, symbols: string[], name: string) => {
    const n = name.toLowerCase();
    if (symbols.some((s) => s === q)) exact[source].push(hit);
    else if (symbols.some((s) => s.startsWith(q)) || n.startsWith(q)) starts[source].push(hit);
    else if (q.length >= 3 && n.includes(q)) within[source].push(hit);
  };
  for (const m of universe) place(0, { s: m.s, n: m.n, sec: m.sec, ind: m.ind, cap: m.cap, k: "equity" }, [m.s.toLowerCase()], m.n);
  for (const m of board) {
    const symbols = [m.id.toLowerCase(), m.symbol.toLowerCase(), ...(m.kind === "fx" ? fxAliases(m.id) : [])];
    place(1, { s: m.id, n: m.name, sec: m.kind === "equity" ? m.group || BOARD_LABEL.equity : m.group === "World stock indexes" || m.group === "Treasury yields" ? m.group : m.group ? `${BOARD_LABEL[m.kind]}: ${m.group}` : BOARD_LABEL[m.kind], ind: "", cap: 0, k: m.kind }, symbols, m.name);
  }
  for (const t of directory) {
    const id = pageSymbol(t[0]);
    const kind = KIND_BY_CODE[t[3]] ?? "stock";
    place(2, { s: id, n: t[1], sec: KIND_LABEL[kind], ind: EXCHANGE_LABEL[t[2]] ?? t[2], cap: 0, k: "equity" }, [t[0].toLowerCase(), id.toLowerCase()], t[1]);
  }
  const out: SearchHit[] = [];
  const seen = new Set<string>();
  for (const hit of [...exact.flat(), ...starts.flat(), ...within.flat()]) {
    const key = `${hit.k ?? "equity"}|${hit.s}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
    if (out.length >= limit) break;
  }
  return out;
}
