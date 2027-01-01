// sent8 (register 2027-01-01-sent8-one-reading-a-market): the readings of sent4, sent5 and sent7 about one market, put into
// one short text: what is unusual and who feels it, whether the groups agree, how old it is, and the price move before.
// Pure. A way of showing: no number is made out of the groups, and it feeds no buy, lean or score.
import { daySaid, daysOld, type Line } from "../sent4/lines.ts";
import type { Step } from "../sent4/rule.ts";
import type { ManagersLine } from "../sent7/lines.ts";

export const SENT8_ID = "2027-01-01-sent8-one-reading-a-market";
/** One voice for each kind of source, in the entry's order. */
export type Group = "traders" | "funds" | "buyers" | "households" | "managers";
const GROUPS: readonly Group[] = ["traders", "funds", "buyers", "households", "managers"];
const GROUP_SAID: Record<Group, string> = { traders: "traders", funds: "big funds", buyers: "buyers of bitcoin funds", households: "US households", managers: "managers in the euro area" };

export type OneMarket = {
  id: string; title: string; /** Inside a sentence. */ name: string;
  /** The ids of its lines in sent4 and sent5; `managers` adds the two of sent7. */
  lines: readonly string[]; managers?: true;
  /** Its own pages: a currency's code, or the site's symbols. */
  at: readonly string[];
};
export const ONE_MARKETS: readonly OneMarket[] = [
  { id: "stocks", title: "US stocks", name: "US stocks", lines: ["stocks", "stocks-funds", "survey-stocks"], at: ["ES=F"] },
  { id: "bonds", title: "US government bonds", name: "US government bonds", lines: ["bonds"], at: ["ZN=F"] },
  { id: "dollar", title: "US dollar", name: "the US dollar", lines: ["dollar"], at: ["USD", "DX-Y.NYB", "DXY"] },
  { id: "euro", title: "Euro", name: "the euro", lines: ["euro"], managers: true, at: ["EUR", "6E=F"] },
  { id: "yen", title: "Japanese yen", name: "the Japanese yen", lines: ["yen"], at: ["JPY", "6J=F"] },
  { id: "pound", title: "British pound", name: "the British pound", lines: ["pound"], at: ["GBP", "6B=F"] },
  { id: "gold", title: "Gold", name: "gold", lines: ["gold"], at: ["GC=F"] },
  { id: "silver", title: "Silver", name: "silver", lines: ["silver"], at: ["SI=F"] },
  { id: "copper", title: "Copper", name: "copper", lines: ["copper"], at: ["HG=F"] },
  { id: "oil", title: "Oil", name: "oil", lines: ["oil"], at: ["CL=F"] },
  { id: "gas", title: "Natural gas", name: "natural gas", lines: ["gas"], at: ["NG=F"] },
  { id: "corn", title: "Corn", name: "corn", lines: ["corn"], at: ["ZC=F"] },
  { id: "wheat", title: "Wheat", name: "wheat", lines: ["wheat"], at: ["ZW=F"] },
  { id: "soybeans", title: "Soybeans", name: "soybeans", lines: ["soybeans"], at: ["ZS=F"] },
  { id: "bitcoin", title: "Bitcoin", name: "Bitcoin", lines: ["bitcoin", "bitcoin-swing", "bitcoin-funds", "bitcoin-flows"], at: ["BTC-USD"] },
  { id: "ether", title: "Ether", name: "Ether", lines: ["ether", "ether-swing", "ether-funds"], at: ["ETH-USD"] },
];
/** Currencies of which the site holds titles of speeches and nothing that can be more or less than usual. */
export const NO_READING = ["the Swiss franc", "the Canadian dollar", "the Australian dollar"] as const;
/** Big funds often hold these as one half of another trade, so what they hold shows no side. */
const HALF_A_TRADE: Readonly<Record<string, string>> = { "stocks-funds": "S&P 500 futures", bonds: "futures on these bonds", "bitcoin-funds": "Bitcoin futures", "ether-funds": "Ether futures" };

type Part = { group: Group; step: Step; /** Which way it leans when unusual; 0 where the reading shows no side. */ side: -1 | 0 | 1; said: string; date: string; moved: string; monthly: boolean; counted: boolean };
const low = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const up = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: readonly string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

const GROUP_OF: Record<Line["kind"], Group> = { fear: "traders", funding: "traders", swing: "traders", positions: "funds", flows: "buyers", survey: "households" };
function partOf(l: Line): Part | null {
  if (!l.step || !l.date) return null;
  const half = HALF_A_TRADE[l.id], more = l.step === "more", lean = l.step === "usual" ? 0 : more ? 1 : -1;
  const said = l.step === "usual" ? "" : half ? `Big funds hold ${more ? "more" : "fewer"} ${half} than usual. That says little about what they expect.`
    : l.kind === "swing" ? `Traders expect ${more ? "bigger" : "smaller"} moves than usual in the price of ${l.id === "ether-swing" ? "Ether" : "Bitcoin"}, up or down.` : l.said;
  return { group: GROUP_OF[l.kind], step: l.step, side: half || l.kind === "swing" ? 0 : l.kind === "fear" ? (-lean as -1 | 0 | 1) : lean, said, date: l.date, moved: l.moved, monthly: l.kind === "survey", counted: l.kind === "positions" };
}
function managersPart(m: ManagersLine): Part | null {
  return m.step && m.date ? { group: "managers", step: m.step, side: 0, said: m.step === "usual" ? "" : `${m.said.slice(0, -1)} about their business.`, date: m.date, moved: m.moved, monthly: true, counted: false } : null;
}

const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const days = (n: number): string => (n === 1 ? "1 day" : `${n} days`);
function whenSaid(p: Part, now: number): string {
  const n = daysOld(p.date, now), ago = n < 1 ? "today" : `${days(n)} ago`;
  return p.monthly ? `${p.group === "managers" ? "The managers" : "US households"} were asked in ${MONTH.format(new Date(`${p.date}T00:00:00Z`))}${n < 1 ? "" : `, which ended ${ago}`}.` : `${p.counted ? "This was counted on" : "This is from"} ${daySaid(p.date)}, ${ago}.`;
}

export type OneLine = {
  id: string; title: string; name: string; at: readonly string[];
  state: "unusual" | "usual" | "none";
  /** What is unusual and who feels it. */ said: string;
  /** Whether the groups agree; then how old it is; then the price before. */ agree: string; age: string; before: string;
  /** Age in days of the oldest reading it rests on. */ oldest: number | null;
  /** Groups that usually speak here and have no fresh reading now. */ missing: string;
};
export const oldestSaid = (n: number): string => (n < 1 ? "Every reading behind this is from today." : `The oldest reading behind this is ${days(n)} old.`);

/** The entry's rule on agreement: only voices that are unusual and have a side are compared. */
function agreeSaid(unusual: readonly Group[], sides: ReadonlyMap<Group, number>, usual: readonly Group[], measured: number): string {
  const sided = unusual.map((g) => sides.get(g) ?? 0).filter((s) => s !== 0), others = usual.length ? ` Nothing unusual from ${list(usual.map((g) => GROUP_SAID[g]))}.` : "";
  if (sided.includes(1) && sided.includes(-1)) return `These groups disagree.${others}`;
  if (sided.length >= 2) return `${sided.length === 2 && unusual.length === 2 ? "Both groups" : `${sided.length} of these groups`} lean the same way.${others}`;
  if (unusual.length >= 2) return `We cannot say if these ${unusual.length === 2 ? "two" : "three"} groups agree.${others}`;
  return measured === 1 ? `We measure only ${GROUP_SAID[unusual[0]!]} for this market.` : others.trim();
}

export function oneLine(m: OneMarket, lines: readonly Line[], managers: readonly ManagersLine[], now: number): OneLine {
  const mine = lines.filter((l) => m.lines.includes(l.id)), theirs = m.managers ? managers : [];
  const groups = new Set<Group>([...mine.map((l) => GROUP_OF[l.kind]), ...theirs.map((): Group => "managers")]);
  const parts = [...mine.map(partOf), ...theirs.map(managersPart)].flatMap((p) => (p ? [p] : []));
  const base = { id: m.id, title: m.title, name: m.name, at: m.at }, has = new Set(parts.map((p) => p.group));
  const gone = GROUPS.filter((g) => groups.has(g) && !has.has(g)), missing = gone.length && parts.length ? `No fresh reading from ${list(gone.map((g) => GROUP_SAID[g]))}.` : "";
  if (!parts.length) return { ...base, state: "none", said: `No fresh reading for ${m.name}.`, agree: "", age: "", before: "", oldest: null, missing };
  const oldest = Math.max(...parts.map((p) => daysOld(p.date, now)));
  // Newest first; the same day in the order of the groups, and within a group as the lines stand.
  const odd = parts.filter((p) => p.step !== "usual").sort((a, b) => b.date.localeCompare(a.date) || GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group)), lead = odd[0];
  if (!lead) return { ...base, state: "usual", said: `No group we measure shows anything unusual about ${m.name}.`, agree: "", age: oldestSaid(oldest), before: "", oldest, missing };
  const unusual = [...new Set(odd.map((p) => p.group))], sides = new Map<Group, number>();
  // A group's side is that of its reading that has one; the others of the group only add what they say.
  for (const p of odd) if (p.side !== 0 && !sides.has(p.group)) sides.set(p.group, p.side);
  const lag = daysOld(lead.date, now);
  return {
    ...base, state: "unusual", said: odd.map((p) => p.said).join(" "),
    agree: agreeSaid(unusual, sides, GROUPS.filter((g) => has.has(g) && !unusual.includes(g)), groups.size),
    age: `${whenSaid(lead, now)}${oldest > lag ? ` ${oldestSaid(oldest)}` : ""}`, before: lead.moved.replace("the four weeks before.", lead.moved.startsWith("We have no price") ? "the four weeks before." : `the four weeks to ${daySaid(lead.date)}.`), oldest, missing,
  };
}
export const oneLines = (lines: readonly Line[], managers: readonly ManagersLine[], now: number): OneLine[] => ONE_MARKETS.map((m) => oneLine(m, lines, managers, now));
/** What stands under the first sentences, in the entry's order. */
export const restOf = (l: OneLine): string => [l.agree, l.missing, l.age, l.before].filter(Boolean).join(" ");

/** The markets of the tab one is on come first; no order by how unusual anything is. */
const FIRST: Record<string, readonly string[]> = {
  stocks: ["stocks", "bonds"], under10: ["stocks", "bonds"], crypto: ["bitcoin", "ether"], fx: ["dollar", "euro", "yen", "pound"],
  futures: ["gold", "silver", "copper", "oil", "gas", "corn", "wheat", "soybeans"],
};
export function forTab(lines: readonly OneLine[], tab: string): OneLine[] {
  const first = FIRST[tab] ?? [];
  return [...lines.filter((l) => first.includes(l.id)), ...lines.filter((l) => !first.includes(l.id))];
}
/** The markets with nothing unusual, in one line, and what is missing among them. */
export function usualSaid(lines: readonly OneLine[]): string {
  const xs = lines.filter((l) => l.state === "usual");
  if (!xs.length) return "";
  const gaps = xs.filter((l) => l.missing).map((l) => `${up(l.name)}: ${low(l.missing)}`);
  return [`Nothing unusual from any group we measure: ${list(xs.map((l) => l.name))}.`, oldestSaid(Math.max(...xs.map((l) => l.oldest ?? 0))), ...gaps].join(" ");
}
export const noneSaid = (lines: readonly OneLine[]): string => `No reading: ${list([...lines.filter((l) => l.state === "none").map((l) => l.name), ...NO_READING])}.`;
/** A market's own page: both sides of a currency pair, or the market's own symbol. */
export function oneAt(lines: readonly OneLine[], id: string, kind: string): OneLine[] {
  const here = kind === "fx" && /^[A-Z]{6}$/.test(id) ? [id.slice(0, 3), id.slice(3)] : [id];
  return lines.filter((l) => l.at.some((a) => here.includes(a)));
}

export const TITLE = "What is unusual now, market by market";
export const INTRO = "Each group is compared with its own past. This does not say what the price will do next, and it is no reason to buy or sell.";
export const NOT_IN = "Headlines, posts and what central banks said are not in the short text, because our tests could not tell which way they lean.";
