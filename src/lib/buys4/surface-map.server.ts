// buys4 item 1: can a likely laggard carry a BUY today, and where would a reader see it? /api/jobs?mode=buys4-map reads
// each surface's newest stored names and counts those on the likely-laggard list in force (register
// 2026-12-20-learn2-laggard-forward). Before the first list (January 2027), or with fresh=1, it works the list out for
// the newest stored session and says so. buys9: `names` and `laggards` are the BUYs the page shows (the stricter rule,
// buys6/shown.ts); `older` keeps the count under the older rule, which the registered records grade. Reads only: nothing is
// written, shown on a page or graded.
import type { Sql } from "../db.ts";
import { LIST_KIND, type Frozen } from "../learn/laggard.ts";
import { FORMULA_KIND } from "../learn/learn5.ts";
import { WL_DAY_KIND } from "../learn/ratings.server.ts";
import { BEST_KIND, BEST_TOP } from "../screener-best.ts";
import { listDay, shownNames } from "../buys6/shown.ts";
import { readStrictDays } from "../buys6/shown.server.ts";
import { OPPS_KIND } from "../screener-opps.ts";
import { armGroups, SETUP_KIND, type SetupRec } from "../under10-setup.ts";
import { STRICT_KIND } from "../buys1/strict.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const page = (s: string) => s.toUpperCase().replace(/\./g, "-");

/** What a reader sees on that surface when a name is on the list. Checked against the pages' own code by the test. */
export type Handling = "warned" | "counts against it" | "left out" | "nothing";
export type SurfaceCount = { id: string; surface: string; handling: Handling; day: string | null; names: number; laggards: number; share: number | null; examples: string[]; /** The same surface under the older rule, the one its record keeps. */ older: { rule: string; day: string | null; names: number; laggards: number; share: number | null } };
export type SurfaceMap = { ok: true; list: { day: string; source: "in force" | "worked out now, not stored"; names: number; eligible: number | null } | null; why: string | null; surfaces: SurfaceCount[] };

export const HANDLING: ReadonlyArray<{ id: string; surface: string; handling: Handling }> = [
  { id: "signal-card", surface: "Signal card ($1B+ stocks)", handling: "warned" },
  { id: "every-stock", surface: "Every stock", handling: "warned" },
  { id: "every-stock-liquid", surface: "Every stock, $1M a day or more", handling: "warned" },
  { id: "best-buys", surface: "Best buys, first ten", handling: "counts against it" },
  { id: "opportunities", surface: "Opportunities, two or more readings agree", handling: "counts against it" },
  { id: "formula", surface: "Best buys, the formula's top ten", handling: "left out" },
  { id: "strict", surface: "The stricter BUY's forward record", handling: "left out" },
  { id: "undervalued", surface: "Undervalued", handling: "warned" },
  { id: "model", surface: "Model rating", handling: "warned" },
  { id: "swing", surface: "Swing setups", handling: "warned" },
  { id: "under10", surface: "Under $10, the setup's top fifth", handling: "warned" },
  { id: "picks", surface: "Picks, monthly stocks", handling: "warned" },
];

async function listFor(sql: Sql, fresh: boolean, model?: Frozen): Promise<{ list: SurfaceMap["list"]; symbols: Set<string>; why: string | null }> {
  const none = (why: string) => ({ list: null, symbols: new Set<string>(), why });
  if (!fresh) {
    const [l] = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = ${LIST_KIND} and subject = 'stocks' order by slot desc limit 1`;
    const d = l ? asJson<{ rows?: Array<[string, ...unknown[]]>; eligible?: number }>(l.detail) : null;
    if (d?.rows?.length) return { list: { day: String(l.slot).slice(0, 10), source: "in force", names: d.rows.length, eligible: d.eligible ?? null }, symbols: new Set(d.rows.map((r) => page(String(r[0])))), why: null };
  }
  const frozen = model ?? (await import("../learn/laggard-model.ts")).laggardModel;
  if (!frozen) return none("the frozen model is not in this build");
  const spy = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day > (select max(day) from closes_daily where symbol = 'SPY') - 430 order by day`;
  if (spy.length < 2) return none("no SPY close stored");
  // as the monthly job: a session is read once the next one is stored, so every stock's close for it is in
  const day = String(spy[spy.length - 2].day).slice(0, 10);
  const { listOf } = await import("../learn/laggard.server.ts");
  const { rows, got, why } = await listOf(sql, day, spy, frozen as Frozen);
  if (why) return none(`no list for ${day}: ${why}`);
  if (!got) return none(`only ${rows.length} eligible names on ${day}`);
  return { list: { day, source: "worked out now, not stored", names: got.list.length, eligible: got.eligible }, symbols: new Set(got.list.map((r) => page(r[0]))), why: null };
}

export async function surfaceMap(sql: Sql, opts: { fresh?: boolean; model?: Frozen; now?: number } = {}): Promise<SurfaceMap> {
  const { list, symbols, why } = await listFor(sql, opts.fresh === true, opts.model);
  const names = new Map<string, { day: string | null; names: string[] }>();
  const every = await sql<{ symbol: string; day: string; in_scan: boolean; liquidity: string | null }>`
    select symbol, day::text as day, in_scan, liquidity from screener_rows where day = (select max(day) from screener_rows) and verdict in (1, 2) and kind in ('stock', 'adr')`;
  const day = every[0] ? String(every[0].day).slice(0, 10) : null;
  names.set("signal-card", { day, names: every.filter((r) => r.in_scan).map((r) => r.symbol) });
  names.set("every-stock", { day, names: every.map((r) => r.symbol) });
  names.set("every-stock-liquid", { day, names: every.filter((r) => r.liquidity === "liquid").map((r) => r.symbol) });
  const latest = async (kind: string) => {
    const [r] = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = ${kind} order by slot desc limit 1`;
    return r ? { day: String(r.slot).slice(0, 10), d: asJson<Record<string, unknown[][]>>(r.detail) } : null;
  };
  const put = (id: string, x: Awaited<ReturnType<typeof latest>>, pick: (d: Record<string, unknown[][]>) => unknown[][] | undefined) => names.set(id, { day: x?.day ?? null, names: (x ? pick(x.d) ?? [] : []).map((r) => String(r[0])) });
  put("best-buys", await latest(BEST_KIND), (d) => d.top);
  put("opportunities", await latest(OPPS_KIND), (d) => d.rows?.filter((r) => Number(r[1]) >= 2));
  put("formula", await latest(FORMULA_KIND), (d) => d.top);
  put("strict", await latest(STRICT_KIND), (d) => d.names);
  put("model", await latest(WL_DAY_KIND), (d) => d.rows?.filter((r) => Number(r[3]) > 0));
  put("swing", await latest("swing-setups-day"), (d) => d.rows);
  put("under10", await latest(SETUP_KIND), (d) => armGroups(d as unknown as SetupRec).top.map((x) => [x]));
  const value = await sql<{ symbol: string; day: string }>`select symbol, day::text as day from value_rows where not_buy = 0`;
  names.set("undervalued", { day: value[0] ? String(value[0].day).slice(0, 10) : null, names: value.map((r) => r.symbol) });
  const picks = await sql<{ subject: string; slot: string }>`select subject, slot::text as slot from estimates where kind = 'picks-buy' and slot = (select max(slot) from estimates where kind = 'picks-buy')`;
  names.set("picks", { day: picks[0]?.slot ?? null, names: picks.map((r) => r.subject) });
  // buys9: what each page shows. A list that names BUYs shows only the stricter rule's; the formula's top ten and the
  // forward record are lists of their own and are drawn as they are kept.
  const strict = await readStrictDays(sql), now = opts.now ?? Date.now();
  const buys = new Set(shownNames(strict, day).map((x) => page(x.symbol))), on = day && listDay(strict, day);
  const [best, opps] = await Promise.all([
    import("../screener-best.server.ts").then((m) => m.bestPage(sql, now)).catch(() => null),
    import("../screener-opps.server.ts").then((m) => m.opportunitiesPage(sql, now)).catch(() => null),
  ]);
  const value2 = await sql<{ symbol: string }>`select symbol from value_rows`;
  const lists: Record<string, { day: string | null; names: string[] }> = {
    "best-buys": { day: best?.last ?? null, names: (best?.rows ?? []).slice(0, BEST_TOP).map((r) => r.symbol) },
    opportunities: { day: opps?.last ?? null, names: (opps?.rows ?? []).filter((r) => r.evidence >= 2).map((r) => r.symbol) },
    undervalued: { day: names.get("undervalued")!.day, names: value2.map((r) => r.symbol).filter((s) => buys.has(page(s))) },
  };
  const shownOn = (id: string): { day: string | null; names: string[] } => {
    const x = names.get(id)!;
    if (id === "formula" || id === "strict") return x;
    return lists[id] ?? { day: ["signal-card", "every-stock", "every-stock-liquid"].includes(id) ? on : x.day, names: x.names.filter((s) => buys.has(page(s))) };
  };
  const count = (x: { day: string | null; names: string[] }) => {
    const all = [...new Set(x.names.map(page))], bad = all.filter((s) => symbols.has(s)).sort();
    return { day: x.day, names: all.length, laggards: bad.length, share: list && all.length ? Math.round((bad.length / all.length) * 1e4) / 1e4 : null, examples: bad.slice(0, 8) };
  };
  return {
    ok: true, list, why,
    surfaces: HANDLING.map((h) => {
      const { examples: _, ...older } = count(names.get(h.id)!);
      return { ...h, ...count(shownOn(h.id)), older: { rule: h.id === "undervalued" ? "value check" : "older rule", ...older } };
    }),
  };
}
