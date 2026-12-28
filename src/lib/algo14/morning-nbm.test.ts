// algo14: the morning Weather row's NOAA reading. NOAA's own 13 UTC sample text (research/sources4-verdicts.md,
// 2026-12-07) shows why the board copy is silent; the rest is made up. In-memory Postgres, no network.
import { migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseNbpBlock, type NbpStation } from "../sources4/parse.ts";
import { keptNbm, type NbmKept } from "../bp5/nbm-centre.ts";
import { morningRows, type MorningCity } from "../algo9/morning.ts";
import { morningNbm, morningNbmParams, type NbmCopy } from "./morning-nbm.ts";
import { keepPrior, storedNbmCopies } from "./morning-nbm.server.ts";
import type { Sql } from "../db.ts";

const H = 3600_000;
const DAY = "2027-01-06";
const T = Date.parse(`${DAY}T15:20:00Z`);
const iso = (t: number) => new Date(t).toISOString();
const temp = (kind: "high" | "low", date: string, p50: number) => ({ kind, date, p10: p50 - 4, p50, p90: p50 + 4, mean: p50, sd: 2, validAt: `${date}T12:00:00Z` });
const copy = (from: NbmCopy["from"], cycle: string, readAt: string, highs: Record<string, number>, ids = ["KBOS"]): NbmCopy => ({ from, kept: { readAt, off: null, rows: ids.map((id): NbpStation => ({ id, cycle, temps: Object.entries(highs).map(([d, v]) => temp("high", d, v)) })) } });
const board = copy("board", `${DAY}T13:00:00.000Z`, `${DAY}T14:38:00.000Z`, { "2027-01-07": 40 });
const research = copy("research", `${DAY}T07:00:00.000Z`, `${DAY}T11:38:00.000Z`, { [DAY]: 51, "2027-01-07": 41 });
const before = copy("read before", "2027-01-05T13:00:00.000Z", "2027-01-05T14:38:00.000Z", { [DAY]: 53 });
const city = { station: "KBOS", kind: "high" as const, spread: 3, readAt: iso(T - 60_000) };
const day = { day: DAY, rows: [{ ticker: "A", strike: { type: "less", floor: null, cap: 50 } }, { ticker: "B", strike: { type: "greater", floor: 50, cap: null } }] };

test("NOAA's own 13 UTC text begins with tomorrow's low: today's high is not in it, tomorrow's is", () => {
  const doc = readFileSync(new URL("../../../research/sources4-verdicts.md", import.meta.url), "utf8");
  const at = doc.indexOf(" 086092  NBM  NBP GUIDANCE    12/07/2026  1300 UTC");
  assert.ok(at > 0);
  const text = doc.slice(at, doc.indexOf("```", at)).replace(/ 086092/, " KZZZ  ");
  const b = parseNbpBlock(text, "KZZZ")!;
  assert.equal(b.cycle, "2026-12-07T13:00:00.000Z");
  assert.deepEqual([b.temps[0].kind, b.temps[0].date, b.temps[1].kind, b.temps[1].date], ["low", "2026-12-08", "high", "2026-12-08"]);
  assert.ok(!b.temps.some((t) => t.date === "2026-12-07"));
});

test("the newest cycle that gives the day speaks; none gives it: silent with the board copy's own reason", () => {
  const pick = (copies: NbmCopy[], at = T) => { const r = morningNbm(city, day, copies, at); const n = r.rows.get("A"); return [r.from, n?.centreNbm ?? null, n?.nbmCycle ?? r.why]; };
  assert.deepEqual(pick([board]), [null, null, "no median for the day"]);
  assert.deepEqual(pick([board, research, before]), ["research", 51, `${DAY}T07:00:00.000Z`]);
  assert.deepEqual(pick([board, before]), ["read before", 53, "2027-01-05T13:00:00.000Z"]);
  assert.deepEqual(pick([copy("board", `${DAY}T13:00:00.000Z`, `${DAY}T14:38:00.000Z`, { [DAY]: 50 }), research]), ["board", 50, `${DAY}T13:00:00.000Z`], "were the board copy ever to give the day, it is the newest");
  // No look-ahead, and no cycle over 36 hours old.
  assert.deepEqual(pick([board, copy("research", `${DAY}T13:00:00.000Z`, iso(T + 1000), { [DAY]: 60 }), before]), ["read before", 53, "2027-01-05T13:00:00.000Z"]);
  assert.deepEqual(pick([board, copy("read before", "2027-01-05T01:00:00.000Z", "2027-01-05T02:00:00.000Z", { [DAY]: 53 })]), [null, null, "no median for the day"]);
});

test("a morning row stores the reading with its cycle, read time and copy; our own chance does not move", () => {
  const c: MorningCity = { station: "KBOS", kind: "high", shift: 1, spread: 3, stdOffset: 5, readAt: iso(T - 60_000), inputs: { forecastAt: iso(T - 2 * H) }, days: [{ day: DAY, ensemble: 50.5, rows: day.rows.map((r) => ({ ...r, label: r.ticker, crowd: 0.5, closes: "2027-01-07T04:59:00Z" })) }] } as unknown as MorningCity;
  const rows = (nbm: NbmKept | NbmCopy[]) => morningRows(c, { at: null, row: null }, nbm, T)!.rows;
  const old = rows(board.kept), now = rows([board, before]);
  assert.deepEqual([old[0].detail.oursMorningNbm, old[0].detail.nbmWhy], [null, "no median for the day"]);
  assert.equal(typeof now[0].detail.oursMorningNbm, "number");
  assert.deepEqual([now[0].detail.nbmFrom, now[0].detail.nbmCycle, now[0].detail.nbmReadAt], ["read before", "2027-01-05T13:00:00.000Z", "2027-01-05T14:38:00.000Z"]);
  assert.deepEqual(now.map((r) => r.oursMorning), old.map((r) => r.oursMorning));
});

test("the store: the replaced copy is set aside once it holds a bulletin; the other copies are read only while the switch is on", async () => {
  const sql = (await migratedDb()) as Sql;
  const put = (key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
  const stored = (c: NbmCopy) => ({ at: Date.parse(c.kept.readAt!), data: { rows: c.kept.rows, fetchedAt: Date.parse(c.kept.readAt!) } });
  await keepPrior(sql, { at: 1, data: null, off: "off until..." });
  assert.equal((await sql.query(`select 1 from kv where key = $1`, [morningNbmParams.priorKey])).length, 0);
  await keepPrior(sql, stored(before));
  await put("feed:bp5-nbm", stored(board));
  await put("feed:s4-nbm-nbp", stored(research));
  assert.deepEqual((await storedNbmCopies(sql)).map((c) => c.from), ["board"]);
  await put("bp5-nbm-mode", { on: true });
  const copies = await storedNbmCopies(sql);
  assert.deepEqual(copies.map((c) => [c.from, c.kept.readAt]), [["board", board.kept.readAt], ["research", research.kept.readAt], ["read before", before.kept.readAt]]);
  assert.equal(morningNbm(city, day, copies, T).from, "research");
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${morningNbmParams.priorKey}`;
  assert.deepEqual(keptNbm(kept.value).rows, before.kept.rows);
});

test("the amendment is registered, amends only the morning entry's side reading, and bp5's own rows never read the set-aside copy", () => {
  const e = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> }).entries.find((x) => x.id === morningNbmParams.registerId)!;
  assert.match(e.amends, /^2026-12-28-algo9-weather-morning-forward/);
  for (const key of ["feed:bp5-nbm", "feed:s4-nbm-nbp", morningNbmParams.priorKey]) assert.ok(e.rule.includes(key), key);
  assert.doesNotMatch(readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8"), /bp5-nbm-prior|morning-nbm/);
});
