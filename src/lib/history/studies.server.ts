// Runs of the stage C registrations on the deployed server (/api/jobs?datafound=j1|j5); each result is stored in kv
// with its inputs counted, so any figure cited later comes from a stored run. Store reads only.
import { filedWhen, previousSession } from "./digest.ts";
import { describeHalts, scorePart } from "./studies.ts";
import { toYahoo } from "../symbols.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

async function closeMap(sql: Sql, pairs: ReadonlyArray<[string, string]>): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < pairs.length; i += 5000) {
    const part = pairs.slice(i, i + 5000);
    const rows = await sql.query(
      `select c.symbol, c.day, c.close * c.adj_factor as c from closes_daily c join unnest($1::text[], $2::date[]) as x(s, d) on c.symbol = x.s and c.day = x.d`,
      [part.map((p) => p[0]), part.map((p) => p[1])],
    );
    for (const r of rows as Array<{ symbol: string; day: unknown; c: number }>) out.set(`${r.symbol}|${dayOf(r.day)}`, Number(r.c));
  }
  return out;
}

type Kept = { ranAt?: string; A1?: { passes: boolean | null }; A2?: { passes: boolean | null } };
/** earn4: what an earlier run left behind, read only: nothing is worked out. `stored` is null when the study was never run. */
export async function storedStudy(sql: Sql, id: "j1" | "j5"): Promise<{ id: string; stored: Kept | null; at: string | null }> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${`datafound-study:${id}`}`;
  return { id, stored: row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as Kept) : null, at: row?.at ?? null };
}

export async function runJ1(sql: Sql): Promise<unknown> {
  // earn4: scored once. An answer with a verdict in it is given back, never worked out again over it.
  const { stored } = await storedStudy(sql, "j1");
  if (stored?.A1?.passes != null || stored?.A2?.passes != null) return { ...stored, already: true };
  // clock 1: the rows on the reading of the SEC's clock this test was registered with (earn3).
  const rows = await sql<{ symbol: string; accepted_at: unknown; session: unknown }>`select symbol, accepted_at, session from filing_reactions where symbol <> '' and ret is not null and spy_ret is not null and clock = 1`;
  const items = rows.map((r) => {
    const at = r.accepted_at instanceof Date ? r.accepted_at.getTime() : Date.parse(String(r.accepted_at));
    const session = dayOf(r.session);
    const prev = previousSession(session);
    const when = filedWhen(at);
    const filingDay = new Date(at).toISOString().slice(0, 10);
    return { symbol: r.symbol, session, prev, prev2: previousSession(prev), when, filingDay };
  });
  const need: Array<[string, string]> = [];
  for (const it of items) for (const s of [it.symbol, "SPY"]) for (const d of [it.session, it.prev, it.prev2]) need.push([s, d]);
  const c = await closeMap(sql, need);
  const abn = (sym: string, day: string, before: string): number | null => {
    const a = c.get(`${sym}|${day}`), b = c.get(`${sym}|${before}`), s1 = c.get(`SPY|${day}`), s0 = c.get(`SPY|${before}`);
    return a != null && b && s1 != null && s0 ? Math.abs(a / b - 1 - (s1 / s0 - 1)) : null;
  };
  const a1: number[] = [];
  const a2: number[] = [];
  const split: Record<string, number> = {};
  for (const it of items) {
    split[it.when] = (split[it.when] ?? 0) + 1;
    const r = abn(it.symbol, it.session, it.prev);
    const before = abn(it.symbol, it.prev, it.prev2);
    if (r != null && before != null) {
      a1.push(r - before);
      // After the close on a session day: the filing day's own session is the one before the reaction session.
      if (it.when === "after close" && it.prev === it.filingDay) a2.push(r - before);
    }
  }
  const [counts] = await sql<{ all: number; no_sym: number; no_close: number }>`select (select count(*) from sec_filings where items ~ '(^|,)\\s*2\\.02')::int as all, (select count(*) from filing_reactions where symbol = '')::int as no_sym, (select count(*) from filing_reactions where symbol <> '' and ret is null)::int as no_close`;
  const result = { registration: "2026-12-13-datafound-j1-filing-reaction", ranAt: new Date().toISOString(), A1: scorePart(a1, 300), A2: scorePart(a2, 100), counts: { ...counts, joined: rows.length, when: split } };
  await sql`insert into kv (key, value, at) values ('datafound-study:j1', ${JSON.stringify(result)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return result;
}

export async function runJ5(sql: Sql): Promise<unknown> {
  const halts = await sql<{ symbol: string; halt_at: string; code: string }>`select symbol, halt_at, code from halts`;
  const { nextSession, sessionOnOrBefore } = await import("../nyse-calendar.ts");
  const items = halts.map((h) => {
    const day = sessionOnOrBefore(h.halt_at.slice(0, 10));
    return { symbol: toYahoo(h.symbol), code: h.code, day, next: nextSession(day) };
  });
  const need: Array<[string, string]> = [];
  for (const it of items) for (const s of [it.symbol, "SPY"]) need.push([s, it.day], [s, it.next]);
  const c = await closeMap(sql, need);
  const out = items.map((it) => {
    const a = c.get(`${it.symbol}|${it.next}`), b = c.get(`${it.symbol}|${it.day}`), s1 = c.get(`SPY|${it.next}`), s0 = c.get(`SPY|${it.day}`);
    return { code: it.code, rel: a != null && b && s1 != null && s0 ? a / b - 1 - (s1 / s0 - 1) : null };
  });
  const range = halts.length ? { from: halts.map((h) => h.halt_at).sort()[0].slice(0, 10), to: halts.map((h) => h.halt_at).sort().at(-1)!.slice(0, 10) } : null;
  const result = { registration: "2026-12-13-datafound-j5-halts-descriptive", ranAt: new Date().toISOString(), descriptive: true, range, groups: describeHalts(out) };
  await sql`insert into kv (key, value, at) values ('datafound-study:j5', ${JSON.stringify(result)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return result;
}
