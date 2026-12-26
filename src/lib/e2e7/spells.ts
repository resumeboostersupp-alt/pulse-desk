// e2e7 (register 2026-12-25-e2e7-gap-spells-joined-reading): why the gap sightings record's newest cross rule read
// "61 of 64 spells seen once, median 0 minutes" (audit24, 16:01Z 2026-12-25) against 59 to 112 minutes under every older
// rule. Pure: no request, no store access; spells.server.ts reads the rows and /api/bets14?mode=e2e7-spells prints this.
//
// What the store shows. A spell continues while its gap is seen again within SPELL_MINUTES (50) of its last sighting
// (bets.server.ts recordGaps), a span chosen when the regular check ran every quarter of an hour, so that two missed
// checks did not end a spell. The check now runs inside the database windows, about every 30 minutes (gap_checks: 305
// in the 7 days to 17:02Z 2026-12-25; collector runs at 14:39, 15:09, 15:40, 16:09, 16:39Z). At that cadence ONE check
// that does not see a gap (a thin check: 15:09Z saw 4 gaps where the checks either side saw 33 and 29) or one skipped
// check ends every open spell, and the next sighting starts a new one, counted once. So a "seen once" spell is one of:
//   open       first seen at the last check, so it could not yet have been seen twice (right-censored);
//   restarted  its key is seen again after exactly one check that missed it, or after a skipped check (none ran between);
//   ended      not seen again, or only after two or more checks that missed it.
// The joined reading puts the pieces of one key back together across at most JOIN_MAX_MISSED missed checks, and reads
// the registered word (median of 30 minutes over at least 30 spells) on the joined spells, beside the raw one. Nothing
// stored is changed; the registered reading stays the reading of record.
import { GAP_RULES, LASTING, readingOf, ruleOf, type GapRule, type Spell } from "../audit23/gap-eras.ts";
import { bridgesOutage } from "../e2e8/spell-rule.ts";

/** The old rule's span (bets.server.ts SPELL_MINUTES until e2e8, register 2026-12-25-e2e8-gap-spell-two-missed: from its first deployed check a spell ends after two missed checks, and those spells are their own rule row). */
export const SPELL_MINUTES = 50;
/** Pieces of one key are joined across at most this many checks that did not see it. */
export const JOIN_MAX_MISSED = 1;
/** A check is thin when it found under this share of the median of the checks around it. */
export const THIN_SHARE = 0.5;
/** The checks either side a check is judged against. */
export const THIN_NEIGHBOURS = 3;
/** A check is "at" a sighting within this many ms (the check writes gap_log, then gap_checks, in one call). */
export const SLACK_MS = 60_000;
/** A spell with best dollars under this is one whose 100-pair figure sits near zero: a cent's move can end it. */
export const NEAR_ZERO_DOLLARS = 0.5;

export type KeyedSpell = Spell & { key: string };
export type GapCheck = { at: number; found: number; books?: { read: number; wanted: number } | null };

const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Indices of thin checks: found under THIN_SHARE of the median of up to THIN_NEIGHBOURS checks either side (that median at least 4). */
export function thinChecks(checks: readonly GapCheck[]): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < checks.length; i++) {
    const around = [...checks.slice(Math.max(0, i - THIN_NEIGHBOURS), i), ...checks.slice(i + 1, i + 1 + THIN_NEIGHBOURS)].map((c) => c.found);
    const m = median(around);
    if (m != null && m >= 4 && checks[i].found < THIN_SHARE * m) out.add(i);
  }
  return out;
}

/** The checks strictly between two sightings (more than SLACK_MS after `from` and before `to`), as indices into `ats` (sorted). */
export function checksBetween(ats: readonly number[], from: number, to: number): number[] {
  const out: number[] = [];
  let lo = 0;
  let hi = ats.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ats[mid] <= from + SLACK_MS) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < ats.length && ats[i] < to - SLACK_MS; i++) out.push(i);
  return out;
}

export type Cadence = { checks: number; medianMinutes: number | null; over: number; thin: number; shortBooks: number; firstAt: string | null; lastAt: string | null };

/** The regular check's cadence: how many checks, the median minutes between them, how many gaps between checks are over SPELL_MINUTES (each ends every open spell), thin checks, checks whose Kalshi books were read short. */
export function cadence(checks: readonly GapCheck[]): Cadence {
  const gaps: number[] = [];
  for (let i = 1; i < checks.length; i++) gaps.push((checks[i].at - checks[i - 1].at) / 60_000);
  const m = median(gaps);
  const iso = (t: number | undefined) => (t == null ? null : new Date(t).toISOString().slice(0, 19) + "Z");
  return {
    checks: checks.length,
    medianMinutes: m == null ? null : Math.round(m * 10) / 10,
    over: gaps.filter((g) => g > SPELL_MINUTES).length,
    thin: thinChecks(checks).size,
    shortBooks: checks.filter((c) => c.books != null && c.books.read < c.books.wanted).length,
    firstAt: iso(checks[0]?.at),
    lastAt: iso(checks[checks.length - 1]?.at),
  };
}

export type End = "open" | "restarted-missed" | "restarted-skipped" | "ended";
export type Classified = KeyedSpell & { end: End; missed: number[]; nextFirst: number | null };

/** Each spell's end, by its key's next spell and the checks between (see the header). `checks` sorted by time. */
export function classify(spells: readonly KeyedSpell[], checks: readonly GapCheck[]): Classified[] {
  const ats = checks.map((c) => c.at);
  const last = ats.length ? ats[ats.length - 1] : null;
  const byKey = new Map<string, KeyedSpell[]>();
  for (const s of spells) byKey.set(`${s.source}|${s.key}`, [...(byKey.get(`${s.source}|${s.key}`) ?? []), s]);
  const out: Classified[] = [];
  for (const list of byKey.values()) {
    list.sort((a, b) => a.firstSeen - b.firstSeen);
    list.forEach((s, i) => {
      const next = list[i + 1] ?? null;
      if (last != null && s.lastSeen >= last - SLACK_MS) return out.push({ ...s, end: "open", missed: [], nextFirst: null });
      if (!next) return out.push({ ...s, end: "ended", missed: [], nextFirst: null });
      const missed = checksBetween(ats, s.lastSeen, next.firstSeen);
      const end: End = missed.length === 0 ? "restarted-skipped" : missed.length <= JOIN_MAX_MISSED ? "restarted-missed" : "ended";
      out.push({ ...s, end, missed, nextFirst: next.firstSeen });
    });
  }
  return out.sort((a, b) => a.firstSeen - b.firstSeen || a.key.localeCompare(b.key));
}

/** The spells with the pieces of one key joined across at most JOIN_MAX_MISSED missed checks (a skipped check joins too). */
export function joinSpells(classified: readonly Classified[]): KeyedSpell[] {
  const byKey = new Map<string, Classified[]>();
  for (const s of classified) byKey.set(`${s.source}|${s.key}`, [...(byKey.get(`${s.source}|${s.key}`) ?? []), s]);
  const out: KeyedSpell[] = [];
  for (const list of byKey.values()) {
    list.sort((a, b) => a.firstSeen - b.firstSeen);
    let cur = null as KeyedSpell | null;
    let joinNext = false;
    for (const s of list) {
      if (cur && joinNext) cur = { ...cur, lastSeen: Math.max(cur.lastSeen, s.lastSeen), checks: cur.checks + s.checks, bestProfit: Math.max(cur.bestProfit, s.bestProfit) };
      else {
        if (cur) out.push(cur);
        cur = { key: s.key, source: s.source, kind: s.kind, firstSeen: s.firstSeen, lastSeen: s.lastSeen, checks: s.checks, bestProfit: s.bestProfit };
      }
      joinNext = s.end === "restarted-missed" || s.end === "restarted-skipped";
    }
    if (cur) out.push(cur);
  }
  return out.sort((a, b) => a.firstSeen - b.firstSeen || a.key.localeCompare(b.key));
}

export type SpellRow = {
  source: string; kind: string; rule: string;
  spells: number; seenOnce: number;
  /** Seen once, split: open at the last check (censored), restarted after one missed or a skipped check, ended. */
  seenOnceOpen: number; seenOnceRestarted: number; seenOnceEnded: number;
  /** Of the seen-once spells that ended, how many had best dollars under NEAR_ZERO_DOLLARS (a 100-pair figure near zero). */
  seenOnceEndedNearZero: number;
  /** Every spell's end: restarted after a thin missed check, after a missed check whose Kalshi books were read short. */
  ends: Record<End, number>; restartedThin: number; restartedShortBooks: number;
  raw: { medianMinutes: number | null; word: "lasting" | "fleeting"; tooFew: boolean };
  /** e2e8: spells that span a stretch of over 90 minutes with no check (an outage the two-missed rule bridges). */
  bridgedOutage: number;
  joined: { spells: number; seenOnce: number; medianMinutes: number | null; word: "lasting" | "fleeting"; tooFew: boolean };
};

/** The per-rule table: raw and joined readings side by side (a joined spell keeps the rule of its first piece). */
export function spellTable(spells: readonly KeyedSpell[], checks: readonly GapCheck[], rules: readonly GapRule[] = GAP_RULES): { cadence: Cadence; rows: SpellRow[]; bar: typeof LASTING } {
  const sorted = [...checks].sort((a, b) => a.at - b.at);
  const thin = thinChecks(sorted);
  const classified = classify(spells, sorted);
  const ats = sorted.map((c) => c.at);
  const joined = joinSpells(classified);
  const groups = new Map<string, { source: string; kind: string; rule: string; raw: Classified[]; joined: KeyedSpell[] }>();
  const group = (s: KeyedSpell) => {
    const rule = ruleOf(s, rules).rule;
    const k = `${s.source}|${s.kind}|${rule}`;
    const g = groups.get(k) ?? { source: s.source, kind: s.kind, rule, raw: [], joined: [] };
    groups.set(k, g);
    return g;
  };
  for (const s of classified) group(s).raw.push(s);
  for (const s of joined) group(s).joined.push(s);
  const rows = [...groups.values()]
    .sort((a, b) => a.source.localeCompare(b.source) || a.kind.localeCompare(b.kind) || (a.raw[0]?.firstSeen ?? 0) - (b.raw[0]?.firstSeen ?? 0))
    .map((g): SpellRow => {
      const once = g.raw.filter((s) => s.checks <= 1);
      const restarted = g.raw.filter((s) => s.end === "restarted-missed");
      const ends: Record<End, number> = { open: 0, "restarted-missed": 0, "restarted-skipped": 0, ended: 0 };
      for (const s of g.raw) ends[s.end] += 1;
      const r = readingOf(g.raw);
      const j = readingOf(g.joined);
      return {
        source: g.source, kind: g.kind, rule: g.rule,
        spells: g.raw.length, seenOnce: once.length,
        seenOnceOpen: once.filter((s) => s.end === "open").length,
        seenOnceRestarted: once.filter((s) => s.end === "restarted-missed" || s.end === "restarted-skipped").length,
        seenOnceEnded: once.filter((s) => s.end === "ended").length,
        seenOnceEndedNearZero: once.filter((s) => s.end === "ended" && s.bestProfit < NEAR_ZERO_DOLLARS).length,
        ends,
        restartedThin: restarted.filter((s) => s.missed.some((i) => thin.has(i))).length,
        restartedShortBooks: restarted.filter((s) => s.missed.some((i) => { const b = sorted[i]?.books; return b != null && b.read < b.wanted; })).length,
        raw: { medianMinutes: r.medianMinutes, word: r.word, tooFew: r.tooFew },
        bridgedOutage: g.raw.filter((s) => bridgesOutage(s.firstSeen, s.lastSeen, ats)).length,
        joined: { spells: j.spells, seenOnce: g.joined.filter((s) => s.checks <= 1).length, medianMinutes: j.medianMinutes, word: j.word, tooFew: j.tooFew },
      };
    });
  return { cadence: cadence(sorted), rows, bar: LASTING };
}

/** "gaps: 31 open, Kalshi books 51 of 51 (...)" in a collector note: the books read and wanted, or null. */
export function booksOfNote(note: string): { read: number; wanted: number } | null {
  const m = /gaps: \d+ open, Kalshi books (\d+) of (\d+)/.exec(note);
  return m ? { read: Number(m[1]), wanted: Number(m[2]) } : null;
}

/** One line for the route. */
export function spellsNote(t: ReturnType<typeof spellTable>): string {
  const c = t.cadence;
  const head = `${c.checks} gap checks, median ${c.medianMinutes ?? "?"} min apart, ${c.over} gaps over ${SPELL_MINUTES} min (each ended every open spell before the two-missed rule), ${c.thin} thin, ${c.shortBooks} with Kalshi books read short`;
  const rows = t.rows
    .filter((r) => r.source === "gaps" && r.kind === "cross")
    .map((r) => `${r.rule}: ${r.spells} spells, ${r.seenOnce} seen once (${r.seenOnceOpen} open at the last check, ${r.seenOnceRestarted} restarted, ${r.seenOnceEnded} ended), median ${r.raw.medianMinutes ?? "?"} min ${r.raw.word}${r.bridgedOutage ? `, ${r.bridgedOutage} across an outage` : ""}; joined ${r.joined.spells}, median ${r.joined.medianMinutes ?? "?"} min ${r.joined.word}`);
  return [head, ...rows].join("; ");
}
