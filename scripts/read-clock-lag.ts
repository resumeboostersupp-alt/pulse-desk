// sources3: how long after each posting a release feed reaches the store, before and after read-clock.ts, from the
// collector's own beat alone (the Watch at :07 and :37; page views, which can only make a read sooner, are left out).
// A simulation of the rules in the code, not a measurement: the measured figure after deploy is each feed's lastRead
// in /api/feeds just after a posting.
//
//   node --experimental-strip-types scripts/read-clock-lag.ts [from-day] [weeks]
import { READ_CLOCKS, readEveryMs } from "../src/lib/read-clock.ts";
import { ruleFor } from "../src/lib/feed-classes.ts";
import { newYorkNow, NYSE_HOLIDAYS } from "../src/lib/nyse-calendar.ts";
import { ratesSections } from "../src/lib/rates-extra.server.ts";

const MIN = 60_000;
const from = Date.parse(`${process.argv[2] ?? "2027-01-04"}T00:00:00Z`);
const weeks = Number(process.argv[3] ?? 8);
const to = from + weeks * 7 * 86_400_000;
const beats: number[] = [];
for (let t = from; t < to; t += 30 * MIN) beats.push(t + 7 * MIN);

const baseOf = (key: string): number => {
  if (key.startsWith("rates-extra:")) return Object.values(ratesSections).find((s) => `rates-extra:${s.id}` === key)!.freshMs;
  return ruleFor(key)!.everyMs;
};
// A read needs the loader to find its copy stale (older than its refresh time); a read stores the newest posting.
// The phase of the reads is whatever the last read was, so every starting beat within one cadence is tried and pooled.
function reads(key: string, clocked: boolean, phase: number): number[] {
  const base = baseOf(key);
  const out: number[] = [];
  let last = -Infinity;
  for (const t of beats.slice(phase)) {
    const every = clocked ? readEveryMs(key, base, t) : base;
    const age = t - last;
    if (age >= every) {
      out.push(t);
      last = t;
    }
  }
  return out;
}
const dow = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
function postings(key: string): number[] {
  const c = READ_CLOCKS.find((x) => x.key === key)!;
  const out: number[] = [];
  for (const r of c.releases ?? []) {
    for (let t = from; t < to; t += MIN) {
      const { day, minute } = newYorkNow(t);
      if (minute === r.atMin && r.days.includes(dow(day)) && !NYSE_HOLIDAYS.has(day)) out.push(t);
    }
  }
  return out.sort((a, b) => a - b);
}
const phases = (key: string) => Array.from({ length: Math.max(1, Math.round(baseOf(key) / (30 * MIN))) }, (_, i) => i);
const q = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * (xs.length - 1)))];
const fmt = (ms: number) => (ms < 120 * MIN ? `${Math.round(ms / MIN)} min` : `${(ms / 3600_000).toFixed(1)} h`);

console.log(`| feed | posts | before: median / worst | after: median / worst |`);
console.log(`|---|---|---|---|`);
for (const c of READ_CLOCKS) {
  if (!c.releases) continue;
  const posts = postings(c.key);
  const lag = (clocked: boolean) => phases(c.key).flatMap((ph) => { const rs = reads(c.key, clocked, ph); return posts.filter((p) => p > beats[ph]).map((p) => (rs.find((t) => t >= p) ?? Infinity) - p).filter(Number.isFinite); });
  const b = lag(false);
  const a = lag(true);
  console.log(`| ${c.key} | ${posts.length} | ${fmt(q(b, 0.5))} / ${fmt(Math.max(...b))} | ${fmt(q(a, 0.5))} / ${fmt(Math.max(...a))} |`);
}
for (const c of READ_CLOCKS) {
  if (!c.open) continue;
  // Market feeds: the age of the stored copy at each open-market minute, median and worst.
  const ages = (rs: number[]) => {
    const out: number[] = [];
    let i = 0;
    for (let t = from; t < to; t += 5 * MIN) {
      while (i + 1 < rs.length && rs[i + 1] <= t) i++;
      if (rs[i] <= t && readEveryMs(c.key, 1e15, t) < 1e15) out.push(t - rs[i]);
    }
    return out;
  };
  const b = phases(c.key).flatMap((ph) => ages(reads(c.key, false, ph)));
  const a = phases(c.key).flatMap((ph) => ages(reads(c.key, true, ph)));
  console.log(`| ${c.key} (copy age while ${c.open.market} trades) | – | ${fmt(q(b, 0.5))} / ${fmt(Math.max(...b))} | ${fmt(q(a, 0.5))} / ${fmt(Math.max(...a))} |`);
}
