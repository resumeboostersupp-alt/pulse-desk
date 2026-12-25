// audit24 (register 2026-12-25-audit24-bars-b2-proposal, not yet run): the PROPOSED second version of the stock bar
// parser. It is not wired to any reader, record or page: breakout-rules.ts parseYahooBars (b1) stays exactly as
// registered and every record keeps reading it. Pure.
//
// b1 drops a whole stock bar whose volume Yahoo left empty, even with a good close, so every rule counted by bar reads
// across the missing session (a 5-bar window spans 6 sessions, a 50-bar average 51). b2 keeps that bar, with its close,
// high, low and open as b1 would read them, and marks its volume as not known (NaN in `volume`, the day in `noVolume`).
// What a b2 reader must then do (part of the proposal, for the version that uses it): a volume figure whose window holds
// a bar with no volume is not read (null), never averaged over the bars that have one; price figures read every bar.
import { parseYahooBars, VOLUME_KINDS, type AssetKind, type BreakoutBars } from "../breakout-rules.ts";

export const BARS_VERSION_PROPOSED = "b2";

export type BarsB2 = BreakoutBars & { version: "b2"; noVolume: string[] };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function parseYahooBarsB2(json: unknown, kind: AssetKind, through?: string): BarsB2 | null {
  const b1 = parseYahooBars(json, kind, through);
  if (!VOLUME_KINDS.has(kind)) return b1 ? { ...b1, version: "b2", noVolume: [] } : null;
  const r = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<Record<string, Array<number | null> | undefined>> } }> } })?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const out: BarsB2 = { days: [], open: [], high: [], low: [], close: [], volume: [], version: "b2", noVolume: [] };
  ts.forEach((stamp, k) => {
    const c = q.close?.[k];
    if (!fin(c) || !(c > 0)) return;
    const day = new Date(stamp * 1000).toISOString().slice(0, 10);
    if (through && day > through) return;
    const rawV = q.volume?.[k];
    const v = fin(rawV) && rawV >= 0 ? rawV : NaN;
    const hRaw = q.high?.[k];
    const lRaw = q.low?.[k];
    const oRaw = q.open?.[k];
    const h = fin(hRaw) && hRaw > 0 ? Math.max(hRaw, c) : c;
    const l = fin(lRaw) && lRaw > 0 ? Math.min(lRaw, c) : c;
    const prev = out.close.length ? out.close[out.close.length - 1] : c;
    const o = fin(oRaw) && oRaw > 0 ? oRaw : prev;
    if (out.days.length && out.days[out.days.length - 1] === day) {
      const i = out.days.length - 1;
      out.open[i] = o;
      out.high[i] = h;
      out.low[i] = l;
      out.close[i] = c;
      out.volume![i] = v;
      return;
    }
    out.days.push(day);
    out.open.push(o);
    out.high.push(h);
    out.low.push(l);
    out.close.push(c);
    out.volume!.push(v);
  });
  out.noVolume = out.days.filter((_, i) => !Number.isFinite(out.volume![i]));
  return out.days.length ? out : null;
}

/** The sessions b2 keeps that b1 drops (the bars with a close and no volume), for a shadow count beside b1. */
export function keptByB2(b1: BreakoutBars | null, b2: BarsB2 | null): string[] {
  const have = new Set(b1?.days ?? []);
  return (b2?.days ?? []).filter((d) => !have.has(d));
}
