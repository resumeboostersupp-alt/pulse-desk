import { createServerFn } from "@tanstack/react-start";
import type { AssetContext } from "@/lib/asset-context.server";

export type { AssetContext, AssetRead } from "@/lib/asset-context.server";

/** Everything the outside sources say about one asset on the Markets pages. Context only; null when it could not be read. */
export const loadAssetContextView = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; kind: string; name: string; price: number | null }) => ({
    symbol: String(input?.symbol ?? "").slice(0, 14),
    kind: String(input?.kind ?? "").slice(0, 12),
    name: String(input?.name ?? "").slice(0, 80),
    price: typeof input?.price === "number" && Number.isFinite(input.price) && input.price > 0 ? input.price : null,
  }))
  .handler(async ({ data }): Promise<AssetContext | null> => {
    try {
      const { loadAssetContext } = await import("@/lib/asset-context.server");
      return await loadAssetContext(data);
    } catch {
      return null;
    }
  });
