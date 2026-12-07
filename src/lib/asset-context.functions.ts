import { createServerFn } from "@tanstack/react-start";
import type { AssetContext } from "@/lib/asset-context.server";

export type { AssetContext, AssetRead } from "@/lib/asset-context.server";
export type { BackdropItem } from "@/lib/backdrop";

/** Everything the outside sources say about one asset on the Markets pages. Context only; null when it could not be read. */
export const loadAssetContextView = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; kind: string; name: string; price: number | null; id?: string; closes?: Array<[string, number]> | null }) => ({
    symbol: String(input?.symbol ?? "").slice(0, 14),
    kind: String(input?.kind ?? "").slice(0, 12),
    name: String(input?.name ?? "").slice(0, 80),
    price: typeof input?.price === "number" && Number.isFinite(input.price) && input.price > 0 ? input.price : null,
    id: String(input?.id ?? "").slice(0, 14),
    // A stock's or fund's daily closes from the open chart, for its factor tilt (cleaned again on the server).
    closes: Array.isArray(input?.closes) ? input.closes.slice(-600) : null,
  }))
  .handler(async ({ data }): Promise<AssetContext | null> => {
    try {
      const { loadAssetContext } = await import("@/lib/asset-context.server");
      return await loadAssetContext(data);
    } catch {
      return null;
    }
  });
