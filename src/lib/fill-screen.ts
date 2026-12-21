// pipeline5 item 2 (guards on every ingest path): the closes_daily fill (marketstack.server.ts stepFill) writes
// Marketstack's stored history into the table the graders and the charts read, wherever Yahoo has no row. It had the
// door's shape check only, so the rows tabs20's price screen (learn/price-screen.ts, register
// 2026-12-21-tabs20-history-price-screen) found in the same stored history could reach it: a split applied twice
// (BKNG, KLAC), placeholder closes of $0.0001 (AKTS), share-basis steps (HUBC) and steps onto no volume (TOVX
// 85,098.81). The fill now runs the same screen, with the same constants, on the listing's whole stored history before
// the write: a stretch the screen multiplies back is written multiplied back, and a session it leaves out is not
// written and is kept in ingest_quarantine as "guard price-screen: <kind>". Pure.
import { screenSeries, type ScreenHit, type ScreenKind } from "./learn/price-screen.ts";
import { msAdjusted } from "./screener-scan.ts";

export type FillBar = { day: string; close: number; volume: number | null; splitFactor: number };
export type FillClose = { day: string; close: number };
export type FillScreen = { closes: FillClose[]; left: Array<{ row: FillClose; reason: string }>; hits: ScreenHit[] };

export const FILL_GUARD = "guard price-screen";

/**
 * `bars`: the listing's stored rows as Marketstack sent them (unadjusted close, volume and split factor); `cleaned`:
 * the closes the fill would write (cleanAdjusted: on today's share basis, bad runs left out). Returns the closes to
 * write and the sessions left out with their reason.
 */
export function screenFill(bars: readonly FillBar[], cleaned: readonly FillClose[]): FillScreen {
  const adj = msAdjusted(bars);
  if (!adj.length) return { closes: [...cleaned], left: [], hits: [] };
  const sf = new Map(bars.map((b) => [b.day, b.splitFactor]));
  const d = adj.map((r) => r.day);
  const scr = screenSeries(d, adj.map((r) => r.close), adj.map((r) => r.volume), d.map((x) => sf.get(x) ?? 1));
  const cut = scr.hits.find((h) => h.kind === "share-basis step");
  const why = (day: string): ScreenKind | "before a share-basis step" => {
    const h = scr.hits.find((x) => x.kind !== "split applied twice" && x.day <= day && day <= x.until);
    return h ? h.kind : cut && day < cut.day ? "before a share-basis step" : "placeholder close";
  };
  const at = new Map(d.map((x, i) => [x, i]));
  const closes: FillClose[] = [];
  const left: FillScreen["left"] = [];
  for (const r of cleaned) {
    const i = at.get(r.day);
    if (i == null) {
      closes.push(r);
      continue;
    }
    if (!scr.keep[i]) {
      left.push({ row: r, reason: `${FILL_GUARD}: ${why(r.day)}` });
      continue;
    }
    const m = scr.c[i] / adj[i].close;
    closes.push(Number.isFinite(m) && Math.abs(m - 1) > 1e-9 ? { day: r.day, close: r.close * m } : r);
  }
  return { closes, left, hits: scr.hits };
}
