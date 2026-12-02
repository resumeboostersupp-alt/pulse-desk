import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify, constants } from "node:crypto";
import { kalshiAuthConfigured, kalshiAuthHeaders, kalshiSignedPath } from "./kalshi-auth.ts";

// A throw-away key pair made for this test run only; never written anywhere.
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const RSA_PEM = rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const RSA_PKCS1_PEM = rsa.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const ed = generateKeyPairSync("ed25519");
const ED_PEM = ed.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const NOW = 1_796_000_000_123;
const URL_ = "https://api.elections.kalshi.com/trade-api/v2/markets?limit=100&tickers=A,B";

const checkRsa = (msg: string, sig: string) =>
  verify("sha256", Buffer.from(msg), { key: rsa.publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST }, Buffer.from(sig, "base64"));

test("signed path drops the query and keeps the full path from the host", () => {
  assert.equal(kalshiSignedPath(URL_), "/trade-api/v2/markets");
  assert.equal(kalshiSignedPath("/trade-api/v2/portfolio/orders?limit=5"), "/trade-api/v2/portfolio/orders");
  assert.equal(kalshiSignedPath("markets"), null);
  assert.equal(kalshiSignedPath(""), null);
});

test("RSA: headers verify with the public key over timestamp + method + path", () => {
  const h = kalshiAuthHeaders("get", URL_, NOW, { KALSHI_KEY_ID: "key-id-1", KALSHI_PRIVATE_KEY: RSA_PEM });
  assert.ok(h);
  assert.deepEqual(Object.keys(h).sort(), ["KALSHI-ACCESS-KEY", "KALSHI-ACCESS-SIGNATURE", "KALSHI-ACCESS-TIMESTAMP"]);
  assert.equal(h["KALSHI-ACCESS-KEY"], "key-id-1");
  assert.equal(h["KALSHI-ACCESS-TIMESTAMP"], "1796000000123");
  assert.ok(checkRsa("1796000000123GET/trade-api/v2/markets", h["KALSHI-ACCESS-SIGNATURE"]));
  // The query string is not part of what is signed, and the method is.
  assert.ok(!checkRsa("1796000000123GET/trade-api/v2/markets?limit=100&tickers=A,B", h["KALSHI-ACCESS-SIGNATURE"]));
  assert.ok(!checkRsa("1796000000123POST/trade-api/v2/markets", h["KALSHI-ACCESS-SIGNATURE"]));
  // RSA-PSS is salted: two signatures of the same text differ, and both verify.
  const again = kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: "key-id-1", KALSHI_PRIVATE_KEY: RSA_PEM })!;
  assert.notEqual(again["KALSHI-ACCESS-SIGNATURE"], h["KALSHI-ACCESS-SIGNATURE"]);
  assert.ok(checkRsa("1796000000123GET/trade-api/v2/markets", again["KALSHI-ACCESS-SIGNATURE"]));
});

test("RSA keys in PKCS#1 form and with line breaks written as \\n both work", () => {
  const a = kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: RSA_PKCS1_PEM });
  assert.ok(a && checkRsa("1796000000123GET/trade-api/v2/markets", a["KALSHI-ACCESS-SIGNATURE"]));
  const b = kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: RSA_PEM.trim().replace(/\n/g, "\\n") });
  assert.ok(b && checkRsa("1796000000123GET/trade-api/v2/markets", b["KALSHI-ACCESS-SIGNATURE"]));
});

test("Ed25519: the text is signed directly", () => {
  const h = kalshiAuthHeaders("GET", "/trade-api/v2/events?status=open", NOW, { KALSHI_KEY_ID: "k2", KALSHI_PRIVATE_KEY: ED_PEM });
  assert.ok(h);
  assert.equal(Buffer.from(h["KALSHI-ACCESS-SIGNATURE"], "base64").length, 64);
  assert.ok(verify(null, Buffer.from("1796000000123GET/trade-api/v2/events"), ed.publicKey, Buffer.from(h["KALSHI-ACCESS-SIGNATURE"], "base64")));
});

test("missing or unusable keys give null, never a throw", () => {
  assert.equal(kalshiAuthHeaders("GET", URL_, NOW, {}), null);
  assert.equal(kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: "k" }), null);
  assert.equal(kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_PRIVATE_KEY: RSA_PEM }), null);
  assert.equal(kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: " ", KALSHI_PRIVATE_KEY: RSA_PEM }), null);
  assert.equal(kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: "not a key" }), null);
  // A public key is not a private key.
  const pub = rsa.publicKey.export({ type: "spki", format: "pem" }).toString();
  assert.equal(kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: pub }), null);
  assert.equal(kalshiAuthHeaders("GET", "relative", NOW, { KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: RSA_PEM }), null);
  assert.equal(kalshiAuthHeaders("G E T", URL_, NOW, { KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: RSA_PEM }), null);
  assert.equal(kalshiAuthConfigured({}), false);
  assert.equal(kalshiAuthConfigured({ KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: "x" }), true);
});

test("the private key never appears in what is returned", () => {
  const h = kalshiAuthHeaders("GET", URL_, NOW, { KALSHI_KEY_ID: "k", KALSHI_PRIVATE_KEY: RSA_PEM })!;
  const out = JSON.stringify(h);
  const body = RSA_PEM.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  assert.ok(!out.includes(body.slice(0, 40)));
  assert.ok(!/PRIVATE KEY/.test(out));
});
