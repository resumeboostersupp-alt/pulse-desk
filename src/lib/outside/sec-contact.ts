// The declared contact the SEC asks automated EDGAR clients to send. EDGAR needs no key, but the SEC's "Accessing
// EDGAR Data" page asks every automated client to declare itself in the User-Agent header with a name and a contact
// email (its sample is a company name followed by an admin email address), and its developer page limits each user to
// no more than 10 requests a second across all machines; a request without a declared agent can be refused with 403.
// (https://www.sec.gov/os/accessing-edgar-data, https://www.sec.gov/developer; read from documentation, not requested
// from this machine.)
//
// SEC_CONTACT holds the contact, e.g. "Jane Doe jane@example.com" (not a secret, but personal: it is never logged or
// shown on a page). `secHeaders()` returns the headers ONLY when it is set and holds an email address; otherwise null,
// and a caller should not request any sec.gov host at all.
//
// Fetchers that should use it (none edited here):
//   - src/lib/outside/edgar-search.ts: `const HEADERS = { "User-Agent": "PulseDesk/1.0", ... }` (efts.sec.gov
//     full-text search). Use `const h = secHeaders(); if (!h) return [];` and send h.
//   - src/lib/market.functions.ts, the data.sec.gov companyfacts fetch (~line 559), which today sends the placeholder
//     "PulseDesk research pulse-desk@example.com": an address that is not a real contact.
//   - src/lib/connections.ts rows "sec-efts" and "sec-data" could then report needsKey: "SEC_CONTACT".

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** The contact from SEC_CONTACT when it is usable: printable ASCII, 6-200 characters, containing an email. */
export function secContact(): string | null {
  try {
    if (typeof process === "undefined" || !process.env) return null;
    // SEC_DATA is the name the owner saved it under on the host; either works.
    const raw = process.env.SEC_CONTACT ?? process.env.SEC_DATA;
    if (typeof raw !== "string") return null;
    const v = raw.trim().replace(/\s+/g, " ");
    if (v.length < 6 || v.length > 200) return null;
    if (!/^[\x20-\x7E]+$/.test(v)) return null;
    if (!EMAIL.test(v)) return null;
    return v;
  } catch {
    return null;
  }
}

/** True when a contact variable is set but unusable (no email address in it). Says nothing about its value. */
export function secContactUnusable(): boolean {
  const raw = typeof process !== "undefined" ? process.env?.SEC_CONTACT ?? process.env?.SEC_DATA : undefined;
  return typeof raw === "string" && raw.trim().length > 0 && secContact() == null;
}

/** Headers for a sec.gov request, or null when no contact is declared (then make no request). */
export function secHeaders(accept = "application/json"): Record<string, string> | null {
  const c = secContact();
  if (!c) return null;
  return { "User-Agent": `PulseDesk ${c}`, Accept: accept, "Accept-Encoding": "gzip, deflate" };
}
