import { test } from "node:test";
import assert from "node:assert/strict";
import { secContact, secHeaders } from "./sec-contact.ts";

function withEnv(v: string | undefined, fn: () => void) {
  const before = process.env.SEC_CONTACT;
  if (v === undefined) delete process.env.SEC_CONTACT;
  else process.env.SEC_CONTACT = v;
  try {
    fn();
  } finally {
    if (before === undefined) delete process.env.SEC_CONTACT;
    else process.env.SEC_CONTACT = before;
  }
}

test("no contact: no headers", () => {
  withEnv(undefined, () => {
    assert.equal(secContact(), null);
    assert.equal(secHeaders(), null);
  });
});

test("a contact with an email gives a declared User-Agent", () => {
  withEnv("  Test Person   test@example.org ", () => {
    assert.deepEqual(secHeaders(), { "User-Agent": "PulseDesk Test Person test@example.org", Accept: "application/json", "Accept-Encoding": "gzip, deflate" });
  });
});

test("no email, a newline or non-ASCII: refused", () => {
  withEnv("Just a name", () => assert.equal(secHeaders(), null));
  withEnv("a@b.co\r\nX-Evil: 1", () => assert.equal(secHeaders()?.["User-Agent"].includes("\n") ?? false, false));
  withEnv("Zoë zoe@example.org", () => assert.equal(secHeaders(), null));
});
