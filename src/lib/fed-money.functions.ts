import { createServerFn } from "@tanstack/react-start";
import type { FedMoneyView } from "@/lib/fed-money.server";
import type { FeedView } from "@/lib/feed-cache.server";
import type { FactorReturns } from "@/lib/outside/french-factors";

export type { FedMoneyView, NyfedMoney, FedBoard } from "@/lib/fed-money.server";

/** Economy tab, "Fed and money markets": the kept New York Fed and Board feeds (no outside request). Null when the store could not be read. */
export const loadFedMoneyView = createServerFn({ method: "GET" }).handler(async (): Promise<FedMoneyView | null> => {
  try {
    return await (await import("@/lib/fed-money.server")).readFedMoney();
  } catch {
    return null;
  }
});

/** What works tab, "Factor returns": computed from the kept Fama-French files (no outside request). */
export const loadFactorReturnsView = createServerFn({ method: "GET" }).handler(async (): Promise<FeedView<FactorReturns> | null> => {
  try {
    const v = await (await import("@/lib/fed-money.server")).readFrenchFactors();
    const { factorReturns } = await import("@/lib/outside/french-factors");
    return { ...v, data: factorReturns(v.data) };
  } catch {
    return null;
  }
});
