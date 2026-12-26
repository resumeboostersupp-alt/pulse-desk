// Politicians' trades, round 4: "what recent trades point to". One score per stock from the House disclosures made
// public in the last 90 days, the words and chips a page shows for it, and the same reading per member. Pure: no
// request, no database, no locale. THE LAW block in congress-trades.ts applies to everything shown from here.
//
// THE RULE (version 1) is written out in research/congress4-design.md and was fixed there, and in register entries
// 2026-12-12-congress-lean-history and 2026-12-12-congress-lean-forward, BEFORE any outcome of it was computed. The
// history script imports leanScores from this file, so the page and the test rank the same way. A changed weight,
// window or threshold is a new version and a new register entry, never an edit of this one.
//
// WHAT IT IS NOT. It is a ranked reading of the public record ("members are buying"), carried with the badge its own
// test gives it. Every simpler version (copying buys, 3+ members, fast disclosures, sales, members' own choices) was
// tested on 2022-2026 and found no edge, so the wording is never "buy": no order, no size, no advice.
import { fmtDay } from "./congress-who.ts";

export const LEAN_VERSION = 1;
export const LEAN_HISTORY_ID = "2026-12-12-congress-lean-history";
export const LEAN_FORWARD_ID = "2026-12-12-congress-lean-forward";

/** Disclosures older than this many days before the as-of day count for nothing. */
export const LEAN_WINDOW = 90;
/** Disclosures this recent count in full; older ones in the window count half. */
export const LEAN_RECENT = 30;
/** A score at or past this (either sign) is "net buying" / "net selling"; under it the reading is "light" or "mixed". */
export const LEAN_BAR = 1;
/** Distinct members on one side in the last LEAN_RECENT days that add the group bonus. */
export const LEAN_GROUP = 3;
/** The midpoint used when a row's amount could not be read: the lowest band's ($1,001 - $15,000). */
export const LEAN_FLOOR_MID = 8000;

/** The fields of a stored trade the score reads (the page's TradeView carries them all). */
export type LeanTrade = {
  /** A stable key per member: the Bioguide id, else "name|district". */
  member: string;
  name: string;
  party: string;
  ticker: string;
  tx: string;
  disclosed: string;
  lagDays: number | null;
  amountLo: number | null;
  amountHi: number | null;
  /** congress-who.ts: "own" | "spouse" | "joint" | "child" | "managed". */
  who: string;
  overlap: boolean;
  asset?: string;
  sector?: string | null;
  pxDisclosed?: number | null;
  pxDisclosedDay?: string | null;
  spyDisclosed?: number | null;
};

/** By the score alone: at or past the bar "net", under it "light", exactly zero "mixed". */
export type Lean = "net buying" | "net selling" | "light buying" | "light selling" | "mixed";

export type LeanChip = { key: string; label: string; title: string };

export type StockLean = {
  ticker: string;
  asset: string;
  sector: string | null;
  /** Buyers' weights minus sellers' weights, plus or minus the group bonus. Rounded to 2 places. */
  score: number;
  lean: Lean;
  /** Distinct members over the 90 days, each counted once, by the side of their net dollars (band midpoints): the members the score counts. */
  buyers: number;
  sellers: number;
  /** The same count over rows made public in the last 30 days only. */
  buyers30: number;
  sellers30: number;
  buyerNames: string[];
  sellerNames: string[];
  /** The amount ranges of the 90 days' buys and sales added up, low ends and high ends. */
  buyLo: number;
  buyHi: number;
  sellLo: number;
  sellHi: number;
  /** Buy midpoints added up over the 90 days (the "minimum dollars" filter reads it). */
  buyMid: number;
  sellMid: number;
  /** The first and the newest disclosure counted (in the 90 days). */
  first: string;
  newest: string;
  /** The stock's and SPY's stored close after the first counted disclosure (null when not stored yet). */
  pxFirst: number | null;
  pxFirstDay: string | null;
  spyFirst: number | null;
  /** How many members of the leaning side: disclosed within 10 days, chose the trade themselves, sit on an overlapping committee, opened a new position (or sold in full). */
  fast: number;
  late: number;
  ownChoice: number;
  managed: number;
  overlap: number;
  fresh: number;
  group: boolean;
  /** "Members are buying: 5 buyers, 0 sellers in 90 days (3 buyers in the last 30), about $180K–$650K bought, newest disclosure Dec 7". */
  words: string;
  /** "net buying (4 buyers, 1 seller, 90 days)". */
  short: string;
  chips: LeanChip[];
};

/** What a trade row or a stock row carries: the short reading and enough to date it. */
export type LeanBrief = Pick<StockLean, "ticker" | "lean" | "score" | "short" | "words" | "newest" | "buyers" | "sellers">;

export const leanBrief = (s: StockLean): LeanBrief => ({ ticker: s.ticker, lean: s.lean, score: s.score, short: s.short, words: s.words, newest: s.newest, buyers: s.buyers, sellers: s.sellers });

// ------------------------------------------------------------------ the parts of a member's weight

const isBuy = (tx: string) => tx === "buy";
const isSell = (tx: string) => tx === "sell" || tx === "partial sale";
const dayMinus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** A row's dollars: the middle of its band; an open band ("Over $50,000,000") counts its low end; unread = the lowest band's middle. */
export function bandMid(lo: number | null | undefined, hi: number | null | undefined): number {
  if (lo == null || !Number.isFinite(lo) || lo <= 0) return LEAN_FLOOR_MID;
  return hi != null && Number.isFinite(hi) && hi >= lo ? (lo + hi) / 2 : lo;
}

/** Size: 0.5 at the lowest band's midpoint, +0.5 for every tenfold, between 0.5 and 2. */
export const sizeWeight = (mid: number) => Math.min(2, Math.max(0.5, 0.5 + 0.5 * Math.log10(Math.max(mid, 1) / LEAN_FLOOR_MID)));
/** Recency: made public in the last 30 days counts in full, 31 to 90 days half. */
export const recencyWeight = (daysAgo: number) => (daysAgo <= LEAN_RECENT ? 1 : 0.5);
/** Speed: disclosed within 10 days of the trade 1.15; past the 45-day limit 0.85; else (and unknown) 1. */
export const speedWeight = (lag: number | null | undefined) => (lag == null || lag < 0 ? 1 : lag <= 10 ? 1.15 : lag > 45 ? 0.85 : 1);
/** Who chose it: the member, the spouse or both 1; a dependent child 0.75; a managed account 0.4. */
export const whoWeight = (who: string) => (who === "managed" ? 0.4 : who === "child" ? 0.75 : 1);

type Side = { member: string; name: string; side: "buy" | "sell"; mid: number; weight: number; newest: string; fast: boolean; late: boolean; own: boolean; managed: boolean; overlap: boolean; fresh: boolean };

const usd = (n: number) => {
  const t = (x: number) => (Math.round(x * 10) / 10).toString().replace(/\.0$/, "");
  return n >= 1_000_000 ? `$${t(n / 1_000_000)}M` : n >= 1_000 ? `$${Math.round(n / 1_000)}K` : `$${Math.round(n)}`;
};
/** "$180K–$650K" (a floor and a ceiling: the law asks for ranges, not sums). */
export const usdRange = (lo: number, hi: number) => (lo === hi ? usd(lo) : `${usd(lo)}–${usd(hi)}`);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One member's net side in one stock over rows already cut to a window; null when the midpoints cancel or there is none. */
function netSide(rows: LeanTrade[]): { side: "buy" | "sell"; mid: number } | null {
  let net = 0;
  for (const r of rows) net += (isBuy(r.tx) ? 1 : -1) * bandMid(r.amountLo, r.amountHi);
  return net > 0 ? { side: "buy", mid: net } : net < 0 ? { side: "sell", mid: -net } : null;
}

/**
 * The score of every stock with a counted trade, as known on `asOf` (yyyy-mm-dd): only rows made public on or before
 * it are read, so calling it with a past day gives what a reader could have seen that day (the history test does).
 * `trades`: stock rows with a ticker, buys and sales (other rows are ignored); rows older than the window are used
 * only to tell a first-time buy from an addition.
 */
export function leanScores(trades: LeanTrade[], asOf: string): StockLean[] {
  const from90 = dayMinus(asOf, LEAN_WINDOW);
  const from30 = dayMinus(asOf, LEAN_RECENT);
  const by = new Map<string, { win: LeanTrade[]; boughtBefore: Set<string> }>();
  for (const t of trades) {
    if (!t.ticker || t.disclosed > asOf || !(isBuy(t.tx) || isSell(t.tx))) continue;
    let cur = by.get(t.ticker);
    if (!cur) by.set(t.ticker, (cur = { win: [], boughtBefore: new Set() }));
    if (t.disclosed > from90) cur.win.push(t);
    else if (isBuy(t.tx)) cur.boughtBefore.add(t.member);
  }
  const out: StockLean[] = [];
  for (const [ticker, { win, boughtBefore }] of by) {
    if (!win.length) continue;
    const perMember = new Map<string, LeanTrade[]>();
    for (const t of win) {
      const l = perMember.get(t.member);
      if (l) l.push(t);
      else perMember.set(t.member, [t]);
    }
    const sides: Side[] = [];
    const tally30 = { buy: new Map<string, string>(), sell: new Map<string, string>() };
    for (const [member, rows] of perMember) {
      const recent = rows.filter((r) => r.disclosed > from30);
      const n30 = netSide(recent);
      if (n30) tally30[n30.side].set(member, rows[0].name);
      const net = netSide(rows);
      if (!net) continue;
      const mine = rows.filter((r) => (net.side === "buy" ? isBuy(r.tx) : isSell(r.tx)));
      // The lead row: the side's largest band, then the newest disclosure.
      const lead = mine.slice().sort((a, b) => bandMid(b.amountLo, b.amountHi) - bandMid(a.amountLo, a.amountHi) || (a.disclosed < b.disclosed ? 1 : a.disclosed > b.disclosed ? -1 : 0))[0];
      const newest = mine.reduce((a, r) => (r.disclosed > a ? r.disclosed : a), "");
      const fresh = net.side === "buy" ? !boughtBefore.has(member) : lead.tx === "sell";
      const weight = sizeWeight(net.mid) * recencyWeight(newest > from30 ? 0 : LEAN_RECENT + 1) * speedWeight(lead.lagDays) * whoWeight(lead.who) * (lead.overlap ? 1.2 : 1) * (fresh ? 1.1 : 1);
      sides.push({ member, name: rows[0].name, side: net.side, mid: net.mid, weight, newest, fast: lead.lagDays != null && lead.lagDays >= 0 && lead.lagDays <= 10, late: lead.lagDays != null && lead.lagDays > 45, own: lead.who !== "managed" && lead.who !== "child", managed: lead.who === "managed", overlap: lead.overlap, fresh });
    }
    const buyers90 = sides.filter((s) => s.side === "buy");
    const sellers90 = sides.filter((s) => s.side === "sell");
    const groupBuy = tally30.buy.size >= LEAN_GROUP;
    const groupSell = tally30.sell.size >= LEAN_GROUP;
    const raw = buyers90.reduce((a, s) => a + s.weight, 0) - sellers90.reduce((a, s) => a + s.weight, 0) + (groupBuy ? 1 : 0) - (groupSell ? 1 : 0);
    const score = Math.round(raw * 100) / 100;
    const lean: Lean = score >= LEAN_BAR ? "net buying" : score <= -LEAN_BAR ? "net selling" : score > 0 ? "light buying" : score < 0 ? "light selling" : "mixed";
    const sum = (rows: LeanTrade[], pick: (r: LeanTrade) => number) => rows.reduce((a, r) => a + pick(r), 0);
    const buys = win.filter((r) => isBuy(r.tx));
    const sells = win.filter((r) => isSell(r.tx));
    const buyLo = sum(buys, (r) => r.amountLo ?? 0);
    const buyHi = sum(buys, (r) => r.amountHi ?? r.amountLo ?? 0);
    const sellLo = sum(sells, (r) => r.amountLo ?? 0);
    const sellHi = sum(sells, (r) => r.amountHi ?? r.amountLo ?? 0);
    const firstRow = win.reduce((a, r) => (r.disclosed < a.disclosed ? r : a), win[0]);
    // The stored close after the first counted disclosure: any row made public that day carries the same one.
    const priced = win.filter((r) => r.disclosed === firstRow.disclosed).find((r) => r.pxDisclosed != null && r.spyDisclosed != null) ?? null;
    const newest = win.reduce((a, r) => (r.disclosed > a ? r.disclosed : a), "");
    const leaning = score < 0 ? sellers90 : buyers90;
    const any = win.find((r) => r.asset) ?? win[0];
    const s: StockLean = {
      ticker,
      asset: any.asset ?? ticker,
      sector: win.find((r) => r.sector)?.sector ?? null,
      score,
      lean,
      buyers: buyers90.length,
      sellers: sellers90.length,
      buyers30: tally30.buy.size,
      sellers30: tally30.sell.size,
      buyerNames: buyers90.map((x) => x.name),
      sellerNames: sellers90.map((x) => x.name),
      buyLo,
      buyHi,
      sellLo,
      sellHi,
      buyMid: sum(buys, (r) => bandMid(r.amountLo, r.amountHi)),
      sellMid: sum(sells, (r) => bandMid(r.amountLo, r.amountHi)),
      first: firstRow.disclosed,
      newest,
      pxFirst: priced?.pxDisclosed ?? null,
      pxFirstDay: priced?.pxDisclosedDay ?? null,
      spyFirst: priced?.spyDisclosed ?? null,
      fast: leaning.filter((x) => x.fast).length,
      late: leaning.filter((x) => x.late).length,
      ownChoice: leaning.filter((x) => x.own).length,
      managed: leaning.filter((x) => x.managed).length,
      overlap: leaning.filter((x) => x.overlap).length,
      fresh: leaning.filter((x) => x.fresh).length,
      group: score < 0 ? groupSell : groupBuy,
      words: "",
      short: "",
      chips: [],
    };
    s.short = leanShort(s);
    s.words = leanWords(s);
    s.chips = leanChips(s, newest > from30);
    out.push(s);
  }
  return out;
}

const LEAD: Record<Lean, string> = {
  "net buying": "Members are buying",
  "net selling": "Members are selling",
  "light buying": "A little buying",
  "light selling": "A little selling",
  mixed: "Members are evenly split",
};

/** "net buying (4 buyers, 1 seller, 90 days)". */
export function leanShort(s: Pick<StockLean, "lean" | "buyers" | "sellers">): string {
  return `${s.lean} (${count(s.buyers, "buyer", "buyers")}, ${count(s.sellers, "seller", "sellers")}, ${LEAN_WINDOW} days)`;
}

/** "Members are buying: 5 buyers, 0 sellers in 90 days (3 buyers in the last 30), about $180K–$650K bought, newest disclosure Dec 7". */
export function leanWords(s: Pick<StockLean, "lean" | "buyers" | "sellers" | "buyers30" | "sellers30" | "buyLo" | "buyHi" | "sellLo" | "sellHi" | "newest">, thisYear?: number | null): string {
  const money: string[] = [];
  // e2e11: a member counts once, on the side of their net dollars, so "0 sellers" can sit beside dollars sold (live 12-26:
  // DELL, META, CAT on the bought list); the words then say whose sales they were.
  if (s.buyHi > 0) money.push(`about ${usdRange(s.buyLo, s.buyHi)} bought${s.buyers === 0 ? " by members who sold more" : ""}`);
  if (s.sellHi > 0) money.push(`${s.buyHi > 0 ? "" : "about "}${usdRange(s.sellLo, s.sellHi)} sold${s.sellers === 0 ? " by members who bought more" : ""}`);
  const last30 = [s.buyers30 ? count(s.buyers30, "buyer", "buyers") : "", s.sellers30 ? count(s.sellers30, "seller", "sellers") : ""].filter(Boolean).join(", ");
  return `${LEAD[s.lean]}: ${count(s.buyers, "buyer", "buyers")}, ${count(s.sellers, "seller", "sellers")} in ${LEAN_WINDOW} days (${last30 ? `${last30} in the last ${LEAN_RECENT}` : `none in the last ${LEAN_RECENT}`})${money.length ? `, ${money.join(", ")}` : ""}, newest disclosure ${fmtDay(s.newest, thisYear ?? Number(s.newest.slice(0, 4)))}`;
}

/** The score's parts as chips: each says what was counted, and its title says how it moved the score. */
export function leanChips(s: StockLean, inside30: boolean): LeanChip[] {
  const side = s.score < 0 ? "sellers" : "buyers";
  const n = s.score < 0 ? s.sellers : s.buyers;
  const chips: LeanChip[] = [
    { key: "net", label: `${s.buyers} buying, ${s.sellers} selling`, title: "Each member counts once per stock, on the side of their net dollars (band midpoints) over the 90 days. Buyers add to the score, sellers take away." },
    { key: "size", label: `${s.buyMid ? `${usd(s.buyMid)} bought` : ""}${s.buyMid && s.sellMid ? ", " : ""}${s.sellMid ? `${usd(s.sellMid)} sold` : ""} at band midpoints`, title: "Amounts are disclosed as ranges; the score uses each range's midpoint. A member's weight is 0.5 at about $8K and rises by 0.5 for every tenfold, up to 2." },
    { key: "recent", label: inside30 ? `newest ${fmtDay(s.newest, Number(s.newest.slice(0, 4)))}: inside 30 days` : `newest ${fmtDay(s.newest, Number(s.newest.slice(0, 4)))}: over 30 days ago`, title: "A member whose trade was made public in the last 30 days counts in full; 31 to 90 days ago, half." },
  ];
  if (n) {
    if (s.fast) chips.push({ key: "fast", label: `${s.fast} of ${n} ${side} disclosed within 10 days`, title: "A disclosure within 10 days of the trade raises that member's weight by 15%. Fast disclosures were tested on their own: no edge." });
    if (s.late) chips.push({ key: "late", label: `${s.late} of ${n} past the 45-day limit`, title: "A disclosure past the 45-day legal limit lowers that member's weight by 15%." });
    chips.push({ key: "who", label: s.managed ? `${s.ownChoice} of ${n} chose it themselves, ${s.managed} managed` : `${s.ownChoice} of ${n} chose it themselves`, title: "The member's, the spouse's or a joint trade counts in full; a dependent child's 0.75; an account the filing says someone else runs 0.4. Members' own choices were tested on their own: no edge." });
    if (s.overlap) chips.push({ key: "overlap", label: `${s.overlap} with committee overlap`, title: "A member sitting on a committee the site's own map puts over the stock's sector counts 20% more. Committee overlap was tested: no edge." });
    if (s.fresh) chips.push({ key: "fresh", label: s.score < 0 ? `${s.fresh} sold in full` : `${s.fresh} first-time ${s.fresh === 1 ? "buy" : "buys"}`, title: s.score < 0 ? "A full sale counts 10% more than a partial sale." : "A buy by a member with no earlier disclosed buy of this stock in the stored record (2022 to now) counts 10% more than an addition." });
  }
  if (s.group) chips.push({ key: "group", label: `${LEAN_GROUP}+ members in 30 days`, title: `${LEAN_GROUP} or more members on this side had trades made public in the last 30 days: the score moves by 1. Groups of buyers were tested on their own: no edge.` });
  return chips;
}

/** The two lists a page shows: the highest scores above zero, and the lowest below zero. Ties: more members, more dollars, the newest disclosure, the ticker. */
export function leanLists(all: StockLean[], n = 10): { bought: StockLean[]; sold: StockLean[] } {
  const tie = (a: StockLean, b: StockLean, side: "buy" | "sell") => {
    const m = side === "buy" ? b.buyers - a.buyers : b.sellers - a.sellers;
    if (m) return m;
    const d = side === "buy" ? b.buyMid - a.buyMid : b.sellMid - a.sellMid;
    if (d) return d;
    if (a.newest !== b.newest) return a.newest < b.newest ? 1 : -1;
    return a.ticker < b.ticker ? -1 : 1;
  };
  return {
    bought: all.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || tie(a, b, "buy")).slice(0, n),
    sold: all.filter((s) => s.score < 0).sort((a, b) => a.score - b.score || tie(a, b, "sell")).slice(0, n),
  };
}

// ------------------------------------------------------------------ the badge (read from the score's own test)

export type LeanResults = { status?: string; verdict?: string; headline?: string; firm?: { bought?: boolean; sold?: boolean } } | null | undefined;

export type LeanBadge = { word: "untested" | "did not pass its test" | "passed its test" | "void"; tone: "muted" | "accent"; /** A few words for a visible line. */ brief: string; /** The full account, for hover and the method fold. */ line: string; firmBought: boolean; firmSold: boolean };

/**
 * The badge every lean carries. Until the score's own registered test is scored it is "untested"; then the test's
 * verdict. Firm wording is allowed only for a list whose own part passed.
 */
export function leanBadge(r: LeanResults): LeanBadge {
  if (!r || r.status !== "scored")
    return { word: "untested", tone: "muted", brief: "Untested: its own test is written down and not scored yet; the simpler versions of it were tested and found no edge.", line: `Untested: this score's own test is written down (register ${LEAN_HISTORY_ID}) and not scored yet. The simpler versions of it (copying buys, 3 or more members, fast disclosures, sales, members' own choices) were each tested on 2022-2026 and found no edge.`, firmBought: false, firmSold: false };
  if (r.verdict === "void") return { word: "void", tone: "muted", brief: "Its test decided nothing (void).", line: `This score's test decided nothing (void): ${r.headline ?? ""}`, firmBought: false, firmSold: false };
  const firmBought = r.firm?.bought === true;
  const firmSold = r.firm?.sold === true;
  if (r.verdict === "passed" || r.verdict === "passed in part") return { word: firmBought || firmSold ? "passed its test" : "did not pass its test", tone: firmBought || firmSold ? "accent" : "muted", brief: firmBought || firmSold ? `Its own test passed for the ${firmBought && firmSold ? "bought and sold lists" : firmBought ? "bought list" : "sold list"}; see the Tests tab.` : "Its own test did not pass at the horizon the wording needs.", line: r.headline ?? "", firmBought, firmSold };
  return { word: "did not pass its test", tone: "muted", brief: "Tested on 2022-2026: it did not beat the market.", line: `Tested on 2022-2026 and it did not pass: ${r.headline ?? ""}`, firmBought: false, firmSold: false };
}

/** "Our lean: members are buying (untested)" — never "buy". */
export function leanLabel(s: Pick<StockLean, "lean">, badge: Pick<LeanBadge, "word">): string {
  const w = LEAD[s.lean];
  return `Our lean: ${w.charAt(0).toLowerCase()}${w.slice(1)} (${badge.word})`;
}

// ------------------------------------------------------------------ per member: what their own recent trades point to

export type MemberLeanStock = { ticker: string; lo: number; hi: number; newest: string };
export type MemberLean = { buying: MemberLeanStock[]; selling: MemberLeanStock[]; newest: string | null; words: string };

/** Per member: the stocks they were net buyers and net sellers of, by disclosures in the 90 days to `asOf`; largest first. */
export function memberLeans(trades: LeanTrade[], asOf: string): Map<string, MemberLean> {
  const from90 = dayMinus(asOf, LEAN_WINDOW);
  const by = new Map<string, Map<string, LeanTrade[]>>();
  for (const t of trades) {
    if (!t.ticker || t.disclosed > asOf || t.disclosed <= from90 || !(isBuy(t.tx) || isSell(t.tx))) continue;
    let m = by.get(t.member);
    if (!m) by.set(t.member, (m = new Map()));
    const l = m.get(t.ticker);
    if (l) l.push(t);
    else m.set(t.ticker, [t]);
  }
  const out = new Map<string, MemberLean>();
  for (const [member, stocks] of by) {
    const buying: Array<MemberLeanStock & { mid: number }> = [];
    const selling: Array<MemberLeanStock & { mid: number }> = [];
    for (const [ticker, rows] of stocks) {
      const net = netSide(rows);
      if (!net) continue;
      const mine = rows.filter((r) => (net.side === "buy" ? isBuy(r.tx) : isSell(r.tx)));
      const row = { ticker, lo: mine.reduce((a, r) => a + (r.amountLo ?? 0), 0), hi: mine.reduce((a, r) => a + (r.amountHi ?? r.amountLo ?? 0), 0), newest: mine.reduce((a, r) => (r.disclosed > a ? r.disclosed : a), ""), mid: net.mid };
      (net.side === "buy" ? buying : selling).push(row);
    }
    const order = (a: { mid: number; ticker: string }, b: { mid: number; ticker: string }) => b.mid - a.mid || (a.ticker < b.ticker ? -1 : 1);
    buying.sort(order);
    selling.sort(order);
    if (!buying.length && !selling.length) continue;
    const strip = (l: Array<MemberLeanStock & { mid: number }>) => l.map(({ mid: _mid, ...r }) => r);
    const newest = [...buying, ...selling].reduce((a, r) => (r.newest > a ? r.newest : a), "");
    const lean: MemberLean = { buying: strip(buying), selling: strip(selling), newest, words: "" };
    lean.words = memberLeanWords(lean);
    out.set(member, lean);
  }
  return out;
}

/** "Buying NVDA, AVGO and 2 more; selling AAPL (90 days, newest Dec 7)". */
export function memberLeanWords(m: Pick<MemberLean, "buying" | "selling" | "newest">, max = 3): string {
  const list = (l: MemberLeanStock[]) => `${l.slice(0, max).map((x) => x.ticker).join(", ")}${l.length > max ? ` and ${l.length - max} more` : ""}`;
  const parts: string[] = [];
  if (m.buying.length) parts.push(`buying ${list(m.buying)}`);
  if (m.selling.length) parts.push(`selling ${list(m.selling)}`);
  if (!parts.length) return "No stock trade made public in the last 90 days";
  const s = parts.join("; ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} (${LEAN_WINDOW} days${m.newest ? `, newest ${fmtDay(m.newest, Number(m.newest.slice(0, 4)))}` : ""})`;
}
