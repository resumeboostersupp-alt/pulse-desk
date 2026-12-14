// Web Push without a payload (nextlevel bet 2). A push only wakes the person's service worker (public/sw.js), which
// then reads /api/push-alerts with the person's own cookie and shows the notification. So nothing about an alert,
// encrypted or not, passes through the browser's push service, and no payload encryption is needed.
//
// The VAPID key pair was generated for this site and lives only in the host's environment (VAPID_PUBLIC_KEY, the
// uncompressed P-256 point, and VAPID_PRIVATE_KEY, the private scalar, both base64url). Neither is ever logged or
// returned, except the public key, which a browser needs to subscribe. The token's subject is the site's own address.
import { createPrivateKey, sign, type KeyObject } from "node:crypto";

export type Vapid = { publicKey: string; key: KeyObject };

/** The key pair from the environment, or null when either is missing or malformed (push is then off). */
export function vapidKeys(env: Record<string, string | undefined> = process.env): Vapid | null {
  const pub = (env.VAPID_PUBLIC_KEY ?? "").trim();
  const d = (env.VAPID_PRIVATE_KEY ?? "").trim();
  if (!pub || !d) return null;
  try {
    const raw = Buffer.from(pub, "base64url");
    const priv = Buffer.from(d, "base64url");
    if (raw.length !== 65 || raw[0] !== 4 || priv.length !== 32) return null;
    const key = createPrivateKey({ key: { kty: "EC", crv: "P-256", d, x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") }, format: "jwk" });
    return { publicKey: pub, key };
  } catch {
    return null;
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** An ES256 JWT for the push service's origin, valid 12 hours. */
export function vapidJwt(v: Vapid, endpoint: string, subject: string, nowMs = Date.now()): string {
  const head = b64({ typ: "JWT", alg: "ES256" });
  const claims = b64({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject });
  const sig = sign("sha256", Buffer.from(`${head}.${claims}`), { key: v.key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${head}.${claims}.${sig}`;
}

/** The browsers' own push services. A subscription naming any other address is never asked. */
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com", "push.apple.com", "notify.windows.com"];

export function pushAllowed(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.port || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  return PUSH_HOSTS.some((p) => h === p || h.endsWith(`.${p}`));
}

export type PushFetcher = (url: string, init: { method: string; headers: Record<string, string>; body?: undefined; signal?: AbortSignal }) => Promise<{ status: number }>;
export type PushOutcome = "sent" | "gone" | "failed" | "refused";

/** One push with no body. "gone": the push service no longer knows this browser (404/410), so drop it. */
export async function sendPush(v: Vapid, endpoint: string, subject: string, fetcher: PushFetcher = fetch as unknown as PushFetcher, nowMs = Date.now()): Promise<PushOutcome> {
  if (!pushAllowed(endpoint)) return "refused";
  try {
    const res = await fetcher(endpoint, {
      method: "POST",
      headers: { Authorization: `vapid t=${vapidJwt(v, endpoint, subject, nowMs)}, k=${v.publicKey}`, TTL: "43200", Urgency: "normal", "Content-Length": "0" },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404 || res.status === 410) return "gone";
    return res.status >= 200 && res.status < 300 ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
