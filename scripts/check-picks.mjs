// Are we picking the best option per bet? A check of THIS SITE'S CODE, not a test of the market.
//
//   node --experimental-strip-types scripts/check-picks.mjs
//
// The pick on a question is made by predict() (src/lib/predict.ts) and, on the lists, by leaderOf()
// (src/lib/bets.ts). Both have unit tests on made-up cases; this runs them over real, resolved Polymarket
// questions of every shape (one-winner fields, two named sides, plain yes-or-no, ladder rungs), each priced as it
// was 24 hours before it closed, and checks every figure the prediction box and the "Who to pick" board show.
// The price's own accuracy is measured elsewhere (src/lib/accuracy-results.ts); the band table below is only a
// sanity check against that audit, there to catch a flipped side or a wrong outcome mapping.
//
// What is real and what is not:
//   - Questions, outcome names, groupings, resolutions and the price 24 hours before close are Polymarket's own
//     (gamma closed events; clob batch-prices-history, hourly). Everything is cached under
//     data/cache/picks-check-*.json, so a re-run makes no request.
//   - The price history keeps no bid or ask, so each outcome's quote is SYNTHESIZED around its recorded price:
//     a spread of 1, 2, 4 or 12 cents, or no quote at all, chosen by a hash of the market id. Freshness (live,
//     stored 10 minutes ago, stored 3 hours ago) is chosen the same way. That exercises every cost, range and tier
//     path; it is not a claim about what the book looked like.
//   - The stored-list row is made by the REAL fromPolymarket() (src/lib/bets.ts). The question panel's shaping of
//     title, outcomes, "other" side and field flag is COPIED from src/lib/bet-detail.server.ts (readDetail), the
//     list's grouping from src/lib/bets.server.ts (FIELDS and the questions query) and the prediction input from
//     src/components/bet-prediction.tsx (predictionInput), because those modules need a database or React.
//     predict() and leaderOf() are the real ones.
//
// Writes src/lib/picks-check-results.ts.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { predict, FIRM_SPREAD, THIN_SPREAD, AGREE_WITHIN, STALE_QUOTE_MS, CLOSING_SOON_MS, stampMs } from "../src/lib/predict.ts";
import { fromPolymarket, leaderOf, listLine, rungOf } from "../src/lib/bets.ts";
import { feeAt } from "../src/lib/outside-ledger.ts";
import { accuracy } from "../src/lib/accuracy-results.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";
const HOUR = 3600;
const DAY = 86400;
/** The last 60 days before this run's anchor. */
const ANCHOR = Date.UTC(2026, 11, 1) / 1000;
const FROM = ANCHOR - 60 * DAY;
const WINDOWS = 6;
const EVENTS_PER_WINDOW = 50;
/**
 * This agent's whole allowance: about 40 requests, three of which were spent on probes before this was written.
 * Counted across runs (kept in the cache), so a re-run never goes past it.
 */
const MAX_REQUESTS = 37;
const BATCH = 20; // the endpoint's own maximum: "'markets' exceeds maximum of 20"
/** Tokens (one per outcome) each shape may use; the request allowance caps the whole. */
const QUOTA = { field: 230, named: 140, rung: 60, plain: 60, group: 40 };
/**
 * The most-traded events are nearly all games and fields, so two more lists are read by subject: crypto (where the
 * price ladders are) and politics (where most plain yes-or-no questions are).
 */
const SUBJECTS = ["crypto", "politics"];
const EPS = 1e-9;

const cacheDir = here("../data/cache");
if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
const cacheFile = (name) => `${cacheDir}/picks-check-${name}.json`;
const load = (name, fallback) => (existsSync(cacheFile(name)) ? JSON.parse(readFileSync(cacheFile(name), "utf8")) : fallback);
const save = (name, value) => writeFileSync(cacheFile(name), JSON.stringify(value));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const spent = load("spent", { requests: 0 });
let requests = 0;
let refused = "";
async function get(url, init = {}) {
  if (refused) return null;
  if (spent.requests >= MAX_REQUESTS) return null;
  if (requests > 0) await sleep(400);
  requests += 1;
  spent.requests += 1;
  save("spent", spent);
  const res = await fetch(url, { ...init, headers: { Accept: "application/json", "Accept-Encoding": "gzip", "User-Agent": "PulseDesk/1.0", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!res) return null;
  if (res.status === 429 || res.status === 403) {
    refused = `${new URL(url).host} answered ${res.status}`;
    return null;
  }
  const text = await res.text();
  if (!res.ok) {
    console.log(`  ${res.status} from ${new URL(url).pathname}: ${text.slice(0, 120)}`);
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    refused = `${new URL(url).host} answered with something that is not JSON (a challenge page?)`;
    return null;
  }
}

const hash = (s) => createHash("sha1").update(String(s)).digest("hex");
const parse = (x) => {
  if (Array.isArray(x)) return x;
  try {
    const v = JSON.parse(String(x ?? ""));
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};
const secs = (x) => {
  const t = Date.parse(String(x ?? "").replace(" ", "T").replace(/\+00$/, "Z"));
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
};
const iso = (t) => new Date(t * 1000).toISOString().replace(".000", "");

// ------------------------------------------------------------------ 1. the closed events, by window
const events = load("events", { windows: {} });
for (let w = 0; w < WINDOWS; w += 1) {
  const start = FROM + (w * 60 * DAY) / WINDOWS;
  const end = FROM + ((w + 1) * 60 * DAY) / WINDOWS;
  const key = `${iso(start)}|${iso(end)}`;
  if (events.windows[key]) continue;
  const data = await get(`${GAMMA}/events?closed=true&order=volume&ascending=false&limit=${EVENTS_PER_WINDOW}&end_date_min=${iso(start)}&end_date_max=${iso(end)}`);
  if (!Array.isArray(data)) break;
  // Only what the check reads is kept.
  events.windows[key] = data.map(keep);
  save("events", events);
}
function keep(e) {
  return {
    id: String(e.id),
    title: e.title,
    slug: e.slug,
    endDate: e.endDate,
    negRisk: e.negRisk === true,
    tags: (e.tags ?? []).map((t) => ({ label: t.label })),
    markets: (e.markets ?? []).map((m) => ({ id: String(m.id), question: m.question, outcomes: m.outcomes, outcomePrices: m.outcomePrices, clobTokenIds: m.clobTokenIds, groupItemTitle: m.groupItemTitle, endDate: m.endDate, closedTime: m.closedTime, createdAt: m.createdAt, startDate: m.startDate, volumeNum: m.volumeNum, negRiskOther: m.negRiskOther === true })),
  };
}
for (const subject of SUBJECTS) {
  const key = `subject:${subject}`;
  if (events.windows[key]) continue;
  const data = await get(`${GAMMA}/events?closed=true&order=volume&ascending=false&limit=${EVENTS_PER_WINDOW}&tag_slug=${subject}&end_date_min=${iso(FROM)}&end_date_max=${iso(ANCHOR)}`);
  if (!Array.isArray(data)) break;
  events.windows[key] = data.map(keep);
  save("events", events);
}

// ------------------------------------------------------------------ 2. questions of every shape
/** A market that resolved cleanly: one side paid a dollar and the other nothing. */
function resolved(m) {
  const prices = parse(m.outcomePrices);
  const outcomes = parse(m.outcomes);
  const tokens = parse(m.clobTokenIds);
  if (!prices || !outcomes || !tokens || outcomes.length !== 2 || tokens.length !== 2) return null;
  const a = Number(prices[0]);
  const b = Number(prices[1]);
  if (!((a === 1 && b === 0) || (a === 0 && b === 1))) return null;
  const closed = secs(m.closedTime);
  if (closed == null) return null;
  return { firstWon: a === 1, outcomes, token: String(tokens[0]), closed, opened: secs(m.startDate) ?? secs(m.createdAt) };
}

/**
 * Settled more than a day before its stated end. As in the published audit (its "closedEarly"), these are left out:
 * a question closes early only when its event happens ("Bitcoin dips to 64,000 this week"), so the day before an
 * early close is chosen BY the outcome, and every such pick of "No" would lose. The first run of this check kept
 * them and its 97-100 band was flagged for exactly that reason (two Bitcoin rungs); it was not the code.
 */
const early = (m, e) => {
  const ends = secs(m.endDate) ?? secs(e.endDate);
  const closed = secs(m.closedTime);
  return ends != null && closed != null && closed < ends - DAY;
};
let closedEarly = 0;
const seenEvents = new Set();
const pool = [];
for (const list of Object.values(events.windows)) {
  for (const e of list) {
    if (seenEvents.has(e.id)) continue;
    seenEvents.add(e.id);
    const markets = e.markets.map((m) => ({ m, r: resolved(m) }));
    if (e.negRisk) {
      // A one-winner field: the question as it stood a day before the winner's market closed.
      const winner = markets.find((x) => x.r && x.r.firstWon && x.r.outcomes[0]?.toLowerCase?.() === "yes");
      if (!winner) continue;
      const at = winner.r.closed - DAY;
      if (winner.r.closed < FROM || winner.r.closed > ANCHOR) continue;
      if (early(winner.m, e)) {
        closedEarly += 1;
        continue;
      }
      const open = markets.filter((x) => x.r && x.r.closed > at && (x.r.opened == null || x.r.opened < at));
      if (open.length < 2 || open.length > 40) continue;
      pool.push({ shape: open.length === 2 ? "field of two" : "field", quota: "field", event: e, members: open.map((x) => x.m), at, tokens: open.map((x) => x.r.token), id: `e:${e.id}` });
      continue;
    }
    for (const { m, r } of markets) {
      if (!r || r.closed < FROM || r.closed > ANCHOR) continue;
      if (early(m, e)) {
        closedEarly += 1;
        continue;
      }
      const at = r.closed - DAY;
      if (r.opened != null && r.opened >= at) continue;
      const named = String(r.outcomes[0]).toLowerCase() !== "yes";
      const shape = named ? "named" : e.markets.length === 1 ? "plain" : rungOf(String(m.groupItemTitle ?? "")) ? "rung" : "group";
      pool.push({ shape: { named: "two named sides", plain: "plain yes-or-no", rung: "ladder rung", group: "yes-or-no in a group (not a field)" }[shape], quota: shape, event: e, members: [m], at, tokens: [r.token], id: `b:${m.id}` });
    }
  }
}
// A fixed sample: questions in hash order, each shape up to its share of the allowance. At most two of a shape from
// one event, so one game's sixty side-markets do not fill the sample.
const used = { field: 0, named: 0, rung: 0, plain: 0, group: 0 };
const perEvent = new Map();
const sample = [];
for (const q of [...pool].sort((a, b) => (hash(a.id) < hash(b.id) ? -1 : 1))) {
  const k = `${q.event.id}|${q.quota}`;
  if ((perEvent.get(k) ?? 0) >= (q.quota === "field" ? 1 : 2)) continue;
  if (used[q.quota] + q.tokens.length > QUOTA[q.quota]) continue;
  used[q.quota] += q.tokens.length;
  perEvent.set(k, (perEvent.get(k) ?? 0) + 1);
  sample.push(q);
}

// ------------------------------------------------------------------ 3. each outcome's price a day before close
const history = load("history", { points: {} });
const wanted = [];
for (const q of sample) for (const t of q.tokens) if (!(t in history.points)) wanted.push({ token: t, at: q.at });
wanted.sort((a, b) => a.at - b.at);
for (let i = 0; i < wanted.length && !refused && spent.requests < MAX_REQUESTS; i += BATCH) {
  const chunk = wanted.slice(i, i + BATCH);
  const start = Math.min(...chunk.map((c) => c.at)) - 12 * HOUR;
  const end = Math.max(...chunk.map((c) => c.at));
  const data = await get(`${CLOB}/batch-prices-history`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ markets: [...new Set(chunk.map((c) => c.token))], start_ts: start, end_ts: end, fidelity: 60 }) });
  if (!data || typeof data.history !== "object") continue;
  for (const c of chunk) {
    const pts = Array.isArray(data.history[c.token]) ? data.history[c.token] : [];
    // The last hourly price at or before the moment, and no older than twelve hours.
    const p = pts.filter((x) => typeof x.t === "number" && x.t <= c.at && x.t > c.at - 12 * HOUR).at(-1)?.p;
    history.points[c.token] = typeof p === "number" && p >= 0 && p <= 1 ? p : null;
  }
  save("history", history);
}
const unread = sample.filter((q) => q.tokens.some((t) => !(t in history.points)));
const checked = sample.filter((q) => !unread.includes(q));

// ------------------------------------------------------------------ 4. each question shaped as the site shapes it
const SPREADS = [null, 0.01, 0.02, 0.04, 0.12];
const round4 = (x) => Math.round(x * 1e4) / 1e4;
/** The synthesized quote and freshness for one market (see the header: the history has no bid or ask). */
function quoteFor(id, p) {
  const h = parseInt(hash(`q|${id}`).slice(0, 8), 16);
  const s = SPREADS[h % SPREADS.length];
  const freshness = ["live", "stored 10 minutes ago", "stored 3 hours ago"][Math.floor(h / SPREADS.length) % 3];
  if (p == null || s == null) return { bid: null, ask: null, freshness };
  const bid = round4(p - s / 2);
  const ask = round4(p + s / 2);
  return { bid: bid > 0 ? bid : null, ask: ask < 1 ? ask : null, freshness };
}

/** The stored-list rows for one question, made by the real fromPolymarket() from the market as it stood. */
function storedRows(q) {
  const markets = q.members.map((m) => {
    const p = history.points[parse(m.clobTokenIds)[0]];
    const { bid, ask } = quoteFor(m.id, p);
    // The resolution is taken out: with no price, fromPolymarket would otherwise fall back to outcomePrices.
    // The day's move is synthesized too (from -5 to +5 points, never 0, by hash), to check which way the list turns it.
    const h = parseInt(hash(`d|${m.id}`).slice(0, 8), 16);
    const change = p == null ? null : (((h % 100) + 1) / 1000) * (h % 2 ? 1 : -1);
    return { ...m, closed: false, active: true, bestBid: bid, bestAsk: ask, lastTradePrice: p, outcomePrices: p == null ? "[]" : JSON.stringify([String(p), String(1 - p)]), oneDayPriceChange: change, volumeNum: 1 };
  });
  const bets = fromPolymarket({ id: q.event.id, slug: q.event.slug, title: q.event.title, endDate: q.event.endDate, negRisk: q.event.negRisk, tags: q.event.tags, markets });
  // FIELDS (bets.server.ts): on Polymarket only the flag counts, and it takes at least two outcomes.
  const field = bets.some((b) => b.exclusive) && bets.length >= 2;
  return { bets, field };
}

const byPriceDesc = (a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity);

/** readDetail's shaping (bet-detail.server.ts), copied: title, outcomes, other side, field flag, quote clean-up. */
function detailOf(q, bets, field, nowMs) {
  const rows = [...bets].sort(byPriceDesc).slice(0, 60);
  const first = rows[0];
  const fresh = (b) => quoteFor(b.id, b.price).freshness === "live";
  const outcomes = rows.map((row) => ({ id: String(row.id), outcome: String(row.outcome ?? "") || String(row.event ?? ""), other: row.other ?? "", price: row.price, bid: row.bid, ask: row.ask, fresh: fresh(row) }));
  for (const o of outcomes) if (o.bid != null && o.ask != null && o.bid > o.ask) o.bid = o.ask = null;
  const closesAt = first.closesAt;
  const live = outcomes.some((o) => o.fresh);
  const detail = {
    venue: "polymarket",
    title: field || first.other ? first.event : first.outcome === first.event || first.outcome.startsWith(first.event) ? first.outcome : `${first.event}: ${first.outcome}`,
    category: first.category ?? "",
    closesAt,
    exclusive: field && rows.length > 1,
    outcomes,
    total: bets.length,
    rules: "",
    live,
    storedAt: "",
    closed: live ? false : closesAt != null && Date.parse(closesAt) <= nowMs,
  };
  if (detail.exclusive) detail.outcomes.sort(byPriceDesc);
  return detail;
}

/** predictionInput (bet-prediction.tsx), copied, with the stored read time standing in for the stored list's. */
function predictionInput(detail, nowMs) {
  return {
    venue: detail.venue,
    title: detail.title,
    category: detail.category,
    rules: detail.rules,
    closesAt: detail.closesAt,
    exclusive: detail.exclusive,
    total: detail.total,
    closed: detail.closed,
    outcomes: detail.outcomes.map((o) => {
      const fresh = detail.live && o.fresh === true;
      const age = quoteFor(o.id, o.price).freshness === "stored 3 hours ago" ? 3 * 3600e3 : 600e3;
      return { id: o.id, label: o.outcome, other: o.other || null, price: o.price, bid: o.bid, ask: o.ask, fresh, readAt: fresh ? null : nowMs - age, closed: false, elsewhere: null };
    }),
    outside: [],
    now: nowMs,
  };
}

// ------------------------------------------------------------------ 5. the checks
const CHECKS = {
  a: "the pick is the highest-priced option (a field) or the likelier side (yes-or-no)",
  b: "for a No (or second-side) pick, the chance, range, cost and return are that side's",
  c: "the chance equals the price the pick was priced at",
  d: "the return if right equals (1 - cost - fee) / (cost + fee) with the registered fee",
  e: "the confidence tier follows its documented rules",
  f: "nothing throws and nothing is NaN, negative or above 1",
  g: "a field's pick is one of its listed outcomes, and never Other unless Other is the favourite",
  h: "the list's leaderOf(), the forward record's predict() on the list's top five, and the question panel's predict() name the same pick at the same chance",
  i: "the pick does not depend on the order the outcomes arrive in (the list and the panel each read them in the database's order, which is not fixed for equal prices)",
  j: "the list's day move is the pick's own move: turned round when the pick is the No side or the second of two named sides (bets.tsx, as it reads leaderOf today)",
  k: "listLine() (bets.ts), the list line bets.tsx should read: the pick's own move, read from the pick's own outcome and turned the right way, and runners-up that never repeat the pick, whatever the order of the outcomes",
};
const failures = Object.fromEntries(Object.keys(CHECKS).map((k) => [k, { n: 0, examples: [] }]));
const fail = (k, q, why) => {
  failures[k].n += 1;
  if (failures[k].examples.length < 6) failures[k].examples.push({ question: q.title, id: q.id, shape: q.shape, closed: iso(q.at + DAY).slice(0, 10), why });
};
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-9;
const inUnit = (x) => x == null || (Number.isFinite(x) && x >= -EPS && x <= 1 + EPS);

const shapes = {};
const jAfter = { n: 0 };
const ties = { fields: 0, examples: [] };
const results = [];
let noPrediction = 0;
let missingPriceFields = 0;
let dumped = 0;
for (const q of checked) {
  const nowMs = q.at * 1000;
  const { bets, field } = storedRows(q);
  if (!bets.length) continue;
  const detail = detailOf(q, bets, field, nowMs);
  q.title = detail.title;
  const shape = (shapes[q.shape] ??= { questions: 0, outcomes: 0, noPrediction: 0, picksNo: 0, picksSecondSide: 0 });
  shape.questions += 1;
  shape.outcomes += detail.outcomes.length;
  let p = null;
  let listP = null;
  let lead = null;
  try {
    p = predict(predictionInput(detail, nowMs));
    // The list (bets.server.ts): the top five by price, a field only with more than one outcome.
    const top = [...bets].sort(byPriceDesc).slice(0, 5).map((b) => ({ id: b.id, outcome: b.outcome, other: b.other, price: b.price, bid: b.bid, ask: b.ask, change: b.changeDay }));
    const listExclusive = field && bets.length > 1;
    lead = leaderOf(top, listExclusive);
    // (i) the same question with its outcomes in the opposite order.
    const flipped = predictionInput(detail, nowMs);
    flipped.outcomes.reverse();
    const back = predict(flipped);
    const backLead = leaderOf([...top].reverse(), listExclusive);
    if (back && p && (back.pick.outcomeId !== p.pick.outcomeId || back.pick.label !== p.pick.label)) fail("i", q, `the panel picks ${p.pick.label}, or ${back.pick.label} with the outcomes in the opposite order`);
    if (backLead && lead && backLead.label !== lead.label) fail("i", q, `the list shows ${lead.label}, or ${backLead.label} with the outcomes in the opposite order`);
    // (j) bets.tsx's Question row, copied: \`moved = first?.change == null ? null : lead?.against ? -first.change : first.change\`.
    const first = top.find((o) => o.price != null);
    const moved = first?.change == null ? null : lead?.against ? -first.change : first.change;
    if (first?.change != null && lead) {
      const own = first.price >= 0.5 || (listExclusive && top.filter((o) => o.price != null).length > 1) ? first.change : -first.change;
      if (!near(moved, own)) fail("j", q, `the list shows a move of ${round4(moved)} for ${lead.label}; its own move is ${round4(own)}`);
      // With leaderOf's yesSide (added after this check found the fault), the move turns the right way.
      if (lead.yesSide !== undefined && !near(lead.yesSide ? first.change : -first.change, own)) jAfter.n += 1;
    }
    // (k) listLine() (bets.ts), the list line bets.tsx should read: the pick's own move, from the outcome the pick
    // was read from, and runners-up that leave the pick out, in either order of the outcomes.
    for (const order of [top, [...top].reverse()]) {
      const line = listLine(order, listExclusive);
      if (!line) continue;
      const from = order.find((o) => o.id === line.lead.id);
      if (!from) {
        fail("k", q, `the pick ${line.lead.label} was read from no listed outcome`);
        continue;
      }
      const ownMove = from.change == null ? null : line.lead.yesSide ? from.change : -from.change;
      const yesIsPick = from.price >= 0.5 || (listExclusive && order.filter((o) => o.price != null).length > 1);
      const expect = from.change == null ? null : yesIsPick ? from.change : -from.change;
      if (!(ownMove == null ? line.moved == null : near(line.moved, expect))) fail("k", q, `listLine shows a move of ${line.moved} for ${line.lead.label}; its own move is ${expect}`);
      if (line.next.some((o) => o.id === line.lead.id)) fail("k", q, `the runners-up repeat the pick ${line.lead.label}`);
      if (line.lead.label !== lead.label) fail("k", q, `listLine picks ${line.lead.label}; leaderOf ${lead.label}`);
    }
    // The forward record's "Who to pick" (outside-ledger.server.ts) feeds the same top five to predict().
    listP = predict({ venue: "polymarket", title: detail.title, category: detail.category, closesAt: detail.closesAt, exclusive: listExclusive, total: bets.length, outcomes: top.map((t) => ({ id: t.id, label: t.outcome, other: t.other || null, price: t.price, bid: t.bid, ask: t.ask, fresh: false, readAt: nowMs - 600e3 })), outside: [], now: nowMs });
  } catch (err) {
    fail("f", q, `threw: ${String(err?.message ?? err).slice(0, 160)}`);
    continue;
  }
  const priced = detail.outcomes.filter((o) => o.price != null && o.price >= 0 && o.price <= 1);
  if (detail.exclusive && priced.length < detail.outcomes.length) missingPriceFields += 1;
  if (!p) {
    noPrediction += 1;
    shape.noPrediction += 1;
    if (priced.length) fail("f", q, "no prediction although an outcome is priced");
    continue;
  }

  // PICKS_DUMP=20 prints that many questions in full, for reading them by hand against the checks.
  if (dumped < Number(process.env.PICKS_DUMP ?? 0)) {
    dumped += 1;
    console.log(`\n[${q.shape}] ${detail.title} (${q.id}, priced ${iso(q.at)})`);
    for (const o of detail.outcomes.slice(0, 6)) console.log(`    ${o.outcome}${o.other ? ` / ${o.other}` : ""}: price ${o.price} bid ${o.bid} ask ${o.ask}`);
    console.log(`    pick ${p.pick.label} (yesSide ${p.pick.yesSide}, no ${p.pick.no}) chance ${p.chance} range ${JSON.stringify(p.range)} cost ${p.cost} fee ${p.fee} returns ${p.returns} tier ${p.tier}; list ${lead?.label} ${lead?.chance}`);
  }
  // (f) every figure finite and in range
  for (const [name, x] of Object.entries({ chance: p.chance, price: p.price, cost: p.cost, fee: p.fee, spread: p.spread, low: p.range?.low, high: p.range?.high })) {
    if (x !== undefined && x !== null && !inUnit(x)) fail("f", q, `${name} is ${x}`);
  }
  if (p.returns != null && !(Number.isFinite(p.returns) && p.returns >= 0)) fail("f", q, `return if right is ${p.returns}`);
  if (p.range && p.range.low > p.range.high + EPS) fail("f", q, `range runs backwards: ${p.range.low} to ${p.range.high}`);

  // (a) and (g) the pick
  const isField = detail.exclusive && priced.length > 1;
  const chosen = detail.outcomes.find((o) => o.id === p.pick.outcomeId);
  let expectSide;
  if (isField) {
    const max = Math.max(...priced.map((o) => o.price));
    const tops = priced.filter((o) => near(o.price, max));
    if (tops.length > 1) {
      ties.fields += 1;
      if (ties.examples.length < 4) ties.examples.push({ question: detail.title, tied: tops.map((o) => o.outcome), price: max, picked: p.pick.label });
    }
    if (!chosen || !tops.includes(chosen)) fail("a", q, `picked ${p.pick.label} at ${chosen?.price}; the highest price was ${max} (${tops.map((o) => o.outcome).join(", ")})`);
    if (!p.pick.yesSide || p.pick.no || p.pick.label !== chosen?.outcome) fail("a", q, `a field pick must be "yes" on a named outcome; got ${JSON.stringify(p.pick)}`);
    if (!chosen) fail("g", q, `the pick ${p.pick.label} is not a listed outcome`);
    else if (/^other\b/i.test(chosen.outcome) && !tops.includes(chosen)) fail("g", q, `picked Other at ${chosen.price}; the favourite was ${max}`);
    expectSide = { yes: true, o: chosen };
  } else {
    const o = priced[0];
    const yes = o.price >= 0.5;
    const label = o.other ? (yes ? o.outcome : o.other) : yes ? "Yes" : "No";
    if (p.pick.outcomeId !== o.id) fail("a", q, `the bet is ${o.outcome}; the pick read ${p.pick.outcome}`);
    if (p.pick.yesSide !== yes || p.pick.label !== label || p.pick.no !== (!o.other && !yes) || p.pick.named !== !!o.other) fail("a", q, `priced ${o.price}: expected ${label}, got ${p.pick.label} (yesSide ${p.pick.yesSide}, no ${p.pick.no})`);
    expectSide = { yes, o };
    if (!yes) (o.other ? (shape.picksSecondSide += 1) : (shape.picksNo += 1));
  }
  if (isField && /^other\b/i.test(p.pick.label)) shape.picksOther = (shape.picksOther ?? 0) + 1;

  // (b) and (c) the side's figures
  const o = expectSide.o;
  if (o) {
    const turn = (x) => (expectSide.yes ? x : 1 - x);
    const side = turn(o.price);
    if (!near(p.price, side)) fail(expectSide.yes ? "c" : "b", q, `price ${p.price}, the pick's side is priced ${side}`);
    if (p.basis === "price" && !near(p.chance, p.price)) fail("c", q, `chance ${p.chance} is not the price ${p.price}`);
    if (p.basis !== "price") fail("c", q, `basis is ${p.basis}, but no registered correction or field scaling has passed`);
    const two = o.bid != null && o.ask != null && o.ask >= o.bid;
    const range = two ? { low: Math.min(turn(o.bid), turn(o.ask)), high: Math.max(turn(o.bid), turn(o.ask)) } : null;
    if (!!range !== !!p.range || (range && (!near(range.low, p.range.low) || !near(range.high, p.range.high)))) fail("b", q, `range ${JSON.stringify(p.range)}, the side's is ${JSON.stringify(range)}`);
    if (range && !(p.range.low <= p.price + EPS && p.price <= p.range.high + EPS)) fail("b", q, `the price ${p.price} sits outside its own range ${p.range.low}-${p.range.high}`);
    const rawCost = expectSide.yes ? o.ask : o.bid != null ? 1 - o.bid : null;
    const cost = rawCost != null && rawCost > 0 && rawCost < 1 ? rawCost : null;
    if (!near(p.cost, cost) && !(p.cost == null && cost == null)) fail(expectSide.yes ? "d" : "b", q, `cost ${p.cost}, a share of the pick's side costs ${cost}`);
    // (d) the return with the registered fee
    if (cost != null) {
      const fee = feeAt("polymarket", cost);
      const ret = (1 - cost - fee) / (cost + fee);
      if (!near(p.fee, fee) || !near(p.returns, ret)) fail(expectSide.yes ? "d" : "b", q, `fee ${p.fee} / return ${p.returns}; expected ${fee} / ${ret}`);
    } else if (p.returns != null || p.fee != null) fail("d", q, `a return of ${p.returns} with no cost`);
  }

  // (e) the tier, from its documented rules (no outside source here, so never contested or well supported)
  const pin = predictionInput(detail, nowMs).outcomes.find((x) => x.id === o?.id);
  const twoSided = o && o.bid != null && o.ask != null && o.ask >= o.bid;
  const readMs = stampMs(pin?.readAt ?? null);
  const current = !detail.closed && (pin?.fresh === true || (readMs != null && Math.abs(nowMs - readMs) <= STALE_QUOTE_MS));
  const closesMs = stampMs(detail.closesAt);
  const thin = !twoSided || o.ask - o.bid > THIN_SPREAD + EPS || !current || (closesMs != null && closesMs - nowMs < CLOSING_SOON_MS);
  const tier = thin ? "thin or stale" : "price only";
  if (p.tier !== tier) fail("e", q, `tier ${p.tier}; the rules give ${tier} (spread ${twoSided ? round4(o.ask - o.bid) : "none"}, current ${current})`);
  void FIRM_SPREAD;
  void AGREE_WITHIN;

  // (h) the lists and the panel agree
  if (lead) {
    const leadLabel = lead.named ? lead.label : lead.against ? "No" : "Yes";
    if (leadLabel !== p.pick.label || !near(lead.chance, p.chance)) fail("h", q, `the list shows ${leadLabel} ${lead.chance}; the panel ${p.pick.label} ${p.chance}`);
  } else fail("h", q, "the list shows no leader");
  if (!listP || listP.pick.label !== p.pick.label || !near(listP.chance, p.chance)) fail("h", q, `the forward record's pick ${listP?.pick.label} ${listP?.chance}; the panel ${p.pick.label} ${p.chance}`);

  // Did the pick come true?
  const market = q.members.find((m) => String(m.id) === p.pick.outcomeId);
  const r = market && resolved(market);
  if (r) results.push({ q, chance: p.chance, came: expectSide.yes ? r.firstWon : !r.firstWon, shape: q.shape, label: p.pick.label, yesPrice: o.price });
}

// ------------------------------------------------------------------ 6. the sanity check against the published audit
const BANDS = [[0, 0.5], [0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 0.97], [0.97, 1.0001]];
const bands = BANDS.map(([from, to]) => {
  const rows = results.filter((x) => x.chance >= from && x.chance < to);
  const n = rows.length;
  const said = n ? rows.reduce((a, x) => a + x.chance, 0) / n : 0;
  const came = n ? rows.filter((x) => x.came).length / n : 0;
  const se = n ? Math.sqrt(Math.max(said * (1 - said), 0.0025) / n) : 0;
  const z = se > 0 ? (came - said) / se : 0;
  const misses = rows.filter((x) => !x.came).slice(0, 4).map((x) => ({ question: x.q.title, pick: x.label, chance: round4(x.chance) }));
  return { from, to: Math.min(to, 1), n, said, came, z, flag: n >= 10 && z <= -3, misses };
});
const flagged = bands.filter((b) => b.flag);
// The same sanity figures by shape and by which side was picked, so a flip confined to one shape would show.
const bySide = {};
for (const x of results) {
  const k = `${x.shape} | ${x.yesPrice >= 0.5 || x.shape.startsWith("field") ? "first side / yes" : "second side / no"}`;
  const v = (bySide[k] ??= { n: 0, said: 0, came: 0 });
  v.n += 1;
  v.said += x.chance;
  v.came += x.came ? 1 : 0;
}
for (const v of Object.values(bySide)) {
  v.said /= v.n;
  v.came /= v.n;
}

const dates = checked.map((q) => q.at + DAY).sort((a, b) => a - b);
const out = {
  label: "A check of this site's code, not a test of the market",
  generatedAt: new Date().toISOString(),
  from: dates.length ? iso(dates[0]).slice(0, 10) : null,
  to: dates.length ? iso(dates.at(-1)).slice(0, 10) : null,
  venue: "polymarket",
  requests: spent.requests,
  refused: refused || null,
  eventsRead: seenEvents.size,
  pool: pool.length,
  closedEarly,
  sampled: sample.length,
  unread: unread.length,
  questions: checked.length,
  noPrediction,
  fieldsWithUnpricedOutcomes: missingPriceFields,
  shapes,
  checks: Object.entries(CHECKS).map(([id, what]) => ({ id, what, failures: failures[id].n, examples: failures[id].examples })),
  ties,
  moveFixedByYesSide: { failures: jAfter.n, note: "Check (j) recomputed with leaderOf's yesSide in place of against: the line bets.tsx needs." },
  bands,
  bySide,
  /** Picks at exactly 50 in 100: by the documented rule ("yes" at 50 or more) the first side or "Yes"; a coin toss either way. */
  evenPicks: results.filter((x) => near(x.chance, 0.5)).length,
  flagged: flagged.length,
  auditNote: `The published audit (src/lib/accuracy-results.ts, ${accuracy.polymarket.from} to ${accuracy.polymarket.to}, ${accuracy.polymarket.bets} Polymarket bets) found the price accurate in every band. A band here whose picks came true far less often than their stated chance (3 or more standard errors) would point to a flipped side or a wrong outcome mapping in the code.`,
  quotes: "Synthesized around each outcome's recorded price (1, 2, 4 or 12 cents wide, or none), because the price history keeps no bid or ask.",
};

writeFileSync(here("../src/lib/picks-check-results.ts"), `// Generated by \`node --experimental-strip-types scripts/check-picks.mjs\`. Do not edit by hand.
// A check of this site's code, not a test of the market: it runs the real predict() and leaderOf() over resolved
// Polymarket questions to catch bugs in the pick. Its hit rates are a sanity check, not a finding.
export type PicksCheckBand = { from: number; to: number; n: number; said: number; came: number; z: number; flag: boolean; misses: Array<{ question: string; pick: string; chance: number }> };
export type PicksCheckFailure = { question: string; id: string; shape: string; closed: string; why: string };
export const picksCheck: {
  label: string; generatedAt: string; from: string | null; to: string | null; venue: string; requests: number; refused: string | null;
  eventsRead: number; pool: number; closedEarly: number; sampled: number; unread: number; questions: number; noPrediction: number; fieldsWithUnpricedOutcomes: number;
  shapes: Record<string, { questions: number; outcomes: number; noPrediction: number; picksNo: number; picksSecondSide: number; picksOther?: number }>;
  checks: Array<{ id: string; what: string; failures: number; examples: PicksCheckFailure[] }>;
  ties: { fields: number; examples: Array<{ question: string; tied: string[]; price: number; picked: string }> };
  moveFixedByYesSide: { failures: number; note: string };
  bands: PicksCheckBand[]; bySide: Record<string, { n: number; said: number; came: number }>; evenPicks: number; flagged: number; auditNote: string; quotes: string;
} = ${JSON.stringify(out, null, 1)};
`);

console.log(`${out.label}. ${out.from} to ${out.to}; ${requests} requests this run, ${spent.requests} in all${refused ? `; REFUSED: ${refused}` : ""}.`);
console.log(`Events read ${seenEvents.size}; questions in the pool ${pool.length} (closed early, left out: ${closedEarly}); sampled ${sample.length}; unread ${unread.length}; checked ${checked.length}.`);
for (const [s, v] of Object.entries(shapes)) console.log(`  ${s}: ${v.questions} questions, ${v.outcomes} outcomes, ${v.picksNo} No picks, ${v.picksSecondSide} second-side picks${v.picksOther ? `, ${v.picksOther} Other picks` : ""}`);
for (const c of out.checks) {
  console.log(`(${c.id}) ${c.what}: ${c.failures} failures`);
  for (const e of c.examples) console.log(`      ${e.shape} | ${e.question} | ${e.why}`);
}
console.log(`(j) with leaderOf's yesSide instead: ${jAfter.n} failures.`);
console.log(`Picks at exactly 50 in 100: ${out.evenPicks}.`);
console.log(`Fields with a tie at the top: ${ties.fields}. Fields with an unpriced outcome: ${missingPriceFields}.`);
for (const [k, v] of Object.entries(bySide)) console.log(`  ${k}: n ${v.n}, stated ${(v.said * 100).toFixed(1)}, came true ${(v.came * 100).toFixed(1)}`);
console.log("Sanity check against the published audit (picks by stated chance):");
for (const b of bands) console.log(`  ${(b.from * 100).toFixed(0)}-${(Math.min(b.to, 1) * 100).toFixed(0)}: n ${b.n}, stated ${(b.said * 100).toFixed(1)}, came true ${(b.came * 100).toFixed(1)}, z ${b.z.toFixed(2)}${b.flag ? "  <-- FLAG" : ""}`);
