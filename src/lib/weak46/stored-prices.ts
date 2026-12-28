// weak46 (2026-12-28): how a server gets the coins' and the futures' stored prices from our own address.
//
// What was wrong: between 2026-12-27 20:00 and 2026-12-28 20:00 UTC our servers asked for these two copies until 789 asks
// were answered 503. 681 came outside the database's ten minutes, 601 of them because a release starts with an empty edge
// and nothing could fill it before the next window; 108 came inside it, nearly all in a few windows whose hour a day
// earlier had no stored coin price (nobody had opened the board then). Until a copy arrives a coin says "since 00:00
// UTC" and a finished future "since last trade".
//
// So: each release carries the two stored rows as they were when it was built (scripts/day-bases-file.mjs, read while the
// build has the database open anyway), asked for only when the edge holds nothing; the edge's copies run out inside a
// window, never between two; and the nudge keeps a coin sample every half hour (coin-day-base.server.ts keepCoinSamples).
// "Nothing held" is answered 204, an ordinary answer. A store that could not be read is still a 503.
//
// IMPORTS: none, so the build script's test and the node tests run this file.

/** The file a release carries: { v: 1, at, coins, futures }, each the `rows` of its kv value. */
export const RELEASE_COPY_PATH = "/day-bases.json";
export type ReleasePart = "coins" | "futures";

const HALF_HOUR_MS = 30 * 60_000;
/** Past the start of a window, so the copy that follows is read while the window is open. */
const INTO_WINDOW_MS = 30_000;

/** Seconds the edge may keep a copy made now: about `keepS`, cut back so it runs out just after a window opens. */
export function keepIntoWindow(now: number, keepS: number): number {
  const end = Math.floor((now + keepS * 1000) / HALF_HOUR_MS) * HALF_HOUR_MS + INTO_WINDOW_MS;
  return Math.max(60, Math.floor((end - now) / 1000));
}

let release: Promise<Record<string, unknown> | null> | null = null;

/** The release's own file, asked once a server; a failed ask (not a missing file) is tried again next time. */
function releaseCopy(origin: string, fetcher: typeof fetch, timeoutMs: number): Promise<Record<string, unknown> | null> {
  const mine = (release ??= (async () => {
    try {
      const r = await fetcher(origin + RELEASE_COPY_PATH, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok) return (await r.json()) as Record<string, unknown>;
      await r.body?.cancel().catch(() => undefined);
      if (r.status !== 404) release = null;
    } catch {
      release = null;
    }
    return null;
  })());
  return mine;
}

/**
 * The stored rows from the edge's copy, else from the release's file; null when neither has them. `{ rows }`, as the edge
 * answers. A deployment's own address sends every visitor to a sign-in page: that redirect is not followed.
 */
export async function ownCopy(origin: string, path: string, part: ReleasePart, fetcher: typeof fetch, timeoutMs: number): Promise<{ rows?: unknown } | null> {
  try {
    const r = await fetcher(origin + path, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    if (r.status === 200) return (await r.json()) as { rows?: unknown };
    await r.body?.cancel().catch(() => undefined);
    if (r.status === 0 || (r.status >= 300 && r.status < 400)) return null;
  } catch {
    /* the release's file is still worth asking */
  }
  const file = await releaseCopy(origin, fetcher, timeoutMs);
  return file && typeof file[part] === "object" && file[part] ? { rows: file[part] } : null;
}

export function forgetReleaseCopyForTests(): void {
  release = null;
}
