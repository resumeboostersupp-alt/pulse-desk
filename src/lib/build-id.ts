// The id of the build this code came from, set by vite.config.ts (`define`). Outside a vite build (node tests) it is
// "dev", which the new-version check ignores.
declare const __BUILD_ID__: string | undefined;
export const BUILD_ID: string = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";

/** A page should offer to reload when the server answers with a different, real build id. */
export function isNewerBuild(mine: string, server: unknown): boolean {
  return typeof server === "string" && server.length > 0 && server !== "dev" && mine !== "dev" && server !== mine;
}
