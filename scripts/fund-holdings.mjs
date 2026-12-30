// fund1 (2026-12-30; research/fund/round1.md): one quarter's set of 13F reports, on the GitHub Actions runner, never on the
// builders' Mac. It asks nobody but the site. The site reads the SEC's file in its turn and hands it over in pieces; this job
// puts them together in memory, checks the archive's own checksums, applies the register entry's rules (src/lib/funds/clean.ts)
// and posts back each report packed small. It prints counts only: no name, no stock number, no line of the file.
//   CRON_SECRET=... node --max-old-space-size=10000 --experimental-strip-types scripts/fund-holdings.mjs
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { clean, isOdd } from "../src/lib/funds/clean.ts";
import { paperKind } from "../src/lib/funds/names.ts";
import { MOVES } from "../src/lib/funds/moves.ts";
import { packHeld } from "../src/lib/funds/pack.ts";
import { SetReader, commonest, memberOf, readerOf } from "../src/lib/funds/tables.ts";
import { eachLine, packedOf } from "../src/lib/funds/zip.ts";

const HALF = 1_800_000, LEAST_HOLDERS = 3;

/** The reports of one quarter out of the pieces of its set. */
export async function readSet(quarter, entries, have) {
  const set = new SetReader(quarter), names = entries.map((e) => e.name), told = { rows: {}, unreadRows: {} };
  for (const t of ["submission", "cover", "summary", "others", "lines"]) {
    const e = entries.find((x) => x.name === memberOf(names, t)), packed = e && packedOf(e, have);
    if (!packed) throw new Error(`the ${t} table is not whole`);
    let read = null, bad = 0, lost = "";
    await eachLine(e, packed, (l) => {
      if (!read) { read = readerOf(t, l); if (read.missing.length) lost = `the ${t} table lacks ${read.missing.join(", ")}`; return; }
      if (lost) return;
      const r = read.row(l);
      if (r) set[t === "lines" ? "line" : t](r);
    });
    if (lost) throw new Error(lost);
    bad = read?.bad() ?? 0; told.rows[t] = read?.rows() ?? 0; told.unreadRows[t] = bad;
    if (!told.rows[t] || bad > 0.005 * told.rows[t]) throw new Error(`the ${t} table is not in the expected shape: ${bad} of ${told.rows[t]} rows`);
  }
  return { set, told };
}
const share = (part, all) => (all > 0 ? part / all : null);
/** What is posted: the stocks in a fixed order, then, once the store's numbers for them are known, reports and one line a stock. */
export function shape(set) {
  const c = clean(set.reports), keys = [...set.stocks.keys()].sort();
  const stocks = keys.map((k) => { const s = set.stocks.get(k); return { c: k, n: commonest(s.names), t: commonest(s.classes), f: s.figis.size === 1 ? commonest(s.figis) : null }; });
  const isFund = new Map(stocks.map((s) => [s.c, paperKind(s.n, s.t) === "fund"]));
  const build = (ids) => {
    const no = new Map(keys.map((k, i) => [k, ids[i]])), reports = [], per = new Map();
    for (const r of [...set.reports.values()].sort((a, b) => (a.acc < b.acc ? -1 : 1))) {
      const u = c.units.get(r.acc) ?? { factor: null, why: "" }, all = [...r.pos.values()], twice = c.twice.get(r.acc), money = (p) => (u.factor == null ? null : p.val * u.factor);
      const held = all.map((p) => ({ s: no.get(p.k), pc: p.pc, sh: p.sh, val: money(p), how: p.how, odd: p.pc === 0 && isOdd(p, u.factor, c.refs.get(p.k)) }));
      // shares of the whole are the same in either unit, so they are told even where the unit is not clear
      const own = all.filter((p, i) => p.pc === 0 && !held[i].odd), worth = own.reduce((n, p) => n + p.val, 0), big = [...own].sort((a, b) => b.val - a.val || (a.k < b.k ? -1 : 1)), options = all.filter((p) => p.pc > 0).reduce((n, p) => n + p.val, 0);
      reports.push({ a: r.acc, cik: r.cik, name: r.name, state: r.state, filed: r.filed, role: r.role, lines: r.lines, stated: r.statedLines, unread: r.unread, stocks: all.filter((p) => p.pc === 0).length, value: all.length && u.factor != null ? worth * u.factor : null, unit: u.factor && [1, 1000].includes(u.factor) ? u.factor : 0, why: u.why, top10: share(big.slice(0, 10).reduce((n, p) => n + p.val, 0), worth), options: share(options, worth + options), funds: share(own.filter((p) => isFund.get(p.k)).reduce((n, p) => n + p.val, 0), worth), secret: r.secret, others: r.others.length, of: twice?.of ?? null, how: twice?.how ?? null, held: all.length ? packHeld(held).toString("base64") : null });
      if (r.role !== "first" || twice) continue;
      const bets = new Set(big.slice(0, MOVES.betTop).filter((p) => worth > 0 && p.val >= MOVES.betShare * worth).map((p) => p.k));
      for (const p of own) { const l = per.get(p.k) ?? per.set(p.k, { s: no.get(p.k), holders: 0, shares: 0, ref: c.refs.get(p.k) ?? null, bets: 0 }).get(p.k); l.holders++; l.shares += p.sh; if (bets.has(p.k)) l.bets++; }
    }
    return { reports, lines: [...per.values()].filter((l) => l.holders >= LEAST_HOLDERS).sort((a, b) => a.s - b.s), fewHolders: [...per.values()].filter((l) => l.holders < LEAST_HOLDERS).length };
  };
  const first = [...set.reports.values()].filter((r) => r.role === "first"), n = (f) => first.filter(f).length;
  const told = { managers: first.length, onlyCorrected: c.onlyCorrected, notices: [...set.reports.values()].filter((r) => r.role === "notice").length, twiceNamed: [...c.twice.values()].filter((t) => t.how === "named").length, twiceSameList: [...c.twice.values()].filter((t) => t.how === "same list").length, mended: n((r) => / though /.test(c.units.get(r.acc)?.why ?? "")), unitNotClear: n((r) => c.units.get(r.acc)?.why === "unit not clear"), unitNotChecked: n((r) => c.units.get(r.acc)?.why === "not checked"), stocks: stocks.length, unreadLines: first.reduce((x, r) => x + r.unread, 0), otherQuarters: Object.values(set.otherQuarters).reduce((x, y) => x + y, 0) };
  return { stocks, build, told };
}

/** One run against the site. `net` and the clock are handed in, so the test needs neither a network nor half an hour. */
export async function run({ get, post, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), say = console.log, halves = 9 }) {
  const until = async (from, to) => { const into = now() % HALF; if (into < from) await sleep(from - into); else if (into >= to) await sleep(HALF - into + from); };
  const turn = () => until(8 * 60_000, 9.4 * 60_000), window = () => until(0, 9.3 * 60_000);
  const last = now() + halves * HALF;
  let plan = null;
  while (!plan) {
    if (now() > last) return say("no turn came; nothing was read");
    await turn();
    const p = await get("next");
    if (p.ok !== true) throw new Error(`the site did not answer well: ${p.note ?? p.error ?? "no answer"}`);
    if (p.go) plan = p; else { say(p.why); if (p.end) return; await sleep(120_000); }
  }
  const have = [];
  for (let k = 0; k < plan.pieces.length;) {
    if (now() > last) return say(`${k} of ${plan.pieces.length} pieces read, then no more turns came; nothing is stored`);
    await turn();
    const p = await get("piece", k);
    if (p.bytes) { have.push({ from: plan.pieces[k].from, bytes: p.bytes }); k++; continue; }
    if (p.ok !== true) throw new Error(`piece ${k}: ${p.why ?? p.note ?? p.error ?? "no answer"}`);
    say(p.why); if (p.end) return; await sleep(60_000);
  }
  say(`${plan.quarter}: ${have.length} pieces, ${have.reduce((n, h) => n + h.bytes.length, 0)} bytes`);
  const { set, told: rows } = await readSet(plan.quarter, plan.entries, have);
  have.length = 0;
  const { stocks, build, told } = shape(set), send = async (what, body) => { await window(); const r = await post(what, plan.quarter, gzipSync(JSON.stringify(body))); if (r.ok !== true) throw new Error(`${what}: ${r.why ?? r.error ?? r.note ?? "no answer"}`); return r; };
  const ids = [];
  for (let i = 0; i < stocks.length; i += 5000) ids.push(...(await send("stocks", stocks.slice(i, i + 5000))).s);
  const { reports, lines, fewHolders } = build(ids);
  // parts of at most 2 MB of packed positions, or 500 reports
  for (let i = 0; i < reports.length;) { let n = 0, size = 0; while (i + n < reports.length && n < 500 && (n === 0 || size + (reports[i + n].held?.length ?? 0) < 2_000_000)) size += reports[i + n++].held?.length ?? 0; await send("reports", reports.slice(i, i + n)); i += n; }
  for (let i = 0; i < lines.length; i += 5000) await send("lines", lines.slice(i, i + 5000));
  const packed = reports.reduce((n, r) => n + (r.held ? Buffer.byteLength(r.held, "base64") : 0), 0), all = { reports: reports.length, stockLines: lines.length, ...told, ...rows, fewHolders, packedBytes: packed };
  const end = await send("finish", all);
  say(JSON.stringify({ quarter: plan.quarter, usable: end.usable, linesApart: end.linesApart, ...all }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = "https://pulse-desk-kappa-two.vercel.app/api/jobs", headers = { Authorization: `Bearer ${process.env.CRON_SECRET ?? ""}`, "User-Agent": "github-actions-fund-holdings" };
  const json = async (r) => { try { return await r.json(); } catch { return { ok: false, error: `HTTP ${r.status}` }; } };
  const call = async (url, init) => { try { return await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) }); } catch (e) { return new Response(JSON.stringify({ ok: false, error: `no answer (${e?.name ?? "error"})` })); } };
  const retry = async (f) => { for (let i = 0; ; i++) { const r = await f(); if (r.ok === true || r.bytes || i === 2) return r; if (r.note !== "outside the database window" && !/no answer|HTTP 5/.test(r.error ?? "")) return r; await new Promise((x) => setTimeout(x, 20_000)); } };
  await run({
    get: (what, n) => retry(async () => { const r = await call(`${base}?fund=${what}${n === undefined ? "" : `&n=${n}`}`, { headers }); return r.headers.get("content-type") === "application/octet-stream" ? { bytes: new Uint8Array(await r.arrayBuffer()) } : json(r); }),
    post: (what, quarter, body) => retry(async () => json(await call(`${base}?fund=${what}&quarter=${quarter}`, { method: "POST", headers, body }))),
  }).catch((e) => { console.log(`::error::${e.message}`); process.exitCode = 1; });
}
