import { createFileRoute } from "@tanstack/react-router";

// The browser's Pyth Pro sign-in: a short-lived token (at most fifteen minutes) minted from the owner's key on the
// server (src/lib/pyth.server.ts). Only the site's own pages may ask (same-origin), and one token per server instance
// is reused until shortly before it expires. With no key set it answers 204 and the page stays on Yahoo alone.
// ?check=1 with the collector's bearer: whether a token could be minted and a few latest prices, for the owner's check
// of units against Yahoo, and the feeds the key is entitled to. Neither answer ever holds the key.
const CHECK_SYMBOLS = ["FX.EUR/USD", "FX.USD/JPY", "Equity.US.SPY/USD", "Equity.US.AAPL/USD", "FX.USDXY", "InterestRate.US2Y", "InterestRate.US5Y", "InterestRate.US10Y", "InterestRate.US30Y"];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/pyth-token")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { browserSignIn, browserToken, pythEntitled, pythLatest, pythKeySet } = await import("@/lib/pyth.server");
        const url = new URL(request.url);
        if (url.searchParams.get("check") === "1") {
          const secret = process.env.CRON_SECRET;
          if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Not allowed", { status: 401 });
          const token = await browserToken();
          const entitled = await pythEntitled();
          const allowed = new Set(Object.values(entitled.byType).flatMap((t) => t.symbols));
          const ask = url.searchParams.get("symbols")?.split(",").filter(Boolean).slice(0, 20) ?? CHECK_SYMBOLS.filter((s) => !Object.keys(entitled.byType).length || allowed.has(s));
          const latest = ask.length ? await pythLatest(ask) : { status: null, ticks: [], error: "none of the check symbols is entitled" };
          return json({ keySet: pythKeySet(), tokenMinted: token != null, tokenExpiresAt: token ? new Date(token.expiresAt).toISOString() : null, entitled, latest: { status: latest.status, error: latest.error, ticks: latest.ticks }, symbols: ask, at: new Date().toISOString() });
        }
        const site = request.headers.get("sec-fetch-site");
        const origin = request.headers.get("origin") ?? request.headers.get("referer");
        const sameOrigin = site === "same-origin" || (origin != null && (() => {
          try {
            return new URL(origin).host === url.host;
          } catch {
            return false;
          }
        })());
        if (!sameOrigin) return new Response("Not allowed", { status: 403 });
        // weak8: with PYTH_MINT_ONLY_ENTITLED on, no token is minted while the key may read no feed (off: as before).
        const { token, feeds } = await browserSignIn();
        if (!token) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
        // The feeds this plan may read, so the page asks for nothing it would be refused (null: not known, ask all).
        return json({ ...token, feeds });
      },
    },
  },
});
