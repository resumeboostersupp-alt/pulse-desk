// The after-hours history test, registered 2026-12-06 in research/register.json as
// 2026-12-07-after-hours-to-open-history. Writes src/lib/after-hours-results.ts. Reads only caches: the Yahoo bars
// scripts/after-hours-fetch.mjs stored under data/cache/after-hours/ and the Nasdaq earnings calendar pages the earnings
// study cached (data/cache/earnings-swing-nasdaq/). Every definition is in src/lib/after-hours.ts (imported, never
// copied); the round-trip cost is src/lib/explosive-rules.ts's.
//
//   node --experimental-strip-types scripts/after-hours-fetch.mjs        (download, once)
//   node --experimental-strip-types scripts/backtest-after-hours.mjs     (score)
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - Sessions on or after 2026-12-05 are left out (the run date's week may be unfinished).
// - A daily bar's session is the New York day of its time stamp; a session whose prior session (NYSE calendar) is
//   missing from the stock's daily file is dropped and counted.
// - The entry's SHA-256 is written to data/cache/after-hours/register-hash.json at the first scoring run; a later run
//   with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/after-hours.ts";
import * as E from "../src/lib/explosive-rules.ts";
import { newYorkNow, previousSession } from "../src/lib/nyse-calendar.ts";
import { historyStocks } from "./after-hours-universe.mjs";

const ID = A.HISTORY_ID;
const CUTOFF = "2026-12-05";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const DIR = at("../data/cache/after-hours/");
const CAL_DIR = at("../data/cache/earnings-swing-nasdaq/");
const OUT = at("../src/lib/after-hours-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const bp = (x) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${(x * 1e4).toFixed(1)} bp`);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  const f = `${DIR}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash;
}

function loadCalendar() {
  const out = new Map();
  if (!existsSync(CAL_DIR)) return out;
  for (const f of readdirSync(CAL_DIR)) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m || m[1] < "2024-01-01") continue;
    try {
      const j = JSON.parse(readFileSync(CAL_DIR + f, "utf8"));
      out.set(m[1], new Map((j.rows ?? []).map((r) => [String(r.symbol ?? "").trim().toUpperCase(), String(r.time ?? "")])));
    } catch {
      /* a bad file counts as no file */
    }
  }
  return out;
}

function main() {
  const hash = guard();
  const stocks = historyStocks();
  const cal = loadCalendar();
  const status = existsSync(`${DIR}status.json`) ? JSON.parse(readFileSync(`${DIR}status.json`, "utf8")) : {};
  const rows = [];
  const dropped = { noPriorSession: 0, priceUnder1: 0, dollarVolumeUnder1m: 0, noUsualMove: 0, noOpenOrClose: 0, gapOver50: 0 };
  const noData = [];
  const noHourly = [];
  let read = 0;
  const calMissing = new Set();
  for (const s of stocks) {
    const file = `${DIR}${s.replace(/[^A-Z0-9.-]/g, "_")}.json`;
    if (!existsSync(file)) {
      noData.push(s);
      continue;
    }
    const j = JSON.parse(readFileSync(file, "utf8"));
    if (!j.d || !Array.isArray(j.d.t) || j.d.t.length < 60) {
      noData.push(s);
      continue;
    }
    if (!j.h || !Array.isArray(j.h.t) || !j.h.t.length) noHourly.push(s);
    read++;
    const days = [];
    for (let i = 0; i < j.d.t.length; i++) {
      const day = newYorkNow(j.d.t[i] * 1000).day;
      if (day >= CUTOFF) continue;
      days.push({ day, o: j.d.o[i], c: j.d.c[i], v: j.d.v[i] ?? 0 });
    }
    const closes = days.map((x) => (x.c > 0 ? x.c : NaN));
    const usual = A.usualMoves(closes);
    const ext = A.extendedByDay((j.h?.t ?? []).map((t, i) => ({ t: t * 1000, o: j.h.o[i] ?? null, c: j.h.c[i] ?? null })));
    const sym = s.toUpperCase();
    for (let i = 1; i < days.length; i++) {
      const d = days[i].day;
      const p = days[i - 1].day;
      if (previousSession(d) !== p) {
        dropped.noPriorSession++;
        continue;
      }
      const cp = days[i - 1].c;
      const od = days[i].o;
      const cd = days[i].c;
      if (!(od > 0) || !(cd > 0) || !(cp > 0)) {
        dropped.noOpenOrClose++;
        continue;
      }
      if (cp < 1) {
        dropped.priceUnder1++;
        continue;
      }
      let dv = 0;
      let k = 0;
      for (let q = Math.max(0, i - 20); q < i; q++) if (days[q].c > 0) { dv += days[q].c * (days[q].v ?? 0); k++; }
      dv = k === 20 ? dv / 20 : NaN;
      if (!(dv >= 1e6)) {
        dropped.dollarVolumeUnder1m++;
        continue;
      }
      const u = usual[i - 1];
      if (u == null) {
        dropped.noUsualMove++;
        continue;
      }
      const gap = Math.log(od / cp);
      if (Math.abs(od / cp - 1) >= 0.5) {
        dropped.gapOver50++;
        continue;
      }
      const p20 = ext.get(p)?.p20 ?? null;
      const p0925 = ext.get(d)?.p0925 ?? null;
      const calP = cal.get(p);
      const calD = cal.get(d);
      if (!calP) calMissing.add(p);
      if (!calD) calMissing.add(d);
      const tp = calP?.get(sym);
      const td = calD?.get(sym);
      const earnings = tp === "time-after-hours" || tp === "time-not-supplied" || td === "time-pre-market" || td === "time-not-supplied";
      rows.push({ s: sym, d, ah: p20 ? Math.log(p20 / cp) : null, ext: p0925 ? Math.log(p0925 / cp) : null, u, gap, session: Math.log(cd / od), cost: E.roundTrip(E.tierOf(dv), u, dv), earnings });
    }
  }
  rows.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.s < b.s ? -1 : 1));
  log(`rows ${rows.length}, stocks read ${read}/${stocks.length}`);
  const means = A.sessionMeans(rows);
  const gap = [A.gapStats(rows, "ah"), A.gapStats(rows, "ext")];
  const stats = A.armStats(rows, means);
  log("placebo…");
  const share = A.placebo(rows);
  const arms = A.verdicts(stats, share);
  const desc = A.descriptive(rows, means);
  const passed = arms.filter((a) => a.verdict === "continuation" || a.verdict === "reversal");
  const verdict = passed.length === arms.length ? "passed" : passed.length ? "passed in part" : "did not pass";
  const words = (a) => `${a.label.toLowerCase()} ${a.verdict === "continuation" ? "tended to continue" : "tended to reverse"} (${bp(a.e)} a stock-day against the average stock, t ${a.t?.toFixed(2)})`;
  const gapLine = gap.map((g) => `${g.signal === "ah" ? "the 20:00 move" : "the 09:25 move"} carried ${g.b == null ? "–" : `${Math.round(g.b * 100)}%`} into the open (t ${g.t?.toFixed(1) ?? "–"}${g.carried ? "" : ", not carried by the rule"})`).join(" and ");
  const headline =
    verdict === "did not pass"
      ? `On about two years of hourly bars (${rows.length.toLocaleString("en-US")} stock-days), ${gapLine}; but no size band and neither the earnings nor the no-earnings group showed a session after the open that reliably continued or reversed the move beyond the average stock and costs. No tested edge for the session after the open.`
      : `On about two years of hourly bars (${rows.length.toLocaleString("en-US")} stock-days), ${gapLine}. For the session after the open: ${passed.map(words).join("; ")}; the other ${arms.length - passed.length} groups showed no tested edge.`;
  const days = [...means.keys()].sort();
  const result = {
    registerId: ID,
    version: A.AH_VERSION,
    generatedAt: new Date().toISOString(),
    registerHash: hash,
    source: "query1.finance.yahoo.com v8 chart: interval 1h range 730d includePrePost=true, and interval 1d range 2y; Nasdaq earnings calendar pages cached by the earnings study",
    seed: A.SEED,
    stocks: { asked: stocks.length, read, noData, noHourly, refusal: status.refusal ?? null },
    span: { from: days[0] ?? null, to: days[days.length - 1] ?? null, sessions: days.length },
    rows: rows.length,
    dropped,
    sessionsWithoutCalendar: calMissing.size,
    gap: gap.map((g) => ({ ...g, b: r4(g.b), t: r4(g.t), firstHalf: r4(g.firstHalf), secondHalf: r4(g.secondHalf), bands: g.bands.map((b) => ({ ...b, b: r4(b.b), hit: r4(b.hit) })) })),
    arms: arms.map((a) => ({ ...a, g: r6(a.g), base: r6(a.base), e: r6(a.e), cost: r6(a.cost), gNet: r6(a.gNet), revNet: r6(a.revNet), se: r6(a.se), t: r4(a.t), p: r4(a.p), bhP: r4(a.bhP), firstHalf: r6(a.firstHalf), secondHalf: r6(a.secondHalf), continued: r4(a.continued), placeboShare: r4(a.placeboShare) })),
    descriptive: desc.map((x) => ({ ...x, gapSame: r4(x.gapSame), sessionSame: r4(x.sessionSame), gap: r6(x.gap), session: r6(x.session), e: r6(x.e) })),
    verdict,
    passed: passed.map((a) => ({ id: a.id, verdict: a.verdict })),
    headline,
    caveats: [
      "Today's listings only: stocks that were delisted or fell out of the lists in the last two years are missing (survivorship).",
      "Yahoo's hourly bars are not the consolidated tape: an extended-hours bar can rest on a few trades, and its extended bars carry no volume, so the volume split the brief asked for could not be made.",
      "Nothing is carried between 20:00 and 04:00; the 09:25 reading is the close of the 09:00-09:30 bar.",
      "An ex-dividend morning shows as a small down gap; dividends are not taken out.",
      "Earnings from Nasdaq's calendar pages; sessions with no stored page count as no earnings.",
      "Costs: the explosive study's half spreads by liquidity tier plus square-root slippage for a $10,000 order, open to close.",
    ],
  };
  const types = `// Generated by scripts/backtest-after-hours.mjs. Do not edit by hand.
// The test registered as research/register.json entry ${ID}.
import type { ArmId, ArmStat, ArmVerdict, Descriptive, GapStat } from "./after-hours.ts";

export type AfterHoursArm = ArmStat & { bhP: number | null; verdict: ArmVerdict; placeboShare: number | null };
export type AfterHoursResults = {
  registerId: string;
  version: string;
  generatedAt: string;
  registerHash: string;
  source: string;
  seed: number;
  stocks: { asked: number; read: number; noData: string[]; noHourly: string[]; refusal: string | null };
  span: { from: string | null; to: string | null; sessions: number };
  rows: number;
  dropped: Record<string, number>;
  sessionsWithoutCalendar: number;
  gap: GapStat[];
  arms: AfterHoursArm[];
  descriptive: Descriptive[];
  verdict: "passed" | "passed in part" | "did not pass";
  passed: Array<{ id: ArmId; verdict: ArmVerdict }>;
  headline: string;
  caveats: string[];
};

export const afterHoursResults: AfterHoursResults = ${JSON.stringify(result, null, 1)};
`;
  writeFileSync(OUT, types);
  log(`verdict: ${verdict}`);
  log(headline);
  for (const a of result.arms) log(`${a.id.padEnd(16)} n=${a.members} mo=${a.months} e=${bp(a.e)} t=${a.t} bh=${a.bhP} h1=${bp(a.firstHalf)} h2=${bp(a.secondHalf)} g-c=${bp(a.gNet)} rev-c=${bp(a.revNet)} plc=${a.placeboShare} -> ${a.verdict}`);
  for (const g of result.gap) log(`gap ${g.signal}: b=${g.b} t=${g.t} halves ${g.firstHalf}/${g.secondHalf} carried=${g.carried}`);
}

main();
