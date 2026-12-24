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
export async function storyTicksDry(sql: Sql, freePlaces: Record<string, number>, now = Date.now()): Promise<{ ok: true; dry: true; hours: HourTicks[]; entries: HourEntry[]; note: string; venues: ReturnType<typeof storyTicksSummary>["venues"] }> {
  const from = new Date(now - STANCE_TICK_HOURS * 3_600_000).toISOString();
  const t = (await sql.query(STORY_TICKS_SQL, [MODEL, CLAIM_VERSION, from])) as unknown as Array<{ hour: string; venue: string; ticks: number; two_sided: number; runs: number; per_run_max: number }>;
  const e = (await sql.query(STORY_ENTRY_SQL, [MODEL, CLAIM_VERSION, from, new Date(now).toISOString()])) as unknown as Array<{ hour: string; venue: string; units: number; quoted: number }>;
  const hours = t.map((r) => ({ hour: r.hour, venue: r.venue, ticks: Number(r.ticks), twoSided: Number(r.two_sided), runs: Number(r.runs), perRunMax: Number(r.per_run_max) }));
  const entries = e.map((r) => ({ hour: r.hour, venue: r.venue, units: Number(r.units), quoted: Number(r.quoted) }));
  const s = storyTicksSummary(hours, entries, freePlaces);
  return { ok: true, dry: true, hours, entries, note: s.note, venues: s.venues };
}
