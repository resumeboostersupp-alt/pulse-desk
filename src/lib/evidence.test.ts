// "What the evidence says" (insights round, 2026-12-12): the six family rules, the count, the page wording, the
// forward record's write-once and grading, the strip's size chip and the earnings-week note.
//
//   node --experimental-strip-types --test src/lib/evidence.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONFLUENCE_ID, CONFLUENCE_KIND, CONTEXT_LABEL, CONTEXT_LINE, EVIDENCE_RULE, FAMILIES, FAMILY_IDS, catalystFamily, confluenceOf, gradeDay, growthFamily, growthWords, headline, insidersFamily, isActive, judgeConfluence, newsFamily, ownSigma, packLeans, positioningFamily, priceFamily, tallyOf, unpackLeans, whatWouldChange, type DayOutcome, type Lean } from "./evidence.ts";
import { earningsAhead, evidenceCounts, evidenceFor, gradeConfluence, readTally, runConfluence, sessionsAfter, writeConfluenceDay } from "./evidence.server.ts";
import { verdictWords } from "./revgrowth-card.ts";
import { LEDGER, verdictFor, type RegisterEntry } from "./test-ledger.ts";
import { neweyWestT, normCdf } from "./harness.ts";
import { nextSession, previousSession } from "./nyse-calendar.ts";
import { SIGNALS_REGISTRY, SIZE_PASS_CHIP, signalVerdict } from "./signals/registry.ts";
import { edgeLedger } from "./edge-ledger-results.ts";
import { EARNINGS_NOTE_DAYS, cardLines, earningsWeekNote } from "./market-card.ts";
import { catalystRangeResults } from "./catalyst-range-results.ts";
import { stockRanges } from "./stock-ranges-results.ts";
import { STEP_PLAN } from "./jobs/lanes.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: RegisterEntry[] }).entries;
const D = "2026-12-11";

// ------------------------------------------------------------------ the rules

test("price family: the scan's flags decide; both sides is mixed; no row is unread", () => {
  const base = { day: D, surge: false, plunge: false, high63: false, low63: false, ret1: 0.01, ret20: -0.02 };
  assert.equal(priceFamily(base).lean, "quiet");
  assert.equal(priceFamily({ ...base, surge: true }).lean, "up");
  assert.equal(priceFamily({ ...base, high63: true }).lean, "up");
  assert.equal(priceFamily({ ...base, plunge: true }).lean, "down");
  assert.equal(priceFamily({ ...base, low63: true }).lean, "down");
  assert.equal(priceFamily({ ...base, plunge: true, high63: true }).lean, "mixed");
  assert.equal(priceFamily(null).lean, "unread");
  assert.match(priceFamily({ ...base, surge: true }).text, /^An unusually large one-day rise at the last close \(\+1\.0% on the day, −2\.0% over 20 sessions\)\.$/);
});

test("growth family: the card's own registered words, an old or unusable estimate is unread", () => {
  for (const e of [
    { growthNow: 0.2, pGrow: 0.9, pPace: 0.7 }, { growthNow: 0.2, pGrow: 0.9, pPace: 0.3 }, { growthNow: 0.2, pGrow: 0.9, pPace: null }, { growthNow: 0.2, pGrow: 0.6, pPace: null },
    { growthNow: 0.2, pGrow: 0.4, pPace: null }, { growthNow: -0.1, pGrow: 0.6, pPace: null }, { growthNow: -0.1, pGrow: 0.2, pPace: null }, { growthNow: null, pGrow: 0.2, pPace: null },
  ]) assert.equal(growthWords(e), verdictWords(e), "the words are the growth card's own");
  const g = (o: object) => growthFamily({ slot: "2026Q3", madeAt: "2026-12-01T00:00:00Z", cls: "ok", growthNow: 0.2, pGrow: 0.9, pPace: 0.7, ...o }, D);
  assert.equal(g({}).lean, "up");
  assert.equal(g({ pPace: 0.3 }).lean, "down", "growing but slowing sharply is a warning");
  assert.equal(g({ pGrow: 0.6 }).lean, "quiet");
  assert.equal(g({ pGrow: 0.3 }).lean, "down");
  assert.equal(g({ cls: "tiny-base" }).lean, "unread");
  assert.equal(g({ madeAt: "2026-06-01T00:00:00Z" }).lean, "unread");
  assert.equal(growthFamily(null, D).lean, "unread");
  assert.match(g({}).text, /not the share price/);
});

test("positioning family: option fifths decide direction; the squeeze watch alone says size only", () => {
  const sq = { day: D, watch: true, score: 7.2 };
  assert.equal(positioningFamily({ options: { day: D, fifth: "top", share: 0.9 }, optionsDay: D, squeeze: null }).lean, "up");
  assert.equal(positioningFamily({ options: { day: D, fifth: "bottom", share: 0.2 }, optionsDay: D, squeeze: sq }).lean, "down");
  assert.equal(positioningFamily({ options: { day: D, fifth: null, share: 0.5 }, optionsDay: D, squeeze: sq }).lean, "either");
  assert.equal(positioningFamily({ options: null, optionsDay: D, squeeze: { ...sq, watch: false } }).lean, "quiet");
  assert.equal(positioningFamily({ options: null, optionsDay: null, squeeze: null }).lean, "unread");
});

test("insiders family: buys up, sells down, both mixed; an unread Form 4 is said, not counted as quiet agreement", () => {
  const f = (buys: number, sells: number, bought = 0, sold = 0, form4 = true) => insidersFamily({ congress: { buys, sells, newest: D }, form4: form4 ? { bought, sold, readAt: `${D}T00:00:00Z` } : null });
  assert.equal(f(1, 0).lean, "up");
  assert.equal(f(0, 2).lean, "down");
  assert.equal(f(1, 0, 0, 1).lean, "mixed");
  assert.equal(f(0, 0).lean, "quiet");
  assert.match(f(0, 0, 0, 0, false).text, /Form 4 filings not read/);
  assert.equal(insidersFamily({ congress: null, form4: null }).lean, "unread");
});

test("news family: a fresh tone decides; a spike alone says size only; an old read does not count", () => {
  const tone = (label: "leaning good" | "mixed" | "leaning bad" | "–", readAt = `${D}T12:00:00Z`) => ({ label, count: 5, readAt });
  const spike = { z: 4.2, n24: 9, at: `${D}T21:00:00Z` };
  assert.equal(newsFamily({ tone: tone("leaning good"), spike: null, coverageRead: true }, D).lean, "up");
  assert.equal(newsFamily({ tone: tone("leaning bad"), spike, coverageRead: true }, D).lean, "down");
  assert.equal(newsFamily({ tone: tone("mixed"), spike: null, coverageRead: true }, D).lean, "mixed");
  assert.equal(newsFamily({ tone: tone("–"), spike, coverageRead: true }, D).lean, "either");
  assert.equal(newsFamily({ tone: tone("leaning good", "2026-12-01T00:00:00Z"), spike: null, coverageRead: true }, D).lean, "quiet");
  assert.equal(newsFamily({ tone: null, spike: null, coverageRead: true }, D).lean, "unread");
  assert.equal(newsFamily({ tone: null, spike, coverageRead: true }, D).lean, "either");
});

test("catalyst family: an earnings date inside the next 10 sessions is active, either way", () => {
  const windowEnd = sessionsAfter(D, EVIDENCE_RULE.horizon);
  const c = (date: string | null, read = true) => catalystFamily({ earnings: date ? { date, confirmed: false } : null, read, at: `${D}T00:00:00Z`, windowEnd }, D);
  assert.equal(c(nextSession(D)).lean, "either");
  assert.equal(c(windowEnd).lean, "either");
  assert.equal(c(nextSession(windowEnd)).lean, "quiet");
  assert.equal(c(D).lean, "quiet", "a report dated the record's own day is not ahead");
  assert.equal(c(null).lean, "quiet");
  assert.equal(c(null, false).lean, "unread");
  assert.match(c(nextSession(D)).text, /not confirmed by the company/);
});

test("the count: active, agreeing and the registered groups", () => {
  const c = confluenceOf(["up", "up", "either", "quiet", "unread", "mixed"]);
  assert.deepEqual([c.read, c.active, c.up, c.down, c.either, c.mixed, c.agree, c.big, c.quiet], [5, 4, 2, 0, 1, 1, "up", true, false]);
  assert.equal(confluenceOf(["up", "up", "down", "quiet", "quiet", "quiet"]).agree, null, "one family against is not agreement");
  assert.equal(confluenceOf(["down", "down", "quiet", "quiet", "quiet", "quiet"]).agree, "down");
  assert.equal(confluenceOf(["up", "quiet", "quiet", "quiet", "quiet", "quiet"]).agree, null);
  assert.ok(confluenceOf(["up", "quiet", "quiet", "quiet", "quiet", "quiet"]).quiet);
  assert.ok(!confluenceOf(["up", "down", "quiet", "quiet", "quiet", "quiet"]).quiet && !confluenceOf(["up", "down", "quiet", "quiet", "quiet", "quiet"]).big);
  assert.ok(!isActive("quiet") && !isActive("unread") && isActive("mixed"));
  const leans: Lean[] = ["up", "down", "either", "mixed", "quiet", "unread"];
  assert.equal(packLeans(leans), "udemq-");
  assert.deepEqual(unpackLeans("udemq-"), leans);
});

test("wording: the headline counts and never claims; what would change names the active families", () => {
  assert.equal(headline(confluenceOf(["up", "up", "either", "quiet", "unread", "mixed"])), "4 of 6 independent families of evidence are active: 2 point up, 0 down, 1 says only that a larger move is likelier, 1 mixed. 1 has nothing stored and says nothing.");
  assert.equal(headline(confluenceOf(["quiet", "quiet", "quiet", "quiet", "quiet", "quiet"])), "0 of 6 independent families of evidence are active: none points a direction.");
  assert.match(headline(confluenceOf(FAMILY_IDS.map(() => "unread" as const))), /^No family of evidence has a stored reading/);
  for (const text of [CONTEXT_LABEL, CONTEXT_LINE, ...FAMILY_IDS.map((f) => FAMILIES[f].record)]) assert.doesNotMatch(text, /\b(buy now|strong buy|will rise|will fall|guarantee)/i);
  assert.match(CONTEXT_LINE, /not been shown to predict anything/);
  const readings = [priceFamily({ day: D, surge: true, plunge: false, high63: false, low63: false, ret1: 0.1, ret20: 0.2 }), growthFamily(null, D), positioningFamily({ options: { day: D, fifth: "bottom", share: 0.1 }, optionsDay: D, squeeze: null })];
  const w = whatWouldChange(readings);
  assert.match(w[0], /disagree on direction/);
  assert.ok(w.some((x) => x.startsWith("Price and volume: ")) && w.some((x) => x.startsWith("Not read yet: revenue growth")));
});

test("each family's badge test is in the register and mapped, and its record line matches that test's verdict", async () => {
  const want: Record<string, RegExp> = { "did not pass": /did not pass|lost to|no .* beat/i, "passed in part": /passed in part/i, passed: /passed/i, running: /untested|still filling/i, "not yet run": /not been run|untested/i };
  for (const f of FAMILY_IDS) {
    for (const id of FAMILIES[f].registerIds) {
      assert.ok(register.some((e) => e.id === id), `${id} is in the register`);
      assert.ok(LEDGER[id], `${id} is mapped`);
    }
    const v = (await verdictFor(FAMILIES[f].registerIds[0], register)).verdict;
    assert.ok(want[v], `${f}: a verdict the record line can be checked against (${v})`);
    assert.match(FAMILIES[f].record, want[v], `${f}: the record line says what its first test's verdict is (${v})`);
  }
  // Figures quoted in the catalyst record are the results file's own.
  assert.match(FAMILIES.catalyst.record, new RegExp(`held ${(catalystRangeResults.coverage.event.cov80 * 100).toFixed(1)}% of the time against ${(catalystRangeResults.coverage.clean.cov80 * 100).toFixed(1)}%`));
});

test("the confluence entry: registered with its rule's constants, mapped, and reads running", async () => {
  const e = register.find((x) => x.id === CONFLUENCE_ID);
  assert.ok(e, "the entry is in the register");
  assert.equal(e.registered, "2026-12-12");
  const all = `${e.data} ${e.procedure} ${e.test} ${e.passRule} ${e.costs}`;
  const R = EVIDENCE_RULE;
  for (const piece of [`kind '${CONFLUENCE_KIND}'`, R.version, `${R.activeMin} or more active`, `at most ${R.quietMax}`, `the close ${R.horizon} sessions after the entry`, `at least ${R.sigmaMin} daily log returns in the ${R.sigmaSessions} sessions`, `minus ${R.cost}`, `${R.lag} lags`, `t >= ${R.passT.toFixed(1)}`, `${R.judgeAt} counted sessions`, `${R.endDay} with at least ${R.minSessions}`, `filed in the ${R.congressDays} days`, `at most ${R.form4FreshDays} days old`, `the ${R.form4Days} days to D`, `at most ${R.newsFreshDays} days old`, `at most ${R.growthFreshDays} days old`, `within ${R.horizon} sessions`, `factor of ${R.splitFactor}`, `at least ${R.minGroup} and at least ${R.minQuiet}`])
    assert.ok(all.includes(piece), `the entry states: ${piece}`);
  assert.equal((await verdictFor(CONFLUENCE_ID, register)).verdict, "running");
  assert.equal(register[register.length - 1].id === CONFLUENCE_ID || register.findIndex((x) => x.id === CONFLUENCE_ID) > 249, true, "appended, not inserted");
  assert.ok(STEP_PLAN["confluence record"] && STEP_PLAN["confluence record"].hosts.length === 0, "the step asks no outside host");
});

// ------------------------------------------------------------------ grading

test("own swing: needs 40 returns, and a split-sized jump gives none", () => {
  const flat = Array.from({ length: 61 }, (_, i) => 100 * (1 + 0.01 * (i % 2)));
  assert.ok(Math.abs(ownSigma(flat)! - 0.01) < 0.001);
  assert.equal(ownSigma(flat.slice(0, 30)), null);
  assert.equal(ownSigma([...flat.slice(0, 60), 300]), null);
});

test("gradeDay and the tally: groups by the registered count; nothing is ready before the judging count", () => {
  const s = (symbol: string, leans: string, ret: number, size: number) => ({ symbol, leans: unpackLeans(leans), ret, size });
  const day = gradeDay(D, "2026-12-29", [s("A", "uueqqq", 0.1, 2), s("B", "uuqqqq", 0.04, 1), s("C", "ddqqqq", -0.06, 1.5), s("E", "qqqqqq", 0.0, 0.5), s("F", "uqqqqq", 0.02, 0.7)], 3);
  assert.deepEqual([day.big.n, day.big.mean, day.quiet.n, day.up.n, day.down.n, day.dropped, day.scored], [1, 2, 2, 2, 1, 3, 5]);
  assert.ok(Math.abs(day.quiet.mean! - 0.6) < 1e-12 && Math.abs(day.up.mean! - 0.07) < 1e-12 && Math.abs(day.avgRet! - 0.02) < 1e-12);
  const nw = (xs: readonly number[], lag: number) => { const r = neweyWestT(xs, lag); return { t: r.t, mean: xs.length ? r.mean : null }; };
  const mk = (i: number): DayOutcome => ({ day: `2027-01-${String(i + 1).padStart(2, "0")}`, outDay: "x", scored: 100, dropped: 0, big: { n: 6, mean: 1.2 + (i % 3) * 0.1 }, quiet: { n: 60, mean: 0.8 }, avgRet: 0.01, up: { n: i % 2 ? 6 : 2, mean: 0.03 }, down: { n: 0, mean: null } });
  const t = tallyOf(Array.from({ length: 20 }, (_, i) => mk(i)), 25, nw, "2027-02-01");
  assert.deepEqual([t.graded, t.written, t.size.sessions, t.up.sessions, t.down.sessions, t.status], [20, 25, 20, 10, 0, "filling in"]);
  assert.ok(Math.abs(t.size.mean! - 0.495) < 1e-9 && Math.abs(t.up.mean! - (0.03 - 0.01 - EVIDENCE_RULE.cost)) < 1e-12);
  assert.equal(tallyOf(Array.from({ length: 20 }, (_, i) => mk(i)), 25, nw, "2028-01-01").status, "too few to tell", "past the end day with under the minimum the entry says too few to tell");
  // algo12: at the end day with enough sessions each cell gets its own word; one with under 60 is too few on its own.
  const arm = (t: number, sessions = 120) => ({ sessions, mean: 0.1, t, tFirst: t, tSecond: t }), pOf = (t: number) => 1 - normCdf(t);
  assert.deepEqual(judgeConfluence({ size: arm(4), up: arm(1), down: arm(5, 59) }, pOf), { size: "passed", up: "did not pass", down: "too few to tell" });
  assert.equal(judgeConfluence({ size: { ...arm(4), tSecond: 1.9 }, up: arm(1), down: arm(1) }, pOf).size, "did not pass");
  const few = tallyOf([{ ...mk(0), big: { n: 4, mean: 9 } }], 1, nw, "2027-02-01");
  assert.equal(few.size.sessions, 0, "a session with under 5 active stocks does not count");
});

// ------------------------------------------------------------------ the store: write once, grade once

async function db() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table screen_days (symbol text not null, day date not null, close double precision not null, ret1 double precision not null, ret5 double precision not null, ret20 double precision not null, z double precision, surge boolean not null, plunge boolean not null, high63 boolean not null, low63 boolean not null, primary key (symbol, day));
    create table closes_daily (symbol text not null, day date not null, close double precision not null, volume double precision, adj_factor double precision not null default 1, source text not null default '', read_at timestamptz not null default now(), primary key (symbol, day));
    create table congress_trades (doc_id text not null, n int not null, filing_date date not null, ticker text, tx text not null);`);
  const tag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  };
  const sql = Object.assign(tag, { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows }) as never;
  return { pg, sql };
}

test("the record: written once for the last closed session, graded once when the outcome close is stored, tally kept", async () => {
  const { pg, sql } = await db();
  const symbols = Array.from({ length: 44 }, (_, i) => `S${String(i).padStart(2, "0")}`);
  // Sessions: 70 before D, D, and 11 after (entry D+1, outcome D+11).
  const days: string[] = [D];
  for (let i = 0; i < 70; i++) days.unshift(previousSession(days[0]));
  for (let i = 0; i < 11; i++) days.push(nextSession(days[days.length - 1]));
  const iD = days.indexOf(D);
  const entryDay = days[iD + 1];
  const outDay = days[iD + 11];
  // Closes: a 1% daily zig-zag to D+1; after the entry the first eight stocks move 10%, the rest 1%.
  const upTo = async (last: number) => {
    const rows: string[] = [];
    symbols.forEach((s, k) => {
      for (let i = 0; i <= last; i++) {
        const base = 100 * (1 + 0.01 * (i % 2));
        const after = i > iD + 1 ? 1 + (k < 8 ? 0.1 : 0.01) * ((i - iD - 1) / 10) : 1;
        rows.push(`('${s}', '${days[i]}', ${i > iD + 1 ? 100 * (1 + 0.01 * ((iD + 1) % 2)) * after : base})`);
      }
    });
    await pg.exec(`insert into closes_daily (symbol, day, close) values ${rows.join(",")} on conflict do nothing`);
  };
  await upTo(iD);
  // The scan of D: the first eight stocks surged (price up).
  await pg.exec(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${symbols.map((s, k) => `('${s}', '${D}', 100, 0.01, 0.01, 0.01, 0, ${k < 8}, false, false, false)`).join(",")}`);
  // Positioning: option volume for D, the first eight call-heavy (top fifth of 44 is the top 9; ties share a rank).
  const v: Record<string, [number, number]> = {};
  symbols.forEach((s, k) => (v[s] = k < 8 ? [900, 100] : [400 + k, 600 - k]));
  await pg.query(`insert into estimates (kind, subject, slot, due_at, detail) values ('options-day', 'occ', $1, now(), $2)`, [D, JSON.stringify({ v })]);
  // Insiders: House purchases for the first six; a sale as well for S00 (mixed).
  await pg.exec(`insert into congress_trades (doc_id, n, filing_date, ticker, tx) values ${symbols.slice(0, 6).map((s, k) => `('d${k}', 1, '${D}', '${s}', 'buy')`).join(",")}, ('dx', 1, '${D}', 'S00', 'sell'), ('old', 1, '2026-10-01', 'S20', 'buy')`);
  // Catalyst: S30 reports inside the window; S31 after it.
  await pg.query(`insert into kv (key, value) values ('catalysts-next', $1)`, [JSON.stringify({ at: `${D}T22:00:00Z`, day: D, read: symbols, recs: { S30: { e: [days[iD + 3], "a", 1] }, S31: { e: ["2027-03-01", "-", 0] } } })]);

  // Beside the families: this stock's row of the big-move list and the market reading; never counted.
  await pg.query(`insert into kv (key, value) values ('explosive4-view', $1), ('swing2-today', $2)`, [JSON.stringify({ v: 1, stocks: { day: D, rows: [{ id: "S01", p: 0.234, barDay: D }, { id: "S02", p: 0.1, barDay: D }] } }), JSON.stringify({ day: D, market: { spy200: 0.04, vixLn: Math.log(17) }, asOf: { context: D } })]);

  const evening = Date.parse(`${D}T23:30:00Z`);
  assert.equal(await earningsAhead(sql, "s30").then((e) => e?.date), days[iD + 3]);
  assert.equal(await earningsAhead(sql, "S29"), null);

  // The page's read, before any record.
  const view = await evidenceFor(sql, "S01", evening, async () => register);
  assert.ok(view && view.day === D && view.inUniverse);
  assert.deepEqual(view.families.map((f) => f.lean), ["up", "unread", "up", "up", "unread", "quiet"]);
  assert.equal(view.confluence.agree, "up");
  assert.equal(view.headline, "3 of 6 independent families of evidence are active: 3 point up, 0 down. 2 have nothing stored and say nothing.");
  assert.equal(view.families[0].verdict, "did not pass");
  assert.equal(view.families[2].verdict, "passed in part");
  assert.equal(view.tally, null);
  assert.deepEqual(view.beside.map((b) => [b.label, b.text, b.asOf]), [["Big-move model", "23 in 100 for a 25% move either way within 10 sessions.", D], ["Market backdrop", "SPY above its 200-day average, VIX 17.", D]]);
  assert.equal(view.confluence.active, 3, "what is shown beside is not counted");
  const mixed = await evidenceFor(sql, "S00", evening, async () => register);
  assert.equal(mixed?.families[3].lean, "mixed");
  assert.equal(mixed?.confluence.agree, "up", "a mixed family is neither side");
  assert.equal((await evidenceFor(sql, "S30", evening, async () => register))?.families[5].lean, "either");
  assert.equal((await evidenceFor(sql, "S31", evening, async () => register))?.families[5].lean, "quiet");
  assert.equal(await evidenceFor(sql, "not a symbol!", evening, async () => register), null);
  const counts = await evidenceCounts(sql, ["s01", "S40", "S01"], evening);
  assert.deepEqual(counts.rows.map((r) => [r.symbol, r.active, r.up]), [["S01", 3, 3], ["S40", 0, 0]]);

  // The record.
  const wrote = await writeConfluenceDay(sql, evening);
  assert.match(wrote, new RegExp(`^confluence: ${D} written \\(44 stocks, \\d+ with a family active, 6 with 3 or more families active`));
  assert.match(await writeConfluenceDay(sql, evening + 3600_000), /already written/);
  const rec = (await pg.query<{ detail: { rows: [string, string][]; rest: string; v: string; test: string }; due_at: string; quoted: number }>(`select detail, due_at, quoted from estimates where kind = $1`, [CONFLUENCE_KIND])).rows;
  assert.equal(rec.length, 1);
  assert.equal(rec[0].detail.v, EVIDENCE_RULE.version);
  assert.equal(rec[0].detail.test, CONFLUENCE_ID);
  assert.equal(rec[0].detail.rows.length + rec[0].detail.rest.split(" ").length, 44, "every scanned stock is in the record");
  assert.deepEqual(rec[0].detail.rows.find((r) => r[0] === "S01"), ["S01", "u-uu-q"]);
  assert.equal(new Date(rec[0].due_at).toISOString().slice(0, 10), outDay);

  // Not due, then due without closes: nothing graded, nothing invented.
  assert.match(await gradeConfluence(sql, evening), /^confluence graded 0; 0 of 1 written sessions graded/);
  const afterOut = Date.parse(`${outDay}T23:00:00Z`);
  assert.match(await gradeConfluence(sql, afterOut), /graded 0, 1 waiting for closes/);
  await upTo(days.length - 1);
  assert.match(await gradeConfluence(sql, afterOut), /^confluence graded 1; 1 of 1 written sessions graded; counted so far: size 1, agree-up 1, agree-down 0/);
  const out = (await pg.query<{ outcome: DayOutcome }>(`select outcome from estimates where kind = $1`, [CONFLUENCE_KIND])).rows[0].outcome;
  assert.deepEqual([out.day, out.outDay, out.scored, out.dropped, out.big.n, out.up.n], [D, outDay, 44, 0, 6, 8]);
  assert.ok(out.big.mean! > out.quiet.mean!, "the stocks that moved 10% score a larger size than those that moved 1%");
  assert.ok(Math.abs(out.up.mean! - 0.1) < 1e-9, "returns run from the entry close (D+1), not D's");
  assert.equal(entryDay, nextSession(D));
  // Graded once: a second pass changes nothing.
  await pg.exec(`update closes_daily set close = close * 5 where day = '${outDay}'`);
  assert.match(await gradeConfluence(sql, afterOut + 3600_000), /^confluence graded 0; 1 of 1/);
  assert.deepEqual((await pg.query<{ outcome: DayOutcome }>(`select outcome from estimates where kind = $1`, [CONFLUENCE_KIND])).rows[0].outcome, out);
  const tally = await readTally(sql);
  assert.deepEqual([tally?.graded, tally?.written, tally?.status, tally?.registerId], [1, 1, "filling in", CONFLUENCE_ID]);
  assert.equal(tally?.size.t, null, "one session gives no t");
});

test("the record waits: for the scan of the last closed session, and for the session's option volume until the next morning", async () => {
  const { pg, sql } = await db();
  const prev = previousSession(D);
  await pg.exec(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${Array.from({ length: 40 }, (_, k) => `('T${k}', '${prev}', 10, 0, 0, 0, 0, false, false, false, false)`).join(",")}`);
  const evening = Date.parse(`${D}T23:30:00Z`);
  assert.match(await writeConfluenceDay(sql, evening), new RegExp(`waits for the scan of ${D}`));
  await pg.exec(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) select symbol, '${D}', close, 0, 0, 0, 0, false, false, false, false from screen_days`);
  assert.match(await writeConfluenceDay(sql, evening), /waits for the session's option volume \(newest stored none\)/);
  const morning = Date.parse(`${nextSession(D)}T12:30:00Z`);
  const note = await runConfluence(sql, morning);
  assert.match(note, new RegExp(`confluence: ${D} written \\(40 stocks, 0 with a family active, 0 with 3 or more families active; not read for this session: option volume, squeeze watch, coverage counts, earnings calendar\\); confluence graded 0`));
  assert.match(await writeConfluenceDay(sql, Date.parse("2026-11-01T12:00:00Z")), /no scanned session stored|waits for the scan/);
});

// ------------------------------------------------------------------ the strip's size chip

test("strip: a passed size forecast reads 'passed: size, not direction'; nothing else changes", () => {
  const sized = SIGNALS_REGISTRY.filter((s) => s.forecast === "size").map((s) => s.id);
  assert.deepEqual(sized.sort(), ["catalysts", "explosive4-big-move"]);
  const pass = () => ({ state: "pass" as const, word: "passed" });
  const sig = { edgeRowId: null, registerIds: ["x"], forecast: "size" as const };
  const v = signalVerdict(sig, { rows: [] }, pass);
  assert.deepEqual([v.verdict, v.chip], ["not yet testable", SIZE_PASS_CHIP]);
  assert.match(v.line, /how big the move is, not which way.*no reason to buy or sell/);
  assert.equal(signalVerdict(sig, { rows: [] }, () => ({ state: "part", word: "passed in part" })).chip, null, "a part pass is not a pass");
  assert.equal(signalVerdict(sig, { rows: [] }, () => ({ state: "fail", word: "did not pass" })).verdict, "no edge");
  assert.equal(signalVerdict({ edgeRowId: null, registerIds: ["x"] }, { rows: [] }, pass).chip, null, "a signal not marked as a size forecast keeps its words");
  // With a ledger row: only "not yet testable" may carry the chip; a row with a trade verdict keeps it.
  for (const row of edgeLedger.rows) {
    const got = signalVerdict({ edgeRowId: row.id, registerIds: ["x"], forecast: "size" }, edgeLedger, pass);
    assert.equal(got.verdict, row.verdict);
    assert.equal(got.chip, row.verdict === "not yet testable" ? SIZE_PASS_CHIP : null);
  }
  for (const s of SIGNALS_REGISTRY) assert.notEqual(signalVerdict(s, edgeLedger, pass).verdict === "real edge after costs" && !s.edgeRowId, true, "a test alone never gives a real edge");
});

// ------------------------------------------------------------------ the earnings-week note

test("market card: a stock reporting within 7 days gets the earnings-week note with the results file's figures", () => {
  const today = "2026-12-14";
  const r = catalystRangeResults;
  const note = earningsWeekNote(today, { date: "2026-12-16", confirmed: false });
  assert.ok(note);
  assert.match(note, /^Earnings report 2026-12-16 \(date not confirmed by the company\): expect a larger move than a usual week, either way\./);
  assert.ok(note.includes(`held ${Math.round(100 * r.coverage.event.cov80)} in 100 in earnings weeks against ${Math.round(100 * r.coverage.clean.cov80)} in 100 in other weeks`));
  assert.ok(note.includes(`${Object.keys(r.medianMoveByName).length} large US stocks`) && r.headline.includes(`${Object.keys(r.medianMoveByName).length} large US stocks`), "the count of stocks is the test's own");
  assert.ok(note.includes(r.registerId) && note.includes("Passed in part"));
  assert.equal(r.verdict, "PART");
  assert.equal(earningsWeekNote(today, { date: "2026-12-14", confirmed: true })?.includes("not confirmed"), false);
  assert.equal(earningsWeekNote(today, { date: "2026-12-22", confirmed: true }), null, `outside ${EARNINGS_NOTE_DAYS} days`);
  assert.equal(earningsWeekNote(today, { date: "2026-12-11", confirmed: true }), null, "a past report");
  assert.equal(earningsWeekNote(today, null), null);
  assert.equal(earningsWeekNote(today, { date: "soon", confirmed: true }), null);
  const market = { id: "ZZZT", symbol: "ZZZT", name: "A stock", kind: "equity" as const };
  const move = (earnings?: { date: string; confirmed: boolean } | null) => cardLines({ market, today, portfolio: null, ranges: null, fundRanges: null, earnings })[1];
  assert.deepEqual(move().caption, [stockRanges.site.wording.card], "no date: the line is as before");
  assert.deepEqual(move({ date: "2027-02-01", confirmed: true }).caption, [stockRanges.site.wording.card]);
  assert.deepEqual(move({ date: "2026-12-16", confirmed: true }).caption, [stockRanges.site.wording.card, earningsWeekNote(today, { date: "2026-12-16", confirmed: true })]);
});

// ---- after the first live check (2026-12-12): the growth family beside the growth card, display only ----

test("growth beside the card: the words change, the lean never does", async () => {
  const { growthBeside, growthFamily, confluenceOf } = await import("./evidence.ts");
  const day = "2026-12-11";
  const none = growthFamily(null, day);
  assert.equal(none.lean, "unread");
  const card = { verdict: "likely to continue", chance: "84 in 100 that next quarter beats a year ago", range: "expected +10% to +20% on a year ago", why: null, readAt: "2026-12-10T12:00:00.000Z" };
  const shown = growthBeside(none, card);
  assert.equal(shown.lean, "unread", "rule confluence-v1 counts only a written-down estimate");
  assert.match(shown.text, /^Not counted: no written-down growth estimate is stored for this company, so this family stays out of the count above and out of the forward record\. The growth card on this page, worked from the company's stored quarterly figures, reads: likely to continue \(84 in 100 that next quarter beats a year ago\); expected \+10% to \+20% on a year ago\.$/);
  assert.equal(shown.asOf, "2026-12-10");
  assert.deepEqual(confluenceOf([shown.lean]), confluenceOf([none.lean]));
  // No card row: the card's own reason is said.
  assert.equal(growthBeside(none, { verdict: null, chance: null, range: null, why: "Figures not read yet.", readAt: null }).text, "No growth estimate is stored for this company: Figures not read yet.");
  assert.equal(growthBeside(none, null), none);
  // A stored estimate that the card agrees with is left alone; one it differs from gets the card's words added.
  const est = growthFamily({ slot: "2026-09-30", madeAt: "2026-11-20T00:00:00.000Z", cls: "ok", growthNow: 0.3, pGrow: 0.94, pPace: 0.7 }, day);
  assert.equal(est.lean, "up");
  assert.equal(growthBeside(est, card), est);
  const differs = growthBeside(est, { ...card, verdict: "at risk of turning negative" });
  assert.equal(differs.lean, "up");
  assert.match(differs.text, /The growth card on this page, worked from the newest stored figures, now reads: at risk of turning negative .*; the count above uses the written-down estimate\.$/);
  // Other families are never touched.
  const price = { ...none, id: "price" as const };
  assert.equal(growthBeside(price, card), price);
});

test("the block is always drawn: reading, failed, nothing stored", () => {
  const src = readFileSync(new URL("../components/evidence-block.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /if \(!view \|\| !view\.day\) return null/);
  assert.match(src, /if \(!state\) return <Shell busy>/);
  assert.match(src, /Could not be read just now/);
  assert.match(src, /if \(!state\.view\.day\) return <Shell>/);
});

// stocks6 (2026-12-14): a fund's page said "No growth estimate is stored for this company" and "No earnings calendar
// read is stored for this stock" (live check 49312574573, SPY). Words only: the leans and the count are unchanged.
test("a fund: the company-only families say they do not apply, and the count is unchanged", async () => {
  const { fundWords } = await import("./evidence.ts");
  const g = growthFamily(null, "2026-12-11");
  const c = catalystFamily({ earnings: null, read: false, at: null, windowEnd: "2026-12-26" }, "2026-12-11");
  const [gf, cf] = [fundWords(g, true), fundWords(c, true)];
  assert.match(gf.text, /^Does not apply: this is a fund/);
  assert.match(cf.text, /^Does not apply: a fund reports no earnings/);
  assert.deepEqual([gf.lean, cf.lean], ["unread", "unread"]);
  assert.deepEqual(fundWords(g, false), g, "a company keeps its own words");
  const read = catalystFamily({ earnings: null, read: true, at: "2026-12-11T00:00:00Z", windowEnd: "2026-12-26" }, "2026-12-11");
  assert.deepEqual(fundWords(read, true), read, "a stored reading is never rewritten");
  const { migratedDb } = await import("./test-pglite.ts");
  const { isFundListing } = await import("./evidence.server.ts");
  const sql = await migratedDb();
  await sql`insert into universe_names (symbol, ms_symbol, name, venue) values ('VOO', 'VOO', 'Vanguard S&P 500 ETF', 'listed'), ('AAPL', 'AAPL', 'Apple Inc.', 'listed')`;
  assert.deepEqual([await isFundListing(sql, "VOO"), await isFundListing(sql, "AAPL"), await isFundListing(sql, "NONE")], [true, false, false]);
});
