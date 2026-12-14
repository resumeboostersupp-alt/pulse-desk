// Where a stock sits on this site's own lists, in one plain sentence each, read from the site's store only:
// the Picks lists (the model's 20 highest and 20 lowest ranked), the model portfolio, and the latest spike scan.
// Shown on the stock's own page so a reader sees every list that names it. A list's verdict is stated with it:
// being on a list that showed no edge on history is a fact about the list, not a reason to trade.
import { picksEngineResults } from "./picks-engine-results.ts";
import { signedFixed } from "./signed-text.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Named = { symbol: string };
export type ListStores = {
  picks: { asOf: string; buy: Named[]; avoid: Named[]; live: boolean } | null;
  portfolio: { asOf: string; holdings: Array<Named & { rank?: number | null; bought?: string }> } | null;
  spikes: { day: string; rows: Array<Named & { ret1: number; volumeRatio: number }> } | null;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The sentences for each symbol from the stores. Pure. */
export function listNotes(symbols: string[], s: ListStores, verdicts: { buy: string; avoid: string } = { buy: picksEngineResults.buy?.verdict ?? "NO EDGE", avoid: picksEngineResults.avoid?.verdict ?? "NO EDGE" }): Record<string, string> {
  const out: Record<string, string> = {};
  const edge = (v: string) => (/PASS/.test(v) ? "that list passed its history test" : "that list showed no edge on history");
  for (const symIn of symbols) {
    const sym = symIn.toUpperCase();
    const parts: string[] = [];
    if (s.picks) {
      const when = s.picks.live ? `for ${s.picks.asOf}` : `as history ended (${s.picks.asOf}); the first live lists are drawn at the next month-end`;
      const b = s.picks.buy.findIndex((p) => p.symbol.toUpperCase() === sym);
      const a = s.picks.avoid.findIndex((p) => p.symbol.toUpperCase() === sym);
      if (b >= 0) parts.push(`On the Picks page's highest-ranked list ${when}, at number ${b + 1} of ${s.picks.buy.length}; ${edge(verdicts.buy)}.`);
      if (a >= 0) parts.push(`On the Picks page's lowest-ranked list ${when}, at number ${a + 1} of ${s.picks.avoid.length}; ${edge(verdicts.avoid)}.`);
    }
    const h = s.portfolio?.holdings.find((x) => x.symbol.toUpperCase() === sym);
    if (h && s.portfolio) parts.push(`Held in the model portfolio for ${s.portfolio.asOf}${h.bought ? `, since ${h.bought}` : ""}${h.rank ? `, ranked ${h.rank}` : ""}.`);
    const k = s.spikes?.rows.find((x) => x.symbol.toUpperCase() === sym);
    if (k && s.spikes) parts.push(`On the Spikes list for ${s.spikes.day}: it moved ${signedFixed(k.ret1 * 100, 1)}% on ${k.volumeRatio.toFixed(1)} times its usual volume.`);
    if (parts.length) out[sym] = parts.join(" ");
  }
  return out;
}

/** Reads the three stores. Each that fails or is empty is null. */
export async function loadListStores(sql: Sql): Promise<ListStores> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('picks-state', 'model-portfolio', 'spikes')`;
  const by = new Map(rows.map((r) => [r.key, asJson<Record<string, unknown>>(r.value)]));
  const arr = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]).filter((r) => r && typeof (r as { symbol?: unknown }).symbol === "string") : []);
  const p = by.get("picks-state");
  const m = by.get("model-portfolio");
  const k = by.get("spikes");
  const last = picksEngineResults.lastLists as unknown as { asOf: string; buy: Named[]; avoid: Named[] };
  return {
    picks: p && typeof p.asOf === "string" ? { asOf: p.asOf, buy: arr(p.buy), avoid: arr(p.avoid), live: true } : last ? { asOf: last.asOf, buy: arr(last.buy), avoid: arr(last.avoid), live: false } : null,
    portfolio: m && typeof m.asOf === "string" ? { asOf: m.asOf, holdings: arr(m.holdings) } : null,
    spikes: k && typeof k.day === "string" ? { day: k.day, rows: arr(k.rows) } : null,
  };
}

export async function listNotesFor(symbols: string[]): Promise<Record<string, string>> {
  const { getSql } = await import("@/lib/db");
  return listNotes(symbols, await loadListStores(await getSql()));
}
