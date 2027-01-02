// fund1 (2026-12-30-fund1-what-funds-hold; research/fund/round1.md): the reader of the SEC's quarterly 13F sets, and the store
// behind it. OFF until switched on (/api/jobs?mode=fund-holdings-on); its first look at the files is a dry probe
// (/api/jobs?fund=probe&go=1) that stores nothing but whether they look as expected.
//
// A set is too big for one call of the site (about 100 MB packed, 400 MB unpacked). So the site, which alone may ask the SEC,
// reads it in pieces of 4 MB and hands each to the job in GitHub Actions (scripts/fund-holdings.mjs), which unpacks and packs
// again and posts back 13 to 25 MB in small parts. Neither the files nor the stock numbers in them are ever put in the
// repository, a log, an artifact or an answer.
//
// LAST IN LINE. Every request goes through the site's one SEC helper, under the filings reader's lease and gate (window,
// switch, contact, the shared pause), after the same day's papers (cause/papers.server.ts turn), and after the companies' own
// papers of cause3 for as long as those have papers due and requests left that day. A 403 or 429 writes the shared pause:
// every SEC reader rests a day. Nothing at all is asked before NOT_BEFORE.
import { gzipSync } from "node:zlib";
import { PER_DAY as PAPERS_A_DAY, readOwn as papersState, turn as papersTurn } from "../cause/papers.server.ts";
import type { Sql } from "../db.ts";
import { PACE_MS, dropLease, gate, refused, takeLease } from "../filings/reader.server.ts";
import { matchAll, nameLot, type Holding, type Listed } from "./names.ts";
import { unpackHeld } from "./pack.ts";
import { SETS_PAGE, isOpen, openQuarters, setOf, setUrl } from "./quarters.ts";
import { ASSUMPTIONS, MEMBERS, TABLES_VERSION, amount, dayOf, fullNumber, memberOf, readerOf, type Table } from "./tables.ts";
import { beginning, directoryOf, piecesFor, type Directory } from "./zip.ts";

export const STATE_KEY = "fund-holdings";
/** The coordinator's order for this round: the SEC's readers rest until 2026-12-31 15:36 UTC and that day's papers come first. An hour after the rest, once the paper reader has been answered (owner, 2026-12-30: sooner). */
export const NOT_BEFORE = Date.parse("2026-12-31T16:35:00Z");
export const PER_RUN = 12, PER_DAY = 120, PIECE = 4_000_000, TAIL = 65_536;
export const FROM_MINUTE = 8, LAST_MS = 9.5 * 60_000;
/** Its tables together; it stops there. 18 to 29 MB a quarter in full, about 4 MB as sums (research/fund/round1.md). */
export const ROOM_BYTES = 150 * 1024 * 1024;
/** Quarters kept report by report; older ones keep their sums (trim). */
export const IN_FULL = 2;
const HALF = 30 * 60_000, LEASE_MS = 40_000, ODD = 3, AGAIN_MS = 3 * 86_400_000;
const FOUR = ["fund_managers", "fund_stocks", "fund_reports", "fund_stock_quarters"];

export type Check = { id: string; expected: string; seen: string; ok: boolean };
export type Probe = { v: number; at: string; ok: boolean; set: string; total: number | null; checks: Check[]; members: Array<{ name: string; packed: number; size: number }>; headers: Partial<Record<Table, string[]>>; rows: Partial<Record<Table, string[]>>; links: string[]; requests: number };
export type Plan = { quarter: string; set: string; url: string; total: number; dir: Directory; pieces: Array<{ from: number; to: number }> };
export type Done = { at: string; reports: number; lines: number; stockLines: number; linesApart: number; usable: boolean; told: Record<string, unknown> };
export type State = { probe?: Probe; asked?: Record<string, number>; run?: { id: number; n: number }; lastAt?: number; plan?: Plan; odd?: { v: number; n: number }; missing?: { set: string; at: number }; done?: Record<string, Done>; note?: string; ranAt?: string };
export type Got = { status: number; bytes: Uint8Array; total: number | null };
export type Deps = { now?: () => number; wait?: (ms: number) => Promise<void>; get?: (url: string, range: string | undefined, most: number) => Promise<Got> };

export async function readState(sql: Sql): Promise<State> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`, v = typeof r?.value === "string" ? JSON.parse(r.value) : r?.value;
  return v && typeof v === "object" ? (v as State) : {};
}
const keep = (sql: Sql, s: State) => {
  const asked = Object.fromEntries(Object.entries(s.asked ?? {}).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 30));
  return sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify({ ...s, asked })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
};
export const ownBytes = async (sql: Sql) => Number((await sql.query<{ b: number }>(`select sum(pg_total_relation_size(t::regclass))::float8 as b from unnest($1::text[]) as t`, [FOUR]))[0].b);

/** One ranged read. A whole file sent where a part was asked for is not read. */
async function defaultGet(url: string, range: string | undefined, most: number): Promise<Got> {
  const { secRequest } = await import("../outside/sec-facts.ts");
  const seen: { status?: number } = {}, res = await secRequest(url, fetch, 25_000, "*/*", seen, range), none = new Uint8Array(0);
  if (!res) return { status: seen.status ?? 0, bytes: none, total: null };
  const total = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? NaN);
  if (range && res.status !== 206) { await res.body?.cancel().catch(() => undefined); return { status: 200, bytes: none, total: Number(res.headers.get("content-length")) || null }; }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, bytes: bytes.length > most ? none : bytes, total: Number.isFinite(total) ? total : null };
}

/** Why the SEC may not be asked for this reader now, or null. */
export async function turn(sql: Sql, now: number, s: State): Promise<string | null> {
  if (now < NOT_BEFORE) return `nothing is asked of the SEC before ${new Date(NOT_BEFORE).toISOString().slice(0, 16)}Z`;
  const shut = (await gate(sql, now)) ?? (await papersTurn(sql, now));
  if (shut) return shut;
  const { readSwitch } = await import("../history/switches.ts"), day = new Date(now).toISOString().slice(0, 10);
  if (await readSwitch(sql, "cause-papers")) {
    const p = await papersState(sql), [d] = await sql<{ n: number }>`select count(*)::int as n from cause_papers where status = 'due'`;
    if (Number(d.n) && (p.asked?.[day] ?? 0) < PAPERS_A_DAY) return "the companies' own papers still have requests left today; it comes after them";
  }
  if (s.odd?.v === TABLES_VERSION && s.odd.n >= ODD) return "the SEC's files are not in the expected shape; it waits for a mended parser";
  if ((s.asked?.[day] ?? 0) >= PER_DAY) return `the day's ${PER_DAY} requests are used`;
  if (s.run?.id === Math.floor(now / HALF) && s.run.n >= PER_RUN) return `this half hour's ${PER_RUN} requests are used`;
  return null;
}

type Ask = (url: string, range: string | undefined, most: number) => Promise<Got>;
class Enough extends Error {}
/** Runs `work` in this reader's turn. Each request is counted before it leaves, paced, and never made past the window's end. */
export async function inTurn<T>(sql: Sql, deps: Deps, work: (ask: Ask, s: State) => Promise<T>): Promise<{ why: string; refused: boolean } | { got: T }> {
  const clock = deps.now ?? Date.now, wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))), now = clock();
  let s = await readState(sql);
  const why = await turn(sql, now, s);
  if (why) return { why, refused: false };
  const end = now - (now % HALF) + LAST_MS;
  while (!(await takeLease(sql, clock(), LEASE_MS))) { if (clock() + 3000 >= end) return { why: "another filings read is running", refused: false }; await wait(2000); }
  s = await readState(sql); // what another call counted while this one waited
  const ask: Ask = async (url, range, most) => {
    const t = clock(), day = new Date(t).toISOString().slice(0, 10), id = Math.floor(t / HALF), n = s.run?.id === id ? s.run.n : 0;
    if (n >= PER_RUN || (s.asked?.[day] ?? 0) >= PER_DAY) throw new Enough("the requests of this run or day are used");
    if (t >= end) throw new Enough("out of time");
    const rest = (s.lastAt ?? 0) + PACE_MS - t;
    if (rest > 0) await wait(Math.min(rest, PACE_MS));
    Object.assign(s, { asked: { ...(s.asked ?? {}), [day]: (s.asked?.[day] ?? 0) + 1 }, run: { id, n: n + 1 }, lastAt: clock(), ranAt: new Date(t).toISOString() });
    await keep(sql, s);
    return (deps.get ?? defaultGet)(url, range, most);
  };
  try {
    const got = await work(ask, s);
    await keep(sql, s);
    return { got };
  } catch (e) {
    const r = await refused(sql, clock(), e);
    s.note = r ?? (e instanceof Error ? e.message.slice(0, 160) : "error");
    await keep(sql, s).catch(() => undefined);
    if (r || e instanceof Enough) return { why: s.note, refused: !!r };
    throw e;
  } finally { await dropLease(sql); }
}
const oddShape = (s: State) => { s.odd = { v: TABLES_VERSION, n: s.odd?.v === TABLES_VERSION ? s.odd.n + 1 : 1 }; };

// ---------------------------------------------------------------- the dry probe

/** A row without the holding's number: that number is owned by others and leaves the store in no answer. */
const hide = (line: string, columns: readonly string[]) => line.split("\t").map((v, i) => (columns[i] === "CUSIP" ? "(kept back)" : v)).join(" | ").slice(0, 400);
const linksIn = (html: string): string[] => [...new Set([...html.matchAll(/href="([^"]+form13f\.zip)"/gi)].map((m) => new URL(m[1], "https://www.sec.gov").href).filter((u) => u.startsWith("https://www.sec.gov/")))];

/** Without `go`: what would be asked, and why it may not be asked now. With it: at most seven requests, nothing stored but the outcome. */
export async function probe(sql: Sql, go: boolean, deps: Deps = {}) {
  const now = (deps.now ?? Date.now)(), s0 = await readState(sql), quarter = openQuarters(now)[0], set = setOf(quarter);
  const would = ["the SEC's page of the sets: their addresses", `the last 64 kB of ${set.name}: its size and its index`, "SUBMISSION, first 64 kB", "COVERPAGE, first 64 kB", "SUMMARYPAGE, whole when under 2 MB", "INFOTABLE, first 256 kB", "one manager's list of filings: the filing date beside the SEC's minute"];
  if (!go) return { dry: true, quarter, set: set.name, url: setUrl(set.name), requests: would.length, would, mayAskNow: (await turn(sql, now, s0)) ?? "yes, with go=1", last: s0.probe ?? null };
  const r = await inTurn(sql, deps, async (ask, s) => {
    const checks: Check[] = [], headers: Probe["headers"] = {}, rows: Probe["rows"] = {}, check = (id: string, seen: string, ok: boolean) => { checks.push({ id, expected: ASSUMPTIONS.find((a) => a.id === id)?.text ?? id, seen, ok }); };
    let n = 0, total: number | null = null, dir: Directory | null = null, links: string[] = [];
    const get: Ask = (u, range, most) => { n++; return ask(u, range, most); };
    const done = (): Probe => {
      const p: Probe = { v: TABLES_VERSION, at: new Date(now).toISOString(), ok: checks.length >= ASSUMPTIONS.length && checks.every((c) => c.ok), set: set.name, total, checks, members: (dir?.entries ?? []).map((e) => ({ name: e.name, packed: e.packed, size: e.size })), headers, rows, links: links.slice(0, 80), requests: n };
      s.probe = p; s.note = p.ok ? "the probe found the files as expected" : "the probe found something else than expected";
      return p;
    };
    const page = await get(SETS_PAGE, undefined, 3_000_000);
    if (page.status === 200) links = linksIn(new TextDecoder().decode(page.bytes));
    const url = links.find((l) => l.toLowerCase().includes(`/${set.name}_`)) ?? setUrl(set.name), tail = await get(url, `-${TAIL}`, TAIL);
    check("address", `page ${page.status}, ${links.length} sets named there; ${url.split("/").pop()}: ${tail.status || "no answer"}`, tail.status === 206 || tail.status === 200);
    total = tail.total;
    check("ranges", tail.status === 206 ? `206, ${total} bytes in all` : `${tail.status || "no answer"}`, tail.status === 206 && !!total);
    if (tail.status !== 206 || !total) return done();
    dir = directoryOf(tail.bytes, total);
    const names = dir?.entries.map((e) => e.name) ?? [], missing = (Object.keys(MEMBERS) as Table[]).filter((t) => !memberOf(names, t)), big = dir?.entries.find((e) => e.name === memberOf(names, "lines"));
    check("members", dir ? names.join(", ") : "no index found at the end of the file", !!dir && !missing.length);
    check("size", `${(total / 1e6).toFixed(1)} MB packed; holdings ${big ? (big.size / 1e6).toFixed(1) : "?"} MB unpacked`, total < 400e6 && !!big && big.size < 2e9);
    if (!dir || missing.length) return done();
    const start = async (t: Table, most: number) => {
      const e = dir!.entries.find((x) => x.name === memberOf(names, t))!, whole = 30 + 200 + e.packed, g = await get(url, `${e.at}-${Math.min(total!, e.at + Math.min(most, whole)) - 1}`, most + 1), text = g.status === 206 ? beginning(g.bytes) : null, all = (text ?? "").split("\n").map((l) => l.replace(/\r$/, ""));
      if (text == null || all.length < 3) return null;
      const read = readerOf(t, all[0]), mine = all.slice(1, -1), got = mine.map((l) => read.row(l)).filter((x) => x != null);
      headers[t] = read.columns; rows[t] = mine.slice(0, 3).map((l) => hide(l, read.columns));
      return { read, got, lines: mine.length };
    };
    const sub = await start("submission", 65_536), cov = await start("cover", 65_536), sum = await start("summary", 2_000_000), inf = await start("lines", 262_144), four = [sub, cov, sum, inf];
    check("text", four.map((f) => (f ? `${f.lines} lines, ${f.read.bad()} with other fields${f.read.missing.length ? `, missing ${f.read.missing.join(" ")}` : ""}` : "not read")).join("; "), four.every((f) => f && !f.read.missing.length && f.read.bad() <= 0.005 * f.lines));
    const days = (sub?.got ?? []).filter((r) => dayOf(r.FILING_DATE) && dayOf(r.PERIODOFREPORT)).length, forms = [...new Set((sub?.got ?? []).map((r) => r.SUBMISSIONTYPE))], amends = [...new Set((cov?.got ?? []).map((r) => r.AMENDMENTTYPE).filter(Boolean))];
    check("dates", `${days} of ${sub?.got.length ?? 0} rows with two dates; first ${sub?.got[0]?.FILING_DATE ?? "?"}; for ${quarter}: ${(sub?.got ?? []).filter((r) => dayOf(r.PERIODOFREPORT) === quarter).length}`, !!sub?.got.length && days === sub.got.length);
    check("forms", `${forms.join(", ")}; corrections: ${amends.join(", ") || "none in these rows"}`, !!forms.length && forms.every((f) => /^13F-(HR|NT)(\/A)?$/.test(f)) && amends.every((a) => /^(RESTATEMENT|NEW HOLDINGS)$/i.test(a)));
    const l = inf?.got ?? [], good = l.filter((r) => fullNumber(r.CUSIP) && amount(r.VALUE) != null && amount(r.SSHPRNAMT) != null && /^(SH|PRN)$/i.test(r.SSHPRNAMTTYPE) && /^(|put|call)$/i.test(r.PUTCALL)).length;
    check("values", `${good} of ${l.length} lines read whole`, l.length > 0 && good >= 0.98 * l.length);
    const one = sub?.got.find((r) => /^\d+$/.test(r.CIK));
    if (one) {
      const g = await get(`https://data.sec.gov/submissions/CIK${one.CIK.replace(/^0+/, "").padStart(10, "0")}.json`, undefined, 20_000_000);
      try {
        const f = (JSON.parse(new TextDecoder().decode(g.bytes)) as { filings: { recent: { accessionNumber: string[]; filingDate: string[]; acceptanceDateTime: string[] } } }).filings.recent, i = f.accessionNumber.indexOf(one.ACCESSION_NUMBER);
        rows.submission = [...(rows.submission ?? []), i < 0 ? "that report is not among the manager's newest filings" : `the same report in the manager's own list: filed ${f.filingDate[i]}, taken ${f.acceptanceDateTime[i]}`];
      } catch { rows.submission = [...(rows.submission ?? []), `the manager's own list: ${g.status || "no answer"}`]; }
    }
    return done();
  });
  return "got" in r ? { dry: false, quarter, ...r.got } : { dry: false, asked: false, quarter, ...r };
}

// ---------------------------------------------------------------- the reader

const NEEDED = Object.keys(MEMBERS) as Table[];
/** The next quarter to read, or why there is none. The two newest first; older ones only with the second switch. */
export async function nextQuarter(sql: Sql, now: number, s: State): Promise<{ quarter: string } | { why: string }> {
  const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "fund-holdings"))) return { why: `${OFF_WORDS} (/api/jobs?mode=fund-holdings-on)` };
  if (!s.probe?.ok || s.probe.v !== TABLES_VERSION) return { why: "the probe has not found the files as expected yet (/api/jobs?fund=probe&go=1)" };
  if ((await ownBytes(sql)) > ROOM_BYTES) return { why: `its tables are past ${ROOM_BYTES / 1048576} MB; it stops` };
  const open = openQuarters(now), back = await readSwitch(sql, "fund-holdings-back"), quarter = open.slice(0, back ? open.length : IN_FULL).find((q) => !s.done?.[q]);
  return quarter ? { quarter } : { why: back ? "every open quarter is stored" : `the newest ${IN_FULL} quarters are stored; older ones wait for their own switch` };
}
/** What the job is to fetch: the quarter, the archive's index and the number of pieces. One request, for the index; two more when the file is not where it was thought to be, to read its address from the SEC's own page. */
export async function next(sql: Sql, deps: Deps = {}) {
  const now = (deps.now ?? Date.now)(), s0 = await readState(sql), q = await nextQuarter(sql, now, s0);
  if ("why" in q) return { ok: true, go: false, end: true, why: q.why };
  const say = (p: Plan) => ({ ok: true, go: true, quarter: p.quarter, set: p.set, entries: p.dir.entries.filter((e) => NEEDED.some((t) => memberOf([e.name], t))), pieces: p.pieces });
  if (s0.plan?.quarter === q.quarter) return say(s0.plan);
  const set = setOf(q.quarter);
  if (s0.missing?.set === set.name && now - s0.missing.at < AGAIN_MS) return { ok: true, go: false, end: true, why: `${set.name} was not there; asked again after three days` };
  const r = await inTurn(sql, deps, async (ask, s) => {
    const named = (l: readonly string[] | undefined) => l?.find((x) => x.toLowerCase().includes(`/${set.name}_`));
    let url = named(s.probe?.links) ?? setUrl(set.name), g = await ask(url, `-${TAIL}`, TAIL);
    if (g.status === 404) {
      // fund2: the SEC has moved these files once; its own page says where a set stands now
      const page = await ask(SETS_PAGE, undefined, 3_000_000), there = page.status === 200 ? named(linksIn(new TextDecoder().decode(page.bytes))) : undefined;
      if (there && there !== url) { url = there; g = await ask(url, `-${TAIL}`, TAIL); }
    }
    if (g.status === 404) { s.missing = { set: set.name, at: now }; return null; }
    if (g.status === 0 || g.status >= 500) return null;
    const dir = g.status === 206 && g.total ? directoryOf(g.bytes, g.total) : null, names = dir?.entries.map((e) => e.name) ?? [], mine = NEEDED.map((t) => memberOf(names, t));
    if (!dir || mine.some((m) => !m)) { oddShape(s); return null; }
    s.odd = undefined;
    return (s.plan = { quarter: q.quarter, set: set.name, url, total: g.total!, dir, pieces: piecesFor(dir, mine as string[], PIECE) });
  });
  if (!("got" in r)) return { ok: true, go: false, end: r.refused, why: r.why };
  return r.got ? say(r.got) : { ok: true, go: false, end: true, why: `${set.name} was not read; see status` };
}
/** One piece of the plan, by its number: never an address of the caller's. */
export async function piece(sql: Sql, k: number, deps: Deps = {}): Promise<{ bytes: Uint8Array } | { ok: boolean; why: string; end: boolean }> {
  const s0 = await readState(sql), q = await nextQuarter(sql, (deps.now ?? Date.now)(), s0), p = s0.plan;
  if ("why" in q) return { ok: true, why: q.why, end: true };
  if (!p || p.quarter !== q.quarter || !p.pieces[k]) return { ok: false, why: "no such piece in the plan", end: true };
  const { from, to } = p.pieces[k], r = await inTurn(sql, deps, async (ask, s) => {
    const g = await ask(p.url, `${from}-${to}`, PIECE);
    if (g.status === 206 && g.total === p.total && g.bytes.length === to - from + 1) return g.bytes;
    if (g.status === 206 || g.status === 200) { s.plan = undefined; oddShape(s); }
    return `piece ${k}: ${g.status === 206 ? "the file has changed" : g.status || "no answer"}`;
  });
  if (!("got" in r)) return { ok: true, why: r.why, end: r.refused };
  return typeof r.got === "string" ? { ok: true, why: r.got, end: false } : { bytes: r.got };
}

// ---------------------------------------------------------------- what the job posts back

export type StockIn = { c: string; n: string; t: string; f: string | null };
export type ReportIn = { a: string; cik: string; name: string; state: string; filed: string; role: string; lines: number; stated: number | null; unread: number; stocks: number; value: number | null; unit: number; why: string; top10: number | null; options: number | null; funds: number | null; secret: boolean; others: number; of: string | null; how: string | null; held: string | null };
export type StockLineIn = { s: number; holders: number; shares: number; ref: number | null; bets: number };
async function mayStore(sql: Sql, quarter: string): Promise<State> {
  const s = await readState(sql);
  if (!isOpen(quarter) || s.plan?.quarter !== quarter) throw new Error("not the quarter being read");
  if ((await ownBytes(sql)) > ROOM_BYTES) throw new Error(`its tables are past ${ROOM_BYTES / 1048576} MB`);
  return s;
}
/** The store's own numbers for stock numbers, in the order given. The answer holds only the store's. */
export async function storeStocks(sql: Sql, quarter: string, rows: readonly StockIn[]): Promise<number[]> {
  await mayStore(sql, quarter);
  if (rows.some((r) => fullNumber(r.c) !== r.c)) throw new Error("a stock number that cannot be one");
  await sql.query(`insert into fund_stocks (cusip, name, class, figi) select x.c, left(x.n, 80), left(x.t, 40), x.f from jsonb_to_recordset($1::jsonb) as x(c text, n text, t text, f text) where not exists (select 1 from fund_stocks o where o.cusip = x.c) on conflict (cusip) do nothing`, [JSON.stringify(rows)]);
  const got = new Map((await sql.query<{ cusip: string; s: number }>(`select cusip, s from fund_stocks where cusip = any($1::text[])`, [rows.map((r) => r.c)])).map((r) => [r.cusip, Number(r.s)]));
  return rows.map((r) => got.get(r.c)!);
}
export async function storeReports(sql: Sql, quarter: string, rows: readonly ReportIn[]): Promise<number> {
  await mayStore(sql, quarter);
  const body = JSON.stringify(rows);
  await sql.query(`insert into fund_managers (cik, name, state, last_quarter) select distinct on (cik) cik, left(name, 150), left(state, 8), $2::date from jsonb_to_recordset($1::jsonb) as x(cik text, name text, state text, filed text) order by cik, filed desc
    on conflict (cik) do update set name = excluded.name, state = excluded.state, last_quarter = excluded.last_quarter where fund_managers.last_quarter < excluded.last_quarter`, [body, quarter]);
  const got = await sql.query<{ accession: string }>(`insert into fund_reports (accession, cik, quarter, filed, role, lines, stated_lines, unread, stocks, value, unit, unit_why, top10, options, funds, confidential, others, double_of, double_how, held)
    select a, cik, $2::date, filed::date, role, lines, stated, unread, stocks, value, unit, why, top10, options, funds, secret, others, "of", how, decode(held, 'base64') from jsonb_to_recordset($1::jsonb)
      as x(a text, cik text, filed text, role text, lines int, stated int, unread int, stocks int, value float8, unit int, why text, top10 real, options real, funds real, secret boolean, others int, "of" text, how text, held text)
    on conflict (accession) do nothing returning accession`, [body, quarter]);
  return got.length;
}
export async function storeStockLines(sql: Sql, quarter: string, rows: readonly StockLineIn[]): Promise<number> {
  await mayStore(sql, quarter);
  const got = await sql.query<{ s: number }>(`insert into fund_stock_quarters (quarter, s, holders, shares, ref, bets) select $2::date, s, holders, shares, ref, bets from jsonb_to_recordset($1::jsonb) as x(s int, holders int, shares float8, ref float8, bets int) on conflict (quarter, s) do nothing returning s`, [JSON.stringify(rows), quarter]);
  return got.length;
}
/** Closes a quarter when the store holds what the job counted. Register "kill": more than 2 in 100 reports whose lines are not as many as they say, and the quarter is not usable. */
export async function finish(sql: Sql, quarter: string, told: { reports: number; stockLines: number; [k: string]: unknown }, now = Date.now()) {
  const s = await mayStore(sql, quarter);
  const [r] = await sql<{ n: number; lines: number; said: number; apart: number }>`select count(*)::int as n, coalesce(sum(lines), 0)::float8 as lines, count(*) filter (where role = 'first' and stated_lines is not null)::int as said, count(*) filter (where role = 'first' and stated_lines is not null and stated_lines <> lines)::int as apart from fund_reports where quarter = ${quarter}::date`;
  const [l] = await sql<{ n: number }>`select count(*)::int as n from fund_stock_quarters where quarter = ${quarter}::date`;
  if (Number(r.n) !== told.reports || Number(l.n) !== told.stockLines) return { ok: false, why: `the store holds ${r.n} reports and ${l.n} stock lines, the job counted ${told.reports} and ${told.stockLines}` };
  const linesApart = Number(r.said) ? Number(r.apart) / Number(r.said) : 1, done: Done = { at: new Date(now).toISOString(), reports: Number(r.n), lines: Number(r.lines), stockLines: Number(l.n), linesApart, usable: linesApart <= 0.02, told };
  await keep(sql, { ...s, plan: undefined, done: { ...(s.done ?? {}), [quarter]: done }, note: `${quarter} stored` });
  return { ok: true, quarter, ...done };
}
/** Empties the positions of quarters older than the newest two stored; their sums stay. Take the parts first. */
export async function trim(sql: Sql, go: boolean) {
  const s = await readState(sql), old = Object.keys(s.done ?? {}).sort().reverse().slice(IN_FULL);
  const [r] = await sql.query<{ n: number; b: number }>(`select count(*)::int as n, coalesce(sum(octet_length(held)), 0)::float8 as b from fund_reports where held is not null and quarter = any($1::date[])`, [old]);
  if (go && old.length) await sql.query(`update fund_reports set held = null where held is not null and quarter = any($1::date[])`, [old]);
  return { ok: true, dry: !go, quarters: old, reports: Number(r.n), bytes: Number(r.b) };
}

// ---------------------------------------------------------------- answers: counts, and parts for our own study

const PER_PART = 400;
/** A quarter's reports with their positions by the store's stock numbers, gzipped, 400 at a time, for a folder outside the repository. */
export async function part(sql: Sql, quarter: string, after: string): Promise<Buffer> {
  const rows = isOpen(quarter) ? await sql.query<Record<string, unknown> & { accession: string }>(`select accession, cik, filed::text as filed, role, unit, double_of, encode(held, 'base64') as held from fund_reports where quarter = $1::date and held is not null and accession > $2 order by accession limit $3`, [quarter, after, PER_PART]) : [];
  return gzipSync(Buffer.from(JSON.stringify({ quarter, next: rows.length === PER_PART ? rows[rows.length - 1].accession : null, reports: rows })));
}
/** The managers of a quarter for the sheet to be labelled: name, state, what their report looks like, their ten largest stocks. */
export async function managersPart(sql: Sql, quarter: string, after: string): Promise<Buffer> {
  const rows = isOpen(quarter) ? await sql.query<Record<string, unknown> & { cik: string; held: string }>(`select r.cik, m.name, m.state, r.stocks, r.top10, r.options, r.funds, r.turnover, r.value, r.others, encode(r.held, 'base64') as held from fund_reports r join fund_managers m on m.cik = r.cik where r.quarter = $1::date and r.role = 'first' and r.held is not null and r.cik > $2 order by r.cik limit $3`, [quarter, after, PER_PART]) : [];
  const top = rows.map((r) => unpackHeld(Buffer.from(r.held, "base64")).filter((h) => h.pc === 0 && !h.odd).sort((a, b) => (b.val ?? 0) - (a.val ?? 0)).slice(0, 10)), ids = [...new Set(top.flat().map((h) => h.s))];
  const names = new Map((await sql.query<{ s: number; name: string }>(`select s, name from fund_stocks where s = any($1::int[])`, [ids])).map((r) => [Number(r.s), r.name]));
  return gzipSync(Buffer.from(JSON.stringify({ quarter, next: rows.length === PER_PART ? rows[rows.length - 1].cik : null, managers: rows.map(({ held: _, ...r }, i) => ({ ...r, largest: top[i].map((h) => names.get(h.s) ?? "?") })) })));
}
/** Tickers for a quarter's stocks. Counts, and with `lot` the 200 to be read by hand; with `go` the matches are kept. No stock number in any answer. */
export async function names(sql: Sql, quarter: string, opt: { go?: boolean; lot?: boolean } = {}) {
  if (!isOpen(quarter)) return { ok: false, why: "not an open quarter" };
  const day = (await import("../nyse-calendar.ts")).sessionOnOrBefore(quarter);
  const hs = await sql<{ s: number; name: string; class: string; figi: string | null; ref: number | null; value: number | null }>`select q.s, f.name, f.class, f.figi, q.ref, q.ref * q.shares as value from fund_stock_quarters q join fund_stocks f on f.s = q.s where q.quarter = ${quarter}::date order by q.s`;
  const ls = await sql<{ id: string; symbol: string; name: string; kind: string; figi: string | null; close: number | null }>`select s.security_id as id, i.value as symbol, s.name, s.kind, s.figi, c.close from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null left join closes_daily c on c.symbol = i.value and c.day = ${day}::date where s.kind in ('s', 'a', 'f')`;
  const num = (v: number | null) => (v == null ? null : Number(v)), holdings: Holding[] = hs.map((h) => ({ s: Number(h.s), name: h.name, cls: h.class, figi: h.figi, ref: num(h.ref) })), listed: Listed[] = ls.map((l) => ({ ...l, close: num(l.close) }));
  const { matched, not } = matchAll(holdings, listed), worth = new Map(hs.map((h) => [Number(h.s), num(h.value) ?? 0])), all = [...worth.values()].reduce((a, b) => a + b, 0), share = (l: readonly { s: number }[]) => (all > 0 ? l.reduce((n, x) => n + (worth.get(x.s) ?? 0), 0) / all : null);
  const by = <T extends { s: number }>(l: readonly T[], f: (x: T) => string) => Object.fromEntries([...new Set(l.map(f))].sort().map((k) => { const mine = l.filter((x) => f(x) === k); return [k, { stocks: mine.length, ofValue: share(mine) }]; }));
  if (opt.go && matched.length) await sql.query(`update fund_stocks f set security_id = x.id, how = x.how, named_from = least(f.named_from, $2::date), named_to = greatest(f.named_to, $2::date) from jsonb_to_recordset($1::jsonb) as x(s int, id text, how text) where f.s = x.s and (f.security_id is null or f.security_id = x.id)`, [JSON.stringify(matched), quarter]);
  const h = new Map(holdings.map((x) => [x.s, x])), l = new Map(listed.map((x) => [x.id, x]));
  return { ok: true, dry: !opt.go, quarter, stocks: hs.length, matched: { stocks: matched.length, ofValue: share(matched), by: by(matched, (m) => m.how) }, not: { stocks: not.length, ofValue: share(not), by: by(not, (m) => m.why) }, ...(opt.lot ? { lot: nameLot(matched).map((m) => ({ s: m.s, filed: `${h.get(m.s)!.name} / ${h.get(m.s)!.cls}`, ours: l.get(m.id)!.name, symbol: m.symbol, how: m.how, ref: h.get(m.s)!.ref, close: l.get(m.id)!.close })) } : {}) };
}
/** Counts only. */
export async function fundStatus(sql: Sql, now = Date.now()) {
  const { readSwitch } = await import("../history/switches.ts"), s = await readState(sql), q = await nextQuarter(sql, now, s), open = openQuarters(now);
  const roles = await sql<{ quarter: string; role: string; n: number; twice: number; notClear: number; mended: number }>`select quarter::text as quarter, role, count(*)::int as n, count(*) filter (where double_of is not null)::int as twice, count(*) filter (where unit_why = 'unit not clear')::int as "notClear", count(*) filter (where unit_why like '%though%')::int as mended from fund_reports group by 1, 2 order by 1 desc, 2`;
  const [n] = await sql<{ managers: number; stocks: number; named: number; held: number }>`select (select count(*) from fund_managers)::int as managers, (select count(*) from fund_stocks)::int as stocks, (select count(*) from fund_stocks where security_id is not null)::int as named, (select coalesce(sum(octet_length(held)), 0) from fund_reports)::float8 as held`;
  const { plan, probe: p, ...rest } = s;
  return { on: await readSwitch(sql, "fund-holdings"), back: await readSwitch(sql, "fund-holdings-back"), turn: (await turn(sql, now, s)) ?? "its turn", next: "quarter" in q ? q.quarter : q.why, openQuarters: { n: open.length, newest: open[0], oldest: open[open.length - 1] }, plan: plan ? { quarter: plan.quarter, set: plan.set, bytes: plan.total, pieces: plan.pieces.length } : null, probe: p ? { at: p.at, ok: p.ok, set: p.set, bytes: p.total, checks: p.checks } : null, stored: rest.done ?? {}, reports: roles, ...n, asked: rest.asked ?? {}, ceiling: { aRun: PER_RUN, aDay: PER_DAY }, note: rest.note ?? null, bytes: await ownBytes(sql), roomBytes: ROOM_BYTES };
}
