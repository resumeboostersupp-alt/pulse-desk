import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { pushAllowed, sendPush, vapidJwt, vapidKeys } from "./push.server.ts";

function keys() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const j = privateKey.export({ format: "jwk" }) as { x: string; y: string; d: string };
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")]).toString("base64url");
  return { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: j.d, j };
}

test("VAPID keys come from the environment only, and both must be there", () => {
  const k = keys();
  assert.equal(vapidKeys({}), null);
  assert.equal(vapidKeys({ VAPID_PUBLIC_KEY: k.VAPID_PUBLIC_KEY }), null);
  assert.equal(vapidKeys({ VAPID_PUBLIC_KEY: "short", VAPID_PRIVATE_KEY: k.VAPID_PRIVATE_KEY }), null);
  assert.equal(vapidKeys({ VAPID_PUBLIC_KEY: ` ${k.VAPID_PUBLIC_KEY}\n`, VAPID_PRIVATE_KEY: k.VAPID_PRIVATE_KEY })?.publicKey, k.VAPID_PUBLIC_KEY);
});

test("the VAPID token is an ES256 JWT for the push service's origin that the public key verifies", () => {
  const k = keys();
  const v = vapidKeys({ VAPID_PUBLIC_KEY: k.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: k.VAPID_PRIVATE_KEY })!;
  const now = Date.parse("2026-12-14T12:00:00Z");
  const jwt = vapidJwt(v, "https://fcm.googleapis.com/fcm/send/abc", "https://desk.example.test", now);
  const [h, c, s] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { typ: "JWT", alg: "ES256" });
  const claims = JSON.parse(Buffer.from(c, "base64url").toString());
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, "https://desk.example.test");
  assert.equal(claims.exp, now / 1000 + 12 * 3600);
  const pub = createPublicKey({ key: { kty: "EC", crv: "P-256", x: k.j.x, y: k.j.y }, format: "jwk" });
  assert.equal(verify("sha256", Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), true);
});

test("only https addresses of the browsers' own push services are ever asked", () => {
  assert.equal(pushAllowed("https://fcm.googleapis.com/fcm/send/x"), true);
  assert.equal(pushAllowed("https://updates.push.services.mozilla.com/wpush/v2/x"), true);
  assert.equal(pushAllowed("https://web.push.apple.com/abc"), true);
  assert.equal(pushAllowed("https://wns2-bl2p.notify.windows.com/w/?token=x"), true);
  assert.equal(pushAllowed("http://fcm.googleapis.com/x"), false);
  assert.equal(pushAllowed("https://evil.example/fcm.googleapis.com"), false);
  assert.equal(pushAllowed("https://fcm.googleapis.com.evil.example/x"), false);
  assert.equal(pushAllowed("https://169.254.169.254/latest"), false);
  assert.equal(pushAllowed("not a url"), false);
});

test("a push carries no payload; 201 is sent, 404/410 means the subscription is gone", async () => {
  const kk = keys();
  const v = vapidKeys({ VAPID_PUBLIC_KEY: kk.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: kk.VAPID_PRIVATE_KEY })!;
  const seen: Array<{ url: string; init: { method: string; headers: Record<string, string>; body?: unknown } }> = [];
  const fetcher = async (url: string, init: { method: string; headers: Record<string, string>; body?: unknown }) => {
    seen.push({ url, init });
    return { status: url.endsWith("gone") ? 410 : 201 };
  };
  assert.equal(await sendPush(v, "https://fcm.googleapis.com/fcm/send/ok", "https://desk.example.test", fetcher), "sent");
  assert.equal(await sendPush(v, "https://fcm.googleapis.com/fcm/send/gone", "https://desk.example.test", fetcher), "gone");
  assert.equal(await sendPush(v, "https://evil.example/x", "https://desk.example.test", fetcher), "refused");
  assert.equal(seen.length, 2);
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.body, undefined);
  assert.equal(seen[0].init.headers["Content-Length"], "0");
  assert.match(seen[0].init.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  assert.equal(seen[0].init.headers.TTL, "43200");
  const failing = async () => ({ status: 500 });
  assert.equal(await sendPush(v, "https://fcm.googleapis.com/fcm/send/ok", "https://desk.example.test", failing), "failed");
  const throwing = async () => { throw new Error("network"); };
  assert.equal(await sendPush(v, "https://fcm.googleapis.com/fcm/send/ok", "https://desk.example.test", throwing), "failed");
});
