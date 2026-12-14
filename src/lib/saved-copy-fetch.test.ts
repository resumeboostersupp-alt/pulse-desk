// snapdb (2026-12-14): a page's saved copy comes from the database first (/api/snapshot?part=<p>&saved=1) and from the
// file committed earlier (/snapshots/<p>.json) when that does not answer, so nothing shown before is lost.
import assert from "node:assert/strict";
import { test } from "node:test";

const { fetchSavedCopy, savedCopyUrls } = await import("./saved-copy-fetch.ts");

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const good = (x: unknown): x is { savedAt: string } => !!x && typeof (x as { savedAt?: unknown }).savedAt === "string";

test("the two addresses, database first", () => {
  assert.deepEqual(savedCopyUrls("explosive"), ["/api/snapshot?part=explosive&saved=1", "/snapshots/explosive.json"]);
  assert.deepEqual(savedCopyUrls("under-10"), ["/api/snapshot?part=under-10&saved=1", "/snapshots/under-10.json"]);
});

test("the database copy is used when it answers", async () => {
  const asked: string[] = [];
  const got = await fetchSavedCopy("explosive", good, async (u) => (asked.push(String(u)), ok({ savedAt: "2026-12-14T23:40:00Z", from: "saved copy" })));
  assert.equal(got?.savedAt, "2026-12-14T23:40:00Z");
  assert.deepEqual(asked, ["/api/snapshot?part=explosive&saved=1"]);
});

test("the committed file is used when the database does not answer, answers 404, or answers a copy that fails the check", async () => {
  for (const first of [async () => { throw new Error("offline"); }, async () => new Response("{}", { status: 503 }), async () => ok({ nope: 1 })]) {
    const asked: string[] = [];
    const got = await fetchSavedCopy("under-10", good, async (u) => {
      asked.push(String(u));
      return asked.length === 1 ? first() : ok({ savedAt: "2026-12-05T13:40:00Z" });
    });
    assert.equal(got?.savedAt, "2026-12-05T13:40:00Z");
    assert.deepEqual(asked, ["/api/snapshot?part=under-10&saved=1", "/snapshots/under-10.json"]);
  }
});

test("null when neither answers", async () => {
  assert.equal(await fetchSavedCopy("explosive", good, async () => new Response("", { status: 404 })), null);
});
