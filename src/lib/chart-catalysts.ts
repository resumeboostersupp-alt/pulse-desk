// The "Catalysts" filter on every single-asset chart (owner 2026-12-09: "add a catalysts filter to each stock and
// asset chart"). This file is the pure half: the chip groups per asset type, the event shape every source writes, the
// selection kept per browser and in the address, the day's move and the next-5-session move read from the bars the
// chart already holds, stacking, sorting and the CSV. The server half (chart-catalysts.server.ts) reads events from
// what is ALREADY stored; a page view makes no outside request.
//
// Honesty: a marker says what happened when. It is context, not a signal, and nothing here states a typical move for
// an event type: that waits for the catalysts3 study, whose events slot in as one more source (EventSource in the
// server file) writing this same ChartEvent shape.

import { CONFIDENCE_WORD, type Catalyst, type CatalystKind } from "./catalysts.ts";
import type { CoinCatalyst, CoinCatalystKind } from "./coin-catalysts.ts";

export type CatalystAsset = "equity" | "crypto" | "fx" | "futures" | "bet";

export type CatalystGroup =
  // stocks and funds
  | "earnings" | "filings" | "shares" | "dividends" | "insiders" | "fda" | "contracts" | "halts" | "news" | "bigmove" | "short" | "index" | "macro" | "signals"
  // coins
  | "network" | "expiries" | "listings" | "unlocks" | "funding" | "liquidations" | "etf"
  // futures, commodities, currencies
  | "inventory" | "opec" | "banks" | "cot" | "chokepoints" | "supply"
  // bets
  | "betnews" | "othervenue" | "releases";

/** A group's colour: one of the theme's tokens (src/styles.css), never a literal. */
export type CatalystTone = "primary" | "info" | "warn" | "muted" | "fg" | "up" | "down";
export const TONE_VAR: Record<CatalystTone, string> = {
  primary: "var(--color-primary)",
  info: "var(--color-info)",
  warn: "var(--color-warn)",
  muted: "var(--color-muted)",
  fg: "var(--color-fg)",
  up: "var(--color-up)",
  down: "var(--color-down)",
};

export type GroupSpec = { label: string; /** One or two letters drawn on the flag, so a group never rests on colour alone. */ glyph: string; tone: CatalystTone; hint: string };

export const GROUPS: Record<CatalystGroup, GroupSpec> = {
  earnings: { label: "Earnings", glyph: "E", tone: "primary", hint: "Past reports (with the surprise sign where stored) and the next date" },
  filings: { label: "Filings", glyph: "F", tone: "info", hint: "8-K by item, 10-Q and 10-K days, from the filings the site's SEC reader kept" },
  shares: { label: "Share sales and splits", glyph: "S", tone: "warn", hint: "Offering filings, splits and reverse splits, lock-up ends" },
  dividends: { label: "Dividends", glyph: "D", tone: "muted", hint: "Ex-dividend days from the price series already loaded" },
  insiders: { label: "Insider and congress trades", glyph: "I", tone: "info", hint: "Form 4 filing days and disclosed politician trades" },
  fda: { label: "FDA and trials", glyph: "Rx", tone: "warn", hint: "FDA advisory meetings and stored FDA headlines" },
  contracts: { label: "Contracts", glyph: "C", tone: "primary", hint: "Government awards and stored contract headlines" },
  halts: { label: "Halts", glyph: "H", tone: "warn", hint: "Trading halts from the exchange feed" },
  news: { label: "News spikes", glyph: "N", tone: "fg", hint: "Days the stored coverage count spiked, and stored headlines tagged with an event kind" },
  bigmove: { label: "Big-move days", glyph: "!", tone: "muted", hint: "Days this asset moved at least twice its own usual daily swing" },
  short: { label: "Short interest reports", glyph: "SI", tone: "muted", hint: "FINRA settlement dates with the stored figure" },
  index: { label: "Index and analyst", glyph: "X", tone: "muted", hint: "Index rebalance days by rule, listing changes and stored rating headlines" },
  macro: { label: "Macro", glyph: "M", tone: "muted", hint: "Fed decisions, CPI and jobs reports" },
  signals: { label: "Site lists", glyph: "L", tone: "primary", hint: "Days the site's lists named this stock (Picks, Swing setups, the exploder score, the Explosive board) and stored deal filings, each with its tested status" },
  network: { label: "Network upgrades", glyph: "U", tone: "primary", hint: "Upgrades, hard forks and the halving from the coin catalyst table" },
  expiries: { label: "Expiries", glyph: "X", tone: "muted", hint: "Deribit and CME expiry days by rule" },
  listings: { label: "Listings and delistings", glyph: "L", tone: "info", hint: "Exchange listings and delistings" },
  unlocks: { label: "Token unlocks", glyph: "T", tone: "warn", hint: "Scheduled token unlocks" },
  funding: { label: "Funding extremes", glyph: "F", tone: "info", hint: "Days the stored perpetual funding rate stood far from its own recent range" },
  liquidations: { label: "Liquidation spikes", glyph: "Q", tone: "warn", hint: "Forced-close spikes" },
  etf: { label: "ETF flow days", glyph: "$", tone: "primary", hint: "The largest stored US spot ETF net-flow days" },
  inventory: { label: "Inventory reports", glyph: "R", tone: "primary", hint: "EIA oil and gas reports and the USDA crop report" },
  opec: { label: "OPEC meetings", glyph: "O", tone: "warn", hint: "OPEC and OPEC+ meetings" },
  banks: { label: "Central-bank decisions", glyph: "B", tone: "info", hint: "Rate decisions of the central banks behind this market" },
  cot: { label: "COT extremes", glyph: "P", tone: "muted", hint: "Weeks the stored trader-positioning figure stood at an extreme of its own history" },
  chokepoints: { label: "Chokepoint disruptions", glyph: "K", tone: "warn", hint: "Shipping chokepoint disruptions" },
  supply: { label: "Supply headlines", glyph: "N", tone: "fg", hint: "Stored supply-shock headlines for this commodity" },
  betnews: { label: "Matched news", glyph: "N", tone: "fg", hint: "Articles the bet-media matcher tied to this event" },
  othervenue: { label: "Other exchange", glyph: "V", tone: "info", hint: "The same question's moves on the other exchange" },
  releases: { label: "Settlement-relevant releases", glyph: "R", tone: "primary", hint: "Scheduled releases this question may settle on" },
};

const STOCK_GROUPS: CatalystGroup[] = ["earnings", "filings", "shares", "dividends", "insiders", "fda", "contracts", "halts", "news", "bigmove", "short", "index", "macro", "signals"];
const COIN_GROUPS: CatalystGroup[] = ["network", "expiries", "listings", "unlocks", "funding", "liquidations", "etf", "news", "bigmove", "macro"];
const FUTURES_GROUPS: CatalystGroup[] = ["inventory", "opec", "banks", "cot", "chokepoints", "supply", "bigmove", "macro"];
const FX_GROUPS: CatalystGroup[] = ["banks", "cot", "bigmove", "macro"];
// A bet's price is a chance out of 100: its moves are differences in points, and "twice its usual swing" is not drawn.
const BET_GROUPS: CatalystGroup[] = ["betnews", "othervenue", "releases", "macro"];

/** The chips an asset type shows, in order. */
export function groupsFor(kind: CatalystAsset): CatalystGroup[] {
  return kind === "equity" ? STOCK_GROUPS : kind === "crypto" ? COIN_GROUPS : kind === "futures" ? FUTURES_GROUPS : kind === "fx" ? FX_GROUPS : BET_GROUPS;
}

/** What a fresh visitor sees switched on: the dates the chart drew before this filter existed, so the default view is unchanged. */
export function defaultGroups(kind: CatalystAsset): CatalystGroup[] {
  return kind === "equity" ? ["earnings", "shares", "dividends", "news", "macro", "signals"] : kind === "crypto" ? ["network", "expiries", "macro"] : kind === "bet" ? ["betnews", "releases"] : ["inventory", "banks", "macro"].filter((g): g is CatalystGroup => groupsFor(kind).includes(g as CatalystGroup));
}

export type ChartEvent = {
  /** Stable across reads: `${type}:${date}:${what}`; the same event from two sources shares one id. */
  id: string;
  group: CatalystGroup;
  /** The fine type inside the group ("8-K 2.02", "earnings", "form-4"), free text so a later source can add its own. */
  type: string;
  /** The day, YYYY-MM-DD (New York for US markets, UTC for coins). */
  date: string;
  /** "after the close", "8:30 AM ET", "14:05 UTC" or null when not stored. */
  time?: string | null;
  /** True when the news came after that day's close, so the first session that could react is the next one. */
  afterClose?: boolean;
  title: string;
  detail?: string | null;
  source: string;
  url?: string | null;
  /** The asset's own event (coloured flag) or a market-wide one (grey line). */
  own: boolean;
  /** +1 / -1 where the stored record carries a direction (an earnings beat or miss, a buy or a sale); else null. */
  sign?: 1 | -1 | 0 | null;
  /**
   * Reserved for the catalysts3 study: the registered test id whose typical-move figures cover this event type.
   * Nothing reads it until that study exists; no typical move is shown from anything else.
   */
  studyId?: string | null;
};

export type GroupStatus = {
  group: CatalystGroup;
  /** Events stored for this asset across the whole read (not just the window on screen). */
  count: number;
  /** Why the chip is disabled, in plain words; null when it has events. */
  reason: string | null;
  /** What the stored record covers when the chip is live ("the newest 12 Form 4 filings"), so a sparse layer is not read as a quiet history. */
  covers: string | null;
};

export type ChartCatalystsLoad = {
  symbol: string;
  kind: CatalystAsset;
  from: string;
  to: string;
  /** New York day of the read. */
  day: string;
  /** When the stores were read (ISO). */
  asOf: string;
  events: ChartEvent[];
  groups: GroupStatus[];
  /** Outside requests refused while reading (always 0: the read runs with outside requests switched off). */
  outsideRefused: number;
  unavailable: string | null;
};

// ------------------------------------------------------------------ selection (per browser and in the address)

export const CATALYST_PARAM = "cat";
export const CATALYST_ONLY_PARAM = "catonly";
export const catalystStoreKey = (kind: CatalystAsset) => `pulse-desk-chart-catalysts:${kind}`;

/** "all", "none" or a comma list of group ids, back into the groups this asset type has. Unknown ids are dropped; null/blank = no stored choice. */
export function parseSelection(text: string | null | undefined, kind: CatalystAsset): CatalystGroup[] | null {
  if (text == null) return null;
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const all = groupsFor(kind);
  if (t === "all") return [...all];
  if (t === "none") return [];
  const want = new Set(t.split(",").map((s) => s.trim()));
  const got = all.filter((g) => want.has(g));
  return got.length ? got : null;
}

/** The shortest text for a selection: "all", "none" or the ids in chip order. */
export function selectionText(selected: Iterable<CatalystGroup>, kind: CatalystAsset): string {
  const all = groupsFor(kind);
  const on = new Set(selected);
  const got = all.filter((g) => on.has(g));
  return got.length === all.length ? "all" : got.length === 0 ? "none" : got.join(",");
}

/** The address wins over the browser's stored choice, which wins over the default. */
export function initialSelection(urlText: string | null, storedText: string | null, kind: CatalystAsset): CatalystGroup[] {
  return parseSelection(urlText, kind) ?? parseSelection(storedText, kind) ?? defaultGroups(kind);
}

// ------------------------------------------------------------------ days and bars

export type CatalystBar = { t: number; c: number };
const DAY_MS = 86_400_000;
export const dayOfT = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const noonOf = (date: string): number => Date.parse(`${date}T12:00:00Z`);

/** Index of the first bar on or after a day; -1 when the day is past the last bar. Bars are in time order. */
export function barOnOrAfter(bars: readonly CatalystBar[], date: string): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dayOfT(bars[mid].t) < date) lo = mid + 1;
    else hi = mid;
  }
  return lo < bars.length ? lo : -1;
}

export type EventRow = ChartEvent & {
  /** Where the flag sits on the time axis: the bar of its day when there is one, else the day's noon UTC. */
  t: number;
  future: boolean;
  /** The session the moves are measured on (YYYY-MM-DD): the event's day, or the next session for after-close news and non-trading days. Null for future events. */
  session: string | null;
  /** Close of that session against the close before it (a fraction). Null when either close is missing. */
  dayMove: number | null;
  /** Close five sessions after that session against that session's close. Null until five later sessions exist. */
  next5: number | null;
};

const ratio = (a: number | undefined, b: number | undefined): number | null => (typeof a === "number" && typeof b === "number" && Number.isFinite(a) && Number.isFinite(b) && b > 0 && a > 0 ? a / b - 1 : null);
const diff = (a: number | undefined, b: number | undefined): number | null => (typeof a === "number" && typeof b === "number" && Number.isFinite(a) && Number.isFinite(b) ? a - b : null);
/** How a move is measured: "ratio" is a price's percent change; "points" is a chance's change (0.62 to 0.66 is +0.04, four points). */
export type MoveUnit = "ratio" | "points";

/**
 * Each event with its place on the axis and the two moves, from the daily bars the chart already holds. The reaction
 * session is the event's own day; for news stamped after the close, or a day with no bar (a weekend filing), it is the
 * next session. An event after the last bar is "future": it has a place and no moves.
 */
export function withMoves(events: readonly ChartEvent[], bars: readonly CatalystBar[], unit: MoveUnit = "ratio"): EventRow[] {
  const move = unit === "points" ? diff : ratio;
  const lastDay = bars.length ? dayOfT(bars[bars.length - 1].t) : null;
  return events.map((e) => {
    if (!lastDay || e.date > lastDay) return { ...e, t: noonOf(e.date), future: true, session: null, dayMove: null, next5: null };
    let i = barOnOrAfter(bars, e.date);
    const onDay = i >= 0 && dayOfT(bars[i].t) === e.date;
    const t = onDay ? bars[i].t : noonOf(e.date);
    if (onDay && e.afterClose) i = i + 1 < bars.length ? i + 1 : -1;
    if (i < 0) return { ...e, t, future: false, session: null, dayMove: null, next5: null };
    return { ...e, t, future: false, session: dayOfT(bars[i].t), dayMove: i > 0 ? move(bars[i].c, bars[i - 1].c) : null, next5: i + 5 < bars.length ? move(bars[i + 5].c, bars[i].c) : null };
  });
}

// ------------------------------------------------------------------ big-move days (from the bars; no store)

export const BIG_MOVE_MULT = 2;
export const BIG_MOVE_LOOKBACK = 60;
export const BIG_MOVE_MIN = 20;

/**
 * Days the close moved at least BIG_MOVE_MULT times the asset's usual daily swing. "Usual" is the root-mean-square of
 * the prior 60 daily moves (at least 20), measured before the day itself so the day cannot widen its own yardstick.
 * A description of the past; no claim about what follows.
 */
export function bigMoveDays(bars: readonly CatalystBar[], symbol: string): ChartEvent[] {
  const out: ChartEvent[] = [];
  const r: Array<number | null> = bars.map((b, i) => (i > 0 ? ratio(b.c, bars[i - 1].c) : null));
  let sumSq = 0;
  let n = 0;
  const win: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const x = r[i];
    if (x != null && n >= BIG_MOVE_MIN) {
      const usual = Math.sqrt(sumSq / n);
      if (usual > 0 && Math.abs(x) >= BIG_MOVE_MULT * usual) {
        const date = dayOfT(bars[i].t);
        out.push({
          id: `bigmove:${date}`,
          group: "bigmove",
          type: "big-move",
          date,
          title: `${symbol} closed ${x >= 0 ? "up" : "down"} ${(Math.abs(x) * 100).toFixed(1)}%, ${(Math.abs(x) / usual).toFixed(1)} times its usual daily swing`,
          detail: `Usual daily swing then: ${(usual * 100).toFixed(1)}% (root-mean-square of the prior ${n} daily moves).`,
          source: "Computed from the daily closes on this chart",
          url: null,
          own: true,
          sign: x >= 0 ? 1 : -1,
        });
      }
    }
    if (x != null) {
      win.push(x);
      sumSq += x * x;
      n++;
      if (win.length > BIG_MOVE_LOOKBACK) {
        const old = win.shift() as number;
        sumSq -= old * old;
        n--;
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ merge, filter, stack, sort, CSV

/** Several sources' events as one list: one row per id (the first source to name it wins), in date order. */
export function mergeEvents(...lists: ReadonlyArray<readonly ChartEvent[]>): ChartEvent[] {
  const seen = new Map<string, ChartEvent>();
  for (const list of lists) for (const e of list) if (!seen.has(e.id)) seen.set(e.id, e);
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date) || a.group.localeCompare(b.group) || a.id.localeCompare(b.id));
}

/** The rows of the switched-on groups inside the window [fromT, toT] (both inclusive, on the row's axis place). */
export function visibleRows(rows: readonly EventRow[], selected: ReadonlySet<CatalystGroup>, fromT: number, toT: number): EventRow[] {
  return rows.filter((r) => selected.has(r.group) && r.t >= fromT && r.t <= toT);
}

export type EventStack = { t: number; x: number; rows: EventRow[]; future: boolean };

/**
 * Flags that would overlap are drawn as one stack ("3 events"): rows on the same day always share a stack, and so do
 * neighbours closer than `minGap` pixels to the stack's first flag (a flag is 14 wide). A stack is "future" only when
 * every row in it is. `xOf` is the chart's own time scale.
 */
export function stackRows(rows: readonly EventRow[], xOf: (t: number) => number, minGap = 16): EventStack[] {
  const out: EventStack[] = [];
  for (const r of [...rows].sort((a, b) => a.t - b.t)) {
    const x = xOf(r.t);
    if (!Number.isFinite(x)) continue;
    const cur = out[out.length - 1];
    if (cur && (cur.t === r.t || x - cur.x < minGap)) {
      cur.rows.push(r);
      cur.future = cur.future && r.future;
    } else out.push({ t: r.t, x, rows: [r], future: r.future });
  }
  return out;
}

/** The stack's flag colour: its own events' group when they agree, else the neutral ink. Market-wide-only stacks are grey. */
export function stackTone(stack: Pick<EventStack, "rows">): CatalystTone {
  const own = stack.rows.filter((r) => r.own);
  if (!own.length) return "muted";
  const first = own[0];
  if (first.group === "bigmove" && own.every((r) => r.group === "bigmove" && r.sign === first.sign)) return first.sign === 1 ? "up" : "down";
  return own.every((r) => r.group === first.group) ? GROUPS[first.group].tone : "fg";
}

/** The days (YYYY-MM-DD) that carry a switched-on, past event: the price line stays bright there when "only catalyst days" is on. */
export function catalystSessions(rows: readonly EventRow[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) if (!r.future) out.add(r.session ?? r.date);
  return out;
}

export type SortKey = "date" | "dayMove" | "next5";

/** Table order. Rows without the sorted figure go last whichever way the column runs. */
export function sortRows(rows: readonly EventRow[], key: SortKey, dir: "asc" | "desc"): EventRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "date") return sign * a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
    const x = a[key];
    const y = b[key];
    if (x == null && y == null) return b.date.localeCompare(a.date);
    if (x == null) return 1;
    if (y == null) return -1;
    return sign * (x - y) || b.date.localeCompare(a.date);
  });
}

export const CSV_HEADER = ["date", "time", "group", "type", "what happened", "own or market-wide", "source", "link", "reaction session", "move that session %", "next 5 sessions %"] as const;
/** The same columns for a bet, whose moves are points of chance. */
export const CSV_HEADER_POINTS = [...CSV_HEADER.slice(0, 9), "move that session (points)", "next 5 sessions (points)"] as const;
const pct2 = (x: number | null) => (x == null ? "" : (x * 100).toFixed(2));

/** The table's rows for the CSV button, in the order shown. A fraction is written times 100: a percent, or points of chance. */
export function csvRows(rows: readonly EventRow[]): Array<Array<string>> {
  return rows.map((r) => [r.date, r.time ?? "", GROUPS[r.group].label, r.type, r.detail ? `${r.title}. ${r.detail}` : r.title, r.own ? "own" : "market-wide", r.source, r.url ?? "", r.session ?? "", pct2(r.dayMove), pct2(r.next5)]);
}

/** "+3.1%" / "−0.4%" / "–"; for a bet "+4.0 pts". */
export function moveText(x: number | null | undefined, unit: MoveUnit = "ratio"): string {
  if (x == null || !Number.isFinite(x)) return "–";
  const v = Math.abs(x) * 100;
  const shown = v.toFixed(v >= 100 ? 0 : 1);
  // data-audit C1: a move that rounds to zero is written unsigned ("0.0%", not "−0.0%").
  const sign = Number(shown) === 0 ? "" : x < 0 ? "−" : "+";
  return `${sign}${shown}${unit === "points" ? " pts" : "%"}`;
}

/** The colour word for a move as moveText writes it: "flat" when it rounds to zero, so a "0.0%" is never painted as a fall. */
export function moveTone(x: number | null | undefined): "up" | "down" | "flat" | "none" {
  if (x == null || !Number.isFinite(x)) return "none";
  const v = Math.abs(x) * 100;
  if (Number(v.toFixed(v >= 100 ? 0 : 1)) === 0) return "flat";
  return x < 0 ? "down" : "up";
}

/** The chip states for an asset: every group in order, with the loader's count and reason, plus the client-side groups' own counts. */
export function chipStates(kind: CatalystAsset, loaded: readonly GroupStatus[] | null, events: readonly ChartEvent[], loading: boolean, unavailable: string | null): GroupStatus[] {
  const counts = new Map<CatalystGroup, number>();
  for (const e of events) counts.set(e.group, (counts.get(e.group) ?? 0) + 1);
  return groupsFor(kind).map((group) => {
    const from = loaded?.find((g) => g.group === group) ?? null;
    const count = counts.get(group) ?? 0;
    if (count > 0) return { group, count, reason: null, covers: from?.covers ?? null };
    const reason = from?.reason ?? (loading ? "Reading the stored events…" : unavailable ? `The stored events could not be read (${unavailable}).` : NO_DATA_REASON[group] ?? "Nothing stored for this asset.");
    return { group, count: 0, reason, covers: null };
  });
}

/** The reason a chip is disabled when the loader had nothing more specific to say (also the wording for types the site has no store for). */
export const NO_DATA_REASON: Partial<Record<CatalystGroup, string>> = {
  bigmove: "No day in the loaded history moved twice the usual swing (or under 21 sessions are loaded).",
  dividends: "The loaded price series lists no dividend.",
  listings: "No exchange listing or delisting history is stored for coins (no free dated source is read).",
  unlocks: "Token unlocks are paid data only; no free unlock calendar is read.",
  liquidations: "Only the last few minutes of forced closes are kept (drawn on the newest bar); no daily history is stored.",
  opec: "No OPEC meeting calendar is stored (no source is read for one).",
  chokepoints: "Only daily transit counts for the last few weeks are stored; no dated disruption events.",
  othervenue: "The other exchange's price history for this question is not stored day by day.",
};

// ------------------------------------------------------------------ the site's catalyst lists as chart events

/** Which chip each catalyst-calendar kind sits under on a stock chart (the other kinds stay on the catalysts card). */
export const STOCK_KIND_GROUP: Partial<Record<CatalystKind, CatalystGroup>> = {
  earnings: "earnings", "ex-dividend": "dividends", split: "shares", lockup: "shares", "fda-adcomm": "fda",
  "index-rebalance": "index", "index-reconstitution": "index", fomc: "macro", cpi: "macro", jobs: "macro",
};
export const COIN_KIND_GROUP: Partial<Record<CoinCatalystKind, CatalystGroup>> = { "network-upgrade": "network", "testnet-upgrade": "network", halving: "network", "deribit-quarterly": "expiries", "deribit-monthly": "expiries", "cme-expiry": "expiries", fomc: "macro", cpi: "macro", jobs: "macro" };

/** A catalyst-list row as a chart event. The id is `${kind}:${date}`, so the same date from the page's list and from the stored read is one flag. */
export function eventOfCatalyst(c: Catalyst, group: CatalystGroup): ChartEvent {
  return {
    id: `${c.kind}:${c.date}`,
    group,
    type: c.kind,
    date: c.date,
    time: c.time,
    afterClose: c.time === "after the close",
    title: c.title,
    detail: [c.scope === "company" ? CONFIDENCE_WORD[c.confidence] : c.scope === "sector" ? "sector-wide" : "market-wide", c.detail].filter(Boolean).join(" · "),
    source: c.source || "The site's catalyst calendar",
    url: c.url,
    own: c.scope === "company",
    sign: null,
  };
}

/** A coin catalyst-list row as a chart event; the network's own events are coloured, expiries and macro days grey. */
export function eventOfCoinCatalyst(c: CoinCatalyst, group: CatalystGroup): ChartEvent {
  return { id: `${c.kind}:${c.date}`, group, type: c.kind, date: c.date, time: c.time, title: c.title, detail: [c.scope === "market-wide" ? "market-wide" : CONFIDENCE_WORD[c.confidence], c.detail].filter(Boolean).join(" · "), source: c.source, url: c.url, own: c.scope === "network", sign: null };
}

/** The flags after the last bar that the chart draws: inside the next `days` days from `today`. */
export function aheadRows(rows: readonly EventRow[], today: string | null, days: number): EventRow[] {
  if (!today) return [];
  const end = noonOf(today) + days * 86_400_000;
  return rows.filter((r) => r.future && r.t <= end);
}

/** An intraday chart's place for a daily event: the first bar of its day in the chart's time zone; rows whose day is not on the chart are dropped. */
export function placeIntraday(rows: readonly EventRow[], bars: ReadonlyArray<{ t: number }>, tz: string): EventRow[] {
  const first = new Map<string, number>();
  for (const b of bars) {
    const day = new Date(b.t).toLocaleDateString("en-CA", { timeZone: tz });
    if (!first.has(day)) first.set(day, b.t);
  }
  return rows.flatMap((r) => (first.has(r.date) ? [{ ...r, t: first.get(r.date) as number, future: false }] : []));
}
