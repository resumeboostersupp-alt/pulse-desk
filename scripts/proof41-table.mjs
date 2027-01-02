// proof41: one table of every open test, from the register, the code and counts read from the site. No result of a test is read.
//   node --experimental-strip-types scripts/proof41-table.mjs [answer of /api/jobs?mode=open-tests-counts, saved as a file]
// Reads research/proof/round41-counts.json; counts in the file named on the command line fill in the tests it lacks.
// Writes research/proof/round41-table.json and research/proof/round41-table.md.
import fs from "node:fs";
import { LINES, RECORDS, isStudy } from "../src/lib/proof41/asks.ts";
import { SORTS, ASIDE, UNKNOWN, smallest, sortOf } from "../src/lib/proof41/rule.ts";
import { seasonDays } from "../src/lib/proof41/season.ts";
const { verdictFor, verdictState } = await import("../src/lib/test-ledger.ts");
const { looksOf } = await import("../src/lib/algo10/calendar.ts");
const { READINGS } = await import("../src/lib/audit33/dated.ts");
const { judgedBy, notJudged } = await import("../src/lib/algo11/judges.ts");

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const register = read("../research/register.json").entries, saved = read("../research/proof/round41-counts.json"), today = saved.today;
const ruleOnly = new Set(read("../research/tests/ledger-of-checks.json").entries.filter((e) => e.notAStrategy === "rule").map((e) => e.id));
const plain = new Map(read("../research/tests/ledger-of-checks.json").entries.map((e) => [e.id, e.question]));
const more = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], "utf8")).entries : [];
const had = new Set(saved.entries.map((e) => e.id));
const counts = [...saved.entries, ...more.filter((e) => !had.has(e.id)).map((e) => ({ ...e, from: "mode=open-tests-counts" }))];
const DAY = 86_400_000, gap = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY, plus = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const lookRoute = new Set(saved.entries.filter((e) => e.inLooks).map((e) => e.id));
const shown = new Set(read("../research/tests/shown-claims.json").claims.flatMap((c) => c.entries));
// A supplier's name in an id is left out; the rest of the id finds the entry.
const nameOf = (id) => id.replace(/^(2026-12-09)-.*?-(explosive4-bars-survivor-audit|rule-sweep-sample)$/, "$1-...-$2");

const out = [];
for (const e of register) {
  const v = await verdictFor(e.id, register), looks = looksOf(e);
  const open = verdictState(v.verdict) === "open", ahead = looks.filter((l) => l.date >= today);
  if (!open) {
    const day = ahead[0]?.date ?? READINGS.filter((r) => r.id === e.id).flatMap((r) => [r.from, r.to, r.heldUntil]).filter((d) => d && d >= today).sort()[0];
    if (day) out.push({ id: e.id, question: plain.get(e.id) ?? null, closed: v.verdict, lookDay: day, sort: null });
    continue;
  }
  const line = LINES.find((l) => l.id === e.id);
  if (!line) {
    const study = isStudy(e.id);
    if (!study && !RECORDS.includes(e.id) && !ruleOnly.has(e.id) && e.passRule) throw new Error(`${e.id} has a rule and no line in asks.ts`);
    out.push({ id: nameOf(e.id), question: plain.get(e.id) ?? String(e.claim ?? e.why ?? "").slice(0, 120), kind: null, lookDay: ahead[0]?.date ?? null, sort: study ? ASIDE[1] : ASIDE[0] });
    continue;
  }
  const parts = counts.filter((c) => c.id === e.id), since = line.since ?? e.registered;
  const c = (line.part ? parts.find((p) => p.part === line.part) : null) ?? [...parts].sort((a, b) => b.units - a.units)[0] ?? null;
  const by = line.by !== undefined ? line.by : (looks.at(-1)?.date ?? null), next = ahead[0]?.date ?? by;
  const first = c?.first ?? since, seen = Math.max(1, gap(first, today));
  let count = null, planned = line.planned ? { units: line.planned[0], days: line.planned[1] } : null, none = false;
  if (c) {
    const units = line.use === "ready" ? (c.ready ?? 0) : c.units;
    const days = line.daily ? Math.round(seen) : line.needsDays && line.needs === line.needsDays ? units : c.days || Math.min(units, Math.round(line.kind === "stock" || line.kind === "options" ? (seen * 5) / 7 : seen));
    none = c.units > 0 && units === 0;
    count = { units, ready: c.ready ?? 0, days, first: units ? first : null, last: c.last ?? (units ? today : null), perWeek: units ? (units / seen) * 7 : null };
  }
  // Rows are there but none is a case yet (no alarm, no answer): it collects, and at its present pace it ends with none.
  if (none) planned ??= { units: 0, days: 0 };
  // The stored rows are not its units: the calendar says how many it will have; whether it collects is still asked of the rows.
  const pace = (line.rowsOnly || by == null) && count?.units ? null : count;
  // No last day: it is read at its count, so it gets there while it collects.
  if (by == null && count?.units) planned = { units: Math.max(count.units, line.needs ?? 0), days: Math.max(count.days, line.needsDays ?? Math.round(((line.needs ?? 0) * count.days) / count.units)) };
  // Time in which a case can still arise and end: the last hold before the day is taken off, and a sport's closed months.
  const holds = line.hold > 1 ? Math.round((line.hold * 7) / 5) : 0;
  const end = by == null ? null : plus(today, Math.max(0, seasonDays(line.season ?? null, today, plus(by, -holds))));
  const judge = lookRoute.has(e.id) || judgedBy.some(([, , ids]) => ids.includes(e.id));
  const why = notJudged.find(([, ids]) => ids.includes(e.id))?.[0] ?? null;
  const silent = count?.units && count.last && gap(count.last, today) > (line.quiet ?? 10);
  const r = sortOf({ double: line.double, judge, since, by: end, needs: line.needs, needsDays: line.needsDays, quiet: line.quiet, notYet: line.notYet ?? (none ? "rows, no case yet" : undefined), ask: { measure: line.m, hold: line.hold, bar: line.bar, hangs: line.day ? "day" : "apart", spread: line.spread }, count: silent ? count : pace, planned }, today);
  // How many times as many cases and days it would take to see an effect an honest person could hope for.
  const ask = { measure: line.m, hold: line.hold, bar: line.bar, hangs: line.day ? "day" : "apart", spread: line.spread };
  let times = null;
  if (r.sort === SORTS[1] && r.believable) for (times = 1; times < 1000 && !(smallest(r.expected * times, r.expectedDays * times, ask) <= r.believable); times = Math.round(times * 1.02 * 100) / 100 + 0.01);
  out.push({
    id: e.id, question: plain.get(e.id) ?? line.q ?? null, kind: line.kind, measures: line.m, lookDay: next, lastDay: by, looks: looks.length, needs: line.needs, needsDays: line.needsDays,
    have: count ? { units: count.units, ready: c.ready, ofDays: c.days || null, part: c.part ?? null, parts: parts.length, from: c.from } : null, aWeek: count?.perWeek ? Math.round(count.perWeek * 10) / 10 : null,
    expected: r.expected, expectedDays: r.expectedDays, smallest: r.smallest == null ? null : Math.round(r.smallest * 1000) / 1000, believable: r.believable, timesMore: times == null ? null : Math.round(times * 10) / 10, basis: r.basis, tight: r.tight, young: count != null && gap(since, today) < 14, judge, noJudgeWhy: judge ? null : why, sameAs: line.double ?? null, behindAPage: shown.has(e.id), waits: line.notYet ?? null, note: line.note ?? null, sort: r.sort,
  });
}
const tally = (rows, f) => rows.reduce((t, r) => ((t[f(r)] = (t[f(r)] ?? 0) + 1), t), {});
const tests = out.filter((r) => r.kind), bySort = tally(out, (r) => r.sort ?? "closed, a look day left"), kinds = [...new Set(tests.map((r) => r.kind))].sort(), all = [...SORTS, UNKNOWN];
const byKind = Object.fromEntries(kinds.map((k) => [k, tally(tests.filter((r) => r.kind === k), (r) => r.sort)]));
fs.writeFileSync(new URL("../research/proof/round41-table.json", import.meta.url), JSON.stringify({ about: saved.about, today, register: register.length, open: out.filter((r) => r.sort).length, questions: tests.length, bySort, byKind, entries: out }, null, 1) + "\n");
const say = (r) => (r.measures === "count" || r.smallest == null ? "" : r.measures === "money" ? `${(r.smallest * 100).toFixed(1)} cents a $1 share` : r.measures === "list" || r.measures === "event" ? `${r.smallest.toFixed(1)} points a hold` : r.measures === "chance" ? `${r.smallest.toFixed(2)} of a day's scatter` : r.measures === "rank" ? `rank ${r.smallest.toFixed(3)}` : `${(r.smallest * 100).toFixed(0)} in 100`);
const cell = (x) => String(x ?? "").replaceAll("|", "/"), units = (r) => (r.have ? `${r.have.units}${r.have.ready != null && r.have.ready !== r.have.units ? ` (${r.have.ready} ready)` : ""}` : "not counted");
const head = `| Entry | Asks | Kind | Next look, last day | Has | Needs | Will have | Smallest true effect it can see | Judge | Same as | Sort |\n|---|---|---|---|---|---|---|---|---|---|---|`;
const rowOf = (r) => `| ${r.id} | ${cell(r.question)} | ${r.kind} | ${r.lookDay ?? "at its count"}${r.lastDay && r.lastDay !== r.lookDay ? `, ${r.lastDay}` : ""} | ${units(r)} | ${r.needs ?? ""}${r.needsDays ? ` on ${r.needsDays} days` : ""} | ${r.expected ?? "?"}${r.basis === "calendar" ? " (calendar)" : ""} | ${say(r)} | ${r.judge ? "yes" : "no"} | ${r.sameAs ? r.sameAs.slice(5) : ""} | ${r.sort}${r.tight ? " (tight)" : ""}${r.young && r.basis === "counted" ? " (young)" : ""} |`;
const order = (a, b) => ((a.lookDay ?? "9999") < (b.lookDay ?? "9999") ? -1 : (a.lookDay ?? "9999") > (b.lookDay ?? "9999") ? 1 : a.id < b.id ? -1 : 1);
const md = `# Every open test on ${today}\n\nMade by \`scripts/proof41-table.mjs\` from the register, the code and counts only. No result was read. How to read it: [round41.md](round41.md).\n\n## Totals by kind\n\n| Kind | ${all.join(" | ")} | All |\n|---|${all.map(() => "---").join("|")}|---|\n${kinds.map((k) => `| ${k} | ${all.map((s) => byKind[k][s] ?? 0).join(" | ")} | ${tests.filter((r) => r.kind === k).length} |`).join("\n")}\n| all | ${all.map((s) => tests.filter((r) => r.sort === s).length).join(" | ")} | ${tests.length} |\n\n## The ${tests.length} questions, by look day\n\n${head}\n${[...tests].sort(order).map(rowOf).join("\n")}\n\n${ASIDE.map((a) => { const xs = out.filter((r) => r.sort === a); return `## ${a[0].toUpperCase()}${a.slice(1)} (${xs.length})\n\n${xs.map((r) => `- ${r.id}: ${cell(r.question)}`).join("\n")}`; }).join("\n\n")}\n\n## Closed already, with a look day left (${out.filter((r) => r.closed).length})\n\n${out.filter((r) => r.closed).map((r) => `- ${r.id}: ${r.lookDay}`).join("\n")}\n`;
fs.writeFileSync(new URL("../research/proof/round41-table.md", import.meta.url), md);
console.log(bySort); console.table(byKind);
