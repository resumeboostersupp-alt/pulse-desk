// The collector step "sec figures" and the lookup (pure parts and the reasons in sec-figures.ts).
//
// HOSTS. data.sec.gov (one companyfacts file per company) and www.sec.gov (the ticker list, once every 30 days), both
// through company-fundamentals.server.ts loadFundamentals: the same reader, the same kept copy
// ("sec-fundamentals:<SYMBOL>"), the same shared refusal record ("sec-refusal": a 403 or 429 stops every SEC read on
// the site for a day) and the same rule that nothing is asked without the declared contact (SEC_CONTACT, set on the
// deployed server only: owner decision D1; never from a builder's machine). No second reader, no second store.
// PACE. One company at a time, a 500 ms pause, at most 25 companies and 20 seconds a pass.
import type { Sql } from "./db.ts";
import { SEC_FIGS_GAP_MS, SEC_FIGS_PASS_MS, SEC_FIGS_PER_PASS, secFigsOrder, storedFromKept, type SecStoredFigs } from "./sec-figures.ts";

const PREFIX = "sec-fundamentals:";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
/** The SEC's spelling of a symbol (BRK.B -> BRK-B), as company-fundamentals keeps it. */
const secSym = (s: string) => s.trim().toUpperCase().replace(/\./g, "-");

/** The kept SEC figures for each symbol (keyed by the symbol as asked), in the growth readers' stored shape. */
export async function secFiguresFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, SecStoredFigs>> {
  const out = new Map<string, SecStoredFigs>();
  const want = [...new Set(symbols)];
  if (!want.length) return out;
  const bySec = new Map(want.map((s) => [`${PREFIX}${secSym(s)}`, s]));
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[...bySec.keys()]}::text[])`;
  for (const r of rows) {
    const stored = storedFromKept(asJson(r.value));
    const s = bySec.get(r.key);
    if (stored && s) out.set(s, stored);
  }
  return out;
}

export type SecFigsDeps = {
  /** Reads one company (default: company-fundamentals loadFundamentals). Resolves to whether the SEC is paused. */
  read?: (symbol: string, nowMs: number) => Promise<{ paused: boolean; status: string }>;
  onLists?: readonly string[];
  universe?: readonly string[];
  pauseMs?: number;
  contact?: boolean;
};

async function listsNow(sql: Sql): Promise<string[]> {
  const out: string[] = [];
  try {
    const [board] = await sql<{ value: unknown }>`select value from kv where key = 'explosive-board'`;
    for (const r of asJson<{ rows?: Array<{ s?: string }> }>(board?.value ?? {})?.rows ?? []) if (typeof r.s === "string") out.push(r.s);
  } catch { /* no board yet */ }
  try {
    const [row] = await sql<{ detail: unknown }>`select detail from estimates where kind = 'cheap-base' order by slot desc limit 1`;
    for (const m of asJson<{ members?: Array<[string, number]> }>(row?.detail ?? {})?.members ?? []) out.push(m[0]);
  } catch { /* no Under $10 session yet */ }
  return out;
}

async function siteUniverse(): Promise<string[]> {
  const [{ cheapUniverse }, { universe }] = await Promise.all([import("./cheap-universe-data.ts"), import("./universe-data.ts")]);
  const caps = new Map<string, number>();
  for (const m of [...cheapUniverse.markets, ...universe.markets]) caps.set(m.s, Math.max(caps.get(m.s) ?? 0, m.cap));
  return [...caps.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([s]) => s);
}

/** One pass of the SEC figures refresh. Returns one line for the run log. */
export async function collectSecFigures(sql: Sql, opts: { now?: number; budgetMs?: number; deps?: SecFigsDeps } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const deps = opts.deps ?? {};
  const contact = deps.contact ?? (await import("./outside/sec-contact.ts")).secContact() != null;
  if (!contact) return "sec figures not run: no SEC contact is declared on this server, so nothing is asked of the SEC";
  const { loadFundamentals, secPausedAt } = await import("./company-fundamentals.server.ts");
  if (!deps.read && (await secPausedAt(sql, now)) != null) return "sec figures paused: the SEC turned a request down in the last day";
  const onLists = deps.onLists ?? (await listsNow(sql));
  const universe = deps.universe ?? (await siteUniverse());
  const rows = await sql<{ key: string; at: string | null; ok: string | null }>`select key, value->>'at' as at, value->>'ok' as ok from kv where key like ${`${PREFIX}%`}`;
  const readAt = new Map<string, { at: number; ok: boolean }>();
  for (const r of rows) if (Number.isFinite(Number(r.at))) readAt.set(r.key.slice(PREFIX.length), { at: Number(r.at), ok: r.ok !== "false" });
  // The kept copies are keyed in the SEC's spelling; the lists use the site's.
  const seen = new Map<string, { at: number; ok: boolean }>();
  for (const s of new Set([...onLists, ...universe])) {
    const e = readAt.get(secSym(s));
    if (e) seen.set(s, e);
  }
  const order = secFigsOrder(onLists, universe, seen, now);
  const read = deps.read ?? (async (symbol: string, t: number) => {
    const v = await loadFundamentals(symbol, null, t, { sql });
    return { paused: v.paused, status: v.status };
  });
  const until = Date.now() + Math.max(0, Math.min(opts.budgetMs ?? SEC_FIGS_PASS_MS, SEC_FIGS_PASS_MS));
  let ok = 0;
  let none = 0;
  let failed = 0;
  for (const s of order) {
    if (Date.now() >= until || ok + none + failed >= SEC_FIGS_PER_PASS) break;
    try {
      const got = await read(s, now);
      if (got.paused) return `sec figures stopped: the SEC turned a request down after ${ok + none} read; no SEC read for a day`;
      if (got.status === "ok") ok++;
      else if (got.status === "none") none++;
      else failed++;
    } catch {
      failed++;
    }
    await sleep(deps.pauseMs ?? SEC_FIGS_GAP_MS);
  }
  const left = Math.max(0, order.length - ok - none - failed);
  return `sec figures read ${ok} with figures, ${none} without${failed ? `, ${failed} not answered` : ""}; ${left} due`;
}
