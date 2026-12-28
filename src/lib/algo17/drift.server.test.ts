// algo17: the dry route's read on an in-memory Postgres with every migration applied. No network.
//   node --experimental-strip-types --test src/lib/algo17/drift.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { algo17Dry, readFirstRows } = await import("./drift.server.ts");
const NOW = Date.now(), DAY = 86_400_000;
const at = (d: number, h: number) => new Date(Math.floor(NOW / DAY) * DAY - d * DAY + h * 3_600_000).toISOString();

test("first crowd rows only, the covered families only, and nothing is written", async () => {
  const sql = await migratedDb();
  const add = (kind: string, subject: string, made: string, due: string, detail: object, hit: boolean | null = true, graded: string | null = due) =>
    sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, hit, graded_at, detail) values ($1, $2, $3, $4, $5, 0.5, $6, $7, $8::jsonb)`, [kind, subject, made, made, due, hit, graded, JSON.stringify(detail)]);
  // 40 due days; ours is far worse from the 21st on. A second row a contract, another kind and a test version's chance would each hide it.
  for (let d = 40; d >= 1; d--) for (let i = 0; i < 20; i++) {
    const ours = d <= 20 ? 0.2 : 0.5 + 0.001 * ((d * 7) % 11);
    await add("crowd", `W-${d}-${i}`, at(d, 1), at(d, 12), { group: "Weather", ours, oursRaw: 1 });
    if (i < 3) await add("crowd", `W-${d}-${i}`, at(d, 2), at(d, 12), { group: "Weather", ours: 1 });
  }
  await add("wx-morning", "W-2-m", at(2, 1), at(2, 12), { group: "Weather", ours: 1 });
  await add("crowd", "E-1", at(2, 1), at(2, 12), { group: "Economy", ours: 0.5 });
  await add("crowd", "C-1", at(2, 1), at(2, 12), { group: "Climate" }, null, null);
  const count = async () => Number(((await sql.query(`select count(*)::int as n, coalesce(sum(length(detail::text)), 0)::int as b from estimates`)) as unknown as Array<{ n: number; b: number }>)[0].n);
  const before = await count();

  const rows = await readFirstRows(sql);
  assert.equal(rows.length, 801);
  assert.ok(rows.every((r) => !("oursRaw" in r) && !("detail" in r)));
  const a = await algo17Dry(sql, NOW);
  assert.deepEqual([a.ok, a.dry, a.wrote, a.families.map((f) => f.family)], [true, true, false, ["Weather", "Props", "Climate"]]);
  const w = a.families[0];
  assert.deepEqual([w.state, w.days, w.contracts, w.alarms.length], ["slipped", 40, 800, 1]);
  // The run may open on an ordinary day or two just before the slip.
  assert.ok(w.alarms[0].since <= at(20, 0).slice(0, 10) && w.alarms[0].since >= at(23, 0).slice(0, 10), w.alarms[0].since);
  assert.deepEqual(a.families.slice(1).map((f) => f.state), ["too few days", "too few days"]);
  assert.equal(await count(), before);
});

test("nothing on the site reads the alarm but its dry route, and the read holds no write", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const users = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("lib/algo17/") && /algo17\/drift/.test(readFileSync(`${src}/${f}`, "utf8")));
  assert.deepEqual(users, ["routes/api/jobs.ts"]);
  assert.doesNotMatch(readFileSync(new URL("./drift.server.ts", import.meta.url), "utf8"), /\b(insert into|update \w+ set|delete from|fetch\()/i);
  const jobs = readFileSync(`${src}/routes/api/jobs.ts`, "utf8"), i = jobs.indexOf('if (modeArg === "algo17-dry")');
  assert.ok(i > 0 && /tickWindowOpen\(new Date\(\)\)/.test(jobs.slice(i, i + 500)), "inside the database window only");
});
