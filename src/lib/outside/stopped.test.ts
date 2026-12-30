// bp15: this site no longer reads T-Rank. Proof that no request can be made to its host, that no figure stored before the
// stop is shown, and that the page says so. No network: every fetch here is a recorder.
//   node --experimental-strip-types --test src/lib/outside/stopped.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Sql } from "../db.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { CONNECTIONS, gateNote } from "../connections.ts";
import { gatedHost, REFUSED_HOSTS } from "../ingest/refused-hosts.ts";
import { hostsOf, LANES } from "../jobs/lanes.ts";
import { GATE_HEADER, meteredFetch, NetMeter } from "../net-meter.ts";
import { fromStopped, STOPPED_SOURCES, stoppedNotes } from "./stopped.ts";
import { COLLEGE_VIEW } from "../algo25/college-view.ts";
import type { OutsideQuestion, OutsideRead } from "./types.ts";

aliasImports({ "@/lib/db": DB_STUB });

const HOST = "barttorvik.com";
const onHost = (u: string) => new URL(u).hostname.endsWith(HOST);
const day = new Date(Date.now() + 86_400_000);
const words = day.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const game: OutsideQuestion = {
  venue: "polymarket", title: "Georgia Tech Yellow Jackets vs. Mississippi State Bulldogs", category: "Sports", closesAt: day.toISOString(),
  rules: `In the upcoming CBB game between Georgia Tech Yellow Jackets and Mississippi State Bulldogs, originally scheduled for ${words} at 7:00 PM ET.`,
  outcomes: [{ label: "Georgia Tech Yellow Jackets", price: 0.12 }],
};
const other: OutsideQuestion = { ...game, title: "Will the Fed cut rates in January?", category: "Economy", rules: "The FOMC decision.", outcomes: [{ label: "Yes", price: 0.1 }] };
const oldRead: OutsideRead = { id: "torvik-trank", source: "Bart Torvik's T-Rank (rating model)", url: `https://${HOST}/schedule.php?date=20261202&conlimit=`, label: "x", value: "Georgia Tech 11%, Mississippi St. 89%", detail: "x", asOf: new Date().toISOString() };
const keptRead: OutsideRead = { ...oldRead, id: "polymarket-book", source: "Polymarket", url: "https://polymarket.com/x", value: "12c" };

/** Runs `f` with the global fetch replaced by a recorder that answers 404; gives the addresses asked. */
async function recorded(f: () => Promise<unknown>): Promise<string[]> {
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return new Response("", { status: 404 });
  }) as typeof fetch;
  try {
    await f();
  } finally {
    globalThis.fetch = real;
  }
  return asked;
}

test("the gate answers every address on the host itself, so nothing leaves the server", async () => {
  const sent: string[] = [];
  const meter = new NetMeter();
  const f = meteredFetch((async (u: RequestInfo | URL) => {
    sent.push(String(u));
    return new Response("{}");
  }) as typeof fetch, meter);
  for (const u of [`https://${HOST}/2027_super_sked.json`, `https://www.${HOST}/trank.php`, `http://${HOST.toUpperCase()}/x`, new URL(`https://${HOST}/schedule.php`)]) {
    const r = await f(u);
    assert.equal(r.status, 403, String(u));
    assert.equal(r.headers.get(GATE_HEADER), "refused-host");
  }
  assert.deepEqual(sent, []);
  // Positive control: another host goes through the same function.
  await f("https://example.com/");
  assert.equal(sent.length, 1);
});

test("the reader is gone: no source file but the refused list, the stopped list and the unprobed connection names the host", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const named = (readdirSync(src, { recursive: true }) as string[])
    .filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && !/\.test\.ts$/.test(f) && !f.endsWith("changelog.ts"))
    .filter((f) => readFileSync(join(src, f), "utf8").toLowerCase().includes(HOST))
    .map((f) => f.replaceAll("\\", "/"))
    .sort();
  assert.deepEqual(named, ["lib/connections.ts", "lib/ingest/refused-hosts.ts", "lib/outside/stopped.ts"]);
  assert.ok(!/fetch\s*\(/i.test(readFileSync(join(src, "lib/outside/college-hoops.ts"), "utf8")), "the name matcher makes no request");
  for (const lane of LANES) assert.ok(!hostsOf(lane).some((h) => h.endsWith(HOST)), lane);
});

test("asking every outside reader about a college game makes no request to the host", { timeout: 60_000 }, async () => {
  const { READERS } = await import("./readers.ts");
  const asked = await recorded(() => Promise.all(READERS.map((r) => Promise.race([r(game, Date.now()).catch(() => []), new Promise((ok) => setTimeout(ok, 4000).unref())]))));
  assert.ok(asked.length > 0, "the recorder saw the other readers' requests");
  assert.deepEqual(asked.filter(onHost), []);
});

test("the connection check lists the source as not asked, with the reason", () => {
  const c = CONNECTIONS.find((x) => x.host === HOST);
  assert.ok(c);
  assert.match(c.name, /no longer asked/);
  assert.match(gateNote(c) ?? "", /^Not asked: barttorvik\.com is on the refused list \(its robots\.txt disallows/);
});

test("a figure stored before the stop is dropped, and the page's sentence stands on college games only", async () => {
  assert.equal(fromStopped(oldRead), true);
  assert.equal(fromStopped({ ...oldRead, id: "renamed" }), true, "by its address too");
  assert.equal(fromStopped(keptRead), false);
  for (const s of STOPPED_SOURCES) {
    assert.ok(gatedHost(s.host), `${s.host} is gated`);
    assert.equal(REFUSED_HOSTS.find((r) => r.host === s.host)?.since, s.since);
    assert.ok(!/\d+%/.test(s.text));
  }

  const { outsideFor } = await import("../outside.server.ts");
  const sql = (await migratedDb()) as Sql;
  const store = (key: string, reads: OutsideRead[]) => sql`insert into kv (key, value, at) values (${`outside:polymarket:${key}`}, ${JSON.stringify({ reads, asked: 80, at: new Date().toISOString() })}::jsonb, now())`;
  const detail = (q: OutsideQuestion) => ({ ...q, outcomes: q.outcomes.map((o) => ({ outcome: o.label, price: o.price })) }) as unknown as Parameters<typeof outsideFor>[2];
  await store("a", [oldRead, keptRead]);
  await store("b", [oldRead]);
  await store("c", [keptRead]);
  const got: Awaited<ReturnType<typeof outsideFor>>[] = [];
  const asked = await recorded(async () => {
    got.push(await outsideFor(sql, "a", detail(game)), await outsideFor(sql, "b", detail(game)), await outsideFor(sql, "c", detail(other)));
  });
  assert.deepEqual(asked, [], "stored within the hour: nothing is asked");
  assert.deepEqual(got[0].reads.map((r) => r.id), ["polymarket-book"]);
  assert.deepEqual(got[1].reads, []);
  assert.deepEqual(got[0].stopped, [COLLEGE_VIEW.text, ...stoppedNotes(game)]);
  assert.match(got[1].stopped?.[1] ?? "", /^T-Rank, a college basketball rating, is no longer read here/);
  assert.equal(got[2].stopped, undefined);
});
