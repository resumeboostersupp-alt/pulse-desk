// One module for how each vendor spells a US ticker (datafound stage B, defect D7). About 27 inline dot/dash conversions
// live in the code today with one real conflict: a unit like AAC.U became AAC-UN on one path (listed-directory.ts
// pageSymbol) and AAC-U on another (symbol-master.ts yahooSymbol). The inline copies stay where they are (their owners
// migrate later); symbols.test.ts pins each against this module and names where they differ.
//
// Input is the exchange's own spelling as the listing master writes it (Nasdaq Trader files): a class after a dot
// (BRK.B), units/warrants/rights after a dot (AAC.U, AAC.WS, AAC.R), a preferred series after "$" (ABR$D). Pure.

/** The exchange's spelling, cleaned: upper case, trimmed; a dash spelling (BRK-B) is turned back into a dot. */
export function toExchange(symbol: string): string {
  const s = String(symbol ?? "").trim().toUpperCase();
  const pref = s.match(/^([A-Z0-9]+)-P([A-Z]?)$/);
  if (pref) return `${pref[1]}$${pref[2]}`;
  const unit = s.match(/^([A-Z0-9]+)-(UN|WT|RI)$/);
  if (unit) return `${unit[1]}.${unit[2] === "UN" ? "U" : unit[2] === "WT" ? "WS" : "R"}`;
  return s.replace(/-/g, ".");
}

/** Yahoo (and the site's own page ids): BRK.B -> BRK-B, ABR$D -> ABR-PD, AAC.U -> AAC-UN, AAC.WS -> AAC-WT, AAC.R -> AAC-RI. */
export function toYahoo(symbol: string): string {
  const s = toExchange(symbol);
  const pref = s.match(/^([A-Z0-9]+)\$([A-Z]?)$/);
  if (pref) return `${pref[1]}-P${pref[2]}`;
  const dot = s.match(/^([A-Z0-9]+)\.([A-Z]+)$/);
  if (dot) {
    const tail = dot[2] === "U" ? "UN" : dot[2] === "W" || dot[2] === "WS" ? "WT" : dot[2] === "R" ? "RI" : dot[2];
    return `${dot[1]}-${tail}`;
  }
  return s;
}

/** The site's page id is Yahoo's spelling. */
export const toPage = toYahoo;

/** The SEC's ticker list: dots become dashes (BRK.B -> BRK-B); null for a spelling the SEC list never holds. */
export function toSec(symbol: string): string | null {
  const s = toExchange(symbol).replace(/\./g, "-");
  return /^[A-Z0-9][A-Z0-9-]{0,11}$/.test(s) ? s : null;
}

/** Alpaca: a class with a dot (BRK.B); null for what it cannot take (units, warrants, rights, preferreds). */
export function toAlpaca(symbol: string): string | null {
  const s = toExchange(symbol);
  return /^[A-Z]{1,5}(\.[A-Z])?$/.test(s) && !/\.(U|R|W|WS)$/.test(s) ? s : null;
}

/** Marketstack's US spelling: a class with a dot (BRK.B), as its ticker list writes it; null for a preferred. */
export function toMarketstack(symbol: string): string | null {
  const s = toExchange(symbol);
  return s.includes("$") ? null : s;
}

/** Tiingo: lower case with a dash (brk-b), as its supported-tickers file writes it. */
export function toTiingo(symbol: string): string | null {
  const s = toExchange(symbol);
  return s.includes("$") ? null : s.replace(/\./g, "-").toLowerCase();
}

/** What a spelling is, from its shape alone (the master's kind code is the authority when there is one). */
export function shapeKind(symbol: string): "class" | "unit" | "warrant" | "right" | "preferred" | "plain" {
  const s = toExchange(symbol);
  if (s.includes("$")) return "preferred";
  const tail = s.match(/\.([A-Z]+)$/)?.[1];
  if (!tail) return "plain";
  return tail === "U" ? "unit" : tail === "W" || tail === "WS" ? "warrant" : tail === "R" ? "right" : "class";
}
