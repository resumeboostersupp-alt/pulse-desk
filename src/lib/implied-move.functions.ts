import { createServerFn } from "@tanstack/react-start";
import type { ImpliedMoveView } from "@/lib/implied-move.server";

export type { ImpliedMoveView, ExpiryRow, StrikeCount } from "@/lib/implied-move.server";

/** What option prices leave room for at the nearest expiries of one stock. Null when it could not be read. Display only. */
export const loadImpliedMoveView = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const o = (input && typeof input === "object" ? input : {}) as { symbol?: unknown; price?: unknown };
    const price = typeof o.price === "number" && Number.isFinite(o.price) && o.price > 0 && o.price < 1e7 ? o.price : null;
    return { symbol: String(o.symbol ?? "").trim().toUpperCase().slice(0, 12), price };
  })
  .handler(async ({ data }): Promise<ImpliedMoveView | null> => {
    try {
      const { loadImpliedMove } = await import("@/lib/implied-move.server");
      return await loadImpliedMove(data.symbol, data.price);
    } catch {
      return null;
    }
  });
