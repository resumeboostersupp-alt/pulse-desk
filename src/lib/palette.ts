/**
 * The command palette's rules (UI/UX round 4, 2026-12-08; owner: "Info is still hard to find"). One search for
 * everything on the site: pages, sections inside pages, markets (and a section of one market's page, "AAPL dark
 * pool"), registered tests, sources and changelog entries, grouped, best first, with pinned and recent items leading
 * when nothing is typed. Plain-word aliases ("dark pool", "cash cattle", "earnings", "insiders") reach the section
 * that carries the figure. Pure functions, tested in node (palette.test.ts). Navigation only: no figure is read here.
 */
import { NAV, familyOf, type Tab } from "./nav.ts";
import { ALL_VIEW, viewEntries } from "./page-views.ts";

export type PaletteKind = "page" | "section" | "market" | "market-section" | "bet" | "test" | "source" | "change";

export type PaletteEntry = {
  kind: PaletteKind;
  /** Unique within the list. */
  key: string;
  title: string;
  /** One line under the title: where it is, or what it is. */
  sub: string;
  /** Extra words that find it but are not shown. */
  words?: string;
  /** The page it opens. */
  tab: Tab;
  /** A heading inside the page to scroll to (its fold is opened). */
  section?: string;
  /** An element id inside the page to scroll to (#test-..., #src-..., #log-...). */
  anchor?: string;
  /** A sub-tab of the page to open (nav2; src/lib/page-views.ts). */
  view?: string;
  /** A market to open (kind "market" and "market-section"). */
  market?: { id: string; symbol: string; name: string; kind: "equity" | "crypto" | "futures" | "fx" };
  /** ux1: words for the bet list's search box (kind "bet"): the list opens with them typed in. */
  betQuery?: string;
  /** A short tag on the right (a verdict, a date, a group). */
  tag?: string;
  /** A floor on its match score, for entries the caller already matched (a market found by its symbol). */
  boost?: number;
};

export const GROUP_ORDER: readonly PaletteKind[] = ["market-section", "market", "page", "section", "bet", "test", "source", "change"];
export const GROUP_LABEL: Record<PaletteKind, string> = {
  "market-section": "On a market's page",
  market: "Markets",
  page: "Pages",
  section: "Sections",
  bet: "Bets",
  test: "Registered tests",
  source: "Sources",
  change: "Changelog",
};
/** How many of each group a typed search shows at most. */
export const GROUP_CAP: Record<PaletteKind, number> = { "market-section": 4, market: 6, page: 6, section: 8, bet: 5, test: 5, source: 4, change: 4 };

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9$ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Plain words for sections whose heading does not carry the word a reader types. Each points at a heading on a page
 * (matched by its start, as the page shows it). Kept short and honest: only where the figure really is.
 */
export const SECTION_ALIASES: ReadonlyArray<{ tab: Tab; section: string; words: string }> = [
  { tab: "equity", section: "Dark-pool volume by stock (FINRA)", words: "dark pool darkpool ats off exchange finra share" },
  { tab: "equity", section: "OTC Transparency weekly summary", words: "dark pool otc finra weekly" },
  { tab: "equity", section: "Upcoming catalysts", words: "earnings reports dates catalysts events" },
  { tab: "live", section: "Catalysts this week", words: "earnings this week calendar" },
  { tab: "live", section: "Today's trading halts", words: "halt halted stopped" },
  { tab: "live", section: "After hours: movers and tonight's earnings", words: "after hours pre market premarket extended" },
  { tab: "screener", section: "Analysts' forecasts and insiders' trades", words: "insiders insider form 4 analysts targets" },
  { tab: "screener", section: "Shares sold short", words: "short interest short volume shorted" },
  { tab: "windows", section: "Has this worked so far?", words: "record buying window results why open" },
  { tab: "windows", section: "Every input and its test", words: "why buying window inputs tested" },
  { tab: "exploder", section: "Can anything tell the risers from the fallers?", words: "explosive direction test downside filter up or down passed" },
  { tab: "exploder", section: "Short squeeze watch", words: "squeeze short" },
  { tab: "cheap", section: "Growing revenue", words: "cheap growth under 10 revenue growth row" },
  { tab: "cheap", section: "Short squeeze watch", words: "squeeze under 10" },
  { tab: "kalshi", section: "The likeliest winners by the price, closing within a month", words: "likeliest winner favourite favorite spread bid ask" },
  { tab: "polymarket", section: "The likeliest winners by the price, closing within a month", words: "likeliest winner favourite favorite spread" },
  { tab: "bets", section: "The same question on both exchanges", words: "gap arbitrage same question compare" },
  { tab: "congress", section: "Politicians' trades", words: "congress house senate bought sold disclosure nvda" },
  { tab: "commodities", section: "Live cattle", words: "cattle cash cattle livestock cash price basis usda" },
  { tab: "commodities", section: "Lean hogs", words: "hogs pork livestock cash price basis usda" },
  { tab: "commodities", section: "Supply-shock watch", words: "supply shock shortage" },
  { tab: "futures", section: "Crop condition and progress (USDA)", words: "crops corn soybeans wheat condition usda" },
  { tab: "econ", section: "Fed and money markets", words: "fed reserves repo fed funds" },
  { tab: "macro", section: "Next Federal Reserve decision", words: "fomc fed meeting rate decision" },
  { tab: "macro", section: "US Treasury yields", words: "yields treasury bonds 10 year" },
  { tab: "options", section: "Unusual options", words: "unusual options flow sweeps" },
  { tab: "options", section: "Market sentiment gauges", words: "fear greed sentiment vix put call" },
  { tab: "record", section: "Collector", words: "collector healthy health runs background" },
  { tab: "report", section: "Is the data current?", words: "health healthy fresh feeds late data current daily check" },
  { tab: "changelog", section: "", words: "what changed today new updates" },
  { tab: "works", section: "Market history: what a century of prices says", words: "what works passed century history" },
];

/**
 * Sections of one market's page, for "AAPL dark pool" or "PCT earnings": the heading (or its start; the page puts the
 * symbol into some headings, which `{sym}` stands for) and the words that find it.
 */
export const MARKET_SECTIONS: ReadonlyArray<{ section: string; title: string; words: string; stocksOnly?: boolean }> = [
  { section: "Upcoming catalysts", title: "Earnings dates and catalysts", words: "earnings next earnings report catalysts events dates calendar", stocksOnly: true },
  { section: "Will it beat earnings next quarter?", title: "Earnings beat outlook", words: "earnings beat estimate quarter", stocksOnly: true },
  { section: "Price target, 12 months", title: "Analysts' price target", words: "price target analysts", stocksOnly: true },
  { section: "On record for {sym}", title: "On this site's lists (buying window, explosive, cheap growth)", words: "lists signals buying window explosive cheap growth halt short interest on record" },
  { section: "{sym}: squeeze setup", title: "Squeeze setup", words: "squeeze short squeeze", stocksOnly: true },
  { section: "What's pushing this stock", title: "What's pushing it (drivers)", words: "drivers why moving pushing" },
  { section: "What the options market expects", title: "Implied move", words: "implied move options expected move" },
  { section: "Option chain", title: "Option chain", words: "option chain strikes calls puts" },
  { section: "Options flow", title: "Options flow", words: "options flow unusual sweeps" },
  { section: "Sentiment", title: "Sentiment", words: "sentiment mood" },
  { section: "Company figures from its filings", title: "Company figures (revenue, earnings, cash)", words: "fundamentals revenue filings sec cash debt", stocksOnly: true },
  { section: "Insider filings (Form 4)", title: "Insiders' trades (Form 4)", words: "insiders insider form 4 executives", stocksOnly: true },
  { section: "Politicians", title: "Politicians' trades", words: "congress politicians house senate bought sold", stocksOnly: true },
  { section: "Attention and news tone", title: "News and attention", words: "news headlines attention tone" },
  { section: "What outside sources say", title: "Dark pool, short volume and outside views", words: "dark pool darkpool short volume finra ats outside sources" },
  { section: "Breakout conditions for", title: "Breakout conditions", words: "breakout conditions" },
];

const wordsOf = (s: string) => norm(s).split(" ").filter(Boolean);

/**
 * The words a market is found by: its symbol, id and name; a currency also by its pair against the dollar as people
 * write it ("EUR/USD", "EURUSD", "EURUSD=X"), which found nothing before (debugall B3).
 */
export function marketWords(m: { id: string; symbol: string; name: string; kind: string }): string {
  const base = `${m.symbol} ${m.id} ${m.name}`;
  if (m.kind !== "fx") return base;
  const code = m.symbol.replace(/(USD)?=X$/i, "").slice(0, 3).toUpperCase();
  return `${base} ${code} USD ${code}USD ${code}USD=X`;
}

/** How well an entry matches the typed words: 0 for none. Title first, then its plain-word aliases, then its line. */
export function scoreEntry(e: Pick<PaletteEntry, "title" | "sub" | "words" | "kind">, query: string): number {
  const q = norm(query);
  if (!q) return 1;
  const title = norm(e.title);
  const extra = norm(e.words ?? "");
  const sub = norm(e.sub);
  const qw = q.split(" ");
  let s = 0;
  // A market whose own name is exactly what was typed ("bitcoin" for "BTC · Bitcoin") leads the funds and other
  // coins that only carry the word: it came after ARKB, BCH, BITB and BITO, in board order (debug2, 2026-12-13).
  const named = e.kind === "market" && e.title.includes(" · ") ? norm(e.title.slice(e.title.indexOf(" · ") + 3)) : "";
  if (title === q) s = 120;
  else if (named && named === q) s = 110;
  else if (title.startsWith(q)) s = 100;
  else if (qw.every((w) => title.split(" ").some((t) => t.startsWith(w)))) s = 80;
  else if (title.includes(q)) s = 60;
  else if (extra && (` ${extra} `.includes(` ${q} `) || qw.every((w) => extra.split(" ").some((t) => t.startsWith(w))))) s = 55;
  else {
    const hay = `${title} ${extra} ${sub}`.split(" ");
    const near = `${title} ${extra}`.split(" ");
    // A section named by a word of its heading or alias plus its page's name ("kalshi spread").
    if ((e.kind === "section" || e.kind === "page" || e.kind === "market-section") && qw.every((w) => hay.some((t) => t.startsWith(w))) && qw.some((w) => w.length > 2 && near.some((t) => t.startsWith(w)))) return 45;
    if (qw.every((w) => hay.some((t) => t.startsWith(w)))) s = 25;
    else if (qw.length > 1 && qw.filter((w) => w.length > 2).length && qw.filter((w) => w.length > 2).every((w) => hay.some((t) => t.startsWith(w)))) s = 15;
  }
  return s;
}

/** Words people type for a page that its name and line do not carry. */
export const PAGE_WORDS: Partial<Record<Tab, string>> = {
  today: "home start summary dashboard what changed since close attention",
  board: "flags rules scoreboard",
  markets: "chart ticker company symbol quote entity",
  equity: "shares quotes tickers dark pool",
  windows: "buy signals entry open why",
  live: "movers gainers losers realtime halts after hours premarket",
  screener: "filter scan search short interest insiders",
  cheap: "penny small caps under 10 cheap growth",
  deals: "small company deals strategic investment partner stake private placement financing house warrants dilution",
  exploder: "explosive big moves volatility squeeze direction",
  options: "calls puts flow unusual chain sentiment",
  funds: "hedge funds 13f institutions institutional holders managers big investors who holds bought sold positions",
  congress: "house senate politicians disclosures",
  crypto: "bitcoin btc ethereum eth coins etf flows",
  cryptodev: "developer github commits",
  futures: "es nq oil gold rates cot positioning",
  catalysts: "earnings results guidance filings filing search sec 10-k 10-q 8-k press release dates",
  commodities: "oil gold silver copper wheat corn cattle hogs livestock cash",
  fx: "forex dollar euro yen",
  kalshi: "bets prediction markets event spread",
  polymarket: "bets prediction markets event",
  bets: "arbitrage compare both exchanges gap",
  econ: "calendar releases cpi jobs gdp fed",
  macro: "rates inflation fed yields",
  events: "headlines news",
  works: "passed tests evidence what works",
  report: "tests verdicts checks health daily check",
  record: "history graded calls results collector",
  model: "method how built scorecard register",
  sources: "data feeds provenance",
  changelog: "updates whats new release notes what changed",
};

/** Every page as an entry (old names searched as aliases). `label` lets the market page carry the open symbol. */
export function pageEntries(label: (id: Tab, plain: string) => string = (_, p) => p, wordsFor: (id: Tab) => string = (id) => PAGE_WORDS[id] ?? ""): PaletteEntry[] {
  return NAV.flatMap((g) =>
    g.items.map((item) => ({
      kind: "page" as const,
      key: `page:${item.id}`,
      title: label(item.id, item.label),
      // tabs1: a part of a merged tab says which tab it is part of, and is found by that tab's name too.
      sub: `${familyOf(item.id) ? `${familyOf(item.id)!.label} › ` : ""}${g.label || "Start"} · ${item.hint}`,
      words: [item.id, ...(item.was ?? []), familyOf(item.id)?.label ?? "", wordsFor(item.id)].filter(Boolean).join(" "),
      tab: item.id,
      tag: item.was?.length ? `was ${item.was[0]}` : undefined,
    })),
  );
}

/** Every heading inside every page, plus the plain-word aliases, as entries. Headings equal to their page's name are skipped. */
export function sectionEntries(sections: Readonly<Record<string, readonly string[]>>): PaletteEntry[] {
  const out: PaletteEntry[] = [];
  const seen = new Set<string>();
  const labels = new Map(NAV.flatMap((g) => g.items.map((i) => [i.id as string, i.label] as const)));
  const aliasFor = (tab: string, heading: string) =>
    SECTION_ALIASES.filter((a) => a.tab === tab && a.section && norm(heading).startsWith(norm(a.section))).map((a) => a.words).join(" ");
  for (const [tab, list] of Object.entries(sections)) {
    const page = labels.get(tab);
    if (!page) continue;
    for (const heading of list) {
      const k = `${tab}|${norm(heading)}`;
      if (seen.has(k) || norm(heading) === norm(page) || !norm(heading)) continue;
      seen.add(k);
      out.push({ kind: "section", key: `section:${k}`, title: heading.replace(/^›\s*/, ""), sub: `Section on ${page}`, words: aliasFor(tab, heading), tab: tab as Tab, section: heading });
    }
  }
  // An alias whose heading the map has not seen (a page not opened yet) still reaches its page.
  for (const a of SECTION_ALIASES) {
    if (!a.section) continue;
    const k = `${a.tab}|${norm(a.section)}`;
    if ([...seen].some((s) => s.startsWith(k))) continue;
    seen.add(k);
    out.push({ kind: "section", key: `section:${k}`, title: a.section, sub: `Section on ${labels.get(a.tab) ?? a.tab}`, words: a.words, tab: a.tab, section: a.section });
  }
  return out;
}

/**
 * Every sub-tab of every page (nav2, 2026-12-08), so "kalshi record" or "squeeze" opens the sub-tab itself. They sit
 * in the Sections group; "Everything" is offered only when the page is named too (its words carry the page's name).
 */
export function subTabEntries(): PaletteEntry[] {
  return viewEntries().map((v) => ({
    kind: "section" as const,
    key: `view:${v.tab}|${v.key}`,
    title: v.key === ALL_VIEW ? `${v.page}: everything on one page` : v.label,
    sub: `Sub-tab of ${v.page}${v.hint && v.key !== ALL_VIEW ? ` · ${v.hint}` : ""}`,
    words: v.key === ALL_VIEW ? v.words : `${v.words} ${v.hint}`,
    tab: v.tab,
    view: v.key,
    tag: "sub-tab",
  }));
}

/**
 * A typed search that names a market and a part of its page ("AAPL dark pool", "earnings PCT", "nvda congress"):
 * the symbol-like word and the rest. Null when there are fewer than two words or no word could be a symbol.
 */
export function splitSymbolQuery(query: string, isSymbol: (word: string) => boolean): { symbol: string; rest: string } | null {
  const raw = query.trim().split(/\s+/).filter(Boolean);
  if (raw.length < 2) return null;
  for (const i of [0, raw.length - 1]) {
    const w = raw[i].replace(/[’']s$/i, "").replace(/[^A-Za-z0-9.^=-]/g, "");
    if (w && isSymbol(w.toUpperCase())) return { symbol: w.toUpperCase(), rest: raw.filter((_, j) => j !== i).join(" ") };
  }
  return null;
}

/** The parts of one market's page that match `rest`, best first (none for a fund or coin where the part is stocks-only). */
export function marketSectionEntries(market: NonNullable<PaletteEntry["market"]>, rest: string, fund = false): PaletteEntry[] {
  const sym = market.symbol.toUpperCase();
  return MARKET_SECTIONS.filter((m) => !(m.stocksOnly && (market.kind !== "equity" || fund)))
    .map((m) => {
      const e: PaletteEntry = {
        kind: "market-section",
        key: `msec:${market.id}|${m.section}`,
        title: `${sym}: ${m.title}`,
        sub: `On the ${sym} page${market.name && market.name !== sym ? ` · ${market.name}` : ""}`,
        words: `${m.title} ${m.words}`,
        tab: "markets",
        section: m.section.replace("{sym}", sym),
        market,
      };
      return { e, s: scoreEntry({ ...e, title: m.title }, rest) };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.e);
}

export type PaletteGroup = { kind: PaletteKind | "pinned" | "recent"; label: string; items: PaletteEntry[] };

/**
 * The palette's list. With nothing typed: pinned, then recent, then every page in menu order. With words typed: each
 * kind's best matches (pinned and recent win ties), groups ordered by GROUP_ORDER, but a group whose best match is
 * far better than the page matches moves ahead (a section called exactly what was typed beats a loose page match).
 */
export function rankPalette(entries: readonly PaletteEntry[], query: string, opts: { pinned?: readonly string[]; recent?: readonly string[] } = {}): PaletteGroup[] {
  const pinned = opts.pinned ?? [];
  const recent = opts.recent ?? [];
  const byKey = new Map(entries.map((e) => [e.key, e]));
  if (!norm(query)) {
    const pins = pinned.map((k) => byKey.get(k)).filter((e): e is PaletteEntry => !!e);
    const recents = recent.filter((k) => !pinned.includes(k)).map((k) => byKey.get(k)).filter((e): e is PaletteEntry => !!e).slice(0, 6);
    const used = new Set([...pins, ...recents].map((e) => e.key));
    const pages = entries.filter((e) => e.kind === "page" && !used.has(e.key));
    const out: PaletteGroup[] = [];
    if (pins.length) out.push({ kind: "pinned", label: "Pinned", items: pins });
    if (recents.length) out.push({ kind: "recent", label: "Recent", items: recents });
    if (pages.length) out.push({ kind: "page", label: "Pages", items: pages });
    return out;
  }
  const bonus = (k: string) => (pinned.includes(k) ? 2 : recent.includes(k) ? 1 : 0);
  const scored = entries.map((e, order) => ({ e, order, s: Math.max(scoreEntry(e, query), e.boost ?? 0) })).filter((x) => x.s > 0);
  const groups: Array<PaletteGroup & { best: number; rank: number }> = [];
  for (const kind of GROUP_ORDER) {
    const rows = scored.filter((x) => x.e.kind === kind).sort((a, b) => b.s - a.s || bonus(b.e.key) - bonus(a.e.key) || a.order - b.order);
    if (!rows.length) continue;
    groups.push({ kind, label: GROUP_LABEL[kind], items: rows.slice(0, GROUP_CAP[kind]).map((x) => x.e), best: rows[0].s, rank: GROUP_ORDER.indexOf(kind) });
  }
  // Markets matched by symbol stay first; otherwise a group leads only when its best match is clearly the better one.
  // A name typed exactly (120 and up: "nfl" for the NFL page) leads a group that has no exact match (NFLX only starts
  // with it): "nfl" + Enter opened Netflix (tabs3, 2026-12-14).
  const EXACT = 120;
  groups.sort((a, b) => ((a.best >= EXACT) !== (b.best >= EXACT) ? b.best - a.best : Math.abs(a.best - b.best) >= 30 ? b.best - a.best : a.rank - b.rank));
  return groups.map(({ kind, label, items }) => ({ kind, label, items }));
}

/** The palette's list as one flat run, for arrow keys. */
export const flatten = (groups: readonly PaletteGroup[]): PaletteEntry[] => groups.flatMap((g) => g.items);

/** The newest first, no repeats, at most `max` (pages and markets share the list). */
export function pushRecentKey(recent: readonly string[], key: string, max = 8): string[] {
  return [key, ...recent.filter((x) => x !== key)].slice(0, max);
}

/** A stable element id for a source row on the Sources page. */
export const sourceAnchor = (name: string) => `src-${norm(name).replace(/ /g, "-").slice(0, 60)}`;
/** A stable element id for a changelog entry. */
export const changeAnchor = (date: string, title: string) => `log-${date}-${norm(title).replace(/ /g, "-").slice(0, 40)}`;
/** A stable element id for a registered test on the Model page's list. */
export const testAnchor = (id: string) => `test-${id.replace(/[^A-Za-z0-9_-]+/g, "-")}`;

/** The id part a section heading gets on its page (#sec-<this>): lower case, words joined by "-", at most 48 characters. */
export const sectionSlug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);

/** One stored question from the site's own bet search (bets.server searchQuestions), as a search hit. */
export type BetHit = { venue: string; key: string; title: string; category: string; top: ReadonlyArray<{ outcome: string; price: number | null }>; verdict?: { call?: string; outcome?: string | null } | null };

/**
 * ux1: a bet hit opens the bet list searched for the question's own words. The site's search already matched it, so it
 * carries a floor score that keeps it under exact page and market matches. The price is the crowd's chance, not advice.
 */
export function betEntry(b: BetHit, i = 0): PaletteEntry {
  const lead = b.top[0];
  const chance = lead && lead.price != null ? `${lead.outcome ? `${lead.outcome} ` : ""}${Math.round(lead.price * 100)}%` : "no price stored";
  const venue = b.venue === "kalshi" ? "Kalshi" : b.venue === "polymarket" ? "Polymarket" : b.venue;
  return {
    kind: "bet",
    key: `bet:${b.venue}:${b.key}`,
    title: b.title,
    sub: `${venue} · ${b.category || "bet"} · ${chance}`,
    words: `${b.category} ${b.top.map((t) => t.outcome).join(" ")}`,
    tab: "bets",
    view: "questions",
    betQuery: b.title.slice(0, 80),
    tag: b.verdict?.call ? `${b.verdict.call}${b.verdict.call !== "NO BET" && b.verdict.outcome ? ` · ${b.verdict.outcome}` : ""}`.slice(0, 28) : undefined,
    boost: Math.max(30, 70 - i * 5),
  };
}
