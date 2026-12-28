// algo11: the test that keeps "every look has a judge" true. It reads the register and the code; no network, and the only
// database is an empty one in memory, to ask the look route which entries it reads.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { looksOf, type Entry } from "../algo10/calendar.ts";
import { verdictFor, verdictState } from "../test-ledger.ts";
import { judgedBy, notJudged } from "./judges.ts";

aliasImports();
const { allLooks, isLookRoute } = await import("./looks.server.ts");
const LIB = new URL("../", import.meta.url);
const src = (p: string) => readFileSync(new URL(p, LIB), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
const register = (JSON.parse(src("../../research/register.json")) as { entries: Entry[] }).entries;

const due = new Map<string, string>();
for (const e of register) {
  const looks = looksOf(e);
  if (looks.length && verdictState((await verdictFor(e.id, register as never)).verdict) === "open") due.set(e.id, looks[0].date);
}
const all = await allLooks(await migratedDb(), Date.parse("2026-12-28T12:00:00Z"), { dry: true });
const byRoute = new Set(all.entries.map((e) => e.registerId));
const elsewhere = judgedBy.flatMap(([, , ids]) => ids), listed = notJudged.flatMap(([, ids]) => ids);

/** The entries that nothing judges and nobody wrote down. */
const orphans = (ids: Iterable<string>) => [...ids].filter((id) => !byRoute.has(id) && !elsewhere.includes(id) && !listed.includes(id));

test("every open entry with a look date has a judge that is called, or is on the written list with a reason", () => {
  assert.equal(all.ok, true);
  assert.ok(due.size > 150 && byRoute.size > 30);
  assert.deepEqual(orphans(due.keys()).map((id) => `${due.get(id)} ${id}`), [], "give the entry a judge (algo11/looks.server.ts), or name it in algo11/judges.ts");
  assert.deepEqual(orphans([...due.keys(), "2027-01-01-a-new-entry-forward"]), ["2027-01-01-a-new-entry-forward"], "a new entry with no judge fails");
});

test("each line is true today: one place each, a real entry, a reason, and nothing on the list that the route reads", () => {
  const ids = [...elsewhere, ...listed];
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], "in two places");
  assert.deepEqual(ids.filter((x) => byRoute.has(x)), [], "the route already judges it");
  const known = new Set(register.map((e) => e.id));
  assert.deepEqual(ids.filter((x) => !known.has(x)), [], "not in the register");
  for (const [why] of notJudged) assert.ok(why.length > 40, why);
  // The list may only shrink: an entry registered after it was written needs a judge, not a reason.
  assert.deepEqual(listed.filter((id) => String(register.find((e) => e.id === id)?.registered).slice(0, 10) > "2026-12-28"), []);
});

/** Every file a route or a script reaches by import, static or not. */
function reached(): Set<string> {
  const start = (dir: string): string[] => readdirSync(new URL(dir, LIB)).flatMap((f) => (statSync(new URL(dir + f, LIB)).isDirectory() ? start(`${dir}${f}/`) : /\.test\./.test(f) || !/\.(ts|tsx|mjs)$/.test(f) ? [] : [dir + f]));
  const todo = [...start("../routes/"), ...start("../../scripts/")], seen = new Set<string>();
  while (todo.length) {
    const f = todo.pop()!, url = new URL(f, LIB).href;
    if (seen.has(url)) continue;
    seen.add(url);
    for (const m of code(f).matchAll(/(?:from|import)\s*\(?\s*["']((?:\.|@\/)[^"'?]+)["']/g)) {
      const at = m[1].startsWith("@/") ? new URL(`../${m[1].slice(2)}`, LIB).href : new URL(m[1], url).href;
      const real = [at, `${at}.ts`, `${at}.tsx`, `${at}/index.ts`].find((x) => /\.(ts|tsx|mjs)$/.test(x) && existsSync(new URL(x)));
      if (real && !seen.has(real)) todo.push(real);
    }
  }
  return seen;
}
test("each named judge exists, gives a verdict, and its caller calls it and is reached from a route or a script", () => {
  const live = reached();
  assert.ok(live.size > 300, `${live.size} files reached`);
  for (const [judge, caller] of judgedBy) {
    const [file, name] = judge.split("#");
    assert.match(code(file), new RegExp(`export (async )?function ${name}\\b`), judge);
    assert.match(code(file), /pass|judge|verdict/i, judge);
    assert.match(code(caller), new RegExp(`\\b${name}\\s*\\(`), `${caller} does not call ${name}`);
    assert.ok(live.has(new URL(caller, LIB).href), `${caller}: no route or script reaches it`);
  }
});

test("the one route is wired: every look name goes through it, inside the database window, and the night reads it", () => {
  const jobs = code("../routes/api/jobs.ts"), i = jobs.indexOf('if (modeArg === "looks" ||');
  assert.ok(i > 0);
  const block = jobs.slice(i, i + 900);
  for (const m of ["algo7-looks", "algo8-looks", "algo9-looks"]) assert.ok(isLookRoute(m) && block.includes(`modeArg === "${m}"`), m);
  assert.ok(block.indexOf("tickWindowOpen(new Date())") < block.indexOf("answerLooks(") && block.includes('params.get("dry") === "1"'));
  assert.doesNotMatch(jobs, /algo[789]\/looks\.server/, "no second way in");
  assert.match(code("algo2/nightly.server.ts"), /\["algo9", algo9Store\], \["algo11", algo11Store\]/);
});
