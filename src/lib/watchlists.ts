/**
 * Named watchlists, kept in this browser (UI round 5, 2026-12-08). A list is a name and its symbols in the order the
 * reader added them; nothing is sent anywhere. Pure, so the rules are tested in node (watchlists.test.ts). The star on a
 * market page keeps its own list ("pulse-desk-watch"), shown here as the read-only "Starred" list.
 */

export type Watchlist = { id: string; name: string; symbols: string[] };

export const WATCHLISTS_KEY = "pulse-desk-watchlists-v1";
export const MAX_LISTS = 20;
export const MAX_SYMBOLS = 200;

/** A typed symbol made plain: upper case, only the characters a ticker uses (BRK.B, BTC-USD, ^VIX, ES=F). */
export function cleanSymbol(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 20);
}

/** Several symbols typed at once: "aapl, msft  nvda" → ["AAPL", "MSFT", "NVDA"], each once. */
export function parseSymbols(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const s = cleanSymbol(part);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const cleanName = (raw: string) => raw.replace(/\s+/g, " ").trim().slice(0, 40);

export function readWatchlists(raw: string | null | undefined): Watchlist[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: Watchlist[] = [];
    for (const l of parsed) {
      if (!l || typeof l !== "object" || typeof l.id !== "string" || typeof l.name !== "string" || !Array.isArray(l.symbols)) continue;
      const name = cleanName(l.name);
      if (!name || out.some((x) => x.id === l.id)) continue;
      const symbols = [...new Set((l.symbols as unknown[]).map((s) => cleanSymbol(String(s))).filter(Boolean))].slice(0, MAX_SYMBOLS);
      out.push({ id: l.id.slice(0, 40), name, symbols });
    }
    return out.slice(0, MAX_LISTS);
  } catch {
    return [];
  }
}

/** A new list; a name already used gets " 2", " 3"… so two lists never share a name. */
export function createList(lists: readonly Watchlist[], name: string, id: string): Watchlist[] {
  if (lists.length >= MAX_LISTS) return [...lists];
  const base = cleanName(name) || "My list";
  let n = 1;
  let unique = base;
  while (lists.some((l) => l.name.toLowerCase() === unique.toLowerCase())) unique = `${base} ${++n}`;
  return [...lists, { id, name: unique, symbols: [] }];
}

export function renameList(lists: readonly Watchlist[], id: string, name: string): Watchlist[] {
  const clean = cleanName(name);
  if (!clean || lists.some((l) => l.id !== id && l.name.toLowerCase() === clean.toLowerCase())) return [...lists];
  return lists.map((l) => (l.id === id ? { ...l, name: clean } : l));
}

export function deleteList(lists: readonly Watchlist[], id: string): Watchlist[] {
  return lists.filter((l) => l.id !== id);
}

/** Add symbols to a list (each once, in the order given), up to the list's cap. */
export function addSymbols(lists: readonly Watchlist[], id: string, symbols: readonly string[]): Watchlist[] {
  return lists.map((l) => {
    if (l.id !== id) return l;
    const next = [...l.symbols];
    for (const raw of symbols) {
      const s = cleanSymbol(raw);
      if (s && !next.includes(s) && next.length < MAX_SYMBOLS) next.push(s);
    }
    return { ...l, symbols: next };
  });
}

export function removeSymbol(lists: readonly Watchlist[], id: string, symbol: string): Watchlist[] {
  return lists.map((l) => (l.id === id ? { ...l, symbols: l.symbols.filter((s) => s !== symbol) } : l));
}

/**
 * Where a symbol's quote lives on the price board: the board's id for it (coins are "BTC-USD", stocks their symbol).
 * A bare coin symbol ("BTC") finds the coin when no stock has that symbol.
 */
export function boardIdFor<Q extends { id: string; symbol: string; kind: string }>(board: readonly Q[], symbol: string): Q | undefined {
  const s = cleanSymbol(symbol);
  return board.find((q) => q.id.toUpperCase() === s) ?? board.find((q) => q.symbol.toUpperCase() === s && q.kind === "equity") ?? board.find((q) => q.symbol.toUpperCase() === s);
}
