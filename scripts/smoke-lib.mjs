// The pure parts of the live check (scripts/smoke.mjs; watch, owner 2026-12-13: "Yes, queue both"): which addresses
// to load, what counts as a problem on a loaded page, the allowlist of known-flaky items (each with a reason and an
// expiry day), the summary stored on the site and the markdown report. No browser, no network: tested in
// smoke-lib.test.mjs. The runner feeds it what the browser saw.

export const SITE = "https://pulse-desk-kappa-two.vercel.app";

/** The two widths every address is loaded at. */
export const VIEWPORTS = [
  { name: "wide", width: 1440, height: 900 },
  { name: "phone", width: 375, height: 812 },
];

/** One market page per kind: a stock, a fund, an index, a coin, a future and a currency. */
export const MARKETS = [
  { kind: "stock", id: "AAPL", k: "equity" },
  { kind: "fund", id: "SPY", k: "equity" },
  { kind: "index", id: "^GSPC", k: "equity" },
  { kind: "coin", id: "BTC-USD", k: "crypto" },
  { kind: "future", id: "CL=F", k: "futures" },
  { kind: "currency", id: "EURUSD=X", k: "fx" },
];

/** A page still showing "Loading" this long after it was opened is a finding. */
export const LOADING_LIMIT_MS = 15_000;

/**
 * accuracy2 (2026-12-21): lines that say how a price table is connected, not what it shows: the table's stream split
 * (src/lib/stream-hub.ts tableSplitText), "85 of the 134 rows here ride the live stream; 49 are priced by the 15-second
 * poll ..." becoming "All 134 rows here ride the live stream." as the browser's subscription fills. On 2026-12-21 that
 * change was the last growth of futures/all, futures/prices and fx/prices (5.2-6.6 s) though every figure had drawn
 * by about 3 s, so the settle rule leaves these lines out of the page's size (the probe's `size`). The page still shows
 * the sentence and its figures are unchanged; only "the page is still changing" no longer waits on it.
 */
export const CONNECTION_LINE = /^(?:All [\d,]+ rows here ride the live stream\.|[\d,]+ of the [\d,]+ rows here ride the live stream; .*)$/;

/**
 * tabs31: a live age under a minute ("live · 9 s ago", "Gold-API · 10 s ago") ticks every second, and its length changes
 * at ten seconds, so Live settled when a label turned "10 s ago" (live/all phone 9.4 s with its prices in by 3.1 s, the
 * live check after tabs30). The size ignores those digits; any other change still counts.
 */
export const TICK_AGE = /\b\d{1,2} s ago\b/g;

/**
 * polish1: Live › Monitor's "750 of 1,384 markets have a price less than a minute old right now" moves with the clock as
 * prices age past a minute (live/monitor wide settled at 6.1 s when it turned 739 at 5.6 s; its quotes ended at 4.3 s:
 * uiux3). The size ignores that count's digits (not the number watched); any other count still counts.
 */
export const LIVE_COUNT = /\b\d[\d,]*(?= of [\d,]+ markets have a price less than a minute old\b| have a price less than a minute old\b)/g;

/** The probe's size of a page: its text without connection lines and blank lines, plus its element count less theirs. */
export function settleSize(text, elements, connectionElements = 0) {
  const kept = String(text ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !CONNECTION_LINE.test(l));
  return kept.join("\n").replace(TICK_AGE, "# s ago").replace(LIVE_COUNT, "#").length + elements - connectionElements;
}

/**
 * cicd4 (2026-12-20): the Live check started by the deploy of 2bdb1b01 (run 50638155996) went red on one page only,
 * kalshi/opportunities ("still loading after 15 s" at both widths, 26.1 s and 15.3 s, mid-run), and a run a minute
 * later was green: a cold server function, not a broken page. Now a load still loading at the limit gets exactly one
 * retry, after the rest of the run. Loaded on its retry, it is listed as "slow on first load (cold start)" with both
 * times (a soft finding and its own report section, never hidden); still loading on its retry, it stays failing.
 * Only "still loading": any other hard finding (an error, a failed request, a blank page) is judged on the first load.
 */
export const RETRY_LOADING = 1;

/** Whether a load gets its one retry: it was still loading at the limit (and the page itself did load). */
export function needsRetry(rec) {
  return !!rec && !rec.retryOf && !rec.navError && (rec.loadingAfterLimit?.length ?? 0) > 0;
}

/**
 * One record from a load and its retry. Retry no longer loading: the retry's record (judged by every rule as usual)
 * carrying `coldStart` with both times. Retry still loading (or did not load): the first record, still failing,
 * carrying `retried` with the retry's time and what it still waited for.
 */
export function withRetry(first, retry) {
  if (!retry) return first;
  const firstTry = { ms: first.ms ?? null, dataMs: first.dataMs ?? null, loading: (first.loadingAfterLimit ?? []).slice(0, 3) };
  if (!retry.navError && (retry.loadingAfterLimit?.length ?? 0) === 0) return { ...retry, retryOf: true, coldStart: { first: firstTry, retry: { ms: retry.ms ?? null, dataMs: retry.dataMs ?? null } } };
  return { ...first, retryOf: true, retried: { ms: retry.ms ?? null, dataMs: retry.dataMs ?? null, loading: (retry.loadingAfterLimit ?? []).slice(0, 3), navError: retry.navError ?? null } };
}

/** The cold-start list of a run: each load that passed only on its retry, with both times. */
export function coldStartSummary(records) {
  return records
    .filter((r) => r.coldStart)
    .map((r) => ({ where: `${r.target}@${r.viewport}`, firstMs: r.coldStart.first.ms, retryMs: r.coldStart.retry.ms, retryDataMs: r.coldStart.retry.dataMs, loading: r.coldStart.first.loading[0] ?? null }))
    .sort((a, b) => a.where.localeCompare(b.where));
}

/**
 * The warm-up before the check (cicd4): the routes known to be slow on a cold server, plus the slowest loads of the
 * last finished run (its report.json `loads`), each loaded once and never judged. Returns target objects from
 * `targets` (the run's own list), fixed ones first, at most `max`.
 */
export const WARM_ROUTES = Object.freeze(["kalshi/opportunities", "polymarket/opportunities", "bets/opportunities", "futures/prices", "fx/prices", "commodities/overview", "props/week", "options/unusual"]);
export function warmTargets(targets, previousLoads = [], { fixed = WARM_ROUTES, slowest = 6, max = 14 } = {}) {
  const byId = new Map(targets.map((t) => [t.id, t]));
  const ids = [];
  const push = (id) => {
    if (byId.has(id) && !ids.includes(id)) ids.push(id);
  };
  for (const id of fixed) push(id);
  const prev = (Array.isArray(previousLoads) ? previousLoads : [])
    .filter((l) => l && typeof l.target === "string" && Number.isFinite(l.dataMs ?? l.ms))
    .sort((a, b) => (b.dataMs ?? b.ms) - (a.dataMs ?? a.ms));
  let added = 0;
  for (const l of prev) {
    if (added >= slowest) break;
    if (byId.has(l.target) && !ids.includes(l.target)) {
      ids.push(l.target);
      added += 1;
    }
  }
  return ids.slice(0, max).map((id) => byId.get(id));
}

/** First content later than this is noted (soft), never a failure on its own. */
export const SLOW_FIRST_CONTENT_MS = 10_000;

/**
 * The performance budget (nextlevel bet 6; integrator default 2026-12-14, the owner may change these numbers). Each
 * load over a line is a soft finding (amber, never red), and so is a run whose 95th percentile is over its line.
 * - firstContentP95Ms: the page shows its heading and text;
 * - dataP95Ms: a tab's data answer: nothing on the page says "Loading" or "Reading …" any more;
 * - firstRenderWords: words in the page's DOM before anything is opened (folds and drawers built up front count);
 * - phoneHeightPx: the page's height at 375 px before any fold is opened.
 */
export const PERF_BUDGET = Object.freeze({ firstContentP95Ms: 2500, dataP95Ms: 4000, firstRenderWords: 15000, phoneHeightPx: 12000 });

const n0 = (x) => Math.round(x).toLocaleString("en-US");
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const num = (x) => typeof x === "number" && Number.isFinite(x);

/** tabs24: "; tallest parts: section "Flags still running" 9,800 px, …" (the runner's WEIGHT `tallest`, up to three). */
export function tallestWords(tallest) {
  const xs = Array.isArray(tallest) ? tallest.filter((t) => t && typeof t.what === "string" && num(t.h)).slice(0, 3) : [];
  // tabs37: a part that is half the page or more carries what it is made of (the runner's `inside`, up to four).
  const inside = (t) => {
    const ys = Array.isArray(t.inside) ? t.inside.filter((y) => y && typeof y.what === "string" && num(y.h)).slice(0, 4) : [];
    return ys.length ? ` (inside: ${ys.map((y) => `${y.what} ${n0(y.h)} px`).join(", ")})` : "";
  };
  return xs.length ? `; tallest parts: ${xs.map((t) => `${t.what} ${n0(t.h)} px${inside(t)}`).join(", ")}` : "";
}

/** One load's budget findings, in words (soft). A measure the runner did not take gives none. */
export function budgetFindings(rec, budget = PERF_BUDGET) {
  const out = [];
  if (num(rec?.firstContentMs) && rec.firstContentMs > budget.firstContentP95Ms) out.push(`first content after ${secs(rec.firstContentMs)} (budget ${secs(budget.firstContentP95Ms)})`);
  if (num(rec?.dataMs) && rec.dataMs > budget.dataP95Ms) out.push(`data settled after ${secs(rec.dataMs)} (budget ${secs(budget.dataP95Ms)})`);
  if (num(rec?.domWords) && rec.domWords > budget.firstRenderWords) out.push(`${n0(rec.domWords)} words in the first render (budget ${n0(budget.firstRenderWords)})`);
  if (rec?.viewport === "phone" && num(rec?.pageHeightPx) && rec.pageHeightPx > budget.phoneHeightPx) out.push(`page ${n0(rec.pageHeightPx)} px tall on a phone before any fold is opened (budget ${n0(budget.phoneHeightPx)})${tallestWords(rec.tallest)}`);
  return out;
}

/** The run against the budget: the two 95th percentiles, how many loads are over each line, the worst loads. */
export function budgetSummary(records, budget = PERF_BUDGET) {
  const vals = (k) => records.map((r) => r?.[k]).filter(num);
  const firstContentP95Ms = pct(vals("firstContentMs"), 0.95);
  const dataP95Ms = pct(vals("dataMs"), 0.95);
  const over = { firstContent: 0, data: 0, words: 0, height: 0 };
  const worst = [];
  for (const r of records) {
    const where = `${r.target}@${r.viewport}`;
    let score = 0;
    if (num(r.firstContentMs) && r.firstContentMs > budget.firstContentP95Ms) (over.firstContent++, (score = Math.max(score, r.firstContentMs / budget.firstContentP95Ms)));
    if (num(r.dataMs) && r.dataMs > budget.dataP95Ms) (over.data++, (score = Math.max(score, r.dataMs / budget.dataP95Ms)));
    if (num(r.domWords) && r.domWords > budget.firstRenderWords) (over.words++, (score = Math.max(score, r.domWords / budget.firstRenderWords)));
    if (r.viewport === "phone" && num(r.pageHeightPx) && r.pageHeightPx > budget.phoneHeightPx) (over.height++, (score = Math.max(score, r.pageHeightPx / budget.phoneHeightPx)));
    if (score > 0) worst.push({ where, score, text: budgetFindings(r, budget).join("; ") });
  }
  worst.sort((a, b) => b.score - a.score);
  return {
    limits: { ...budget },
    firstContentP95Ms,
    dataP95Ms,
    firstContentOk: firstContentP95Ms == null || firstContentP95Ms <= budget.firstContentP95Ms,
    dataOk: dataP95Ms == null || dataP95Ms <= budget.dataP95Ms,
    over,
    worst: worst.slice(0, 15).map(({ where, text }) => ({ where, text })),
  };
}

/**
 * The service-worker and signed-in variant (clientwatch, 12-14): a few key pages loaded with the service worker
 * ALLOWED, twice each in one browser profile (the first load registers the worker, the second runs under it, as a
 * returning visitor does), optionally with a family cookie. Ids start "sw:" (or "sw-in:" signed in).
 */
export function swTargets(signedIn = false) {
  const p = signedIn ? "sw-in" : "sw";
  return [
    { id: `${p}:today`, tab: "today", view: null, path: "/" },
    { id: `${p}:futures`, tab: "futures", view: null, path: "/?tab=futures" },
    { id: `${p}:bets`, tab: "bets", view: null, path: "/?tab=bets" },
    { id: `${p}:stock`, tab: "markets", view: null, path: "/?tab=markets&s=AAPL&k=equity" },
  ];
}

/**
 * Every address to load: each page id in its default sub-tab, each of its other sub-tabs and "Everything" (v=all),
 * then one market page per kind. `viewsOf(tab)` is page-views.ts's (null for a page without sub-tabs).
 */
export function buildTargets(tabIds, viewsOf, markets = MARKETS, moved = []) {
  const out = [];
  for (const tab of tabIds) {
    const def = viewsOf(tab);
    const base = tab === "today" ? "/" : `/?tab=${encodeURIComponent(tab)}`;
    const join = (v) => `${base}${base === "/" ? "?" : "&"}v=${encodeURIComponent(v)}`;
    if (!def) {
      out.push({ id: tab, tab, view: null, path: base });
      continue;
    }
    out.push({ id: `${tab}/${def.fallback}`, tab, view: def.fallback, path: base });
    for (const v of def.views) if (v.key !== def.fallback) out.push({ id: `${tab}/${v.key}`, tab, view: v.key, path: join(v.key) });
    out.push({ id: `${tab}/all`, tab, view: "all", path: join("all") });
  }
  for (const m of markets) out.push({ id: `markets:${m.kind}`, tab: "markets", view: null, path: `/?tab=markets&s=${encodeURIComponent(m.id)}&k=${m.k}` });
  // tabs14: each sub-tab that moved to another page (page-views.ts MOVED_VIEWS) is loaded at its OLD address, and the
  // page must land on the new one (the address is corrected to it): a link made before the move still works.
  for (const m of moved) out.push({ id: `moved:${m.from}/${m.key}`, tab: m.to, view: m.toKey, path: `/?tab=${encodeURIComponent(m.from)}&v=${encodeURIComponent(m.key)}`, expect: { tab: m.to, v: m.toKey } });
  return out;
}

/** tabs14: where a moved address landed against where it should, in words; null when it landed right or was not asked. */
export function movedFinding(rec) {
  if (!rec.expect) return null;
  const got = rec.landed ?? null;
  if (got && got.tab === rec.expect.tab && (got.v ?? null) === rec.expect.v) return null;
  return `the old address ${rec.path} should open ?tab=${rec.expect.tab}&v=${rec.expect.v} but the page stayed at ${got ? `?tab=${got.tab ?? ""}${got.v ? `&v=${got.v}` : ""}` : "an unread address"}`;
}

const TEXT_RULES = [
  { id: "NaN", re: /(?<![\w-])NaN(?![\w-])/ },
  { id: "undefined", re: /(?<![\w-])undefined(?![\w-])/ },
  { id: "Invalid Date", re: /Invalid Date/ },
  // weak2 (2026-12-23): a capitalised word after it is a name, not a leaked number ("Infinity Natural Resources Inc."
  // turned four live checks red on 12-22/23 from the drivers list); a broken figure reads "Infinity%", "$Infinity",
  // "Infinity x" or ends the text.
  // tabs36: a word in quotation marks is the word being talked about, not a figure: weak2's own changelog line (starts
  // with "Infinity") turned the live check of eeb557b4 red on changelog@phone and @wide (run 51338110528).
  { id: "Infinity", re: /(?<![\w"“‘'-])-?Infinity(?![\w"”’'-])(?!\s+[A-Z])/ },
  { id: "[object Object]", re: /\[object Object\]/ },
];

/** Broken values in a page's visible text, each with a little of the text around it. */
export function textProblems(text) {
  const t = String(text ?? "");
  const out = [];
  for (const rule of TEXT_RULES) {
    const m = rule.re.exec(t);
    if (!m) continue;
    const at = m.index;
    out.push({ id: rule.id, sample: t.slice(Math.max(0, at - 40), at + m[0].length + 40).replace(/\s+/g, " ").trim() });
  }
  return out;
}

// Completeness (tabs3, owner 2026-12-14: "all the data looks incomplete in the new tabs"): the share of table cells
// and figure slots on a page that show no value ("—", blank, "n/a", "not yet"). A page or a column above the line is
// a soft finding (never fails the run): the cause may be honest (no data exists) and is then said in words instead.

/** A page whose share of empty cells is above this (with at least COMPLETE_MIN_CELLS cells) is a soft finding. */
export const COMPLETE_SOFT_SHARE = 0.2;
export const COMPLETE_MIN_CELLS = 20;
/** A column with no value in any of at least this many rows is a soft finding. */
export const COMPLETE_EMPTY_COLUMN_ROWS = 5;

const MISSING = /^(?:[—–-]{1,2}|n\/?a|not yet|none|unknown|\?|…|\.\.\.|—\s*%|[—–-]\s*[—–-])$/i;

/** Columns where a blank cell means "nothing to say" rather than a missing figure (a flags or warnings column). */
const OPTIONAL_COLUMN = /^(?:flags?|warnings?|notes?|caveats?|badges?)$/i;

/** Whether a cell or figure shows no value: blank, a dash, "n/a", "not yet", "none", "unknown", "?". */
export function isMissingCell(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t === "" || MISSING.test(t);
}

/**
 * One load's completeness from what the page showed: `tables` [{ section, headers: [text], rows: [[text]] }] and
 * `slots` [{ section, label, value }] (figures outside tables: a label and its value). Returns the counts, the share
 * empty, and per column (and per slot label) how many rows show nothing.
 */
export function completenessOf(rec) {
  const columns = [];
  let cells = 0;
  let empty = 0;
  for (const t of rec?.tables ?? []) {
    const rows = (t.rows ?? []).filter((r) => Array.isArray(r) && r.length);
    if (!rows.length) continue;
    const width = Math.max(...rows.map((r) => r.length));
    for (let c = 0; c < width; c++) {
      let n = 0;
      let e = 0;
      for (const r of rows) {
        if (c >= r.length) continue;
        n++;
        if (isMissingCell(r[c])) e++;
      }
      // A column with no header text that is empty everywhere is a layout column (a star, a chevron): not data.
      const name = String(t.headers?.[c] ?? "").replace(/\s+/g, " ").trim();
      if ((!name && e === n) || OPTIONAL_COLUMN.test(name)) continue;
      cells += n;
      empty += e;
      columns.push({ section: String(t.section ?? "").slice(0, 80), column: name.slice(0, 60) || `column ${c + 1}`, rows: n, empty: e });
    }
  }
  const bySlot = new Map();
  for (const s of rec?.slots ?? []) {
    // A label the reader cannot see (a folded part, a tooltip not open) is not a figure on the page.
    if (!String(s.label ?? "").trim()) continue;
    const key = `${String(s.section ?? "").slice(0, 80)}\u0000${String(s.label ?? "").replace(/\s+/g, " ").trim().slice(0, 60)}`;
    const cur = bySlot.get(key) ?? { section: String(s.section ?? "").slice(0, 80), column: String(s.label ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "a figure", rows: 0, empty: 0, slot: true };
    cur.rows++;
    if (isMissingCell(s.value)) cur.empty++;
    bySlot.set(key, cur);
  }
  for (const c of bySlot.values()) {
    cells += c.rows;
    empty += c.empty;
    columns.push(c);
  }
  return { cells, empty, share: cells ? empty / cells : 0, columns };
}

/** The soft findings completeness gives one load (wide loads only: the phone shows the same data, fewer columns). */
export function completenessFindings(rec) {
  if (rec?.viewport && rec.viewport !== "wide") return [];
  const c = completenessOf(rec);
  const out = [];
  if (c.cells >= COMPLETE_MIN_CELLS && c.share > COMPLETE_SOFT_SHARE) {
    const worst = [...c.columns].filter((x) => x.empty).sort((a, b) => b.empty - a.empty).slice(0, 3).map((x) => `${x.column} ${x.empty}/${x.rows}`);
    out.push(`${Math.round(c.share * 100)}% of ${c.cells} cells show no value (most: ${worst.join(", ")})`);
  }
  for (const col of c.columns) if (!col.slot && col.rows >= COMPLETE_EMPTY_COLUMN_ROWS && col.empty === col.rows) out.push(`column "${col.column}"${col.section ? ` in "${col.section}"` : ""} shows no value in any of ${col.rows} rows`);
  return out;
}

// Buttons and links (tabs3, owner 2026-12-14: "make sure everything works properly - all data and buttons and
// formulas"): the runner presses each sub-tab, one sort, one filter chip and opens the first drawer on each page's
// default view; `clicks` is what it saw. Every internal link on the page is checked against the site's own routing
// (a page id or alias, a sub-tab that page has, an anchor on the same page) without loading it.

/**
 * Hard findings from the click-through: each entry { control, label, ok, why? } with ok false is a control that did not
 * do what its label says; `errors` are console or page errors raised while pressing.
 */
export function judgeClicks(clicks) {
  const out = [];
  for (const c of clicks?.steps ?? []) if (c && c.ok === false) out.push(`${c.control} "${String(c.label ?? "").slice(0, 60)}": ${c.why ?? "did nothing"}`);
  for (const e of clicks?.errors ?? []) out.push(`an error while pressing ${e.during ?? "a control"}: ${String(e.text ?? "").slice(0, 200)}`);
  return out;
}

/**
 * Internal links that lead nowhere real: `links` [{ href, text }] as absolute addresses, `site` the site's origin,
 * `here` the page's own address, `ids` the element ids on the page. `resolveTab` and `viewsOf` are the site's own
 * (nav.ts, page-views.ts). A link to an unknown page, to a sub-tab its page does not have, or to an anchor missing on
 * the same page is dead.
 */
export function linkProblems(links, { site, here, ids, resolveTab, viewsOf }) {
  const out = [];
  const seen = new Set();
  const origin = (() => {
    try {
      return new URL(site).origin;
    } catch {
      return "";
    }
  })();
  const idSet = new Set(ids ?? []);
  let hereUrl = null;
  try {
    hereUrl = new URL(here);
  } catch {
    hereUrl = null;
  }
  for (const l of links ?? []) {
    let u;
    try {
      u = new URL(l.href);
    } catch {
      continue;
    }
    if (u.origin !== origin || seen.has(u.href)) continue;
    seen.add(u.href);
    if (u.pathname !== "/") continue; // /s/…, /api/…, files: served by the site's own routes, not checked here
    const why = [];
    const tabRaw = u.searchParams.get("tab");
    const route = resolveTab(tabRaw);
    const tab = route.kind === "page" ? route.tab : route.kind === "none" ? "today" : null;
    if (!tab) why.push(`no page called "${tabRaw}"`);
    const v = u.searchParams.get("v");
    if (tab && v) {
      const def = viewsOf(tab);
      const key = v.trim().toLowerCase();
      if (!def) why.push(`"${tab}" has no sub-tabs but the link asks for "${v}"`);
      else if (key !== "all" && !def.views.some((x) => x.key === key)) why.push(`"${tab}" has no sub-tab "${v}"`);
    }
    const samePage = hereUrl && u.search === hereUrl.search;
    const hash = decodeURIComponent(u.hash.slice(1));
    // A hash is live when an element has it as its id, or the page declares it as an anchor of one of its sub-tabs
    // (page-views.ts "anchors", a trailing * a prefix: Commodities' "#companies-steel" picks a commodity by script).
    const declared = (tab && viewsOf(tab)?.views?.some((v) => (v.anchors ?? []).some((a) => (a.endsWith("*") ? hash.startsWith(a.slice(0, -1)) : hash === a)))) ?? false;
    if (hash && samePage && !idSet.has(hash) && !declared) why.push(`no "#${hash}" on this page`);
    if (why.length) out.push({ href: u.href.replace(origin, ""), text: String(l.text ?? "").replace(/\s+/g, " ").trim().slice(0, 60), why: why.join("; ") });
  }
  return out;
}

/** The host of an address, lower-case; "" when it is not one. */
export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Noise a browser reports that is not the site's fault: a request cancelled because the page moved on. */
export function isCancelled(error) {
  return /ERR_ABORTED|NS_BINDING_ABORTED|net::ERR_ABORTED|cancelled|canceled/i.test(String(error ?? ""));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The allowlist file: entries { kind, where?, contains?, reason, expires: "YYYY-MM-DD" }. An entry without a reason
 * or a valid expiry is refused (listed in `bad`); an expired one stops excusing anything and is listed in `expired`.
 */
export function parseAllowlist(raw, today) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  const active = [];
  const expired = [];
  const bad = [];
  for (const e of list) {
    if (!e || typeof e !== "object" || typeof e.kind !== "string" || !e.kind || typeof e.reason !== "string" || e.reason.trim().length < 8 || typeof e.expires !== "string" || !DAY.test(e.expires)) {
      bad.push(e);
      continue;
    }
    (e.expires < today ? expired : active).push(e);
  }
  return { active, expired, bad };
}

/** Whether an allowlist entry excuses a finding: same kind, `where` a prefix of the finding's place, `contains` in its text. */
export function allows(entry, finding) {
  if (entry.kind !== finding.kind && entry.kind !== "*") return false;
  if (entry.where && !String(finding.where).startsWith(entry.where)) return false;
  if (entry.contains && !String(finding.text).includes(entry.contains)) return false;
  return true;
}

/**
 * What one load found. `rec` is what the runner saw: { target, viewport, status, navError, consoleErrors, pageErrors,
 * failedRequests [{url, status?, error?}], refusedTried [url], errorBoundary, alerts [text], loadingAfterLimit [text],
 * text, emptyStates [text], missingSections [text], textLength, firstContentMs }.
 * Hard findings fail the run unless an active allowlist entry excuses them; soft ones are listed, never fail it.
 */
/**
 * The page-against-store comparison's findings (fresh1, figure-check.ts): a mismatch beyond rounding is hard; a figure
 * the endpoint could not read, or the endpoint not answering, is soft (the map or the deploy needs a look).
 */
export function figureFindings(figures) {
  if (!figures) return [];
  const out = [];
  if (figures.error) out.push({ hard: false, text: `the stored figures could not be compared: ${figures.error}` });
  for (const c of figures.checked ?? []) {
    if (c.state === "mismatch") out.push({ hard: true, text: `"${c.text}" (${c.ref}) does not match the stored value: ${c.why}` });
    else if (c.state === "unread") out.push({ hard: false, text: `${c.ref}: ${c.why}` });
  }
  return out;
}

export function judgeLoad(rec) {
  const where = `${rec.target}@${rec.viewport}`;
  const hard = [];
  const soft = [];
  const add = (list, kind, text) => list.push({ where, kind, text: String(text).replace(/\s+/g, " ").trim().slice(0, 240) });
  if (rec.navError) add(hard, "load", `the page did not load: ${rec.navError}`);
  else if (rec.status == null || rec.status >= 400) add(hard, "status", `the page answered HTTP ${rec.status ?? "nothing"}`);
  if (rec.errorBoundary) add(hard, "error-boundary", `the page showed "Something went wrong"${rec.errorBoundary === true ? "" : `: ${rec.errorBoundary}`}`);
  for (const e of rec.pageErrors ?? []) add(hard, "page-error", e);
  for (const e of rec.consoleErrors ?? []) add(hard, "console", e);
  for (const e of rec.cspReports ?? []) add(soft, "csp-report", `the report-only security policy would block: ${e}`);
  // /api/health answers 503 by design whenever one of its own checks is red (collect.yml and the health alert read that),
  // and the header pill still reads its body: that is the health alert's to report, not a broken page (12-14: 144 of 144).
  const healthByDesign = (r) => r.status === 503 && /\/api\/health(\?|$)/.test(String(r.url).replace(/^https?:\/\/[^/]+/, ""));
  for (const r of rec.failedRequests ?? []) if (!healthByDesign(r)) add(hard, "request", `${r.status ? `HTTP ${r.status}` : r.error ?? "failed"} ${r.url}`);
  for (const u of rec.refusedTried ?? []) add(hard, "refused-host", `the page tried a refused host (blocked by the check): ${u}`);
  for (const a of rec.alerts ?? []) add(hard, "alert", `a section says it failed: ${a}`);
  const again = rec.retried ? ` (and again on its one retry, ${rec.retried.ms == null ? "time unknown" : secs(rec.retried.ms)}${rec.retried.navError ? `: ${rec.retried.navError}` : ""})` : "";
  for (const l of rec.loadingAfterLimit ?? []) add(hard, "loading", `still loading after ${LOADING_LIMIT_MS / 1000} s: ${l}${again}`);
  if (rec.coldStart) {
    const f = rec.coldStart.first;
    const r = rec.coldStart.retry;
    add(soft, "cold-start", `slow on first load (cold start): still loading after ${LOADING_LIMIT_MS / 1000} s on the first try (${f.ms == null ? "time unknown" : secs(f.ms)}${f.loading[0] ? `, "${f.loading[0]}"` : ""}), loaded on its retry in ${r.ms == null ? "time unknown" : secs(r.ms)}${r.dataMs == null ? "" : ` (data settled at ${secs(r.dataMs)})`}`);
  }
  // clientwatch (12-14): the owner's page that drew but never started, under a service worker. `started` is the page's
  // own mark (window.__pdHydrated, src/components/client-watch.tsx); undefined on runs that did not read it.
  if (!rec.navError && rec.started === false) add(hard, "not-started", "the page drew but never started (React did not hydrate): nothing on it could be pressed");
  if (rec.staleBar) add(hard, "stale-bar", `the "site was updated: reload" bar showed${rec.swControlled ? " (under the service worker)" : ""}`);
  for (const p of textProblems(rec.text)) add(hard, "text", `"${p.id}" in the page: …${p.sample}…`);
  if (!rec.navError && rec.textLength != null && rec.textLength < 200) add(hard, "blank", `the page drew almost nothing (${rec.textLength} characters)`);
  for (const u of rec.outside429 ?? []) add(soft, "outside-429", `an outside host answered 429 and was not asked again this run: ${u}`);
  for (const e of rec.emptyStates ?? []) add(soft, "empty", `a section is empty: ${e}`);
  for (const s of rec.missingSections ?? []) add(soft, "missing-section", `a section the site map lists is not on the page: ${s}`);
  for (const e of rec.heldNoise ?? []) add(soft, "held-part", `a part opened from its "Show …" button on Everything: ${e}`);
  for (const t of completenessFindings(rec)) add(soft, "incomplete", t);
  for (const t of judgeClicks(rec.clicks)) add(hard, "control", t);
  for (const d of rec.deadLinks ?? []) add(hard, "dead-link", `"${d.text}" → ${d.href}: ${d.why}`);
  for (const t of layoutFindings(rec.layout)) add(soft, "layout", t);
  if (rec.firstContentMs == null && !rec.navError) add(soft, "slow", "no first content seen");
  else if (rec.firstContentMs > SLOW_FIRST_CONTENT_MS) add(soft, "slow", `first content after ${(rec.firstContentMs / 1000).toFixed(1)} s`);
  for (const t of budgetFindings(rec)) add(soft, "budget", t);
  // fresh1: figures drawn from stored lists against the stored value at the same moment.
  for (const f of figureFindings(rec.figures)) add(f.hard ? hard : soft, "figure", f.text);
  const moved = movedFinding(rec);
  if (moved) add(soft, "moved", moved);
  return { hard, soft };
}

/** Splits the hard findings into excused (by an active allowlist entry) and failing. */
export function applyAllowlist(hard, active) {
  const failing = [];
  const allowed = [];
  for (const f of hard) {
    const by = active.find((e) => allows(e, f));
    if (by) allowed.push({ ...f, reason: by.reason, expires: by.expires });
    else failing.push(f);
  }
  return { failing, allowed };
}

const pct = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

/**
 * The run's summary, small enough to keep on the site (kv "live-check", src/lib/live-check.ts cleans it again):
 * level red on any failing hard finding, amber on soft findings or expired allowlist entries, else green.
 */
export function summarize(records, { at, build, expected, buildMatched, allow, durationMs, runUrl, pages, previous, fnNames }) {
  const failing = [];
  const allowed = [];
  const soft = [];
  for (const rec of records) {
    const j = judgeLoad(rec);
    const a = applyAllowlist(j.hard, allow.active);
    failing.push(...a.failing);
    allowed.push(...a.allowed);
    soft.push(...j.soft);
  }
  const outside = {};
  const held = {};
  for (const rec of records) {
    for (const [h, n] of Object.entries(rec.outsideHosts ?? {})) outside[h] = (outside[h] ?? 0) + n;
    for (const h of rec.socketsHeld ?? []) held[h] = (held[h] ?? 0) + 1;
  }
  const firsts = records.map((r) => r.firstContentMs).filter((n) => typeof n === "number");
  const budget = budgetSummary(records);
  if (!budget.firstContentOk) soft.push({ where: "run", kind: "budget", text: `first content at the 95th percentile ${secs(budget.firstContentP95Ms)} (budget ${secs(budget.limits.firstContentP95Ms)})` });
  if (!budget.dataOk) soft.push({ where: "run", kind: "budget", text: `data settled at the 95th percentile ${secs(budget.dataP95Ms)} (budget ${secs(budget.limits.dataP95Ms)})` });
  const level = failing.length ? "red" : soft.length || allow.expired.length || allow.bad.length ? "amber" : "green";
  const completeness = completenessSummary(records, previous);
  const taps = tapSummary(records);
  const shift = shiftSummary(records);
  const shiftTrace = shiftTraceSummary(records);
  const waits = waitSummary(records, fnNames ?? {});
  const coldStarts = coldStartSummary(records);
  const byKind = (list) => list.reduce((acc, f) => ((acc[f.kind] = (acc[f.kind] ?? 0) + 1), acc), {});
  return {
    at,
    build: build ?? null,
    expected: expected ?? null,
    buildMatched: buildMatched ?? null,
    level,
    pages: pages ?? new Set(records.map((r) => r.target)).size,
    loads: records.length,
    hard: failing.length,
    failingLoads: new Set(failing.map((f) => f.where)).size,
    soft: soft.length,
    allowed: allowed.length,
    expiredAllow: allow.expired.length,
    badAllow: allow.bad.length,
    hardByKind: byKind(failing),
    softByKind: byKind(soft),
    firstContentMs: { median: pct(firsts, 0.5), p95: pct(firsts, 0.95) },
    durationMs: durationMs ?? null,
    runUrl: runUrl ?? null,
    outsideRequests: Object.fromEntries(Object.entries(outside).sort((a, b) => b[1] - a[1]).slice(0, 15)),
    socketsHeld: Object.fromEntries(Object.entries(held).sort((a, b) => b[1] - a[1]).slice(0, 10)),
    completeness,
    budget,
    taps,
    shift,
    shiftTrace,
    waits,
    coldStarts: coldStarts.slice(0, 25),
    failures: failing.slice(0, 25).map(({ where, kind, text }) => ({ where, kind, text })),
    _all: { failing, allowed, soft },
  };
}

/**
 * Completeness over the run's wide loads: cells, empty, share, and per page (target id) its share, with the change
 * since `previous` (an earlier summary's completeness, or its pages map) when given: the trend the report shows.
 */
export function completenessSummary(records, previous) {
  const pages = {};
  let cells = 0;
  let empty = 0;
  for (const rec of records) {
    if (rec.viewport && rec.viewport !== "wide") continue;
    const c = completenessOf(rec);
    if (!c.cells) continue;
    cells += c.cells;
    empty += c.empty;
    pages[rec.target] = { cells: c.cells, empty: c.empty, share: Math.round(c.share * 1000) / 1000 };
  }
  const prevPages = previous?.pages ?? null;
  const prevShare = typeof previous?.share === "number" ? previous.share : null;
  const share = cells ? Math.round((empty / cells) * 1000) / 1000 : 0;
  const worst = Object.entries(pages)
    .filter(([, p]) => p.cells >= COMPLETE_MIN_CELLS)
    .sort((a, b) => b[1].share - a[1].share)
    .slice(0, 15)
    .map(([target, p]) => ({ target, ...p, before: prevPages?.[target]?.share ?? null }));
  return { cells, empty, share, before: prevShare, worst, pages };
}

/** The summary without the full lists (what is posted to the site). */
export function forSite(summary) {
  const { _all, shiftTrace: _trace, ...rest } = summary;
  if (rest.completeness) {
    const { pages: _pages, ...c } = rest.completeness;
    rest.completeness = c;
  }
  return rest;
}

/** The report a person reads in the run's artifact and job summary. */
export function markdown(summary) {
  const all = summary._all ?? { failing: [], allowed: [], soft: [] };
  const lines = [];
  const word = { red: "RED: something is broken", amber: "AMBER: nothing broken, some things to look at", green: "GREEN: every page loaded clean" }[summary.level];
  lines.push(`# Live check: ${word}`, "");
  lines.push(`Checked ${summary.at}, build ${summary.build ?? "unknown"}${summary.expected ? ` (expected ${summary.expected}: ${summary.buildMatched ? "matched" : "NOT matched"})` : ""}.`);
  lines.push(`${summary.pages} addresses x ${summary.loads / Math.max(1, summary.pages) >= 2 ? "2 widths" : "1 width"} = ${summary.loads} loads; ${summary.hard} failing, ${summary.allowed} excused by the allowlist, ${summary.soft} to look at.`);
  if (summary.firstContentMs?.median != null) lines.push(`First content: median ${(summary.firstContentMs.median / 1000).toFixed(1)} s, 95th percentile ${(summary.firstContentMs.p95 / 1000).toFixed(1)} s.`);
  const outs = Object.entries(summary.outsideRequests ?? {});
  if (outs.length) lines.push(`Requests the pages made to outside hosts: ${outs.map(([h, n]) => `${h} ${n}`).join(", ")}.`);
  const socks = Object.entries(summary.socketsHeld ?? {});
  if (socks.length) lines.push(`Outside streams held in the browser, never opened (loads that asked): ${socks.map(([h, n]) => `${h} ${n}`).join(", ")}.`);
  if (summary.expiredAllow) lines.push(`${summary.expiredAllow} allowlist entr${summary.expiredAllow === 1 ? "y has" : "ies have"} expired: fix the item or renew the entry with a new reason.`);
  if (summary.badAllow) lines.push(`${summary.badAllow} allowlist entr${summary.badAllow === 1 ? "y is" : "ies are"} missing a reason or a valid expiry day and excuse nothing.`);
  const table = (title, list, extra) => {
    if (!list.length) return;
    lines.push("", `## ${title} (${list.length})`, "", `| Where | Kind | What${extra ? " | Why excused" : ""} |`, `|---|---|---${extra ? "|---" : ""}|`);
    for (const f of list.slice(0, 400)) lines.push(`| ${f.where} | ${f.kind} | ${String(f.text).replace(/\|/g, "\\|")}${extra ? ` | ${f.reason} (until ${f.expires})` : ""} |`);
    if (list.length > 400) lines.push(`| … | | ${list.length - 400} more in the JSON report |`);
  };
  const cold = summary.coldStarts ?? [];
  if (cold.length) {
    // cicd4: never hidden. Each of these was still loading at the limit, got its one retry, and loaded on it.
    lines.push("", `## Slow on first load (cold start) (${cold.length})`, "", `Still loading after ${LOADING_LIMIT_MS / 1000} s on the first try, loaded on the one retry; not failing. The same page here run after run is slow, not cold.`, "", "| Load | First try | Retry | Still loading on the first try |", "|---|---|---|---|");
    for (const x of cold) lines.push(`| ${x.where} | ${x.firstMs == null ? "" : secs(x.firstMs)} | ${x.retryMs == null ? "" : secs(x.retryMs)}${x.retryDataMs == null ? "" : ` (data ${secs(x.retryDataMs)})`} | ${String(x.loading ?? "").replace(/\|/g, "\\|")} |`);
  }
  const c = summary.completeness;
  if (c && c.cells) {
    const p = (x) => `${(x * 100).toFixed(1)}%`;
    lines.push("", "## Completeness", "", `${p(c.share)} of ${c.cells} table cells and figures on the wide pages show no value ("—", blank, "n/a", "not yet")${c.before != null ? `; ${p(c.before)} last run` : ""}.`);
    if (c.worst?.length) {
      lines.push("", "| Page | Cells | Empty | Share | Last run |", "|---|---|---|---|---|");
      for (const w of c.worst) lines.push(`| ${w.target} | ${w.cells} | ${w.empty} | ${p(w.share)} | ${w.before == null ? "" : p(w.before)} |`);
    }
  }
  const b = summary.budget;
  if (b) {
    const s2 = (ms) => (ms == null ? "not measured" : `${(ms / 1000).toFixed(1)} s`);
    lines.push("", "## Performance budget (amber only; integrator default, the owner may change it)", "");
    lines.push(`First content at the 95th percentile ${s2(b.firstContentP95Ms)} (budget ${s2(b.limits.firstContentP95Ms)}); data settled ${s2(b.dataP95Ms)} (budget ${s2(b.limits.dataP95Ms)}).`);
    lines.push(`Loads over a line: first content ${b.over.firstContent}, data ${b.over.data}, words in the first render ${b.over.words} (budget ${b.limits.firstRenderWords.toLocaleString("en-US")}), phone height ${b.over.height} (budget ${b.limits.phoneHeightPx.toLocaleString("en-US")} px).`);
    if (b.worst?.length) {
      lines.push("", "| Load | Over the budget |", "|---|---|");
      for (const w of b.worst) lines.push(`| ${w.where} | ${String(w.text).replace(/\|/g, "\\|")} |`);
    }
  }
  const sh = summary.shift;
  if (sh && sh.loads) {
    lines.push("", "## Layout shift (ux2; read, never fails the run)", "", `Shift from first paint until the page settled (the CLS sum, no input): median ${sh.median}, 95th percentile ${sh.p95} over ${sh.loads} loads; ${sh.over} loads over 0.1 (Google's "good" line).`);
    if (sh.worst?.length) {
      // tabs12: "What changed size" names the deepest elements whose height changed by 16 px or more just before a shift
      // (the cause the "just above" guess often missed: the thing that grew can sit several boxes up).
      lines.push("", "| Load | Shift | What moved most | Drawn just above what moved | What changed size |", "|---|---|---|---|---|");
      for (const w of sh.worst) lines.push(`| ${w.where} | ${w.shift} | ${(w.by ?? []).map((b) => `${b.v} ${b.what}`).join("; ").replace(/\|/g, "\\|")} | ${(w.above ?? []).map((b) => `${b.v} ${b.what}`).join("; ").replace(/\|/g, "\\|")} | ${(w.resized ?? []).map((x) => `h ${x.from}→${x.to} ${x.what} @${x.t}ms`).join("; ").replace(/\|/g, "\\|")} |`);
    }
  }
  const tr = summary.shiftTrace;
  if (tr?.length) {
    // tabs18: the phone loads' largest shifts, each source with its node path and the boxes' heights then and now.
    lines.push("", "## Layout shift trace on a phone (tabs18; read, never fails the run)", "", "Per shift: when, its value and the page's scroll position; per element that moved: where it was and where it went (x, y, width, height on the screen), and its path from ten boxes up, each box's height as \"was→now\" where it changed. A box that went to 0 above the element is a block hidden at that frame.", "");
    for (const l of tr) {
      lines.push(`- **${l.where}** (shift ${l.shift})`);
      for (const e of l.entries) {
        lines.push(`  - @${e.t}ms ${e.v} (scrolled ${e.y} px)`);
        for (const x of e.src) lines.push(`    - ${x.move}: ${x.path}${x.text ? ` "${x.text.replace(/\|/g, "/")}"` : ""}`);
      }
    }
  }
  const wt = summary.waits;
  if (wt && (wt.today?.length || wt.slow?.length)) {
    const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
    const req = (q) => `${q.path}${q.name ? ` (${q.name})` : ""} ${sec(q.start)}→${sec(q.end)}`;
    // tabs12: the settle is the page's own calm (nothing loading, nothing growing), not a request ending; this names
    // the last "Loading…" line and the last growth seen before it.
    // tabs14: with the words that went and came at that growth ("−" gone, "+" new), when the probe saw them.
    const words = (d) => (!d ? "" : ` (${[...(d.removed ?? []).map((l) => `− "${l}"`), ...(d.added ?? []).map((l) => `+ "${l}"`)].join(", ")})`);
    const by = (b) => (!b ? "" : [b.loading ? `"${b.loading.text}" until ${sec(b.loading.t)}` : "", b.grew ? `grew ${b.grew.by} at ${sec(b.grew.t)}${words(b.grew.diff)}` : ""].filter(Boolean).join("; "));
    lines.push("", "## What the data settle waited for (tabs10; read, never fails the run)", "", "The page's own data requests that finished last before the load settled (server function id or /api route, start→end from navigation).");
    const last = Object.entries(wt.lastOnToday ?? {});
    if (last.length) lines.push("", `Last request on Today's loads: ${last.map(([p, n]) => `${p} ${n}`).join(", ")}.`);
    lines.push("", "| Load | Settled | Waited for (last first) | Last loading line, last growth |", "|---|---|---|---|");
    for (const r of [...(wt.today ?? []), ...(wt.slow ?? [])]) lines.push(`| ${r.where} | ${sec(r.dataMs)} | ${[...r.waited.map(req), ...(r.background?.length ? [`background, draws nothing: ${r.background.map(req).join(", ")}`] : [])].join("; ").replace(/\|/g, "\\|")} | ${by(r.settleBy).replace(/\|/g, "\\|")} |`);
  }
  const t = summary.taps;
  if (t && t.total) {
    lines.push("", "## Tap targets on a phone (ux2; read, never fails the run)", "", `${t.small} of ${t.total} controls on the phone loads are under 44 px on a side (${(t.share * 100).toFixed(1)}%).`);
    if (t.worst?.length) {
      lines.push("", "| Load | Small | Controls | Examples |", "|---|---|---|---|");
      for (const w of t.worst) lines.push(`| ${w.where} | ${w.small} | ${w.total} | ${w.examples.map((e) => `"${e.text}" ${e.w}x${e.h}`).join(", ").replace(/\|/g, "\\|")} |`);
    }
    lines.push("", `Controls with no name a screen reader can say (no words, label, aria-label or title): ${t.unnamed ?? 0}.`);
    if (t.unnamedWorst?.length) {
      lines.push("", "| Load | Unnamed | Examples |", "|---|---|---|");
      for (const w of t.unnamedWorst) lines.push(`| ${w.where} | ${w.unnamed} | ${w.examples.map((e) => "`" + e.replace(/`/g, "'") + "`").join(" ").replace(/\|/g, "\\|")} |`);
    }
  }
  table("Failing", all.failing);
  table("Excused by the allowlist", all.allowed, true);
  table("To look at (never fails the run)", all.soft);
  return lines.join("\n") + "\n";
}

/** Whether the build the site reports is the one expected (a full or short commit id; nothing expected: true). */
export function buildMatches(served, expected) {
  if (!expected) return true;
  const s = String(served ?? "").toLowerCase();
  const e = String(expected).toLowerCase();
  return s.length >= 7 && e.length >= 7 && (s.startsWith(e) || e.startsWith(s));
}

/**
 * Layout findings from one load's LAYOUT read: the page scrolls sideways (more than 4 px past the width, naming what
 * sticks out), or visible text drawn over other text (30% of the smaller box or more). Soft: a new check, read before
 * it may turn a run red.
 */
export function layoutFindings(layout) {
  if (!layout) return [];
  const out = [];
  const past = (layout.scrollWidth ?? 0) - (layout.width ?? 0);
  if (past > 4) out.push(`the page scrolls sideways by ${past} px at ${layout.width} px wide${layout.overflow?.length ? `: ${layout.overflow.map((o) => `"${o.text}"`).slice(0, 3).join(", ")}` : ""}`);
  else if (layout.overflow?.length) out.push(`text past the right edge at ${layout.width} px: ${layout.overflow.map((o) => `"${o.text}"`).slice(0, 3).join(", ")}`);
  for (const o of (layout.overlaps ?? []).slice(0, 3)) out.push(`"${o.a}" and "${o.b}" are drawn over each other (${Math.round(o.share * 100)}% of the smaller)`);
  return out;
}

/**
 * ux2 (2026-12-19): the pages the live check photographs, so a design change has a before and an after: Today, a
 * stock page and Bets, each on its default view, at both widths. Returns the file name, or null for every other load.
 * @param {{ id: string, tab: string, view: string | null }} target
 * @param {string} viewport "wide" or "phone"
 * @param {string | null | undefined} fallback the tab's default sub-tab (page-views.ts), if it has sub-tabs
 */
export function shotFile(target, viewport, fallback) {
  const onDefault = target.view === null || target.view === fallback;
  const wanted = target.id === "markets:stock" || ((target.tab === "today" || target.tab === "bets") && onDefault);
  return wanted ? `${target.id.replace(/[^a-z0-9]+/gi, "-")}@${viewport}.png` : null;
}

/**
 * ux2: the phone loads' tap targets (LAYOUT's `taps`): how many controls are under 44 px on a side, the share, and the
 * ten loads with the most, each with its first examples. Wide loads are not counted (a mouse is precise).
 */
export function tapSummary(records) {
  let total = 0;
  let small = 0;
  let unnamed = 0;
  const unnamedAt = [];
  const per = [];
  for (const rec of records) {
    const t = rec.viewport === "phone" ? rec.layout?.taps : null;
    if (!t || !t.total) continue;
    total += t.total;
    small += t.small;
    unnamed += t.unnamed ?? 0;
    if (t.unnamed) unnamedAt.push({ where: `${rec.target}@${rec.viewport}`, unnamed: t.unnamed, examples: (t.unnamedExamples ?? []).slice(0, 2) });
    per.push({ where: `${rec.target}@${rec.viewport}`, total: t.total, small: t.small, examples: (t.examples ?? []).slice(0, 3) });
  }
  const worst = per.filter((p) => p.small > 0).sort((a, b) => b.small - a.small || a.where.localeCompare(b.where)).slice(0, 10);
  const unnamedWorst = unnamedAt.sort((a, b) => b.unnamed - a.unnamed || a.where.localeCompare(b.where)).slice(0, 10);
  return { total, small, share: total ? Math.round((small / total) * 1000) / 1000 : 0, worst, unnamed, unnamedWorst };
}

/**
 * tabs10: what a slow load waited for. rec.siteReqs holds the page's own data requests (server functions and /api
 * routes: path, start and end in ms from navigation); the last three to finish by the time the data settled are what
 * the settle waited on. Pure; the run's Today loads and the ten slowest loads over the data budget are reported.
 */
export function waitedFor(rec, n = 3) {
  const reqs = Array.isArray(rec?.siteReqs) ? rec.siteReqs : [];
  if (!reqs.length || !num(rec?.dataMs)) return [];
  return reqs
    .filter((q) => num(q.end) && q.end <= rec.dataMs + 500)
    .sort((a, b) => b.end - a.end)
    .slice(0, n)
    .map((q) => ({ path: q.path, start: q.start, end: q.end }));
}

/**
 * tabs12: the production id of each server function, so the report names what a settle waited for. TanStack Start's
 * build gives each `const x = createServerFn(...)` the id sha256("<file from the repo root>--x_createServerFn_handler")
 * (a second use of one name in a file gets _1, _2, ...); the request path carries its first 12 hex characters.
 * `files`: [{ path: "src/lib/a.functions.ts", text }]. `hash`: (string) => hex sha256. Pure apart from the hash.
 */
export function serverFnNames(files, hash) {
  const out = {};
  for (const f of files) {
    const seen = new Set();
    for (const m of String(f.text).matchAll(/(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=\s*createServerFn\b/g)) {
      let name = `${m[1]}_createServerFn_handler`;
      while (seen.has(name)) {
        const [base, count] = name.split(/_(\d+)$/);
        name = `${base}_${(Number(count) || 0) + 1}`;
      }
      seen.add(name);
      out[hash(`${f.path}--${name}`).slice(0, 12)] = `${String(f.path).replace(/^src\/lib\//, "").replace(/\.functions\.ts$/, "")} ${m[1]}`;
    }
  }
  return out;
}

/**
 * weak8 (W1, 2026-12-25): server functions a page calls on its own timer that draw nothing, so no settle waits for
 * them. reach syncWatch (src/components/watch-sync.tsx) starts 3 s after every page load and answers in about 0.1 s;
 * live check 51689189383 listed it among the last three requests on every one of its 19 slow loads, and weak7 read it
 * as the Markets pages' lead. It is still shown, apart, so a slow one would be seen.
 */
export const BACKGROUND_FNS = new Set(["reach syncWatch"]);

export function waitSummary(records, names = {}) {
  const named = (q) => (String(q.path).startsWith("fn:") && names[q.path.slice(3)] ? { ...q, name: names[q.path.slice(3)] } : q);
  const split = (r) => {
    const all = waitedFor(r, 8).map(named);
    return { waited: all.filter((q) => !BACKGROUND_FNS.has(q.name)).slice(0, 3), background: all.filter((q) => BACKGROUND_FNS.has(q.name)) };
  };
  const rows = records
    .filter((r) => num(r.dataMs) && (String(r.target).startsWith("today") || r.dataMs > PERF_BUDGET.dataP95Ms))
    .map((r) => ({ where: `${r.target}@${r.viewport}`, dataMs: r.dataMs, today: String(r.target).startsWith("today"), ...split(r), ...(r.settleBy ? { settleBy: r.settleBy } : {}) }))
    .filter((r) => r.waited.length || r.background.length);
  const today = rows.filter((r) => r.today);
  const slow = rows.filter((r) => !r.today).sort((a, b) => b.dataMs - a.dataMs).slice(0, 10);
  // How often each request is the last one a Today load waited for: the one to cut first.
  const lastOnToday = {};
  for (const r of today) {
    if (!r.waited.length) continue;
    const k = r.waited[0].name ? `${r.waited[0].path} (${r.waited[0].name})` : r.waited[0].path;
    lastOnToday[k] = (lastOnToday[k] ?? 0) + 1;
  }
  return { today, slow, lastOnToday: Object.fromEntries(Object.entries(lastOnToday).sort((a, b) => b[1] - a[1])) };
}

/**
 * tabs18: the phone loads' shift traces (rec.shiftTrace from smoke.mjs), the eight largest loads over 0.1, each with its
 * three largest shifts; per source the move ("y 114 → off the screen") and the path, root first, each box with its
 * height ("div.mb-4 344→1626"). Pure.
 */
export function shiftTraceSummary(records) {
  const rect = (r) => (!r || !r[2] || !r[3] ? "off the screen" : `y ${r[1]} h ${r[3]}`);
  const box = (p) => `${p.d} ${p.was != null ? `${p.was}→${p.h}` : p.h}`;
  return records
    .filter((r) => r.viewport === "phone" && typeof r.shift === "number" && r.shift > 0.1 && r.shiftTrace?.length)
    .sort((a, b) => b.shift - a.shift || `${a.target}`.localeCompare(`${b.target}`))
    .slice(0, 8)
    .map((r) => ({
      where: `${r.target}@${r.viewport}`,
      shift: r.shift,
      entries: [...r.shiftTrace]
        .sort((a, b) => b.v - a.v || a.t - b.t)
        .slice(0, 3)
        .map((e) => ({ t: e.t, v: e.v, y: e.y, src: (e.src ?? []).slice(0, 4).map((x) => ({ move: `${rect(x.prev)} → ${rect(x.cur)}`, path: (x.path ?? []).map(box).join(" > "), text: x.text ?? "" })) })),
    }));
}

/** ux2 B5: the loads' layout shift (rec.shift): median, 95th percentile, how many are over 0.1, the ten worst. */
export function shiftSummary(records) {
  const rows = records.filter((r) => typeof r.shift === "number").map((r) => ({ where: `${r.target}@${r.viewport}`, shift: r.shift, ...(r.shiftBy?.length ? { by: r.shiftBy.slice(0, 3) } : {}), ...(r.shiftAbove?.length ? { above: r.shiftAbove.slice(0, 3) } : {}), ...(r.resized?.length ? { resized: [...r.resized.slice(0, 3), ...r.resized.slice(3).filter((x) => x.shrank)] } : {}) }));
  const vals = rows.map((r) => r.shift).sort((a, b) => a - b);
  const at = (q) => (vals.length ? vals[Math.min(vals.length - 1, Math.floor(q * vals.length))] : null);
  const worst = rows.filter((r) => r.shift > 0).sort((a, b) => b.shift - a.shift || a.where.localeCompare(b.where)).slice(0, 10);
  return { loads: vals.length, median: at(0.5), p95: at(0.95), over: vals.filter((v) => v > 0.1).length, worst };
}

// ------------------------------------------------------------------ tabs33: the site map's sections on Everything
// The live check listed 215 "missing-section" findings on the wide Everything views (run 51247411556, 2026-12-23). Two
// causes, neither a missing section: (1) a tab that folds Everything (foldsInAll, page-views.ts) draws each part but its
// default as a one-line "Show …" button until opened, so its headings are not in the page yet; the check now opens them
// before it reads the headings; (2) the site map (generated 2026-12-14) kept headings that are that day's data: NFL
// matchups ("MIN at NE", "NO at CARdivision game") and weather stations ("Chicago Midway, daily high"). Those are left
// out of the list the check wants.

/** A site-map heading that names one week's or one day's data, so it cannot be expected on the page later. */
export function datedHeading(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  // An NFL or college matchup: "MIN at NE", "LAC at LVdivision game", "HOU at WSH".
  if (/^[A-Z]{2,4} at [A-Z]{2,4}(division game)?$/.test(t)) return true;
  // A weather settlement station's ladder: "Chicago Midway, daily high", "New York Central Park, daily low".
  if (/^[A-Z][^,]{2,60}, daily (high|low)$/.test(t)) return true;
  return false;
}

/** The level-2 headings the site map lists for a page that the check can expect on its Everything view. */
export function wantedSections(list) {
  return (list ?? []).filter((s) => s.level === 2 && !datedHeading(s.text)).map((s) => s.text);
}

/** What is still missing once the held parts are open: `want` against the headings read after opening them. */
export function missingAfterHeld(want, h2After) {
  const have = new Set((h2After ?? []).map((h) => String(h).replace(/\s+/g, " ").trim()));
  return (want ?? []).filter((w) => !have.has(w));
}
