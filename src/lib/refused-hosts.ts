// Hosts the site never contacts (feeds round 2, 2026-12-08). Each refused this deployment or the machine it was built
// on (a 403 to its robots file or its API, a challenge page, or terms that forbid the use), and the house rule is never
// to retry a refusal or work around it through another client or host. A reader whose source is here shows its figures
// as unavailable with the reason, or reads the same figures from an allowed source. Pure.
//
// ESPN: site.api.espn.com answered 403 (Access Denied) to its robots.txt on 2026-12-07 and the collector's NFL step
// failed with "ESPN 403" on 2026-12-08, so no ESPN API host is asked anything. The NFL board reads nflverse's schedule,
// lines and injury report instead (nfl-slate.ts); ESPN's win model, FPI and box scores are shown as unavailable.

export const REFUSED_HOST_PATTERNS: ReadonlyArray<{ re: RegExp; name: string; why: string }> = [
  { re: /(^|\.)espn\.com$/i, name: "ESPN", why: "ESPN refuses this site (403 to its robots file and its API)" },
  { re: /(^|\.)espncdn\.com$/i, name: "ESPN", why: "ESPN refuses this site (403 to its robots file and its API)" },
];

/** The refusal that covers a URL or host, or null. */
export function refusedHost(urlOrHost: string): { name: string; why: string } | null {
  let host = urlOrHost;
  try {
    if (/^[a-z]+:\/\//i.test(urlOrHost)) host = new URL(urlOrHost).host;
  } catch {
    return null;
  }
  const hit = REFUSED_HOST_PATTERNS.find((p) => p.re.test(host));
  return hit ? { name: hit.name, why: hit.why } : null;
}

export const ESPN_UNAVAILABLE = "Not shown: ESPN refuses this site's requests (403), and the site never retries a refusal or reads it another way.";
