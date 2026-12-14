// dataaudit10 F2: the session a Form 4 event belongs to in the catalysts5 study (pure).
import { reactionSession } from "../history/digest.ts";
import { nextSession } from "../nyse-calendar.ts";

const msOf = (v: unknown): number => (v instanceof Date ? v.getTime() : v ? Date.parse(String(v)) : Number.NaN);
const dayOf = (v: unknown): string => String(v instanceof Date ? v.toISOString() : v).slice(0, 10);

/**
 * The first session whose close could reflect a Form 4: from its acceptance time when stored (reactionSession: before
 * the close -> that session, after it -> the next), else the session after its filing day (a filing date has no time, and
 * most Form 4s are accepted after the close, so the filing day itself would be look-ahead).
 */
export function insiderEventSession(accepted: unknown, filed: unknown): string {
  const ms = msOf(accepted);
  if (Number.isFinite(ms)) return reactionSession(ms);
  return nextSession(dayOf(filed));
}
