// rise7 (2026-12-30-rise7-rises-with-no-cause-found): what we can name beside every big rise we hold, and how often the
// same turns up beside the same stock on ordinary days and beside like stocks. Looks back only.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise7-causes.mjs prep <closes dir> <filings export dir> <dividends.json.gz> <fomc.json> <list dir right> <extras.json>
//   node ... scripts/rise7-causes.mjs mark <list dir right> <list dir late> <extras.json> <main|small> <rows.jsonl>
//   node ... scripts/rise7-causes.mjs count <list dir right> <out.json> <rows main> <rows small>
// The list dirs are scripts/rise2-events.mjs's, one for each reading of the filing times. Rows stay outside the repository; no request.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as Z from "../src/lib/rise/causes.ts";
import * as E from "../src/lib/rise/events.ts";
import * as L from "../src/lib/rise/like.ts";
import * as R from "../src/lib/rise/rises.ts";
import { turnedBack } from "../src/lib/filings/clock.ts";
import { reactionSession } from "../src/lib/history/digest.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { FOMC_MEETINGS } from "../src/lib/outside/release-calendar.ts";
import { readBoard } from "./rise2-list.mjs";
import { filingsFrom, readEvents } from "./rise2-events.mjs";
import { rows } from "./rise2-match.mjs";
import { industries } from "./rise5-waves.mjs";

export const ID = "2026-12-30-rise7-rises-with-no-cause-found";
export const FROM = "2019-01-01";
const FUNDS = [...new Set([...Object.values(Z.GOODS).flat(), Z.COIN_FUND])];
const dayOf = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const jsonl = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
/** The first session on or after a day; -1 past the last. */
export function sessionOn(days) { return (d) => { let lo = 0, hi = days.length; while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] < d) lo = m + 1; else hi = m; } return lo < days.length ? lo : -1; }; }

function prep([closes, exp, divs, fomc, dir, out]) {
  const b = JSON.parse(readFileSync(`${dir}/board.json`, "utf8")), on = sessionOn(b.days), at = new Map(b.days.map((d, i) => [d, i])), known = new Set(b.syms), T = b.days.length;
  const x = { funds: {}, cover: {}, dividends: {}, reports: {}, warnings: {}, shares: {}, fed: [] };
  for (const f of readdirSync(closes).filter((z) => /^c5-\d+\.json\.gz$/.test(z)).sort()) for (const s of JSON.parse(gunzipSync(readFileSync(`${closes}/${f}`)).toString("utf8")).symbols) {
    if (s.foreign) continue;
    if (FUNDS.includes(s.s)) { const c = new Array(T).fill(null); s.d.forEach((n, i) => { const t = at.get(dayOf(n)); if (t !== undefined && s.c[i] > 0) c[t] = s.c[i]; }); x.funds[s.s] = c; }
    if (known.has(s.s) && s.si?.length) x.cover[s.s] = s.si.filter((z) => z[1] != null).map(([n, d]) => [on(dayOf(n)), d]).filter((z) => z[0] >= 0).sort((p, q) => p[0] - q[0]);
  }
  for (const [s, v] of Object.entries(JSON.parse(gunzipSync(readFileSync(divs)).toString("utf8")).symbols)) { const k = s.replace(/-/g, "."); if (known.has(k)) x.dividends[k] = v.div.map((z) => at.get(z[0])).filter((t) => t !== undefined); }
  for (const f of readdirSync(exp).filter((z) => /^exp-\d+\.bin$/.test(z)).sort()) {
    const buf = readFileSync(`${exp}/${f}`);
    if (buf[0] !== 0x1f) continue;
    for (const l of gunzipSync(buf).toString("utf8").split("\n")) {
      if (!l) continue;
      const r = JSON.parse(l), s = String(r.symbol ?? "").toUpperCase().replace(/[-/]/g, ".");
      if (!known.has(s) || r.kind === "pr") continue;
      const ms = r.accepted_at ? Date.parse(turnedBack(r.accepted_at)) : Number.NaN, t = on(Number.isFinite(ms) ? reactionSession(ms) : r.filed);
      if (t < 0) continue;
      if (r.kind === "periodic") { (x.reports[s] ??= []).push(t); if (r.f?.shares_out > 0) (x.shares[s] ??= []).push([t, on(r.f.shares_at ?? r.filed), r.f.shares_out]); } else (x.warnings[s] ??= []).push(t);
    }
  }
  for (const k of ["reports", "warnings"]) for (const s of Object.keys(x[k])) x[k][s].sort((p, q) => p - q);
  for (const s of Object.keys(x.shares)) x.shares[s].sort((p, q) => p[0] - q[0]);
  const j = JSON.parse(readFileSync(fomc, "utf8"));
  x.fed = [...new Set([...JSON.stringify(j.scheduled ?? j.dates ?? j).matchAll(/\d{4}-\d{2}-\d{2}/g)].map((m) => m[0]).concat(FOMC_MEETINGS.map((m) => m.decision)))].map((d) => at.get(d)).filter((t) => t !== undefined).sort((p, q) => p - q);
  writeFileSync(out, JSON.stringify(x));
  console.log(Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Array.isArray(v) ? v.length : Object.keys(v).length])), "Fed days by year", x.fed.reduce((o, t) => { const y = b.days[t].slice(0, 4); o[y] = (o[y] ?? 0) + 1; return o; }, {}));
}

/** The board with everything held beside it, for one reading of the filing times. */
export function held(dir, extrasFile, b = readBoard(dir)) {
  const x = JSON.parse(readFileSync(extrasFile, "utf8")), ev = readEvents(dir), ind = industries(), industry = b.syms.map((s) => ind.get(s) ?? null), peers = new Map(), T = b.days.length;
  industry.forEach((s, i) => { if (s) peers.set(s, [...(peers.get(s) ?? []), i]); });
  const first = b.C.map((c) => { let t = 0; while (t < T && !(c[t] > 0)) t++; return t; }), crowd = new Int32Array(T);
  // a listing whose history begins with the store's own is not new to the market
  first.forEach((t, i) => { if (t < 5) first[i] = -999; });
  for (let t = 1; t < T; t++) if (!R.touchesHeldBack(b.days[t - 1], b.days[t])) for (let i = 0; i < b.C.length; i++) if (L.tradeable(b, i, t - 1) && Z.over(b.C[i], b.spy, t - 1, t) >= Z.CAUSE.crowdMove) crowd[t]++;
  const row = (o) => b.syms.map((s) => o[s]);
  return { b, extras: x, h: { C: b.C, spy: b.spy, events: b.syms.map((s) => ev.get(s)), industry, peers, funds: x.funds, coin: b.syms.map((s) => Z.COIN_STOCKS.has(s)), crowd, fed: new Set(x.fed), reports: row(x.reports), warnings: row(x.warnings), dividends: row(x.dividends), cover: row(x.cover), first } };
}
const spotsOf = (b, i, a, t) => E.spots(b.C[i], b.spy, a, t);

function mark([dir, lateDir, extras, list, out]) {
  const { b, h, extras: x } = held(dir, extras), evLate = readEvents(lateDir), late = { ...h, events: b.syms.map((s) => evLate.get(s)) }, from = filingsFrom(dir), T = b.days.length;
  const at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i])), start = b.days.findIndex((d) => d >= FROM), since = (i) => Math.max(start, from.get(b.syms[i]) ?? Infinity);
  const all = ["main", "small", "suspects", "second-disagrees"].flatMap((f) => rows(dir, f)).filter((r) => (r.holder ?? "today") === "today" && row.has(r.s)), rose = new Map();
  for (const r of all) { const k = `${r.s}|${r.w}`; rose.set(k, [...(rose.get(k) ?? []), [at.get(r.from), at.get(r.to)]]); }
  const like = new Map(rows(dir, "controls").map((z) => [`${z.s}|${z.w}|${z.to}`, z.like])), lot = lots(Z.CAUSE.seed), lines = [], main = list === "main";
  const newsOf = (i, w, a, t) => E.kindsOn(late.events[i], spotsOf(b, i, a, t).days).filter((k) => E.NEWS.includes(k));
  for (const r of rows(dir, list)) {
    const i = row.get(r.s), a = at.get(r.from), t = at.get(r.to), w = r.w, line = R.LINE[w], look = (j, p, q) => Z.beside({ ...h, line }, { i: j, w, a: p, t: q, spots: spotsOf(b, j, p, q) });
    if (R.touchesHeldBack(r.from, r.to)) throw new Error("a held-back rise is on the list");
    const early = a < start, has = early || since(i) <= a - 1, bad = rose.get(`${r.s}|${w}`) ?? [], pad = w === 1 ? Z.CAUSE.apart : 0, y = r.from.slice(0, 4), starts = [];
    if (has) for (let p = early ? 0 : since(i) + 1; p + w < T; p++) if (early ? b.days[p + w] < FROM : true) if (w > 1 || b.days[p].startsWith(y)) starts.push(p);
    const fit = (p) => b.C[i][p] > 0 && b.C[i][p + w] > 0 && L.tradeable(b, i, p) === main && !R.touchesHeldBack(b.days[p], b.days[p + w]) && (w === 1 || b.have[i][p + w] - b.have[i][p + 1] >= R.PRESENT * (w - 1)) && !bad.some(([f, u]) => f <= p + w + pad && u >= p - pad);
    const days = has ? Z.ordinary(starts, () => lot.u(), fit) : [], me = look(i, a, t), ids = (like.get(`${r.s}|${w}|${r.to}`) ?? []).map((s) => row.get(s)).filter((j) => early || since(j) <= a - 1);
    lines.push({ s: r.s, w, from: r.from, to: r.to, early, held: has, over: r.overSpy, price: r.price, dollars: r.dollars, sector: r.sector, industry: h.industry[i], value: Z.valueThen(x.shares[r.s], b.C[i], b.P[i], a), home: (h.reports[i]?.length ?? 0) > 0, late: newsOf(i, w, a, t), ...me, ordinary: days.map((p) => ({ d: b.days[p + w], late: newsOf(i, w, p, p + w), ...look(i, p, p + w) })), like: main ? ids.map((j) => ({ s: b.syms[j], ...look(j, a, t) })) : [] });
  }
  writeFileSync(out, `${lines.map((z) => JSON.stringify(z)).join("\n")}\n`);
  console.log(list, lines.length, `${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}

const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), share = (a, f) => mean(a.map((z) => (f(z) ? 1 : 0)));
/** A share beside rises, and beside the same stocks on ordinary days, with the months' range. */
function pair(list, f, other = (r) => r.ordinary) {
  const use = list.filter((r) => other(r).length);
  if (use.length < 30) return { n: use.length };
  const z = E.monthRange(use.map((r) => ({ month: r.to.slice(0, 7), x: f(r) ? 1 : 0, y: share(other(r), f) })));
  return { n: use.length, ...z, beyond: Z.beyond(z.x, z.y) };
}
/** The one thing written beside a rise: the first that applies, company news before the rest. */
export const FIRST = [["results", (r) => r.news.includes("results") || r.news.includes("results-calendar")], ...E.NEWS.slice(2).map((k) => [k, (r) => r.news.includes(k)])];
function count([dir, out, mainFile, smallFile]) {
  const { days } = JSON.parse(readFileSync(`${dir}/board.json`, "utf8")), res = { registerId: ID, to: days[days.length - 1] };
  for (const [list, file] of [["main", mainFile], ["small", smallFile]]) {
    const all = jsonl(file), z = (res[list] = { rises: {}, clock: {}, joins: {}, windows: {}, before2019: {} });
    for (const w of R.WINDOWS) {
      const l = all.filter((r) => r.w === w), now = l.filter((r) => !r.early), use = now.filter((r) => r.held), bare = use.filter((r) => !r.news.length);
      z.rises[w] = { all: l.length, before2019: l.length - now.length, since2019: now.length, noFilingList: now.length - use.length, noOrdinaryDays: use.filter((r) => !r.ordinary.length).length };
      const news = (r) => r.news.length > 0, was = (r) => r.late.length > 0;
      z.clock[w] = { rises: use.length, newsLate: use.filter(was).length, newsRight: use.filter(news).length, noneToCause: use.filter((r) => !was(r) && news(r)).length, causeToNone: use.filter((r) => was(r) && !news(r)).length, late: pair(use, was), right: pair(use, news) };
      const plain = bare.map((r) => ({ ...r, ordinary: r.ordinary.filter((q) => !q.news.length), like: r.like.filter((q) => !q.news.length) })), joins = {};
      for (const j of Z.JOINS) if (w === 1 || j.id === "group") { const f = (r) => r.joins.includes(j.id), p = pair(plain, f); joins[j.id] = { what: j.what, ...p, like: list === "main" ? pair(plain, f, (r) => r.like) : null, earns: p.n >= 30 && Z.earns(j.id, p) }; }
      z.joins[w] = joins;
      // what earns its place on the main list is used on both lists
      const got = Object.entries((res.main.joins[w] ?? {})).filter(([, v]) => v.earns).map(([k]) => k), extra = (r) => got.some((k) => r.joins.includes(k)), none = (r) => !news(r) && !extra(r);
      const by = (key) => Object.fromEntries(Object.entries(Object.groupBy(use, key)).sort().map(([k, v]) => [k, { rises: v.length, newsNone: pair(v, (r) => !news(r)), none: pair(v, none) }]));
      const first = {}; for (const [k, f] of FIRST) first[k] = pair(use, (r) => FIRST.find(([, g]) => g(r))?.[0] === k);
      for (const k of got) first[`${k} (no news)`] = pair(use, (r) => !news(r) && got.find((q) => r.joins.includes(q)) === k);
      first["only routine papers"] = pair(use, (r) => none(r) && (r.joins.includes("stake") || r.joins.includes("sale")));
      z.windows[w] = { rises: use.length, joined: got, named: pair(use, (r) => !none(r)), none: pair(use, none), noneCount: use.filter(none).length, noneLike: list === "main" ? pair(use, none, (r) => r.like) : null, first, byYear: by((r) => r.to.slice(0, 4)), bySize: by((r) => Z.riseBand(r.over, R.LINE[w])), byValue: by((r) => Z.valueBand(r.value)), byTraded: by((r) => R.sizeOf(r.dollars)), byPrice: by((r) => Z.priceBand(r.price)), bySector: by((r) => r.sector ?? "not stated"), byHome: by((r) => (r.home ? "files quarterly and yearly reports" : "files none we hold")) };
      const old = l.filter((r) => r.early); if (old.length >= 30) z.before2019[w] = { rises: old.length, results: pair(old, news), group: pair(old, (r) => r.joins.includes("group")), neither: pair(old, (r) => !news(r) && !r.joins.includes("group")) };
    }
  }
  writeFileSync(out, `${JSON.stringify(res, (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v), 1)}\n`);
  console.log(JSON.stringify(res.main.rises), JSON.stringify(res.small.rises));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === "prep") prep(rest);
  else {
    if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered");
    if (mode === "mark") mark(rest); else if (mode === "count") count(rest); else { console.error("usage: rise7-causes.mjs prep|mark|count"); process.exit(2); }
  }
}
