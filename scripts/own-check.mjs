// kpm175: marks a browser of our own live check, so the site can tell its page loads from a visitor's in the request counts and, when
// that is switched on, answer them from what it has stored instead of asking Kalshi again (src/lib/kpm175/check.ts).
// The name stands here again because key-shots.mjs runs without type stripping; the test holds the two together.
export const OWN_CHECK_COOKIE = "pulse-own-check";

/** The cookie for the site at `base` (http or https address). */
export const ownCheckCookie = (base) => ({ name: OWN_CHECK_COOKIE, value: "1", url: `${String(base).replace(/\/+$/, "")}/`, secure: /^https:/i.test(String(base)), sameSite: "Lax" });
export const markOwnCheck = (context, base) => context.addCookies([ownCheckCookie(base)]);
