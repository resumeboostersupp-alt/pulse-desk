import { createFileRoute, redirect } from "@tanstack/react-router";
import { shortAddressTarget } from "@/lib/market-address";

/**
 * A short address for a market's page (UI/UX round 4, 2026-12-08): /s/AAPL opens the same page as
 * /?tab=markets&s=AAPL, which stays valid. Coins work as /s/BTC-USD.
 */
export const Route = createFileRoute("/s/$sym")({
  beforeLoad: ({ params }) => {
    // The kind comes from the symbol's shape (debugall B2): /s/CL=F opens a futures page, /s/EURUSD=X a currency.
    throw redirect({ href: shortAddressTarget(params.sym ?? ""), statusCode: 302 });
  },
});
