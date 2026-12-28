// The id of the build this code came from, set by vite.config.ts (`define`). Outside a vite build (node tests) it is
// "dev", which the new-version check ignores.
declare const __BUILD_ID__: string | undefined;
export const BUILD_ID: string = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";

/** A page should offer to reload when the server answers with a different, real build id. */
export function isNewerBuild(mine: string, server: unknown): boolean {
  return typeof server === "string" && server.length > 0 && server !== "dev" && mine !== "dev" && server !== mine;
}

/**
 * e2e13: whether a stored copy was made by another build (a copy from before the stamp counts as one), so a fix that
 * changed how it is worked out has not reached it. Never on "dev" (node tests, a local server).
 */
export function fromOtherBuild(copy: { build?: unknown } | null | undefined, mine: string = BUILD_ID): boolean {
  return copy != null && mine !== "dev" && copy.build !== mine;
}
