// buys14: the store side of own-buy.ts. With no recorded pass it sends NO statement and answers null, so nothing on a page
// can differ. After a pass it reads the kept first reading, a kept close, the flags graded since and the open contracts'
// rows; anything that cannot be read leaves the group shut. Store only: no request to any host.
import type { Sql } from "../db.ts";
import { keepOnce, keptLook } from "../algo7/looks.server.ts";
import { algo11Params, seqEntries } from "../algo11/params.ts";
import type { Look } from "../bp7/sequential.ts";
import { SEQUENTIAL_LOOKS } from "../bp7/sequential-looks.ts";
import { ownFees, type Flagged } from "../bp13/own-fees.ts";
import { src7Params } from "../src7/params.ts";
import { keptRead, OWN_BUY, OWN_GROUPS, ownRecord, passOf, since, type Closed, type OwnBuys, type OwnGroup, type OwnRow, type Since, type TestRead } from "./own-buy.ts";

const ENTRY = { Weather: seqEntries.feesWeather, Props: seqEntries.feesProps } as const;
/** Where the first close a job saw is kept; it is final. */
export const closeKey = (group: OwnGroup) => `buys14-closed:${OWN_BUY.tests[group]}`;

export type OwnState = { group: OwnGroup; registerId: string; open: boolean; why: string; test?: TestRead; since?: Since; closed?: Closed | null };
type Looks = Readonly<Record<string, readonly Look[]>>;

/** Whether each group is open today, and why. `looks` is given by tests only; every caller reads the committed list. */
export async function ownStates(sql: Sql, now: number, looks: Looks = SEQUENTIAL_LOOKS): Promise<OwnState[]> {
  const today = new Date(now).toISOString().slice(0, 10);
  const out: OwnState[] = [];
  for (const group of OWN_GROUPS) {
    const registerId = OWN_BUY.tests[group], shut = (why: string, more: Partial<OwnState> = {}) => out.push({ group, registerId, open: false, why, ...more });
    const pass = passOf(ENTRY[group], looks[registerId], today);
    if (!pass.ok) { shut(pass.why); continue; }
    try {
      const test = keptRead(registerId, pass.look, await keptLook(sql, `${algo11Params.keyPrefix}${registerId}:${pass.look.checkpoint}`));
      if (!test) { shut("the first reading kept in the store is missing or does not agree with the recorded look"); continue; }
      const kept = await keptLook<Closed>(sql, closeKey(group));
      if (kept) { shut(`closed on ${kept.on}: ${kept.said}`, { test, closed: kept }); continue; }
      const after = since(await gradedFlags(sql, group), test.on, today);
      if (after.closed) shut(`closed on ${after.closed.on}: ${after.closed.said}`, { test, since: after, closed: after.closed });
      else out.push({ group, registerId, open: true, why: "its test passed", test, since: after, closed: null });
    } catch (e) {
      shut(`could not be read: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`);
    }
  }
  return out;
}

/** The test's own unit and cost, through the judge's own read. */
async function gradedFlags(sql: Sql, group: OwnGroup): Promise<Flagged[]> {
  const { flags } = await import("../algo11/eight.server.ts");
  return (await flags(sql, group, true)).flatMap((r) => (r.y == null ? [] : [{ day: r.day, side: r.side, cost: r.cost, yes: r.y === 1 }]));
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Every contract still to settle with a flagged row: its first flagged row and its newest row. */
async function openRows(sql: Sql, group: OwnGroup, now: number): Promise<Array<[string, OwnRow]>> {
  const rows = await sql.query<Record<string, unknown>>(
    `select subject as t, made_at as made, detail->'ours' as ours, detail->'bid' as bid, detail->'ask' as ask, detail->>'feesV' as v, detail->>'feesSide' as side, detail->>'kickoffAt' as kickoff
       from estimates where ((kind = 'crowd' and detail->>'group' = $1) or (kind = $2 and $1 = 'Weather')) and made_at < due_at and hit is null and due_at > $3::timestamptz and made_at <= $3::timestamptz
      order by subject, made_at`, [group, src7Params.more.kind, new Date(now).toISOString()]);
  const out = new Map<string, OwnRow>();
  for (const r of rows) {
    const side = r.v === ownFees.version && (r.side === "yes" || r.side === "no") ? r.side : null;
    const [ours, bid, ask, at, t] = [num(r.ours), num(r.bid), num(r.ask), Date.parse(new Date(r.made as string).toISOString()), String(r.t)];
    const had = out.get(t), kickoffAt = typeof r.kickoff === "string" ? r.kickoff : null;
    if (had) Object.assign(had, { lastAt: at, lastSide: ours == null ? null : side, ours: ours ?? had.ours, kickoffAt });
    else if (side && ours != null && bid != null && ask != null) out.set(t, { group, firstAt: at, side, paid: side === "yes" ? ask : 1 - bid, lastAt: at, lastSide: side, ours, kickoffAt });
  }
  return [...out];
}

/** What the bet pages read: null until a group is open (today: always). */
export async function ownBuys(sql: Sql, now: number = Date.now(), looks: Looks = SEQUENTIAL_LOOKS): Promise<OwnBuys | null> {
  const open = (await ownStates(sql, now, looks)).filter((s) => s.open);
  if (!open.length) return null;
  const groups: OwnBuys["groups"] = {}, rows = new Map<string, OwnRow>();
  for (const s of open) {
    for (const [t, r] of await openRows(sql, s.group, now)) rows.set(t, r);
    groups[s.group] = { registerId: OWN_BUY.registerId, record: ownRecord(s.test!, s.since!) };
  }
  return { groups, rows };
}

/** Keeps a close the first time a job sees it, so later grades cannot open the group again. Without a recorded pass it does nothing. */
export async function keepOwnClose(sql: Sql, now: number = Date.now(), looks: Looks = SEQUENTIAL_LOOKS): Promise<string[]> {
  const said: string[] = [];
  for (const s of await ownStates(sql, now, looks)) if (s.closed && s.since) {
    await keepOnce(sql, closeKey(s.group), s.closed);
    said.push(`${s.group} ${s.why}`);
  }
  return said;
}
