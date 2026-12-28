// algo17: the one reading of stored history under 2026-12-28-algo17-drift-alarm-v2-own-chance. Run in Actions only:
//   node --experimental-strip-types research/algo17/study.mjs
// Pages the forecasts table through the site's read-only export, inside the database window. Of each row it keeps the seven
// values the alarm may read, and only for a contract's first crowd row in a covered family. Every other field, each test
// version's own chance included, is dropped on the line that reads it.
import { answer, daysOf, DRIFT, walk } from "../../src/lib/algo17/drift.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
const iso = (x) => (x == null ? null : new Date(x).toISOString());

const first = new Map();
let after = null, rows = 0, pages = 0, fails = 0;
for (;;) {
  while (!inWindow()) await sleep(5000);
  const res = await fetch(`${base}?backup=page&table=estimates&limit=5000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
  if (!res || res.status !== 200) {
    if (++fails > 4) throw new Error(`the export answered ${res?.status ?? "nothing"} on page ${pages}`);
    await sleep(15_000);
    continue;
  }
  const page = await res.json();
  for (const line of page.lines) {
    const r = JSON.parse(line);
    rows += 1;
    if (r.kind !== "crowd") continue;
    const made = Date.parse(r.made_at), was = first.get(r.subject);
    if (was && was.made <= made) continue;
    first.set(r.subject, { made, subject: r.subject, group: r.detail?.group ?? null, due: iso(r.due_at), quoted: r.quoted == null ? null : Number(r.quoted), ours: typeof r.detail?.ours === "number" ? r.detail.ours : null, hit: r.hit ?? null, gradedAt: iso(r.graded_at) });
  }
  pages += 1;
  if (page.done) break;
  after = page.next;
  await sleep(300);
}
const now = Date.now(), all = [...first.values()].filter((r) => DRIFT.families.includes(r.group));
console.log(`${rows} rows, ${pages} pages, ${all.length} first rows in the covered families, ${iso(now)}`);

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rd = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const out = [];
for (const family of DRIFT.families) {
  const { days } = daysOf(all, family, now), xs = days.map((d) => d.gap);
  const said = { ...answer(all, family, now), firstDay: days[0]?.day ?? null, peak: rd(walk(xs).peak) };
  if (xs.length < 5) { out.push(said); continue; }
  const early = xs.slice(0, Math.floor(xs.length * 0.6)), m = mean(early), e = early.map((x) => x - m);
  const ss = e.reduce((a, x) => a + x * x, 0);
  const lag1 = e.slice(1).reduce((a, x, i) => a + x * e[i], 0) / ss;
  // A break as large as the family's own gap, from the first watched day on.
  const w = walk(xs.map((x, i) => (i >= DRIFT.minDays ? x + Math.abs(m) : x)));
  const cut = xs.slice(DRIFT.minDays);
  out.push({ ...said, earlyDays: early.length, earlyGap: rd(m), daySwing: rd(Math.sqrt(ss / (early.length - 1))), relatedDays: rd(lag1), relatedDaysGiveOrTake: rd(1 / Math.sqrt(early.length)),
    gapFirst15: rd(mean(xs.slice(0, DRIFT.minDays))), gapWatched: cut.length ? rd(mean(cut)) : null,
    addedBreak: { size: rd(Math.abs(m)), noticedAfterDays: w.alarms[0] ? w.alarms[0].at - DRIFT.minDays + 1 : null, peak: rd(w.peak) } });
}
console.log(JSON.stringify({ registerId: DRIFT.registerId, version: DRIFT.version, at: iso(now), bar: DRIFT.bar, families: out }, null, 1));
