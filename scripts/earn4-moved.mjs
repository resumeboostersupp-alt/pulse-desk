// earn4: what the right filing clock moved. Counts and one description, in no test (the "also shown" of
// 2026-12-30-earn3-company-news-right-clock and 2026-12-30-earn3-sector-waves-right-clock). No request.
//   node --experimental-strip-types scripts/earn4-moved.mjs days <days late> <days right> <out.json>            every stored day, late beside right: is each change the clock's? no price
//   node --max-old-space-size=2500 ... scripts/earn4-moved.mjs events <list late> <list right> <out.json> <seven right parts>   which events moved; for those in the test, the move of the session left out
//   node --max-old-space-size=2500 ... scripts/earn4-moved.mjs waves <list late> <list right> <out.json>         waves new, gone or on another session; no price after the day of the news
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import * as A from "../src/lib/rise/after.ts";
import { FROM_EXPORT } from "../src/lib/rise/events.ts";
import { FRESH, NEWS } from "../src/lib/rise/kinds.ts";
import { overSpy } from "../src/lib/rise/waves.ts";
import { daysOf, readEvents } from "./rise2-events.mjs";
import { doubter, readMarket } from "./rise3-after.mjs";
import { allWaves, setting } from "./rise5-waves.mjs";

/** Two sorted lists of one stock's days of one kind, paired in order: the same day, the next session (what a late clock does), or neither. */
export function paired(right, late, next) {
  const r = [...right].sort((p, q) => p - q), l = [...late].sort((p, q) => p - q), out = { same: 0, moved: 0, onlyRight: [], onlyLate: [] };
  let i = 0, j = 0;
  while (i < r.length || j < l.length) {
    if (i < r.length && j < l.length && r[i] === l[j]) { out.same++; i++; j++; }
    else if (i < r.length && j < l.length && next(r[i]) === l[j]) { out.moved++; i++; j++; }
    else if (j >= l.length || (i < r.length && r[i] < l[j])) out.onlyRight.push(r[i++]);
    else out.onlyLate.push(l[j++]);
  }
  return out;
}
/** Sessions the news stands on by the right clock that the late one gave to the session after. Both are lists of distinct sessions. */
export const movedSessions = (right, late) => { const l = new Set(late); return right.filter((e) => !l.has(e) && l.has(e + 1)); };
/** The move over SPY of one session: from the last close before it to its own close. */
export const sessionMove = (m, i, e) => overSpy(m.C[i], m.spy, e - 1, e);
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);
/** The moves of the sessions left out: their mean with its error (whole months move together), their size, and the size of the same stocks' session before as a yardstick. */
export function leftOut(m, events) {
  const x = events.map(({ i, e }) => ({ month: Number(m.days[e].slice(0, 4)) * 12 + Number(m.days[e].slice(5, 7)), x: sessionMove(m, i, e), before: e > 1 ? sessionMove(m, i, e - 1) : Number.NaN })).filter((q) => Number.isFinite(q.x));
  if (!x.length) return { n: 0 };
  const t = A.monthlyT(x, 1), b = x.map((q) => q.before).filter(Number.isFinite);
  return { n: x.length, meanOverSpy: t.mean, error: Number.isFinite(t.t) && t.t !== 0 ? Math.abs(t.mean / t.t) : null, meanSize: mean(x.map((q) => Math.abs(q.x))), meanSizeSessionBefore: mean(b.map(Math.abs)), tenPercentOrMore: x.filter((q) => Math.abs(q.x) >= 0.1).length };
}
/** Waves of the right days against the late ones: the same, on the session before, new, gone. A wave is an industry, a way and a session. */
export function waveChange(right, late) {
  const key = (w, z) => `${z}|${w.industry}|${w.way}`, l = new Set(late.map((w) => key(w, w.z))), r = new Set(right.map((w) => key(w, w.z))), used = new Set(), n = { right: right.length, late: late.length, same: 0, movedOneSessionEarlier: 0, new: 0, gone: 0 };
  for (const w of right) { const k = key(w, w.z), after = key(w, w.z + 1); if (l.has(k)) n.same++; else if (l.has(after) && !r.has(after)) { n.movedOneSessionEarlier++; used.add(after); } else n.new++; }
  n.gone = late.filter((w) => !r.has(key(w, w.z)) && !used.has(key(w, w.z))).length;
  return n;
}

const day = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10), no = (d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
function days(lateDir, rightDir, out) {
  const late = daysOf(lateDir), right = daysOf(rightDir), kept = new Map(), next = (n) => { if (!kept.has(n)) kept.set(n, no(nextSession(day(n)))); return kept.get(n); }, last = no(A.AFTER.lastDay);
  const kinds = {}, odd = [], stocks = { late: late.size, right: right.size, onlyLate: [...late.keys()].filter((s) => !right.has(s)).length, onlyRight: [...right.keys()].filter((s) => !late.has(s)).length };
  const add = (s, kind, r, l) => { const p = paired(r, l, next), k = (kinds[kind] ??= { papers: 0, moved: 0, notExplained: 0, afterTheLastDay: 0 }); k.papers += r.length; k.moved += p.moved; for (const [side, z] of [["right", p.onlyRight], ["late", p.onlyLate]]) for (const n of z) if (n > last) k.afterTheLastDay++; else { k.notExplained++; if (odd.length < 40) odd.push([s, kind, side, day(n)]); } };
  for (const [s, r] of right) {
    const l = late.get(s);
    if (!l) continue;
    const by = (x) => { const g = {}; for (const [n, k] of x.ev) (g[k] ??= []).push(n); return g; }, a = by(r), b = by(l);
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) add(s, k, a[k] ?? [], b[k] ?? []);
    add(s, "form 4", r.f4, l.f4);
  }
  const sum = (f) => Object.values(kinds).reduce((p, k) => p + f(k), 0), all = { papers: sum((k) => k.papers), moved: sum((k) => k.moved), notExplained: sum((k) => k.notExplained), afterTheLastDay: sum((k) => k.afterTheLastDay) };
  const res = { note: "Each stored paper's day on the late clock beside its day on the right one. Moved: the late day is the trading day after the right one, which is all a clock 4 to 5 hours late can do. Not explained: any other difference. No price was read.", lastDayOfTheStudies: A.AFTER.lastDay, stocks, all, usedByTheStudies: Object.keys(FROM_EXPORT).filter((k) => kinds[k]), kinds };
  writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`); console.log(JSON.stringify({ stocks, all })); console.table(kinds); if (odd.length) console.log("not explained", JSON.stringify(odd));
}

function events(lateDir, rightDir, out, files) {
  const m = readMarket(rightDir), bad = doubter(m), row = new Map(m.syms.map((s, i) => [s, i])), at = new Map(m.days.map((d, t) => [d, t])), R = readEvents(rightDir), L = readEvents(lateDir), lines = (d) => readFileSync(`${d}/after-results.jsonl`, "utf8").trim().split("\n").map((x) => JSON.parse(x));
  const last = m.days.findLastIndex((d) => d <= A.AFTER.lastDay), first = m.days.findIndex((d) => d >= NEWS.from), res = {};
  const moved = (s, kind) => movedSessions(R.get(s)?.get(kind) ?? [], L.get(s)?.get(kind) ?? []), stored = (kind) => { let n = 0, k = 0; for (const s of m.syms) { n += (R.get(s)?.get(kind) ?? []).filter((e) => e >= first && e <= last).length; k += moved(s, kind).filter((e) => e >= first && e <= last).length; } return { storedSince2019: n, moved: k }; };
  // results: judged at 21 sessions as the study does it, so the count of the test comes out again
  const lateEntry = new Set(lines(lateDir).map((x) => `${x.s}|${x.entry}`)), test = lines(rightDir).filter((x) => x.like && x.move !== undefined).filter((x) => { const i = row.get(x.s), o = A.outAt(m, i, { base: at.get(x.base), entry: at.get(x.entry) }, 21, x.like.map((s) => row.get(s)), bad, () => {}); return o?.like != null; });
  const mine = test.filter((x) => x.from !== "calendar" && moved(x.s, "results").includes(at.get(x.base) + 1));
  res.results = { ...stored("results"), inTheTest: test.length, movedInTheTest: mine.length, ofThoseBoughtOnAnotherDay: mine.filter((x) => !lateEntry.has(`${x.s}|${x.entry}`)).length, sessionLeftOut: leftOut(m, mine.map((x) => ({ i: row.get(x.s), e: at.get(x.base) + 1 }))) };
  for (const f of files) {
    const p = JSON.parse(readFileSync(f, "utf8")), rows = p.h[21].rows.filter((q) => q.o && q.like != null), k = rows.filter((q) => moved(q.s, p.kind).includes(q.e));
    if (!FRESH[p.kind]) throw new Error(p.kind);
    res[p.kind] = { ...stored(p.kind), inTheTest: rows.length, movedInTheTest: k.length, sessionLeftOut: leftOut(m, k.map((q) => ({ i: row.get(q.s), e: q.e }))) };
  }
  writeFileSync(out, `${JSON.stringify({ registerId: "2026-12-30-earn3-company-news-right-clock", note: "A description, in no test. An event is a session with at least one paper of the kind. Moved: the late clock gave it to the session after. In the test: judged at 21 sessions with like stocks. The session left out: from the last close before the news to the close of the session it first moved, over SPY. Size is without the sign; the same stocks' session before is beside it. Runs of insider forms are made of several papers, so a run can also form differently; only a run standing exactly one session earlier is counted.", kinds: res }, null, 1)}\n`);
  console.log(JSON.stringify(res, null, 1));
}
function waves(lateDir, rightDir, out) {
  const cut = (dir) => { const x = setting(dir); return allWaves(x).map((w) => ({ z: w.z, industry: w.industry, way: w.way })); }, r = cut(rightDir), l = cut(lateDir), one = (way) => waveChange(r.filter((w) => w.way === way), l.filter((w) => w.way === way)), res = { registerId: "2026-12-30-earn3-sector-waves-right-clock", note: "Every wave found, before the rule of three others. Counts only: no price after the day of the news was read.", up: one(1), down: one(-1) };
  writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`); console.log(JSON.stringify(res, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, a, b, out, ...rest] = process.argv.slice(2);
  if (mode === "days") days(a, b, out);
  else if (mode === "events" && rest.length === 7) events(a, b, out, rest);
  else if (mode === "waves") waves(a, b, out);
  else { console.error("usage: earn4-moved.mjs days|events|waves <late> <right> <out.json> [seven parts]"); process.exit(2); }
}
