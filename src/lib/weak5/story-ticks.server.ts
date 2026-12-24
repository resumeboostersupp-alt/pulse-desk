// weak5 (W2, 2026-12-24): how many story-market quotes the strategy step's free places actually wrote, per UTC hour,
// against the free places it had, and how many story markets got their first two-sided quote within an hour of the
// story (the fast-entry test's need). Served by /api/bets14?mode=story-ticks&dry=1. Store reads only: no exchange or
// other host is asked, nothing is written, no price, return or outcome is read beyond whether a two-sided quote exists.
import type { Sql } from "@/lib/db";
import { CLAIM_VERSION, MODEL } from "../bets14/stance-edge.ts";
import { QUOTE_PLACES, STANCE_TICK_HOURS } from "../weak3/stance-ticks.ts";

/** The free places of one request that carries `used` ids. */
export const freeOf = (used: number): number => Math.max(0, QUOTE_PLACES - used);

/** The story markets of the window (bets14's stance rows, same model and claim) and their stored quotes per run. */
export const STORY_TICKS_SQL = `with s as (
    select distinct s.venue, s.outcome_id as id from sent_bet_stance s
    where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
      and s.scored_at >= $3::timestamptz - interval '${STANCE_TICK_HOURS} hours'),
  r as (
    select t.venue, t.at, count(*)::int as n, count(*) filter (where t.bid is not null and t.ask is not null)::int as two
    from bet_ticks t join s on s.venue = t.venue and s.id = t.id
    where t.at >= $3::timestamptz and t.pair = ''
    group by t.venue, t.at)
  select to_char(date_trunc('hour', r.at at time zone 'UTC'), 'YYYY-MM-DD"T"HH24"Z"') as hour, r.venue,
    sum(r.n)::int as ticks, sum(r.two)::int as two_sided, count(*)::int as runs, max(r.n)::int as per_run_max
  from r group by 1, 2 order by 1, 2`;

/** Each story market's first story in the window, and whether a two-sided quote was stored within the hour after it. */
export const STORY_ENTRY_SQL = `with u as (
    select s.venue, s.outcome_id as id, min(greatest(l.first_seen, s.scored_at)) as k
    from sent_bet_stance s
    join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
    where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
      and greatest(l.first_seen, s.scored_at) >= $3::timestamptz
    group by s.venue, s.outcome_id)
  select to_char(date_trunc('hour', u.k at time zone 'UTC'), 'YYYY-MM-DD"T"HH24"Z"') as hour, u.venue, count(*)::int as units,
    count(*) filter (where exists (select 1 from bet_ticks t where t.venue = u.venue and t.id = u.id and t.at >= u.k
      and t.at <= u.k + interval '60 minutes' and t.bid is not null and t.ask is not null))::int as quoted
  from u where u.k <= $4::timestamptz - interval '60 minutes'
  group by 1, 2 order by 1, 2`;

/**
 * weak7 (W2): exits. Each story market of the last 50 h with an entry (its first two-sided quote within 24 h of its first
 * story, bets14's entry), whether its exit is due (24 h after the entry) and stored (a two-sided quote from then on),
 * split by whether the exit falls inside the 26 h story window (entry within 2 h of the story) or past it: weak6 asked
 * for the count of exits past 26 h that only the daily marks could give. The tick store only.
 */
export const STORY_EXIT_SQL = `with u as (
    select s.venue, s.outcome_id as id, min(greatest(l.first_seen, s.scored_at)) as k
    from sent_bet_stance s
    join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
    where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
      and greatest(l.first_seen, s.scored_at) >= $3::timestamptz - interval '24 hours'
    group by s.venue, s.outcome_id),
  e as (
    select u.*, (select min(t.at) from bet_ticks t where t.venue = u.venue and t.id = u.id and t.at >= u.k
      and t.at <= u.k + interval '24 hours' and t.bid is not null and t.ask is not null) as entry_at
    from u),
  x as (
    select e.*, e.entry_at > e.k + interval '${STANCE_TICK_HOURS - 24} hours' as past,
      exists (select 1 from bet_ticks t where t.venue = e.venue and t.id = e.id and t.at >= e.entry_at + interval '24 hours'
        and t.bid is not null and t.ask is not null) as exited
    from e where e.entry_at is not null)
  select venue, count(*)::int as entered,
    count(*) filter (where entry_at <= $4::timestamptz - interval '24 hours')::int as due,
    count(*) filter (where entry_at <= $4::timestamptz - interval '24 hours' and exited)::int as exited,
    count(*) filter (where entry_at <= $4::timestamptz - interval '24 hours' and past)::int as due_past,
    count(*) filter (where entry_at <= $4::timestamptz - interval '24 hours' and past and exited)::int as exited_past
  from x group by venue order by venue`;

export type VenueExits = { venue: string; entered: number; due: number; exited: number; duePast: number; exitedPast: number };

/** The exits clause of the note. Pure. */
export function exitsNote(rows: readonly VenueExits[]): string {
  if (!rows.length) return "exits: no story market of the last 50 h has an entry quote";
  return `exits (last 50 h, the tick store): ${rows.map((r) => `${r.venue}: ${r.entered} entered, ${r.due} due an exit, ${r.exited} with one; ${r.duePast} of the due exits fall past the 26 h story window, ${r.exitedPast} of them with one`).join("; ")}`;
}

export type HourTicks = { hour: string; venue: string; ticks: number; twoSided: number; runs: number; perRunMax: number };
export type HourEntry = { hour: string; venue: string; units: number; quoted: number };

/** Totals per venue over the hours read, and the plain note. Pure. */
export function storyTicksSummary(ticks: readonly HourTicks[], entries: readonly HourEntry[], freePlaces: Record<string, number>): { venues: Record<string, { ticks: number; runs: number; perRunMax: number; ceiling: number | null; units: number; quoted: number }>; note: string } {
  const venues: Record<string, { ticks: number; runs: number; perRunMax: number; ceiling: number | null; units: number; quoted: number }> = {};
  const v = (name: string) => (venues[name] ??= { ticks: 0, runs: 0, perRunMax: 0, ceiling: null, units: 0, quoted: 0 });
  for (const t of ticks) {
    const x = v(t.venue);
    x.ticks += t.ticks;
    x.runs += t.runs;
    x.perRunMax = Math.max(x.perRunMax, t.perRunMax);
  }
  for (const e of entries) {
    const x = v(e.venue);
    x.units += e.units;
    x.quoted += e.quoted;
  }
  for (const [name, x] of Object.entries(venues)) x.ceiling = typeof freePlaces[name] === "number" ? freePlaces[name] * x.runs : null;
  const parts = Object.entries(venues).map(([name, x]) => `${name}: ${x.ticks} story-market quotes in ${x.runs} runs (at most ${x.perRunMax} in one run${x.ceiling != null ? `; ceiling ${x.ceiling} at today's ${freePlaces[name]} free places a run` : ""}); ${x.quoted} of ${x.units} story markets quoted two-sided within an hour of their first story`);
  return { venues, note: `dry run: nothing asked or written; last ${STANCE_TICK_HOURS} h; ${parts.length ? parts.join("; ") : "no story-market quotes stored"}. Counted as story markets: every market a yes/no story named, so a tracked market a story also named is counted too.` };
}

/** `freePlaces`: each venue's places left in one quote request after the pairs and tracked markets (quotedIds). */
export async function storyTicksDry(sql: Sql, freePlaces: Record<string, number>, now = Date.now()): Promise<{ ok: true; dry: true; hours: HourTicks[]; entries: HourEntry[]; exits: VenueExits[]; note: string; venues: ReturnType<typeof storyTicksSummary>["venues"] }> {
  const from = new Date(now - STANCE_TICK_HOURS * 3_600_000).toISOString();
  const t = (await sql.query(STORY_TICKS_SQL, [MODEL, CLAIM_VERSION, from])) as unknown as Array<{ hour: string; venue: string; ticks: number; two_sided: number; runs: number; per_run_max: number }>;
  const e = (await sql.query(STORY_ENTRY_SQL, [MODEL, CLAIM_VERSION, from, new Date(now).toISOString()])) as unknown as Array<{ hour: string; venue: string; units: number; quoted: number }>;
  const hours = t.map((r) => ({ hour: r.hour, venue: r.venue, ticks: Number(r.ticks), twoSided: Number(r.two_sided), runs: Number(r.runs), perRunMax: Number(r.per_run_max) }));
  const entries = e.map((r) => ({ hour: r.hour, venue: r.venue, units: Number(r.units), quoted: Number(r.quoted) }));
  const s = storyTicksSummary(hours, entries, freePlaces);
  const x = (await sql.query(STORY_EXIT_SQL, [MODEL, CLAIM_VERSION, from, new Date(now).toISOString()])) as unknown as Array<{ venue: string; entered: number; due: number; exited: number; due_past: number; exited_past: number }>;
  const exits = x.map((r) => ({ venue: r.venue, entered: Number(r.entered), due: Number(r.due), exited: Number(r.exited), duePast: Number(r.due_past), exitedPast: Number(r.exited_past) }));
  return { ok: true, dry: true, hours, entries, exits, note: `${s.note} ${exitsNote(exits)}.`, venues: s.venues };
}
