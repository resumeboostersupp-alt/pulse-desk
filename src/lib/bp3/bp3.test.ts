// bp3 (beat the price, round 3 of 30, 2026-12-26): props-book-v1 (register 2026-12-26-bp3-props-book-forward) and
// props-count-v1 (2026-12-26-bp3-props-count-forward). An in-memory Postgres; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import type { Line } from "../nfl-model.ts";
import { PROP_INFO, propChance, recalibrate } from "../props.ts";
import { GATE_PARAMS } from "../models7/params.ts";
import { buildIndex, modelChance } from "../models7/props-model.ts";
import { bp3Params } from "./params.ts";
import { bookChallenger, bookFields, impliedFor, matchPid, playerPrefix, solveRatio, type BookGame, type StoredBook, type StoredGameLine } from "./props-book.ts";
import { countChallenger, countFields, type CountSeason } from "./props-count.ts";
import { bp3Check, readBookInputs } from "./inputs.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const CAL = { a: -0.193, b: 0.836 };
const WRITE = Date.parse("2026-12-20T00:08:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const H = 3600_000;

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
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

const ln = (pid: string, name: string, team: string, ra: number, ry: number, tgt = 0, rec = 0, recy = 0): Line => ({ pid, name, team, ra, ry, rtd: 0, tgt, rec, recy, rectd: 0 });
/** Team AAA (home) against BBB, weeks 1-6. RB r1 runs 50-100 yards; WR w1 catches 3-7 of 6-9 targets; WR w2 has 2 games. */
function seasonOf(reserve: CountSeason["reserve"] = {}): CountSeason {
  const ry = [50, 70, 60, 90, 80, 100];
  const recs = [3, 5, 4, 7, 6, 5];
  const games = [1, 2, 3, 4, 5, 6].map((week, i) => ({
    id: `g${week}`,
    week,
    home: "AAA",
    away: "BBB",
    lines: [
      ln("r1", "Run One", "AAA", 18, ry[i], 2, 1, 8),
      ln("w1", "Wide One", "AAA", 0, 0, 6 + (i % 4), recs[i], recs[i] * 11),
      ln("t1", "Tight One", "AAA", 0, 0, 4, 3, 30),
      ...(week >= 5 ? [ln("w2", "Wide Two", "AAA", 0, 0, 5, 3, 35)] : []),
      ln("b1", "Other Back", "BBB", 12, 50, 3, 2, 15),
    ],
  }));
  return { pos: { r1: "RB", w1: "WR", w2: "WR", t1: "TE", b1: "RB" }, reserve, games };
}
const RY = [50, 70, 60, 90, 80, 100];
const oursAt = (h: number[], t: number, stat: "rush" | "recyds" | "rec") => recalibrate(propChance(h, t, PROP_INFO[stat].cv)!, CAL);
const RT = "KXNFLRSHYDS-26DEC20BBBAAA-AAAR1-75";
const game = (rows: BookGame["rows"]): BookGame[] => [{ key: "2026-12-20|BBBAAA", label: "BBB at AAA", rows }];
const rushRow = (threshold = 75, ticker = RT) => ({ player: "Run One", team: "AAA", stat: "rush" as const, threshold, ours: oursAt(RY, threshold, "rush"), ticker });
const pairAt = (book: number, threshold = 75, hoursBefore = 3, ticker = RT): StoredBook => ({ ticker, threshold, book, bookAt: iso(WRITE - hoursBefore * H) });
const lineAt = (home: number | null, away: number | null, hoursBefore = 2): StoredGameLine => ({ game: "BBB at AAA", madeAt: iso(WRITE - hoursBefore * H), homeImplied: home, awayImplied: away });

// ---- props-book-v1 ----

test("book source: on the pair's own rung oursBook is the sportsbook's chance, to within the counted term's one step; s = 1 when the book says what ours says", () => {
  // propChance's counted term moves in steps as the scaled games cross the rung, so f(s) can jump past pb: the
  // registered bisection then lands on the jump (bp3 audit, 'not verified'). Between steps it lands on pb.
  for (const pb of [0.3, 0.45, 0.6]) {
    const m = bookChallenger(game([rushRow()]), seasonOf(), CAL, [pairAt(pb)], [], WRITE);
    const x = m.get(RT)!;
    assert.equal(x.bookSrc, "book");
    const s = (x as { bookRatio: number }).bookRatio;
    const below = recalibrate(propChance(RY.map((v) => v * (s - 1e-4)), 75, PROP_INFO.rush.cv)!, CAL);
    const above = recalibrate(propChance(RY.map((v) => v * (s + 1e-4)), 75, PROP_INFO.rush.cv)!, CAL);
    assert.ok(below <= pb + 2e-4 && above >= pb - 2e-4, `pb ${pb}: s ${s} does not bracket it (${below}, ${above})`);
    assert.ok(Math.abs((x.oursBook as number) - pb) < 0.07, `pb ${pb}: got ${x.oursBook}`);
    assert.equal((x as { bookChance: number }).bookChance, pb);
    assert.equal((x as { bookRung: number }).bookRung, 75);
  }
  const same = bookChallenger(game([rushRow()]), seasonOf(), CAL, [pairAt(oursAt(RY, 75, "rush"))], [], WRITE).get(RT)!;
  assert.ok(Math.abs((same as { bookRatio: number }).bookRatio - 1) < 1e-3);
  assert.ok(Math.abs((same.oursBook as number) - oursAt(RY, 75, "rush")) < 2e-4);
});

test("props-book-v2: the anchor is exact on the pair's own rung (also when the ratio is held); the game source equals v1", () => {
  for (const pb of [0.3, 0.45, 0.6, 0.99]) {
    const x = bookChallenger(game([rushRow()]), seasonOf(), CAL, [pairAt(pb)], [], WRITE).get(RT)!;
    assert.ok(Math.abs((x.oursBook2 as number) - Math.min(0.99, pb)) < 2e-6, `pb ${pb}: v2 got ${x.oursBook2}`);
  }
  // Integer catches cross a rung together: v1 can miss by a whole step there, v2 cannot.
  const recs = [4, 4, 4, 4, 6, 6];
  const ss = seasonOf();
  ss.games.forEach((g, i) => { const w = g.lines.find((l) => l.pid === "w1")!; w.rec = recs[i]; });
  const tk = "KXNFLREC-26DEC20BBBAAA-AAAW1-5";
  const row = { player: "Wide One", team: "AAA", stat: "rec" as const, threshold: 5, ours: oursAt(recs, 5, "rec"), ticker: tk };
  const y = bookChallenger(game([row]), ss, CAL, [{ ticker: tk, threshold: 5, book: 0.5, bookAt: iso(WRITE - H) }], [], WRITE).get(tk)!;
  assert.ok(Math.abs((y.oursBook2 as number) - 0.5) < 2e-6);
  const g = bookChallenger(game([rushRow()]), seasonOf(), CAL, [], [lineAt(30, 17)], WRITE).get(RT)!;
  assert.equal(g.oursBook2, g.oursBook);
});

test("book source carries to the player's other rungs: a higher book chance moves another rung up, in order", () => {
  const other = "KXNFLRSHYDS-26DEC20BBBAAA-AAAR1-90";
  const at = (pb: number) => bookChallenger(game([rushRow(90, other)]), seasonOf(), CAL, [pairAt(pb, 75)], [], WRITE).get(other)!.oursBook as number;
  const lo = at(0.35);
  const mid = at(0.5);
  const hi = at(0.65);
  assert.ok(lo < mid && mid < hi, `${lo} ${mid} ${hi}`);
  assert.ok(hi < 0.65, "90 yards is harder than 75: under the book's chance at 75");
});

test("book source: nothing stamped after the write, nothing older than 48 hours, and an unreachable chance holds the ratio", () => {
  const later: StoredBook = { ...pairAt(0.6), bookAt: iso(WRITE + 60_000) };
  const stale = pairAt(0.6, 75, bp3Params.book.maxBookAgeHours + 1);
  for (const b of [later, stale]) {
    const x = bookChallenger(game([rushRow()]), seasonOf(), CAL, [b], [], WRITE).get(RT)!;
    assert.equal(x.oursBook, null);
    assert.match(x.bookWhy, /no sportsbook line or game line stored/);
  }
  const held = bookChallenger(game([rushRow()]), seasonOf(), CAL, [pairAt(0.99)], [], WRITE).get(RT)!;
  assert.match(held.bookWhy, /ratio held/);
  assert.equal((held as { bookRatio: number }).bookRatio, bp3Params.book.maxRatio);
  // The newest of two pairs is the one used.
  const two = bookChallenger(game([rushRow()]), seasonOf(), CAL, [pairAt(0.4, 75, 5), pairAt(0.55, 75, 1)], [], WRITE).get(RT)!;
  assert.equal((two as { bookChance: number }).bookChance, 0.55);
});

test("game source: the row team's implied points with gate-v1's elasticity; league points give exactly ours; a later row is not used", () => {
  const league = bp3Params.book.leagueImplied;
  const flat = bookChallenger(game([rushRow()]), seasonOf(), CAL, [], [lineAt(league, 20)], WRITE).get(RT)!;
  assert.equal(flat.bookSrc, "game");
  assert.ok(Math.abs((flat.oursBook as number) - oursAt(RY, 75, "rush")) < 1e-6);
  const hot = bookChallenger(game([rushRow()]), seasonOf(), CAL, [], [lineAt(30, 17)], WRITE).get(RT)!;
  assert.ok((hot.oursBook as number) > oursAt(RY, 75, "rush"));
  assert.equal((hot as { bookImplied: number }).bookImplied, 30);
  assert.ok(Math.abs((hot as { bookRatio: number }).bookRatio - Math.pow(30 / league, bp3Params.book.gamma.carries)) < 1e-6);
  const future = bookChallenger(game([rushRow()]), seasonOf(), CAL, [], [lineAt(30, 17, -1)], WRITE).get(RT)!;
  assert.equal(future.oursBook, null);
  assert.equal(impliedFor([lineAt(30, 17)], "BBB at AAA", "BBB", WRITE), 17);
  assert.equal(impliedFor([lineAt(30, 17)], "BBB at AAA", "CCC", WRITE), null);
});

test("book silences: no own chance, an unmatched player, too few games; the fields always name the version", () => {
  const rows = [{ ...rushRow(), ours: null }, { ...rushRow(), player: "Nobody Here", ticker: "KXNFLRSHYDS-26DEC20BBBAAA-AAAN-75" }];
  const m = bookChallenger(game(rows), seasonOf(), CAL, [], [lineAt(25, 20)], WRITE);
  assert.match(m.get(RT)!.bookWhy, /no own chance/);
  assert.match(m.get("KXNFLRSHYDS-26DEC20BBBAAA-AAAN-75")!.bookWhy, /not matched/);
  const short = seasonOf();
  short.games = short.games.slice(0, 2);
  assert.match(bookChallenger(game([rushRow()]), short, CAL, [], [lineAt(25, 20)], WRITE).get(RT)!.bookWhy, /fewer than 3/);
  assert.deepEqual(bookFields(new Map(), "x"), { oursBook: null, oursBook2: null, bookSrc: null, bookWhy: "not on the book read", bookV: "props-book-v1", book2V: "props-book-v2" });
  assert.equal(playerPrefix(RT), "KXNFLRSHYDS-26DEC20BBBAAA-AAAR1");
  assert.equal(matchPid(seasonOf(), "Run One", "BBBAAA"), "r1");
  assert.equal(solveRatio([1, 1], 75, 0.5, "rush", CAL), null);
});

test("price-free: the book reader selects only the book's own fields, never the pair's Kalshi bid, ask, mid or quoted", () => {
  const reader = code("./inputs.server.ts");
  const pairSelect = reader.slice(reader.indexOf("const bookRows"), reader.indexOf("const books"));
  assert.match(pairSelect, /'props-book'/);
  for (const banned of ["crowd", "'bid'", "'ask'", "quoted", "hit", "outcome", "graded_at", "select detail,"]) assert.ok(!pairSelect.includes(banned), `the pair reader names ${banned}`);
  for (const file of ["./props-book.ts", "./props-count.ts"]) for (const banned of [/\bquoted\b/, /\.crowd\b/, /\bbid\b/, /\bask\b/]) assert.doesNotMatch(code(file), banned, `${file}`);
  // The counts route reads no outcome.
  const check = reader.slice(reader.indexOf("export async function bp3Check"));
  for (const banned of ["hit", "outcome", "graded_at"]) assert.ok(!check.includes(banned), `bp3Check names ${banned}`);
});

test("the game term's copies equal gate-v1's frozen figures", () => {
  assert.equal(bp3Params.book.leagueImplied, GATE_PARAMS.leagueImplied);
  assert.equal(bp3Params.book.gamma.carries, GATE_PARAMS.gamma.carries);
  assert.equal(bp3Params.book.gamma.targets, GATE_PARAMS.gamma.targets);
});

// ---- props-count-v1 ----

const recRow = (player = "Wide One", threshold = 5) => ({ player, team: "AAA", stat: "rec" as const, threshold, ours: 0.5, ticker: `KXNFLREC-26DEC20BBBAAA-AAA${player.replace(/\W/g, "")}-${threshold}` });

test("count: receptions rows get gate-v1's own chance (no recalibration, no price); other stats get no entry", () => {
  const season = seasonOf();
  const rows = [recRow(), { ...rushRow(), stat: "rush" as const }];
  const m = countChallenger(game(rows), season, [], null, [lineAt(26, 20)], WRITE);
  assert.equal(m.size, 1);
  const x = m.get(recRow().ticker)!;
  const ix = buildIndex(season.games as never, 7, "rec");
  const direct = modelChance(ix, GATE_PARAMS, { pid: "w1", team: "AAA", pos: "WR", stat: "rec", threshold: 5, implied: 26, outPids: new Set(), posOf: (p) => (season.pos[p] as "WR") ?? null });
  assert.ok(direct.chance != null);
  assert.equal(x.oursCount, Math.round(direct.chance! * 1e6) / 1e6);
  assert.equal(x.countWhy, "priced");
  assert.equal((x as { countImplied: number }).countImplied, 26);
  assert.deepEqual(countFields(m, RT, "rush"), {});
  assert.equal(countFields(m, recRow().ticker, "rec").countV, "props-count-v1");
});

test("count: a listed-out teammate hands on share; the player himself listed out, a short record, an RB-less position or a changed gate is silent", () => {
  const season = seasonOf();
  const report = [{ name: "Tight One", team: "AAA", pos: "TE", week: 7, status: "Out" }, { name: "Wide Two", team: "AAA", pos: "WR", week: 7, status: "Out" }];
  const base = countChallenger(game([recRow()]), season, [], null, [], WRITE).get(recRow().ticker)!;
  const withOut = countChallenger(game([recRow()]), season, report, WRITE - H, [], WRITE).get(recRow().ticker)!;
  assert.ok((withOut.oursCount as number) >= (base.oursCount as number), "a same-position teammate out never lowers his chance");
  const self = countChallenger(game([recRow()]), season, [{ name: "Wide One", team: "AAA", pos: "WR", week: 7, status: "Doubtful" }], WRITE - H, [], WRITE).get(recRow().ticker)!;
  assert.equal(self.oursCount, null);
  assert.match(self.countWhy, /own listing/);
  const reserved = countChallenger(game([recRow()]), seasonOf({ w1: { team: "AAA", name: "Wide One" } }), [], null, [], WRITE).get(recRow().ticker)!;
  assert.equal(reserved.oursCount, null);
  const short = countChallenger(game([recRow("Wide Two", 3)]), season, [], null, [], WRITE).get(recRow("Wide Two", 3).ticker)!;
  assert.equal(short.oursCount, null);
  assert.match(short.countWhy, /fewer than 3 games/);
  const changed = countChallenger(game([recRow()]), season, [], null, [], WRITE, { hash: "other" }).get(recRow().ticker)!;
  assert.equal(changed.countWhy, "gate figures changed");
  const qbSeason = seasonOf();
  qbSeason.pos.w1 = "QB";
  assert.match(countChallenger(game([recRow()]), qbSeason, [], null, [], WRITE).get(recRow().ticker)!.countWhy, /not priced/);
  // An injury report is not used when none was stored at or before the write.
  const noReport = countChallenger(game([recRow()]), season, [{ name: "Wide One", team: "AAA", pos: "WR", week: 7, status: "Out" }], null, [], WRITE).get(recRow().ticker)!;
  assert.equal(noReport.oursCount, base.oursCount);
});

// ---- the store reader and the counts route ----

test("readBookInputs: book fields only, inside the 48 hours before the write; game lines written before it", async () => {
  const sql = await memoryDb();
  const ins = (kind: string, subject: string, slot: string, made: number, detail: object, quoted: number | null = null) =>
    sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values (${kind}, ${subject}, ${slot}, ${iso(made)}::timestamptz, ${iso(WRITE + 30 * H)}::timestamptz, ${quoted}, ${JSON.stringify(detail)}::jsonb)`;
  await ins("props-book", "g|rush|run one", "s1", WRITE - 3 * H, { ticker: RT, threshold: 75, book: 0.55, bookAt: iso(WRITE - 3 * H), crowd: 0.48, bid: 0.47, ask: 0.49 }, 0.48);
  await ins("props-book", "g|rush|run one", "s0", WRITE - 60 * H, { ticker: RT, threshold: 75, book: 0.4, bookAt: iso(WRITE - 60 * H) }, 0.4);
  await ins("props-book", "g|rush|run one", "s2", WRITE + H, { ticker: RT, threshold: 75, book: 0.7, bookAt: iso(WRITE + H) }, 0.7);
  await ins("game", "401", "line", WRITE - 2 * H, { game: "BBB at AAA", homeImplied: 25.5, awayImplied: 20 });
  const { books, gameLines } = await readBookInputs(sql, WRITE);
  assert.deepEqual(books, [{ ticker: RT, threshold: 75, book: 0.55, bookAt: iso(WRITE - 3 * H) }]);
  assert.deepEqual(gameLines, [{ game: "BBB at AAA", madeAt: iso(WRITE - 2 * H), homeImplied: 25.5, awayImplied: 20 }]);
  for (const b of books) assert.deepEqual(Object.keys(b).sort(), ["book", "bookAt", "threshold", "ticker"]);
});

test("bp3Check counts rows by day, source and silent reason and reads no outcome", async () => {
  const sql = await memoryDb();
  const m = bookChallenger(game([rushRow(), { ...rushRow(), ours: null, ticker: "KXNFLRSHYDS-26DEC20BBBAAA-AAAR1-60" }]), seasonOf(), CAL, [pairAt(0.5)], [], WRITE);
  const c = countChallenger(game([recRow()]), seasonOf(), [], null, [], WRITE);
  const rows = [[RT, { ...bookFields(m, RT) }], ["KXNFLRSHYDS-26DEC20BBBAAA-AAAR1-60", bookFields(m, "KXNFLRSHYDS-26DEC20BBBAAA-AAAR1-60")], [recRow().ticker, { ...bookFields(m, recRow().ticker), ...countFields(c, recRow().ticker, "rec") }]] as const;
  for (const [ticker, fields] of rows) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, hit, graded_at) values ('crowd', ${ticker}, '2026-12-20', ${iso(WRITE + 30 * H)}::timestamptz, 0.5, ${JSON.stringify({ group: "Props", ours: 0.5, ...fields })}::jsonb, true, now())`;
  }
  const out = await bp3Check(sql);
  assert.deepEqual(out.book, [{ day: "2026-12-20", rows: 3, spoke: 1, spoke2: 1, book: 1, game: 0, held: 0 }]);
  assert.equal(out.count[0].spoke, 1);
  assert.ok(out.bookSilent.some((s) => /no own chance/.test(s.why)));
  assert.equal(out.ratio.n, 1);
  assert.doesNotMatch(JSON.stringify(out), /"hit"|outcome/);
});

test("the ledger wiring: each Props crowd row's detail spreads props-book-v1's and props-count-v1's fields, and a failure of either is caught", () => {
  const ledger = code("../ledger.server.ts");
  assert.match(ledger, /\.\.\.bookFields\(book, row\.ticker\)/);
  assert.match(ledger, /\.\.\.countFields\(count, row\.ticker, row\.stat\)/);
  const block = ledger.slice(ledger.indexOf("bp3/inputs.server"), ledger.indexOf("bookFields(book, row.ticker)"));
  assert.match(block, /catch/);
});
