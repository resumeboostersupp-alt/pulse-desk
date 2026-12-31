// kpm175: every script of the live check marks its browser with the cookie the site reads, and the site's own middleware hears it.
import "./no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { callerName, isOwnCheck, OWN_CHECK_COOKIE as READ } from "../src/lib/kpm175/check.ts";
import { markOwnCheck, OWN_CHECK_COOKIE, ownCheckCookie } from "./own-check.mjs";
import { nameOf, nameTable } from "./fn-names.mjs";

test("the scripts set the cookie that the site reads, on the site's address only", async () => {
  assert.equal(OWN_CHECK_COOKIE, READ);
  assert.deepEqual(ownCheckCookie("https://site.invalid/"), { name: READ, value: "1", url: "https://site.invalid/", secure: true, sameSite: "Lax" });
  assert.equal(ownCheckCookie("http://localhost:3000").secure, false);
  const set = [];
  await markOwnCheck({ addCookies: async (c) => void set.push(...c) }, "https://site.invalid");
  assert.equal(isOwnCheck(set.map((c) => `${c.name}=${c.value}`).join("; ")), true);
});

test("each browser the live check opens is marked before it loads a page", () => {
  for (const f of ["smoke.mjs", "key-shots.mjs", "quiet-sweep.mjs"]) {
    const s = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    assert.equal(s.split("await browser.newContext(").length, s.split("await markOwnCheck(context, base);").length, f);
    assert.ok(s.indexOf("await markOwnCheck(context, base);") < s.indexOf(".goto("), f);
  }
});

test("the site's middleware names the caller with the request's cookies", () => {
  assert.match(readFileSync(new URL("../server/middleware/net-meter.ts", import.meta.url), "utf8"), /caller = callerName\(callerOf\(event\?\.req\?\.url \?\? ""\), event\?\.req\?\.headers\?\.get\("cookie"\)\);/);
});

test("a marked caller keeps its function's name", () => {
  assert.equal(nameOf(nameTable(), callerName("page fn efbb9c3a635e", `${READ}=1`))?.name, "loadPolitics");
});
