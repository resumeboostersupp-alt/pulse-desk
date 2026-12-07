import { createServerFn } from "@tanstack/react-start";
import type { TickerProfile } from "@/lib/ticker-profile.server";

export type { TickerProfile, TickerEvent, Peer } from "@/lib/ticker-profile.server";

const SYMBOL = /^[A-Z0-9]{1,6}([.-][A-Z0-9]{1,3})?$/;

/** One stock's sector, peers, sector fund and past events, from the site's own stores. Never asks an outside source. */
export const loadTickerProfile = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<TickerProfile | null> => {
    if (!SYMBOL.test(data.symbol)) return null;
    try {
      const { loadTickerProfileFrom } = await import("@/lib/ticker-profile.server");
      let sql = null;
      try {
        sql = await (await import("@/lib/db")).getSql();
      } catch {
        sql = null;
      }
      return await loadTickerProfileFrom(sql, data.symbol);
    } catch {
      return null;
    }
  });
