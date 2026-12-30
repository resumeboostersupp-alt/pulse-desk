// The board "Where the market is wrong, and where it has been", assembled for one exchange tab. Three parts, strongest
// evidence first, each with its own time budget: one that fails says so, and the others still show. Never throws.
import type { Sql } from "@/lib/db";
import { CATCH_ALL, splitLocked, fromGapLog, disagreeRows, lockedHeadline, restGaps, restStated, setFresh, setProven, sortLocked, withCash, type DisagreeRow, type LockedRow } from "@/lib/mispriced";
import { atlasRates, auditRates, upsetTally, type GradedLastMark, type UpsetTally, type VenueRates } from "@/lib/upsets";

export type Part<T> = { ok: true; data: T } | { ok: false; failed: string };

export type LockedPart = {
  rows: LockedRow[];
  /** kpm5: pairs that add to under $1 but are not lock-ins: the rule check does not accept the two questions as one bet. `condition` says why. */
  unsure?: LockedRow[];
  headline: { count: number; profit: number; outlay: number; beatCash: number; cashKnown: number };
  /** What cash earns, from the Treasury's bill rate, for comparison. null when it could not be read. */
  cash: { rate: number; asOf: string } | null;
  /** The related-question check run for this page: when it asked the exchanges, what it looked at, and any note. */
  related: { liveAt: string | null; note: string; looked: { deadlineGroups: number; thresholdGroups: number; fields: number }; stored: number; asked: number; setAside: number; incomplete: number };
  /** The regular quarter-hourly check of the existing contradictions: when it last ran, and how many checks in a week. */
  log: { lastAt: string | null; checks: number } | null;
};
export type DisagreePart = { rows: DisagreeRow[]; total: number; since: string | null; marks: number; usable: string[] };
export type PastPart = { rates: VenueRates[]; record: UpsetTally; floor: number; atlasNote: string; /** When the site's own record was counted (ISO). */ asOf?: string };
export type WrongBoard = { venue: string | null; at: string; locked: Part<LockedPart>; disagree: Part<DisagreePart>; past: Part<PastPart> };

/** Waits at most `ms` for a part, and turns a failure or a timeout into a plain sentence. */
async function part<T>(what: string, ms: number, run: () => Promise<T>): Promise<Part<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const data = await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
    return { ok: true, data };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return { ok: false, failed: /timeout|timed out|abort/i.test(message) ? `${what} took too long to answer.` : `${what} could not be read just now.` };
  } finally {
    clearTimeout(timer);
  }
}

async function lockedPart(sql: Sql, venue: string | undefined, deadline: number): Promise<LockedPart> {
  const { gapLog, relatedGaps, cashRate } = await import("@/lib/bets.server");
  const [log, related, cash] = await Promise.all([gapLog(sql).catch(() => null), relatedGaps(sql, venue, deadline), cashRate(sql).catch(() => null)]);
  const now = Date.now();
  // The closing dates of the bets in the regular check's rows, read from the stored list (a bet gone from it has closed).
  const closes: Record<string, string | null> = {};
  const logRows = log?.rows ?? [];
  const ids = [...new Set(logRows.flatMap((r) => r.key.split("|").slice(1)).filter((x) => x && x !== "kalshi" && x !== "polymarket"))].slice(0, 600);
  if (ids.length) {
    const found = (await sql.query(`select venue, id, to_char(closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes from bets where id = any($1::text[])`, [ids])) as unknown as Array<{ venue: string; id: string; closes: string | null }>;
    for (const r of found) closes[`${r.venue}|${r.id}`] = r.closes;
  }
  const found = withCash(sortLocked([...related.rows.filter((r) => setProven(r)), ...fromGapLog(logRows, log?.lastAt ?? null, closes, venue, now)].filter((r) => setFresh(r.checkedAt, now))), cash?.rate ?? null);
  // kpm5: only a pair the rule check accepts as one bet locks anything in; the others are listed apart, with the reason.
  const { checkPairs } = await import("@/lib/pair-check.server");
  const checks = await checkPairs(sql, found.filter((r) => r.kind === "cross").map((r) => ({ kalshi: r.key.split("|")[1] ?? "", polymarket: r.key.split("|")[2] ?? "" })), now).catch(() => null);
  const { rows, unsure } = splitLocked(found, checks);
  return {
    rows: rows.slice(0, 25),
    unsure: unsure.slice(0, 25),
    headline: lockedHeadline(rows),
    cash,
    related: { liveAt: related.liveAt, note: related.note, looked: related.looked, stored: related.stored, asked: related.asked, setAside: related.setAside, incomplete: related.incomplete ?? 0 },
    log: log ? { lastAt: log.lastAt, checks: log.checks } : null,
  };
}

async function disagreePart(sql: Sql, venue: string | undefined): Promise<DisagreePart> {
  const { outsideRecord } = await import("@/lib/outside-ledger.server");
  const record = await outsideRecord(sql);
  const { rows, total } = disagreeRows(record.gaps, record.sources, venue);
  return { rows, total, since: record.since, marks: record.marks, usable: record.sources.filter((s) => s.verdict === "usable").map((s) => s.name) };
}

const FLOOR = 0.9;

async function pastPart(sql: Sql, venue: string | undefined): Promise<PastPart> {
  const [{ accuracy }, { archiveAtlas }] = await Promise.all([import("@/lib/accuracy-results"), import("@/lib/archive-atlas-results")]);
  const k = archiveAtlas.archiveDateRange.kalshiAnchors;
  const rates: VenueRates[] = [];
  if (venue !== "kalshi") rates.push(auditRates("polymarket", accuracy.polymarket));
  if (venue !== "polymarket") {
    const audit = auditRates("kalshi", accuracy.kalshi);
    rates.push(audit.sure ? audit : atlasRates(archiveAtlas.cells, "kalshi", k.firstAnchor, k.lastAnchor));
  }
  // Each graded bet once, at its last daily price written one to two days before it closed (the record writes one a
  // day, for bets closing more than six hours ahead). Only the sure ends are read; the database does the rest.
  const marks = (await sql.query(
    `select r.venue, r.id, m.price, m.day::text as day, to_char(m.closes_at at time zone 'UTC', 'YYYY-MM-DD') as closes, r.yes,
       coalesce(b.event, o.event) as title, coalesce(b.outcome, o.outcome) as outcome
     from bet_results r
     join lateral (select day, price, closes_at from bet_marks x where x.venue = r.venue and x.id = r.id order by day desc limit 1) m on true
     left join bets b on b.venue = r.venue and b.id = r.id
     left join lateral (select event, outcome from outside_marks y where y.venue = r.venue and y.id = r.id limit 1) o on true
     where r.yes is not null and ($1::text is null or r.venue = $1)
       and m.day >= (m.closes_at at time zone 'UTC')::date - 2 and m.day <= (m.closes_at - interval '1 day')::date
       and (m.price >= $2::float8 or m.price <= 1 - $2::float8)
     order by m.closes_at desc
     limit 50000`,
    [venue ?? null, FLOOR - 1e-9],
  )) as unknown as Array<{ venue: string; id: string; price: number; day: string; closes: string; yes: boolean; title: string | null; outcome: string | null }>;
  const graded: GradedLastMark[] = marks.map((m) => ({ venue: m.venue, id: m.id, price: Number(m.price), day: String(m.day), closes: String(m.closes), yes: m.yes === true, title: m.title, outcome: m.outcome }));
  return { rates, record: upsetTally(graded, FLOOR, 20), floor: FLOOR, atlasNote: archiveAtlas.verdict.polymarket };
}

/**
 * tabs26: the settled record changes only when the collector grades, and counting it reads the last mark of every settled
 * bet, so one count is shared by every server for half an hour and shows the time it was made.
 */
export const PAST_KEEP_MS = 30 * 60_000;
async function pastKept(sql: Sql, venue: string | undefined): Promise<PastPart> {
  const { cachedRead } = await import("./store/cached-read.server.ts");
  const got = await cachedRead(sql, `wrong-past:${venue ?? "both"}`, PAST_KEEP_MS, () => pastPart(sql, venue));
  return { ...got.value, asOf: got.asOf };
}

/** One board per tab is kept this long, so opening the tab again does not ask the exchanges again. */
const KEEP_MS = 90000;
const kept = new Map<string, { at: number; p: Promise<WrongBoard> }>();

export function wrongBoard(sql: Sql, venueIn?: string): Promise<WrongBoard> {
  const venue = venueIn === "kalshi" || venueIn === "polymarket" ? venueIn : undefined;
  const key = venue ?? "both";
  const had = kept.get(key);
  if (had && Date.now() - had.at < KEEP_MS) return had.p;
  const p = build(sql, venue);
  kept.set(key, { at: Date.now(), p });
  return p;
}

async function build(sql: Sql, venue: string | undefined): Promise<WrongBoard> {
  const started = Date.now();
  const [locked, disagree, past] = await Promise.all([
    part("The check for prices that contradict each other", 22000, () => lockedPart(sql, venue, started + 16000)),
    part("The forward record of outside sources", 15000, () => disagreePart(sql, venue)),
    part("The record of past results", 12000, () => pastKept(sql, venue)),
  ]);
  return { venue: venue ?? null, at: new Date().toISOString(), locked, disagree, past };
}

export type CatchAllRules = { ok: true; labelled: number; withRule: number; accepted: number; refused: number; acceptedRules: string[]; refusedRules: string[]; /** kpm4: for a refused wording that is known, what the stored set lacks, by name. */ refusedWhy: Array<{ event: string; lacks: string[] }>; note: string };

/**
 * How the sentence test (restStated) reads the stored rules of Kalshi's catch-all outcomes (kpm2-d): counts, and the
 * wordings it refuses, each once with the most common first. Stored rows only; asks nobody and changes nothing. A stored
 * rule is the first 400 characters of the outcome's own rule, kept for matched outcomes and ones traded in the last day.
 */
export async function catchAllRules(sql: Sql): Promise<CatchAllRules> {
  const rows = (await sql.query(
    `select b.id, b.event_id, b.outcome, r.rule from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id
      where b.venue = 'kalshi' and b.exclusive and (b.closes_at is null or b.closes_at > now()) and b.outcome ~* '^(other|others|any other|another|someone else|anyone else|the field|field|none of|not listed)'`,
  )) as Array<{ id: string; event_id: string; outcome: string | null; rule: string | null }>;
  const labelled = rows.filter((r) => CATCH_ALL.test(String(r.outcome ?? "").trim()));
  const ruled = labelled.filter((r) => String(r.rule ?? "").trim());
  // kpm3-b: three wordings are judged beside the other outcomes stored for the same question.
  const beside = ruled.length
    ? ((await sql.query(`select b.id, b.event_id, b.outcome, r.rule from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id where b.venue = 'kalshi' and b.event_id = any($1::text[])`, [[...new Set(ruled.map((r) => r.event_id))]])) as typeof rows)
    : [];
  const covers = (r: (typeof rows)[number]) => {
    const all = beside.filter((o) => o.event_id === r.event_id).map((o) => ({ id: o.id, label: String(o.outcome ?? ""), rule: String(o.rule ?? "") }));
    return restGaps({ id: r.id, label: String(r.outcome ?? ""), rule: String(r.rule ?? "") }, all, all.map((o) => o.id));
  };
  const yes = ruled.filter((r) => restStated("kalshi", { rules_primary: r.rule }) || covers(r)?.length === 0);
  const no = ruled.filter((r) => !yes.includes(r));
  const wordings = (list: typeof ruled) => {
    const n = new Map<string, number>();
    for (const r of list) n.set(String(r.rule), (n.get(String(r.rule)) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([text]) => text);
  };
  return { ok: true, labelled: labelled.length, withRule: ruled.length, accepted: yes.length, refused: no.length, acceptedRules: wordings(yes).slice(0, 10), refusedRules: wordings(no), refusedWhy: no.flatMap((r) => { const lacks = covers(r); return lacks ? [{ event: r.event_id, lacks: lacks.slice(0, 20) }] : []; }).slice(0, 20), note: "the first 400 characters of each outcome's own rule; the live check also reads its second rule text" };
}
