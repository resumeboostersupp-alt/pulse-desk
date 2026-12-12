// The "Signals firing" strip's one read (signals2, 2026-12-08): for a tab, every registry signal listed there, its
// after-cost verdict (edge ledger, else its registered test's state through the test ledger) and, for signals whose
// daily list the board keeps, today's list with its as-of. One kv read (Today's board, "board-today"); verdicts are
// read from the shipped results files and kept in memory for the life of the function instance.
import type { Sql } from "../db.ts";
import { edgeLedger } from "../edge-ledger-results.ts";
import { verdictState, type RegisterEntry } from "../test-ledger.ts";
import { signalVerdict, signalsForTab, type SignalVerdict, type SiteSignal, type StripTab } from "./registry.ts";

export type StripFiring = { symbols: Array<{ symbol: string; name: string | null }>; total: number | null; asOf: string | null; emptyNote: string | null };

export type StripRow = Pick<SiteSignal, "id" | "name" | "firesOn" | "horizon" | "family" | "asOf"> &
  SignalVerdict & {
    testId: string;
    /** Today's list (board signals), or null with `firingWhy` when no list is kept. */
    firing: StripFiring | null;
    firingWhy: string | null;
    /** "page": the page passes its own rows (the strip shows what the page marks). */
    pageFiring: boolean;
  };

export type StripView = { tab: StripTab; boardAt: string | null; rows: StripRow[] };

let verdictCache: Map<string, { state: ReturnType<typeof verdictState>; word: string }> | null = null;

async function testStates(ids: readonly string[], register: () => Promise<RegisterEntry[]>): Promise<Map<string, { state: ReturnType<typeof verdictState>; word: string }>> {
  if (!verdictCache) verdictCache = new Map();
  const missing = ids.filter((id) => !verdictCache!.has(id));
  if (missing.length) {
    const [{ verdictFor }, entries] = await Promise.all([import("../test-ledger.ts"), register()]);
    for (const id of missing) {
      const out = await verdictFor(id, entries);
      verdictCache.set(id, { state: verdictState(out.verdict), word: out.verdict });
    }
  }
  return verdictCache;
}

type BoardLite = { at: string; signals: Array<{ id: string; firings: Array<{ symbol: string; name: string | null }>; total: number | null; asOf: string | null; emptyNote: string | null }> };

export type StripDeps = { readBoard: () => Promise<BoardLite | null>; register: () => Promise<RegisterEntry[]> };

/** The strip for one tab. */
export async function stripFor(tab: StripTab, deps: StripDeps): Promise<StripView> {
  const { readBoard } = deps;
  const sigs = signalsForTab(tab);
  const needTests = sigs.filter((s) => !s.edgeRowId || s.forecast === "size").map((s) => s.registerIds[0]);
  const [states, board] = await Promise.all([testStates(needTests, deps.register), sigs.some((s) => s.firing.kind === "board") ? readBoard().catch(() => null) : Promise.resolve(null)]);
  const rows: StripRow[] = sigs.map((s) => {
    const v = signalVerdict(s, edgeLedger, (id) => states.get(id) ?? null);
    let firing: StripFiring | null = null;
    let firingWhy: string | null = null;
    if (s.firing.kind === "board") {
      const b = board?.signals.find((x) => x.id === (s.firing as { boardId: string }).boardId) ?? null;
      if (b) firing = { symbols: b.firings.map((f) => ({ symbol: f.symbol, name: f.name ?? null })), total: b.total, asOf: b.asOf, emptyNote: b.emptyNote };
      else firingWhy = board ? "Not on today's board (its test or forward record dropped it)." : "Today's board has not been worked out yet.";
    } else if (s.firing.kind === "none") firingWhy = s.firing.why;
    return { id: s.id, name: s.name, firesOn: s.firesOn, horizon: s.horizon, family: s.family, asOf: s.asOf, ...v, testId: s.registerIds[0], firing, firingWhy, pageFiring: s.firing.kind === "page" };
  });
  return { tab, boardAt: board?.at ?? null, rows };
}

/** Reads only the parts of Today's board the strip needs (ids, symbols, totals, as-of). */
export async function readBoardLite(sql: Sql): Promise<BoardLite | null> {
  const [row] = await sql<{ at: string | null; signals: unknown }>`
    select value->>'at' as at,
      coalesce((select jsonb_agg(jsonb_build_object('id', s->'id', 'total', s->'total', 'asOf', s->'asOf', 'emptyNote', s->'emptyNote',
        'firings', coalesce((select jsonb_agg(jsonb_build_object('symbol', f->'symbol', 'name', f->'name')) from jsonb_array_elements(s->'firings') f), '[]'::jsonb)))
        from jsonb_array_elements(value->'signals') s), '[]'::jsonb) as signals
    from kv where key = 'board-today'`;
  if (!row) return null;
  const signals = typeof row.signals === "string" ? JSON.parse(row.signals) : row.signals;
  return { at: row.at ?? "", signals: Array.isArray(signals) ? signals : [] };
}
