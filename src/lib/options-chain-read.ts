// One read of the option chain from the page, with a time budget (options display round, 2026-12-08). The chain box
// must end in the chain or a plain reason: a read that throws or does not answer within the budget gives
// "Not read: <why>", never a "Loading the chain…" that stays. Pure apart from the timer, tested in options-chain-read.test.ts.

import type { ChainLoad } from "./options-chain.server.ts";

/** How long the page waits for one chain read. The server's own Alpaca reads time out at 12 s each. */
export const CHAIN_BUDGET_MS = 20_000;

/** "Not read: <why>." from any reason, without doubling the prefix or the full stop. */
export function notRead(why: string): string {
  const w = why.trim().replace(/^Not read:\s*/i, "").replace(/\.+$/, "");
  return `Not read: ${w || "no reason given"}.`;
}

export async function chainRead(read: () => Promise<ChainLoad>, budgetMs = CHAIN_BUDGET_MS): Promise<ChainLoad> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ChainLoad>((resolve) => {
    timer = setTimeout(() => resolve({ view: null, unavailable: notRead(`the server did not answer within ${Math.round(budgetMs / 1000)} s; it is asked again while this box is on screen`) }), budgetMs);
  });
  try {
    const got = await Promise.race([
      read().then(
        (r): ChainLoad => (r?.view ? r : { view: null, unavailable: notRead(r?.unavailable || "the server sent an empty answer") }),
        (error: unknown): ChainLoad => ({ view: null, unavailable: notRead(error instanceof Error && error.message ? error.message : "the request failed") }),
      ),
      late,
    ]);
    return got;
  } finally {
    clearTimeout(timer);
  }
}
