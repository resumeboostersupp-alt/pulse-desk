// The US listing master's flags and its day-to-day changes (feeds round 4, 2026-12-08; the data half of the
// "every US-listed security" brief). Pure: no request, no database.
//
// SOURCE. The two symbol directory files the collector already reads once a day from www.nasdaqtrader.com
// (symbol-master.ts; the same host as the trading-halts reader, one reader per host, not api.nasdaq.com and not on the
// refused list). No extra request: the flags and the diff are worked out from the same two texts.
//
// FLAGS, per symbol, as short letters (only flagged symbols are kept, so the stored list stays small):
//   w  when-issued (trading before the security is issued: "#" or ".WI" on the symbol, or "When Issued" in its name)
//   D  deficient (Nasdaq "Financial Status": below a continued-listing standard)
//   E  delinquent (late on a required filing)
//   Q  bankrupt
//   (Nasdaq's G, H, J, K are the combinations: G = D+Q, H = D+E, J = E+Q, K = D+E+Q; kept as their parts.)
// Test issues are dropped from the list itself (symbol-master.ts); their count is kept.
//
// CHANGES. Yesterday's stored list against today's: a symbol that appears is "listed", one that disappears is
// "delisted", a changed name or exchange is "renamed" / "moved". A ticker change shows in the files as one symbol
// leaving and another arriving the same day with the same name, exchange and kind: that pair is written as ONE
// "ticker-change" row on the new symbol (detail.from) and one on the old (detail.to), so history can be joined across
// it. A day whose two lists differ by more than MAX_CHANGE_SHARE is not written (a cut-off or malformed file must
// never be recorded as thousands of delistings); the stored list is not replaced by a short file either
// (MIN_DIRECTORY_ROWS in symbol-master.ts).
import type { ListedRow } from "./symbol-master.ts";

export type ListingFlags = { flags: Record<string, string>; testIssues: number; whenIssued: number; deficient: number; delinquent: number; bankrupt: number };

const STATUS_PARTS: Record<string, string> = { D: "D", E: "E", Q: "Q", G: "DQ", H: "DE", J: "EQ", K: "DEQ" };
const WHEN_ISSUED_NAME = /\bwhen[- ]issued\b/i;
const WHEN_ISSUED_SYMBOL = /(#|\.WI|\$WI)$/i;

function pipeRows(text: unknown): Array<Record<string, string>> {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((line) => line.trim());
  const head = (lines.shift() ?? "").split("|");
  const out: Array<Record<string, string>> = [];
  for (const line of lines) {
    if (/^File Creation Time/i.test(line)) continue;
    const cells = line.split("|");
    out.push(Object.fromEntries(head.map((h, i) => [h.trim(), (cells[i] ?? "").trim()])));
  }
  return out;
}

/** The flags of both files' listings. A symbol in both files keeps the first file's flags (as the list does). */
export function listingFlags(nasdaqText: unknown, otherText: unknown): ListingFlags {
  const flags: Record<string, string> = {};
  let testIssues = 0;
  const note = (symbol: string, letters: string) => {
    if (!letters || flags[symbol] != null) return;
    flags[symbol] = [...new Set(letters.split(""))].join("");
  };
  for (const r of pipeRows(nasdaqText)) {
    const symbol = r["Symbol"];
    if (!symbol) continue;
    if (r["Test Issue"] !== "N") { testIssues++; continue; }
    note(symbol, `${WHEN_ISSUED_NAME.test(r["Security Name"] ?? "") ? "w" : ""}${STATUS_PARTS[r["Financial Status"] ?? ""] ?? ""}`);
  }
  for (const r of pipeRows(otherText)) {
    const symbol = r["ACT Symbol"];
    if (!symbol) continue;
    if (r["Test Issue"] !== "N") { testIssues++; continue; }
    note(symbol, WHEN_ISSUED_NAME.test(r["Security Name"] ?? "") || WHEN_ISSUED_SYMBOL.test(symbol) || WHEN_ISSUED_SYMBOL.test(r["CQS Symbol"] ?? "") ? "w" : "");
  }
  const count = (letter: string) => Object.values(flags).filter((f) => f.includes(letter)).length;
  return { flags, testIssues, whenIssued: count("w"), deficient: count("D"), delinquent: count("E"), bankrupt: count("Q") };
}

export type ListingEvent = {
  symbol: string;
  event: "listed" | "delisted" | "ticker-change" | "renamed" | "moved";
  detail: { name?: string; exchange?: string; kind?: string; from?: string; to?: string; was?: string };
};

/** A day's lists may differ by at most this share of the smaller one before the diff is taken as a bad file. */
export const MAX_CHANGE_SHARE = 0.05;

/** Yesterday's rows against today's. `tooMany` is set (and no events returned) when the files look wrong. */
export function diffListings(prev: readonly ListedRow[], next: readonly ListedRow[]): { events: ListingEvent[]; tooMany: boolean; added: number; removed: number } {
  const before = new Map(prev.map((r) => [r[0], r]));
  const after = new Map(next.map((r) => [r[0], r]));
  const added = next.filter((r) => !before.has(r[0]));
  const removed = prev.filter((r) => !after.has(r[0]));
  const floor = Math.max(1, Math.min(prev.length, next.length));
  if (!prev.length || (added.length + removed.length) / floor > MAX_CHANGE_SHARE) return { events: [], tooMany: prev.length > 0, added: added.length, removed: removed.length };
  const events: ListingEvent[] = [];
  // A ticker change: one leaves, one arrives, same name + exchange + kind, and the pairing is unambiguous.
  const key = (r: ListedRow) => `${r[1].toLowerCase()}|${r[2]}|${r[3]}`;
  const goneBy = new Map<string, ListedRow[]>();
  for (const r of removed) goneBy.set(key(r), [...(goneBy.get(key(r)) ?? []), r]);
  const newBy = new Map<string, ListedRow[]>();
  for (const r of added) newBy.set(key(r), [...(newBy.get(key(r)) ?? []), r]);
  const paired = new Set<string>();
  for (const [k, arrivals] of newBy) {
    const leavers = goneBy.get(k) ?? [];
    if (arrivals.length !== 1 || leavers.length !== 1) continue;
    const [to, from] = [arrivals[0], leavers[0]];
    events.push({ symbol: to[0], event: "ticker-change", detail: { from: from[0], name: to[1], exchange: to[2], kind: to[3] } });
    events.push({ symbol: from[0], event: "ticker-change", detail: { to: to[0], name: from[1], exchange: from[2], kind: from[3] } });
    paired.add(to[0]).add(from[0]);
  }
  for (const r of added) if (!paired.has(r[0])) events.push({ symbol: r[0], event: "listed", detail: { name: r[1], exchange: r[2], kind: r[3] } });
  for (const r of removed) if (!paired.has(r[0])) events.push({ symbol: r[0], event: "delisted", detail: { name: r[1], exchange: r[2], kind: r[3] } });
  for (const r of next) {
    const was = before.get(r[0]);
    if (!was) continue;
    if (was[2] !== r[2]) events.push({ symbol: r[0], event: "moved", detail: { was: was[2], exchange: r[2], name: r[1] } });
    else if (was[1] !== r[1]) events.push({ symbol: r[0], event: "renamed", detail: { was: was[1], name: r[1] } });
  }
  events.sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : a.event < b.event ? -1 : 1));
  return { events, tooMany: false, added: added.length, removed: removed.length };
}

/** One line for the run log. */
export function diffNote(d: { events: ListingEvent[]; tooMany: boolean; added: number; removed: number }): string {
  if (d.tooMany) return `changes not recorded: ${d.added} new and ${d.removed} gone in one day looks like a bad file`;
  const n = (e: ListingEvent["event"]) => d.events.filter((x) => x.event === e).length;
  return `${n("listed")} listed, ${n("delisted")} delisted, ${n("ticker-change") / 2} ticker changes, ${n("renamed")} renamed, ${n("moved")} moved exchange`;
}
