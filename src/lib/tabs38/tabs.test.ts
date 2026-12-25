// tabs38, round 7 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Pure functions where there is one; source checks for page changes that have none. The local walk
// (research/tabs38/audit.md) shows each one drawn where a bet tab is not involved.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// No test here may reach a network: any real request fails the test.
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`tabs38 tests: a real request was attempted (${String(input).slice(0, 80)})`);
}) as typeof fetch;

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const src = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
// The scripts' plain .mjs helpers, loaded by a computed path so the typecheck does not take them into the program
// (checkJs would type their untyped parameters).
const script = (f: string): Promise<Record<string, any>> => import(new URL(`../../../scripts/${f}`, import.meta.url).href);

test("the quiet note on a phone is a full-width strip on the bottom bar; a computer keeps the corner pill", () => {
  const q = comp("quiet-note.tsx");
  const cls = q.match(/data-quiet-note\n\s+title="[^"]+"\n\s+className="([^"]+)"/)?.[1] ?? "";
  assert.ok(cls, "the note's class list");
  // Phone: the whole width, resting on the bar (4rem of buttons and its 1 px border), the bar's own colour.
  for (const c of ["fixed", "inset-x-0", "bottom-[calc(4rem+1px+env(safe-area-inset-bottom))]", "border-t", "bg-surface/95", "text-center"]) assert.ok(cls.split(" ").includes(c), c);
  // Computer: the corner pill as before.
  for (const c of ["lg:inset-x-auto", "lg:bottom-2", "lg:right-2", "lg:rounded-md", "lg:border", "lg:bg-bg/90"]) assert.ok(cls.split(" ").includes(c), c);
  assert.ok(!cls.split(" ").includes("right-2"), "no floating corner on a phone");
  // The bar the strip rests on is h-16 (4rem) with a top border.
  assert.match(comp("desk.tsx"), /<nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t /);
  assert.match(comp("desk.tsx"), /className=\{`flex h-16 w-full flex-col/);
});

test("the Weather card is photographed by the key shots, found by its group name", async () => {
  const { KEY_SHOTS } = await script("key-shots-lib.mjs");
  const shot = KEY_SHOTS.find((s: { id: string }) => s.id === "weather-pick");
  // tabs39: the first pair that is drawn (a decided day folds its pair away).
  assert.deepEqual(shot, { id: "weather-pick", path: "/?tab=weather&v=ladders", scrollTo: '[data-pick-pair="Weather"]:visible' });
  const desk = comp("desk.tsx");
  assert.match(desk, /<div className="mb-3" data-pick-pair=\{group \?\? ""\}>/);
  assert.match(desk, /<PickPair group="Weather" /);
});

test("Weather › Ladders: a phone starts with three stations' ladders", () => {
  const desk = comp("desk.tsx");
  const at = desk.indexOf('<PhoneList as="div" first={3} total={(cities ?? []).length} noun="stations\' ladders" className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">'); // items-start since tabs39
  assert.ok(at > 0);
  assert.ok(desk.indexOf("const dayBlock = (forecast: WeatherCity", at) > at, "the stations' sections are inside it");
  assert.ok(desk.indexOf("</PhoneList>", at) < desk.indexOf('<PickScore group="Weather" />', at));
});

test("quiet sweep: a page that drew only on the second look is named slow, not blank", async () => {
  const { QUIET_BLANK_CHARS, SECOND_LOOK_MS, sweepVerdict } = await script("quiet-sweep-lib.mjs");
  const rec = (extra: object) => ({ tab: "markets", outsideHosts: {}, socketsHeld: [], cspRefusals: [], note: true, cspHeader: true, textChars: 157, file: null, error: null, ...extra });
  assert.ok(SECOND_LOOK_MS > 30_000, "past the price board's own 30 s deadline");
  assert.deepEqual(sweepVerdict(rec({})).problems, ["blank in the quiet view (157 characters in main)"]);
  assert.deepEqual(sweepVerdict(rec({ secondLook: { chars: 120, afterMs: 70_000 } })).problems, ["blank in the quiet view (157 characters in main)"]);
  assert.deepEqual(sweepVerdict(rec({ secondLook: { chars: 26_075, afterMs: 41_400 } })).problems, ["slow in the quiet view: 157 characters in main at first, 26075 after 41 s"]);
  assert.equal(sweepVerdict(rec({ textChars: QUIET_BLANK_CHARS, secondLook: undefined })).clean, true);
  const run = src("scripts/quiet-sweep.mjs");
  assert.match(run, /if \(rec\.textChars < QUIET_BLANK_CHARS\) \{/);
  assert.match(run, /\{ timeout: SECOND_LOOK_MS \}\)\.catch\(\(\) => \{\}\);/);
});

test("tables: figure columns right-aligned (crypto and stock sentiment, the edge page's forward table); boxed tables keep their header", () => {
  const sb = comp("sentiment-board.tsx");
  for (const h of ["Experts", "Change", "Public and media", "Coverage"]) assert.match(sb, new RegExp(`<th className="px-2 py-1 text-right font-medium" title=[^>]+>${h}</th>`), h);
  assert.equal((sb.match(/<td className="px-2 py-1\.5 text-right/g) ?? []).length, 4);
  const pe = comp("pm-edge.tsx");
  assert.match(pe, /text-right font-medium">Settled questions<\/th>/);
  assert.match(pe, /text-right font-medium">Log loss: source \/ quote<\/th>/);
  const ex = comp("exploder-study.tsx");
  assert.equal((ex.match(/<div className="mt-2 max-h-96 overflow-auto">\n\s+<table className="w-full text-xs">\n\s+\{\/\*[^\n]+\*\/\}\n\s+<thead className="sticky top-0 z-10 bg-bg">/g) ?? []).length, 2);
  assert.match(comp("market-wide.tsx"), /max-h-80 overflow-auto">\n\s+<table className="w-full text-left text-sm">\n\s+\{\/\*[^\n]+\*\/\}\n\s+<thead className="sticky top-0 z-10 bg-surface">/);
});

test("Track record's scorecard names the figure to beat once: the standing already carries it", async () => {
  const { standing } = await import("../models8/track-record.ts");
  const row = (t: number | null, n = 3602) => ({ n, days: 23, brier: { model: 0.189, baseline: 0.178 }, tVsBaseline: t, baseline: "the exchange's price" });
  const sc = comp("models8-scorecard.tsx");
  assert.match(sc, /\{s\.word === "few" \? `\$\{r\.baseline\}: \$\{s\.text\}` : s\.text\}/);
  assert.doesNotMatch(sc, /\{r\.baseline\}: \{s\.text\}/);
  // Every standing but "too few" names the figure itself, so the cell reads once.
  for (const t of [4.2, -3, 0.5]) assert.match(standing(row(t)).text, /the exchange's price/);
  assert.doesNotMatch(standing(row(4.2, 10)).text, /the exchange's price/, "too few: the cell adds the name");
});

test("Today's signals: with no starred reading, the calls run in two columns across the card (the holder matches)", () => {
  const st = comp("signals-today.tsx");
  assert.match(st, /const CALLS_TWO_COLUMNS = "grid md:grid-cols-2 md:gap-x-6 \[&>li\]:border-t \[&>li\]:border-border \[&>li:first-child\]:border-t-0 md:\[&>li:nth-child\(2\)\]:border-t-0";/);
  assert.match(st, /<div className=\{`mt-2 grid gap-3 \$\{rows\.starred\.length \? "md:grid-cols-2" : ""\}`\}/);
  // uiux9: the list is a PhoneList (a phone starts with five calls); the same classes.
  assert.match(st, /<PhoneList first=\{CALLS_PHONE_FIRST\} total=\{rows\.strongest\.length\} noun="calls" className=\{rows\.starred\.length \? "divide-y divide-border" : CALLS_TWO_COLUMNS\}>\{rows\.strongest\.map\(item\)\}<\/PhoneList>/);
  // The placeholder drawn while the view is read takes the same shape, so Today does not jump when it lands.
  assert.match(st, /<div className=\{`mt-2 grid gap-3 \$\{starred \? "md:grid-cols-2" : ""\}`\}>/);
  assert.match(st, /<ul className=\{`\$\{starred \? "divide-y divide-border" : CALLS_TWO_COLUMNS\} \$\{phoneCut\(CALLS_PHONE_FIRST, 12, false\)\}`\}>/);
});

test("an old moved sub-tab link keeps its sub-tab: the views take the route's first read once", () => {
  const pv = comp("ui/page-views.tsx");
  assert.match(pv, /const fromRoute = useRef<string \| null>\(initialView\);/);
  assert.match(pv, /const routed = fromRoute\.current;\n\s+fromRoute\.current = null;\n\s+const chosen = asked \?\? \(forThis \? url\.searchParams\.get\(VIEW_PARAM\) : null\) \?\? routed;/);
  // The route still hands the moved page and sub-tab over (tabs37).
  assert.match(src("src/routes/index.tsx"), /return <Desk initialTab=\{moved\?\.tab \?\? first\} initialView=\{moved\?\.v \?\? view\} \/>;/);
});

test("phone folds: the market page's What people are saying, and the dividends method notes on Everything", () => {
  const desk = comp("desk.tsx");
  assert.match(desk, /<PhoneFold holds="what people are saying \(experts and media; untested\)" className="mb-4"><div className="empty:hidden"><Suspense fallback=\{null\}><SayingBlock /);
  assert.equal((desk.match(/<SayingBlock /g) ?? []).length, 1);
  const dv = comp("dividends-tab.tsx");
  assert.match(dv, /return pageView\.all \? <PhoneFold holds=\{holds\}>\{children\}<\/PhoneFold> : <>\{children\}<\/>;/);
  const at = dv.indexOf('<PhoneFoldInAll holds="the method\'s 13 notes">');
  assert.ok(at > 0 && dv.indexOf("</PhoneFoldInAll>", at) > dv.indexOf("Ex-dividend day.", at));
  assert.equal((dv.slice(at, dv.indexOf("</PhoneFoldInAll>", at)).match(/<li>/g) ?? []).length, 13, "the hold's count matches the notes");
});

test("request budgets: the Used column is right-aligned figures", () => {
  const ds = comp("data-status.tsx");
  assert.match(ds, /<th className="py-1 text-right font-medium">Used<\/th>/);
  assert.match(ds, /<td className="py-1 text-right align-top font-mono tabular-nums">\{b\.used\}<\/td>/);
});

// Brief item 5 (Policy reports after weak3). Live check 51524787139 (build a2d77d1b, weak3 deployed) still read "Policy
// reports: 49 of 49 pages (eval from index-....js x49)". The script: package.json said "sideEffects": false, so the
// bundler dropped router.tsx's bare `import "@/lib/zod-jitless"` (nothing is used from it), config({ jitless: true })
// never ran and zod's eval probe stayed in every page. The same trap src/lib/outside/env-alias.ts names. The list now
// names that one file as having side effects; every other module stays free to drop.
test("package.json keeps zod-jitless as the one module with side effects, so the bundle runs it", () => {
  const pkg = JSON.parse(src("package.json"));
  assert.deepEqual(pkg.sideEffects, ["./src/lib/zod-jitless.ts"]);
  assert.match(src("src/router.tsx").split("\n").find((l) => l.startsWith("import ")) ?? "", /^import "@\/lib\/zod-jitless";$/);
});

test("the bundler drops a bare import under sideEffects false and keeps it under the repo's list (toy build)", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createRequire } = await import("node:module");
  const { execFileSync } = await import("node:child_process");
  const req = createRequire(new URL("../../../package.json", import.meta.url));
  const { build } = (await import(req.resolve("rolldown"))) as { build: (o: Record<string, unknown>) => Promise<unknown> };
  const run = async (sideEffects: unknown): Promise<string> => {
    const dir = mkdtempSync(join(tmpdir(), "tabs38-sidefx-"));
    try {
      mkdirSync(join(dir, "src/lib"), { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "toy", type: "module", sideEffects }));
      writeFileSync(join(dir, "src/lib/zodlike.js"), "export const g = { jitless: false };\nexport function config(c) { Object.assign(g, c); }\nexport const z = { object: (s) => { if (!g.jitless) console.log('probe'); return s; } };\n");
      writeFileSync(join(dir, "src/lib/zod-jitless.ts"), "import { config } from './zodlike.js';\nconfig({ jitless: true });\nexport const ZOD_JITLESS = true;\n");
      writeFileSync(join(dir, "src/bridge.js"), "import { z } from './lib/zodlike.js';\nexport const S = z.object({ a: 1 });\n");
      writeFileSync(join(dir, "src/entry.js"), "import './lib/zod-jitless.ts';\nimport { S } from './bridge.js';\nconsole.log('schema', S.a);\n");
      await build({ cwd: dir, input: join(dir, "src/entry.js"), output: { file: join(dir, "dist/entry.js") }, logLevel: "silent" });
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      delete env.NODE_OPTIONS;
      return execFileSync(process.execPath, [join(dir, "dist/entry.js")], { env, encoding: "utf8" }).trim();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const before = await run(false);
  const after = await run(JSON.parse(src("package.json")).sideEffects);
  assert.match(before, /probe/, `positive control: ${before}`);
  assert.doesNotMatch(after, /probe/, after);
});
