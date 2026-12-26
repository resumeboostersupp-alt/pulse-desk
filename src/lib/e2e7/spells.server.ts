// e2e7 (register 2026-12-25-e2e7-gap-spells-joined-reading): the store half of spells.ts, for the read-only route
// /api/bets14?mode=e2e7-spells (cron secret, database window). Selects only: arb_sightings (the regular check's spells),
// gap_checks (each check's time and count) and the collector's run notes (how many Kalshi books each check read).
import type { Sql } from "../db.ts";
import { booksOfNote, spellTable, spellsNote, type GapCheck, type KeyedSpell } from "./spells.ts";
import { gapRulesNow } from "../e2e8/spell-rule.server.ts";

export async function readSpells(sql: Sql, opts: { since?: string | null } = {}): Promise<{ at: string; since: string | null; note: string } & ReturnType<typeof spellTable>> {
  const since = opts.since && /^\d{4}-\d{2}-\d{2}(T[\d:]+Z)?$/.test(opts.since) ? opts.since : null;
  const rows = (await sql.query(
    `select key, source, kind, extract(epoch from first_seen) * 1000 as f, extract(epoch from last_seen) * 1000 as l, checks, best_profit
       from arb_sightings where source = 'gaps' and ($1::timestamptz is null or last_seen >= $1::timestamptz)`,
    [since],
  )) as Array<Record<string, unknown>>;
  const spells: KeyedSpell[] = rows.map((x) => ({ key: String(x.key), source: String(x.source), kind: String(x.kind), firstSeen: Number(x.f), lastSeen: Number(x.l), checks: Number(x.checks) || 1, bestProfit: Number(x.best_profit) || 0 }));
  const from = spells.length ? new Date(Math.min(...spells.map((s) => s.firstSeen)) - 3600_000).toISOString() : (since ?? new Date().toISOString());
  const checks = ((await sql.query(`select extract(epoch from at) * 1000 as t, found from gap_checks where at >= $1::timestamptz order by at`, [from])) as Array<Record<string, unknown>>).map(
    (r): GapCheck => ({ at: Number(r.t), found: Number(r.found) || 0, books: null }),
  );
  // Each check is written inside a collector run, whose note is written when the run ends (within a few minutes).
  const notes = ((await sql.query(`select extract(epoch from at) * 1000 as t, note from collector_runs where at >= $1::timestamptz and note like '%gaps: %' order by at`, [from])) as Array<Record<string, unknown>>).map((r) => ({ t: Number(r.t), books: booksOfNote(String(r.note ?? "")) }));
  let j = 0;
  for (const c of checks) {
    while (j < notes.length && notes[j].t < c.at) j++;
    if (j < notes.length && notes[j].t - c.at < 5 * 60_000) c.books = notes[j].books;
  }
  // e2e8: spells first seen from the two-missed rule's first check are their own rule row.
  const table = spellTable(spells, checks, await gapRulesNow(sql));
  return { at: new Date().toISOString(), since, note: spellsNote(table), ...table };
}
