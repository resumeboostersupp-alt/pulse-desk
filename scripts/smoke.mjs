// The live check (watch, owner 2026-12-13: "Yes, queue both"): loads every page id, every sub-tab and "Everything"
// of the merged menu, and one market page per kind, at 1440 and 375 px in a headless browser, and writes what broke.
// Runs in GitHub Actions after each deploy and once a day (.github/workflows/live-check.yml); the rules it judges by
// are in smoke-lib.mjs (pure, tested).
//
//   node --experimental-strip-types scripts/smoke.mjs
//
// Environment (all optional):
//   SMOKE_BASE          the site (default the live address)
//   SMOKE_EXPECT        a commit id: wait until /api/version serves it (up to SMOKE_WAIT_MIN minutes, default 25)
//   SMOKE_OUT           where the reports go (default ./live-check)
//   SMOKE_CONCURRENCY   loads at once (default 4)
//   SMOKE_ONLY          comma-separated target-id prefixes, to try a few pages
//   SMOKE_VIEWPORTS     wide,phone (default both)
//   SMOKE_REFUSED_SCOPE "everywhere" (Actions) or "any" (default; a builder's machine also blocks its own refusals)
//   SMOKE_HOLD_HOSTS    hosts never asked (comma-separated; parent domains cover subdomains)
//   SMOKE_PLAYWRIGHT    a folder where the playwright package is installed, when it is not in node_modules
//   SMOKE_CHROMIUM      a chromium executable to use instead of playwright's own
//   SMOKE_BLOCK_OUTSIDE=1 block every request to a host other than the site (a builder's machine: fonts and outside
//                       data are never asked; the page still draws)
//   SMOKE_PREVIOUS      an earlier run's report.json: the completeness trend compares with it
//   SMOKE_CLICKS=0      skip the click-through (sub-tabs, a sort, a filter chip, the first drawer, a link and back)
//   SMOKE_SW=1          the service-worker variant only (clientwatch, 12-14): /, ?tab=futures, ?tab=bets and a stock
//                       page with the service worker ALLOWED, each loaded twice in one profile (the second load runs
//                       under the worker, like a returning visitor), wide only, no click-through. Fails on any page
//                       error, a section still loading, the "site was updated" bar, or a page that never started.
//   SMOKE_FAMILY_COOKIE the value of a family session cookie (__Host-pulse_family), from the environment only and never
//                       printed: the variant then runs the same pages signed in too ("sw-in:"). Skipped when unset.
//   SMOKE_WARMUP=1      warm-up only (cicd4): load the slow routes (smoke-lib WARM_ROUTES and the slowest loads of
//                       SMOKE_PREVIOUS) once each at the wide width, judge nothing, write warmup.json, exit 0
//   SMOKE_RETRY=0       no retry of a page still loading at the limit (default: one retry, after the rest of the run)
//   SMOKE_POST=1        post the summary to the site (/api/jobs?livecheck=store) with the cron secret from the
//                       environment; the secret is sent only as the bearer token and never printed
// Exit code: 0 green or amber, 1 red (any failing hard finding), 2 the run itself could not start.
// Requests to a refused host (src/lib/ingest/refused-hosts.ts) are blocked in the browser and reported: the check
// never contacts one. Outside WebSockets (price streams) are held in the browser and never opened: on 2026-12-13 the
// first full run opened one Kraken stream per load and Kraken answered 429 after about 128 loads. A host that answers
// 429 is not asked again for the rest of the run (one reader per host, never a different client); the site's own 429
// is a failure.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { TAB_IDS, resolveTab } from "../src/lib/nav.ts";
import { MOVED_VIEWS, viewsOf } from "../src/lib/page-views.ts";
import { SITE_MAP } from "../src/lib/site-map.ts";
import { refusedHost } from "../src/lib/ingest/refused-hosts.ts";
import { FIGURES_PER_PAGE, SETTLE_MS, compareFigure } from "../src/lib/figure-check.ts";
import { pythTokenHold } from "./pyth-token-hold.mjs";
import { markOwnCheck } from "./own-check.mjs";
import { SITE, VIEWPORTS, LOADING_LIMIT_MS, CONNECTION_LINE, buildTargets, swTargets, hostOf, isCancelled, parseAllowlist, summarize, forSite, markdown, buildMatches, linkProblems, shotFile, serverFnNames, needsRetry, withRetry, warmTargets, wantedSections, missingAfterHeld } from "./smoke-lib.mjs";

const env = process.env;
const base = (env.SMOKE_BASE || SITE).replace(/\/+$/, "");
const outDir = resolve(env.SMOKE_OUT || "live-check");
const concurrency = Math.max(1, Math.min(8, Number(env.SMOKE_CONCURRENCY) || 4));
const scope = env.SMOKE_REFUSED_SCOPE === "everywhere" ? "everywhere" : "any";
const only = (env.SMOKE_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const wantViewports = (env.SMOKE_VIEWPORTS || "wide,phone").split(",").map((s) => s.trim());
const viewports = VIEWPORTS.filter((v) => wantViewports.includes(v.name));
mkdirSync(outDir, { recursive: true });

async function loadPlaywright() {
  const tries = [env.SMOKE_PLAYWRIGHT ? join(env.SMOKE_PLAYWRIGHT, "noop.js") : null, join(process.cwd(), "noop.js")].filter(Boolean);
  for (const from of tries) {
    try {
      const p = createRequire(from).resolve("playwright");
      const mod = await import(pathToFileURL(p).href);
      return mod.chromium ? mod : mod.default;
    } catch {
      // not installed here: try the next folder
    }
  }
  throw new Error("the playwright package was not found (set SMOKE_PLAYWRIGHT to the folder it is installed in)");
}

/** The build the site serves, or null. */
async function servedBuild() {
  try {
    const r = await fetch(`${base}/api/version`, { headers: { "user-agent": "pulse-desk-live-check" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return null;
    return (await r.json())?.build ?? null;
  } catch {
    return null;
  }
}

/** Outside hosts that answered 429 this run: not asked again. */
const stopped = new Set();
// Hosts held from the start (comma-separated, a parent domain covers its subdomains): a builder's machine holds the
// hosts that refused it, e.g. SMOKE_HOLD_HOSTS=kraken.com after Kraken's 429 of 2026-12-13.
const held = (env.SMOKE_HOLD_HOSTS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const siteHost = hostOf(base);
// weak5 W4: one real Pyth token request a run (scripts/pyth-token-hold.mjs).
const pythHold = pythTokenHold(siteHost);
const blockOutside = env.SMOKE_BLOCK_OUTSIDE === "1";
const isHeld = (h) => (blockOutside && h !== siteHost) || stopped.has(h) || held.some((x) => h === x || h.endsWith(`.${x}`));
/** Set when the site itself answered 429: the run stops loading pages (one reader per host). */
let siteRefused = null;

const isRefused = (url) => {
  const h = hostOf(url);
  return h ? !!refusedHost(h, scope) : false;
};

// Read in the page: is there content yet, and what still says it is loading. `rule` is smoke-lib's CONNECTION_LINE
// (its source), so a line on how the table is connected does not count as the page still changing (accuracy2).
const PROBE = (rule) => {
  const connection = new RegExp(rule);
  const main = document.querySelector("main") ?? document.body;
  const text = main?.innerText ?? "";
  const visible = (el) => el.getClientRects().length > 0;
  const loading = [];
  for (const el of document.querySelectorAll('[role="status"], [aria-busy="true"]')) {
    const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (/\bLoading\b/i.test(t) && visible(el)) loading.push(t.slice(0, 80));
  }
  // Most sections say "Reading the ……" (83 of them, 12-14) rather than "Loading" while their data comes: both count,
  // or the check reads a page before those sections have drawn (the Commodities companies section, 12-14).
  for (const line of text.split("\n")) if (/^\s*Loading\b/i.test(line) || /^\s*(?:Reading|Fetching|Checking|Getting)\b[^\n]{0,160}…\s*$/.test(line)) loading.push(line.trim().slice(0, 80));
  // tabs14: the lines that came and went since the last probe, so a late growth or shrink names its words (market pages
  // settled at 10 s on a 27-character shrink no request explained).
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const prev = window.__pdLines;
  window.__pdLines = lines;
  let diff = null;
  if (prev) {
    const had = new Set(prev);
    const has = new Set(lines);
    const added = lines.filter((l) => !had.has(l)).slice(0, 2).map((l) => l.slice(0, 70));
    const removed = prev.filter((l) => !has.has(l)).slice(0, 2).map((l) => l.slice(0, 70));
    if (added.length || removed.length) diff = { added, removed };
  }
  // The size the settle rule compares (smoke-lib settleSize, TICK_AGE and LIVE_COUNT, repeated here because this runs in the page).
  let connectionEls = 0;
  for (const el of main.querySelectorAll("p, span, div")) if (!el.children.length && connection.test((el.textContent ?? "").replace(/\s+/g, " ").trim())) connectionEls++;
  const kept = lines.filter((l) => !connection.test(l));
  return { content: text.length > 200 && !!document.querySelector("main h2, [data-page-header], main h1"), loading: [...new Set(loading)].slice(0, 10), size: kept.join("\n").replace(/\b\d{1,2} s ago\b/g, "# s ago").replace(/\b\d[\d,]*(?= of [\d,]+ markets have a price less than a minute old\b| have a price less than a minute old\b)/g, "#").length + document.querySelectorAll("main *").length - connectionEls, diff };
};

// The page's weight for the performance budget (smoke-lib PERF_BUDGET): words in main's DOM text, whether drawn or
// not (a closed fold whose content is already built still costs its words), and the document's height in px.
const WEIGHT = () => {
  const main = document.querySelector("main") ?? document.body;
  const own = main.querySelector("#live-check")?.textContent ?? "";
  const text = (main.textContent ?? "").replace(own, "");
  const domWords = (text.match(/\S+/g) ?? []).length;
  const pageHeightPx = Math.round((document.scrollingElement ?? document.documentElement).scrollHeight);
  // tabs24: on a page over the phone budget, the tallest parts (a part none of whose own parts is most of its height),
  // so a round can see which section to fold without opening the page (cheap/price stood at 38,853 px with no trace).
  let tallest = [];
  if (window.innerWidth < 640 && pageHeightPx > 12_000) {
    // tabs37 (defined in here: page.evaluate sends only this function's text): the height of the nearest box above el that scrolls on its own and is shorter than el (Infinity when none).
    const scrollBoxHeight = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if ((oy === "auto" || oy === "scroll" || oy === "hidden") && p.clientHeight > 0 && p.scrollHeight > p.clientHeight + 1) return p.clientHeight;
      }
      return Number.POSITIVE_INFINITY;
    };
    // tabs37: what a part that is half the page or more is made of: past any one child that is nearly all of it, its tallest
    // drawn children (markets:stock's whole "AAPL Apple" section, 15,194 of 16,487 px, came with no parts named).
    const insideOf = (el, label) => {
      const drawn = (n) => [...n.children].filter((c) => (c.checkVisibility ? c.checkVisibility() : true)).map((c) => ({ c, h: c.getBoundingClientRect().height }));
      let node = el;
      for (let i = 0; i < 12; i++) {
        const kids = drawn(node);
        const big = kids.find((k) => k.h >= node.getBoundingClientRect().height * 0.9);
        if (!big) break;
        node = big.c;
      }
      return drawn(node).filter((k) => k.h >= 400).sort((a, b) => b.h - a.h).slice(0, 4).map((k) => ({ what: label(k.c), h: Math.round(k.h) }));
    };
    const blocks = [...main.querySelectorAll("section, [data-view], .desk-card, details, table, ul, ol")]
      // tabs26: only what is drawn. A closed fold's contents keep their old height (content-visibility), so the Track
      // record views were traced to two tables no reader saw.
      .filter((el) => (el.checkVisibility ? el.checkVisibility() : true))
      .map((el) => ({ el, h: el.getBoundingClientRect().height }))
      // tabs37: a part inside a box that scrolls on its own takes only the box's height on the page (the Dividends
      // tables, drawn in windowed scroll boxes, were listed at 111,448 px on a 12,340 px page).
      .map((b) => ({ el: b.el, h: Math.min(b.h, scrollBoxHeight(b.el)) }))
      .filter((b) => b.h >= 1_500);
    const deepest = blocks.filter((b) => !blocks.some((o) => o.el !== b.el && b.el.contains(o.el) && o.h >= b.h * 0.6));
    const label = (el) => {
      const head = el.querySelector("h1, h2, h3, summary, caption, th")?.textContent ?? el.textContent ?? "";
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${head.replace(/\s+/g, " ").trim().slice(0, 50)}"`;
    };
    tallest = deepest.sort((a, b) => b.h - a.h).slice(0, 6).map((b) => ({ what: label(b.el), h: Math.round(b.h), ...(b.h >= pageHeightPx * 0.5 ? { inside: insideOf(b.el, label) } : {}) }));
  }
  return { domWords, pageHeightPx, tallest };
};

// Read in the page once it has settled: everything judgeLoad needs.
// Layout at the loaded width: the page scrolling sideways (an element past the right edge outside any scroll box),
// and visible text boxes drawn over each other. Leaves only (an element with its own text), so a box and its child
// never count; hidden, screen-reader-only and decorative (aria-hidden) text is skipped.
const LAYOUT = () => {
  const W = window.innerWidth;
  const scrollBox = (el) => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a).overflowX;
      if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return a;
    }
    return null;
  };
  const label = (el) => (el.innerText || el.getAttribute("aria-label") || el.tagName).replace(/\s+/g, " ").trim().slice(0, 60);
  const main = document.querySelector("main") ?? document.body;
  const leaves = [];
  for (const el of main.querySelectorAll("*")) {
    if (leaves.length >= 2500) break;
    if (el.closest("[aria-hidden=true], #live-check, svg, canvas, [role=tooltip], [role=dialog]")) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!(el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : el.getClientRects().length)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    // The text's own line boxes (a wrapped inline span's bounding box covers whole lines it does not draw on).
    // Clipped to what is drawn: the element's own box when it hides overflow (a truncated name), and every ancestor
    // that clips.
    const clips = [];
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const c = getComputedStyle(a);
      if (c.overflowX !== "visible" || c.overflowY !== "visible") clips.push(a.getBoundingClientRect());
    }
    const lines = [];
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const x of range.getClientRects()) {
        let L = x.left, T = x.top, R = x.right, B = x.bottom;
        for (const c of clips) { L = Math.max(L, c.left); T = Math.max(T, c.top); R = Math.min(R, c.right); B = Math.min(B, c.bottom); }
        if (R - L >= 2 && B - T >= 2) lines.push({ left: L, top: T, right: R, bottom: B, width: R - L, height: B - T });
      }
    }
    leaves.push({ el, r, lines });
  }
  const overflow = [];
  for (const { el, r } of leaves) {
    if (r.right > W + 2 && !scrollBox(el)) overflow.push({ text: label(el), right: Math.round(r.right) });
    if (overflow.length >= 5) break;
  }
  const overlaps = [];
  const sorted = [...leaves].sort((a, b) => a.r.top - b.r.top);
  for (let i = 0; i < sorted.length && overlaps.length < 8; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length && sorted[j].r.top < a.r.bottom; j++) {
      const b = sorted[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // Only text in the same scroll box: a sticky column over a row scrolled under it is by design.
      if (scrollBox(a.el) !== scrollBox(b.el)) continue;
      let worst = 0;
      for (const x of a.lines) for (const y of b.lines) {
        const w = Math.min(x.right, y.right) - Math.max(x.left, y.left);
        const h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
        if (w <= 0 || h <= 0) continue;
        worst = Math.max(worst, (w * h) / Math.min(x.width * x.height, y.width * y.height));
      }
      if (worst >= 0.3) overlaps.push({ a: label(a.el), b: label(b.el), share: Math.round(worst * 100) / 100 });
    }
  }
  // ux2: tap targets (brief: "at least 44 px"). Every visible control in the page and its bars, counted when either
  // side is under 44 px. A link inside running text is exempt (WCAG 2.5.8's inline exception); so is a control
  // drawn inside a bigger one (the bigger one takes the tap).
  const taps = { total: 0, small: 0, examples: [] };
  const CONTROL = "a[href], button, [role=button], [role=tab], summary, select, input:not([type=hidden]), textarea";
  for (const el of document.querySelectorAll(CONTROL)) {
    if (taps.total >= 4000) break;
    if (el.closest("[aria-hidden=true], #live-check, [role=tooltip]") || el.disabled) continue;
    if (el.parentElement?.closest(CONTROL)) continue;
    if (!(el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : el.getClientRects().length)) continue;
    const r = el.getBoundingClientRect();
    // A screen-reader-only control (a skip link, 1 px until focused) is not a tap target.
    if (r.width <= 2 || r.height <= 2 || r.bottom < 0 || r.right < 0 || r.left > W) continue;
    // Any control drawn inline inside running text (a link, a glossary word) is exempt (WCAG 2.5.8's inline exception).
    if (getComputedStyle(el).display === "inline" && [...(el.parentElement?.childNodes ?? [])].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    taps.total++;
    // ux2 B4: a control a screen reader would announce with no name (no words, label, aria-label or title).
    const named = (el.getAttribute("aria-label") || "").trim() || (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join("").trim() || [...(el.labels ?? [])].map((l) => l.textContent).join("").trim() || (el.innerText || "").trim() || (el.getAttribute("title") || "").trim() || (el.getAttribute("placeholder") || "").trim() || [...el.querySelectorAll("img[alt], svg title")].map((x) => x.getAttribute("alt") ?? x.textContent).join("").trim() || (el.tagName === "SELECT" ? el.selectedOptions?.[0]?.textContent?.trim() : "");
    if (!named) {
      taps.unnamed = (taps.unnamed ?? 0) + 1;
      if ((taps.unnamedExamples ??= []).length < 5) taps.unnamedExamples.push(el.outerHTML.replace(/\s+/g, " ").slice(0, 120));
    }
    // tabs41: each control was counted twice here (a second count of the total), so the share under 44 px read half its size.
    // A checkbox or radio inside its own label is tapped through the label: the label's box is the target.
    const box = /^(?:checkbox|radio)$/.test(el.type ?? "") ? el.closest("label")?.getBoundingClientRect() ?? r : r;
    if (box.width < 44 || box.height < 44) {
      taps.small++;
      if (taps.examples.length < 8) taps.examples.push({ text: label(el), w: Math.round(box.width), h: Math.round(box.height) });
    }
  }
  return { width: W, scrollWidth: document.documentElement.scrollWidth, overflow, overlaps, taps };
};

const FINAL = () => {
  const main = document.querySelector("main") ?? document.body;
  const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const h1 = [...document.querySelectorAll("h1")].find((h) => clean(h.textContent) === "Something went wrong");
  const errorBoundary = h1 ? clean(h1.nextElementSibling?.textContent) || true : false;
  const alerts = [...document.querySelectorAll('[role="alert"]')].filter((el) => /border-down/.test(el.className) && el.getClientRects().length > 0).map((el) => clean(el.textContent).slice(0, 160));
  const emptyStates = [...document.querySelectorAll("div.border-dashed > p.font-medium:first-child")].filter((el) => el.getClientRects().length > 0).map((el) => clean(el.parentElement?.textContent).slice(0, 160));
  const h2 = [...main.querySelectorAll("h2")].map((el) => clean(el.textContent));
  // The "Last live check" line on Data status prints this run's own earlier findings (with the broken words they quote),
  // so its text is left out: otherwise every run after a red one finds those quotes and stays red (12-14, 12 of 12).
  const own = main?.querySelector("#live-check")?.innerText ?? "";
  const text = (main?.innerText ?? "").replace(own, "");
  // Completeness (tabs3): every visible table's header and cell text, figure slots (a <dt>/<dd> pair, a Stat tile's
  // label and number) and lone dashes elsewhere, each with the heading of the section it sits in.
  const sectionOf = (el) => {
    for (let a = el; a && a !== main; a = a.parentElement) {
      for (let p = a.previousElementSibling; p; p = p.previousElementSibling) {
        if (/^H[23]$/.test(p.tagName)) return clean(p.textContent);
        const hs = p.querySelectorAll("h2, h3");
        if (hs.length) return clean(hs[hs.length - 1].textContent);
      }
    }
    return "";
  };
  const shown = (el) => el.getClientRects().length > 0;
  const tables = [];
  for (const t of main.querySelectorAll("table")) {
    if (!shown(t) || t.closest("#live-check")) continue;
    const headRow = t.tHead?.rows?.[t.tHead.rows.length - 1] ?? null;
    // A header cell spanning two columns names both (Explosive's "Stock" over the star and the name).
    const headers = headRow ? [...headRow.cells].flatMap((c) => Array.from({ length: Math.max(1, c.colSpan || 1) }, () => clean(c.innerText))) : [];
    // A cell drawn as a picture (a range bar, a sparkline) has a value though it has no text.
    // A drawn figure counts as filled: an image, a meter, or a sized aria-hidden drawing (Cheap's −30% to +30% bar).
    const drawn = (c) => !!c.querySelector("svg, canvas, img, [role='img'], [role='meter'], [role='progressbar'], meter, progress") || [...c.querySelectorAll("[aria-hidden='true']")].some((e) => { const r = e.getBoundingClientRect(); return r.width >= 8 && r.height >= 2; });
    const cellText = (c) => clean(c.innerText) || (drawn(c) ? "[picture]" : "");
    const rows = [];
    for (const body of t.tBodies) {
      for (const r of body.rows) {
        if (!shown(r)) continue;
        const cells = [...r.cells];
        // A row that is one cell across the table (a note, "show more") is not a data row.
        if (cells.length === 1 && (cells[0].colSpan > 1 || headers.length > 1)) continue;
        // tabs41: a cell spanning columns fills each of them (the scoreboard's "no count read onto this board" spans
        // Written and Graded): read one-for-one, every later cell slid a column left and the last (Status) read blank.
        rows.push(cells.flatMap((c) => { const v = cellText(c).slice(0, 40); return Array.from({ length: Math.max(1, c.colSpan || 1) }, () => v); }));
        if (rows.length >= 400) break;
      }
    }
    if (rows.length) tables.push({ section: sectionOf(t), headers, rows });
  }
  const slots = [];
  for (const dt of main.querySelectorAll("dt")) {
    const dd = dt.nextElementSibling;
    if (!dd || dd.tagName !== "DD" || !shown(dd) || dt.closest("#live-check")) continue;
    slots.push({ section: sectionOf(dt), label: clean(dt.innerText).slice(0, 60), value: clean(dd.innerText).slice(0, 40) });
  }
  for (const lab of main.querySelectorAll(".t-label")) {
    const num = lab.parentElement?.querySelector(".num");
    if (!num || !shown(num) || lab.closest("table, dl, #live-check")) continue;
    slots.push({ section: sectionOf(lab), label: clean(lab.innerText).slice(0, 60), value: clean(num.innerText).slice(0, 40) });
  }
  const loose = [];
  for (const el of main.querySelectorAll("span, p, div, td, li, b, strong")) {
    if (el.children.length || !shown(el) || el.closest("table, dl, #live-check")) continue;
    const t = clean(el.textContent);
    if (!/^(?:[—–]|n\/a|not yet)$/i.test(t)) continue;
    const label = clean(el.previousElementSibling?.innerText ?? el.parentElement?.firstElementChild?.innerText ?? "").slice(0, 60);
    loose.push({ section: sectionOf(el), label });
    if (loose.length >= 200) break;
  }
  return { text, textLength: text.length, errorBoundary, alerts: [...new Set(alerts)], emptyStates: [...new Set(emptyStates)], h2, tables, slots, loose };
};

const clicksOn = env.SMOKE_CLICKS !== "0";
/** tabs33: how long the parts held behind "Show …" on Everything get to draw their headings once opened. */
const HELD_WAIT_MS = 4_000;
const isDefaultView = (t) => t.tab === "markets" || t.view === null || t.view === viewsOf(t.tab)?.fallback;

// Every link in the page's main column, the page's address and its element ids (for the dead-link check).
const LINKS = () => {
  const main = document.querySelector("main") ?? document.body;
  // Only links a reader can see: a link inside a closed sub-tab or fold is checked where it shows.
  const seen = (e) => (e.checkVisibility ? e.checkVisibility({ visibilityProperty: true }) : e.getClientRects().length > 0);
  const links = [...main.querySelectorAll("a[href]")].filter((a) => !a.closest("#live-check") && seen(a)).map((a) => ({ href: a.href, text: (a.innerText || a.getAttribute("aria-label") || "").trim().slice(0, 80) }));
  return { here: location.href, links: links.slice(0, 600), ids: [...document.querySelectorAll("[id]")].map((e) => e.id) };
};

/**
 * Presses the page's controls once each (tabs3, BUTTONS): every sub-tab (it must light up and the address must name
 * it), the first sort header (its order mark must change), the first filter chip (it must turn on, then off again),
 * the first row that opens a drawer (a dialog must open and Escape must close it) and the first link to another page
 * (the address must change; back must return; forward must go again). Errors raised meanwhile are findings.
 */
async function clickThrough(page, rec, target) {
  const step = (control, label, ok, why) => rec.clicks.steps.push({ control, label, ok, ...(ok ? {} : { why }) });
  const settle = () => page.waitForTimeout(700);
  const def = target.tab === "markets" ? null : viewsOf(target.tab);
  try {
    // Sub-tabs.
    const tabs = await page.$$eval('[data-views] [role="tab"]', (els) => els.filter((e) => e.getClientRects().length).map((e) => ({ key: e.dataset.key, label: e.innerText.trim() })));
    for (const t of tabs) {
      rec.phase = `the sub-tab "${t.label}"`;
      const sel = `[data-views] [role="tab"][data-key="${t.key}"]`;
      try {
        await page.click(sel, { timeout: 5_000 });
      } catch (err) {
        step("sub-tab", t.label, false, `could not be pressed (${String(err?.message ?? err).split("\n")[0].slice(0, 80)})`);
        continue;
      }
      await settle();
      const st = await page.evaluate((s) => ({ on: document.querySelector(s)?.getAttribute("aria-selected"), v: new URL(location.href).searchParams.get("v") }), sel);
      const addressOk = st.v === t.key || (st.v == null && t.key === def?.fallback);
      step("sub-tab", t.label, st.on === "true" && addressOk, st.on !== "true" ? "it did not light up" : `the address says v=${st.v ?? "(none)"}`);
    }
    if (tabs.length && def) {
      // Back to the default sub-tab, where the rest is pressed.
      await page.click(`[data-views] [role="tab"][data-key="${def.fallback}"]`, { timeout: 5_000 }).catch(() => {});
      await settle();
    }
    // The first sort header.
    rec.phase = "a sort header";
    const sortAt = await page.evaluate(() => {
      const seen = (e) => (e.checkVisibility ? e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : e.getClientRects().length > 0) && !!(e.innerText || "").trim();
      const el = [...document.querySelectorAll("main [aria-sort]")].find(seen);
      if (!el) return null;
      el.setAttribute("data-smoke-sort", "1");
      return { label: (el.innerText || "").trim().slice(0, 40), before: el.getAttribute("aria-sort") };
    });
    if (sortAt) {
      const btn = (await page.$('[data-smoke-sort="1"] button')) ?? (await page.$('[data-smoke-sort="1"]'));
      await btn?.click({ timeout: 5_000 }).catch(() => {});
      await settle();
      const after = await page.evaluate(() => document.querySelector('[data-smoke-sort="1"]')?.getAttribute("aria-sort") ?? null);
      step("sort", sortAt.label, after != null && after !== sortAt.before, `its order mark stayed "${after}"`);
    }
    // The first filter chip (outside the sub-tab bar and the header).
    rec.phase = "a filter chip";
    const chip = await page.evaluate(() => {
      // An unpressed one: pressing the one already on (Simple of Simple/Detailed) rightly does nothing.
      const seen = (e) => (e.checkVisibility ? e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : e.getClientRects().length > 0);
      const el = [...document.querySelectorAll('main button[aria-pressed="false"]')].find((e) => seen(e) && !e.closest("[data-views]") && !e.disabled);
      if (!el) return null;
      el.setAttribute("data-smoke-chip", "1");
      return { label: (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 40), before: el.getAttribute("aria-pressed") };
    });
    if (chip) {
      await page.click('[data-smoke-chip="1"]', { timeout: 5_000 }).catch(() => {});
      await settle();
      const after = await page.evaluate(() => document.querySelector('[data-smoke-chip="1"]')?.getAttribute("aria-pressed") ?? "gone");
      // A chip that becomes another element (a list redraws) is fine; one that stays unchanged did nothing.
      step("filter", chip.label, after !== chip.before, `it stayed aria-pressed=${after}`);
      // Put the page back: press it again (a toggle), or the one that was on beside it (a group like Simple/Detailed).
      if (after !== "gone" && after !== chip.before) {
        await page.evaluate(() => {
          const el = document.querySelector('[data-smoke-chip="1"]');
          const was = el?.parentElement ? [...el.parentElement.querySelectorAll('button[aria-pressed="true"]')].find((b) => b !== el) : null;
          (was ?? el)?.click();
        });
        await settle();
      }
    }
    // The first row that opens a drawer.
    rec.phase = "a row that opens a drawer";
    const row = await page.$('main button[aria-haspopup="dialog"]:visible');
    if (row) {
      const label = ((await row.innerText().catch(() => "")) || "").trim().slice(0, 40);
      await row.click({ timeout: 5_000 }).catch(() => {});
      await settle();
      const opened = await page.$('[role="dialog"]:visible');
      if (!opened) step("drawer", label, false, "no panel opened");
      else {
        await page.keyboard.press("Escape");
        await settle();
        const still = await page.$('[role="dialog"]:visible');
        step("drawer", label, !still, "Escape did not close it");
      }
    }
    // The first link to another page, then back and forward.
    rec.phase = "a link to another page";
    const here = page.url();
    const link = await page.evaluate((tab) => {
      const a = [...document.querySelectorAll("main a[href]")].find((x) => {
        if (!(x.checkVisibility ? x.checkVisibility({ visibilityProperty: true }) : x.getClientRects().length) || x.target === "_blank" || x.closest("#live-check")) return false;
        const u = new URL(x.href);
        return u.origin === location.origin && u.pathname === "/" && u.searchParams.get("tab") && u.searchParams.get("tab") !== tab;
      });
      if (!a) return null;
      a.setAttribute("data-smoke-link", "1");
      return { label: (a.innerText || "").trim().slice(0, 40), tab: new URL(a.href).searchParams.get("tab") };
    }, target.tab === "today" ? null : target.tab);
    if (link) {
      await page.click('[data-smoke-link="1"]', { timeout: 5_000 }).catch(() => {});
      await settle();
      const went = new URL(page.url()).searchParams.get("tab");
      if (went === new URL(here).searchParams.get("tab")) step("link", link.label, false, "the address did not change");
      else {
        await page.goBack({ timeout: 10_000 }).catch(() => {});
        await settle();
        const back = new URL(page.url()).searchParams.get("tab");
        const ok = back === new URL(here).searchParams.get("tab");
        step("back", link.label, ok, `back went to tab=${back}`);
        if (ok) {
          await page.goForward({ timeout: 10_000 }).catch(() => {});
          await settle();
          step("forward", link.label, new URL(page.url()).searchParams.get("tab") === went, `forward went to tab=${new URL(page.url()).searchParams.get("tab")}`);
        }
      }
    }
  } catch (err) {
    step("click-through", target.id, false, `stopped: ${String(err?.message ?? err).split("\n")[0].slice(0, 120)}`);
  } finally {
    rec.phase = null;
  }
}

/**
 * The page's figures marked data-fig (figure-check.ts), a sample of FIGURES_PER_PAGE, each read as drawn and then asked
 * of /api/figures at once: a mismatch beyond the rounding of what is drawn is a failure. A stored list written in the
 * last SETTLE_MS is skipped (a server's short memo may still hold the copy before it).
 */
async function checkFigures(page) {
  const marked = await page.evaluate((n) => {
    const seen = (e) => (e.checkVisibility ? e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : e.getClientRects().length > 0);
    return [...document.querySelectorAll("[data-fig]")].filter(seen).slice(0, n).map((e) => ({ ref: e.getAttribute("data-fig"), scale: Number(e.getAttribute("data-fig-scale") || 1), text: (e.innerText || "").trim().slice(0, 40) }));
  }, FIGURES_PER_PAGE);
  if (!marked.length) return { checked: [] };
  const r = await fetch(`${base}/api/figures?f=${encodeURIComponent(marked.map((m) => m.ref).join(","))}`, { headers: { "user-agent": "pulse-desk-live-check" }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) return { error: `/api/figures answered HTTP ${r.status}`, checked: [] };
  const body = await r.json();
  const byRef = new Map((body.figures ?? []).map((f) => [f.ref, f]));
  const now = Date.now();
  const checked = marked.map((m) => {
    const f = byRef.get(m.ref);
    if (!f || !f.ok) return { ref: m.ref, text: m.text, state: "unread", why: f?.why ?? "no answer" };
    if (f.at && now - Date.parse(f.at) < SETTLE_MS) return { ref: m.ref, text: m.text, state: "settling" };
    const v = compareFigure(m.text, f.value, m.scale);
    if (!v) return { ref: m.ref, text: m.text, state: "no-number" };
    return { ref: m.ref, text: m.text, state: v.ok ? "match" : "mismatch", why: v.why };
  });
  return { checked };
}

async function loadOne(browser, target, vp, opts = {}) {
  const rec = { target: target.id, viewport: vp.name, path: target.path, phase: null, clicks: { steps: [], errors: [] }, status: null, navError: null, consoleErrors: [], pageErrors: [], failedRequests: [], refusedTried: [], outside429: [], socketsHeld: [], outsideHosts: {}, firstContentMs: null, loadingAfterLimit: [] };
  // tabs41: the phone load is a touch screen (pointer: coarse), as a phone is: with a mouse pointer the page drew what it
  // draws for a mouse (Model › Tests' 376 chart dots as 5 px links), and the tap count read those as phone controls.
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.name === "phone", userAgent: undefined, serviceWorkers: opts.sw ? "allow" : "block" });
  await markOwnCheck(context, base);
  if (opts.cookie) await context.addCookies([{ name: "__Host-pulse_family", value: opts.cookie, url: `${base}/`, secure: true, httpOnly: true, sameSite: "Lax" }]);
  const blocked = new Set();
  await context.route("**/*", (route) => {
    const u = route.request().url();
    const h = hostOf(u);
    if (h && h !== siteHost) rec.outsideHosts[h] = (rec.outsideHosts[h] ?? 0) + 1;
    if (h && isHeld(h)) {
      blocked.add(u);
      return route.abort("blockedbyclient");
    }
    if (isRefused(u)) {
      blocked.add(u);
      rec.refusedTried.push(u.slice(0, 200));
      return route.abort("blockedbyclient");
    }
    // weak5: the site's Pyth token route once a run (scripts/pyth-token-hold.mjs); later loads get its own 204.
    if (pythHold.decide(u) === "hold") return route.fulfill({ status: 204, headers: { "cache-control": "no-store" } });
    return route.continue();
  });
  // Outside sockets are held: the page sees a socket that never answers; nothing leaves the browser.
  await context.routeWebSocket(
    (url) => url.hostname.toLowerCase() !== siteHost,
    (ws) => {
      const h = hostOf(ws.url());
      if (!rec.socketsHeld.includes(h)) rec.socketsHeld.push(h);
    },
  );
  // ux2 B5: layout shift (CLS-style sum of shifts not caused by input) from the first paint until the check reads it.
  await context.addInitScript(() => {
    window.__pdShift = 0;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.hadRecentInput) continue;
          window.__pdShift += e.value;
          if (e.value >= 0.01) (window.__pdShiftTimes ??= []).push(Math.round(e.startTime));
          // ux2 C: which elements moved, so the worst pages can be fixed at their cause (value shared among sources).
          const by = (window.__pdShiftBy ??= {});
          const srcs = e.sources ?? [];
          // The topmost element that moved down or up, and the element drawn just above it (what most likely changed size).
          const moved = srcs.filter((x) => x.node && x.node.nodeType === 1 && Math.abs(x.currentRect.y - x.previousRect.y) >= 1).sort((p, q) => p.previousRect.y - q.previousRect.y)[0];
          if (moved) {
            let above = moved.node.previousElementSibling;
            for (let n = moved.node; !above && n.parentElement; n = n.parentElement) above = n.parentElement.previousElementSibling;
            const d = (n) => (n ? `${n.tagName.toLowerCase()}${typeof n.className === "string" && n.className ? `.${n.className.split(/\s+/).filter(Boolean).slice(0, 3).join(".")}` : ""} "${(n.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50)}"` : "none");
            // tabs14: the rects are cut to the screen, so a node pushed off it reads as an empty rect at y 0: "dy -114"
            // on every market page was the chart at y 114 pushed below the screen, not the chart moving up 114 px.
            const off = (r) => !r || r.width === 0 || r.height === 0;
            const k = off(moved.currentRect) ? `pushed off the screen from y ${Math.round(moved.previousRect.y)} under ${d(above)} @${Math.round(e.startTime)}ms`
              : off(moved.previousRect) ? `came onto the screen at y ${Math.round(moved.currentRect.y)} under ${d(above)} @${Math.round(e.startTime)}ms`
              : `dy ${Math.round(moved.currentRect.y - moved.previousRect.y)} under ${d(above)} @${Math.round(e.startTime)}ms`;
            const ab = (window.__pdShiftAbove ??= {});
            ab[k] = (ab[k] ?? 0) + e.value;
          }
          // tabs18 (brief item 1): the phone market pages' shifts (0.35-0.76) were never pinned to a cause from the lines
          // above. Each shift of 0.01 or more is kept whole: the scroll position, and per source its node path (up to
          // ten boxes up from the node), its rects before and after, and each box's height before and after (the
          // height before is the one the size watcher below saw last). A box at 0 above the node names a block hidden
          // at that frame (a Suspense boundary hides its content with display: none).
          if (e.value >= 0.01 && (window.__pdShiftTrace ??= []).length < 12) {
            const prevH = window.__pdPrevH;
            const r4 = (r) => (r ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : null);
            const pathOf = (n) => {
              const parts = [];
              for (let el = n, k = 0; el && el.nodeType === 1 && el !== document.body && k < 10; el = el.parentElement, k++) {
                const cls = typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join(".") : "";
                const h = Math.round(el.getBoundingClientRect().height);
                const was = prevH ? prevH.get(el) : undefined;
                parts.unshift({ d: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls ? `.${cls}` : ""}`, h, ...(was != null && was !== h ? { was } : {}) });
              }
              return parts;
            };
            window.__pdShiftTrace.push({
              t: Math.round(e.startTime),
              v: Math.round(e.value * 1000) / 1000,
              y: Math.round(window.scrollY),
              src: srcs.filter((x) => x.node && x.node.nodeType === 1).slice(0, 5).map((x) => ({ path: pathOf(x.node), prev: r4(x.previousRect), cur: r4(x.currentRect), text: (x.node.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40) })),
            });
          }
          for (const src of srcs) {
            const n = src.node;
            if (!n || n.nodeType !== 1) continue;
            const cls = typeof n.className === "string" ? n.className.split(/\s+/).filter(Boolean).slice(0, 3).join(".") : "";
            const key = `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ""}${cls ? `.${cls}` : ""} "${(n.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40)}" @${Math.round(e.startTime)}ms`;
            by[key] = (by[key] ?? 0) + e.value / srcs.length;
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
      // tabs12: which elements changed height (16 px or more) and when, so a shift names what grew or shrank, not only
      // what moved. Every element under <body> is watched as it is added (at most 8,000); the deepest of a nest that
      // changed by the same amount at the same moment is the one kept.
      const sized = new WeakMap();
      // tabs18: each element's height before its newest change (any size), for the shift trace's paths.
      const prevH = (window.__pdPrevH = new WeakMap());
      const changes = (window.__pdResized = []);
      const ro = new ResizeObserver((entries) => {
        const t = Math.round(performance.now());
        for (const en of entries) {
          const el = en.target;
          const h = Math.round(el.getBoundingClientRect().height);
          const was = sized.get(el);
          sized.set(el, h);
          if (was != null && was !== h) prevH.set(el, was);
          if (was == null || Math.abs(h - was) < 16 || changes.length >= 400) continue;
          changes.push({ el, from: was, to: h, t });
        }
      });
      let watched = 0;
      const watch = (n) => {
        if (watched >= 8000 || !(n instanceof Element)) return;
        watched += 1;
        ro.observe(n);
        for (const c of n.children) watch(c);
      };
      new MutationObserver((list) => {
        for (const m of list) for (const n of m.addedNodes) watch(n);
      }).observe(document, { childList: true, subtree: true });
      if (document.body) watch(document.body);
    } catch {
      /* no layout-shift entries in this browser */
    }
  });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // A failed load is reported once, as a request (below), with its address.
    if (/^Failed to load resource/i.test(t)) return;
    // enterprise1: a break of the report-only security policy (src/lib/security-headers.ts) blocks nothing; it is
    // listed to look at (soft), never failed, until the policy is enforced.
    if (/\[Report Only\]/.test(t)) {
      if ((rec.cspReports ??= []).length < 10) rec.cspReports.push(t.slice(0, 300));
      return;
    }
    if (rec.phase) rec.clicks.errors.push({ during: rec.phase, text: t.slice(0, 300) });
    else rec.consoleErrors.push(t.slice(0, 300));
  });
  page.on("pageerror", (e) => (rec.phase ? rec.clicks.errors.push({ during: rec.phase, text: String(e?.message ?? e).slice(0, 300) }) : rec.pageErrors.push(String(e?.message ?? e).slice(0, 300))));
  page.on("requestfailed", (r) => {
    const u = r.url();
    const err = r.failure()?.errorText ?? "failed";
    if (blocked.has(u) || isCancelled(err)) return;
    rec.failedRequests.push({ url: u.slice(0, 200), error: err });
  });
  page.on("response", (r) => {
    const s = r.status();
    const h = hostOf(r.url());
    if (s === 429 && h && h !== siteHost) {
      stopped.add(h);
      rec.outside429.push(r.url().slice(0, 200));
      return;
    }
    if (s === 429 && h === siteHost) siteRefused = r.url().slice(0, 200);
    if (s >= 400 && !blocked.has(r.url())) rec.failedRequests.push({ url: r.url().slice(0, 200), status: s });
  });
  let t0 = Date.now();
  // tabs10: the page's own data requests with their times, so a slow settle names what it waited for (waitedFor).
  const reqAt = new Map();
  const dataPath = (u) => {
    try {
      const x = new URL(u);
      if (x.hostname.toLowerCase() !== siteHost) return null;
      if (x.pathname.startsWith("/_serverFn/")) return `fn:${x.pathname.slice(11, 23)}`;
      return x.pathname.startsWith("/api/") ? x.pathname.slice(0, 60) : null;
    } catch {
      return null;
    }
  };
  page.on("request", (r) => {
    const p = dataPath(r.url());
    if (p) reqAt.set(r, { path: p, start: Date.now() - t0 });
  });
  page.on("requestfinished", (r) => {
    const q = reqAt.get(r);
    if (!q) return;
    reqAt.delete(r);
    const list = (rec.siteReqs ??= []);
    const end = Date.now() - t0;
    // tabs15: a stock page makes 80+ reads; the cap hid the late ones (the Breakout checklist's, ~10 s in).
    if (list.length >= 200) return;
    const entry = { ...q, end };
    list.push(entry);
    // tabs35: a read that times its own steps (What to buy: kept picture or rebuild) says so in Server-Timing; kept here.
    r.response().then((res) => {
      const st = res?.headers()["server-timing"];
      if (st) entry.serverTiming = String(st).slice(0, 200);
    }).catch(() => {});
  });
  try {
    if (opts.sw) {
      // The first visit registers the worker (after the load event); the measured load below is the second, under it.
      await page.goto(base + target.path, { waitUntil: "load", timeout: 45_000 });
      rec.swRegistered = await page.evaluate(() => (navigator.serviceWorker ? Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 20_000))]) : false)).catch(() => false);
      rec.consoleErrors = [];
      rec.pageErrors = [];
      rec.failedRequests = [];
      rec.siteReqs = [];
      t0 = Date.now();
    }
    const resp = await page.goto(base + target.path, { waitUntil: "domcontentloaded", timeout: 45_000 });
    rec.status = resp ? resp.status() : null;
    // The document's own status is the page's, not a failed request.
    rec.failedRequests = rec.failedRequests.filter((f) => f.url !== resp?.url());
    let calm = 0;
    let calmFrom = null;
    let last = null;
    let size = -1;
    // tabs12: the last "Loading…" line and the last growth seen, so a slow settle says what the page itself waited for.
    let lastLoading = null;
    let lastGrew = null;
    while (Date.now() - t0 < LOADING_LIMIT_MS) {
      last = await page.evaluate(PROBE, CONNECTION_LINE.source).catch(() => null);
      if (last?.content && rec.firstContentMs == null) rec.firstContentMs = Date.now() - t0;
      // Settled: content, nothing saying it is loading, and the page no longer growing (tabs3: Explosive drew its
      // sub-tab bar and tables after the check had judged it at 4 s).
      const still = last?.size === size;
      if (last?.loading?.length) lastLoading = { text: String(last.loading[0]).slice(0, 80), t: Date.now() - t0 };
      if (size >= 0 && last && !still) lastGrew = { by: (last.size ?? 0) - size, t: Date.now() - t0, ...(last.diff ? { diff: last.diff } : {}) };
      size = last?.size ?? -1;
      calm = last?.content && last.loading.length === 0 && still ? calm + 1 : 0;
      // The data answer (performance budget): when the final calm stretch began, the page no longer loading.
      if (calm === 1) calmFrom = Date.now() - t0;
      if (calm >= 3 && Date.now() - t0 >= 4_000) break;
      await page.waitForTimeout(500);
    }
    if (Date.now() - t0 >= LOADING_LIMIT_MS) {
      last = await page.evaluate(PROBE, CONNECTION_LINE.source).catch(() => null);
      if (last?.content && rec.firstContentMs == null) rec.firstContentMs = Date.now() - t0;
      rec.loadingAfterLimit = last?.loading ?? [];
    }
    rec.dataMs = calm >= 1 && calmFrom != null ? calmFrom : Date.now() - t0;
    rec.settleBy = { loading: lastLoading && lastLoading.t <= rec.dataMs ? lastLoading : null, grew: lastGrew && lastGrew.t <= rec.dataMs ? lastGrew : null };
    // tabs14: a moved sub-tab's old address must land on the new one (smoke-lib movedFinding).
    if (target.expect) {
      try {
        const u = new URL(page.url());
        rec.expect = target.expect;
        rec.landed = { tab: u.searchParams.get("tab"), v: u.searchParams.get("v") };
      } catch {
        rec.expect = target.expect;
        rec.landed = null;
      }
    }
    // Budget: words in the DOM before anything is opened (folds and drawers built up front count), and the height.
    Object.assign(rec, (await page.evaluate(WEIGHT).catch(() => null)) ?? {});
    const fin = await page.evaluate(FINAL);
    Object.assign(rec, { text: fin.text, textLength: fin.textLength, errorBoundary: fin.errorBoundary, alerts: fin.alerts, emptyStates: fin.emptyStates, tables: fin.tables, slots: fin.slots, loose: fin.loose });
    // Headings the generated site map lists for the page, checked on its full view at the wide width only.
    if (vp.name === "wide" && target.tab !== "markets" && (target.view === "all" || target.view === null)) {
      // tabs33: a heading that was one week's data in the generated map (an NFL matchup, a weather station) is not wanted.
      const want = wantedSections(SITE_MAP[target.tab]);
      rec.missingSections = want.filter((w) => !fin.h2.includes(w));
    }
    // Whether the page started (React hydrated) and whether the stale bar showed. `started` is judged only where the
    // page carries the error reporter (the build that sets the mark); older builds leave it undefined.
    Object.assign(rec, (await page.evaluate(() => ({ started: window.__pdReport ? window.__pdHydrated === true : undefined, staleBar: !!document.getElementById("pd-stale"), swControlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller) })).catch(() => null)) ?? {});
    // fresh1: a sample of figures drawn from stored lists against the stored value at the same moment (figure-check.ts).
    if (vp.name === "wide" && !opts.warm) rec.figures = await checkFigures(page).catch((e) => ({ error: String(e?.message ?? e).slice(0, 160), checked: [] }));
    rec.layout = await page.evaluate(LAYOUT).catch(() => null);
    rec.shift = await page.evaluate(() => (typeof window.__pdShift === "number" ? Math.round(window.__pdShift * 1000) / 1000 : null)).catch(() => null);
    rec.shiftAbove = await page.evaluate(() => Object.entries(window.__pdShiftAbove ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([what, v]) => ({ what, v: Math.round(v * 1000) / 1000 }))).catch(() => []);
    // tabs12: the size changes from 100 ms before to 50 ms after a shift entry, deepest of each nest, largest first.
    rec.resized = await page
      .evaluate(() => {
        const list = window.__pdResized ?? [];
        const shifts = window.__pdShiftTimes ?? [];
        if (!shifts.length) return [];
        const near = (t) => shifts.some((s) => t <= s + 50 && t >= s - 100);
        const kept = list.filter((c) => near(c.t) && !list.some((o) => o !== c && o.t === c.t && o.to - o.from === c.to - c.from && c.el.contains(o.el)));
        const d = (n) => `${n.tagName.toLowerCase()}${typeof n.className === "string" && n.className ? `.${n.className.split(/\s+/).filter(Boolean).slice(0, 3).join(".")}` : ""} "${(n.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40)}"`;
        // tabs14: the five largest growths hid every shrink (a market page's chart rose 114 px with nothing named that
        // shrank); the three largest shrinks are kept beside them, marked shrank.
        const big = kept.sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
        const top = big.slice(0, 5);
        const shrinks = big.filter((c) => c.to < c.from && !top.includes(c)).slice(0, 3);
        return [...top, ...shrinks].map((c) => ({ what: d(c.el), from: c.from, to: c.to, t: c.t, ...(c.to < c.from ? { shrank: true } : {}) }));
      })
      .catch(() => []);
    // tabs18: the whole trace, phone loads only (the market pages' shifts are a phone problem; the file stays small).
    if (vp.name === "phone") rec.shiftTrace = await page.evaluate(() => window.__pdShiftTrace ?? []).catch(() => []);
    rec.shiftBy = await page.evaluate(() => Object.entries(window.__pdShiftBy ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([what, v]) => ({ what, v: Math.round(v * 1000) / 1000 }))).catch(() => []);
    if (vp.name === "wide") {
      const found = await page.evaluate(LINKS).catch(() => null);
      if (found) rec.deadLinks = linkProblems(found.links, { site: base, here: found.here, ids: found.ids, resolveTab, viewsOf });
    }
    // ux2: the first screen of Today, a stock page and Bets at both widths, kept with the report (live-check/shots/).
    const shot = opts.sw || opts.warm ? null : shotFile(target, vp.name, viewsOf(target.tab)?.fallback);
    if (shot) {
      mkdirSync(join(outDir, "shots"), { recursive: true });
      await page.screenshot({ path: join(outDir, "shots", shot), fullPage: false }).then(() => (rec.shot = `shots/${shot}`)).catch(() => {});
    }
    if (clicksOn && !opts.sw && !opts.warm && vp.name === "wide" && isDefaultView(target)) await clickThrough(page, rec, target);
    // tabs33: on a tab that folds Everything, each part but the default is a "Show …" button (a card, a folded rail)
    // until opened, so its headings were reported missing (215 findings in run 51247411556). Last, after every measure above: open them all,
    // give them HELD_WAIT_MS to draw, and read the headings again. A heading still absent is a real finding.
    if (rec.missingSections?.length) {
      // What the opened parts log or fail is kept apart (soft, "held-part"): the measured load above stays as it was.
      const lists = ["consoleErrors", "pageErrors", "failedRequests"];
      const before = Object.fromEntries(lists.map((k) => [k, rec[k]?.length ?? 0]));
      const held = await page.$$eval('main [data-deferred] > button, main .desk-card > .desk-rail button[aria-expanded="false"]', (buttons) => buttons.map((b) => (b.click(), 1)).length).catch(() => 0);
      rec.heldOpened = held;
      if (held) {
        await page.waitForTimeout(HELD_WAIT_MS);
        const after = await page.evaluate(() => [...(document.querySelector("main") ?? document.body).querySelectorAll("h2")].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim())).catch(() => null);
        if (after) rec.missingSections = missingAfterHeld(rec.missingSections, after);
      }
      rec.heldNoise = lists.flatMap((k) => (Array.isArray(rec[k]) ? rec[k].splice(before[k]) : []).map((e) => (typeof e === "string" ? e : `${e?.status ? `HTTP ${e.status}` : e?.error ?? "failed"} ${e?.url ?? ""}`)));
    }
  } catch (err) {
    rec.navError = String(err?.message ?? err).split("\n")[0].slice(0, 200);
  } finally {
    rec.ms = Date.now() - t0;
    await context.close().catch(() => {});
  }
  return rec;
}

async function main() {
  const started = Date.now();
  const expected = env.SMOKE_EXPECT || null;
  let build = await servedBuild();
  if (expected) {
    const until = started + (Number(env.SMOKE_WAIT_MIN) || 25) * 60_000;
    while (!buildMatches(build, expected) && Date.now() < until) {
      console.log(`waiting for ${expected.slice(0, 7)}: the site serves ${build ?? "nothing readable"}`);
      await new Promise((r) => setTimeout(r, 30_000));
      build = await servedBuild();
    }
  }
  const buildMatched = buildMatches(build, expected);
  console.log(`build served: ${build ?? "unknown"}${expected ? ` (expected ${expected.slice(0, 7)}: ${buildMatched ? "matched" : "not matched"})` : ""}`);

  if (env.SMOKE_WARMUP === "1") return warmUp(build, buildMatched);
  const swRun = env.SMOKE_SW === "1";
  const familyCookie = env.SMOKE_FAMILY_COOKIE || "";
  let targets = swRun ? [...swTargets(false), ...(familyCookie ? swTargets(true) : [])] : buildTargets(TAB_IDS, viewsOf, undefined, MOVED_VIEWS);
  if (only.length) targets = targets.filter((t) => only.some((o) => t.id.startsWith(o)));
  if (swRun) console.log(`service-worker variant${familyCookie ? ", signed in too (a family cookie was given)" : "; signed in skipped (no SMOKE_FAMILY_COOKIE)"}`);
  const jobs = targets.flatMap((t) => (swRun ? viewports.filter((vp) => vp.name === "wide") : viewports).map((vp) => ({ t, vp })));
  console.log(`${targets.length} addresses x ${swRun ? 1 : viewports.length} width${swRun ? "" : "s"} = ${jobs.length} loads, ${concurrency} at once`);

  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true, ...(env.SMOKE_CHROMIUM ? { executablePath: env.SMOKE_CHROMIUM } : {}) });
  const records = [];
  let next = 0;
  const one = async () => {
    const { t, vp } = jobs[next++];
    const rec = await loadOne(browser, t, vp, swRun ? { sw: true, cookie: t.id.startsWith("sw-in:") ? familyCookie : "" } : {});
    records.push(rec);
    const bad = rec.navError || rec.consoleErrors.length + rec.pageErrors.length + rec.failedRequests.length + rec.refusedTried.length + (rec.alerts?.length ?? 0) + rec.loadingAfterLimit.length > 0 || rec.errorBoundary;
    console.log(`${records.length}/${jobs.length} ${bad ? "!!" : "ok"} ${t.id}@${vp.name} ${rec.status ?? "-"} ${(rec.ms / 1000).toFixed(1)}s`);
  };
  const worker = async () => {
    while (next < jobs.length && !siteRefused) await one();
  };
  // green1 (2026-12-19): the first page loads alone, as a visitor's first visit does, and is judged by the same rules;
  // the rest then run `concurrency` at once. Started together, the first four loads (Today's pages, about 40 data
  // requests each) put some 160 requests at once on a server and database that had sat idle, which no visitor does:
  // two of the last twelve runs (2026-12-16 and 12-19) failed on those first loads ("still loading after 15 s") and on nothing else,
  // while the same pages later in the run, and the first page of a run whose server was warm, loaded in 4 to 7 s.
  if (!swRun && concurrency > 1 && jobs.length > 1) await one();
  await Promise.all(Array.from({ length: concurrency }, worker));
  // cicd4: a load still loading at the limit gets exactly one retry, now, one at a time (the rest of the run has
  // warmed the server). Loaded on its retry: kept as "slow on first load (cold start)" with both times; still loading:
  // it stays failing (smoke-lib withRetry).
  if (env.SMOKE_RETRY !== "0" && !siteRefused) {
    const again = records.map((r, i) => ({ r, i })).filter(({ r }) => needsRetry(r));
    if (again.length) console.log(`retrying ${again.length} load${again.length === 1 ? "" : "s"} still loading after ${LOADING_LIMIT_MS / 1000} s, once each`);
    for (const { r, i } of again) {
      if (siteRefused) break;
      const job = jobs.find((j) => j.t.id === r.target && j.vp.name === r.viewport);
      if (!job) continue;
      const retry = await loadOne(browser, job.t, job.vp, swRun ? { sw: true, cookie: job.t.id.startsWith("sw-in:") ? familyCookie : "" } : {});
      records[i] = withRetry(r, retry);
      const cold = !!records[i].coldStart;
      console.log(`retry ${cold ? "ok (cold start)" : "!! still loading"} ${r.target}@${r.viewport} first ${(r.ms / 1000).toFixed(1)}s, retry ${(retry.ms / 1000).toFixed(1)}s`);
    }
  }
  await browser.close();
  if (siteRefused) console.log(`the site answered 429 (${siteRefused}): stopped loading pages`);
  console.log(pythHold.note());

  const allowPath = new URL("./smoke-allowlist.json", import.meta.url);
  const allow = parseAllowlist(existsSync(allowPath) ? JSON.parse(readFileSync(allowPath, "utf8")) : [], new Date().toISOString().slice(0, 10));
  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;
  records.sort((a, b) => (a.target + a.viewport).localeCompare(b.target + b.viewport));
  let previous = null;
  try {
    if (env.SMOKE_PREVIOUS && existsSync(env.SMOKE_PREVIOUS)) {
      const prev = JSON.parse(readFileSync(env.SMOKE_PREVIOUS, "utf8"));
      previous = prev?.completeness ?? prev?.summary?.completeness ?? null;
    }
  } catch {
    previous = null; // an unreadable earlier report: no trend this run
  }
  // tabs12: the server functions' production ids, from this checkout's source (the check runs on the deployed build's commit).
  let fnNames = {};
  try {
    const root = resolve(new URL("..", import.meta.url).pathname);
    const files = readdirSync(join(root, "src"), { recursive: true })
      .map((f) => `src/${String(f).split("\\").join("/")}`)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => ({ path: f, text: readFileSync(join(root, f), "utf8") }))
      .filter((f) => f.text.includes("createServerFn"));
    fnNames = serverFnNames(files, (x) => createHash("sha256").update(x).digest("hex"));
  } catch {
    /* no source beside the script: ids only */
  }
  const summary = summarize(records, { at: new Date().toISOString(), build, expected, buildMatched, allow, durationMs: Date.now() - started, runUrl, pages: targets.length, previous, fnNames });
  const md = markdown(summary);
  writeFileSync(join(outDir, "report.md"), md);
  writeFileSync(join(outDir, "report.json"), JSON.stringify({ summary: forSite(summary), completeness: { share: summary.completeness.share, pages: summary.completeness.pages }, failing: summary._all.failing, allowed: summary._all.allowed, soft: summary._all.soft, loads: records.map(({ text: _text, ...r }) => r) }, null, 1));
  if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, md.length > 900_000 ? md.slice(0, 900_000) + "\n…cut; the whole report is in the artifact\n" : md, { flag: "a" });
  if (stopped.size) console.log(`outside hosts that answered 429 and were not asked again: ${[...stopped].join(", ")}`);
  console.log(`\n${summary.level.toUpperCase()}: ${summary.hard} failing, ${summary.allowed} excused, ${summary.soft} to look at (${summary.loads} loads)`);
  for (const f of summary.failures) console.log(` - ${f.where} [${f.kind}] ${f.text}`);

  if (env.SMOKE_POST === "1") {
    const secret = env.CRON_SECRET;
    if (!secret) console.log("not posted: the cron secret is not in the environment");
    else {
      try {
        const r = await fetch(`${base}/api/jobs?livecheck=store`, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", "user-agent": "github-actions-live-check" }, body: JSON.stringify(forSite(summary)), signal: AbortSignal.timeout(30_000) });
        console.log(`summary posted to the site: HTTP ${r.status}`);
      } catch (err) {
        console.log(`summary not posted: ${String(err?.message ?? err).slice(0, 120)}`);
      }
    }
  }
  process.exit(summary.level === "red" ? 1 : 0);
}

/**
 * cicd4: the warm-up step before the check. Loads the slow routes once each (wide width, two at a time), judges
 * nothing, writes warmup.json with their times, and always exits 0: the check after it judges the pages.
 */
async function warmUp(build, buildMatched) {
  let previous = [];
  try {
    if (env.SMOKE_PREVIOUS && existsSync(env.SMOKE_PREVIOUS)) previous = JSON.parse(readFileSync(env.SMOKE_PREVIOUS, "utf8"))?.loads ?? [];
  } catch {
    previous = []; // an unreadable earlier report: the fixed routes only
  }
  const all = buildTargets(TAB_IDS, viewsOf, undefined, MOVED_VIEWS);
  const warm = warmTargets(all, previous);
  const vp = VIEWPORTS.find((v) => v.name === "wide");
  console.log(`warm-up: ${warm.length} slow routes, build ${build ?? "unknown"}${buildMatched ? "" : " (not the expected build)"}`);
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true, ...(env.SMOKE_CHROMIUM ? { executablePath: env.SMOKE_CHROMIUM } : {}) });
  const out = [];
  let next = 0;
  const worker = async () => {
    while (next < warm.length && !siteRefused) {
      const t = warm[next++];
      const rec = await loadOne(browser, t, vp, { warm: true }).catch((e) => ({ target: t.id, ms: null, navError: String(e?.message ?? e).slice(0, 120) }));
      out.push({ target: t.id, ms: rec.ms ?? null, dataMs: rec.dataMs ?? null, stillLoading: (rec.loadingAfterLimit ?? []).length > 0 });
      console.log(`warm ${t.id} ${rec.ms == null ? "-" : `${(rec.ms / 1000).toFixed(1)}s`}${(rec.loadingAfterLimit ?? []).length ? " (still loading at the limit)" : ""}`);
    }
  };
  await Promise.all([worker(), worker()]);
  await browser.close();
  writeFileSync(join(outDir, "warmup.json"), JSON.stringify({ at: new Date().toISOString(), build, loads: out }, null, 1));
  if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, `### Warm-up before the check\n\n${out.map((o) => `- ${o.target}: ${o.ms == null ? "did not load" : `${(o.ms / 1000).toFixed(1)} s`}${o.stillLoading ? " (still loading at the limit)" : ""}`).join("\n")}\n\n`, { flag: "a" });
  process.exit(0);
}

main().catch((err) => {
  console.error(`the live check could not run: ${String(err?.message ?? err)}`);
  process.exit(2);
});
