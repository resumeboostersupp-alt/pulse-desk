// The scorer of 2026-12-22-sentiment5-btc-fund-flows-history (registered before this file; research/register.json).
// Runs in GitHub Actions only (.github/workflows/sentiment5-flows.yml), never on a builder's machine:
//   node --experimental-strip-types scripts/sentiment5-flows.mjs <out-results.ts> <out-log.txt>
// Reads, once each: TFTC's data.json (www.tftc.io, CC BY 4.0) and Coinbase Exchange BTC-USD daily candles
// (api.exchange.coinbase.com, pages of 300 days, 1 s apart). A 403/418/429/451 or a page instead of JSON from either
// host ends the run with status "refused" and no result; no other host or client is tried. Only aggregates are written.
import { writeFileSync } from "node:fs";
import { FLOWS_ID, FLOWS_RULE, described, judgeCell, signalRows, verdictOf } from "../src/lib/sentiment5/flows.ts";

const TFTC = "https://www.tftc.io/bitcoin-etf-flows/data.json";
const CB = "https://api.exchange.coinbase.com/products/BTC-USD/candles";
const UA = { "User-Agent": "PulseDesk/1.0 (personal research; registered history test)", Accept: "application/json" };
const REFUSE = new Set([403, 418, 429, 451]);
const [outTs = "flows-results.ts", outLog = "flows-run.log"] = process.argv.slice(2);
const log = [];
const say = (s) => {
  log.push(`${new Date().toISOString()} ${s}`);
  console.log(s);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Refused extends Error {}

async function getJson(url) {
  const r = await fetch(url, { headers: UA });
  const text = await r.text();
  say(`GET ${url.replace(/\?.*$/, "")}${url.includes("?") ? "?…" : ""} -> ${r.status}, ${text.length} bytes`);
  if (REFUSE.has(r.status)) throw new Refused(`${new URL(url).host} answered ${r.status}`);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Refused(`${new URL(url).host} answered a page, not JSON`);
  }
}

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null);

function write(results) {
  const body = `// Written by scripts/sentiment5-flows.mjs (GitHub Actions, .github/workflows/sentiment5-flows.yml). Do not edit by hand.
// The registered history test 2026-12-22-sentiment5-btc-fund-flows-history: aggregates only.
import type { Cell, FlowsVerdict } from "./flows.ts";

export type FlowsResults = {
  registerId: "2026-12-22-sentiment5-btc-fund-flows-history";
  status: "not run" | "scored" | "refused" | "failed";
  generatedAt: string | null;
  run: string | null;
  data: { flowsFirst: string | null; flowsLast: string | null; flowDays: number; closesFirst: string | null; closesLast: string | null; rows: number; skipped: { noAssets: number; warmup: number; noEntry: number } } | null;
  cells: Cell[];
  verdict: FlowsVerdict | null;
  described: { chase: { n: number; ic: number | null }; byYear: Array<{ year: string; n: number; ic: number | null }> } | null;
  headline: string;
};

export const flowsResults: FlowsResults = ${JSON.stringify(results, null, 2)};
`;
  writeFileSync(outTs, body);
  writeFileSync(outLog, `${log.join("\n")}\n`);
}

const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}` : null;
const base = { registerId: FLOWS_ID, generatedAt: new Date().toISOString(), run, data: null, cells: [], verdict: null, described: null };

try {
  const raw = await getJson(TFTC);
  const flows = [];
  for (const d of Array.isArray(raw?.days) ? raw.days : []) {
    const date = typeof d?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null;
    const net = num(d?.netFlowUsd) ?? num(d?.vendorNetFlowUsd);
    if (!date || net == null) continue;
    flows.push({ date, net, assets: num(d?.totalNetAssetsUsd) });
  }
  flows.sort((a, b) => a.date.localeCompare(b.date));
  say(`TFTC: ${flows.length} sessions, ${flows[0]?.date ?? "-"} to ${flows.at(-1)?.date ?? "-"}, ${flows.filter((f) => f.assets == null).length} without assets`);
  if (!flows.length) throw new Error("TFTC file has no sessions");

  const closes = new Map();
  const startMs = Date.parse(`${flows[0].date}T00:00:00Z`) - 10 * 86_400_000;
  const endMs = Date.now();
  for (let s = startMs; s < endMs; s += 300 * 86_400_000) {
    const e = Math.min(endMs, s + 299 * 86_400_000);
    const rows = await getJson(`${CB}?granularity=86400&start=${new Date(s).toISOString()}&end=${new Date(e).toISOString()}`);
    for (const c of Array.isArray(rows) ? rows : []) {
      if (!Array.isArray(c) || c.length < 5) continue;
      const day = new Date(Number(c[0]) * 1000).toISOString().slice(0, 10);
      const close = num(c[4]);
      if (close != null && close > 0) closes.set(day, close);
    }
    await sleep(1000);
  }
  // A candle whose UTC day has not ended has no close yet.
  const today = new Date().toISOString().slice(0, 10);
  closes.delete(today);
  const cdays = [...closes.keys()].sort();
  say(`Coinbase: ${closes.size} daily closes, ${cdays[0] ?? "-"} to ${cdays.at(-1) ?? "-"}`);

  const { rows, skipped } = signalRows(flows, (d) => closes.get(d) ?? null);
  const cells = FLOWS_RULE.horizons.map((h) => judgeCell(rows, h));
  const verdict = verdictOf(cells);
  const desc = described(rows);
  const f = (x, k = 3) => (x == null ? "-" : x.toFixed(k));
  const pc = (x) => (x == null ? "-" : `${(x * 100).toFixed(2)}%`);
  for (const c of cells) say(`H${c.h}: n ${c.n}, windows ${c.windows}, IC ${f(c.ic)}, NW t ${f(c.t, 2)}, halves ${f(c.halves[0])} / ${f(c.halves[1])}, top fifth ${pc(c.top.mean)} (n ${c.top.n}) vs all ${pc(c.all)}, placebo ${c.placeboShare ?? "-"}, p ${c.p == null ? "-" : c.p.toExponential(2)}: ${c.verdict}`);
  say(`described: flows against the past 5 days' return IC ${f(desc.chase.ic)} (n ${desc.chase.n}); H5 IC by year ${desc.byYear.map((y) => `${y.year} ${f(y.ic)} (n ${y.n})`).join(", ")}`);
  const h5 = cells.find((c) => c.h === 5);
  const headline = `US spot bitcoin fund flows over 5 sessions (share of the funds' assets) against bitcoin's next 5 days: IC ${f(h5?.ic)}, Newey-West t ${f(h5?.t, 2)} over ${h5?.n ?? 0} days (${h5?.windows ?? 0} separate 5-day windows); top fifth of flow days ${pc(h5?.top.mean ?? null)} after 0.2% against ${pc(h5?.all ?? null)} on all days. Flows against the PAST 5 days: IC ${f(desc.chase.ic)}. Verdict: ${verdict}.`;
  say(headline);
  write({ ...base, status: "scored", data: { flowsFirst: flows[0].date, flowsLast: flows.at(-1).date, flowDays: flows.length, closesFirst: cdays[0] ?? null, closesLast: cdays.at(-1) ?? null, rows: rows.length, skipped }, cells, verdict, described: desc, headline });
} catch (e) {
  const refused = e instanceof Refused;
  say(`${refused ? "REFUSED" : "FAILED"}: ${e?.message ?? e}`);
  write({ ...base, status: refused ? "refused" : "failed", headline: refused ? `Not scored: ${e.message}; not asked again by any other route.` : `Not scored: the run failed (${e?.message ?? e}).` });
  // A refused or failed run is a result, not a red CI run: its status and log say what happened.
  process.exitCode = 0;
}
