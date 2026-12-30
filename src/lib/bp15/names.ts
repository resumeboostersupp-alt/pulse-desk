// bp15: how well the school-name matcher (outside/college-hoops.ts schoolOf) does on labelled names. Pure.
// A label is a name as an exchange writes it and the school it stands for, in the words of the team list in use; null
// means the list holds no such school, so any answer is wrong. The bar was set before any source's list was seen.
import { normSchool, schoolForms, schoolOf } from "../outside/college-hoops.ts";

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

/**
 * algo13: the school a Kalshi outcome names, for a stored chance. Kalshi writes the school alone ("Kansas St."), so no word
 * may be left over: "Southern Virginia" is not Southern and "St. Thomas (FL)" is not St. Thomas. One school or none.
 */
export function schoolNamed(name: string, teams: readonly string[]): string | null {
  return schoolsNamed([name], teams).get(name) ?? null;
}
const whole = (s: string) => s.split(" ").map((w, i) => (i > 0 && w === "st" ? "state" : w)).join(" ");
/** The same for many names at once (algo28): each school's forms are worked out once, not once a name. */
export function schoolsNamed(names: readonly string[], teams: readonly string[]): Map<string, string> {
  const by = new Map<string, Set<string>>();
  for (const t of new Set(teams)) for (const f of schoolForms(t)) by.set(whole(f), (by.get(whole(f)) ?? new Set<string>()).add(t));
  return new Map(names.flatMap((n) => {
    const want = whole(normSchool(n));
    const hit = want ? [...(by.get(want) ?? [])] : [];
    return hit.length === 1 ? [[n, hit[0]] as [string, string]] : [];
  }));
}
