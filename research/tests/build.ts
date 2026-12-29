// tests1 (2026-12-29): one row per register entry, for the ten-round audit of the tests.
//   node --experimental-strip-types research/tests/build.ts          prints the tables' counts
//   node --experimental-strip-types research/tests/build.ts --write  writes research/tests/ledger-of-checks.json
// `from` says how each field was got: "code" is read from the register, the test ledger, sig21's map, algo10's calendar
// or the source files; "words" is a pattern over the entry's own text and may be missing; "hand" is a reader's answer
// (readings.json, shown-claims.json). No outcome is read: verdicts come from the ledger as the site shows them. `shown` can miss an entry a page reaches
// only through a results file; round 9 reads the pages themselves.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { looksOf } from "../../src/lib/algo10/calendar.ts";
import { CATALOGUE } from "../../src/lib/leaderboard.ts";
import { HOLDS_UP } from "../../src/lib/holds-up.ts";
import { SIGNALS } from "../../src/lib/board.ts";
import { SIGNALS_REGISTRY } from "../../src/lib/signals/registry.ts";
import { FAMILIES, MARKETS } from "../../src/lib/sig21/axes.ts";
import { placementOf } from "../../src/lib/sig21/map.ts";
import { verdictFor, type RegisterEntry } from "../../src/lib/test-ledger.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const json = (p: string) => JSON.parse(readFileSync(`${root}${p}`, "utf8"));
export const register = (json("research/register.json") as { entries: RegisterEntry[] }).entries;
const readings = json("research/tests/readings.json").entries as Record<string, [string, string, string]>;
const claims = json("research/tests/shown-claims.json").claims as Array<{ kind: string; page: string; words: string; entries: string[]; asksThat: string; note: string }>;

export const FROM = { market: "code", family: "code", measure: "code", side: "words", span: "words", unit: "words", shown: "hand and code", namedIn: "code", state: "code", judgedOn: "code", question: "hand", canAnswer: "hand", because: "hand" } as const;
const MEASURES = { after: "a return after costs", before: "a return before costs", score: "how close a chance is, no trade", saving: "a better way to place a trade" } as const;
const text = (e: RegisterEntry, keys: readonly string[]) => keys.map((k) => (e as Record<string, unknown>)[k]).filter((x) => x != null).map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
const first = (s: string, re: RegExp) => s.match(re)?.[0]?.replace(/\s+/g, " ").trim() ?? null;

/** The side the entry's claim names, by its words; null where it names none. */
export function sideOf(s: string): string | null {
  const sell = /\b(short(s|ing)?\b(?! interest| volume| squeeze| night)|laggards?|trails?|SELL)\b/.test(s), buy = /\b(buy(s|ing)?|BUY|beats? SPY|long)\b/.test(s);
  return sell && buy ? "buy and sell" : sell ? "sell or avoid" : buy ? "buy" : null;
}
/** The span it is judged on, by its words. */
export const spanOf = (s: string): string | null => first(s, /\b\d+(?:(?:,| or| and| to|\/)\s*\d+)*[- ](?:NYSE |trading )?(?:sessions?|bars?|days?|hours?|minutes?|months?|weeks?)\b/) ?? first(s, /\b(?:at|to|until) (?:the )?(?:settlement|kickoff|close)\b/);
export const unitOf = (s: string): string | null => first(s, /\b[Oo]ne (?:unit|row|block|contract|event|game|station-day|month|session|decision date|pair|name|trade)\b[^.;:]{0,60}/) ?? first(s, /\bper (?:session|contract|event|game|station-day|month|day|pair|week|unit)\b/);

export async function build() {
  // Results files and the ledgers name every entry, so they say nothing about what a page shows.
  const files = execSync("git ls-files src", { cwd: root, maxBuffer: 1e8 }).toString().trim().split("\n").filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|results?\.ts$|changelog|test-ledger|sig21\/|algo1[01]\/|rating-words\.ts/.test(f)).map((f) => [f, readFileSync(root + f, "utf8")] as const);
  const lists = [
    ...CATALOGUE.flatMap((c) => [c.history, c.forward].filter(Boolean).map((id) => [id!, `Track record: ${c.name} (${c.where})`] as const)),
    ...HOLDS_UP.map((h) => [h.registerId, `Proof, What holds up: ${h.claim}`] as const),
    ...SIGNALS.flatMap((s) => [s.registerId, s.forwardRegisterId].filter(Boolean).map((id) => [id!, `Today's board: ${s.name}`] as const)),
    ...SIGNALS_REGISTRY.flatMap((s) => s.registerIds.map((id) => [id, `Signals strip (${s.tabs.join(", ")}): ${s.name}`] as const)),
    ...claims.flatMap((c) => c.entries.map((id) => [id, `${c.page}: ${c.words}`] as const)),
  ];
  const rows = [];
  for (const e of register) {
    const [canAnswer, question, because] = readings[e.id] ?? ["not read", "", ""];
    const p = placementOf(e) as { rows?: Array<[string, string, string]>; reason?: string } | null;
    const v = await verdictFor(e.id, register);
    const claim = text(e, ["claim", "rule", "describes", "hypothesis", "change"]), test = text(e, ["claim", "horizon", "horizons", "outcome", "unit", "cell", "test", "data", "passRule"]);
    const shown = [...new Set(lists.filter(([id]) => id === e.id).map(([, w]) => w))];
    const namedIn = files.filter(([, t]) => t.includes(e.id)).map(([f]) => f.replace(/^src\//, "")), parts = namedIn.filter((f) => f.startsWith("components/")).map((f) => f.slice(11));
    rows.push({
      id: e.id, registered: (e as { registered?: string }).registered ?? null, question,
      market: p?.rows ? [...new Set(p.rows.flatMap((r) => r[1].split(" ")))].map((m) => MARKETS[m as keyof typeof MARKETS] ?? m) : null,
      family: p?.rows ? [...new Set(p.rows.map((r) => FAMILIES[r[0] as keyof typeof FAMILIES] ?? r[0]))] : null,
      measure: p?.rows ? [...new Set(p.rows.map((r) => MEASURES[r[2] as keyof typeof MEASURES] ?? r[2]))] : null,
      notAStrategy: p?.reason ?? null,
      side: sideOf(claim), span: spanOf(test), unit: unitOf(test),
      shown: shown.length ? shown : parts.length ? [`its id stands in the page code of ${parts.join(", ")}`] : ["nothing found beyond its own line in the list of tests"],
      namedIn,
      state: v.verdict, judgedOn: looksOf(e).map((l) => l.date),
      canAnswer: canAnswer === "yes" ? "yes" : `${canAnswer}, because`, because,
      checks: Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10].map((r) => [r, "not checked yet"])),
    });
  }
  return { about: "tests1 (2026-12-29): every register entry: what it asks, on what, who sees it, its state, and whether it can answer. Rounds 2 to 10 fill `checks` with how and by which result, or 'not checked, because'.", from: FROM, claims, entries: rows };
}

export const print = (x: Awaited<ReturnType<typeof build>>) => `{\n"about": ${JSON.stringify(x.about)},\n"from": ${JSON.stringify(x.from)},\n"claims": [\n${x.claims.map((c) => JSON.stringify(c)).join(",\n")}\n],\n"entries": [\n${x.entries.map((e) => JSON.stringify(e)).join(",\n")}\n]\n}\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const x = await build();
  const count = (k: (e: (typeof x.entries)[number]) => string) => Object.entries(x.entries.reduce<Record<string, number>>((m, e) => ({ ...m, [k(e)]: (m[k(e)] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w} ${n}`).join(", ");
  console.log(`${x.entries.length} entries. Can answer: ${count((e) => e.canAnswer)}. State: ${count((e) => e.state)}.`);
  console.log(`On a page: ${x.entries.filter((e) => !/^nothing/.test(e.shown[0]!)).length}. Side read ${x.entries.filter((e) => e.side).length}, span ${x.entries.filter((e) => e.span).length}, unit ${x.entries.filter((e) => e.unit).length}.`);
  if (process.argv.includes("--write")) writeFileSync(`${root}research/tests/ledger-of-checks.json`, print(x));
}
