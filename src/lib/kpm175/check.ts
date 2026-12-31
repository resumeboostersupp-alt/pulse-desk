// kpm175 (register 2026-12-31-kpm175-our-own-checks-ask-less): our own live check of the site (scripts/smoke.mjs and its two helpers)
// loads every page after each release, several hundred loads in twenty minutes. Every load reads the boards of all tabs, so it kept
// asking Kalshi for what the exchanges' lane had stored minutes before: all ten refusals kept from 30 to 31 December fell inside one.
//
// A load of ours now says so in a cookie (scripts/own-check.mjs). The request tally and the refusal log then tell it from a visitor's,
// and with the switch on (own.server.ts) five boards answer it from the stored copy. It can only ask less: nothing here starts a read,
// shortens a pause or changes what a visitor gets. Anyone may set the cookie; all it does is save a request.
//
// Pure apart from the caller's name, which server/middleware/net-meter.ts keeps for the length of a request.

export const OWN_CHECK_COOKIE = "pulse-own-check";
/** Added to the caller's name in the tally: "page fn efbb9c3a635e check". */
export const OWN_CHECK_WORD = " check";
/** The stored answers that ask Kalshi when they are read again (stored-answer.server.ts names). */
export const OWN_CHECK_BOARDS: ReadonlySet<string> = new Set(["weather", "economy", "politics", "props", "kalshi-exchange"]);
/**
 * How old a copy our own check may be given: the lanes renew them every half hour and may start until minute 13, so one that did not
 * miss a turn is under 45 minutes old. Older than that something went wrong, and the load reads as a visitor's does.
 */
export const OWN_CHECK_MAX_MS = 45 * 60_000;

/** Whether a request's cookies carry the mark. */
export const isOwnCheck = (cookies: string | null | undefined): boolean => (cookies ?? "").split(";").some((c) => c.trim() === `${OWN_CHECK_COOKIE}=1`);

/** The caller's name for the tally: a page load of ours is told from a visitor's; jobs keep their name. */
export const callerName = (caller: string, cookies: string | null | undefined): string => (/^page\b/.test(caller) && isOwnCheck(cookies) ? `${caller}${OWN_CHECK_WORD}` : caller);

/** Whether the request being answered is a page load of our own check. */
export function fromOwnCheck(): boolean {
  try {
    const f = (globalThis as Record<symbol, unknown>)[Symbol.for("pulse-desk.net-meter.caller")] as (() => string | null) | undefined;
    return /^page\b.* check$/.test((f && f()) || "");
  } catch {
    return false;
  }
}

/** Whether this stored copy will do for our own check: a whole one (a part that failed is kept for a minute only), of this build, young enough. */
export const goodForCheck = (spec: { name: string; refreshMs: number }, kept: { refreshMs?: number }, ageMs: number, otherBuild: boolean): boolean =>
  OWN_CHECK_BOARDS.has(spec.name) && !otherBuild && ageMs >= 0 && ageMs < OWN_CHECK_MAX_MS && (kept.refreshMs ?? 0) >= spec.refreshMs;

export type Asker = "check" | "visitor" | "job" | "not known";
/** Who a caller's name stands for. */
export const askerOf = (caller: string): Asker => (/^page\b/.test(caller) ? (caller.endsWith(OWN_CHECK_WORD) ? "check" : "visitor") : !caller || caller === "unknown" ? "not known" : "job");
