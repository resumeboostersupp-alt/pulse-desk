import { createServerFn } from "@tanstack/react-start";
import type { OwnAccounts } from "@/lib/rise/own-accounts.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type OwnAccountsLoad = { accounts: OwnAccounts | null; unavailable: string | null };

/** One company's filed figures and the marks they show (rise6), from the site's own store. No outside source is asked. */
export const loadOwnAccounts = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<OwnAccountsLoad> => {
    try {
      const [{ getSql }, { ownAccounts }] = await Promise.all([import("@/lib/db"), import("@/lib/rise/own-accounts.server")]);
      return { accounts: await ownAccounts(await getSql(), data.symbol), unavailable: null };
    } catch (error) {
      return { accounts: null, unavailable: plainUnavailable(error, "The database did not answer.", "own-accounts.functions.ts") };
    }
  });
