// kpm151: "How good are these BUYs so far", the short part on the Kalshi and Polymarket tabs. One line a kind: how many are
// on the board now, written down and settled, how many were right and wrong once its test has been judged, and until then
// "too early to say" with the day the answer comes. While a test is open nothing here hints at how it is going. Pure.
import { EDGE_NAMES, hitWords, JUDGE, openState, type AnyEdgeKind, type HitSummary } from "../bet-verdict.ts";
import { GATES } from "../bp13/map.ts";
import type { Written } from "./so-far.server.ts";

export type SoFarRow = { kind: string; name: string; now: number; written: number | null; settled: number; /** The settled count covers both exchanges. */ both?: true; answer: string; past?: string };
export type SoFar = { rows: SoFarRow[]; line: string };

const ORDER: readonly AnyEdgeKind[] = ["fair", "cross", "ladder", "history"];
const NAMES: Partial<Record<AnyEdgeKind, string>> = { fair: "Outside chance beats the price", cross: "Both sides for under a dollar, across the two exchanges", ladder: "An easier question cheaper than a harder one", history: "Bets priced like this won more often before" };
/** The finished replay of the history rule on earlier days (register 2026-12-20-bets7-history-v2-backtest, its control; research/bets9/audit.md). */
export const HISTORY_REPLAY = "Not called a BUY since December 21, 2026: tried on December 2 to 20, both exchanges together, the same rule's 23,521 BUYs lost 2.1¢ a share after fees.";

/** Our own chances on Kalshi: shown as a BUY only after their tests, and when those are first read (bp13/map.ts). */
export function ownLine(today: string): string | null {
  const due = [{ what: "player props", on: GATES.propsOwn.firstOn }, { what: "weather", on: GATES.weatherOwn.firstOn }].filter((x) => x.on >= today);
  return due.length ? `Our own chances are not called a BUY before their first tests are read: ${due.map((x) => `${x.what} on ${dayWords(x.on)}`).join(", ")}.` : null;
}

const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
const n0 = (n: number) => n.toLocaleString("en-US");

/** `own`: when our own forecasts' tests first speak, for the exchange that carries them. */
export function soFar(p: { venue: string; name: string; now: Readonly<Record<string, number>>; written: Written | null; hits: Partial<Record<AnyEdgeKind, HitSummary | null>>; states: Partial<Record<AnyEdgeKind, string | undefined>>; /** The ladder record's own words, kept for both exchanges together (bets6.ts). */ ladderWords?: string | null; own?: string | null; /** kpm180: groups of our own chance whose test passed and that are open now */ passed?: readonly string[]; today: string }): SoFar {
  const rows = ORDER.map((kind): SoFarRow => {
    const h = p.hits[kind], ladder = kind === "ladder" ? (p.ladderWords ?? "") : "";
    // The ladder's words carry a result only once its test is judged.
    const told = ladder !== "" && !/^([\d,]+ graded so far|none graded yet)$/.test(ladder);
    const open = kind === "ladder" ? !told : openState(p.states[kind]);
    const settled = kind === "ladder" ? Number(/^([\d,]+) graded/.exec(ladder)?.[1]?.replace(/,/g, "") ?? 0) : (h?.graded ?? 0);
    const answer = open
      ? p.today < JUDGE.on ? `Too early to say: the answer comes on ${dayWords(JUDGE.on)}` : "Its test is due and has not been read yet"
      : told ? `Tested: ${ladder}` : h && h.graded ? `${n0(h.hits)} right, ${n0(h.graded - h.hits)} wrong: ${hitWords(h).replace(/^[\d,]+ graded, /, "")}` : `Tested: ${p.states[kind]}`;
    return { kind, name: NAMES[kind] ?? EDGE_NAMES[kind], now: p.now[kind] ?? 0, written: p.written ? (p.written[p.venue]?.[kind] ?? 0) : null, settled, ...(kind === "ladder" ? { both: true as const } : {}), answer, ...(kind === "history" ? { past: HISTORY_REPLAY } : {}) };
  });
  const total = Object.values(p.now).reduce((a, b) => a + b, 0), judged = rows.some((r) => !r.answer.startsWith("Too early") && !r.answer.startsWith("Its test is due"));
  return { rows, line: `BUYs on ${p.name} now: ${n0(total)}. ${judged ? "Right and wrong are given for each kind whose test has been read." : p.passed?.length ? `Only BUYs by our own chance (${p.passed.join(", ")}) come from a kind that passed its test. No kind in the list below has a finished test yet.` : "No kind has a finished test yet, so none is shown to be right more often than its price says."}${p.own ? ` ${p.own}` : ""}` };
}
