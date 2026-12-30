// charts-d (owner 2026-12-14: "continue upgrading all of our charts and buy signals and indicators to identify the
// best opportunities"): the days a site list named this stock, read from what the lists already wrote down, so a
// reader sees on the price chart why a stock is on a list. Pure: the server half (the "signals" source in
// chart-catalysts.server.ts) hands in the stored rows; this file picks out the stock's days and words each one with
// the list's tested status. Display only: no new figure, no new test, and a marker is a date, not advice.
//
// Stores read (all written before any outcome, by the lists' own forward records):
// - estimates kind "picks-buy" / "picks-avoid": one row per stock per month (subject = the symbol).
// - estimates kind "exploder-pick": one row per stock per session (subject = the symbol).
// - estimates kind "swing-setups-day": one row per session; detail.rows = [symbol, family, close, atr, sector].
// - estimates kind "explosive-board-day": one row per session; detail.arm = [symbol, band, price] (all three parts).
// - small_deals: the stored 8-K deal filings (filed day, form, class).

import { testedOn } from "./sig24/tested-on.ts";
import { FAMILIES } from "./swing-rules.ts";
import { BAND_WORDS, type Band } from "./explosive-board.ts";

/** Register ids of the tests each list is judged by (checked against the lists' own constants in the test). */
export const SIGNAL_REGISTER = {
  picksHistory: "2026-12-02-picks-engine",
  swingHistory: "2026-12-08-swing-setups-history",
  exploderForward: "2026-12-02-exploder-score-forward",
  boardForward: "2026-12-08-explosive-board-forward-v2",
} as const;

export const SIGNAL_KINDS = {
  picksBuy: "picks-buy",
  picksAvoid: "picks-avoid",
  exploder: "exploder-pick",
  swing: "swing-setups-day",
  board: "explosive-board-day",
} as const;

/** Kinds stored one row per stock (subject = the symbol). */
export const PER_STOCK_KINDS: readonly string[] = [SIGNAL_KINDS.picksBuy, SIGNAL_KINDS.picksAvoid, SIGNAL_KINDS.exploder];
/** Kinds stored one row per session with a list of [symbol, ...] rows; the JSON path of that list. */
export const DAY_LIST_PATH: Readonly<Record<string, string>> = { [SIGNAL_KINDS.swing]: "rows", [SIGNAL_KINDS.board]: "arm" };

export type SignalRow = { kind: string; subject: string; slot: string; madeAt: string | null; list?: unknown; detail?: unknown };
export type DealRow = { filed: string; form: string; cls: string; confidence?: string | null; counterparty?: string | null; accession?: string | null };

/** The tested status words each list carries, from the results the site already holds (handed in, so this stays pure). */
export type SignalStatus = { picks: string; swing: string; exploder: string; board: string; deals: string };

export type SignalMark = { id: string; date: string; type: string; title: string; detail: string; source: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (s: string | null | undefined): string | null => {
  if (!s) return null;
  const d = String(s).slice(0, 10);
  return DAY.test(d) ? d : null;
};
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

const FAMILY_WORD: Record<string, string> = Object.fromEntries(FAMILIES.map((f) => [f.id, f.name.toLowerCase()]));

/**
 * The stock's marks from the stored rows, one per list per day, oldest first. Rows naming another stock are ignored
 * (the server filters too; this is the check). A month's Picks row is drawn on the day it was written.
 */
export function signalMarks(symbolIn: string, rows: readonly SignalRow[], deals: readonly DealRow[], status: SignalStatus): SignalMark[] {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const out = new Map<string, SignalMark>();
  const put = (m: SignalMark) => {
    if (!out.has(m.id)) out.set(m.id, m);
  };
  for (const r of rows) {
    const d = obj(r.detail);
    if (r.kind === SIGNAL_KINDS.picksBuy || r.kind === SIGNAL_KINDS.picksAvoid) {
      if (String(r.subject).toUpperCase() !== symbol) continue;
      const date = dayOf(r.madeAt) ?? (/^\d{4}-\d{2}$/.test(r.slot) ? `${r.slot}-01` : dayOf(r.slot));
      if (!date) continue;
      const buy = r.kind === SIGNAL_KINDS.picksBuy;
      const month = typeof d.month === "string" ? d.month : r.slot;
      put({ id: `signal:${r.kind}:${date}`, date, type: buy ? "Picks: buy list" : "Picks: avoid list", title: `On the Picks ${buy ? "buy" : "avoid"} list for ${month}`, detail: status.picks, source: "The Picks tab's monthly record (written before the month's outcome)" });
    } else if (r.kind === SIGNAL_KINDS.exploder) {
      if (String(r.subject).toUpperCase() !== symbol) continue;
      const date = dayOf(r.slot);
      if (!date) continue;
      const rank = typeof d.rank === "number" ? ` (rank ${d.rank})` : "";
      put({ id: `signal:${r.kind}:${date}`, date, type: "Exploder score", title: `Named by the exploder score${rank}`, detail: status.exploder, source: "The exploder score's daily forward record" });
    } else if (r.kind === SIGNAL_KINDS.swing || r.kind === SIGNAL_KINDS.board) {
      const date = dayOf(r.slot);
      if (!date) continue;
      const list = Array.isArray(r.list) ? r.list : Array.isArray(d[DAY_LIST_PATH[r.kind]]) ? (d[DAY_LIST_PATH[r.kind]] as unknown[]) : [];
      const hit = list.find((x) => Array.isArray(x) && String(x[0]).toUpperCase() === symbol) as unknown[] | undefined;
      if (!hit) continue;
      if (r.kind === SIGNAL_KINDS.swing) {
        const fam = typeof hit[1] === "string" ? (FAMILY_WORD[hit[1]] ?? hit[1]) : null;
        put({ id: `signal:${r.kind}:${date}`, date, type: "Swing setup", title: `On the Swing setups list${fam ? `: ${fam}` : ""}`, detail: status.swing, source: "The Swing tab's daily record" });
      } else {
        const band = typeof hit[1] === "string" ? ` (price band: ${BAND_WORDS[hit[1] as Band] ?? hit[1]})` : "";
        put({ id: `signal:${r.kind}:${date}`, date, type: "Explosive board", title: `On the Explosive board with all three parts present${band}`, detail: status.board, source: "The Explosive tab's daily record" });
      }
    }
  }
  for (const x of deals) {
    const date = dayOf(x.filed);
    if (!date) continue;
    const who = x.counterparty ? ` with ${x.counterparty}` : "";
    put({ id: `signal:deal:${date}:${x.accession ?? x.form}`, date, type: "Deal filing", title: `Deal filing (${x.form}, read as ${x.cls}${x.confidence ? `, ${x.confidence} confidence` : ""})${who}`, detail: status.deals, source: "SEC EDGAR filings, the site's stored deal reader" });
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** The status words from the results the site holds (verdict strings handed in by the server half). */
export function signalStatus(x: { picksBuy: string | null; picksAvoid: string | null; swing: string | null; boardVerdict?: string | null }): SignalStatus {
  const said = (v: string | null | undefined) => (v ? v.toLowerCase() : "not yet run");
  return {
    picks: `Tested on history (register ${SIGNAL_REGISTER.picksHistory}): buy list ${said(x.picksBuy)}, avoid list ${said(x.picksAvoid)}. Its forward record keeps running.`,
    swing: `Tested on history (register ${SIGNAL_REGISTER.swingHistory}): ${said(x.swing)}. ${testedOn("swing").short} Its forward record keeps running.`,
    exploder: `Being tested forward (register ${SIGNAL_REGISTER.exploderForward}); its running record is on the Explosive tab.`,
    board: `Being tested forward (register ${SIGNAL_REGISTER.boardForward})${x.boardVerdict ? `: ${x.boardVerdict.toLowerCase()} so far` : ""}; its running record is on the Explosive tab.`,
    deals: "Untested: the deal reader's class is a description, not a signal.",
  };
}
