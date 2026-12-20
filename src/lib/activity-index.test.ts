import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cellDate, indexTrail, parseIndeed, parseWei } from "./outside/activity-feeds.ts";
import { loadActivityIndex } from "./activity-index.server.ts";

const path = (name: string) => new URL(`./__fixtures__/${name}`, import.meta.url);

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

test("Indeed postings: all and new postings, the latest beside four weeks and a year earlier", () => {
  const v = parseIndeed(readFileSync(path("indeed-postings-us.csv"), "utf8"))!;
  assert.deepEqual(v.total?.latest, { date: "2026-11-13", value: 106.23 });
  assert.equal(v.total?.fourWeeksAgo?.date, "2026-10-16");
  assert.equal(v.total?.yearAgo?.date, "2025-11-14");
  assert.deepEqual(v.fresh?.latest, { date: "2026-11-13", value: 93.29 });
  assert.equal(v.total?.recent.length, 14);
  assert.equal(parseIndeed("a,b\n1,2"), null);
  assert.equal(indexTrail([{ date: "2026-01-01", value: 1 }])?.yearAgo, null);
});

test("Dallas Fed WEI: the 2008-current sheet read out of the workbook", async () => {
  assert.equal(cellDate("11/28/2026"), "2026-11-28");
  assert.equal(cellDate("46000"), "2025-12-09");
  assert.equal(cellDate("Date"), null);
  const w = (await parseWei(new Uint8Array(readFileSync(path("dallas-wei-small.xlsx")))))!;
  assert.equal(w.latest.date, "2026-11-28");
  assert.equal(w.latest.value, 3.75);
  assert.equal(w.fourWeeksAgo?.date, "2026-10-31");
  assert.equal(w.recent.length, 13);
  await assert.rejects(parseWei(new Uint8Array([1, 2, 3])), /zip/);
});

test("the loader: both read once, cached for 12 hours, and a refusal pauses the host for a day", async () => {
  const sql = await memory();
  const now = Date.parse("2026-12-05T18:00:00Z");
  const asked: string[] = [];
  let dallas: "ok" | "refuse" = "ok";
  const fetch = async (url: string) => {
    asked.push(url);
    if (url.startsWith("https://raw.githubusercontent.com/hiring-lab/")) return new Response(readFileSync(path("indeed-postings-us.csv"), "utf8"), { status: 200 });
    if (url.startsWith("https://www.dallasfed.org/")) return dallas === "refuse" ? new Response("", { status: 403 }) : new Response(readFileSync(path("dallas-wei-small.xlsx")), { status: 200 });
    throw new Error(url);
  };
  const v = await loadActivityIndex(now, { sql, fetch });
  assert.equal(asked.length, 2);
  assert.equal(v.indeed?.total?.latest.value, 106.23);
  assert.equal(v.wei?.latest.value, 3.75);
  await loadActivityIndex(now + 6 * 3600_000, { sql, fetch });
  assert.equal(asked.length, 2, "fresh for 12 hours");
  dallas = "refuse";
  const v2 = await loadActivityIndex(now + 13 * 3600_000, { sql, fetch });
  assert.equal(asked.length, 4);
  assert.match(v2.meta.wei.note ?? "", /turned a request down/);
  assert.equal(v2.wei?.latest.value, 3.75, "old reading kept");
  dallas = "ok";
  await loadActivityIndex(now + 30 * 3600_000, { sql, fetch });
  assert.equal(asked.filter((u) => u.includes("dallasfed")).length, 2, "paused for a day");
  await loadActivityIndex(now + 38 * 3600_000, { sql, fetch });
  assert.equal(asked.filter((u) => u.includes("dallasfed")).length, 3, "asked again after the day");
});
