import { createServerFn } from "@tanstack/react-start";
import type { Heading, RegimeNow } from "@/lib/stage-b.server";
import type { StageBRecord } from "@/lib/stage-b-record";

// models5 stage B: the "Where prices are heading" block. One Yahoo daily chart for the stock and one for the VIX (the
// host the site already reads), kept an hour; the market state and the live record from kv. The first read of a
// stock each session writes its swing forecast as a forward row (register 2026-12-13-m5-vol-forward-pages).

export type HeadingView = { heading: Heading | null; regime: RegimeNow | null; record: StageBRecord | null };

const cache = new Map<string, { at: number; value: HeadingView }>();

export const loadHeading = createServerFn({ method: "GET" })
  .validator((d: { symbol?: string | null }) => ({ symbol: typeof d?.symbol === "string" && /^[A-Za-z0-9.^=-]{1,12}$/.test(d.symbol) ? d.symbol.toUpperCase() : null }))
  .handler(async ({ data }): Promise<HeadingView> => {
    const key = data.symbol ?? "";
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 3600_000) return hit.value;
    let sql = null;
    try { sql = await (await import("@/lib/db")).getSql(); } catch { sql = null; }
    const S = await import("@/lib/stage-b.server");
    const [heading, regime, record] = await Promise.all([
      data.symbol ? S.headingFor(data.symbol, sql).catch(() => null) : Promise.resolve(null),
      sql ? S.readRegimeNow(sql).catch(() => null) : Promise.resolve(null),
      sql ? S.readStageB(sql).catch(() => null) : Promise.resolve(null),
    ]);
    const value = { heading, regime, record };
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 500) cache.delete(cache.keys().next().value as string);
    return value;
  });
