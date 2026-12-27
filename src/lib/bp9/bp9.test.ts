// bp9 (beat the price, round 9 of 40, 2026-12-27): the blend bulletin's warm job follows its own due rule. Written
// first and run failing against the flat 24-hour stamp (feed-warm.server.ts before this round). In-memory Postgres,
// an injected clock, no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { WARM_JOBS, warmFeeds, type WarmJob } from "../feed-warm.server.ts";
import { bp5Params } from "../bp5/params.ts";
import { setBp5NbmMode, storedBoardNbm, warmBp5Nbm } from "../bp5/nbm-read.server.ts";
import { bp5Check } from "../bp5/check.server.ts";
import { BY_DESIGN_WHY } from "../algo2/silence.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const N = bp5Params.nbm;
const MIN = 60_000;
const H = 60 * MIN;
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
/** 12-27's day in the live case; every time below is an offset from it. */
const DAY0 = Date.UTC(2026, 11, 27);
const at = (d: number, h: number, m = 0) => DAY0 + ((d * 24 + h) * 60 + m) * MIN;

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const OFF_MARKER = (t: number) => ({ at: t, data: null, off: "off until the dry read and mode=bp5-nbm-on", every: 24 * H });
const KEPT = (t: number) => ({ at: t, every: 24 * H, data: { rows: [{ id: "KNYC", cycle: new Date(t - 2 * H).toISOString(), temps: [], offset: 1, file: "x" }], fetchedAt: t } });

/** One feeds-lane warm step with only the bulletin job (its read replaced by a counter): did the step ask for it? */
async function asked(sql: Sql, now: number): Promise<boolean> {
  let ran = 0;
  const job: WarmJob = { ...WARM_JOBS["bp5 nbm"], run: async () => void ran++ };
  await warmFeeds(sql, "feeds", now + 60_000, { now: () => now, jobs: { "bp5 nbm": job } });
  return ran > 0;
}

// ------------------------------------------------------------------ item 1: the job's own rule decides
test("the live case: an off marker written at 21:08Z does not hold back a job switched on at 01:33Z", async () => {
  const sql = await memoryDb();
  await put(sql, N.key, OFF_MARKER(at(-1, 21, 8)));
  await setBp5NbmMode(sql, true, at(0, 1, 33));
  assert.equal(await asked(sql, at(0, 14, 7)), false, "the registered rule: the first step at or after 14:30Z");
  assert.equal(await asked(sql, at(0, 14, 37)), true, "switched on and never read: due at 14:37Z, not at 21:08Z");
});

test("a copy read in the evening does not move the daily read to the evening: due at the first step from 14:30Z", async () => {
  const sql = await memoryDb();
  await setBp5NbmMode(sql, true, at(0, 1, 33));
  await put(sql, N.key, KEPT(at(0, 20, 58)));
  assert.equal(await asked(sql, at(1, 14, 7)), false, "before 14:30Z yesterday's read counts");
  assert.equal(await asked(sql, at(1, 14, 37)), true, "17.7 hours old, but today's 14:30Z has passed");
  await put(sql, N.key, KEPT(at(1, 14, 37)));
  assert.equal(await asked(sql, at(1, 15, 7)), false, "read today");
  assert.equal(await asked(sql, at(2, 14, 29)), false, "never early: the flat rule's ten-minute margin does not apply");
  assert.equal(await asked(sql, at(2, 14, 31)), true);
});

test("one attempt a UTC day: a failed read waits for the next day's 14:30Z, a refusal for its day's pause; off renews its marker once a day", async () => {
  const sql = await memoryDb();
  await setBp5NbmMode(sql, true, at(0, 1, 33));
  await put(sql, N.key, OFF_MARKER(at(-1, 21, 8)));
  await put(sql, "bp5-nbm-tried", { at: at(0, 14, 37) });
  assert.equal(await asked(sql, at(0, 15, 7)), false);
  assert.equal(await asked(sql, at(0, 23, 37)), false);
  assert.equal(await asked(sql, at(1, 0, 7)), false, "a missed day is not made up before 14:30Z: at most one read a UTC day");
  assert.equal(await asked(sql, at(1, 14, 37)), true);
  await put(sql, N.key, { ...OFF_MARKER(at(-1, 21, 8)), pausedAt: at(0, 14, 50), status: 429 });
  assert.equal(await asked(sql, at(1, 14, 37)), false, "inside the day's pause: the attempt is not spent");
  assert.equal(await asked(sql, at(1, 15, 7)), true);
  await setBp5NbmMode(sql, false, at(1, 16));
  await put(sql, N.key, OFF_MARKER(at(1, 16)));
  assert.equal(await asked(sql, at(2, 14, 37)), false, "off: the marker is under a day old");
  assert.equal(await asked(sql, at(2, 16, 7)), true);
});

test("a due rule that cannot answer falls back to the flat age; the step stays whole", async () => {
  const sql = await memoryDb();
  await put(sql, N.key, OFF_MARKER(at(0, 1)));
  let ran = 0;
  const jobs = { "bp5 nbm": { budgetMs: 1000, run: async () => void ran++, due: async () => { throw new Error("no answer"); } } };
  await warmFeeds(sql, "feeds", at(0, 14) + 60_000, { now: () => at(0, 14), jobs });
  assert.equal(ran, 0);
  await warmFeeds(sql, "feeds", at(1, 1) + 60_000, { now: () => at(1, 1), jobs });
  assert.equal(ran, 1);
});

test("the stored reason never says off while the switch is on, and algo2's silence rule reads it as a silence to look at", async () => {
  const sql = await memoryDb();
  await put(sql, N.key, OFF_MARKER(at(-1, 21, 8)));
  assert.match((await storedBoardNbm(sql)).off!, /^off until/);
  await setBp5NbmMode(sql, true, at(0, 1, 33));
  const waiting = (await storedBoardNbm(sql)).off!;
  assert.equal(waiting, "switched on; no bulletin read yet (read once a day from 14:30Z)");
  await put(sql, "bp5-nbm-tried", { at: at(0, 14, 37) });
  const failed = (await storedBoardNbm(sql)).off!;
  assert.equal(failed, "switched on; the last read (2026-12-27T14:37Z) kept no bulletin");
  for (const why of [waiting, failed]) assert.doesNotMatch(why, BY_DESIGN_WHY);
  assert.equal((await bp5Check(sql)).nbm.off, failed, "the check prints the same words the rows store");
  await put(sql, N.key, KEPT(at(0, 14, 37)));
  assert.equal((await storedBoardNbm(sql)).off, null);
  const broken = (async () => { throw new Error("down"); }) as unknown as Sql;
  assert.match((await storedBoardNbm(broken)).off!, /could not be read/);
});

test("the job itself keeps the registered rule: no request before 14:30Z", async () => {
  const sql = await memoryDb();
  await setBp5NbmMode(sql, true, at(0, 1, 33));
  let n = 0;
  const fetchImpl = (async () => { n++; return new Response("", { status: 503 }); }) as unknown as typeof fetch;
  assert.match(String(((await warmBp5Nbm(sql, { fetch: fetchImpl, now: at(0, 9) })) as { note: string }).note), /not before 14:30Z/);
  assert.equal(n, 0);
});

test("the shape, checked across the warm jobs: every other job that leaves an off marker shares its step with a key read within three hours", async () => {
  const { FEED_RULES } = await import("../feed-classes.ts");
  // The writers of an off marker carrying its own write time, by warm job. src2's is a retirement (no reader is left).
  const markers: Record<string, string> = { sources4: "../sources4.server.ts", sources5: "../sources5.server.ts", src1: "../src1.server.ts", etherscan: "../etherscan.server.ts" };
  for (const [job, file] of Object.entries(markers)) {
    assert.match(code(file), /JSON\.stringify\(\{ at, data: null, off:/);
    const shortest = Math.min(...FEED_RULES.filter((r) => r.job === job).map((r) => r.everyMs));
    assert.ok(shortest <= 3 * H, `${job}: a reader switched on waits at most ${shortest / H} h`);
  }
  // Any warmed job whose only cadence is a day must bring its own rule if it can be switched on.
  assert.ok(WARM_JOBS["bp5 nbm"].due);
});
