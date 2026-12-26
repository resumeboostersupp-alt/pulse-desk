// e2e8 (register 2026-12-25-e2e8-gap-spell-two-missed; owner yes 2026-12-25 20:47Z): a gap spell ends only after two
// missed checks, from its deploy on. Pure: no request and no store access; spell-rule.server.ts reads the rule's start.
//
// Before: a sighting continued its key's spell when it came within 50 minutes of the last one (bets.server.ts
// SPELL_MINUTES; bets-strategy.server.ts logRelated). Both checks run about every 30 minutes, so ONE check that missed a
// gap ended its spell (e2e7's route, 20:36Z 2026-12-25: 103 current cross spells, 31 of the 38 seen once restarted after
// one missed check; joined across one miss they were 10). Now the rule is stated in checks, not minutes:
//   a sighting continues the present spell unless MISSED_TO_CLOSE (2) or more of the source's own check rows were
//   written more than SLACK_MS after the spell's last sighting (and before this one).
// A check that did not run, or wrote no row, is not a check: an outage of any length is bridged (the spells route counts
// those). A thin check is a check like any other: one miss, which alone no longer ends a spell.
import type { GapRule } from "../audit23/gap-eras.ts";

export const RULE_ID = "2026-12-25-e2e8-gap-spell-two-missed";
/** A spell ends when this many of its source's checks in a row were written without it. */
export const MISSED_TO_CLOSE = 2;
/** A check row is "after" a sighting only when written more than this after it (one call writes the sightings, then the check). */
export const SLACK_MS = 60_000;
/** kv key holding the time of the first check written under this rule, per source ("gaps" or "related"). Written once. */
export const RULE_START_KEY = (source: "gaps" | "related") => `gap-spell-rule:${source}`;
/** A stretch with no check longer than this inside a spell is an outage the spell bridged (reported, not acted on). */
export const OUTAGE_MINUTES = 90;

/** How many of `checkAts` (ms, any order) were written more than SLACK_MS after `lastSeen`. */
export function missedSince(lastSeen: number, checkAts: readonly number[]): number {
  return checkAts.filter((t) => t > lastSeen + SLACK_MS).length;
}

/** Whether a sighting now continues a spell last seen at `lastSeen`, given the source's checks written before this one. */
export function continuesSpell(lastSeen: number, checkAts: readonly number[]): boolean {
  return missedSince(lastSeen, checkAts) < MISSED_TO_CLOSE;
}

/**
 * The cut the store's SQL compares with: the MISSED_TO_CLOSE-th newest check time (ms). A spell last seen more than
 * SLACK_MS before it has missed at least MISSED_TO_CLOSE checks. Null when fewer checks exist (every spell continues).
 * Same answer as continuesSpell (a test checks the two agree).
 */
export function closeCut(checkAts: readonly number[]): number | null {
  const s = [...checkAts].sort((a, b) => b - a);
  return s.length >= MISSED_TO_CLOSE ? s[MISSED_TO_CLOSE - 1] : null;
}

/** continuesSpell through the cut, as the SQL does it: `last_seen + 1 minute < cut` starts a new spell. */
export function continuesByCut(lastSeen: number, cut: number | null): boolean {
  return cut == null || !(lastSeen + SLACK_MS < cut);
}

/** The SQL condition, for a row alias with a last_seen column and a timestamptz parameter holding closeCut ($n). */
export function closedSql(alias: string, param: string): string {
  return `(${param}::timestamptz is not null and ${alias}.last_seen + interval '${SLACK_MS / 1000} seconds' < ${param}::timestamptz)`;
}

/** The rule's start per source, as read from kv (ISO times or null before its first check). */
export type RuleStarts = { gaps?: string | null; related?: string | null };

/**
 * audit23's rules with this rule added per source from its first deployed check: no transition window, since the start
 * is the deployed code's own first check, not a commit time. Before the first check the list is unchanged.
 */
export function withTwoMissedRule(rules: readonly GapRule[], starts: RuleStarts): GapRule[] {
  const out = [...rules];
  const ok = (t: string | null | undefined): t is string => typeof t === "string" && Number.isFinite(Date.parse(t));
  if (ok(starts.gaps)) out.push({ id: RULE_ID, at: starts.gaps, source: "gaps", kinds: "all", transitionMs: 0 });
  if (ok(starts.related)) out.push({ id: RULE_ID, at: starts.related, source: "related", kinds: "all", transitionMs: 0 });
  return out;
}

/** Whether a spell spans a stretch of more than OUTAGE_MINUTES with no check (`checkAts` sorted ascending). */
export function bridgesOutage(firstSeen: number, lastSeen: number, checkAts: readonly number[]): boolean {
  let prev = firstSeen;
  for (const t of checkAts) {
    if (t <= firstSeen + SLACK_MS) continue;
    if (t >= lastSeen - SLACK_MS) break;
    if (t - prev > OUTAGE_MINUTES * 60_000) return true;
    prev = t;
  }
  return lastSeen - prev > OUTAGE_MINUTES * 60_000;
}

/**
 * The gaps page's words for when a gap counts as closed, beside "how long gaps last" (the week's closed spells). Until a
 * week after the rule's start the week mixes spells closed under the old rule (one missed check), and says so.
 */
export function closeRuleWords(ruleSince: string | null | undefined, now: number): string {
  const t = typeof ruleSince === "string" ? Date.parse(ruleSince) : NaN;
  if (!Number.isFinite(t)) return "a gap one check misses is counted as closed and starts again";
  const rule = "a gap is counted as closed once two checks in a row miss it";
  if (now - t >= 7 * 24 * 3600_000) return rule;
  return `${rule} (before ${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC, one missed check closed it)`;
}
