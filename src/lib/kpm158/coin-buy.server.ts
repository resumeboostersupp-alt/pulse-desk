// kpm158: the store side of coin-buy.ts, as buys14/own-buy.server.ts is of own-buy.ts. With no recorded pass it sends NO statement
// and answers null, so nothing on a page can differ. Anything that cannot be read leaves the group shut. Store only.
import type { Sql } from "../db.ts";
import { keepOnce, keptLook } from "../algo7/looks.server.ts";
import { algo11Params } from "../algo11/params.ts";
import type { Look } from "../bp7/sequential.ts";
import { SEQUENTIAL_LOOKS } from "../bp7/sequential-looks.ts";
import { keptRead, ownRecord, passOf, since, type Closed, type Since } from "../buys14/own-buy.ts";
import type { CoinBuys } from "./coin-buy.ts";
import { FORWARD } from "./ids.ts";

export const CLOSE_KEY = `kpm158-closed:${FORWARD.id}`;
export type CoinState = { open: boolean; why: string; venues: string[]; record?: string; since?: Since; closed?: Closed | null };
type Looks = Readonly<Record<string, readonly Look[]>>;

/** Whether the group is open now, and why. `looks` is given by tests only. */
export async function coinState(sql: Sql, now: number = Date.now(), looks: Looks = SEQUENTIAL_LOOKS): Promise<CoinState> {
  const today = new Date(now).toISOString().slice(0, 10), shut = (why: string, more: Partial<CoinState> = {}): CoinState => ({ open: false, why, venues: [], ...more });
  const pass = passOf(FORWARD, looks[FORWARD.id], today);
  if (!pass.ok) return shut(pass.why);
  try {
    const kept = await keptLook<{ also?: { byVenue?: Record<string, { mean?: unknown }> } }>(sql, `${algo11Params.keyPrefix}${FORWARD.id}:${pass.look.checkpoint}`);
    const test = keptRead(FORWARD.id, pass.look, kept);
    if (!test) return shut("the first reading kept in the store is missing or does not agree with the recorded look");
    const had = await keptLook<Closed>(sql, CLOSE_KEY);
    if (had) return shut(`closed on ${had.on}: ${had.said}`, { closed: had });
    // The judge's own read; it keeps only rows of the version the site runs, so a new version has none and the look's do not count.
    const { settledRows } = await import("./judge.server.ts");
    const rows = await settledRows(sql);
    if (!rows.some((r) => r.day <= test.on)) return shut("the test's own rows are not of the version the site now runs");
    const after = since(rows.flatMap((r) => (r.side && r.cost != null ? [{ day: r.day, side: r.side, cost: r.cost, yes: r.yes }] : [])), test.on, today);
    if (after.closed) return shut(`closed on ${after.closed.on}: ${after.closed.said}`, { since: after, closed: after.closed });
    const venues = Object.entries(kept?.also?.byVenue ?? {}).filter(([, x]) => typeof x?.mean === "number" && x.mean > 0).map(([v]) => v);
    return venues.length ? { open: true, why: "its test passed", venues, record: ownRecord(test, after), since: after, closed: null } : shut("no exchange's own bets came out above zero");
  } catch (e) {
    return shut(`could not be read: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`);
  }
}

/** What the bet pages read: null until the group is open (today: always). */
export async function coinBuys(sql: Sql, now: number = Date.now(), looks: Looks = SEQUENTIAL_LOOKS): Promise<CoinBuys | null> {
  const s = await coinState(sql, now, looks);
  if (!s.open) return null;
  const lines = await (await import("./live.server.ts")).coinLines(sql, now);
  return { venues: s.venues, record: s.record!, lines };
}
/** Keeps a close the first time a job sees it. Without a recorded pass it does nothing. */
export async function keepCoinClose(sql: Sql, now: number = Date.now(), looks: Looks = SEQUENTIAL_LOOKS): Promise<void> {
  const s = await coinState(sql, now, looks);
  if (s.closed && s.since) await keepOnce(sql, CLOSE_KEY, s.closed);
}
