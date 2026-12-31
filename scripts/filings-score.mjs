// Scores the registered filings tests (research/register.json family filings-2026-12-14) ONCE, in GitHub Actions,
// on the site's filings export and the encrypted price export (builder/models6-data). Asks no market-data host.
//
//   FILINGS_EXPORT=<dir of part-N.jsonl> FILINGS_STATUS=<status.json> M6_CACHE=<dir> \
//     node --max-old-space-size=6144 --experimental-strip-types scripts/filings-score.mjs <out.json> [a1,a2,b1,b2,c1]
//
// Readiness (filings-score-lib.mjs readiness, checked before any price is read): a test runs only when no paper its own
// dates name is still waiting. A test that is not ready is written as "not ready" with the reason, and nothing about it is
// computed.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { ARMS, MEASURES, cells, costAt, detectSplits, eventVerdict, firstWarnings, holm, legMonth, marketValue, matchedExcess, mean, monthlyVerdict, nwT, quintiles, readiness, sizeBand } from "./filings-score-lib.mjs";
import { parseWithOpens } from "./backtest-m6-next-open.mjs";

const OUT = process.argv[2] ?? "filings-results.json";
const WANT = new Set((process.argv[3] ?? "a1,a2,b1,b2,c1").split(","));
const EXPORT = process.env.FILINGS_EXPORT ?? "filings-export";
const CACHE = (process.env.M6_CACHE ?? "data/cache").replace(/\/?$/, "/");
const status = JSON.parse(readFileSync(process.env.FILINGS_STATUS ?? `${EXPORT}/status.json`, "utf8"));
const ready = readiness(status, existsSync("research/filings-guidance-labels.json"));
const results = { family: "filings-2026-12-14", scoredAt: new Date().toISOString(), status, tests: {} };
const say = (...a) => console.log(...a);

// ---------------------------------------------------------------- the export
const rows = [];
for (const f of readdirSync(EXPORT).filter((n) => /^part-\d+\.jsonl$/.test(n)).sort()) {
  for (const line of readFileSync(`${EXPORT}/${f}`, "utf8").split("\n")) if (line.trim()) rows.push(JSON.parse(line));
}
say(`export rows: ${rows.length}`);
const bySym = new Map();
for (const r of rows) {
  if (!r.symbol) continue;
  const s = r.symbol.toUpperCase().replace(/\./g, "-");
  (bySym.get(s) ?? bySym.set(s, []).get(s)).push(r);
}
for (const list of bySym.values()) list.sort((a, b) => (a.accepted_at ?? a.filed) < (b.accepted_at ?? b.filed) ? -1 : 1);
// filed share counts per symbol (size addendum)
const sharesOf = new Map();
const splitsOf = new Map();
for (const [s, list] of bySym) {
  const ser = list.filter((r) => typeof r.f?.shares_out === "number" && r.f.shares_at).map((r) => ({ at: (r.accepted_at ?? r.filed).slice(0, 10), shares: r.f.shares_out }));
  sharesOf.set(s, ser);
  splitsOf.set(s, detectSplits(ser));
}
const knownBy = (r, t) => (r.accepted_at ? r.accepted_at.slice(0, 10) : r.filed) <= t;

// ---------------------------------------------------------------- prices
let daily = null;
function loadDaily() {
  if (daily) return daily;
  daily = new Map();
  for (const f of readdirSync(CACHE).filter((n) => /^cheap-stocks-yahoo-.+\.json$/.test(n))) {
    const s = f.slice("cheap-stocks-yahoo-".length, -5).toUpperCase();
    if (!bySym.has(s)) continue;
    try {
      const b = parseWithOpens(JSON.parse(readFileSync(CACHE + f, "utf8")), "9999-12-31");
      const idx = new Map(b.days.map((d, i) => [d, i]));
      daily.set(s, { ...b, idx });
    } catch {
      /* unreadable file: the stock has no prices, counted by coverage */
    }
  }
  say(`daily series: ${daily.size}`);
  return daily;
}
let monthly = null;
function loadMonthly() {
  if (monthly) return monthly;
  const raw = JSON.parse(readFileSync(`${CACHE}monthly-full.json`, "utf8"));
  monthly = new Map();
  for (const [s, arr] of Object.entries(raw)) {
    const u = s.toUpperCase().replace(/\./g, "-");
    if (!bySym.has(u)) continue;
    monthly.set(u, new Map(arr.map(([m, p]) => [m, p])));
  }
  say(`monthly series: ${monthly.size}`);
  return monthly;
}
const sessions = () => {
  const all = new Set();
  for (const b of loadDaily().values()) for (const d of b.days) all.add(d);
  return [...all].sort();
};
const addMonths = (m, k) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + k, 1));
  return d.toISOString().slice(0, 7);
};

/** Daily: cells at decision day `t` (the close before entry) over every stock with prices. */
function dailyCells(t) {
  const out = [];
  for (const [s, b] of loadDaily()) {
    const i = b.idx.get(t);
    if (i == null || i < 252) continue;
    out.push({ key: s, size: marketValue(b.closes[i], sharesOf.get(s) ?? [], splitsOf.get(s) ?? [], t), mom: b.closes[i - 21] / b.closes[i - 252] - 1 });
  }
  return cells(out);
}
/** Daily return from the open of the session after `t` to the close `h` sessions later, for every stock. */
function dailyReturns(t, h) {
  const ret = new Map();
  const price = new Map();
  for (const [s, b] of loadDaily()) {
    const i = b.idx.get(t);
    if (i == null || i + h >= b.closes.length) continue;
    const o = b.opens[i + 1];
    if (!o) continue;
    ret.set(s, b.closes[i + h] / o - 1);
    price.set(s, o);
  }
  return { ret, price };
}
const memo = new Map();
function dailyEx(t, h) {
  const k = `${t}|${h}`;
  if (!memo.has(k)) {
    const { ret, price } = dailyReturns(t, h);
    memo.set(k, { ex: matchedExcess(dailyCells(t), ret), price });
  }
  return memo.get(k);
}
function monthlyEx(m, k = 1) {
  const M = loadMonthly();
  const rowsM = [];
  const ret = new Map();
  const price = new Map();
  const endDay = `${m}-31`;
  for (const [s, p] of M) {
    const now = p.get(m), then = p.get(addMonths(m, k)), m1 = p.get(addMonths(m, -1)), m12 = p.get(addMonths(m, -12));
    if (now == null || m1 == null || m12 == null) continue;
    rowsM.push({ key: s, size: marketValue(now, sharesOf.get(s) ?? [], splitsOf.get(s) ?? [], endDay), mom: m1 / m12 - 1 });
    if (then != null) ret.set(s, then / now - 1);
    price.set(s, now);
  }
  return { ex: matchedExcess(cells(rowsM), ret), price, sizeOf: new Map(rowsM.map((r) => [r.key, r.size])) };
}

// ---------------------------------------------------------------- A1
function scoreA1() {
  const days = sessions();
  const monthEnds = days.filter((d, i) => i + 1 < days.length && days[i + 1].slice(0, 7) !== d.slice(0, 7) && d >= "2021-12-01" && d <= "2026-10-31");
  const run = (feature, h) => {
    const months = [];
    let prev = null;
    for (const t of monthEnds) {
      const latest = [];
      for (const [s, list] of bySym) {
        let pick = null;
        for (const r of list) if (r.kind === "periodic" && knownBy(r, t) && (Date.parse(t) - Date.parse(r.accepted_at ?? r.filed)) / 86_400_000 <= 120) pick = r;
        if (pick && typeof pick.f?.[feature] === "number") latest.push([s, pick.f[feature]]);
      }
      const q = quintiles(latest);
      if (!q) continue;
      const { ex, price } = dailyEx(t, h);
      const m = legMonth(q, ex, price, 5, prev);
      if (!m) continue;
      months.push({ month: t.slice(0, 7), companies: latest.length, ...m, long: undefined, short: undefined });
      prev = m;
    }
    return months;
  };
  const m20 = run("sim_doc_yoy", 20);
  const v = monthlyVerdict(m20, 36, null);
  const extra = {};
  for (const [h, lag] of [[60, 2], [120, 5]]) {
    const ms = run("sim_doc_yoy", h);
    extra[`h${h}`] = { months: ms.length, meanNet: mean(ms.map((x) => x.net)), nwT: nwT(ms.map((x) => x.net), lag) };
  }
  const rf = run("sim_rf_yoy", 20);
  extra.sim_rf_yoy = { months: rf.length, meanNet: mean(rf.map((x) => x.net)), t: monthlyVerdict(rf, 1, null).t };
  return { ...v, companiesPerMonth: mean(m20.map((x) => x.companies)), legs: { long: mean(m20.map((x) => x.longRet)), short: mean(m20.map((x) => x.shortRet)) }, reported: extra, label: "history on survivors" };
}

// ---------------------------------------------------------------- A2
function scoreA2() {
  const months = [];
  let prev = null;
  for (let m = "2002-01"; m <= "2026-10"; m = addMonths(m, 1)) {
    const t = `${m}-31`;
    const latest = [];
    for (const [s, list] of bySym) {
      let pick = null;
      for (const r of list) if (r.kind === "periodic" && /^10-K/.test(r.form) && knownBy(r, t) && (Date.parse(`${m}-28`) - Date.parse(r.accepted_at ?? r.filed)) / 86_400_000 <= 400) pick = r;
      if (pick && typeof pick.f?.sim_doc_yoy === "number") latest.push([s, pick.f.sim_doc_yoy]);
    }
    const q = quintiles(latest);
    if (!q) continue;
    const { ex, price } = monthlyEx(m, 1);
    const lm = legMonth(q, ex, price, 5, prev);
    if (!lm) continue;
    months.push({ month: m, companies: latest.length, gross: lm.gross, net: lm.net, longRet: lm.longRet, shortRet: lm.shortRet });
    prev = lm;
  }
  const v = monthlyVerdict(months, 120, 1);
  const early = months.filter((x) => x.month <= "2014-12");
  const late = months.filter((x) => x.month >= "2015-01");
  return { ...v, companiesPerMonth: mean(months.map((x) => x.companies)), periods: { "2002-2014": mean(early.map((x) => x.net)), "2015-2026": mean(late.map((x) => x.net)) }, label: "history on survivors worth $1B+" };
}

// ---------------------------------------------------------------- B1
function scoreB1() {
  const out = {};
  const ps = [];
  // A repeat within 365 days is not a new event (the entry). Every stored warning is read for it, also those before 2021.
  const said = [];
  for (const [s, list] of bySym) for (const r of list) for (const arm of r.arms ?? []) said.push({ cik: r.cik ?? s, arm, day: r.entry_session ?? (r.accepted_at ?? r.filed).slice(0, 10), r });
  const first = new Map(ARMS.map((arm) => [arm, new Set()]));
  for (const x of firstWarnings(said)) first.get(x.arm)?.add(x.r);
  const isNew = (r, arm) => first.get(arm).has(r);
  for (const arm of ARMS) {
    const evs = [];
    let withPrices = 0;
    let all = 0;
    let repeats = 0;
    for (const [s, list] of bySym) {
      for (const r of list) {
        if (!r.arms?.includes(arm) || !r.entry_session) continue;
        const acc = (r.accepted_at ?? r.filed).slice(0, 10);
        if (acc < "2021-01-01" || acc > "2026-08-31") continue;
        if (!isNew(r, arm)) { repeats++; continue; }
        all++;
        const b = loadDaily().get(s);
        const ei = b?.idx.get(r.entry_session);
        if (ei == null || ei < 1) continue;
        const t = b.days[ei - 1];
        const { ex, price } = dailyEx(t, 60);
        const x = ex.get(s);
        if (x == null) continue;
        withPrices++;
        const ex20 = dailyEx(t, 20).ex.get(s);
        const ex120 = dailyEx(t, 120).ex.get(s);
        evs.push({ day: r.entry_session, ex: x, cost: costAt(price.get(s) ?? 10), ex20, ex120, band: sizeBand(marketValue(b.closes[ei - 1], sharesOf.get(s) ?? [], splitsOf.get(s) ?? [], t)) });
      }
    }
    const v = eventVerdict(evs);
    out[arm] = { ...v, events: all, repeats, withPrices, h20: mean(evs.map((e) => e.ex20).filter((x) => x != null)), h120: mean(evs.map((e) => e.ex120).filter((x) => x != null)) };
    ps.push(v.p ?? 1);
  }
  const keep = holm(ps);
  ARMS.forEach((arm, i) => {
    const a = out[arm];
    if (a.verdict === "too few to tell") return;
    a.holm = keep[i];
    a.verdict = a.pre && keep[i] ? "passed" : "did not pass";
  });
  return out;
}

// ---------------------------------------------------------------- C1
function scoreC1() {
  const out = {};
  const ps = [];
  for (const [feature, dir] of MEASURES) {
    const months = [];
    let prev = null;
    for (let m = "2011-07"; m <= "2026-10"; m = addMonths(m, 1)) {
      const t = `${m}-31`;
      const latest = [];
      for (const [s, list] of bySym) {
        let pick = null;
        for (const r of list) if (typeof r.f?.[feature] === "number" && knownBy(r, t) && (Date.parse(`${m}-28`) - Date.parse(r.accepted_at ?? r.filed)) / 86_400_000 <= 200) pick = r;
        if (pick) latest.push([s, pick.f[feature]]);
      }
      const q = quintiles(latest);
      if (!q) continue;
      const { ex, price } = monthlyEx(m, 1);
      const lm = legMonth(q, ex, price, dir > 0 ? 5 : 1, prev);
      if (!lm) continue;
      months.push({ month: m, companies: latest.length, gross: lm.gross, net: lm.net });
      prev = lm;
    }
    const v = monthlyVerdict(months, 60, 1);
    out[feature] = { ...v, companiesPerMonth: mean(months.map((x) => x.companies)) };
    ps.push(v.p ?? 1);
  }
  const keep = holm(ps);
  MEASURES.forEach(([f], i) => {
    if (out[f].verdict === "passed" && !keep[i]) out[f].verdict = "did not pass";
    out[f].holm = keep[i];
  });
  return out;
}

const RUN = { a1: scoreA1, a2: scoreA2, b1: scoreB1, c1: scoreC1 };
for (const id of ["a1", "a2", "b1", "b2", "c1"]) {
  if (!WANT.has(id)) continue;
  if (ready[id]) {
    results.tests[id] = { verdict: "not ready", why: ready[id] };
    continue;
  }
  if (id === "b2") {
    results.tests[id] = { verdict: "see results file", why: "B2's classifier check runs first (scripts/filings-guidance-check.mjs, to be added with the labels)" };
    continue;
  }
  say(`scoring ${id}`);
  results.tests[id] = RUN[id]();
}
writeFileSync(OUT, JSON.stringify(results, null, 1));
say(`written ${OUT}`);
