// buys2 (accurate BUY ratings, round 2, 2026-12-27): do company figures as filed pick stocks that beat SPY and any other
// liquid company over 60, 120 and 250 sessions, after costs? Registers 2026-12-27-buys2-revenue-acceleration-buy,
// -quality-value-buy and -traded-close-addendum, all written before this script. GitHub Actions only
// (.github/workflows/buys2-run.yml); no market-data or SEC host is asked; raw rows stay in the runner and are deleted.
//
//   ... scripts/buys2.mjs counts <out>    coverage and names, by year; reads no return
//   ... scripts/buys2.mjs score <out>     the revenue entry's one scoring; stops unless research/buys2/counts.json is in
//   ... scripts/buys2.mjs quality <out>   the quality-value entry: stops with the coverage table while its trigger is not met
//   LEARN_SMOKE=1 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as J from "../src/lib/learn/fund-join.ts";
import * as B from "../src/lib/learn/buys2.ts";
import { historyFigures } from "../src/lib/filings/history.ts";
import { besideVerdict, DOUBT_ID, doubtsOf } from "../src/lib/sig20/doubt.ts";
import { rowsFromJson } from "../src/lib/revgrowth-history.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { universe as listed } from "../src/lib/universe-data.ts";
import * as I from "../src/lib/buys10/inputs.ts";
import * as Y from "../src/lib/buys10/ready.ts";
import { wholeRegisterFamily } from "../src/lib/ratings5/edge.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { assemble } from "./learn3.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const PARTS = process.env.LEARN_PARTS ?? "buys2-parts";
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const COUNTS = here("../research/buys2/counts.json");
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const K = B.B2;

function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

// ------------------------------------------------------------------ data
/** First session strictly after a calendar day. */
const after = (master, day) => { const m = X.onOrAfter(master, day); return master[m] === day ? m + 1 : m; };

export function load() {
  const pre = SMOKE ? null : X.readParts(PARTS);
  const S = SMOKE ? assemble(true) : assemble(true, pre, { versions: [4] });
  const { panel, stores } = S;
  const { master } = panel;
  // companies: the filings store's symbols (stocks and ADRs only), with their CIK
  const cikOf = new Map();
  if (SMOKE) panel.series.forEach((s, i) => cikOf.set(X.norm(s.id), String(i + 1)));
  else for (const r of stores.fl) if (r.symbol && r.cik) cikOf.set(X.norm(r.symbol), String(Number(r.cik)));
  // later-split factor by day (the addendum): the export's factors where it has the series, else the chart's splits
  const splits = new Map();
  for (const x of stores.c5) {
    if (x.foreign || !x.sf || !x.d?.length) continue;
    const a = [];
    x.d.forEach((dn, i) => { const f = Number(x.sf[i]); if (f > 0 && f !== 1) a.push([X.dayOfNo(dn), f]); });
    splits.set(X.norm(x.s), a);
  }
  if (!SMOKE) for (const s of panel.series) {
    const id = X.norm(s.id);
    if (splits.has(id)) continue;
    const a = [];
    try {
      const res = JSON.parse(readFileSync(`${CACHE}cheap-stocks-yahoo-${s.id}.json`, "utf8"))?.chart?.result?.[0];
      const off = Number(res?.meta?.gmtoffset ?? 0);
      for (const q of Object.values(res?.events?.splits ?? {})) { const f = Number(q.numerator) / Number(q.denominator); if (f > 0 && Number.isFinite(f) && f !== 1) a.push([new Date((Number(q.date) + off) * 1000).toISOString().slice(0, 10), f]); }
    } catch { /* no chart file: no stored split */ }
    splits.set(id, a);
  }
  // revenue rows by CIK
  const rev = new Map();
  let revRows = 0;
  if (SMOKE) {
    const R = W.rng(11);
    for (const cik of cikOf.values()) {
      const a = [];
      for (let m = 40 + Math.floor(R() * 60); m < master.length; m += 63) a.push({ t: `${master[m]}T21:00:00Z`, cls: R() > 0.2 ? "ok" : "lumpy", grow: R() - 0.3, pace: R() > 0.6 ? "speeding up" : "mixed", x: Float64Array.from({ length: 12 }, () => R()) });
      rev.set(cik, { stopped: R() > 0.5, rows: a }); revRows += a.length;
    }
  } else {
    const files = readdirSync(PARTS).filter((f) => /^rg-\d+\.json\.gz$/.test(f)).sort();
    if (files.length !== 32) throw new Error(`${files.length} of 32 revenue groups: the run stops with no result`);
    for (const f of files) for (const c of rowsFromJson(gunzipSync(readFileSync(`${PARTS}/${f}`)).toString("utf8"))) {
      rev.set(String(Number(c.cik)), { stopped: c.stopped, rows: c.rows.map((r) => ({ t: r.t, cls: r.cls, small: r.small, grow: r.grow, pace: r.pace, x: r.x })) });
      revRows += c.rows.length;
    }
  }
  for (const c of rev.values()) c.at = c.rows.map((row) => ({ m: after(master, row.t.slice(0, 10)), row })).sort((a, b) => a.m - b.m || (a.row.t < b.row.t ? -1 : 1));
  // figures by symbol (the quality-value entry)
  const figs = new Map();
  let figCompanies = 0;
  // ... from the one store the history-source addendum names, once it is there; until then the 2018-on export, for the
  // coverage table only (it holds no levels, so the trigger cannot be met from it)
  const fh = SMOKE ? [] : readdirSync(PARTS).filter((f) => /^fh-\d+\.jsonl\.gz$/.test(f)).sort();
  for (const f of fh) for (const line of gunzipSync(readFileSync(`${PARTS}/${f}`)).toString("utf8").split("\n")) {
    if (!line) continue;
    const c = JSON.parse(line);
    figCompanies++;
    if (c.symbol) figs.set(X.norm(c.symbol), c.rows.map((r) => [after(master, r[0]), historyFigures(r), r[0]]));
  }
  if (!fh.length) for (const r of stores.fl) {
    if (!r.symbol || !r.entry_session) continue;
    const id = X.norm(r.symbol);
    if (!figs.has(id)) figs.set(id, []);
    figs.get(id).push([X.onOrAfter(master, r.entry_session), r.f ?? {}, r.accepted_at ?? r.filed ?? ""]);
  }
  for (const a of figs.values()) a.sort((p, q) => p[0] - q[0] || (p[2] < q[2] ? -1 : 1));
  // SPY price only, for the figure printed beside the main one
  let spyRaw = null;
  if (!SMOKE) for (const f of ["xasset-yahoo-SPY.json", "cheap-stocks-yahoo-SPY.json"]) { // never the below-line file: its closes are dividend-adjusted (the first scoring printed it here by mistake)
    const b = T.yahooBars(`${CACHE}${f}`, false);
    if (b) { const at = new Map(b.d.map((d, i) => [d, b.c[i]])); spyRaw = Float64Array.from(master, (d) => at.get(d) ?? NaN); break; }
  }
  log(`panel ${panel.series.length} series; filings companies ${cikOf.size}; revenue rows ${revRows} of ${rev.size} filers`);
  return { S, panel, stores, cikOf, splits, rev, revRows, figs, figCompanies, figSource: fh.length ? "filing_history" : "filings export (2018 on, no levels)", spyRaw };
}

/** Every decision date's tradable companies: { m, day, names: [{ s, t, id, traded }] }, and how the two $5 floors differ. */
export function universe(D, from = K.discoveryFrom) {
  const { panel, cikOf, splits } = D;
  const { series, master } = panel;
  const floor = new Map(); // year -> [tradable, under $5 on today's basis but tradable, over $5 on today's basis but not as traded]
  const companies = series.filter((s) => cikOf.has(X.norm(s.id)));
  for (const s of companies) {
    // product of the split factors dated after each session
    const sp = (splits.get(X.norm(s.id)) ?? []).slice().sort((a, b) => (a[0] < b[0] ? 1 : -1));
    s.later = new Float64Array(s.d.length);
    let k = 0, f = 1;
    for (let i = s.d.length - 1; i >= 0; i--) { while (k < sp.length && sp[k][0] > s.d[i]) f *= sp[k++][1]; s.later[i] = f; }
  }
  const dates = [];
  for (let m = W.WINDOW - 1; m < master.length; m += K.step) {
    if (master[m] < from) continue;
    const names = [], y = master[m].slice(0, 4), fl = floor.get(y) ?? [0, 0, 0];
    for (const s of companies) {
      const t = s.at[m];
      if (t < W.WINDOW - 1 || s.mi[t - (W.WINDOW - 1)] < m - (W.WINDOW - 1) - 10) continue;
      if (T.medianDollarVol(s, t) < K.minDollarVol) continue;
      const traded = s.c[t] * s.later[t];
      if (traded < K.minClose) { if (s.c[t] >= K.minClose) fl[2]++; continue; }
      fl[0]++; if (s.c[t] < K.minClose) fl[1]++;
      names.push({ s, t, id: X.norm(s.id), traded });
    }
    floor.set(y, fl);
    dates.push({ m, day: master[m], names });
  }
  log(`decision dates ${dates.length}, ${dates[0]?.day} to ${dates.at(-1)?.day}; tradable company-dates ${dates.reduce((a, d) => a + d.names.length, 0)}`);
  return { dates, floor, companies: companies.length };
}

const revAt = (D, id, m) => { const c = D.rev.get(D.cikOf.get(id)); return c ? B.newestAt(c.at, m, K.revMaxAge)?.row ?? null : null; };

/** The stored rows with sales of a doubtful shape (2026-12-28-sig20-quality-value-doubtful-rows-addendum): per company its marks, and the counts by the year filed. */
export function doubtfulRows(D) {
  const marks = new Map(), years = new Map();
  for (const [id, rows] of D.figs) {
    const why = doubtsOf(rows.map((r) => ({ end: r[1].xbrl_end, sales: r[1].ttm_rev })));
    if (why.some(Boolean)) marks.set(id, why);
    rows.forEach((r, i) => {
      const y = String(r[2]).slice(0, 4), c = years.get(y) ?? { rows: 0, doubtful: 0, companies: new Set(), byCheck: {} };
      c.rows++;
      if (why[i]) { c.doubtful++; c.companies.add(id); c.byCheck[why[i]] = (c.byCheck[why[i]] ?? 0) + 1; }
      years.set(y, c);
    });
  }
  return { marks, companies: marks.size, byYear: [...years].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([year, c]) => ({ year, rows: c.rows, doubtful: c.doubtful, companies: c.companies.size, byCheck: c.byCheck })) };
}

/** QUALITY and VALUE scores of a date's names. `doubt`: the marks of doubtfulRows; a figure whose newest row is marked is not known, and no older row stands in for it. */
export function scores(D, d, { clean = false, sales = false, doubt = null } = {}) {
  const qn = B.QUALITY.map((x) => x[0]), vn = B.VALUE.map((x) => x[0]);
  const all = [...qn, ...vn];
  const vals = all.map(() => []);
  for (const n of d.names) {
    const out = new Float64Array(all.length + 1).fill(NaN);
    const rows = D.figs.get(n.id) ?? [];
    J.pickFund(rows, d.m, all, K.figMaxAge, out, 0, "per-input");
    const marked = doubt?.get(n.id);
    if (marked) {
      const from = new Float64Array(all.length).fill(NaN);
      J.pickFund(rows.map((r, i) => [r[0], Object.fromEntries(all.map((k) => [k, r[1][k] == null || !Number.isFinite(Number(r[1][k])) ? null : i]))]), d.m, all, K.figMaxAge, from, 0, "per-input");
      from.forEach((i, q) => { if (Number.isFinite(i) && marked[i]) out[q] = NaN; });
    }
    // shares with their own date: from the newest row that carries both
    let cap = NaN;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i][0] > d.m) continue;
      if (d.m - rows[i][0] > K.figMaxAge) break;
      const f = rows[i][1];
      if (typeof f.shares_out === "number" && f.shares_out > 0 && typeof f.shares_at === "string") {
        let k = 1;
        for (const [day, x] of D.splits.get(n.id) ?? []) if (day > f.shares_at) k *= x;
        // clean (described only, 2026-12-28-buys10-quality-value-readiness-addendum (c)): no market value on a share count over 400 days old
        if (marked?.[i]) break;
        cap = clean && I.daysBetween(f.shares_at, d.day) > 400 ? NaN : n.s.c[n.t] * f.shares_out * k;
        break;
      }
    }
    if (clean) {
      // ... and a stock split between the two share counts is not shares issued
      const q = qn.indexOf("share_chg_12m");
      for (let i = rows.length - 1; i >= 0 && Number.isFinite(out[q]); i--) {
        const [m, f] = rows[i];
        if (m > d.m || typeof f.share_chg_12m !== "number") continue;
        if (typeof f.shares_at === "string") out[q] = I.splitFreeShareChange(out[q], f.shares_at, D.splits.get(n.id) ?? []);
        break;
      }
    }
    if (sales) {
      // ... and sales that hold only part of the sales are no figure (2026-12-28-buys10-quality-value-part-sales-addendum)
      const of = (k) => all.indexOf(k), r = of("ttm_rev");
      if (I.salesTooSmall(out[r], out[of("ttm_cfo")], out[of("ttm_ni")])) out[r] = out[of("gross_prof")] = NaN;
    }
    qn.forEach((_, q) => vals[q].push(Number.isFinite(out[q]) ? out[q] : null));
    vn.forEach((_, q) => { const x = out[qn.length + q]; vals[qn.length + q].push(Number.isFinite(x) && cap > 0 ? x / cap : null); });
  }
  return {
    quality: B.scoreOf(vals.slice(0, qn.length), B.QUALITY.map((x) => x[1])),
    value: B.scoreOf(vals.slice(qn.length), B.VALUE.map((x) => x[1])),
    have: vals.map((v) => v.filter((x) => x != null).length), inputs: all, vals,
  };
}

// ------------------------------------------------------------------ outcomes
function outcomes(D) {
  const { spy, master } = D.panel;
  const tally = {};
  for (const h of [20, ...K.horizons]) tally[h] = { ok: 0, jump: 0, ended: 0, open: 0 };
  /** Net of costs against SPY (and SPY without dividends); null when the window is left out. */
  const net = (n, m, h) => {
    const { s, t } = n, u = t + h, c = tally[h];
    if (m + h >= master.length) { c.open++; return null; }
    if (u >= s.c.length || s.mi[u] < 0 || s.mi[u] - m > h + 3) { c.ended++; return null; }
    for (let i = t + 1; i <= u; i++) { const x = s.c[i] / s.c[i - 1]; if (x > K.jump || x < 1 / K.jump) { c.jump++; return null; } }
    const e = s.mi[u], r = s.c[u] / s.c[t] - 1 - K.cost;
    c.ok++;
    return { net: r - (spy.c[e] / spy.c[m] - 1), raw: D.spyRaw && D.spyRaw[e] > 0 && D.spyRaw[m] > 0 ? r - (D.spyRaw[e] / D.spyRaw[m] - 1) : null };
  };
  return { net, tally, spyOver: (m, h) => (m + h < master.length ? spy.c[m + h] / spy.c[m] - 1 : null) };
}

/** One arm over the dates: per date the BUYs' mean net, the base's, and what else is reported. `is(d)` -> booleans per name. */
function readArm(U, O, h, is, baseIs = null) {
  const out = [];
  for (const d of U.dates) {
    if (!O.cache.has(h)) O.cache.set(h, new Map());
    const mem = O.cache.get(h);
    let xs = mem.get(d.m);
    if (!xs) mem.set(d.m, (xs = d.names.map((n) => O.net(n, d.m, h))));
    const flag = is(d), base = baseIs ? baseIs(d) : null;
    const buy = [], all = [], raw = [];
    xs.forEach((x, i) => { if (!x) return; if (!base || base[i]) all.push(x.net); if (flag[i]) { buy.push(x.net); if (x.raw != null) raw.push(x.raw); } });
    if (buy.length < K.minBuys || all.length < K.minBase) continue;
    out.push({ m: d.m, day: d.day, spy: O.spyOver(d.m, h), n: buy.length, nb: all.length, d: mean(buy), raw: raw.length ? mean(raw) : null, g: mean(buy) - mean(all), hits: buy.filter((x) => x > 0).length, baseHits: all.filter((x) => x > 0).length });
  }
  return out;
}

function periodOf(ds, h, which, master) {
  return ds.filter((d) => (which === "disc" ? d.day >= K.discoveryFrom && d.m + h < master.length && master[d.m + h] <= K.discoveryTo : d.day >= K.confirmFrom));
}

function statOf(ds, h, U, which) {
  const from = which === "disc" ? K.discoveryFrom : K.confirmFrom;
  const firstM = U.dates.find((d) => d.day >= from)?.m ?? 0;
  const st = (key) => B.blockStat(B.blockMeans(ds.filter((d) => d[key] != null).map((d) => ({ m: d.m, v: d[key] })), h, firstM));
  const n = ds.reduce((a, d) => a + d.n, 0), nb = ds.reduce((a, d) => a + d.nb, 0);
  return { dates: ds.length, buys: n, buysPerDate: r4(ds.length ? n / ds.length : null), from: ds[0]?.day ?? null, to: ds.at(-1)?.day ?? null, hit: r4(n ? ds.reduce((a, d) => a + d.hits, 0) / n : null), baseHit: r4(nb ? ds.reduce((a, d) => a + d.baseHits, 0) / nb : null), d: st("d"), g: st("g"), raw: st("raw"), spy: mean(ds.map((d) => d.spy).filter((x) => x != null)) };
}
const tidyStat = (s) => ({ blocks: s.blocks, mean: r6(s.mean), t: r4(s.t), p: r6(s.p), firstHalf: r6(s.firstHalf), secondHalf: r6(s.secondHalf) });
const tidy = (x) => ({ ...x, spy: r6(x.spy), d: tidyStat(x.d), g: tidyStat(x.g), raw: tidyStat(x.raw) });

export async function m6Cells(own) {
  if (SMOKE) return Array.from({ length: 700 }, (_, i) => ({ registerId: `smoke-${i}`, p: 1 }));
  // as scripts/ratings5.mjs m6Cells: the edge ledger's cells, and one p = 1 cell for every other entry tried
  const entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import("../src/lib/test-ledger.ts");
  const edgeCells = await (await import("./edge-ledger.mjs")).family();
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const cells = edgeCells.map((c) => ({ registerId: c.registerId, p: c.p }));
  for (const e of entries) {
    let v = "see results file";
    try { v = (await verdictFor(e.id, entries)).verdict; } catch { /* counted as tried */ }
    if (NOT_TRIED.has(v) || inEdge.has(e.id) || e.id === "2026-12-14-m6-register-wide-fdr" || own.includes(e.id)) continue;
    cells.push({ registerId: e.id, p: 1 });
  }
  return cells;
}

async function judge(id, D, U, arms, otherCells, outName, outDir, extra, beside = null) {
  const O = { ...outcomes(D), cache: new Map() };
  const { master } = D.panel;
  const cellsOf = (which, name) => which.flatMap(([arm, is]) => K.horizons.map((h) => {
    const ds = readArm(U, O, h, is);
    const disc = statOf(periodOf(ds, h, "disc", master), h, U, "disc"), conf = statOf(periodOf(ds, h, "conf", master), h, U, "conf");
    log(`${name}${arm} h=${h}: discovery g ${JSON.stringify(tidyStat(disc.g))}; confirmation d ${JSON.stringify(tidyStat(conf.d))} g ${JSON.stringify(tidyStat(conf.g))}`);
    return { arm, h, disc, conf, cell: { arm, h, discG: disc.g, confD: conf.d, confG: conf.g } };
  }));
  const cells = cellsOf(arms, "");
  const m6 = await m6Cells([B.IDS2.revenue, B.IDS2.quality]);
  const judged = (cells) => {
    const own = [...cells.map((c) => ({ label: `${c.arm} ${c.h}`, p: B.cellP(c.cell) })), ...Array.from({ length: otherCells }, (_, i) => ({ label: `other ${i}`, p: 1 }))];
    const fam = wholeRegisterFamily(m6, own);
    const out = cells.map((c, i) => ({ arm: c.arm, h: c.h, ...B.cellVerdict(c.cell, fam.adjusted[i]), bhAdjusted: r6(fam.adjusted[i]), discovery: tidy(c.disc), confirmation: tidy(c.conf) }));
    return { fam, out, verdict: out.some((c) => c.verdict === "passed") ? (out.every((c) => c.verdict === "passed") ? "passed" : "passed in part") : out.every((c) => c.verdict === "too few to tell") ? "too few to tell" : "did not pass" };
  };
  const { fam, out, verdict } = judged(cells);
  const res = {
    registerId: id, entrySha256: entryHash(id), smoke: SMOKE, generatedAt: new Date().toISOString(), verdict,
    data: { exportVersions: D.S.rep.exportVersions, companies: U.companies, decisionDates: U.dates.length, from: U.dates[0]?.day, to: U.dates.at(-1)?.day, lastClose: master.at(-1), revenueRows: D.revRows },
    cells: out, family: { m: fam.m, bar: fam.bar }, described: extra ? extra(O, cells) : null, windows: O.tally,
  };
  if (beside) {
    // the same test read a second time, after and apart from the verdict above, which it cannot change
    const again = judged(cellsOf(beside.arms, `${beside.name}: `));
    res[beside.key] = { registerId: beside.id, ...beside.counts, verdict: again.verdict, cells: again.out, ...besideVerdict(out, again.out) };
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/${outName}.json`, JSON.stringify(res));
  log(`${id}: ${verdict}`);
  for (const c of out) log(`  ${c.arm} ${c.h}: ${c.verdict}: ${c.why}`);
}

// ------------------------------------------------------------------ steps
function counts(outDir) {
  const D = load(), U = universe(D);
  const years = new Map();
  for (const d of U.dates) {
    const y = d.day.slice(0, 4);
    const c = years.get(y) ?? { dates: 0, names: 0, rev: 0, ok: 0, buys: 0, buyDates: 0, quality: 0, value: 0, have: null, inputs: null };
    c.dates++; c.names += d.names.length;
    let b = 0;
    for (const n of d.names) { const r = revAt(D, n.id, d.m); if (r) { c.rev++; if (r.cls === "ok") c.ok++; if (B.isAcceleration(r)) b++; } }
    c.buys += b; if (b >= K.minBuys) c.buyDates++;
    const s = scores(D, d);
    c.quality += s.quality.filter((x) => x != null).length; c.value += s.value.filter((x) => x != null).length;
    c.inputs = s.inputs; c.have = s.have.map((x, i) => x + (c.have?.[i] ?? 0));
    years.set(y, c);
  }
  const byYear = [...years].map(([year, c]) => ({ year, dates: c.dates, companiesPerDate: r4(c.names / c.dates), revenueRow: r4(c.rev / c.names), okRow: r4(c.ok / c.names), buysPerDate: r4(c.buys / c.dates), datesWithEnoughBuys: c.buyDates, quality: r4(c.quality / c.names), value: r4(c.value / c.names), inputs: Object.fromEntries(c.inputs.map((k, i) => [k, r4(c.have[i] / c.names)])) }));
  const spot = {};
  for (const [id, day] of [["NVDA", "2016-01-04"], ["AAPL", "2015-01-02"], ["TSLA", "2018-01-02"], ["GE", "2018-01-02"]]) {
    const s = D.panel.series.find((x) => X.norm(x.id) === id), i = s?.d.indexOf(day) ?? -1;
    spot[`${id} ${day}`] = i >= 0 && s.later ? { onTodaysBasis: r4(s.c[i]), asTraded: r4(s.c[i] * s.later[i]) } : null;
  }
  const inFilings = D.panel.series.filter((s) => D.cikOf.has(X.norm(s.id))).length;
  const res = {
    generatedAt: new Date().toISOString(), smoke: SMOKE, registers: Object.values(B.IDS2).map((id) => ({ id, sha256: entryHash(id) })),
    panel: { series: D.panel.series.length, companies: inFilings, notInFilingsStore: D.panel.series.length - inFilings, lastClose: D.panel.master.at(-1) },
    figureSource: D.figSource, revenueRows: D.revRows, revenueFilers: D.rev.size, byYear, floor: [...U.floor].map(([year, [n, a, b]]) => ({ year, tradable: n, underFiveTodayButTradedOver: a, overFiveTodayButTradedUnder: b })), spot,
    qualityTrigger: B.qualityTrigger(byYear.map((x) => ({ year: x.year, quality: x.quality ?? 0, value: x.value ?? 0 }))), returnsRead: false,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/buys2-counts.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
}

async function score(outDir) {
  if (!SMOKE && !existsSync(COUNTS)) throw new Error("research/buys2/counts.json is missing: counts come before returns");
  const D = load(), U = universe(D);
  if (!SMOKE) {
    const kept = JSON.parse(readFileSync(COUNTS, "utf8"));
    const now = U.dates.filter((d) => d.day <= "2025-12-31").reduce((a, d) => a + d.names.length, 0);
    const was = kept.floor.filter((x) => x.year <= "2025").reduce((a, x) => a + x.tradable, 0);
    if (Math.abs(now / was - 1) > 0.01) throw new Error(`tradable company-dates to 2025 are ${now}, the committed count is ${was}: the run stops with no result`);
  }
  const memo = new Map();
  const rowsOf = (d) => { let r = memo.get(d.m); if (!r) memo.set(d.m, (r = d.names.map((n) => revAt(D, n.id, d.m)))); return r; };
  const buy = (floor, pace) => (d) => rowsOf(d).map((r) => Boolean(r && B.isAcceleration(r, floor, pace)));
  await judge(B.IDS2.revenue, D, U, [["revenue speeding up", buy(K.growFloor, "speeding up")]], 9, "revenue", outDir, (O) => {
    const { master } = D.panel;
    const both = (h, is, baseIs) => { const ds = readArm(U, O, h, is, baseIs); return { discovery: tidy(statOf(periodOf(ds, h, "disc", master), h, U, "disc")), confirmation: tidy(statOf(periodOf(ds, h, "conf", master), h, U, "conf")) }; };
    const okBase = (d) => rowsOf(d).map((r) => r?.cls === "ok");
    const topTen = (d) => {
      const r = rowsOf(d), a = r.map((x, i) => [x && B.isAcceleration(x) ? x.x[0] - x.x[2] : null, i]).filter((x) => x[0] != null).sort((p, q) => q[0] - p[0]).slice(0, 10);
      const f = new Array(r.length).fill(false); for (const [, i] of a) f[i] = true; return f;
    };
    const variants = {};
    for (const h of [20, ...K.horizons]) variants[h] = {
      ...(h === 20 ? { rule: both(h, buy(K.growFloor, "speeding up")) } : {}),
      againstOkRowsOnly: both(h, buy(K.growFloor, "speeding up"), okBase), floor0: both(h, buy(0, "speeding up")), floor25: both(h, buy(0.25, "speeding up")),
      slowing: both(h, buy(K.growFloor, "slowing")), fastestTen: both(h, topTen),
    };
    const byYear = {};
    for (const h of K.horizons) {
      const y = new Map();
      for (const d of readArm(U, O, h, buy(K.growFloor, "speeding up"))) { const a = y.get(d.day.slice(0, 4)) ?? []; a.push(d); y.set(d.day.slice(0, 4), a); }
      byYear[h] = [...y].map(([year, a]) => ({ year, dates: a.length, d: r6(mean(a.map((x) => x.d))), g: r6(mean(a.map((x) => x.g))) }));
    }
    // survivorship, from the filings alone
    const priced = new Set([...D.cikOf].filter(([id]) => D.panel.series.some((s) => X.norm(s.id) === id)).map(([, c]) => c));
    const sv = { buy: [0, 0, 0], ok: [0, 0, 0] };
    for (const [cik, c] of D.rev) for (const r of c.rows) {
      if (r.cls !== "ok" || r.t < K.discoveryFrom) continue;
      for (const k of B.isAcceleration(r) ? ["ok", "buy"] : ["ok"]) { sv[k][0]++; if (c.stopped) sv[k][1]++; if (!priced.has(cik)) sv[k][2]++; }
    }
    const share = ([n, s, p]) => ({ companyQuarters: n, laterStoppedFiling: r4(s / n), noPriceSeries: r4(p / n) });
    return { variants, byYear, survivorship: { buyPattern: share(sv.buy), everyOkQuarter: share(sv.ok) } };
  });
}

async function quality(outDir) {
  if (SMOKE) throw new Error("the made-up runs of this step are scripts/buys10.mjs proof");
  const D = load(), dry = existsSync(`${PARTS}/fh-dry.json`) ? JSON.parse(readFileSync(`${PARTS}/fh-dry.json`, "utf8")) : null;
  await qualityOn(D, outDir, dry);
}

/** The registered quality-value run on loaded data. `dry`: what the history reader says of itself at the export (filings=history-dry). Returns what stopped it, or null when it scored. */
export async function qualityOn(D, outDir, dry, { described = true } = {}) {
  const U = universe(D);
  const memo = new Map();
  const at = (d) => { let s = memo.get(d.m); if (!s) memo.set(d.m, (s = scores(D, d))); return s; };
  const years = new Map();
  for (const d of U.dates) { const c = years.get(d.day.slice(0, 4)) ?? [0, 0, 0], s = at(d); c[0] += d.names.length; c[1] += s.quality.filter((x) => x != null).length; c[2] += s.value.filter((x) => x != null).length; years.set(d.day.slice(0, 4), c); }
  const cov = [...years].map(([year, [n, q, v]]) => ({ year, quality: r4(q / n) ?? 0, value: r4(v / n) ?? 0 }));
  // the registered trigger, and (register 2026-12-28-buys10-quality-value-readiness-addendum) a history that has finished loading
  const ready = Y.readyToScore({ source: D.figSource, exported: D.figCompanies, dry, trigger: B.qualityTrigger(cov) });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/quality-coverage.json`, JSON.stringify({ registerId: B.IDS2.quality, generatedAt: new Date().toISOString(), smoke: SMOKE, source: D.figSource, met: ready.go, why: ready.why, history: dry, exported: D.figCompanies, byYear: cov }));
  log(`quality-value ${ready.go ? "may score" : `does NOT score: ${ready.why.join("; ")}`}: ${JSON.stringify(cov)}`);
  if (!ready.go) return ready.why;
  const q = (d) => B.topShare(at(d).quality, K.topShare), v = (d) => B.topShare(at(d).value, K.topShare);
  const both = (d) => { const a = B.topShare(at(d).quality, K.bothShare), b = B.topShare(at(d).value, K.bothShare); return a.map((x, i) => x && b[i]); };
  const arms = [["quality", q], ["value", v], ["quality and value", both]];
  const failed = JSON.parse(readFileSync(here("../research/buys3/failed.json"), "utf8"));
  // the described readings with input faults taken out (the two buys10 addenda)
  const without = (opts) => {
    const m = new Map(), of = (d) => { let s = m.get(d.m); if (!s) { const { quality, value } = scores(D, d, opts); m.set(d.m, (s = { quality, value })); } return s; };
    return [["quality", (d) => B.topShare(of(d).quality, K.topShare)], ["value", (d) => B.topShare(of(d).value, K.topShare)], ["quality and value", (d) => { const a = B.topShare(of(d).quality, K.bothShare), b = B.topShare(of(d).value, K.bothShare); return a.map((x, i) => x && b[i]); }]];
  };
  const { marks, ...doubtCounts } = doubtfulRows(D);
  log(`rows with doubtful sales by year filed: ${JSON.stringify(doubtCounts)}`);
  const signs = [...B.QUALITY, ...B.VALUE];
  const alone = (i) => (d) => B.topShare(at(d).vals[i].map((x) => (x == null ? null : x * signs[i][1])), K.topShare);
  const revUp = (d) => { const b = both(d); return d.names.map((n, i) => b[i] && Boolean(B.isAcceleration(revAt(D, n.id, d.m) ?? {}))); };
  const sectorOf = new Map([...cheapUniverse.markets, ...listed.markets].map((x) => [X.norm(x.s), x.sec || "not given"]));
  await judge(B.IDS2.quality, D, U, arms, 3, "quality", outDir, (O, cells) => ({
    ...(!described ? {} : (() => {
      const { master } = D.panel, conf = (h, is, baseIs) => { const ds = readArm(U, O, h, is, baseIs); return { discovery: tidy(statOf(periodOf(ds, h, "disc", master), h, U, "disc")), confirmation: tidy(statOf(periodOf(ds, h, "conf", master), h, U, "conf")) }; };
      const each = (f) => Object.fromEntries(K.horizons.map((h) => [h, f(h)]));
      const sectors = [...new Set(sectorOf.values())].sort();
      return {
        splitAndOldSharesTakenOut: Object.fromEntries(without({ clean: true }).map(([k, is]) => [k, each((h) => conf(h, is))])),
        partSalesTakenOutToo: Object.fromEntries(without({ clean: true, sales: true }).map(([k, is]) => [k, each((h) => conf(h, is))])),
        eachInputAlone: Object.fromEntries(signs.map(([k], i) => [k, each((h) => conf(h, alone(i)))])),
        bothWithRevenueSpeedingUp: each((h) => conf(h, revUp)),
        gapByYear: Object.fromEntries(arms.map(([k, is]) => [k, each((h) => { const y = new Map(); for (const d of readArm(U, O, h, is)) { const a = y.get(d.day.slice(0, 4)) ?? y.set(d.day.slice(0, 4), []).get(d.day.slice(0, 4)); a.push(d.g); } return Object.fromEntries([...y].map(([year, a]) => [year, r6(mean(a))])); })])),
        // each sector's BUYs against that sector's own companies, every date in one mean
        gapBySector: Object.fromEntries(arms.map(([k, is]) => [k, each((h) => Object.fromEntries(sectors.map((sec) => {
          let b = 0, nb = 0, a = 0, na = 0;
          for (const d of U.dates) { if (d.day < K.confirmFrom) continue; const f = is(d), xs = O.cache.get(h).get(d.m); xs.forEach((x, i) => { if (!x || sectorOf.get(d.names[i].id) !== sec) return; a += x.net; na++; if (f[i]) { b += x.net; nb++; } }); }
          return [sec, nb >= 100 ? { buys: nb, gap: r6(b / nb - a / na) } : { buys: nb, gap: null }];
        })))])),
      };
    })()),
    sessions20: Object.fromEntries(arms.map(([k, is]) => { const ds = readArm(U, O, 20, is); return [k, { discovery: tidy(statOf(periodOf(ds, 20, "disc", D.panel.master), 20, U, "disc")), confirmation: tidy(statOf(periodOf(ds, 20, "conf", D.panel.master), 20, U, "conf")) }]; })),
    // described beside every cell: how far failed companies missing from the prices could move it (buys3's bound), and the smallest true gain this cell would have called
    besideEachCell: cells.map((c) => ({ arm: c.arm, h: c.h, failedCompanies: Y.boundOf(c.h, c.conf.d.mean, c.conf.g.mean, c.conf.spy, K.cost, failed.horizons[c.h].groups.all), couldSee: { vsSpy: Y.smallestGain(c.conf.d), vsOthers: Y.smallestGain(c.conf.g) } })),
  }), { id: DOUBT_ID, key: "doubtfulRowsLeftOut", name: "doubtful rows left out", arms: without({ doubt: marks }), counts: doubtCounts });
  return null;
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "counts") counts(a ?? "buys2-out");
else if (mode === "score") await score(a ?? "buys2-out");
else if (mode === "quality") await quality(a ?? "buys2-out");
else throw new Error("mode is one of counts, score, quality");
