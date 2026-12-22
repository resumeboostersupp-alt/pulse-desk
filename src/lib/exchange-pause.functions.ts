import { createServerFn } from "@tanstack/react-start";
import type { ExchangePause } from "@/lib/exchange-pause";

/**
 * polish1: the exchanges' running pauses, for a board's empty line (exchange-pause.ts). This server's own pauses and
 * the ones other servers wrote down (kv exchange-refusals, bets.server.ts loadRefusals). One kv read; no outside request.
 * Asked only when a priced board came back empty.
 */
export const loadExchangePause = createServerFn({ method: "GET" }).handler(async (): Promise<{ at: string; pauses: ExchangePause[] }> => {
  const now = Date.now();
  const [{ pausesNow, keptPause, parseKept }, { activePauses }] = await Promise.all([import("@/lib/bets-guard"), import("@/lib/exchange-pause")]);
  const all: Record<string, { at: number; until: number }> = { ...pausesNow(now) };
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = 'exchange-refusals'`;
    const kept = parseKept(row?.value, (x): x is Record<string, unknown> => x != null && typeof x === "object" && !Array.isArray(x)) ?? {};
    for (const [key, value] of Object.entries(kept)) {
      const p = keptPause(value);
      if (p && (!all[key] || p.until > all[key].until)) all[key] = p;
    }
  } catch {
    /* this server's own pauses only */
  }
  return { at: new Date(now).toISOString(), pauses: activePauses(all, now) };
});
