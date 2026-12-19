// Register entry 2026-12-19-sources2-onchain-history (research/register.json), scored once.
//   node --experimental-strip-types scripts/backtest-onchain-history.mjs fetch <dir>   reads Coin Metrics Community into <dir>
//   node --experimental-strip-types scripts/backtest-onchain-history.mjs score <dir>   writes src/lib/onchain-history-results.ts
// One keyless host (community-api.coinmetrics.io), at most 10 requests one second apart; a refusal (403/418/429/451)
// stops the fetch and nothing is retried. The rules are in src/lib/onchain-history.ts, fixed in the entry.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { END, HELD_START, ORIGIN, PLACEBO_DRAWS, REGISTER_ID, STEP, inDev, inHeld, placeboShare, samplesOf, splitStat, verdictOf } from "../src/lib/onchain-history.ts";

const [mode, dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: fetch|score <dir>");
const RAW = join(dir, "coinmetrics-history.json");

if (mode === "fetch") {
  mkdirSync(dir, { recursive: true });
  if (existsSync(RAW)) throw new Error(`${RAW} exists: the entry reads once`);
  const q = new URLSearchParams({ assets: "btc,eth", metrics: "PriceUSD,CapMrktCurUSD,CapMVRVCur,FlowInExUSD,FlowOutExUSD", frequency: "1d", start_time: ORIGIN, end_time: END, page_size: "10000" });
  let url = `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?${q}`;
  const pages = [];
  for (let i = 0; url && i < 10; i++) {
    const res = await fetch(url, { headers: { "User-Agent": "PulseDesk-sources-check/1.0", Accept: "application/json" } });
    if ([403, 418, 429, 451].includes(res.status)) throw new Error(`refused ${res.status}: stop, record, do not retry`);
    if (!res.ok) throw new Error(`answer ${res.status}`);
    const j = await res.json();
    pages.push(...(j.data ?? []));
    url = typeof j.next_page_url === "string" && new URL(j.next_page_url).host === "community-api.coinmetrics.io" ? j.next_page_url : null;
    await new Promise((r) => setTimeout(r, 1000));
  }
  writeFileSync(RAW, JSON.stringify({ fetchedAt: new Date().toISOString(), rows: pages }));
  console.log(`${pages.length} rows`);
} else if (mode === "score") {
  const text = readFileSync(RAW, "utf8");
  const sha256 = createHash("sha256").update(text).digest("hex");
  const raw = JSON.parse(text);
  const num = (x) => (x == null || x === "" ? null : Number.isFinite(Number(x)) ? Number(x) : null);
  const by = { BTC: [], ETH: [] };
  for (const r of raw.rows) {
    const a = String(r.asset).toUpperCase();
    if (!by[a]) continue;
    by[a].push({ day: String(r.time).slice(0, 10), price: num(r.PriceUSD), cap: num(r.CapMrktCurUSD), mvrv: num(r.CapMVRVCur), inUsd: num(r.FlowInExUSD), outUsd: num(r.FlowOutExUSD) });
  }
  const samples = (phase) => Object.fromEntries(Object.entries(by).map(([a, d]) => [a, samplesOf(d, phase)]));
  const s0 = samples(0);
  const members = {};
  for (const m of ["m1", "m2"]) {
    const dev = splitStat(s0, m, inDev);
    const held = splitStat(s0, m, inHeld);
    members[m] = { dev, held, placebo: { dev: placeboShare(s0, m, inDev, dev.signedZ), held: placeboShare(s0, m, inHeld, held.signedZ) } };
  }
  const verdict = verdictOf(members);
  const phases = {};
  for (const m of ["m1", "m2"]) {
    const zs = [];
    for (let p = 1; p < STEP; p++) {
      const s = samples(p);
      zs.push({ phase: p, dev: splitStat(s, m, inDev).signedZ, held: splitStat(s, m, inHeld).signedZ });
    }
    const med = (xs) => {
      const v = xs.filter((x) => x != null).sort((a, b) => a - b);
      return v.length ? v[Math.floor(v.length / 2)] : null;
    };
    phases[m] = { devMedian: med(zs.map((z) => z.dev)), heldMedian: med(zs.map((z) => z.held)), devRange: [Math.min(...zs.map((z) => z.dev ?? Infinity)), Math.max(...zs.map((z) => z.dev ?? -Infinity))], heldRange: [Math.min(...zs.map((z) => z.held ?? Infinity)), Math.max(...zs.map((z) => z.held ?? -Infinity))] };
  }
  const first = Object.fromEntries(Object.entries(s0).map(([a, s]) => [a, s[0]?.day ?? null]));
  const f = (z) => (z == null ? "–" : z.toFixed(2));
  const headline = verdict === "PASS"
    ? `Passed: ${["m1", "m2"].filter((m) => members[m].dev.pass && members[m].held.pass).map((m) => (m === "m1" ? "net coin off exchanges" : "MVRV")).join(" and ")} ranked the next 30 days' return on both periods.`
    : verdict === "TOO FEW"
      ? "Too few held-out months to tell."
      : `No tested edge: neither the 30-day net coin off exchanges (held-out signed Z ${f(members.m1.held.signedZ)}, bar 2.24) nor MVRV (held-out ${f(members.m2.held.signedZ)}) ranked the next 30 days' bitcoin and ether returns on both periods.`;
  const out = {
    registerId: REGISTER_ID, generatedAt: new Date().toISOString(), verdict, headline,
    data: { source: "community-api.coinmetrics.io (Coin Metrics Community, CC BY-NC 4.0)", fetchedAt: raw.fetchedAt, rows: raw.rows.length, sha256, end: END, heldStart: HELD_START, firstSampleDay: first, vintage: "exchange flows are today's values (later relabelled exchange addresses); can only flatter the flow member; not corrected" },
    members, phases, placeboDraws: PLACEBO_DRAWS,
  };
  writeFileSync("src/lib/onchain-history-results.ts", `// Generated by \`node --experimental-strip-types scripts/backtest-onchain-history.mjs score\`. Do not edit by hand.\n// Register entry ${REGISTER_ID}.\nexport const onchainHistory = ${JSON.stringify(out, null, 1)} as const;\n`);
  console.log(verdict, headline);
  console.log(JSON.stringify({ m1: { dev: members.m1.dev, held: members.m1.held, placebo: members.m1.placebo }, m2: { dev: members.m2.dev, held: members.m2.held, placebo: members.m2.placebo }, phases }, null, 1));
} else throw new Error("mode is fetch or score");
