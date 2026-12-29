// algo20: where every open test stands, out of the register, the test ledger and the code. Nothing is typed here: dates come
// from algo10's calendar, judges from algo11's list and the look route itself (asked on an empty database in memory),
// markets from sig21's map. No network, no stored row, no outcome.
//   node --experimental-strip-types --import ./scripts/no-real-fetch.mjs research/algo20/state.ts
import { readFileSync, writeFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../../src/lib/test-pglite.ts";
import { looksOf, type Entry } from "../../src/lib/algo10/calendar.ts";
import { judgedBy, notJudged } from "../../src/lib/algo11/judges.ts";
import { verdictFor, verdictState } from "../../src/lib/test-ledger.ts";
import { placementOf } from "../../src/lib/sig21/map.ts";

aliasImports();
const { allLooks } = await import("../../src/lib/algo11/looks.server.ts");
const at = (p: string) => new URL(`../../${p}`, import.meta.url);
const register = (JSON.parse(readFileSync(at("research/register.json"), "utf8")) as { entries: Entry[] }).entries;
const route = new Set((await allLooks(await migratedDb(), Date.parse("2026-12-29T12:00:00Z"), { dry: true })).entries.map((e) => e.registerId));
const judge = (id: string): string | null => (route.has(id) ? "mode=looks" : (judgedBy.find(([, , ids]) => ids.includes(id))?.[0] ?? null));
const reason = (id: string): string | null => notJudged.find(([, ids]) => ids.includes(id))?.[0] ?? null;

const open: Array<{ id: string; looks: ReturnType<typeof looksOf>; judge: string | null; why: string | null; markets: string[]; family: string[] }> = [];
const states: Record<string, number> = {}, algo: Record<string, string> = {};
for (const e of register) {
  const v = (await verdictFor(e.id, register as never)).verdict, s = verdictState(v);
  states[v] = (states[v] ?? 0) + 1;
  if (/-(algo1[0-9]|bp13|buys14|weak46)-/.test(e.id)) algo[e.id] = v;
  if (s !== "open") continue;
  const p = placementOf(e as never) as { rows?: ReadonlyArray<readonly [string, string, string]> } | null;
  open.push({ id: e.id, looks: looksOf(e), judge: judge(e.id), why: reason(e.id), markets: [...new Set((p?.rows ?? []).flatMap((r) => r[1].split(" ")))], family: [...new Set((p?.rows ?? []).map((r) => r[0]))] });
}
const quarter = open.flatMap((o) => o.looks.filter((l) => l.date >= "2027-01-01" && l.date <= "2027-03-31").map((l) => ({ date: l.date, id: o.id, look: `${l.look} of ${l.of}`, needs: l.needs, unit: l.unit, when: l.when, judge: o.judge, why: o.why }))).sort((a, b) => (a.date + a.id < b.date + b.id ? -1 : 1));
const BET = new Set(["ke", "km", "kp", "ko", "pe", "pm", "pp", "po", "sp", "w", "pr"]);
const contracts = open.filter((o) => o.markets.some((m) => BET.has(m))).map((o) => ({ id: o.id, first: o.looks[0]?.date ?? null, last: o.looks.at(-1)?.date ?? null, markets: o.markets.join(" "), family: o.family.join(" "), judge: o.judge }));
const undated = open.filter((o) => !o.looks.length).map((o) => o.id);
writeFileSync(at("research/algo20/state.json"), `${JSON.stringify({ about: "Made by research/algo20/state.ts from the register, the ledger and the code. No stored row, no outcome.", entries: register.length, verdicts: states, open: open.length, looksInFirstQuarter: quarter, openOnContracts: contracts, openWithoutADate: undated, sinceRound10: algo }, null, 1)}\n`);
console.log(JSON.stringify({ entries: register.length, states, open: open.length, quarter: quarter.length, noJudge: quarter.filter((q) => !q.judge).length, contracts: contracts.length, undated: undated.length }));
process.exit(0);
