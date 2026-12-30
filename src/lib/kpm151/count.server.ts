// kpm151: /api/jobs?mode=kpm151-buys, reads only. Counts over every BUY now on the two boards (count.ts), the kept record's
// row counts by exchange and kind, and the age of the outside figures behind Best bets. Store only: no exchange is
// asked, and no ending of any bet is read.
import type { Sql } from "../db.ts";
import { countBuys, outsideAges, type BuyFacts, type OutsideAges } from "./count.ts";
import { writtenBuys, type Written } from "./so-far.server.ts";

export type BuysNow = { ok: true; at: string; facts: BuyFacts; written: Written; outside: OutsideAges };

export async function buysNow(sql: Sql, now: number = Date.now()): Promise<BuysNow> {
  const [{ displayBoard, boardVerdicts, rawVerdicts, twinKey }, { verdictContext }, { subjectOf }] = await Promise.all([import("../bets-board.server.ts"), import("../bet-verdict.server.ts"), import("../bets-board.ts")]);
  const s = await displayBoard(sql, now);
  const ctx = await verdictContext(sql, now).catch(() => null);
  const rows = s.rows.map((r) => ({ venue: r.venue, id: r.id, eventId: r.eventId, subject: subjectOf(r.category, r.event), exclusive: r.exclusive, seenAt: r.seenAt, row: r }));
  const facts = countBuys(rows, boardVerdicts(s, ctx, now), rawVerdicts(s, ctx, now), ctx?.refs ?? new Map(), (r) => twinKey((r as (typeof rows)[number]).row, s), now);
  const reads = (await sql.query(`select read from bet_outside where read->>'state' = 'same' limit 2000`).catch(() => [])) as Array<{ read: unknown }>;
  return { ok: true, at: new Date(now).toISOString(), facts, written: await writtenBuys(sql), outside: outsideAges(reads.map((r) => (typeof r.read === "string" ? JSON.parse(r.read) : r.read) as never), now) };
}
