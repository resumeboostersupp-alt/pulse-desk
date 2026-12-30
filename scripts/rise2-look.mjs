// rise2 item c: which stored events fell on the days of each big rise since 2019, and on the same days for its like
// stocks (2026-12-30-rise2-events-at-rises-first-look). Question A only. The rows go to the folder outside the
// repository, counts to the last argument. No request is made.
//   node --max-old-space-size=1500 --experimental-strip-types scripts/rise2-look.mjs <list dir> <counts.json>
import { writeFileSync } from "node:fs";
import * as E from "../src/lib/rise/events.ts";
import * as R from "../src/lib/rise/rises.ts";
import { FOMC_MEETINGS } from "../src/lib/outside/release-calendar.ts";
import { readBoard } from "./rise2-list.mjs";
import { filingsFrom, readEvents } from "./rise2-events.mjs";
import { rows } from "./rise2-match.mjs";

const [dir, out] = process.argv.slice(2), b = readBoard(dir), at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i])), ev = readEvents(dir), from = filingsFrom(dir), held = (s, day) => (from.get(s) ?? Infinity) <= day;
const like = new Map(rows(dir, "controls").map((x) => [`${x.s}|${x.w}|${x.to}`, x.like])), fed = new Set(FOMC_MEETINGS.map((m) => m.decision));
const cases = [], lines = [], tally = {}, add = (k, w) => { const z = (tally[w] ??= {}); z[k] = (z[k] ?? 0) + 1; };
for (const r of rows(dir, "main")) {
  if (r.from < "2019-01-01") { add("before 2019", r.w); continue; }
  if (R.touchesHeldBack(r.from, r.to)) throw new Error("a held-back rise is on the list");
  add("rises since 2019", r.w);
  const i = row.get(r.s), a = at.get(r.from), t = at.get(r.to), s = E.spots(b.C[i], b.spy, a, t), mine = E.kindsOn(ev.get(r.s), s.days), h = held(r.s, s.days[0]) ? E.had(mine) : "no filing list held";
  const news = E.gainOnNews(b.C[i], b.spy, a, t, ev.get(r.s)), them = like.get(`${r.s}|${r.w}|${r.to}`) ?? null;
  const fedDay = s.days.some((d) => fed.has(b.days[d]));
  if (fedDay) add("a Fed decision day held", r.w);
  add(h, r.w);
  lines.push({ s: r.s, w: r.w, from: r.from, to: r.to, gain: r.gain, peak: b.days[s.peak], low: b.days[s.low], had: h, kinds: mine, like: them });
  if (h === "no filing list held") continue;
  if (!them) { add("no like stocks", r.w); continue; }
  const ok = them.filter((x) => held(x, s.days[0]));
  if (!ok.length) { add("no like stock with a filing list", r.w); continue; }
  const theirs = ok.map((x) => ({ kinds: E.kindsOn(ev.get(x), s.days), news: E.gainOnNews(b.C[row.get(x)], b.spy, a, t, ev.get(x)) }));
  cases.push({ r, month: r.to.slice(0, 7), h, mine, theirs, news });
}
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
const rate = (list, test) => E.monthRange(list.map((c) => ({ month: c.month, x: test(c.mine) ? 1 : 0, y: mean(c.theirs.map((z) => (test(z.kinds) ? 1 : 0))) })));
const withNews = (k) => E.had(k) === "with news", table = (list) => ({ n: list.length, news: rate(list, withNews), routineOnly: rate(list, (k) => E.had(k) === "only routine papers"), nothing: rate(list, (k) => !k.length) });
const split = (key) => { const g = Object.groupBy(cases, (c) => `${key(c.r)}|${c.r.w}`); return Object.fromEntries(Object.entries(g).sort().map(([k, l]) => [k, { n: l.length, news: rate(l, withNews) }])); };
const by = {};
for (const w of R.WINDOWS) {
  const l = cases.filter((c) => c.r.w === w), z = (by[w] = { ...table(l), results: rate(l, (k) => k.includes("results") || k.includes("results-calendar")), kinds: {}, alone: {} });
  for (const k of [...E.NEWS, ...E.ROUTINE]) z.kinds[k] = rate(l, (x) => x.includes(k));
  // the first kind that explains, results before all others, so shares add up
  const first = (x) => (x.includes("results") || x.includes("results-calendar") ? "results" : E.NEWS.find((k) => x.includes(k)) ?? (x.length ? "only routine papers" : "no event found"));
  for (const k of ["results", ...E.NEWS.slice(2), "only routine papers", "no event found"]) z.alone[k] = rate(l, (x) => first(x) === k);
  // part of the gain made on days of news and the session after
  z.gainOnNews = { rises: mean(l.map((c) => c.news.on / c.news.all)), sessions: mean(l.map((c) => c.news.sessions / (c.r.w))), like: { logGainOnNews: mean(l.map((c) => mean(c.theirs.map((q) => q.news.on)))), sessions: mean(l.map((c) => mean(c.theirs.map((q) => q.news.sessions)) / c.r.w)) }, logGainOnNews: mean(l.map((c) => c.news.on)), logGain: mean(l.map((c) => c.news.all)) };
}
writeFileSync(`${dir}/rises-with-events.jsonl`, `${lines.map((x) => JSON.stringify(x)).join("\n")}\n`);
writeFileSync(out, `${JSON.stringify({ registerId: "2026-12-30-rise2-events-at-rises-first-look", tally, byWindow: by, byYear: split((r) => r.to.slice(0, 4)), bySize: split((r) => R.sizeOf(r.dollars)), bySector: split((r) => r.sector ?? "not stated"), offering2026: rate(cases.filter((c) => c.r.to >= "2026" && c.r.w === 1), (k) => k.includes("offering")) }, null, 1)}\n`);
console.log(JSON.stringify(tally));
