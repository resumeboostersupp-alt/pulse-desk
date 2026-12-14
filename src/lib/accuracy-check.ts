// The standing accuracy check (dataaudit3 stage C; owner 2026-12-14: "make sure everything displayed is accurate per
// tab. we have unlimited actions minutes cause the repo is open"). Pure: tested in accuracy-check.test.ts.
//
// HOW IT RUNS. A GitHub job (.github/workflows/accuracy-check.yml, scripts/accuracy.mjs) opens every page of the
// deployed site in a headless browser, keeps each answer the page's own server functions give (the figures the page
// is about to draw), decodes them (decodeAnswer) and recomputes every derived figure it can from the inputs in the
// same answer (checkAnswer): a price shown as a bet's mid against its bid and ask, the spread after fees against the
// fee formula, a 52-week place against its low and high, chances inside 0..1, de-vigged prices adding to 1, a change
// that cannot be below -100%, dates in the future, values that are not numbers, a yield quoted outside any yield's
// range, cents shown as dollars. It also compares one market's price between two answers of the same page. Any "fail"
// fails the run (GitHub emails the owner, as for the health alert); the summary is posted to /api/jobs?accuracy=store
// and shown on Sources › Data status as "Last accuracy check" (kv "accuracy-check").
//
// WHAT IT CANNOT SEE. A figure worked out in the browser from an answer (most percentages on the boards are) is
// checked through its inputs, not its pixels; the live check (live-check.ts) separately fails on NaN or "undefined" in
// the page text. A wrong input from an outside source that is internally consistent passes.

import { spreadAfterFees } from "./bets-board.ts";
import { isTreasuryYield } from "./yield-change.ts";
import { consolidate, type PriceClass, type SourcePrint } from "./price-consensus.ts";
import { lastClosedSession, sessionCloseMs } from "./nyse-calendar.ts";
import { SPIKE_KINDS } from "./volume.ts";

// ------------------------------------------------------------------ decoding a server function's answer

/**
 * TanStack Start's server functions answer in seroval's JSON form: {t, i, s, a, p:{k,v}, ...} nodes. This reads the
 * node types the site's answers use (numbers, strings, constants, arrays, plain and null-prototype objects, dates,
 * maps, sets and back-references); anything else becomes undefined. A plain JSON answer is returned as it is.
 */
export function decodeAnswer(raw: unknown): unknown {
  const refs = new Map<number, unknown>();
  const CONST: Record<number, unknown> = { 0: null, 1: undefined, 2: true, 3: false, 4: -0, 5: Infinity, 6: -Infinity, 7: NaN };
  const isNode = (x: unknown): x is { t: number } => !!x && typeof x === "object" && !Array.isArray(x) && typeof (x as { t?: unknown }).t === "number";
  const walk = (n: unknown, depth: number): unknown => {
    if (depth > 200 || !isNode(n)) return undefined;
    const node = n as { t: number; i?: number; s?: unknown; a?: unknown[]; p?: { k?: unknown[]; v?: unknown[] }; e?: { k?: unknown[]; v?: unknown[] } };
    const keep = <T,>(v: T): T => {
      if (typeof node.i === "number") refs.set(node.i, v);
      return v;
    };
    switch (node.t) {
      case 0:
        return Number(node.s);
      case 1:
        return typeof node.s === "string" ? node.s : String(node.s ?? "");
      case 2:
        return CONST[Number(node.s)];
      case 4:
        return refs.get(Number(node.i));
      case 5:
        return keep(typeof node.s === "string" ? node.s : null);
      case 9: {
        const out: unknown[] = keep([]);
        for (const x of node.a ?? []) out.push(x == null ? undefined : walk(x, depth + 1));
        return out;
      }
      case 10:
      case 11: {
        const out: Record<string, unknown> = keep({});
        const k = node.p?.k ?? [];
        const v = node.p?.v ?? [];
        for (let j = 0; j < k.length; j++) out[String(k[j])] = walk(v[j], depth + 1);
        return out;
      }
      case 7: {
        const out: unknown[] = keep([]);
        for (const x of node.a ?? []) out.push(walk(x, depth + 1));
        return out;
      }
      case 8: {
        const out: Record<string, unknown> = keep({});
        const k = node.e?.k ?? [];
        const v = node.e?.v ?? [];
        for (let j = 0; j < k.length; j++) out[String(walk(k[j], depth + 1))] = walk(v[j], depth + 1);
        return out;
      }
      default:
        return undefined;
    }
  };
  if (isNode(raw)) {
    const top = walk(raw, 0) as Record<string, unknown> | undefined;
    // A server function's envelope: { result, error, context }, or { data } for some.
    if (top && typeof top === "object" && "result" in top) return top.result;
    if (top && typeof top === "object" && "data" in top && Object.keys(top).length === 1) return top.data;
    return top;
  }
  return raw;
}

// ------------------------------------------------------------------ the checks

export type Severity = "fail" | "warn";
export type Finding = { rule: string; severity: Severity; path: string; text: string };
export type CheckTally = Record<string, number>;

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const TIME_KEYS = new Set(["asOf", "readAt", "updatedAt", "seenAt", "checkedAt", "builtAt", "snapshotAt"]);
const CHANCE_KEYS = new Set(["chance", "prob", "probability", "upOdds", "yesChance", "crowdChance", "ourChance"]);
const FUTURE_SLACK_MS = 10 * 60_000;

function timeOf(x: unknown): number | null {
  if (fin(x)) return x > 1e12 && x < 1e13 ? x : null; // milliseconds only; seconds and counts are not dates
  if (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x)) {
    const t = Date.parse(x);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

/**
 * Every check over one decoded answer. `tally` counts the figures each rule recomputed (so a run can say how much it
 * looked at, not only what failed); `prices` collects id -> price for the cross-answer comparison.
 */
export type ChangeSeen = { change: number; at: number; path: string; basis: "board" | "day change" };

export function checkAnswer(value: unknown, now: number, tally: CheckTally = {}, prices?: Map<string, Array<{ price: number; path: string }>>, root = "$", opts: { bets?: boolean; changes?: Map<string, ChangeSeen[]> } = {}): Finding[] {
  const out: Finding[] = [];
  const count = (rule: string) => (tally[rule] = (tally[rule] ?? 0) + 1);
  const seen = new Set<unknown>();
  const visit = (v: unknown, path: string, depth: number) => {
    if (depth > 60 || v == null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      // De-vigged prices of one field add up to 1.
      const fair = v.filter((x) => x && typeof x === "object" && fin((x as Record<string, unknown>).fair)).map((x) => (x as Record<string, number>).fair);
      if (fair.length >= 2 && fair.length === v.length) {
        count("devig-sum");
        const sum = fair.reduce((s, x) => s + x, 0);
        if (Math.abs(sum - 1) > 0.02) out.push({ rule: "devig-sum", severity: "fail", path, text: `de-vigged prices add to ${sum.toFixed(3)}, not 1` });
      }
      v.forEach((x, i) => visit(x, `${path}[${i}]`, depth + 1));
      return;
    }
    const o = v as Record<string, unknown>;
    for (const [k, x] of Object.entries(o)) {
      if (typeof x === "number" && !Number.isFinite(x)) {
        count("number");
        out.push({ rule: "number", severity: "fail", path: `${path}.${k}`, text: `${k} is ${x} (not a number that can be shown)` });
      }
      if (TIME_KEYS.has(k)) {
        const t = timeOf(x);
        if (t != null) {
          count("time");
          if (t > now + FUTURE_SLACK_MS) out.push({ rule: "time", severity: "fail", path: `${path}.${k}`, text: `${k} ${new Date(t).toISOString()} is in the future` });
        }
      }
      // A count kept under a rule's name (the check's own summary, e.g. summary.byRule.chance) is not a chance.
      if (CHANCE_KEYS.has(k) && fin(x) && !/\.byRule$/.test(path)) {
        count("chance");
        if (x < 0 || x > 1) out.push({ rule: "chance", severity: x > 1 && x <= 100 ? "fail" : "fail", path: `${path}.${k}`, text: `${k} ${x} is outside 0 to 1${x > 1 && x <= 100 ? " (a percent where a fraction is expected?)" : ""}` });
      }
    }
    // A market quote: { id, kind, price, change }.
    if (fin(o.price) && fin(o.change) && typeof o.kind === "string" && typeof o.id === "string") {
      count("quote");
      if (!(o.price > 0)) out.push({ rule: "quote", severity: "fail", path, text: `${o.id} price ${o.price} is not above zero` });
      if (o.change <= -1) out.push({ rule: "quote", severity: "fail", path, text: `${o.id} change ${(o.change * 100).toFixed(1)}% is a fall of 100% or more` });
      else if (Math.abs(o.change) > 0.5 && o.kind !== "crypto") out.push({ rule: "quote", severity: "warn", path, text: `${o.id} change ${(o.change * 100).toFixed(1)}% in a day` });
      if (isTreasuryYield(o.id) && !(o.price > -1 && o.price < 25)) out.push({ rule: "yield", severity: "fail", path, text: `${o.id} yield ${o.price} is outside any yield's range` });
      if (opts.changes && fin(o.asOf)) {
        const list = opts.changes.get(o.id) ?? [];
        list.push({ change: o.change, at: o.asOf, path: `${root}${path.slice(1)}`, basis: "board" });
        opts.changes.set(o.id, list);
      }
      if (prices && o.price > 0) {
        const list = prices.get(o.id) ?? [];
        list.push({ price: o.price, path: `${root}${path.slice(1)}` });
        prices.set(o.id, list);
      }
    }
    // A bet quote: { bid, ask } in dollars (0..1), with the price shown.
    const unit = (x: unknown) => fin(x) && x >= 0 && x <= 1;
    if (typeof o.venue === "string" && (o.venue === "kalshi" || o.venue === "polymarket") && ("bid" in o || "ask" in o)) {
      count("bet-quote");
      for (const key of ["bid", "ask", "price"] as const) {
        if (o[key] != null && !unit(o[key])) out.push({ rule: "bet-quote", severity: "fail", path, text: `${o.venue} ${String(o.id ?? "")} ${key} ${String(o[key])} is not a price between 0 and 1 (cents shown as dollars?)` });
      }
      if (unit(o.bid) && unit(o.ask)) {
        const bid = o.bid as number, ask = o.ask as number;
        if (bid > ask + 1e-9) out.push({ rule: "bet-quote", severity: "fail", path, text: `${o.venue} ${String(o.id ?? "")} bid ${bid} above ask ${ask}` });
        // A row that leads with No shows the No side's price (1 - the Yes quote): its middle is 1 - the Yes middle.
        const mid = o.side === "no" ? 1 - (bid + ask) / 2 : (bid + ask) / 2;
        if (unit(o.price) && bid > 0 && ask < 1 && ask - bid <= 0.2) {
          count("bet-mid");
          if (Math.abs((o.price as number) - mid) > 0.0051) out.push({ rule: "bet-mid", severity: "warn", path, text: `${o.venue} ${String(o.id ?? "")}${o.side === "no" ? " (No side)" : ""} shows ${o.price} but its quote's middle is ${mid.toFixed(3)}` });
        }
        if (o.venue === "kalshi" && o.feeRate != null && !(fin(o.feeRate) && o.feeRate >= 0 && o.feeRate <= 0.2)) out.push({ rule: "fee", severity: "fail", path, text: `Kalshi fee rate ${String(o.feeRate)} is not a rate` });
        if (fin(o.spreadAfterFees)) {
          count("fee");
          const want = spreadAfterFees(o.venue, bid, ask, fin(o.feeRate) ? o.feeRate : null);
          if (want != null && Math.abs(want - o.spreadAfterFees) > 1e-6) out.push({ rule: "fee", severity: "fail", path, text: `${o.venue} ${String(o.id ?? "")} spread after fees ${o.spreadAfterFees} vs ${want.toFixed(4)} recomputed` });
        }
      }
    }
    // On a bet page, any { price, bid, ask } in 0..1 is a bet's quote, with or without its venue named.
    if (opts.bets && typeof o.venue !== "string" && unit(o.price) && unit(o.bid) && unit(o.ask) && (o.bid as number) > 0 && (o.ask as number) < 1) {
      count("bet-quote");
      if ((o.bid as number) > (o.ask as number) + 1e-9) out.push({ rule: "bet-quote", severity: "fail", path, text: `${String(o.id ?? o.label ?? "a bet")} bid ${o.bid} above ask ${o.ask}` });
    }
    if (unit(o.bid) && unit(o.ask) && fin(o.spread) && typeof o.venue === "string" && (o.ask as number) >= (o.bid as number)) {
      count("spread");
      const want = (o.ask as number) - (o.bid as number);
      if (Math.abs(want - o.spread) > 0.0051) out.push({ rule: "spread", severity: "fail", path, text: `${String(o.id ?? "a bet")} spread ${o.spread} vs ask - bid ${want.toFixed(3)}` });
    }
    // A market page's price check across sources (price-consensus.functions: { id, cls, open, prints, at }), judged
    // again by the site's own rule (dataaudit4): sources that disagree with no majority are a figure to look at, and
    // the print the rule picks joins the cross-answer comparison against the board's price for the same market.
    if ((o.cls === "stock" || o.cls === "coin") && Array.isArray(o.prints) && o.prints.length && typeof o.id === "string") {
      const prints = (o.prints as unknown[]).filter((p): p is SourcePrint => !!p && typeof p === "object" && fin((p as SourcePrint).price) && typeof (p as SourcePrint).source === "string" && fin((p as SourcePrint).readAt));
      if (prints.length) {
        count("consensus");
        const at = fin(o.at) ? o.at : now;
        const c = consolidate(prints, o.cls as PriceClass, at, o.open !== false, o.cls === "stock" && o.open === false ? sessionCloseMs(lastClosedSession(at, 0)) : null);
        if (c.status === "disagree") out.push({ rule: "consensus", severity: "warn", path, text: `${o.id}: ${c.prints.map((p) => `${p.source} ${p.price}`).join(", ")} disagree (${c.label})` });
        for (const p of c.prints) if (p.verdict === "rejected") out.push({ rule: "consensus", severity: "warn", path, text: `${o.id}: ${p.source} ${p.price} is outside the other sources' band and is not shown` });
        if (fin(c.price) && c.price > 0 && prices) {
          const list = prices.get(o.id) ?? [];
          list.push({ price: c.price, path: `${root}${path.slice(1)} (${c.source})` });
          prices.set(o.id, list);
        }
      }
    }
    // An overnight backdrop line { id, move, lastAt, basis: "day change" } (after-hours.ts): the same session's change
    // as the board's for that market, when both were printed within two hours of each other (dataaudit4 M1).
    if (opts.changes && o.basis === "day change" && typeof o.id === "string" && fin(o.move) && fin(o.lastAt)) {
      const list = opts.changes.get(o.id) ?? [];
      list.push({ change: o.move, at: o.lastAt, path: `${root}${path.slice(1)}`, basis: "day change" });
      opts.changes.set(o.id, list);
    }
    // A release series ({ topic, prints: [{ month, value, change }] }, newest first): each print's change is its value
    // less the month before's (payrolls, dataaudit4).
    if (typeof o.topic === "string" && Array.isArray(o.prints)) {
      const pr = o.prints as Array<Record<string, unknown>>;
      for (let i = 0; i + 1 < pr.length; i++) {
        const a = pr[i], b = pr[i + 1];
        if (!a || !b || !fin(a.value) || !fin(b.value) || !fin(a.change)) continue;
        count("release");
        if (Math.abs((a.value as number) - (b.value as number) - (a.change as number)) > 0.51) out.push({ rule: "release", severity: "fail", path, text: `${o.topic} ${String(a.month)}: change ${a.change} vs ${a.value} - ${b.value}` });
      }
    }
    // Dividends (dividends.functions rows { p, ttm, yT, fwd, yF }): trailing yield = the last 12 months' payouts / the
    // price; forward yield = the annualised last regular payout / the price (dataaudit4).
    if (fin(o.p) && o.p > 0) {
      for (const [amt, y] of [["ttm", "yT"], ["fwd", "yF"]] as const) {
        if (fin(o[amt]) && fin(o[y])) {
          count("yield");
          const want = (o[amt] as number) / (o.p as number);
          if (Math.abs(want - (o[y] as number)) > 1e-6) out.push({ rule: "yield", severity: "fail", path, text: `${String(o.s ?? "?")} ${y} ${o[y]} vs ${amt} / price ${want.toFixed(6)}` });
        }
      }
    }
    // An options row ({ volume, bid, ask, priceFrom, premium, spot, strike, otm, type }): premium = contracts x the
    // quote's middle x 100 where the row is priced at the middle; how far out of the money from strike and spot.
    if (fin(o.premium) && fin(o.strike) && fin(o.spot) && o.spot > 0 && (o.type === "C" || o.type === "P")) {
      // Only where the row says its price is the quote's middle (the explorer): the unusual list adds each trade at its
      // own price, which the row does not carry.
      const contracts = fin(o.volume) ? o.volume : null;
      const px = o.priceFrom === "mid" && fin(o.bid) && fin(o.ask) ? ((o.bid as number) + (o.ask as number)) / 2 : null;
      if (contracts != null && px != null) {
        count("premium");
        const want = contracts * px * 100;
        if (Math.abs(want - o.premium) > Math.max(1, 0.005 * o.premium)) out.push({ rule: "premium", severity: "fail", path, text: `${String(o.id ?? "?")} premium ${o.premium} vs ${contracts} x ${px} x 100 = ${Math.round(want)}` });
      }
      if (fin(o.otm)) {
        count("premium");
        const want = o.type === "C" ? o.strike / o.spot - 1 : 1 - o.strike / o.spot;
        if (Math.abs(want - o.otm) > 0.0011) out.push({ rule: "premium", severity: "fail", path, text: `${String(o.id ?? "?")} out of the money ${o.otm} vs ${want.toFixed(4)} from strike and spot` });
      }
    }
    // dataaudit6 G6 (dataaudit4 inventory: "spikes ratio not re-derivable"): a stored heavy-volume day carries its
    // volume and the 20-session average it was measured against, so the ratio, the move's sign and every kind it was
    // filed under are re-derived from the row itself (volume.ts SPIKE_KINDS).
    if (fin(o.volumeRatio) && fin(o.z) && fin(o.ret1) && Array.isArray(o.kinds)) {
      count("spike");
      const id = String(o.symbol ?? "?");
      if (fin(o.volume) && fin(o.avgVolume) && o.avgVolume > 0) {
        const want = o.volume / o.avgVolume;
        if (Math.abs(want - o.volumeRatio) > Math.max(0.01, 0.005 * want)) out.push({ rule: "spike", severity: "fail", path, text: `${id} volume ${o.volumeRatio.toFixed(3)}x vs ${o.volume} / ${Math.round(o.avgVolume)} = ${want.toFixed(3)}x` });
      }
      if (o.ret1 !== 0 && o.z !== 0 && Math.sign(o.ret1) !== Math.sign(o.z)) out.push({ rule: "spike", severity: "fail", path, text: `${id} day move ${o.ret1} and its size in usual moves ${o.z} have opposite signs` });
      if (fin(o.closeAt) && (o.closeAt < 0 || o.closeAt > 1)) out.push({ rule: "spike", severity: "fail", path, text: `${id} close at ${o.closeAt} of the day's range (must be 0 to 1)` });
      const day = { volumeRatio: o.volumeRatio, z: o.z, ret1: o.ret1, closeAt: fin(o.closeAt) ? o.closeAt : 0.5 };
      for (const k of o.kinds) {
        const kind = SPIKE_KINDS.find((x) => x.id === k);
        if (kind && !kind.is(day)) out.push({ rule: "spike", severity: "fail", path, text: `${id} is filed as "${kind.label}" but its figures (${o.volumeRatio.toFixed(1)}x volume, ${o.z.toFixed(1)} usual moves, close at ${day.closeAt.toFixed(2)}) do not meet it` });
      }
    }
    // dataaudit7 R2 (dataaudit6 G9): a coin's coding trend is its 12 weeks' commits over the 12 before, less 1, and
    // none is given when a repository's recent count is capped (peopleFloor: the recent count is a floor).
    if (typeof o.coin === "string" && "trend" in o && "commits12" in o && typeof o.peopleFloor === "boolean") {
      count("dev-trend");
      if (fin(o.trend)) {
        if (o.peopleFloor) out.push({ rule: "dev-trend", severity: "fail", path, text: `${o.coin} coding trend ${(o.trend * 100).toFixed(1)}% from a capped commit count` });
        else if (fin(o.commits12) && fin(o.commitsPrior12) && o.commitsPrior12 > 0) {
          const want = o.commits12 / o.commitsPrior12 - 1;
          if (Math.abs(want - o.trend) > 1e-6) out.push({ rule: "dev-trend", severity: "fail", path, text: `${o.coin} coding trend ${(o.trend * 100).toFixed(1)}% vs ${o.commits12} / ${o.commitsPrior12} - 1 = ${(want * 100).toFixed(1)}%` });
        }
      }
    }
    // A place in a range: { lo52, hi52, place52 } with the price it is measured at.
    if (fin(o.lo52) && fin(o.hi52)) {
      count("range");
      if (o.lo52 > o.hi52) out.push({ rule: "range", severity: "fail", path, text: `52-week low ${o.lo52} above high ${o.hi52}` });
      else if (fin(o.place52) && fin(o.price) && o.hi52 > o.lo52) {
        const want = Math.min(1, Math.max(0, (o.price - o.lo52) / (o.hi52 - o.lo52)));
        if (Math.abs(want - o.place52) > 0.02) out.push({ rule: "range", severity: "fail", path, text: `52-week place ${o.place52} vs ${want.toFixed(3)} from its price, low and high` });
      }
    }
    if (fin(o.lo) && fin(o.hi) && o.lo > o.hi) {
      count("range");
      out.push({ rule: "range", severity: "fail", path, text: `low ${o.lo} above high ${o.hi}` });
    }
    for (const [k, x] of Object.entries(o)) visit(x, `${path}.${k}`, depth + 1);
  };
  visit(value, root, 0);
  return out;
}

/**
 * One market's price in two answers of the same page more than `tol` apart (the board against the market page, say).
 * Read seconds apart, so a fast market can differ a little: a "warn" up to 3%, a "fail" past 10%.
 */
export function crossCheckPrices(prices: Map<string, Array<{ price: number; path: string }>>): Finding[] {
  const out: Finding[] = [];
  for (const [id, list] of prices) {
    if (list.length < 2) continue;
    const lo = Math.min(...list.map((x) => x.price));
    const hi = Math.max(...list.map((x) => x.price));
    const gap = hi / lo - 1;
    if (gap > 0.1) out.push({ rule: "cross", severity: "fail", path: list.map((x) => x.path).slice(0, 2).join(" vs "), text: `${id} priced ${lo} and ${hi} in two answers of one page (${(gap * 100).toFixed(1)}% apart)` });
    else if (gap > 0.03) out.push({ rule: "cross", severity: "warn", path: list.map((x) => x.path).slice(0, 2).join(" vs "), text: `${id} priced ${lo} and ${hi} in two answers (${(gap * 100).toFixed(1)}% apart)` });
  }
  return out;
}

/**
 * One market's day change on the board against the overnight backdrop's, printed within two hours of each other: the
 * same session measured twice. Apart by more than 0.3 points is a wrong base on one of them (dataaudit4 M1).
 */
export function crossCheckChanges(changes: Map<string, ChangeSeen[]>): Finding[] {
  const out: Finding[] = [];
  for (const [id, list] of changes) {
    const board = list.filter((x) => x.basis === "board");
    for (const b of list.filter((x) => x.basis === "day change")) {
      const near = board.filter((q) => Math.abs(q.at - b.at) <= 2 * 3_600_000);
      if (!near.length) continue;
      const q = near.reduce((a, x) => (Math.abs(x.at - b.at) < Math.abs(a.at - b.at) ? x : a));
      if (Math.abs(q.change - b.change) > 0.003) out.push({ rule: "cross-change", severity: "fail", path: `${b.path} vs ${q.path}`, text: `${id} day change ${(b.change * 100).toFixed(2)}% on the overnight backdrop, ${(q.change * 100).toFixed(2)}% on the board for the same session` });
    }
  }
  return out;
}

// ------------------------------------------------------------------ the summary the site keeps

export const ACCURACY_KEY = "accuracy-check";
/** Hourly in market hours and once a day: older than this, its verdict is out of date. */
export const ACCURACY_LIMIT_HOURS = 30;

export type AccuracyLevel = "green" | "amber" | "red";
export type AccuracyTab = { tab: string; answers: number; checked: number; fail: number; warn: number };
export type AccuracySummary = {
  at: string;
  build: string | null;
  level: AccuracyLevel;
  tabs: AccuracyTab[];
  checked: number;
  fail: number;
  warn: number;
  byRule: Record<string, number>;
  failures: Array<{ tab: string; rule: string; text: string }>;
  runUrl: string | null;
};

const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? [...x].map((c) => (c.charCodeAt(0) < 32 ? " " : c)).join("").replace(/ {2,}/g, " ").trim().slice(0, max) : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.min(Math.round(x), 10_000_000) : 0);
const RUN_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/;
const WORD = /^[a-z0-9*:-]{1,24}$/;

/** The posted summary, cleaned: known fields only, strings cut short, a level that agrees with the counts. Null when it is not one. */
export function cleanAccuracy(raw: unknown, nowMs: number = Date.now()): AccuracySummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const at = str(r.at, 40);
  if (!at || !Number.isFinite(Date.parse(at)) || Date.parse(at) > nowMs + 10 * 60_000) return null;
  const tabs = (Array.isArray(r.tabs) ? r.tabs : [])
    .slice(0, 80)
    .map((t) => (t && typeof t === "object" ? (t as Record<string, unknown>) : {}))
    .map((t) => ({ tab: WORD.test(String(t.tab)) ? String(t.tab) : "?", answers: count(t.answers), checked: count(t.checked), fail: count(t.fail), warn: count(t.warn) }));
  const checked = count(r.checked);
  if (!tabs.length || checked === 0) return null;
  const fail = count(r.fail);
  const warn = count(r.warn);
  const byRule: Record<string, number> = {};
  if (r.byRule && typeof r.byRule === "object" && !Array.isArray(r.byRule)) for (const [k, v] of Object.entries(r.byRule)) if (WORD.test(k) && Object.keys(byRule).length < 30) byRule[k] = count(v);
  const failures = (Array.isArray(r.failures) ? r.failures : [])
    .slice(0, 25)
    .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
    .map((f) => ({ tab: WORD.test(String(f.tab)) ? String(f.tab) : "?", rule: WORD.test(String(f.rule)) ? String(f.rule) : "other", text: str(f.text, 240) ?? "" }));
  const runUrl = str(r.runUrl, 200);
  return {
    at: new Date(Date.parse(at)).toISOString(),
    build: str(r.build, 64),
    level: fail > 0 ? "red" : warn > 0 ? "amber" : "green",
    tabs,
    checked,
    fail,
    warn,
    byRule,
    failures,
    runUrl: runUrl && RUN_URL.test(runUrl) ? runUrl : null,
  };
}

const plural = (n: number, word: string): string => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const hoursWords = (h: number): string => (h < 1 ? plural(Math.max(1, Math.round(h * 60)), "minute") : h < 48 ? plural(Math.round(h), "hour") : plural(Math.round(h / 24), "day"));

/** The line shown as "Last accuracy check" on Data status. Amber when none is stored or the last is out of date; red stays red. */
export function accuracyLine(s: AccuracySummary | null, nowMs: number = Date.now()): { level: AccuracyLevel; text: string; stale: boolean } {
  if (!s) return { level: "amber", stale: true, text: "Last accuracy check: none stored yet. A GitHub job recomputes the figures every page is given, hourly while US markets are open and once a day." };
  const age = Math.max(0, (nowMs - Date.parse(s.at)) / 3_600_000);
  const stale = age > ACCURACY_LIMIT_HOURS;
  const level: AccuracyLevel = s.level === "red" ? "red" : stale ? "amber" : s.level;
  const what =
    s.fail > 0
      ? `${plural(s.fail, "figure")} wrong of ${s.checked.toLocaleString("en-US")} recomputed on ${plural(s.tabs.length, "page")}${s.failures[0] ? ` (first: ${s.failures[0].tab}, ${s.failures[0].text})` : ""}`
      : `all ${s.checked.toLocaleString("en-US")} figures recomputed on ${plural(s.tabs.length, "page")} agree${s.warn ? `; ${plural(s.warn, "thing")} to look at` : ""}`;
  const late = stale ? ` That is over ${ACCURACY_LIMIT_HOURS} hours ago: the job has missed its runs.` : "";
  return { level, stale, text: `Last accuracy check${s.build ? ` of build ${s.build.slice(0, 7)}` : ""}, ${hoursWords(age)} ago: ${what}.${late}` };
}
