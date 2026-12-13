// After `vite build`: rewrite .vercel/output/config.json so a file that is NOT there under /assets/ is answered
// "404, keep nothing", and only a file that IS there is answered "keep for a year".
//
// Why (2026-12-12): Nitro's Vercel preset puts the year-long, immutable cache header on every address under /assets/
// before it looks for the file, so a missing script got `404` with `cache-control: public, max-age=31536000,
// immutable`. During a deploy a browser asked for the new build's scripts a moment before they were served, kept those
// 404s for a year, and every page then sat on "Loading…" until its cache was cleared.
//
// The rule moves to Vercel's "hit" phase, which runs only when the file was found; a miss under the same address
// answers 404 with `no-store` and never reaches the server function. Pure function below, tested in
// vercel-asset-routes.test.mjs; run as a script it edits the build output in place.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MISS_CACHE = "no-store";

const cacheOf = (route) => {
  const h = route && route.headers;
  if (!h) return null;
  const key = Object.keys(h).find((k) => k.toLowerCase() === "cache-control");
  return key ? String(h[key]) : null;
};
/** A header-only rule for a whole folder ("/assets/(.*)"), never the whole site. */
const isFolderRule = (route) =>
  typeof route.src === "string" && /^\/[A-Za-z0-9_\-/.]+\/\(\.\*\)$/.test(route.src) && !route.dest && route.status == null && !route.has && !route.missing;

/**
 * @param {{ routes?: any[] }} config the build output's config.json
 * @returns {{ config: any, moved: string[], note: string }}
 */
export function fixAssetRoutes(config) {
  const routes = Array.isArray(config && config.routes) ? config.routes : null;
  if (!routes) return { config, moved: [], note: "no routes: left as it was" };
  const fsAt = routes.findIndex((r) => r && r.handle === "filesystem");
  if (fsAt < 0) return { config, moved: [], note: "no filesystem step: left as it was" };

  /** src -> the long cache value to give a file that exists */
  const long = new Map();
  const before = [];
  for (const route of routes.slice(0, fsAt)) {
    const cache = cacheOf(route);
    if (cache && /immutable/i.test(cache) && isFolderRule(route)) {
      if (!long.has(route.src)) long.set(route.src, cache);
      const rest = Object.fromEntries(Object.entries(route.headers).filter(([k]) => k.toLowerCase() !== "cache-control"));
      // Any other header the rule carried stays where it was.
      if (Object.keys(rest).length > 0) before.push({ ...route, headers: rest, continue: true });
      continue;
    }
    before.push(route);
  }
  if (long.size === 0) return { config, moved: [], note: "no long-cache folder rule before the filesystem step (already fixed?)" };

  const after = routes.slice(fsAt + 1);
  const hitAt = after.findIndex((r) => r && r.handle === "hit");
  const tail = hitAt < 0 ? after : after.slice(0, hitAt);
  const hitRoutes = hitAt < 0 ? [] : after.slice(hitAt + 1);
  const srcs = [...long.keys()];
  const next = [
    ...before,
    { handle: "filesystem" },
    // Not found under a long-cache folder: say so, and tell the browser to keep nothing.
    ...srcs.map((src) => ({ src, status: 404, headers: { "cache-control": MISS_CACHE } })),
    ...tail,
    { handle: "hit" },
    // Found: only now is it safe to keep for a year (the file name carries its content's hash).
    ...srcs.map((src) => ({ src, headers: { "cache-control": long.get(src) }, continue: true })),
    ...hitRoutes,
  ];
  return { config: { ...config, routes: next }, moved: srcs, note: `long cache moved to found files only: ${srcs.join(", ")}` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = resolve(process.argv[2] || ".vercel/output/config.json");
  if (!existsSync(path)) {
    console.log(`[asset-routes] ${path} not found: nothing to do (not a Vercel build)`);
  } else {
    const { config, note, moved } = fixAssetRoutes(JSON.parse(readFileSync(path, "utf8")));
    if (moved.length > 0) writeFileSync(path, JSON.stringify(config, null, 2));
    console.log(`[asset-routes] ${note}`);
  }
}
