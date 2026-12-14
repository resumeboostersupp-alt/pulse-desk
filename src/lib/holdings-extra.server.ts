// What the site already holds on each of a visitor's holdings, read in one batch from the site's own store: the
// earnings date Nasdaq gave when the stock's earnings were last read (kv "earnings-outlook:<SYMBOL>"), the open
// earnings-beat chance written for it (estimates, kind "earnings-beat"), and the site's own lists naming it
// (stock-lists.server.ts). No outside source is asked here. Nothing changes a prediction, pick or ranking.
//
// The pure parts are in holdings-extra.ts (tested by holdings-extra.test.ts); the database and the lists are
// imported lazily inside loadHoldingsExtra.

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type HoldingExtra = {
  symbol: string;
  /** Expected report day YYYY-MM-DD, and when in the day, as Nasdaq last gave it. null when nothing is stored. */
  earnings: { date: string | null; timing: string | null; quarter: string | null; readAt: string } | null;
  /** The open earnings-beat chance stored for the next report (0 to 1), and when it was written. */
  beat: { chance: number; madeAt: string; forQuarter: string | null } | null;
  /** The site's lists naming the stock, in one sentence, or null. */
  lists: string | null;
  /** Splits on file (new shares per old, by day), so "since paid" is worked on today's share basis (dataaudit9 stage B). */
  splits?: Array<{ day: string; factor: number }>;
};
export type HoldingsExtra = { rows: Record<string, HoldingExtra>; beatVerdict: string | null; at: string };

import { earningsFrom } from "./holdings-extra.ts";

const SYMBOL = /^[A-Z]{1,5}([.-][A-Z])?$/;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const iso = (x: unknown): string | null => {
  const t = typeof x === "string" || x instanceof Date ? Date.parse(String(x instanceof Date ? x.toISOString() : x)) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

const kept = new Map<string, { at: number; value: Promise<HoldingsExtra> }>();
export const HOLDINGS_EXTRA_KEPT_MS = 3 * 60_000;

/** One batch for up to 60 stock symbols. Never throws: a part that fails is simply absent. Kept 3 minutes per server. */
export async function loadHoldingsExtra(symbolsIn: string[], now: number = Date.now(), sqlIn?: Sql | null): Promise<HoldingsExtra> {
  const symbols = [...new Set(symbolsIn.map((s) => String(s ?? "").trim().toUpperCase()).filter((s) => SYMBOL.test(s)))].sort().slice(0, 60);
  const key = symbols.join(",");
  const hit = sqlIn === undefined ? kept.get(key) : undefined;
  if (hit && now - hit.at < HOLDINGS_EXTRA_KEPT_MS) return hit.value;
  const value = (async (): Promise<HoldingsExtra> => {
    const rows: Record<string, HoldingExtra> = Object.fromEntries(symbols.map((s) => [s, { symbol: s, earnings: null, beat: null, lists: null }]));
    const out: HoldingsExtra = { rows, beatVerdict: null, at: new Date(now).toISOString() };
    try {
      out.beatVerdict = String(((await import("./earnings-beat-results.ts")).earningsBeatResults as { verdict?: unknown }).verdict ?? "") || null;
    } catch { /* no verdict on file */ }
    if (!symbols.length) return out;
    let sql: Sql | null = sqlIn ?? null;
    if (sqlIn === undefined) {
      try {
        sql = await (await import("@/lib/db")).getSql();
      } catch {
        sql = null;
      }
    }
    if (!sql) return out;
    const db = sql;
    const keys = symbols.map((s) => `earnings-outlook:${s}`);
    await Promise.all([
      (async () => {
        const found = await db<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
        for (const r of found) {
          const s = r.key.slice("earnings-outlook:".length);
          if (rows[s]) rows[s].earnings = earningsFrom(r.value);
        }
      })().catch(() => undefined),
      (async () => {
        const found = await db<{ subject: string; quoted: number | null; made_at: string; detail: unknown }>`
          select distinct on (subject) subject, quoted, made_at::text as made_at, detail from estimates
          where kind = 'earnings-beat' and graded_at is null and subject = any(${symbols}::text[]) order by subject, made_at desc`;
        for (const r of found) {
          const chance = Number(r.quoted);
          const madeAt = iso(r.made_at);
          if (!rows[r.subject] || !Number.isFinite(chance) || chance < 0 || chance > 1 || !madeAt) continue;
          const d = (() => {
            try {
              return asJson<{ forQuarter?: unknown }>(r.detail);
            } catch {
              return null;
            }
          })();
          rows[r.subject].beat = { chance, madeAt, forQuarter: typeof d?.forQuarter === "string" ? d.forQuarter : null };
        }
      })().catch(() => undefined),
      (async () => {
        // dataaudit9 stage B: the splits the site holds (Marketstack's splits table and the Dividends tab's Yahoo
        // splits, as the Congress tab reads them); splitFactorAfter treats one split dated twice as one.
        const found = await db<{ symbol: string; day: string; factor: number }>`
          select symbol, day::text as day, factor from marketstack_splits where symbol = any(${symbols}::text[]) and factor > 0
          union all
          select replace(p.symbol, '-', '.'), e->>'day', (e->>'ratio')::float8
            from dividend_profiles p, jsonb_array_elements(case when jsonb_typeof(p.splits) = 'array' then p.splits else '[]'::jsonb end) e
            where replace(p.symbol, '-', '.') = any(${symbols}::text[])`;
        for (const r of found) {
          const s = String(r.symbol).toUpperCase();
          const factor = Number(r.factor);
          if (!rows[s] || !(factor > 0) || !/^\d{4}-\d{2}-\d{2}/.test(String(r.day))) continue;
          (rows[s].splits ??= []).push({ day: String(r.day).slice(0, 10), factor });
        }
      })().catch(() => undefined),
      (async () => {
        const { loadListStores, listNotes } = await import("@/lib/stock-lists.server");
        const notes = listNotes(symbols, await loadListStores(db));
        for (const s of symbols) rows[s].lists = notes[s] ?? null;
      })().catch(() => undefined),
    ]);
    return out;
  })();
  if (sqlIn === undefined) {
    kept.set(key, { at: now, value });
    if (kept.size > 200) kept.delete(kept.keys().next().value as string);
  }
  return value;
}
