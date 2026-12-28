// bp15: how well the school-name matcher (outside/college-hoops.ts schoolOf) does on labelled names. Pure.
// A label is a name as an exchange writes it and the school it stands for, in the words of the team list in use; null
// means the list holds no such school, so any answer is wrong. The bar was set before any source's list was seen.
import { schoolOf } from "../outside/college-hoops.ts";

export type NameLabel = { name: string; school: string | null };
export type NameScore = { n: number; right: number; missed: string[]; wrong: Array<{ name: string; school: string | null; got: string }>; pass: boolean };

/** Ready: no wrong school at all, 98% found, on 300 names or more. A miss costs a game; a wrong school scores a false one. */
export const NAMES_BAR = { names: 300, wrong: 0, found: 0.98 } as const;

export function scoreNames(labels: readonly NameLabel[], teams: readonly string[]): NameScore {
  const list = [...teams];
  const out: NameScore = { n: labels.length, right: 0, missed: [], wrong: [], pass: false };
  for (const l of labels) {
    const got = schoolOf(l.name, list);
    if (got === l.school) out.right += 1;
    else if (got == null) out.missed.push(l.name);
    else out.wrong.push({ ...l, got });
  }
  out.pass = out.n >= NAMES_BAR.names && out.wrong.length <= NAMES_BAR.wrong && out.right / out.n >= NAMES_BAR.found;
  return out;
}

/** The names no school (or more than one) answers to, for labelling by hand once the source's team list is known. */
export const unmatched = (names: readonly string[], teams: readonly string[]): string[] => [...new Set(names)].filter((n) => schoolOf(n, [...teams]) == null).sort();
