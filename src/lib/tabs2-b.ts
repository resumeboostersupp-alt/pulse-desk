// tabs2 stage B (research/tabs2-review.md items 9-12): pure rules for phone columns, the Glossary's jump row, the
// Track record's phone rows and the "Related" row on tabs that ended in themselves. Display only. Tested in
// tabs2-b.test.ts.

// ------------------------------------------------------------------ 9. Crypto developer activity on a phone

/** The columns a phone keeps beside the coin (the rest one press away): the score and its trend. */
export const CRYPTO_DEV_PHONE_COLS: ReadonlySet<string> = new Set(["score", "trend"]);
/** The class a column's cells take: hidden below 640 px unless kept or the reader asked for every column. */
export const phoneColClass = (id: string, all: boolean, keep: ReadonlySet<string> = CRYPTO_DEV_PHONE_COLS): string => (all || keep.has(id) ? "" : "hidden sm:table-cell");

// ------------------------------------------------------------------ 10. Glossary: a row that jumps to each group

/** The anchor of a glossary group ("Price and volume" → "glossary-price-and-volume"). */
export const glossaryAnchor = (group: string): string => `glossary-${group.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

// ------------------------------------------------------------------ 11. Track record: long tables on a phone

/** Rows a record table shows on a phone before "Show all". */
export const RECORD_PHONE_ROWS = 8;

// ------------------------------------------------------------------ 12. The Related row

/** Where a reader goes next from a tab that otherwise ends in itself: two to four pages, never itself. */
export const RELATED: Readonly<Record<string, readonly string[]>> = {
  spikes: ["exploder", "screener", "live"],
  events: ["live", "options", "congress"],
  options: ["congress", "events", "equity"],
  congress: ["options", "events", "equity"],
  funds: ["congress", "options", "equity"],
  cryptodev: ["crypto", "events"],
  plays: ["works", "windows", "screener"],
  picks: ["works", "windows", "screener"],
  portfolio: ["works", "challenge", "windows"],
  challenge: ["works", "portfolio", "record"],
  windows: ["works", "screener", "exploder"],
  board: ["works", "windows", "record"],
  swing: ["windows", "exploder", "screener"],
  dividends: ["screener", "equity", "works"],
  setups: ["screener", "windows", "exploder"],
  econ: ["futures", "fx", "politics"],
  macro: ["econ", "futures", "fx"],
  politics: ["kalshi", "econ"],
  desk: ["equity", "events", "windows"],
  holdings: ["desk", "events", "windows"],
  sources: ["record", "works", "changelog"],
  changelog: ["sources", "record"],
  glossary: ["today", "works"],
  works: ["record", "report", "windows"],
  record: ["works", "report", "sources"],
};

export const relatedOf = (tab: string): readonly string[] => RELATED[tab] ?? [];
