// buys1 item 4: writes and grades the stricter BUY's shadow record (strict.ts; register
// 2026-12-27-buys1-strict-buy-forward). Runs inside the learn5-card call of learn1-ratings.yml. Store only, no outside
// host. Its notes and its kv card hold counts, never a return: the returns are read at the registered looks only.
import type { Sql } from "../db.ts";
import { lastClosedSession, sessionsBetween } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { onTime } from "../sig6/on-time.ts";
import { dueDay, noPricesNote } from "../audit37/due-day.ts";
import { gradeFromNext, type FromNextClose } from "../tests2/strict-next.ts";
import * as S from "./strict.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const page = (s: string) => s.replace(/\./g, "-");

export type StrictRow = S.StrictInput & { name: string; liquidity: string | null; inScan: boolean };
/** The likely-laggard list in force on a session, or null before the first one (January 2027's). */
export async function laggardsInForce(sql: Sql, day: string): Promise<{ symbols: Set<string>; asOf: string } | null> {
  const [l] = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = 'learn2-laggard-list' and subject = 'stocks' and slot::text <= ${day} order by slot desc limit 1`;
  const list = l ? asJson<{ rows?: Array<[string, ...unknown[]]> }>(l.detail).rows ?? [] : [];
  return list.length ? { symbols: new Set(list.map((r) => page(String(r[0])))), asOf: String(l.slot).slice(0, 10) } : null;
}
/** The session's Screener rows, every reading; null while no likely-laggard list is in force. */
export async function strictInputs(sql: Sql, day: string): Promise<StrictRow[] | null> {
  const lag = await laggardsInForce(sql, day);
  return lag ? await strictRowsOf(sql, day, lag.symbols) : null;
}
/** buys6: the same rows with a given list marked (the pages read them before the first list is out; the record waits for it). */
export async function strictRowsOf(sql: Sql, day: string, lag: ReadonlySet<string>): Promise<StrictRow[]> {
  const rows = await sql<{ symbol: string; name: string; close: number; verdict: number | null; liquidity: string | null; dollar_vol: number | null; dv_basis: string | null; in_scan: boolean }>`
    select symbol, name, close, verdict, liquidity, dollar_vol, dv_basis, in_scan from screener_rows where day = ${day}::date and verdict is not null and close is not null and kind in ('stock', 'adr')`;
  return rows.map((r) => ({ symbol: String(r.symbol), name: String(r.name ?? ""), close: Number(r.close), verdict: r.verdict == null ? null : Number(r.verdict), dollarVol: r.dollar_vol == null ? null : Number(r.dollar_vol), dvBasis: r.dv_basis ?? null, liquidity: r.liquidity ?? null, inScan: Boolean(r.in_scan), laggard: lag.has(page(String(r.symbol))) }));
}

/** SPY's close above its own 200-session average at the session, with both figures (e2e15); null when its stored closes do not reach it. */
export async function marketAt(sql: Sql, day: string): Promise<{ up: boolean; spy: { close: number; avg: number } } | null> {
  const spy = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day > ${day}::date - 400 and day <= ${day}::date order by day`;
  if (String(spy.at(-1)?.day ?? "").slice(0, 10) !== day) return null;
  const closes = spy.map((r) => Number(r.c)), up = S.marketUp(closes), last = closes.slice(-S.S1.sma);
  return up == null ? null : { up, spy: { close: last[last.length - 1], avg: last.reduce((a, b) => a + b, 0) / last.length } };
}
export const marketUpOn = async (sql: Sql, day: string): Promise<boolean | null> => (await marketAt(sql, day))?.up ?? null;

/** e2e15: why nearHighs could not read a 52-week high (the codes of signals/asset-signal.ts, which hold the page's words); the rule itself only needs the null. */
export type NoHigh = -19 | -22 | -23 | -24;
const unreadHigh = (closes: readonly number[]): NoHigh => (closes.length < S.S1.bars ? -19 : -24);

/** symbol -> near its 52-week high; null with a short history or a stored split inside the name's own closes (`why` is told which). */
export async function nearHighs(sql: Sql, names: ReadonlyArray<{ symbol: string; inScan: boolean }>, day: string, why?: Map<string, NoHigh>): Promise<Map<string, boolean | null>> {
  const put = (s: string, closes: readonly number[]) => {
    const v = S.nearHigh(closes);
    out.set(s, v);
    if (v == null) why?.set(s, unreadHigh(closes));
    else why?.delete(s);
  };
  // Until its closes are found to reach the session, a name has no close for it.
  for (const n of names) why?.set(n.symbol, -22);
  const out = new Map<string, boolean | null>(names.map((n) => [n.symbol, null]));
  const scan = names.filter((n) => n.inScan).map((n) => n.symbol), own = names.filter((n) => !n.inScan).map((n) => n.symbol);
  if (scan.length) {
    const by = new Map<string, Array<[string, number]>>();
    for (const r of await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${scan}::text[]) and day > ${day}::date - 400 and day <= ${day}::date order by symbol, day`) {
      const s = String(r.symbol);
      by.set(s, [...(by.get(s) ?? []), [String(r.day).slice(0, 10), Number(r.c)]]);
    }
    for (const [s, v] of by) if (v.at(-1)![0] === day) put(s, v.map((x) => x[1]));
  }
  if (own.length) {
    const { readPacks } = await import("../screener-every.server.ts");
    const { storedSplits } = await import("../sig2/pack-splits.server.ts");
    const packs = await readPacks(sql, own);
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
    const split = await storedSplits(sql, own, from, day);
    for (const s of own) {
      const p = packs.get(s)?.pack, i = p ? p.d.indexOf(day) : -1;
      if (!p || i < 0) continue;
      const first = p.d[Math.max(0, i - S.S1.bars + 1)];
      if ((split.get(s) ?? []).some((e) => e.day > first)) {
        why?.set(s, -23);
        continue;
      }
      put(s, p.c.slice(0, i + 1));
    }
  }
  return out;
}

/** Once a session, the newest closed one, written once. */
export async function writeStrict(sql: Sql, day: string): Promise<string> {
  const [had] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${S.STRICT_KIND} and subject = 'stocks' and slot = ${day}`;
  if (Number(had?.n ?? 0)) return `${day} already written`;
  const { sessionCoverage } = await import("../screener-opps.server.ts");
  const { unread } = await sessionCoverage(sql, day);
  if (unread) return `waits: ${unread}`;
  const rows = await strictInputs(sql, day);
  if (!rows) return "waits: no likely-laggard list in force yet (the first is January 2027's)";
  const up = await marketUpOn(sql, day);
  if (up == null) return `waits: SPY's stored closes do not reach ${day}`;
  // The Best buys record's own two cuts: trust-band blank checks out, one share class per company.
  const trust = (await import("../sig13/trust-band.ts")).leaveOutTrustBand(rows);
  const one = await (await import("../sig7/one-class.server.ts")).oneClassOf(sql, trust.kept);
  const strong = up ? one.kept.filter((x) => x.verdict === 2 && S.easyToTrade(x)) : [];
  const d = S.strictRecordOf(day, one.kept, up, await nearHighs(sql, strong, day));
  if (!d.base.length) return "waits: no stock easy to trade was read for the session";
  const due = new Date(Date.parse(`${sessionAfter(day, S.S1.h)}T21:00:00Z`)).toISOString();
  const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${S.STRICT_KIND}, 'stocks', ${day}, ${due}::timestamptz, ${d.names.length}::float8, ${JSON.stringify(d)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
  return ins.length ? `${day} written (${d.names.length} names of ${d.strong} strong, ${d.unread} left out for their history)` : `${day} already written`;
}

type Deps = {
  stored: string | null; until: number;
  closesFor: (symbols: readonly string[], a: string, b: string) => Promise<Map<string, [number | null, number | null]> & { split?: string[] }>;
  spyFor: (days: readonly string[]) => Promise<Map<string, number>>;
  /** audit37: the unplanned closed days; the calendar's own list when left out. */
  closed?: ReadonlySet<string>;
};
async function fromNext(d: S.StrictDetail, hd: string, o: Deps): Promise<FromNextClose | null> {
  const from = sessionAfter(d.day, 1);
  const closes = await o.closesFor([...new Set([...d.names, ...d.base].map((x) => x[0]))], from, hd);
  const spy = await o.spyFor([from, hd]);
  return gradeFromNext(d, from, hd, closes, [spy.get(from) ?? null, spy.get(hd) ?? null]);
}
export async function gradeStrictRecords(sql: Sql, o: Deps): Promise<{ graded: number; waiting: number; shut?: string[] }> {
  const { decidedShare } = await import("../sig2/pack-splits.ts");
  let graded = 0, waiting = 0;
  const shut = new Set<string>();
  for (const row of await sql<{ id: number; slot: string }>`select id, slot::text as slot from estimates where kind = ${S.STRICT_KIND} and subject = 'stocks' and graded_at is null order by slot`) {
    const day = String(row.slot).slice(0, 10), hd = dueDay(sessionAfter(day, S.S1.h), o.closed);
    if (!o.stored || hd > o.stored || Date.now() > o.until) { waiting++; continue; }
    const [got] = await sql<{ detail: unknown }>`select detail from estimates where id = ${row.id}`;
    const d = asJson<S.StrictDetail>(got.detail);
    const closes = await o.closesFor([...new Set([...d.names, ...d.base].map((x) => x[0]))], day, hd);
    if (d.names.length && decidedShare(d.names.map((x) => x[0]), closes, closes.split ?? []) < S.S1.decided && sessionsBetween(hd, o.stored) < S.S1.waitSessions) { waiting++; continue; }
    const spy = await o.spyFor([day, hd]);
    const out = S.gradeStrict(d, hd, closes, [spy.get(day) ?? null, spy.get(hd) ?? null]);
    if (!out) {
      waiting++;
      if (hd < o.stored && spy.get(hd) == null) shut.add(hd);
      continue;
    }
    // tests2 (2026-12-29-tests2-strict-buy-from-next-close): the same lists from the next session's close, described only; it never costs the registered grade.
    const next = await fromNext(d, hd, o).catch(() => null);
    await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, outcome, detail)
      values (${S.STRICT_KIND_20}, 'stocks', ${day}, now(), now(), ${out.rule.n}::float8, ${JSON.stringify(next ? { ...out, fromNextClose: next } : out)}::jsonb, ${JSON.stringify({ registerId: S.STRICT_ID, day })}::jsonb) on conflict (kind, subject, slot) do nothing`;
    await sql`update estimates set graded_at = now() where id = ${row.id} and graded_at is null`;
    graded++;
  }
  return { graded, waiting, ...(shut.size ? { shut: [...shut] } : {}) };
}

/** The learn5-card call's step: write the newest closed session, grade what is due, keep the counts. */
export async function runStrict(sql: Sql, now: Date = new Date()): Promise<string> {
  const day = lastClosedSession(now.getTime(), 15);
  // tests2 (register 2026-12-29-tests2-strict-buy-written-on-time): never a session written after the next one opened.
  const wrote = onTime(day, now).onTime ? await writeStrict(sql, day) : `${day} not written: the next session has opened, so it is left out`;
  const { labelCloses, spyOn } = await import("../screener-forward.server.ts");
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const g = await gradeStrictRecords(sql, { stored: latest?.day ? String(latest.day).slice(0, 10) : null, until: Date.now() + 15_000, closesFor: (s, a, b) => labelCloses(sql, s, a, b), spyFor: (d) => spyOn(sql, d) });
  const days = await sql<{ day: string; names: number }>`select slot::text as day, quoted as names from estimates where kind = ${S.STRICT_KIND} and subject = 'stocks'`;
  const [k] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${S.STRICT_KIND_20} and subject = 'stocks'`;
  if (days.length) {
    const card = S.strictCardOf(days.map((d) => ({ day: String(d.day).slice(0, 10), names: Number(d.names) })), Number(k?.n ?? 0));
    await sql`insert into kv (key, value, at) values (${S.STRICT_CARD_KEY}, ${JSON.stringify(card)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  }
  return `strict BUY's forward record: ${wrote}; graded ${g.graded}, waiting ${g.waiting}${(g.shut ?? []).map((d) => `; ${noPricesNote(d)}`).join("")}`;
}
