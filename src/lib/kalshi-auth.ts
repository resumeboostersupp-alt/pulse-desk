// Signed headers for a request to Kalshi's Trade API, from the account's API key. Pure: nothing here sends a request,
// reads a file or writes a log. With KALSHI_KEY_ID or KALSHI_PRIVATE_KEY missing (or the key unreadable) the answer is
// null and the caller sends its request unsigned, exactly as today.
//
// How Kalshi signs, from its published documentation (https://docs.kalshi.com/getting_started/api_keys, read
// 2026-12-02):
//   - three headers: KALSHI-ACCESS-KEY (the key id), KALSHI-ACCESS-TIMESTAMP (milliseconds since the epoch, within 30
//     seconds of Kalshi's clock) and KALSHI-ACCESS-SIGNATURE (base64 of the signature);
//   - the signed text is timestamp + HTTP method + path, joined with nothing between them, where the path is the full
//     path from the host ("/trade-api/v2/markets") with the "?" and everything after it removed;
//   - an RSA key signs with RSA-PSS, SHA-256, MGF1 with SHA-256 and a salt as long as the digest; an Ed25519 key (which
//     the page now recommends) signs the text directly. Kalshi picks the check from the key it holds, so the kind of
//     key is read from the parsed key here, not from the PEM's header line.
//
// REVIEWER VERDICT (2026-12-02): DO NOT WIRE until the owner has read the Kalshi Developer Agreement v1.1
// (https://kalshi-public-docs.s3.amazonaws.com/Kalshi-Developer-Agreement.pdf). Its section 3.1, as indexed by a web
// search, forbids "Collecting, caching, aggregating, or storing data or content accessed via the API except for
// purposes of facilitating your own trading on Kalshi" and sharing that data with third parties without prior written
// consent. This site caches Kalshi data and shows it to visitors, and signing ties those requests to a member account.
// Signing to get past per-IP refusals is also a change of client after a 429, which the standing rules forbid.
//
// The private key is only ever passed to node:crypto. It is never kept in a cache, returned, logged or put in an
// error: every failure is a plain null.
import { createPrivateKey, sign, constants, type KeyObject } from "node:crypto";

export type KalshiAuthHeaders = {
  "KALSHI-ACCESS-KEY": string;
  "KALSHI-ACCESS-TIMESTAMP": string;
  "KALSHI-ACCESS-SIGNATURE": string;
};

type Env = Record<string, string | undefined>;

/** The path Kalshi signs: the URL's path from the host, without its query string or fragment. Null for anything else. */
export function kalshiSignedPath(urlOrPath: string): string | null {
  if (typeof urlOrPath !== "string" || !urlOrPath) return null;
  let path: string;
  if (/^https?:\/\//i.test(urlOrPath)) {
    try {
      path = new URL(urlOrPath).pathname;
    } catch {
      return null;
    }
  } else {
    path = urlOrPath.split(/[?#]/)[0];
  }
  return path.startsWith("/") ? path : null;
}

/** A PEM as it may arrive in an environment variable: with real line breaks, or with them written as "\n". */
function readKey(pem: string): KeyObject | null {
  try {
    const text = pem.includes("\\n") && !pem.includes("\n") ? pem.replace(/\\n/g, "\n") : pem;
    const key = createPrivateKey({ key: text.trim(), format: "pem" });
    return key.type === "private" ? key : null;
  } catch {
    return null;
  }
}

/**
 * The three signed headers for one request, or null when the key id or private key is not set or cannot be used.
 * `urlOrPath` may be the whole URL ("https://api.elections.kalshi.com/trade-api/v2/markets?limit=100") or the path.
 * `now` and `env` are there for tests; callers leave them out.
 */
export function kalshiAuthHeaders(method: string, urlOrPath: string, now: number = Date.now(), env: Env = process.env): KalshiAuthHeaders | null {
  try {
    const keyId = (env.KALSHI_KEY_ID ?? "").trim();
    const pem = env.KALSHI_PRIVATE_KEY ?? "";
    if (!keyId || !pem.trim()) return null;
    const path = kalshiSignedPath(urlOrPath);
    const verb = (method || "GET").toUpperCase();
    if (!path || !/^[A-Z]+$/.test(verb) || !Number.isFinite(now)) return null;
    const key = readKey(pem);
    if (!key) return null;
    const timestamp = String(Math.floor(now));
    const message = Buffer.from(`${timestamp}${verb}${path}`, "utf8");
    let signature: Buffer;
    if (key.asymmetricKeyType === "rsa") {
      signature = sign("sha256", message, { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST });
    } else if (key.asymmetricKeyType === "ed25519") {
      signature = sign(null, message, key);
    } else {
      return null;
    }
    return { "KALSHI-ACCESS-KEY": keyId, "KALSHI-ACCESS-TIMESTAMP": timestamp, "KALSHI-ACCESS-SIGNATURE": signature.toString("base64") };
  } catch {
    return null;
  }
}

/** Whether both variables are set (not whether the key works). For a status line; says nothing about the key itself. */
export function kalshiAuthConfigured(env: Env = process.env): boolean {
  return Boolean((env.KALSHI_KEY_ID ?? "").trim() && (env.KALSHI_PRIVATE_KEY ?? "").trim());
}
