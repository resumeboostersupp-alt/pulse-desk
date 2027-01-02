// proof2 (register 2027-01-01-proof1-what-happened-to-our-picks): from both programs' answers to the kept result file. Pure.
// Percent moves by pick and counts by list; no price, no average, no word of pass or fail.
import { LINE, WINDOWS as SESSIONS, type Followed, type Row, type Span, type Window } from "../proof1/after.ts";
import { listOf, PROOF_ID, WINDOWS } from "../proof1/lists.ts";
import { BACKGROUND, type PickRow } from "./input.ts";

export type Answer = { picks: Followed[]; table: Record<string, Record<Window, Row>> };
/** Where two answers are not the same: figures may be 0.000000001 apart, everything else not at all. */
export function differences(a: unknown, b: unknown, at = "", out: string[] = []): string[] {
  if (typeof a === "number" && typeof b === "number") { if (!(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)))) out.push(`${at}: ${a} and ${b}`); }
  else if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], at ? `${at}.${k}` : k, out);
  } else if (a !== b) out.push(`${at}: ${JSON.stringify(a)} and ${JSON.stringify(b)}`);
  return out;
}

const pct = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 10);
/**
 * A window in letters. First: O over, E too early, Q over with a price in doubt. Then, as they apply: u went up that far, d fell that far,
 * p fell by the same number of percent, 1 up came first, 2 down came first, g gave it back, s stopped trading, z and nobody knows why.
 */
export const letters = (w: Span): string => [!w.over ? "E" : w.doubt ? "Q" : "O", w.up && "u", w.down && "d", w.plainDown && "p", w.first === "up" ? "1" : w.first === "down" && "2", w.gaveBack && "g", w.stopped && "s", w.nothing && "z"].filter(Boolean).join("");

export type ListResult = { list: string; name: string; seen: "shown" | "background"; openTests: readonly string[]; table: Record<Window, Row> };
export const COLUMNS = ["list", "stock", "first session on the list", "already there when the list was first kept", "state", "bought on", "at", "best %", "best on", "worst %", "worst on", "newest %", "newest on", "left the exchanges", "in doubt", "windows 1, 5, 21, 63: [letters, % at the end]"] as const;
export function makeResult(o: { through: string; readAt: string; rows: readonly PickRow[]; answer: Answer; unsettled: number }) {
  const { answer: a, rows } = o;
  if (rows.length !== a.picks.length) throw new Error("picks and answers are not the same number");
  const lists = Object.entries(a.table).map(([list, table]): ListResult => {
    const id = list.replace(BACKGROUND, ""), l = listOf(id), behind = list.endsWith(BACKGROUND) || l?.seen === "background";
    return { list, name: l?.name ?? WINDOWS.name, seen: behind ? "background" : "shown", openTests: l?.tests ?? WINDOWS.tests, table };
  }).sort((x, y) => Number(x.seen === "background") - Number(y.seen === "background"));
  const place = new Map(lists.map((l, i) => [l.list, i]));
  return {
    registerId: PROOF_ID, verdict: "descriptive record, no pass or fail", through: o.through, readAt: o.readAt, unsettledDays: o.unsettled,
    read: "Without like stocks beside it: means nothing yet. Rises and falls are counted by marks of the same size, from the first price after the list was up. Lists are never added together.",
    marks: SESSIONS.map((h) => ({ sessions: h, up: pct(LINE[h]), down: pct(1 / (1 + LINE[h]) - 1) })), lists, columns: COLUMNS,
    picks: a.picks.map((p, i) => [
      place.get(p.list)!, p.symbol, rows[i].day, rows[i].alreadyThere ? 1 : 0, p.state, p.start?.day ?? null, p.start?.at ?? null, pct(p.best?.[0] ?? null), p.best?.[1] ?? null, pct(p.worst?.[0] ?? null), p.worst?.[1] ?? null,
      pct(p.newest?.[0] ?? null), p.newest?.[1] ?? null, p.gone, p.doubt, p.windows ? SESSIONS.map((h) => [letters(p.windows![h]), pct(p.windows![h].end[0])]) : null,
    ]),
  };
}
/** The note's table: rises and falls side by side. */
export function markdown(lists: readonly ListResult[], h: Window): string {
  const head = `| List | Seen | Picks | Old enough | Exploded up | Exploded down | Both | Neither | Gave it back | Stopped trading | Too early | In doubt | Could not be bought |`;
  return [head, head.replace(/[^|]+/g, "---"), ...lists.map(({ name, seen, table: { [h]: r } }) => `| ${name} | ${seen} | ${r.picks} | ${r.n} | ${r.up} | ${r.down} | ${r.both} | ${r.neither} | ${r.gaveBack} | ${r.stopped} | ${r.tooEarly + r.waiting} | ${r.doubt} | ${r.notBought} |`)].join("\n");
}
