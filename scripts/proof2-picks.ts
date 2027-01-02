// proof2: what happened to every stock we suggested (register 2027-01-01-proof1-what-happened-to-our-picks; steps in
// research/proof/round2.md, section 6). The site is only read, in its allowed minutes; raw prices stay in the folder named, outside the repo.
//   node scripts/proof2-picks.ts read <folder>     reads the pages that are missing (SITE and CRON_SECRET_FILE in the environment)
//   node scripts/proof2-picks.ts run <folder>      both programs, their differences, days to settle; writes nothing in the repo
//   node scripts/proof2-picks.ts keep <folder>     the same, then src/lib/proof2/results.ts; refuses on any difference or unsettled day not waved on with --unsettled
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { after } from "../src/lib/proof1/after.ts";
import { buildInput, tickersOf, type Left, type ListingEvent, type PickRow, type Settled, type Stock } from "../src/lib/proof2/input.ts";
import { differences, makeResult, markdown, type Answer } from "../src/lib/proof2/result.ts";
import { tickWindowOpen } from "../src/lib/tick-window.ts";

const ROOT = resolve(import.meta.dirname, ".."), [step, folder, ...flags] = process.argv.slice(2), STOCKS = 150;
if (!["read", "run", "keep"].includes(step) || !folder) throw new Error("read, run or keep, and a folder");
const dir = resolve(folder);
if (dir === ROOT || dir.startsWith(ROOT + sep)) throw new Error("the folder must be outside the repository");
mkdirSync(dir, { recursive: true });
const at = (name: string) => join(dir, name), load = <T,>(name: string): T => JSON.parse(readFileSync(at(name), "utf8")) as T;
type PicksPage = { at: string; lastClosed: string; next: number | null; total: number; failed: string[]; picks: PickRow[]; events?: ListingEvent[]; left?: Left[] };
type PricesPage = { lastClosed: string; stocks: Stock[] };

/** One page; kept once read. Outside the allowed minutes nothing is asked: run it again in the next ones. */
async function page<T>(name: string, query: string): Promise<T> {
  if (existsSync(at(name))) return load<T>(name);
  if (!tickWindowOpen(new Date())) { console.log(`${name}: outside minutes :00-:09 and :30-:39; run again then`); process.exit(3); }
  const r = await fetch(`${process.env.SITE}/api/jobs?mode=pick-input&${query}`, { headers: { authorization: `Bearer ${readFileSync(process.env.CRON_SECRET_FILE!, "utf8").trim()}` }, signal: AbortSignal.timeout(58_000) });
  const body = await r.text();
  if (!r.ok || !(JSON.parse(body) as { ok?: boolean }).ok) throw new Error(`${name}: ${r.status} ${body.slice(0, 200)}`);
  writeFileSync(at(name), body);
  return JSON.parse(body) as T;
}
async function gather() {
  const pages: PicksPage[] = [];
  for (let n: number | null = 0; n != null; n = pages.at(-1)!.next) pages.push(await page<PicksPage>(`picks-${n}.json`, `what=picks&after=${n}`));
  const rows = pages.flatMap((p) => p.picks), events = pages[0].events!, left = pages[0].left!, tickers = tickersOf(rows, events), prices: PricesPage[] = [];
  if (pages.some((p) => p.total !== rows.length || p.failed.length)) throw new Error("the lists changed between two pages, or one could not be read: empty the folder and read again");
  for (let i = 0; i < tickers.length; i += STOCKS) prices.push(await page<PricesPage>(`prices-${i}.json`, `what=prices&symbols=${tickers.slice(i, i + STOCKS).join(",")}`));
  const lastClosed = [...pages, ...prices].map((p) => p.lastClosed).sort()[0];
  return { rows, events, left, stocks: prices.flatMap((p) => p.stocks), lastClosed, readAt: pages[0].at };
}

const got = await gather();
console.log(`${got.rows.length} picks, ${got.stocks.length} stocks read`);
if (step !== "read") {
  const settled = JSON.parse(readFileSync(join(ROOT, "research/proof/settled.json"), "utf8")) as Settled, { input, apart, none } = buildInput({ picks: got.rows, stocks: got.stocks, events: got.events, left: got.left, lastClosed: got.lastClosed, settled });
  writeFileSync(at("input.json"), JSON.stringify(input));
  const first: Answer = after(input), py = spawnSync("python3", [join(ROOT, "research/proof/second/after.py")], { input: JSON.stringify(input), maxBuffer: 1 << 29, encoding: "utf8" });
  if (py.status !== 0) throw new Error(`second program: ${py.stderr.slice(0, 400)}`);
  const diff = differences(first, JSON.parse(py.stdout));
  const doubts = [...new Map(first.picks.flatMap((p) => p.doubt.map((d) => [`${p.symbol} ${d}`, { symbol: p.symbol, day: d }]))).values()], marked = new Set(first.picks.filter((p) => p.windows && Object.values(p.windows).some((w) => w.up || w.down)).map((p) => p.symbol));
  // For the folder alone: what to look at by hand before anything is shown.
  writeFileSync(at("to-settle.json"), JSON.stringify({ doubts, apartUnderAMark: apart.filter(([s]) => marked.has(s)), none }, null, 1));
  console.log(`through ${input.through}; ${diff.length} differences between the two programs; ${doubts.length} days in doubt (to-settle.json)`);
  if (diff.length) { console.log(diff.slice(0, 20).join("\n")); process.exit(1); }
  const result = makeResult({ through: input.through, readAt: got.readAt, rows: got.rows, answer: first, unsettled: doubts.length });
  writeFileSync(at("tables.md"), ([1, 5, 21, 63] as const).map((h) => `Within ${h} session${h > 1 ? "s" : ""}\n\n${markdown(result.lists, h)}`).join("\n\n"));
  if (step === "keep") {
    if (doubts.length && !flags.includes("--unsettled")) throw new Error("days in doubt are not settled: settle them in research/proof/settled.json, or --unsettled keeps them on their own line");
    writeFileSync(join(ROOT, "src/lib/proof2/results.ts"), `// What happened to every stock we suggested (register 2027-01-01-proof1-what-happened-to-our-picks). Written by scripts/proof2-picks.ts\n// after both programs agreed on the stored prices. Percent moves only. On no page.\nexport const proof2Results: Record<string, unknown> | null = ${JSON.stringify(result)};\n`);
  }
}
