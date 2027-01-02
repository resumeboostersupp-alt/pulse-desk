// kpm198 (register 2027-01-02-kpm198-ask-old-bets-less-often): the stored side of waits.ts and tally.ts: the switch, OFF until switched
// on, what each grading call asked, and the queue as counts. No request is made here. How a bet ended is neither read nor shown.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import { partValue, recheckSql } from "../bets-guard.ts";
import { addCalls, queueCounts, statesOf, type Tally, type Venue, type Waiting } from "./tally.ts";
import { dueSql, goneSql, WAITS, WAITS_ID, WAITS_SWITCH } from "./waits.ts";

export const TALLY_KEY = "kpm198-grading-tally";
const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
const kept = (v: unknown): Tally | null => { const t = parsed<Tally>(v); return t?.v === 1 && t.days != null ? t : null; };
type Outcome = { venue: string; ids: string[]; outcome: string };

/** One grading call's own. Never throws: grading does not wait for this. */
export async function openWaits(sql: Sql, clock: () => number = Date.now) {
  const on = await sql.query(`select value from kv where key = $1`, [WAITS_SWITCH]).then((r) => parsed<{ on?: unknown }>((r as Array<{ value: unknown }>)[0]?.value)?.on === true).catch(() => false);
  return {
    /** The bets among these that Kalshi settled at a part of a dollar, as "kalshi|id"; none while the switch is off. */
    part: (markets: ReadonlyArray<Record<string, unknown>>): Set<string> => new Set(on ? markets.filter((m) => partValue(m)).map((m) => `kalshi|${String(m.ticker)}`) : []),
    /** After the call. `free`: places left in an exchange's last request behind the bets and the second looks. */
    async counted(outcomes: readonly Outcome[], before: ReadonlySet<string>, free: Record<Venue, number>, notSettled: ReadonlyArray<Record<string, unknown>>): Promise<void> {
      try {
        const calls = Object.fromEntries((["kalshi", "polymarket"] as const).flatMap((v) => {
          const sent = outcomes.filter((o) => o.venue === v && o.outcome !== "unasked"), ids = sent.flatMap((o) => o.ids);
          return sent.length ? [[v, { asked: ids.length, again: ids.filter((id) => before.has(`${v}|${id}`)).length, requests: sent.length, roomy: free[v] >= 20 }]] : [];
        }));
        if (!Object.keys(calls).length) return;
        const [row] = (await sql.query(`select value from kv where key = $1`, [TALLY_KEY])) as Array<{ value: unknown }>;
        const states = statesOf(notSettled.filter((m) => !partValue(m))), parts = notSettled.length - notSettled.filter((m) => !partValue(m)).length;
        await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [TALLY_KEY, JSON.stringify(addCalls(kept(row?.value), clock(), calls, parts ? { ...states, "paid out in part": parts } : states))]);
      } catch { /* a count only */ }
    },
  };
}

export async function setWaits(sql: Sql, on: boolean) {
  const now = await (await import("../kpm156/reading.server.ts")).setSwitch(sql, WAITS_SWITCH, on);
  // The older waits do not know the word for a bet paid out in part.
  if (!on) await sql.query(`update bet_grade_checks set verdict = 'pending' where verdict = 'part'`);
  return { ok: true, ...now };
}

const CLOSED = "coalesce(b.closes_at, g.marked)";
/** Every closed bet a record waits for that has no ending, as gradeBets sees them, with what its exchange last said. */
export const waitingRowsSql = (records: string): string => `
  with g as (
    select m.venue, m.id, max(m.closes_at) as marked, bool_or(m.closes_at between now() - interval '${WAITS.monthTo} hours' and now() - interval '${WAITS.monthFrom} hours') as month
    from (${records}) m
    where not exists (select 1 from bet_results r where r.venue = m.venue and r.id = m.id)
    group by m.venue, m.id)
  select g.venue, g.id, coalesce((select k.category from bet_marks k where k.venue = g.venue and k.id = g.id and k.category <> '' limit 1), '') as kind,
    case when c.verdict in ('yes', 'no', 'void') then 'answered' else c.verdict end as said, coalesce(c.asks, 0)::int as asks,
    (extract(epoch from now() - coalesce(c.closes_at, ${CLOSED})) / 86400)::float8 as days, (extract(epoch from now() - c.asked_at) / 3600)::float8 as ago,
    coalesce(${goneSql("c", CLOSED)}, false) as gone, ${dueSql("c", CLOSED, recheckSql("c.verdict", "c.closes_at"), "g.month")} as due
  from g left join bets b on b.venue = g.venue and b.id = g.id left join bet_grade_checks c on c.venue = g.venue and c.id = g.id
  where ${CLOSED} < now() - interval '2 hours'`;

/** Counts, and the names set aside. Nothing says how a bet ended. */
export async function waitsStatus(sql: Sql) {
  const [{ readSwitch }, { recordsSql }, { cardTable, coinTable }, { lineTables }] = await Promise.all([import("../kpm156/reading.server.ts"), import("../audit13/grading-backlog.server.ts"), import("../kpm158/table.server.ts"), import("../kpm166/table.server.ts")]);
  const [sw, coins, cards, lines, tally] = await Promise.all([readSwitch(sql, WAITS_SWITCH), coinTable(sql), cardTable(sql), lineTables(sql), sql.query(`select value from kv where key = $1`, [TALLY_KEY])]);
  const rows = (await sql.query(waitingRowsSql(recordsSql(200, coins, cards, lines)))) as unknown as Waiting[], t = kept((tally as Array<{ value: unknown }>)[0]?.value);
  return {
    ok: true, ...sw, register: WAITS_ID, at: new Date().toISOString(),
    queue: queueCounts(rows.map((r) => ({ ...r, asks: Number(r.asks), days: Number(r.days), ago: r.ago == null ? null : Number(r.ago) }))),
    lastCall: t ? { at: t.at, kalshiStatesOfBetsNotSettled: t.states } : null, days: t?.days ?? {},
    note: "Counts, and the names of bets that were paid out in part or are no longer returned. No exchange is asked here. How a bet ended is not read.",
  };
}
