// earn6 (2026-12-30-earn6-filing-reaction-right-clock): J1's question on the SEC's time read right. Whether a results filing's
// own time places it on the session that holds the news. A check of the store, not a trading test. Store only, scored once
// (/api/jobs?datafound=j1-right); the answer is kept in kv and given back afterwards. J1's own rows, code and entry are not
// touched: by J1's kill rule its rows on the late reading are marked as not aligned (Data status).
import type { Sql } from "../db.ts";
import { hasRawSql, lateReading, rawMomentSql } from "../filings/clock.ts";
import { filedWhen, previousSession, reactionSession } from "./digest.ts";
import { scorePart, type PartResult } from "./studies.ts";

export const KEY = "datafound-study:j1-right", MOST = 6000;
const REGISTRATION = "2026-12-30-earn6-filing-reaction-right-clock";
type Item = { symbol: string; at: number; session: string; late: string };
export type J1Right = { registration: string; ranAt: string; filings: number; A1: PartResult; A2: PartResult; A3: PartResult; counts: { when: Record<string, number>; missingClose: number; otherSession: number } };

export async function storedJ1Right(sql: Sql): Promise<J1Right | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${KEY}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as J1Right) : null;
}
export async function runJ1Right(sql: Sql, now = Date.now()): Promise<{ result: J1Right; already: boolean }> {
  const had = await storedJ1Right(sql);
  if (had && [had.A1, had.A2, had.A3].some((p) => p?.passes != null)) return { result: had, already: true };
  const rows = await sql.query<{ symbol: string; at: unknown }>(`select r.symbol, ${rawMomentSql("f")} as at from filing_reactions r join sec_filings f on f.accession = r.accession
    where r.symbol <> '' and ${hasRawSql("f")} and f.filed >= '2019-01-01' and not (f.filed between '2023-01-01' and '2024-12-31') order by md5(f.accession) limit $1`, [MOST]);
  const items: Item[] = rows.map((r) => { const at = r.at instanceof Date ? r.at.getTime() : Date.parse(String(r.at)); return { symbol: r.symbol, at, session: reactionSession(at), late: reactionSession(Date.parse(lateReading(new Date(at))!)) }; });
  const need = new Set<string>();
  for (const it of items) for (const d of [it.session, it.late]) { const p = previousSession(d); for (const x of [d, p, previousSession(p)]) { need.add(`${it.symbol}|${x}`); need.add(`SPY|${x}`); } }
  const close = new Map<string, number>(), pairs = [...need].map((k) => k.split("|"));
  for (let i = 0; i < pairs.length; i += 5000) {
    const part = pairs.slice(i, i + 5000);
    const got = await sql.query<{ symbol: string; day: string; c: number }>(`select c.symbol, c.day::text as day, c.close * c.adj_factor as c from closes_daily c join unnest($1::text[], $2::date[]) as x(s, d) on c.symbol = x.s and c.day = x.d`, [part.map((p) => p[0]), part.map((p) => p[1])]);
    for (const g of got) close.set(`${g.symbol}|${String(g.day).slice(0, 10)}`, Number(g.c));
  }
  /** The absolute close-to-close move of a session less SPY's; null when a close is missing. */
  const size = (s: string, day: string): number | null => { const b = previousSession(day), [a1, a0, m1, m0] = [close.get(`${s}|${day}`), close.get(`${s}|${b}`), close.get(`SPY|${day}`), close.get(`SPY|${b}`)]; return a1 != null && a0 && m1 != null && m0 ? Math.abs(a1 / a0 - m1 / m0) : null; };
  const d1: number[] = [], d2: number[] = [], d3: number[] = [], when: Record<string, number> = {}; let missingClose = 0, otherSession = 0;
  for (const it of items) {
    const w = filedWhen(it.at), prev = previousSession(it.session), on = size(it.symbol, it.session), before = size(it.symbol, prev);
    when[w] = (when[w] ?? 0) + 1;
    if (on == null || before == null) { missingClose++; continue; }
    d1.push(on - before);
    // taken after the close of a session day: that day's own session is the one before the session of the news
    if (w === "after close" && new Date(it.at).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) === prev) d2.push(on - before);
    if (it.late !== it.session) { otherSession++; const late = size(it.symbol, it.late); if (late != null) d3.push(on - late); }
  }
  const result: J1Right = { registration: REGISTRATION, ranAt: new Date(now).toISOString(), filings: items.length, A1: scorePart(d1, 300), A2: scorePart(d2, 100), A3: scorePart(d3, 100), counts: { when, missingClose, otherSession } };
  await sql`insert into kv (key, value, at) values (${KEY}, ${JSON.stringify(result)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { result, already: false };
}
