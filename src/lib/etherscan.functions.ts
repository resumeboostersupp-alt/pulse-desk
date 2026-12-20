import { createServerFn } from "@tanstack/react-start";
import type { EtherscanView } from "@/lib/etherscan.server";

export type { EtherscanView } from "@/lib/etherscan.server";

// etherscan1 (2026-12-20): the kept copies of the Etherscan reader, for the Crypto tab and the ETH coin page. Kept
// copies only: no outside request, no key. Null when the read itself broke.
export const loadEtherscanView = createServerFn({ method: "GET" }).handler(async (): Promise<EtherscanView | null> => {
  try {
    return await (await import("@/lib/etherscan.server")).etherscanView();
  } catch {
    return null;
  }
});
