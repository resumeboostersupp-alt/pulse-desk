import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * A short address for a market's page (UI/UX round 4, 2026-12-08): /s/AAPL opens the same page as
 * /?tab=markets&s=AAPL, which stays valid. Coins work as /s/BTC-USD.
 */
export const Route = createFileRoute("/s/$sym")({
  beforeLoad: ({ params }) => {
    const sym = decodeURIComponent(params.sym ?? "").trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 20);
    throw redirect({ href: sym ? `/?tab=markets&s=${encodeURIComponent(sym)}${sym.endsWith("-USD") ? "&k=crypto" : ""}` : "/", statusCode: 302 });
  },
});
