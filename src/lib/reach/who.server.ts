import { getRequest } from "@tanstack/react-start/server";

// The family member a server function runs for: the name in the signed family cookie (the same check as the site
// lock). Null when no one is signed in or the lock is off (then no personal data is read or kept on the server).
// Server-only: getRequest needs the request context.
export async function currentPerson(): Promise<string | null> {
  const request = getRequest();
  if (!request) return null;
  const [{ readAccessConfig }, { sessionFromRequest }] = await Promise.all([import("../family/access.server.ts"), import("../family/session.server.ts")]);
  const config = readAccessConfig();
  if (!config.people) return null;
  return sessionFromRequest(config, request)?.name ?? null;
}
