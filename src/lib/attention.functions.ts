import { createServerFn } from "@tanstack/react-start";
import type { AttentionView } from "@/lib/attention.server";

export type { AttentionView } from "@/lib/attention.server";

/** Wikipedia page views and GDELT's news count and tone for one company. Null when it could not be read. Display only. */
export const loadAttentionView = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const o = (input && typeof input === "object" ? input : {}) as { symbol?: unknown; name?: unknown };
    return { symbol: String(o.symbol ?? "").trim().toUpperCase().slice(0, 12), name: String(o.name ?? "").trim().slice(0, 80) };
  })
  .handler(async ({ data }): Promise<AttentionView | null> => {
    try {
      const { loadAttention } = await import("@/lib/attention.server");
      return await loadAttention(data.symbol, data.name);
    } catch {
      return null;
    }
  });
