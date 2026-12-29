// weak48 (owner 2026-12-29): the Cboe and OCC readers that run today go on, and one new refusal from either still stops
// its reader. Made-up answers only; an in-memory database.
import "../../../scripts/no-real-fetch.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { gatedHost, keptHost, REFUSED_HOSTS, refusedHost } from "../ingest/refused-hosts.ts";
import { resetStoredPauses, storedHold } from "../ingest/stored-pauses.ts";
import { meteredFetch, NetMeter } from "../net-meter.ts";
import { ACCEPTED_REFUSALS } from "../source-watch.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const CBOE = "cdn.cboe.com";
const OCC = "marketdata.theocc.com";
const settle = () => new Promise((r) => setTimeout(r, 20));
beforeEach(() => resetStoredPauses());

test("the list says the two hosts are kept, only those two, and they are neither gated nor open to a new reader", () => {
  assert.deepEqual(REFUSED_HOSTS.filter((r) => r.kept).map((r) => [r.host, r.kept]), [["cdn.cboe.com", "2026-12-29"], ["theocc.com", "2026-12-29"]]);
  for (const h of [CBOE, OCC]) {
    assert.equal(gatedHost(h), null, "today's readers may ask");
    assert.match(keptHost(h)!.why, /owner keeps today's reader.*any new refusal stops/);
    assert.equal(refusedHost(h)?.scope, "everywhere", "still listed: ingest/reader.ts builds no new reader on it");
  }
  assert.equal(keptHost("api.nasdaq.com"), null);
  assert.match(ACCEPTED_REFUSALS["cboe-csv"], /A new refusal stops them/);
});

test("one new refusal, rate limit or bot check stops every reader of the host, and no date brings it back", async () => {
  const answers: Array<[string, () => Response]> = [
    ["403", () => new Response("", { status: 403 })],
    ["429", () => new Response("slow down", { status: 429, headers: { "retry-after": "60" } })],
    ["451", () => new Response("", { status: 451 })],
    ["a bot check", () => new Response("", { status: 403, headers: { "cf-mitigated": "challenge" } })],
  ];
  for (const host of [CBOE, OCC])
    for (const [what, make] of answers) {
      resetStoredPauses();
      let sent = 0;
      const f = meteredFetch((async () => (sent++, make())) as typeof fetch, new NetMeter(), true);
      await f(`https://${host}/a`);
      await settle();
      const held = storedHold(host, Date.now() + 400 * 86_400_000);
      assert.ok(held?.includes(`refused (${what})`), `${host} ${what}: ${held}`);
      await assert.rejects(f(`https://${host}/b`), /was not asked/);
      assert.equal(sent, 1, `${host} ${what}`);
    }
});

test("the options collector writes a new refusal down and does not ask that host on its next run", async () => {
  const { collectOptions } = await import("../options-activity.server.ts");
  const keys = Object.keys(process.env).filter((k) => /^(ALPACA|APCA)/.test(k)).map((k) => [k, process.env[k]] as const);
  for (const [k] of keys) delete process.env[k];
  const real = globalThis.fetch;
  try {
    const now = new Date("2026-12-29T16:00:00Z"); // a Tuesday, market open
    for (const [host, status] of [[CBOE, 403], [OCC, 429]] as const) {
      const sql = await migratedDb();
      (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
      const asked: string[] = [];
      globalThis.fetch = (async (u: string | URL) => {
        const h = new URL(String(u)).host;
        asked.push(h);
        return new Response("", { status: h === host ? status : 500 });
      }) as typeof fetch;
      await collectOptions(sql, now);
      assert.equal(asked.filter((h) => h === host).length, 1, `${host}: one ask, no retry`);
      assert.match(await collectOptions(sql, new Date(now.getTime() + 2 * 3600_000)), new RegExp(`${host} refused on .*not asked again`));
      assert.equal(asked.filter((h) => h === host).length, 1, `${host}: not asked again`);
    }
  } finally {
    globalThis.fetch = real;
    for (const [k, v] of keys) process.env[k] = v;
  }
});
