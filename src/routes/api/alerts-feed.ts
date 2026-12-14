import { createFileRoute } from "@tanstack/react-router";

// A family member's private alerts feed (nextlevel bet 2): /api/alerts-feed?k=<token>, an Atom document for any feed
// reader. The token is made on Today > My day and shown once; only its SHA-256 is kept, a new one revokes the old, and a
// person taken off the family list loses their feed at once. A wrong token answers 404 and counts toward the same
// lockout as wrong sign-in codes. Nothing here logs the address or the token. The site lock lets this path through
// (src/lib/family/gate.server.ts MACHINE_ROUTES): the token is the lock.
async function serve(request: Request): Promise<Response> {
  const headers = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" };
  const notFound = () => new Response("Not found", { status: 404, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
  const [{ readAccessConfig }, { clientIp, isBlocked, recordFailure, siteOrigin }, { getSql }] = await Promise.all([
    import("@/lib/family/access.server"),
    import("@/lib/family/guard.server"),
    import("@/lib/db"),
  ]);
  const config = readAccessConfig();
  if (!config.people) return notFound();
  const token = new URL(request.url).searchParams.get("k") ?? "";
  let sql;
  try {
    sql = await getSql();
  } catch {
    return new Response("The feed could not be read just now.", { status: 503, headers: { ...headers, "retry-after": "600" } });
  }
  const ip = clientIp(request);
  if (await isBlocked(sql, "feed", ip)) return new Response("Too many wrong addresses from here. Try again in 15 minutes.", { status: 429, headers });
  const [{ personForFeed, recentAlerts }, { atomFeed }, { createHash }] = await Promise.all([import("@/lib/reach/store.server"), import("@/lib/reach/rules"), import("node:crypto")]);
  const listed = new Set(config.people.map((p) => p.name));
  const person = await personForFeed(sql, token, (name) => listed.has(name)).catch(() => null);
  if (!person) {
    await recordFailure(sql, "feed", ip);
    return notFound();
  }
  const entries = await recentAlerts(sql, person, { days: 14, limit: 100 });
  const origin = siteOrigin(request);
  const id = `urn:pulse-desk:alerts:${createHash("sha256").update(`feed-id|${person}`).digest("hex").slice(0, 16)}`;
  const body = atomFeed({ id, updated: entries[0]?.made_at ?? new Date().toISOString(), link: `${origin}/?tab=today`, entries });
  return new Response(request.method === "HEAD" ? null : body, { status: 200, headers: { ...headers, "content-type": "application/atom+xml; charset=utf-8" } });
}

export const Route = createFileRoute("/api/alerts-feed")({
  server: {
    handlers: {
      GET: ({ request }) => serve(request),
      HEAD: ({ request }) => serve(request),
    },
  },
});
