// audit37: the joint judge of the five explosive-move tests, on made-up rows in an in-memory Postgres.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import type { StockSession } from "../explosive-forward.ts";
import { aliasImports } from "../test-pglite.ts";
import { freshStore, joinsSettlement, spied, stream, withoutCounts } from "../algo11/made-up.ts";
import { addDays, isSession, nextSession } from "../nyse-calendar.ts";

aliasImports();
const X = await import("./explosive.ts"), { explosiveJudges } = await import("./explosive-judge.server.ts"), { readOnce } = await import("../algo11/once.server.ts");
type Store = import("./explosive.ts").Store;
type Member = import("./explosive.ts").Member;
type Second = import("./explosive-judge.server.ts").SecondExplosive;
const LATE = "2028-07-01", NOW = "2027-09-01";
const sessions = (n: number, from = "2026-12-08") => { const out: string[] = []; let d = isSession(from) ? from : nextSession(from); while (out.length < n) { out.push(d); d = nextSession(d); } return out; };
const stock = (more: Partial<StockSession>): StockSession => ({ s: "A", dtc: 10, catalyst: false, rvol5: 1, gap: 0, ex: false, ret935: 0, tier: 1, cost: 0.002, ...more } as StockSession);
const empty = (): Store => ({ days: [], calls: [], coins: { days: {}, grades: {} } });

/** `per` firings a session among 20 stocks; a firing jumps with chance `hot`, the others with chance `cold`. */
function jumps(n: number, hot: number, cold: number, per = 1, seed = 5): Store {
  const r = stream(seed);
  return { ...empty(), days: sessions(n).map((day) => ({ day, skipped: null, chains: { A: { otm: 1, dealer: null, hasOi: false } }, rows: Array.from({ length: 20 }, (_, k) => stock({ s: `S${k}`, catalyst: k < per, rvol5: 3, ex: r() < (k < per ? hot : cold) })) })) };
}
function calls(n: number, hot: number, cold: number): Store {
  const r = stream(11);
  return { ...empty(), calls: sessions(n).flatMap((day) => Array.from({ length: 10 }, (_, k) => ({ s: `S${k}`, day, firing: k === 0, hit: r() < (k === 0 ? hot : cold) }))) };
}
function gaps(n: number, edge: number, low = 1): Store {
  const r = stream(17);
  return { ...empty(), days: sessions(n).map((day) => ({ day, skipped: null, rows: [stock({ s: "H", gap: 0.05, rvol5: 4, ret935: edge + 0.02 * (r() - 0.5) }), ...Array.from({ length: low }, () => stock({ s: "L", gap: 0.06, rvol5: 1, ret935: 0.02 * (r() - 0.5) })), stock({ s: "M", gap: 0.06, rvol5: 2 }), stock({ s: "N", gap: 0.06, rvol5: 4, ret935: 0.5, cost: null })] })) };
}
function coins(n: number, hot: number, cold: number): Store {
  const r = stream(23), s = empty();
  for (let i = 0; i < n; i++) { const d = addDays("2026-12-08", i); s.coins.days[d] = {}; s.coins.grades[d] = {}; for (const c of ["BTC", "ETH"]) { const onset = i % 8 === 0; s.coins.days[d][c] = { crowded: onset, onset, flush: false, price: 1 }; s.coins.grades[d][c] = { hit: r() < (onset ? hot : cold), ret: -0.01 }; } }
  return s;
}
const all = (...s: Store[]): Store => ({ days: s.flatMap((x) => x.days), calls: s.flatMap((x) => x.calls), coins: { days: Object.assign({}, ...s.map((x) => x.coins.days)), grades: Object.assign({}, ...s.map((x) => x.coins.grades)) } });
async function put(s: Store): Promise<Sql> {
  const sql = await freshStore(), one = (k: string, v: unknown) => sql`insert into kv (key, value, at) values (${k}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  for (const d of s.days) await one(`explosive-day:${d.day}`, d);
  await one("explosive-h3", { values: {}, rows: s.calls });
  await one("explosive-h8", s.coins);
  return sql;
}
const look = async (sql: Sql, m: Member, day = NOW, second: Second = {}, dry = false) => { const t = Date.parse(`${day}T12:00:00Z`); return (await readOnce(sql, explosiveJudges(sql, t, second), t, { only: X.ID_OF[m], dry }))[0]!; };
const word = (e: Awaited<ReturnType<typeof look>>) => e.look?.cell.own?.verdict;

test("the numbers are the register's", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;
  for (const m of X.MEMBERS) { const e = JSON.stringify(entries.find((x) => x.id === X.ID_OF[m])); for (const w of [String(X.RULES[m].at), X.RULES[m].on]) assert.ok(e.includes(w), `${m}: ${w}`); }
  // A look read late reads no more than one read on the last day.
  assert.ok(X.lastRow.h2 < "2027-12-31" && X.lastRow.h3 < X.lastRow.h2 && X.lastRow.h8 === "2028-06-21");
});

test("the two programs agree on a hundred and fifty made-up stores, before and after the last days", () => {
  return import("../audit36/sums.ts").then(({ same }) => {
    const r = stream(41);
    for (let i = 0; i < 150; i++) {
      const n = 5 + Math.floor(r() * 60), s = all(jumps(n, r(), r() / 2, 1 + Math.floor(r() * 3), 3 + i), calls(5 + Math.floor(r() * 80), r(), r()), coins(20 + Math.floor(r() * 150), r(), r()));
      const g = gaps(n, r() * 0.02, 1 + Math.floor(r() * 2));
      s.days = s.days.map((d, k) => ({ ...d, rows: [...d.rows, ...g.days[k]!.rows.map((x) => ({ ...x, ex: null }))] }));
      for (const today of [NOW, LATE]) {
        const [a, b] = [X.explosiveRead(s, today), X.explosiveAgain(s, today)];
        same(a, b, `store ${i}`);
        for (const m of X.MEMBERS) { const kept = r() < 0.5 ? { h2: 0.03, h8: 0.2 } : {}; same(X.familyOf(m, a, kept), X.familyAgain(m, a, kept), `store ${i}, ${m}`); }
      }
    }
  });
});

test("before the count only counts are read, and nothing is kept; no statement asks which way a firing went", async () => {
  const { spy, asked } = spied(await put(all(jumps(99, 0.9, 0.05), coins(100, 0.9, 0.1))));
  for (const [m, graded] of [["h2", 99], ["h3", 0], ["h4", 0], ["h5", 0], ["h8", 26]] as const) { const e = await look(spy, m); assert.deepEqual([e.look, e.counts.graded, e.gate.open], [null, graded, false], m); assert.match(e.gate.why, /^counts only until/, m); }
  assert.ok(asked.length > 0);
  for (const q of asked) {
    assert.doesNotMatch(q, /select (key, )?value from kv where key like/, "the rows are not fetched");
    assert.ok(!joinsSettlement(withoutCounts(q)), q);
    const bare = q.replace(/jsonb_typeof\(x->'(ex|hit|ret935)'\) = '(boolean|number)'/g, "").replace(/jsonb_exists\(kv\.value->'grades'->d\.key, c\.key\)/g, "");
    assert.doesNotMatch(bare, /'(ex|hit|ret935|ret|flush|grades)'/, bare);
  }
  // Whether a result is there may be asked; what it was may not.
  for (const bad of ["select x->'hit' from kv", "where x->'hit' = 'true'::jsonb", "where (x->>'hit')::boolean"]) assert.ok(joinsSettlement(withoutCounts(bad)), bad);
});

test("h2: a hundred firings decide it; twice the base passes, less does not, and later days are never read", async () => {
  const s = jumps(130, 0.6, 0.1), e = await look(await put(s), "h2");
  assert.deepEqual([word(e), e.look!.cell.rows, e.look!.cell.dueDays], ["passes", 100, 130]);
  const also = e.look!.also as { read: { through: string }; correction: object; catalystDays: number; longFrom0935AfterCosts: { rows: number } };
  assert.deepEqual([also.read.through, Object.keys(also.correction), also.catalystDays, also.longFrom0935AfterCosts.rows], [s.days[99]!.day, ["h2"], 100, 100]);
  assert.equal(word(await look(await put(jumps(130, 0.42, 0.28)), "h2")), "does not pass", "above the base, yet not twice it");
  assert.equal(word(await look(await put(jumps(29, 0.9, 0.05)), "h2", LATE)), "too few to tell");
  // One half alone is not both halves.
  const first = jumps(100, 1, 0.1), flat = { ...first, days: first.days.map((d, i) => (i < 50 ? d : { ...d, rows: d.rows.map((x, k) => (k === 0 ? { ...x, ex: false } : x)) })) };
  assert.equal(word(await look(await put(flat), "h2")), "does not pass");
});

test("h3, h5 and h8 by their own rules; h4 was never collected and says so", async () => {
  assert.equal(word(await look(await put(calls(70, 0.7, 0.2)), "h3")), "passes");
  assert.equal(word(await look(await put(calls(70, 0.5, 0.45)), "h3")), "does not pass");
  const g = await look(await put(gaps(70, 0.02)), "h5"), a = g.look!.also as { gapUpsWithoutACost: number; high: { rows: number } };
  assert.deepEqual([word(g), a.gapUpsWithoutACost, a.high.rows], ["passes", 60, 60]);
  assert.equal(word(await look(await put(gaps(70, -0.02)), "h5")), "does not pass", "a fall is not a pass, however sure");
  assert.equal((await look(await put(gaps(70, 0.02, 0)), "h5")).look, null, "both groups need the count");
  assert.equal(word(await look(await put(coins(160, 0.8, 0.2)), "h8")), "passes");
  const none = await look(await put(jumps(3, 1, 0)), "h4", "2027-12-31"); assert.ok(none.look, none.gate.why); const why = none.look!.also as { chainsWithOpenInterest: number; chainsWithout: number };
  assert.deepEqual([word(none), why.chainsWithOpenInterest, why.chainsWithout], ["too few to tell", 0, 3]);
});

test("one correction: those decided by then count, an empty one as one, and an earlier verdict stands when a later one joins", async () => {
  const s = all(jumps(130, 0.6, 0.1, 2), coins(160, 0.45, 0.2)), sql = await put(s);
  const h2 = await look(sql, "h2"), before = JSON.stringify(h2.look);
  const h8 = (await look(sql, "h8")).look!, c = (h8.also as { correction: Record<string, { p: number; bh: number }> }).correction;
  assert.deepEqual(Object.keys(c), ["h2", "h8"]);
  const e = await look(sql, "h2", LATE);
  assert.equal(JSON.stringify(e.look), before, "what was kept is not read again");
  // The p kept at the first look is the one a later correction counts.
  const reads = X.explosiveRead(s, LATE), f = X.familyOf("h4", reads, { h2: 0.04 })!;
  assert.deepEqual([f.members.h2!.p, f.members.h4!.p, f.members.h3!.p], [0.04, 1, 1]);
  assert.ok(Math.abs(X.familyOf("h2", reads, { h8: 0 })!.members.h2!.p - reads.h2.p!) < 1e-15);
});

test("a mistake planted in the second program keeps nothing", async () => {
  const sql = await put(jumps(110, 0.6, 0.1));
  for (const second of [{ read: (s: Store, t: string) => X.explosiveAgain({ ...s, days: s.days.slice(1) }, t) }, { family: () => null }] as Second[]) { const e = await look(sql, "h2", NOW, second); assert.match(e.gate.why, /the two programs do not agree/); assert.equal(e.look, null); }
  assert.ok((await look(sql, "h2", NOW, {}, true)).look === null, "dry writes nothing");
});
