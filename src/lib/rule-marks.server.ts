// kpm5 item 3: "name and rule differ" (bet-terms.ts clashes) for any listings a page shows, from stored rows only: the
// marks the market's own line has had since kpm4, for Best bets, the event cards and the Questions list. One read by key.
import type { Sql } from "./db.ts";
import { clashes, runsTo, storedTerms } from "./bet-terms.ts";
import { closeIsStart } from "./plain/bet-terms-words.ts";

/** `clash`: where a listing's name and its rule say different things, in whole sentences. `starts`: its stated end is when the event starts (Polymarket's games), not when it ends. */
export type RuleMark = { clash?: string[]; starts?: true; /** kpm195: the rule's own last day, where it runs on past the stated end. */ until?: string };

/** The marks of each listing, by "venue|id"; only listings with one. A failed read is an empty map. */
export async function ruleMarks(sql: Sql, items: ReadonlyArray<{ venue: string; id: string }>): Promise<Map<string, RuleMark>> {
  const out = new Map<string, RuleMark>();
  const want = [...new Map(items.filter((x) => x.id).map((x) => [`${x.venue}|${x.id}`, x])).values()].slice(0, 600);
  if (!want.length) return out;
  const rows = (await sql
    .query(`select r.venue, r.id, r.rule, to_jsonb(r)->'terms' as terms, b.event, b.outcome, b.closes_at from unnest($1::text[], $2::text[]) as x(venue, id) join bet_rules r on r.venue = x.venue and r.id = x.id join bets b on b.venue = x.venue and b.id = x.id`, [want.map((x) => x.venue), want.map((x) => x.id)])
    .catch(() => [])) as Array<{ venue: string; id: string; rule: string | null; terms: unknown; event: string; outcome: string | null; closes_at: string | Date | null }>;
  for (const r of rows) {
    const terms = storedTerms(r.venue, r.rule, r.terms);
    const closesAt = r.closes_at ? new Date(r.closes_at).toISOString() : null;
    const c = clashes({ event: r.event, outcome: r.outcome ?? "", closesAt }, terms), until = runsTo(terms?.must, closesAt);
    const starts = closeIsStart(r.venue, terms, closesAt);
    if (c.length || starts) out.set(`${r.venue}|${r.id}`, { ...(c.length ? { clash: c.map((x) => x.words) } : {}), ...(starts ? { starts: true as const } : {}), ...(until ? { until } : {}) });
  }
  return out;
}

/** The clashes of several listings as one list, each sentence once. */
export const marksOf = (marks: ReadonlyMap<string, RuleMark>, venue: string, ids: readonly string[]): string[] => [...new Set(ids.flatMap((id) => marks.get(`${venue}|${id}`)?.clash ?? []))];
/** Whether the first listing with a mark says its stated end is a start (the outcomes of one game share it). */
export const startsOf = (marks: ReadonlyMap<string, RuleMark>, venue: string, ids: readonly string[]): boolean => ids.some((id) => marks.get(`${venue}|${id}`)?.starts === true);
