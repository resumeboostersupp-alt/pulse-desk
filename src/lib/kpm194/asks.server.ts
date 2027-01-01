// kpm194 (register 2027-01-01-kpm194-board-asks-once): the stored side of asks.ts behind one switch, OFF until switched on, and the count of
// where the half-hourly run's requests to Kalshi go. Off, the run asks as it always did and nothing is kept. No request is made here: the
// board's own reader (market.functions.ts) is passed in, and it takes its turn in the one queue, which sends nothing after a refusal.
//
// IMPORTS: relative ".ts" paths, so the node tests run this file.
import { AsyncLocalStorage } from "node:async_hooks";
import type { Sql } from "../db.ts";
import { easeWith } from "../bets-guard.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { ASKS, ease, emptyStore, reader, revive, standBack, stepTable, type Ask, type Ease, type Reader, type Store } from "./asks.ts";

export const ASKS_ID = "2027-01-01-kpm194-board-asks-once";
export const ASKS_SWITCH = "kpm194-board-asks-switch", ASKS_KEY = "kpm194-board-asks";
const HOST = "api.elections.kalshi.com";

const parsed = (v: unknown): unknown => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
async function stored(sql: Sql): Promise<Store> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [ASKS_KEY])) as Array<{ value: unknown }>;
  return revive(parsed(row?.value));
}

/** The step in which saved seconds are handed back; only requests made inside it ever stand back. */
const step = new AsyncLocalStorage<Ease>();
easeWith(() => { const e = step.getStore(); return e ? standBack(e, Date.now()) : 0; });
export const inStep = <T>(run: () => Promise<T>): Promise<T> => step.run(ease(), run);

export type Board<M> = Pick<Reader<M>, "soonest"> & { /** stores what was learnt; never throws */ close: () => Promise<void> };
/** The reader of one run, or null while the switch is off or the store cannot be read: then the run asks as it always did. */
export async function openAsks<M extends { ticker?: string; event_ticker?: string; close_time?: string }>(sql: Sql, ask: Ask<M>, clock: () => number = Date.now): Promise<Board<M> | null> {
  try {
    if (!(await readSwitch(sql, ASKS_SWITCH)).on) return null;
    const r = reader(await stored(sql), ask, clock);
    return {
      soonest: r.soonest,
      async close() {
        const { sent, before } = r.count(), e = step.getStore();
        if (e) e.owed += Math.max(0, before - sent) * ASKS.gapMs;
        try {
          // The switch may have been turned off meanwhile: then nothing is kept.
          if ((await readSwitch(sql, ASKS_SWITCH)).on) await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [ASKS_KEY, JSON.stringify(r.done())]);
        } catch { /* the next run asks as today */ }
      },
    };
  } catch {
    return null;
  }
}

/** Off takes the kept names and the counts away; on again starts anew, with the joined request untried. */
export async function setAsks(sql: Sql, on: boolean) {
  const s = await setSwitch(sql, ASKS_SWITCH, on);
  if (!on) await sql.query(`delete from kv where key = $1`, [ASKS_KEY]);
  return { ok: true, ...s };
}

/** The switch, what is kept, the saving by day, and the requests to Kalshi by step over the last day. Stored rows and counts only. */
export async function asksStatus(sql: Sql, hours = 24) {
  const [sw, store, rows] = await Promise.all([
    readSwitch(sql, ASKS_SWITCH),
    stored(sql).catch(emptyStore),
    sql.query(`select job, hosts from job_runs where lane = 'bets' and job not like 'lane:%' and started_at > now() - make_interval(hours => $1::int) and hosts ? $2`, [hours, HOST]) as Promise<Array<{ job: string; hosts: unknown }>>,
  ]);
  const use = rows.map((r) => { const h = (parsed(r.hosts) as Record<string, { requests?: unknown; refusals?: unknown }> | null)?.[HOST]; return { step: String(r.job), requests: Number(h?.requests) || 0, refusals: Number(h?.refusals) || 0 }; });
  return { registerId: ASKS_ID, ...sw, severalNames: store.joined, lastRun: store.at || null, notReadLastRun: store.unread, kept: Object.fromEntries(Object.entries(store.kept).map(([s, k]) => [s, { question: k.event, contracts: k.order.length, checked: new Date(k.at).toISOString(), firstClose: k.firstClose }])), days: store.days, hours, requests: use.reduce((n, r) => n + r.requests, 0), steps: stepTable(use) };
}
