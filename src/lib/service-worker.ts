// Registering the service worker (nextlevel bet 7; the worker is public/sw.js, its rules are tested in
// service-worker.test.ts). The build id is in the worker's address, so each deploy installs a new worker that drops
// the caches of every other build. Switch SW_ON to false to take it off: the page then unregisters any worker.

/** Whether pages register the worker. False unregisters every worker this site has in the browser. */
export const SW_ON = true;

/** The worker's address for a build, or null where no worker belongs (development, an unknown build). */
export function swUrl(build: string | null | undefined): string | null {
  const b = String(build ?? "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40);
  if (!b || b === "dev") return null;
  return `/sw.js?build=${b}`;
}
