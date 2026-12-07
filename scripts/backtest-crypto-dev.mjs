// The developer-activity history test, registered 2026-12-07 in research/register.json as 2026-12-07-crypto-dev-history.
// Writes src/lib/crypto-dev-results.ts. Every definition (the flag, the windows, the statistics) is imported from
// src/lib/crypto-dev.ts, which the forward record uses too; the coin list is src/lib/crypto-repos.ts.
//
//   node --experimental-strip-types scripts/backtest-crypto-dev.mjs fetch   (GitHub, paced, cached; run once)
//   node --experimental-strip-types scripts/backtest-crypto-dev.mjs         (score, from the caches only)
//
// PRICES are the Coinbase daily candles stored for 2026-12-07-crypto-drivers-history (data/cache/crypto-drivers/,
// closes through 2026-12-05; point CD_PRICE_DIR at another copy of that folder). No price request is made here.
// GITHUB: api.github.com/repos/{main}/stats/commit_activity, unauthenticated, one request every 2 seconds, at most 55
// in any hour; a 202 is asked again after 60 seconds, at most 3 times; a 403, 418, 429 or 451 stops every GitHub read
// for the day and is written to data/cache/crypto-dev/refused.json (no retry, no token, no other client or host).
// Choices the entry left to the script, fixed before any outcome was computed:
// - p values from t use the normal approximation (the repository's convention).
// - A coin's entry or exit close is the daily close of exactly that UTC day; a missing day drops the coin-week.
// - The entry's SHA-256 is written to data/cache/crypto-dev/register-hash.json at the first scoring run; a later run
//   with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as V from "../src/lib/crypto-dev.ts";
import { CRYPTO_PROJECTS } from "../src/lib/crypto-repos.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const DIR = at("../data/cache/crypto-dev/");
const PRICE_DIR = process.env.CD_PRICE_DIR ?? at("../data/cache/crypto-drivers/");
const OUT = at("../src/lib/crypto-dev-results.ts");
const CUT = "2026-12-05";
const UA = "PulseDesk/1.0 (personal research)";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
mkdirSync(DIR, { recursive: true });

const UNIVERSE = CRYPTO_PROJECTS.filter((p) => p.coin !== "BTC" && (p.kind === "node" || p.kind === "contracts") && p.repos.length);
const LEFT_OUT = CRYPTO_PROJECTS.filter((p) => p.coin !== "BTC" && !UNIVERSE.includes(p)).map((p) => ({ coin: p.coin, why: p.kind === "kit" ? "main repository is a software kit, not the chain" : "no public repository" }));
const safe = (s) => s.replace(/[^A-Za-z0-9._-]/g, "_");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchAll() {
  const refusedFile = `${DIR}refused.json`;
  if (existsSync(refusedFile)) {
    const r = JSON.parse(readFileSync(refusedFile, "utf8"));
    if (Date.now() - Date.parse(r.at) < 86400_000) throw new Error(`GitHub refused at ${r.at} (${r.status}); not asking again for a day`);
  }
  const stamps = [];
  for (const p of UNIVERSE) {
    const repo = p.repos[0];
    const f = `${DIR}commits-${safe(repo)}.json`;
    if (existsSync(f)) continue;
    for (let attempt = 0; attempt < 4; attempt++) {
      while (stamps.filter((t) => Date.now() - t < 3600_000).length >= 55) {
        log("hourly budget reached; waiting");
        await sleep(60_000);
      }
      stamps.push(Date.now());
      const res = await fetch(`https://api.github.com/repos/${repo}/stats/commit_activity`, { headers: { "User-Agent": UA, Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20_000) }).catch((e) => ({ status: 0, error: e }));
      if ([403, 418, 429, 451].includes(res.status)) {
        writeFileSync(refusedFile, JSON.stringify({ at: new Date().toISOString(), status: res.status, repo, remaining: res.headers?.get?.("x-ratelimit-remaining") ?? null }));
        throw new Error(`GitHub answered ${res.status} on ${repo}; stopping all GitHub reads for the day`);
      }
      if (res.status === 200) {
        const json = await res.json();
        if (V.parseCommitActivity(json)) {
          writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), repo, json }));
          log("read", repo, "remaining", res.headers.get("x-ratelimit-remaining"));
          break;
        }
        log("odd answer", repo);
        break;
      }
      if (res.status === 202 && attempt < 3) {
        log("202 (still counting)", repo, "- asking again in 60 s");
        await sleep(60_000);
        continue;
      }
      log("gave up", repo, res.status);
      writeFileSync(`${DIR}dropped-${safe(repo)}.json`, JSON.stringify({ at: new Date().toISOString(), repo, status: res.status }));
      break;
    }
    await sleep(2000);
  }
}

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === V.HISTORY_ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  const f = `${DIR}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${V.HISTORY_ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: V.HISTORY_ID, hash }));
  return hash;
}

function closes(coin) {
  const f = `${PRICE_DIR}coinbase-${coin}.json`;
  if (!existsSync(f)) return null;
  const d = JSON.parse(readFileSync(f, "utf8"));
  const m = new Map();
  for (const c of d.candles) m.set(V.isoDay(c[0] * 1000), c[4]);
  return m;
}

function score() {
  const hash = guard();
  const btc = closes("BTC");
  if (!btc) throw new Error("no stored Bitcoin closes");
  const coins = [];
  const rows = { 30: [], 90: [] };
  const ic = { 30: [], 90: [] };
  for (const p of UNIVERSE) {
    const repo = p.repos[0];
    const f = `${DIR}commits-${safe(repo)}.json`;
    const px = closes(p.coin);
    if (!existsSync(f)) { coins.push({ coin: p.coin, repo, read: false, why: existsSync(`${DIR}dropped-${safe(repo)}.json`) ? "GitHub did not finish counting" : "not read" }); continue; }
    if (!px) { coins.push({ coin: p.coin, repo, read: true, why: "no stored Coinbase closes" }); continue; }
    const stored = JSON.parse(readFileSync(f, "utf8"));
    const weeks = V.completeWeeks(V.parseCommitActivity(stored.json) ?? [], Date.parse(`${CUT}T00:00:00Z`) + 86400_000);
    const totals = weeks.map((w) => w.total);
    let used = 0, flagged = 0;
    for (let i = 23; i < weeks.length; i++) {
      const w = V.windowsAt(totals, i);
      if (!w || !V.eligibleOf(w)) continue;
      const e = V.weekEndDay(weeks[i].week);
      for (const h of V.HORIZONS) {
        const exit = V.isoDay(V.dayMs(e) + h * 86400_000);
        if (exit > CUT) continue;
        const a = px.get(e), b = px.get(exit), ba = btc.get(e), bb = btc.get(exit);
        if (!(a > 0 && b > 0 && ba > 0 && bb > 0)) continue;
        const x = V.excessLog(a, b, ba, bb);
        rows[h].push({ week: weeks[i].week, coin: p.coin, flagged: V.flagOf(w), falling: V.fallingOf(w), x });
        ic[h].push({ week: weeks[i].week, g: Math.log((w.c12 + 1) / (w.p12 + 1)), x });
        if (h === 30) { used++; if (V.flagOf(w)) flagged++; }
      }
    }
    coins.push({ coin: p.coin, repo, read: true, readAt: stored.at, firstWeek: weeks[0]?.week ?? null, lastWeek: weeks[weeks.length - 1]?.week ?? null, rows30: used, flagged30: flagged, firstPrice: [...px.keys()].sort()[0] ?? null });
  }
  const parts = V.HORIZONS.map((h) => V.horizonStats(rows[h], h));
  const falling = V.HORIZONS.map((h) => V.horizonStats(rows[h], h, { pick: (r) => !!r.falling, runs: 0 }));
  const corr = V.HORIZONS.map((h) => {
    const byWeek = new Map();
    for (const r of ic[h]) byWeek.set(r.week, [...(byWeek.get(r.week) ?? []), r]);
    const xs = [...byWeek.values()].map((rs) => V.spearman(rs.map((r) => r.g), rs.map((r) => r.x))).filter((v) => v != null);
    const m = xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
    return { h, weeks: xs.length, meanRankCorr: r6(m) };
  });
  // ADDED AFTER THE FIRST SCORING RUN, descriptive only (does not change any verdict): the 90-day pass rested on a few
  // coins, so each horizon also reports the one coin whose removal lowers the mean d most, and the figures without it.
  const influence = V.HORIZONS.map((h) => {
    const coinsH = [...new Set(rows[h].filter((r) => r.flagged).map((r) => r.coin))];
    const without = coinsH.map((c) => ({ coin: c, s: V.horizonStats(rows[h].filter((r) => r.coin !== c), h, { runs: 0 }), flagged: rows[h].filter((r) => r.coin === c && r.flagged).length }));
    const worst = without.sort((a, b) => (a.s.meanD ?? 0) - (b.s.meanD ?? 0))[0];
    return worst ? { h, coin: worst.coin, coinFlaggedRows: worst.flagged, meanDWithout: r6(worst.s.meanD), tWithout: r6(worst.s.t), flaggedMeanNetWithout: r6(worst.s.flaggedMeanNet), flaggedBeatShareWithout: r6(worst.s.flaggedBeatShare), allBeatShareWithout: r6(worst.s.allBeatShare) } : null;
  });
  const verdict = V.overallVerdict(parts);
  const word = (p) => `${p.h} days ${p.verdict === "PASS" ? "passed" : p.verdict === "TOO FEW" ? "too few" : "no edge"}`;
  const headline = `${verdict === "passed" ? "Passed" : verdict === "passed in part" ? "Passed in part" : verdict === "too few to tell" ? "Too few to tell" : "Did not pass"}: ${parts.map(word).join("; ")}.`;
  const clean = (p) => ({ h: p.h, verdict: p.verdict, weeks: p.weeks, flaggedRows: p.flaggedRows, eligibleRows: p.eligibleRows, meanD: r6(p.meanD), t: r6(p.t), p: r6(p.p), halves: p.halves.map(r6), flaggedMeanNet: r6(p.flaggedMeanNet), flaggedBeatShare: r6(p.flaggedBeatShare), allBeatShare: r6(p.allBeatShare), pPlacebo: r6(p.pPlacebo) });
  const out = {
    registerId: V.HISTORY_ID,
    registerHash: hash,
    generated: new Date().toISOString().slice(0, 10),
    cut: CUT,
    verdict,
    headline,
    rule: `Flag: 12-week commits at least ${V.FLAG_RATIO} times the 12 weeks before, from at least ${V.FLAG_FLOOR}; cost ${V.COST * 100}% round trip; pass needs Newey-West t >= ${V.T_BAR}, both halves above 0, flagged coins beating Bitcoin after cost on average, and a placebo p below ${V.P_PLACEBO_BAR}.`,
    parts: parts.map(clean),
    fallingDescriptive: falling.map((p) => ({ ...clean(p), verdict: "descriptive" })),
    rankCorrelation: corr,
    influenceNote: "Added after the first scoring run, descriptive only; the verdict above is the registered rule's and is not changed by it.",
    influence,
    coins,
    leftOut: LEFT_OUT,
    hosts: ["api.github.com (commit_activity, unauthenticated)", "stored Coinbase daily closes (api.exchange.coinbase.com, read 2026-12-06 for 2026-12-07-crypto-drivers-history)"],
    caveats: "One year of weekly commit history: few signal weeks, and coins move together, so the effective sample is close to the week count. GitHub's counts are read today, so later merges can move past weeks (the forward record does not have this look-ahead). Only each coin's main repository is counted. Today's coins only.",
  };
  const body = `// Generated by scripts/backtest-crypto-dev.mjs on ${out.generated}; do not edit by hand.\n// Register entry ${V.HISTORY_ID}.\nexport const cryptoDevResults = ${JSON.stringify(out, null, 2)};\n`;
  writeFileSync(OUT, body);
  log(headline);
  for (const p of out.parts) log(JSON.stringify(p));
  log("falling", JSON.stringify(out.fallingDescriptive));
  log("rank corr", JSON.stringify(corr));
  log("influence", JSON.stringify(influence));
}

if (process.argv[2] === "fetch") await fetchAll();
else score();
