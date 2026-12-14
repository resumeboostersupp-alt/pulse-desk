// A start-of-run stop for a research script that names a host on the refused list (src/lib/ingest/refused-hosts.ts,
// scope "everywhere": never contacted by any route, a builder's machine included). dataaudit9 stage B: the five manual
// scripts that still held such an address stop here before any request, as universe-build.mjs does. A host leaves the
// list only by an owner decision; the script then runs again unchanged.
import { readFileSync } from "node:fs";

/** The hosts refused everywhere, read from the checked-in list (plain text, so this runs without type stripping).
 * @returns {string[]} */
export function everywhereHosts() {
  const text = readFileSync(new URL("../src/lib/ingest/refused-hosts.ts", import.meta.url), "utf8");
  return [...text.matchAll(/\{\s*host:\s*"([^"]+)",\s*scope:\s*"everywhere"/g)].map((m) => m[1]);
}

/** Throws when any of these hosts (or a parent of it) is refused everywhere; returns quietly otherwise.
 * @param {string[]} hosts
 * @param {string} script */
export function refuseAtStart(hosts, script) {
  const refused = everywhereHosts();
  const hit = hosts.filter((h) => refused.some((r) => h === r || h.endsWith(`.${r}`)));
  if (hit.length) throw new Error(`${script}: ${hit.join(", ")} ${hit.length === 1 ? "is" : "are"} on the refused list (src/lib/ingest/refused-hosts.ts, scope everywhere): this run is stopped before any request. Only an owner decision reopens a host.`);
}
