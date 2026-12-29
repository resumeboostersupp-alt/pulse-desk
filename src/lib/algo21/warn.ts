// algo21 item 5: the calendar says two weeks ahead when a look has no judge that runs, for looks on a date and looks read at
// a count. Pure. A judge runs when the look route reads the entry (and its switch, where it has one, is on) or when a
// named function that a route, a step or a script calls gives the verdict (algo11/judges.ts judgedBy).

export const warnRule = { days: 14 } as const;
export type Due = { id: string; /** the day of the look: the entry's date, or the day its count is expected */ date: string; by: "date" | "count" };
export type Judge = { runs: boolean; why: string };
export type Unjudged = Due & { daysLeft: number; why: string };
const DAY = 86_400_000;

/** The looks due within two weeks, or overdue, that no running judge will read; the nearest first, an entry once. */
export function unjudged(looks: readonly Due[], judgeOf: (id: string) => Judge, today: string): Unjudged[] {
  const out = new Map<string, Unjudged>();
  for (const l of [...looks].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const daysLeft = Math.round((Date.parse(l.date) - Date.parse(today)) / DAY);
    if (!(daysLeft <= warnRule.days) || out.has(l.id)) continue;
    const j = judgeOf(l.id);
    if (!j.runs) out.set(l.id, { ...l, daysLeft, why: j.why });
  }
  return [...out.values()];
}

/** Who reads an entry, from the look route's answer, the switch and the list of other judges. */
export function judgeFinder(route: ReadonlySet<string>, switched: ReadonlySet<string>, on: ReadonlySet<string>, elsewhere: ReadonlySet<string>): (id: string) => Judge {
  return (id) =>
    switched.has(id) && !on.has(id) ? { runs: false, why: "its judge is built but switched off" }
    : route.has(id) || elsewhere.has(id) ? { runs: true, why: "" }
    : { runs: false, why: "no judge is built" };
}

/** The daily check's one line. Null: the list could not be worked out. */
export function warnItem(looks: readonly Unjudged[] | null): { level: "green" | "amber"; text: string } {
  if (!looks) return { level: "amber", text: "Whether every test due in the next two weeks has something to read it could not be worked out." };
  if (!looks.length) return { level: "green", text: "Every test due in the next two weeks has something to read it." };
  const one = looks.length === 1;
  const named = looks.slice(0, 6).map((l) => `${l.id} (${l.by === "count" ? "about " : ""}${l.date}: ${l.why})`).join("; ");
  return { level: "amber", text: `${looks.length} ${one ? "test is" : "tests are"} due within two weeks with nothing to read ${one ? "it" : "them"}: ${named}${looks.length > 6 ? `; and ${looks.length - 6} more` : ""}.` };
}
