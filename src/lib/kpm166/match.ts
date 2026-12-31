// kpm166: one question set beside the lists by both programs. A line stands only where they name the same game and side. Pure.
import type { Codes } from "../algo28/lists.ts";
import { ORDER, type GameLine } from "./lines.ts";
import { matchA } from "./match-a.ts";
import { matchB } from "./match-b.ts";
import type { GameQ, Side } from "./question.ts";

export type Found = { line: GameLine; side: Side };
export type Verdict = { found: Found } | { no: string } | { unsure: string };
/** The lists by source, best first: one game is on several of them, and they are never mixed. */
export function bySource(lines: readonly GameLine[]): GameLine[][] {
  const by = new Map<string, GameLine[]>();
  for (const l of lines) by.set(l.source, [...(by.get(l.source) ?? []), l]);
  return [...by.values()].sort((x, y) => ORDER[x[0].source] - ORDER[y[0].source]);
}
export function matchBoth(q: GameQ, sources: readonly (readonly GameLine[])[], codes: ReadonlyMap<string, Codes>): Verdict {
  let why: Verdict = { unsure: "on none of the lists" };
  for (const lines of sources) {
    const a = matchA(q, lines), b = matchB(q, lines, codes);
    if ("no" in a && "no" in b) return { no: a.no };
    if ("line" in a && "line" in b) {
      if (a.line === b.line && a.side === b.side) return { found: { line: lines[a.line], side: a.side } };
      return { unsure: "the two programs name different sides" };
    }
    if ("line" in a !== "line" in b) why = { unsure: "only one program finds it" };
    else if ("unsure" in a && a.unsure !== "on none of the lists" && "unsure" in why && why.unsure === "on none of the lists") why = a;
  }
  return why;
}
