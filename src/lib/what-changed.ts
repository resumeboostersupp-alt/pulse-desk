// "What changed" on Today (insights round, stage C, 2026-12-12): the largest changes in the site's OWN readings
// between the last two sessions it has stored, each with a link to where the evidence is. Everything is a difference
// between two stored snapshots that other steps already keep; nothing is fetched and nothing is scored here.
//
//   evidence    the forward record of "What the evidence says" (estimates kind "confluence-day"): stocks that newly
//               have three or more families active, or whose active families newly agree;
//   price       the nightly scan (screen_days): flags on the last session that were not there the session before;
//   picks       the written-down lists of What to buy and bet on (estimates kind "pick"): new names and rank moves
//               between each list's two newest snapshots;
//   bets        the exchange prices written down each day (estimates kind "crowd"): the largest moves in a price
//               between the two newest days;
//   filings     House members' trades filed since the session before (congress_trades);
//   tests       registered tests whose verdict changed, kept by the collector's "verdict snapshot" step;
//   commodities level changes in Potential shortages (kv "shortages:levels", kept by the shortages step), moves into
//               or out of Tight first.
//
// A change is NOT a call. Each group carries the standing of the reading it is a change IN (its test and verdict),
// and a group with fewer than two snapshots says so instead of showing nothing.
// Pure: no database, no clock. what-changed.server.ts reads the rows.
import { EVIDENCE_RULE, FAMILY_IDS, confluenceOf, unpackLeans, CONFLUENCE_ID } from "./evidence.ts";
import { TEST_ID, SECTION_LABEL, type Section } from "./top-picks.ts";
import type { Tab } from "./nav.ts";
import { signedMinus } from "./signed-text.ts";

export type ChangeGroupId = "starred" | "evidence" | "price" | "picks" | "bets" | "filings" | "tests" | "commodities";
export type ChangeItem = {
  /** Stable within its group. */
  key: string;
  title: string;
  text: string;
  /** Where the evidence is: a stock's page, a tab, or a registered test. */
  link: { symbol?: string; tab?: Tab; test?: string };
  tone: "up" | "down" | "muted";
};
export type ChangeGroup = {
  id: ChangeGroupId;
  title: string;
  /** The two snapshots compared ("2026-12-10 to 2026-12-11"), or null when there are not two. */
  span: string | null;
  /** How many changes there were in all; `items` holds the largest. */
  total: number;
  items: ChangeItem[];
  /** One line when there is nothing to show: why. */
  empty: string | null;
  /** The standing of the reading these are changes in. */
  standing: string;
  testId: string | null;
  tab: Tab;
};

export const TOP_N = 6;
const pct = (x: number, d = 1) => `${signedMinus(x * 100, d)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ------------------------------------------------------------------ evidence

export type ConfluenceSnap = { day: string; rows: ReadonlyArray<readonly [string, string]> };

export function evidenceChanges(now: ConfluenceSnap | null, prev: ConfluenceSnap | null): ChangeGroup {
  const base = { id: "evidence" as const, title: "Evidence families: newly active together", standing: "Untested: whether agreement between families means anything is a forward test still filling in.", testId: CONFLUENCE_ID, tab: "markets" as Tab };
  if (!now) return { ...base, span: null, total: 0, items: [], empty: "No session of the evidence record is written yet." };
  if (!prev) return { ...base, span: null, total: 0, items: [], empty: `One session is written (${now.day}). The comparison starts with the next.` };
  const before = new Map(prev.rows.map(([s, p]) => [s, confluenceOf(unpackLeans(p))]));
  const quiet = confluenceOf(FAMILY_IDS.map(() => "quiet" as const));
  const found: Array<{ item: ChangeItem; size: number }> = [];
  for (const [symbol, packed] of now.rows) {
    const c = confluenceOf(unpackLeans(packed));
    const b = before.get(symbol) ?? quiet;
    const newlyBig = c.big && !b.big;
    const newlyAgree = !!c.agree && c.agree !== b.agree;
    if (!newlyBig && !newlyAgree) continue;
    const parts = [newlyBig ? `${c.active} families active (was ${b.active})` : `${c.active} families active`, c.agree ? `${c.agree === "up" ? c.up : c.down} point ${c.agree}, none the other way${newlyAgree ? " (new)" : ""}` : `${c.up} up, ${c.down} down`];
    found.push({ size: (newlyBig ? 10 : 0) + c.active * 2 + (newlyAgree ? 1 : 0) + (c.active - b.active), item: { key: symbol, title: symbol, text: `${parts.join("; ")}.`, link: { symbol }, tone: c.agree === "up" ? "up" : c.agree === "down" ? "down" : "muted" } });
  }
  found.sort((a, b) => b.size - a.size || a.item.key.localeCompare(b.item.key));
  return { ...base, span: `${prev.day} to ${now.day}`, total: found.length, items: found.slice(0, TOP_N).map((f) => f.item), empty: found.length ? null : `No stock newly reached ${EVIDENCE_RULE.activeMin} active families or a new agreement.` };
}

// ------------------------------------------------------------------ price flags

export type FlagRow = { symbol: string; ret1: number | null; now: { surge: boolean; plunge: boolean; high63: boolean; low63: boolean }; prev: { surge: boolean; plunge: boolean; high63: boolean; low63: boolean } | null };
const FLAG_WORDS = { surge: "an unusually large one-day rise", plunge: "an unusually large one-day fall", high63: "a new 63-session high", low63: "a new 63-session low" } as const;

export function priceChanges(rows: readonly FlagRow[], day: string | null, prevDay: string | null): ChangeGroup {
  const base = { id: "price" as const, title: "Price flags that were not there the session before", standing: "Chart readings did not tell direction in the site's test (did not pass): a flag is a fact about the last session, not a forecast.", testId: "2026-12-06-indicator-direction-baselines", tab: "swing" as Tab };
  if (!day || !prevDay) return { ...base, span: null, total: 0, items: [], empty: "The nightly scan holds fewer than two sessions." };
  const found: Array<{ item: ChangeItem; size: number }> = [];
  for (const r of rows) {
    const fresh = (Object.keys(FLAG_WORDS) as Array<keyof typeof FLAG_WORDS>).filter((k) => r.now[k] && !(r.prev?.[k] ?? false));
    if (!fresh.length) continue;
    const up = fresh.some((k) => k === "surge" || k === "high63");
    const down = fresh.some((k) => k === "plunge" || k === "low63");
    found.push({ size: Math.abs(r.ret1 ?? 0) + fresh.length * 0.001, item: { key: r.symbol, title: r.symbol, text: `${fresh.map((k) => FLAG_WORDS[k]).join(" and ")}${r.ret1 != null ? ` (${pct(r.ret1)} on the day)` : ""}.`.replace(/^./, (c) => c.toUpperCase()), link: { symbol: r.symbol }, tone: up && !down ? "up" : down && !up ? "down" : "muted" } });
  }
  found.sort((a, b) => b.size - a.size || a.item.key.localeCompare(b.item.key));
  return { ...base, span: `${prevDay} to ${day}`, total: found.length, items: found.slice(0, TOP_N).map((f) => f.item), empty: found.length ? null : "No new flag on the last session." };
}

// ------------------------------------------------------------------ picks

export type PickSnapRow = { section: Section; slot: string; key: string; rank: number; label: string };

export function pickChanges(rows: readonly PickSnapRow[]): ChangeGroup {
  const base = { id: "picks" as const, title: "What to buy and bet on: new names and rank moves", standing: "Every list is ranked and labelled untested until its own forward test has an outcome; a new name is a change in a ranking, not a recommendation.", testId: null, tab: "buy" as Tab };
  const found: Array<{ item: ChangeItem; size: number }> = [];
  const spans: string[] = [];
  const waiting: string[] = [];
  for (const section of Object.keys(SECTION_LABEL) as Section[]) {
    const mine = rows.filter((r) => r.section === section);
    const slots = [...new Set(mine.map((r) => r.slot))].sort().reverse();
    if (slots.length < 2) {
      waiting.push(SECTION_LABEL[section]);
      continue;
    }
    spans.push(`${SECTION_LABEL[section]}: ${slots[1]} to ${slots[0]}`);
    const was = new Map(mine.filter((r) => r.slot === slots[1]).map((r) => [r.key, r]));
    const is = mine.filter((r) => r.slot === slots[0]);
    const link = section === "stocks" || section === "movers" ? (r: PickSnapRow) => ({ symbol: r.key }) : () => ({ tab: "buy" as Tab });
    for (const r of is) {
      const b = was.get(r.key);
      if (!b) found.push({ size: 100 - r.rank, item: { key: `${section}:${r.key}`, title: r.label, text: `New on ${SECTION_LABEL[section]} at rank ${r.rank}.`, link: link(r), tone: "muted" } });
      else if (b.rank !== r.rank && Math.abs(b.rank - r.rank) >= 2) found.push({ size: Math.abs(b.rank - r.rank) * 5 - r.rank * 0.01, item: { key: `${section}:${r.key}`, title: r.label, text: `${SECTION_LABEL[section]}: rank ${b.rank} to ${r.rank}.`, link: link(r), tone: r.rank < b.rank ? "up" : "down" } });
    }
    const nowKeys = new Set(is.map((r) => r.key));
    for (const b of was.values()) if (!nowKeys.has(b.key)) found.push({ size: 50 - b.rank, item: { key: `${section}:${b.key}:off`, title: b.label, text: `No longer on ${SECTION_LABEL[section]} (was rank ${b.rank}).`, link: link(b), tone: "muted" } });
  }
  found.sort((a, b) => b.size - a.size || a.item.key.localeCompare(b.item.key));
  const wait = waiting.length ? `${waiting.join(", ")}: fewer than two written lists, so nothing to compare.` : null;
  return { ...base, testId: found.length ? TEST_ID[found[0].item.key.split(":")[0] as Section] ?? null : null, span: spans.join("; ") || null, total: found.length, items: found.slice(0, TOP_N).map((f) => f.item), empty: found.length ? null : wait ?? "The same names in the same order on every list." };
}

// ------------------------------------------------------------------ bets

const LEVEL = /\b(above|below|over|under|at least|at most|more than|less than|greater than|higher than|lower than)\s+(\$?)(\d[\d,]*(?:\.\d+)?)/i;
const BLANK = /_{2,}/;

/**
 * One line for a bet: its question with its own outcome, never two that disagree (owner 2026-12-12, found live).
 *  - A question with a blank in it ("Bitcoin above ___ on December 13?" + "48,000") has the blank filled.
 *  - A question that names a level while the outcome names another ("… above $3.4350?" + "Above 3.4200": the stored
 *    title is a neighbouring strike's) is written with the outcome's own level.
 *  - An outcome the question already says is not repeated.
 */
export function betLineTitle(title: string | null | undefined, label: string | null | undefined): string {
  const t = String(title ?? "").trim();
  const l = String(label ?? "").trim();
  if (!t) return l;
  if (!l || l.toLowerCase() === t.toLowerCase()) return t.replace(BLANK, "a set level");
  if (BLANK.test(t)) return t.replace(BLANK, l.replace(LEVEL, "$2$3"));
  const inTitle = LEVEL.exec(t);
  const inLabel = LEVEL.exec(l);
  if (inTitle && inLabel && inTitle[1].toLowerCase() === inLabel[1].toLowerCase()) {
    const same = Number(inTitle[3].replace(/,/g, "")) === Number(inLabel[3].replace(/,/g, ""));
    return same ? t : t.replace(LEVEL, (_m, word: string, cur: string) => `${word} ${cur || inLabel[2]}${inLabel[3]}`);
  }
  return t.toLowerCase().includes(l.toLowerCase()) ? t : `${t}: ${l}`;
}

export type CrowdMove = { ticker: string; now: number; prev: number; group: string | null; title: string | null; label: string | null };
const GROUP_TAB: Record<string, Tab> = { Economy: "econ", Politics: "politics", Weather: "weather", Props: "props" };
/** Moves smaller than this many points are not listed. */
export const MIN_BET_MOVE = 0.05;

/** `total`: how many moved that much in all, when `rows` holds only the largest (the read stops at 200). */
export function betChanges(rows: readonly CrowdMove[], day: string | null, prevDay: string | null, total?: number | null): ChangeGroup {
  const base = { id: "bets" as const, title: "Bets whose price moved most", standing: "The exchange's price is the market's own chance, not the site's forecast. A move says the market changed its mind, not that it is wrong.", testId: null, tab: "bets" as Tab };
  if (!day || !prevDay) return { ...base, span: null, total: 0, items: [], empty: "Exchange prices are written down for fewer than two days." };
  const moved = rows.filter((r) => Number.isFinite(r.now) && Number.isFinite(r.prev) && Math.abs(r.now - r.prev) >= MIN_BET_MOVE).sort((a, b) => Math.abs(b.now - b.prev) - Math.abs(a.now - a.prev) || a.ticker.localeCompare(b.ticker));
  const items = moved.slice(0, TOP_N).map((r): ChangeItem => {
    const d = Math.round((r.now - r.prev) * 100);
    return { key: r.ticker, title: betLineTitle(r.title, r.label) || r.ticker, text: `${Math.round(r.prev * 100)}% to ${Math.round(r.now * 100)}% (${d > 0 ? "+" : "−"}${Math.abs(d)} points).`, link: { tab: GROUP_TAB[r.group ?? ""] ?? "bets" }, tone: d > 0 ? "up" : "down" };
  });
  return { ...base, span: `${prevDay} to ${day}`, total: Math.max(moved.length, total ?? 0), items, empty: moved.length ? null : `No written-down price moved ${Math.round(MIN_BET_MOVE * 100)} points or more.` };
}

// ------------------------------------------------------------------ filings

export type FilingRow = { ticker: string; trades: number; members: number; buys: number; sells: number; newest: string | null };

export function filingChanges(rows: readonly FilingRow[], since: string | null): ChangeGroup {
  const base = { id: "filings" as const, title: "House members' trades filed since then", standing: "The site's score built from these trades did not pass its test: the filings are a record of who traded what, not a signal.", testId: "2026-12-12-congress-lean-history", tab: "congress" as Tab };
  if (!since) return { ...base, span: null, total: 0, items: [], empty: "No earlier session to count from." };
  const sorted = [...rows].filter((r) => r.trades > 0).sort((a, b) => b.members - a.members || b.trades - a.trades || a.ticker.localeCompare(b.ticker));
  const items = sorted.slice(0, TOP_N).map((r): ChangeItem => ({ key: r.ticker, title: r.ticker, text: `${plural(r.trades, "trade")} by ${plural(r.members, "member")} (${plural(r.buys, "purchase")}, ${plural(r.sells, "sale")})${r.newest ? `, newest filed ${r.newest}` : ""}.`, link: { symbol: r.ticker }, tone: r.buys > r.sells ? "up" : r.sells > r.buys ? "down" : "muted" }));
  return { ...base, span: `filed after ${since}`, total: sorted.length, items, empty: sorted.length ? null : `No trade in a listed stock was filed after ${since}.` };
}

// ------------------------------------------------------------------ registered tests

export type VerdictSnapshot = { at: string; verdicts: Record<string, string> };
export type VerdictFlip = { id: string; from: string | null; to: string; at: string };
export const FLIPS_KEPT = 60;
export const FLIP_DAYS = 7;

/** The flips between a kept snapshot and the verdicts now. A first snapshot (none kept) records no flip. */
export function verdictFlips(kept: VerdictSnapshot | null, now: Record<string, string>, at: string): VerdictFlip[] {
  if (!kept) return [];
  const out: VerdictFlip[] = [];
  for (const [id, to] of Object.entries(now)) {
    const from = kept.verdicts[id];
    if (from === undefined) out.push({ id, from: null, to, at });
    else if (from !== to) out.push({ id, from, to, at });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function testChanges(flips: readonly VerdictFlip[], snapshotAt: string | null, nowMs: number, names: Readonly<Record<string, string>> = {}, sinceMs?: number): ChangeGroup {
  const base = { id: "tests" as const, title: "Registered tests: new, or a verdict that changed", standing: "A verdict comes from a test's own rule, written down before its result; this list only reports that it changed.", testId: null, tab: "model" as Tab };
  if (!snapshotAt) return { ...base, span: null, total: 0, items: [], empty: "No snapshot of the verdicts is kept yet; the collector keeps one on its next run." };
  const recent = flips.filter((f) => (sinceMs != null ? Date.parse(f.at) > sinceMs : nowMs - Date.parse(f.at) <= FLIP_DAYS * 86400_000)).sort((a, b) => Number(b.from !== null) - Number(a.from !== null) || b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const items = recent.slice(0, TOP_N).map((f): ChangeItem => ({ key: `${f.id}:${f.at}`, title: names[f.id] ?? f.id, text: f.from === null ? `Newly registered: ${f.to}.` : `Verdict changed from "${f.from}" to "${f.to}" (seen ${f.at.slice(0, 10)}).`, link: { test: f.id }, tone: f.to === "passed" ? "up" : f.to === "did not pass" ? "down" : "muted" }));
  return { ...base, span: sinceMs != null ? null : `last ${FLIP_DAYS} days`, total: recent.length, items, empty: recent.length ? null : `No test was registered and no verdict changed in the last ${FLIP_DAYS} days.` };
}

// ------------------------------------------------------------------ commodity supply levels

export type ShortageLevelChange = { id: string; name: string; from: string | null; to: string | null; day: string; score: number | null };
export const SHORTAGE_DAYS = 7;
const TIGHT_WORDS = ["Tight", "Shortage signals"];
const LEVEL_ORDER = ["Normal", "Tightening", "Tight", "Shortage signals"];

export function shortageChanges(changes: readonly ShortageLevelChange[], nowMs: number, sinceMs?: number): ChangeGroup {
  const base = { id: "commodities" as const, title: "Commodity supply levels that changed", standing: "The tightness score describes today's stocks, curve and prices; the part with a history showed no edge on price, and the whole score is untested.", testId: "2026-12-12-shortage-tightness-forward", tab: "commodities" as Tab };
  // A change carries its day only: one from the day of the last look is shown again rather than missed.
  const recent = changes.filter((c) => (sinceMs != null ? c.day >= new Date(sinceMs).toISOString().slice(0, 10) : nowMs - Date.parse(`${c.day}T00:00:00Z`) <= SHORTAGE_DAYS * 86400_000));
  const crosses = (c: ShortageLevelChange) => TIGHT_WORDS.includes(c.to ?? "") !== TIGHT_WORDS.includes(c.from ?? "");
  const sorted = [...recent].sort((a, b) => Number(crosses(b)) - Number(crosses(a)) || b.day.localeCompare(a.day) || a.name.localeCompare(b.name));
  const items = sorted.slice(0, TOP_N).map((c): ChangeItem => {
    const up = LEVEL_ORDER.indexOf(c.to ?? "") > LEVEL_ORDER.indexOf(c.from ?? "");
    return { key: `${c.id}:${c.day}:${c.to}`, title: c.name, text: `${c.from ?? "Too little to say"} to ${c.to ?? "too little to say"} on ${c.day}${c.score != null ? ` (score ${Math.round(c.score)} of 100)` : ""}${TIGHT_WORDS.includes(c.to ?? "") && !TIGHT_WORDS.includes(c.from ?? "") ? ": now reads tight." : "."}`, link: { tab: "commodities" }, tone: up ? "up" : "down" };
  });
  return { ...base, span: sinceMs != null ? null : `last ${SHORTAGE_DAYS} days`, total: recent.length, items, empty: recent.length ? null : `No commodity's supply level changed in the last ${SHORTAGE_DAYS} days.` };
}

// ------------------------------------------------------------------ the whole

export type WhatChanged = { at: string; day: string | null; prevDay: string | null; groups: ChangeGroup[]; headline: string; notes: string[]; /** tabs28: set when the comparison is with a visitor's last look; the groups then hold only what changed, and `quiet` names the rest. */ since?: string | null; quiet?: string | null };

export function changedHeadline(groups: readonly ChangeGroup[], day: string | null, prevDay: string | null): string {
  const n = groups.reduce((s, g) => s + g.total, 0);
  if (!day || !prevDay) return "The stores hold fewer than two sessions, so there is nothing to compare yet.";
  if (!n) return `Nothing in the site's own readings changed between the ${prevDay} and ${day} sessions.`;
  const parts = groups.filter((g) => g.total > 0).map((g) => `${g.total} ${{ starred: "in your starred markets", evidence: "in the evidence families", price: "new price flags", picks: "on the pick lists", bets: "bet prices", filings: "stocks with new House filings", tests: "registered tests", commodities: "commodity supply levels" }[g.id]}`);
  return `Since the ${prevDay} session: ${parts.join(", ")}. The largest of each are below.`;
}

// ------------------------------------------------------------------ since the visitor's last look (tabs28)

/** Two of a list's stored snapshots: the newest, and the newest already written at the last look (null: none kept). */
export type SlotPair = { now: string | null; prev: string | null };

/** The pair out of a list's snapshots and when each was written. */
export function pairAt(slots: ReadonlyArray<{ slot: string; madeAt: number }>, sinceMs: number): SlotPair {
  const sorted = [...slots].sort((a, b) => b.slot.localeCompare(a.slot));
  return { now: sorted[0]?.slot ?? null, prev: sorted.find((s) => s.madeAt <= sinceMs)?.slot ?? null };
}

/** One starred market in two stored snapshots of the site's readings. */
export type StarredRow = { symbol: string; title: string; reading: string; wasReading: string | null; close: number | null; closeDay: string | null; wasClose: number | null; wasDay: string | null };
export const STARRED_N = 12;
const closeText = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: x < 10 ? 4 : 2 });

export function starredChanges(rows: readonly StarredRow[], pair: SlotPair, starred: number): ChangeGroup {
  const base = { id: "starred" as const, title: "Your starred markets", standing: "The reading is the one the pages show (stocks by the stricter rule), not a proven edge; closes are the site's stored daily closes.", testId: "2026-12-14-signals1-indicator-rule-forward", tab: "today" as Tab, span: pair.prev && pair.now && pair.prev !== pair.now ? `${pair.prev} to ${pair.now}` : null };
  if (!starred) return { ...base, total: 0, items: [], empty: "Star a market (the ☆ on its page) to see how it moved between your looks." };
  const found = rows.flatMap((r) => {
    const move = r.close != null && r.wasClose != null && r.wasClose > 0 && r.closeDay !== r.wasDay ? r.close / r.wasClose - 1 : null;
    const turned = r.wasReading != null && r.wasReading !== r.reading && r.reading !== "not checked yet";
    if (move == null && !turned) return [];
    const parts = [
      turned ? `Reading now "${r.reading}", was "${r.wasReading}"` : r.wasReading === r.reading ? `Reading still "${r.reading}"` : `Reading "${r.reading}"`,
      move != null ? `closed ${closeText(r.wasClose!)} on ${r.wasDay}, ${closeText(r.close!)} on ${r.closeDay} (${pct(move)})` : null,
    ].filter(Boolean);
    return [{ size: (turned ? 10 : 0) + Math.abs(move ?? 0), item: { key: r.symbol, title: r.title, text: `${parts.join("; ")}.`, link: { symbol: r.symbol }, tone: (move == null || move === 0 ? "muted" : move > 0 ? "up" : "down") as ChangeItem["tone"] } }];
  });
  found.sort((a, b) => b.size - a.size || a.item.key.localeCompare(b.item.key));
  return { ...base, total: found.length, items: found.slice(0, STARRED_N).map((f) => f.item), empty: found.length ? null : "No newer close or reading is stored for your starred markets." };
}

const SHORT: Record<ChangeGroupId, string> = { starred: "your starred markets", evidence: "the evidence families", price: "price flags", picks: "the pick lists", bets: "bet prices", filings: "House filings", tests: "registered tests", commodities: "commodity supply levels" };

/** The answer for a last look: only the groups with a change, what they are named in the headline, and the rest in one line. */
export function sinceView(groups: readonly ChangeGroup[], sinceMs: number, at: string, days: { day: string | null; prevDay: string | null }, notes: readonly string[]): WhatChanged {
  const moved = groups.filter((g) => g.total > 0);
  const still = groups.filter((g) => !g.total && !(g.id === "starred" && /^Star a market/.test(g.empty ?? "")));
  const headline = moved.length ? `${moved.map((g) => `${g.total} in ${SHORT[g.id]}`).join(", ")}.` : "Nothing the site keeps has changed.";
  return { at, ...days, groups: moved, headline, since: new Date(sinceMs).toISOString(), notes: [...notes], quiet: moved.length && still.length ? `No change in ${still.map((g) => SHORT[g.id]).join(", ")}.` : null };
}
