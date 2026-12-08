// The price audit's wider daily sample (assets round 2, owner 2026-12-07: "add more stocks and assets"): besides the
// fixed ten symbols (price-audit.server.ts AUDIT_SAMPLE), each weekday one listing from every world exchange on the
// board and one US listing from each US exchange in the every-listing directory, picked by the day so every row is
// audited in turn. Pure: the server step reads them in ONE more Yahoo request (at most 20 symbols).
//
// Checks on each, with the page's own rules:
//   - change base: the day's change is measured from a real previous close within 25% (price-audit.ts checkChangeBase);
//   - stale label: while the row's exchange is in session (its own hours and holidays, feed-freshness.ts priceAge) the
//     print must be on time; a "late" print is a miss (the row would carry a stale badge, so the label is honest, but
//     the feed is not keeping up);
//   - calendar: when the page's calendar says the exchange is shut, the newest trade must not be from well after its
//     last session ended (a trade then means a holiday or the hours in world-exchanges.ts are wrong).
import { priceAge } from "./feed-freshness.ts";
import { exchangeOfListing, worldLastTradingMoment } from "./world-exchanges.ts";
import { worldAuditSample } from "./world-listings.ts";
import type { AuditRow, Shown } from "./price-audit.ts";

const DAY_MS = 86_400_000;
/** US exchange codes of the directory (listed-directory-data.ts), one stock each a day, plus one fund. */
const US_EXCHANGES = ["Q", "N", "A", "P", "Z"];

/** A row of the every-listing directory: [symbol, name, exchange code, kind code, ETF flag]. */
export type DirectoryTuple = readonly [string, string, string, string, 0 | 1];

/** The Yahoo form of a directory symbol (BRK.B to BRK-B); class shares only, others are skipped by the caller. */
const yahooOf = (s: string) => s.replace(".", "-");

/**
 * The day's wider sample: one listing per world exchange, then one common stock per US exchange and one fund from the
 * directory. Deterministic for a day; at most 20 symbols.
 */
export function wideAuditSample(day: string, directory: readonly DirectoryTuple[]): string[] {
  const seed = Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
  const out = worldAuditSample(day);
  const plain = directory.filter((t) => /^[A-Z]{1,5}(\.[A-B])?$/.test(t[0]));
  for (const ex of US_EXCHANGES) {
    const rows = plain.filter((t) => t[2] === ex && t[3] === "s");
    if (rows.length) out.push(yahooOf(rows[(seed * 31) % rows.length][0]));
  }
  const funds = plain.filter((t) => t[3] === "f");
  if (funds.length) out.push(yahooOf(funds[(seed * 17) % funds.length][0]));
  return [...new Set(out)].slice(0, 20);
}

/** Session label check for one sampled row (see the header). */
export function checkSessionLabel(shown: Shown, now: number): AuditRow {
  const id = shown.id;
  const what = `${id} session label`;
  if (shown.asOf == null) return { id, what, ok: true, check: "label", text: `${id}: no trade time, so the row shows "No print yet".` };
  const age = priceAge(shown.asOf, "equity", now, id);
  if (age.state === "late") return { id, what, ok: false, check: "label", text: `${id}: ${age.text} The row carries a stale badge.` };
  const x = exchangeOfListing(id);
  if (age.state === "closed" && x && x.code !== "TO") {
    const stopped = worldLastTradingMoment(x.code, now);
    if (shown.asOf > stopped + 40 * 60_000) return { id, what, ok: false, check: "calendar", text: `${id}: the page calls ${x.city} shut, but its newest trade is from ${Math.round((shown.asOf - stopped) / 60_000)} minutes after the session the page thinks was its last; a holiday or the hours may be wrong.` };
  }
  return { id, what, ok: true, check: "label", text: `${id}: ${age.state === "closed" ? "market shut, last trade from its last session" : age.text}` };
}
