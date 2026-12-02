import { ensureEnvAliases } from "./env-alias.ts";
// Reading a provider's key, and declaring a contact, from the server's environment. Shared by the keyed readers in
// this folder (eia-energy.ts, bea-releases.ts, bls-keyed.ts, congress-bills.ts, fec-totals.ts) and sec-contact.ts.
//
// Rules every keyed reader keeps: a key is read ONLY from process.env, by its exact variable name, on the server; with
// no key the reader returns [] at once and makes no request. A key is never logged, never put in an error, a cache
// key, a returned read or any URL that is returned or logged. Where a provider allows it, the key travels in a header.

/**
 * The value of one environment variable when it looks like a usable key: trimmed, 8 to 200 characters, and nothing
 * but letters, digits and - _ . (no spaces, newlines or quotes, which would break a header or a URL). Null otherwise,
 * and null when there is no `process` (a browser bundle).
 */
export function envKey(name: string): string | null {
  try {
    if (typeof process === "undefined" || !process.env) return null;
    ensureEnvAliases();
    const raw = process.env[name];
    if (typeof raw !== "string") return null;
    const v = raw.trim();
    if (v.length < 8 || v.length > 200) return null;
    if (!/^[A-Za-z0-9_.-]+$/.test(v)) return null;
    return v;
  } catch {
    return null;
  }
}

/** Whether a response means "stop using this host": rate-limited, refused, or a bot challenge page. */
export function isStopStatus(status: number): boolean {
  return status === 429 || status === 403;
}
