// @ts-check
// weak5 (W4, 2026-12-24): the live check's page loads and the site's Pyth token. Every smoke load opens the page's
// stream client, whose first step is GET /api/pyth-token; the server mints a fresh Pyth token in every instance that
// has none (src/lib/pyth.server.ts), and the check holds every outside socket (scripts/smoke.mjs routeWebSocket), so a
// token minted for the check is never used. A run is 526 loads, four at once, over many fresh instances; 16 runs on
// 2026-12-23/24, and the day count of api:pyth-token requests was 373 to 871 against about 110 one instance needs.
// Rule: the FIRST /api/pyth-token request of a run goes to the site (so a broken token route still shows in the check);
// every later one is answered in the browser with the route's own "no token" answer (204: the page stays on Yahoo, as
// with no key set). Nothing the check judges changes: the page draws the same, its socket was held anyway. Pure.

/**
 * True for the site's own token route (same host, path exactly /api/pyth-token, any query).
 * @param {string} url
 * @param {string} siteHost
 */
export function isPythTokenRequest(url, siteHost) {
  try {
    const u = new URL(url);
    return u.host.toLowerCase() === String(siteHost).toLowerCase() && u.pathname === "/api/pyth-token";
  } catch {
    return false;
  }
}

/**
 * One per run: `decide(url)` says "site" for the first token request, "hold" for every later one; `counts` for the log.
 * @param {string} siteHost
 */
export function pythTokenHold(siteHost) {
  const counts = { asked: 0, held: 0 };
  return {
    counts,
    /** @param {string} url */
    decide(url) {
      if (!isPythTokenRequest(url, siteHost)) return "other";
      if (counts.asked === 0) {
        counts.asked = 1;
        return "site";
      }
      counts.held += 1;
      return "hold";
    },
    note() {
      return `Pyth token route: ${counts.asked} request sent to the site, ${counts.held} answered in the browser (204, no token: every outside socket is held, so a token would go unused).`;
    },
  };
}
