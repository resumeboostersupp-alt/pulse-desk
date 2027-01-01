// sent7 (register 2027-01-01-sent7-what-professionals-say): what the page says about what central banks said, one line a
// currency or market. Pure. A description: it feeds no buy, lean or score, and no price after a piece is read.
import { daySaid } from "../sent4/lines.ts";
import { dayMs, moveBefore, RULE, stepOf, type DayValue, type Step } from "../sent4/rule.ts";
import type { Reading } from "../sent4/lines.ts";
import { currencyOf, onePiece, type Piece } from "./pieces.ts";
import { sent7Judged } from "./judged-results.ts";

export const WINDOW_DAYS = 30, WEEK_DAYS = 7, TITLES_MAX = 8;
export type Subject = {
  id: string; name: string;
  /** The bank behind a currency; a subject without one is counted by what a title names. */
  from?: string;
  /** Whose price gives the move before: a listed fund, or a stored series (turned over where it counts units to the dollar). */
  fund?: string; series?: string; over?: true; priceOf: string;
  /** The subject a title names by the site's matcher; currencies go by the bank instead. */
  named?: string;
  /** Where else on the site it is shown: a currency's code, or the board's own symbols. */
  at: readonly string[];
};
const fx = (pair: string) => `yahoo:${pair}:close-1d`;
// A dollar fund and a stock fund pay money out, and their plain price falls on that day: the dollar is told against the euro, stocks from the close with payouts added back.
export const SUBJECTS: readonly Subject[] = [
  { id: "dollar", from: "the Federal Reserve", name: "the US dollar", series: fx("EURUSD=X"), over: true, priceOf: "Against the euro, the dollar", at: ["USD"] },
  { id: "euro", from: "the euro area's central banks", name: "the euro", series: fx("EURUSD=X"), priceOf: "The euro", at: ["EUR", "6E=F"] },
  { id: "yen", from: "the Bank of Japan", name: "the Japanese yen", series: fx("JPY=X"), over: true, priceOf: "The yen", at: ["JPY", "6J=F"] },
  { id: "pound", from: "the Bank of England", name: "the British pound", series: fx("GBPUSD=X"), priceOf: "The pound", at: ["GBP", "6B=F"] },
  { id: "franc", from: "the Swiss National Bank", name: "the Swiss franc", series: fx("CHF=X"), over: true, priceOf: "The franc", at: ["CHF", "6S=F"] },
  { id: "cad", from: "the Bank of Canada", name: "the Canadian dollar", series: fx("CAD=X"), over: true, priceOf: "The Canadian dollar", at: ["CAD", "6C=F"] },
  { id: "aud", from: "the Reserve Bank of Australia", name: "the Australian dollar", series: fx("AUDUSD=X"), priceOf: "The Australian dollar", at: ["AUD", "6A=F"] },
  { id: "stocks", name: "US stocks", series: fx("SPY"), priceOf: "US stocks", named: "index:ES=F", at: ["ES=F"] },
  { id: "gold", name: "gold", fund: "GLD", priceOf: "Gold", named: "commodity:GC=F", at: ["GC=F"] },
  { id: "silver", name: "silver", fund: "SLV", priceOf: "Silver", named: "commodity:SI=F", at: ["SI=F"] },
  { id: "copper", name: "copper", fund: "CPER", priceOf: "Copper", named: "commodity:HG=F", at: ["HG=F"] },
  { id: "oil", name: "oil", fund: "USO", priceOf: "Oil", named: "commodity:CL=F", at: ["CL=F"] },
  { id: "gas", name: "natural gas", fund: "UNG", priceOf: "Natural gas", named: "commodity:NG=F", at: ["NG=F"] },
  { id: "corn", name: "corn", fund: "CORN", priceOf: "Corn", named: "commodity:ZC=F", at: ["ZC=F"] },
  { id: "wheat", name: "wheat", fund: "WEAT", priceOf: "Wheat", named: "commodity:ZW=F", at: ["ZW=F"] },
  { id: "soybeans", name: "soybeans", fund: "SOYB", priceOf: "Soybeans", named: "commodity:ZS=F", at: ["ZS=F"] },
  { id: "bitcoin", name: "Bitcoin", series: fx("BTC-USD"), priceOf: "Bitcoin", named: "coin:BTC", at: ["BTC-USD"] },
  { id: "ether", name: "Ether", series: fx("ETH-USD"), priceOf: "Ether", named: "coin:ETH", at: ["ETH-USD"] },
];

export type SaidPiece = { title: string; link: string; day: string; who: string };
export type SaidLine = { id: string; name: string; at: readonly string[]; said: string; by: string; before: string; n30: number; n7: number; newest: string; titles: SaidPiece[] };
export type Counted = { lines: SaidLine[]; /** Pieces of banks whose currency has no line. */ elsewhere: number; doubles: number; pieces: number };

const todayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);
const daysOld = (day: string, now: number): number => Math.round((dayMs(todayOf(now)) - dayMs(day)) / 86_400_000);
const pieces = (n: number): string => `${n} ${n === 1 ? "piece" : "pieces"}`;
export function moveSaid(priceOf: string, move: number | null, span: string): string {
  if (move == null) return "We have no price for the four weeks before.";
  const pct = Math.abs(move * 100).toFixed(1);
  return pct === "0.0" ? `${priceOf}: no change in price in ${span}.` : `${priceOf} ${move > 0 ? "rose" : "fell"} ${pct}% in ${span}.`;
}
const upright = (closes: readonly DayValue[], over?: true): readonly DayValue[] => (over ? closes.map(([d, c]) => [d, 1 / c] as const) : closes);

/** `named(title)` gives the subjects a title names; `closes(subject)` the stored closes, oldest first. */
export function saidLines(rows: readonly Piece[], named: (title: string) => readonly string[], closes: (s: Subject) => readonly DayValue[], now: number): Counted {
  const { pieces: all, doubles } = onePiece(rows), inWindow = all.filter((p) => { const o = daysOld(p.day, now); return o >= 0 && o < WINDOW_DAYS; });
  const by = new Map<string, Piece[]>(), add = (id: string, p: Piece) => by.set(id, [...(by.get(id) ?? []), p]);
  let elsewhere = 0;
  for (const p of inWindow) {
    const bank = currencyOf(p.who), names = named(p.title);
    if (bank) add(bank, p); else elsewhere++;
    for (const s of SUBJECTS) if (s.named && names.includes(s.named)) add(s.id, p);
  }
  const lines = SUBJECTS.flatMap((s): SaidLine[] => {
    const xs = (by.get(s.id) ?? []).sort((a, b) => b.day.localeCompare(a.day)), newest = xs[0]?.day;
    if (!newest) return [];
    const n7 = xs.filter((p) => daysOld(p.day, now) < WEEK_DAYS).length, who = new Map<string, number>();
    for (const p of xs) who.set(p.who, (who.get(p.who) ?? 0) + 1);
    const banks = [...who].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), rest = banks.length - 4;
    const last = n7 === xs.length ? "all in the last 7" : n7 ? `${n7} of them in the last 7` : "none of them in the last 7";
    return [{
      id: s.id, name: s.name, at: s.at, n30: xs.length, n7, newest,
      said: `${s.name[0]!.toUpperCase()}${s.name.slice(1)}: ${pieces(xs.length)} from ${s.from ?? "central banks"} in the last 30 days, ${last}.`,
      by: `${banks.slice(0, 4).map(([w, n]) => `${w} (${n})`).join("; ")}${rest > 0 ? `; ${rest} more` : ""}`,
      before: moveSaid(s.priceOf, moveBefore(upright(closes(s), s.over), newest), `the four weeks to ${daySaid(newest)}, the day of the newest piece`),
      titles: xs.slice(0, TITLES_MAX).map(({ title, link, day, who: w }) => ({ title, link, day, who: w })),
    }];
  });
  return { lines, elsewhere, doubles, pieces: inWindow.length };
}

/** The lines that belong on one market's page: both sides of a currency pair, or the market's own symbol. */
export function linesAt(lines: readonly SaidLine[], id: string, kind: string): SaidLine[] {
  const here = kind === "fx" ? (/^[A-Z]{6}$/.test(id) ? [id.slice(0, 3), id.slice(3)] : []) : [id];
  return lines.filter((l) => l.at.some((a) => here.includes(a)));
}

// ------------------------------------------------------------------ managers in the euro area

export type Sector = "industry" | "services";
export type ManagersLine = { id: Sector; said: string; how: string; before: string; age: string; step: Step | null; /** The last day of the month asked about, and the price move alone (sent8). */ date: string | null; moved: string };
const WHO: Record<Sector, string> = { industry: "Factory managers in the euro area", services: "Managers of service companies in the euro area" };
const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
export function managersLine(sector: Sector, r: Reading | null, euro: readonly DayValue[], now: number): ManagersLine {
  const none = (why: string): ManagersLine => ({ id: sector, said: `${WHO[sector]}: no reading, ${why}.`, how: "", before: "", age: "", step: null, date: null, moved: "" });
  if (!r) return none("because nothing is stored yet");
  const month = MONTH.format(new Date(dayMs(r.date))), ended = daysOld(r.date, now);
  if (ended + Number(r.date.slice(8)) - 1 > RULE.survey.maxAgeDays) return none(`because the last one is from ${month}, which is too old`);
  if (r.place == null) return none("because we do not hold enough past to say what is usual");
  const moved = moveSaid("The euro", moveBefore(euro, r.date), `the four weeks to the end of ${month}`);
  const step = stepOf(r.place), n = Math.min(99, Math.max(1, Math.round(r.place * 100))), low = n < 50;
  return {
    id: sector, step, date: r.date, moved,
    said: step === "usual" ? `${WHO[sector]} are about as hopeful as usual.` : `${WHO[sector]} are ${step} hopeful than usual.`,
    how: `Their answers on how business is going, put together, were ${low ? "less" : "more"} hopeful than in ${low ? 100 - n : n}% of the months of the past ten years. We call only the top and the bottom tenth unusual.`,
    before: `${moved} Answers can partly follow prices that have already moved; we have not yet counted how much.`,
    age: ended < 1 ? `Asked in ${month}` : `Asked in ${month}, which ended ${ended === 1 ? "1 day" : `${ended} days`} ago`,
  };
}

// ------------------------------------------------------------------ the words around the lines

export const TITLE = "What central banks said, currency by currency";
export const NO_SIGNAL = "This is not a reason to buy or sell. We have not tested whether prices move in any set way after such words.";
const toned = sent7Judged.tone.all.n;
export const NO_TONE = `We do not say whether a piece sounds worried or hopeful. Our word rules gave a tone to only ${toned} of ${sent7Judged.judged} titles we checked, and a title mostly says only what a piece is on. So here are the titles themselves.`;
export const COUNTED = "Each speech or article counts once, on the day it was given. Most speeches come from the collection of the Bank for International Settlements, which lists them between 1 and 21 days late, so the last days are not complete.";
export const CREDIT = "Speeches: Bank for International Settlements, Federal Reserve Board and European Central Bank. Articles: Federal Reserve Bank of New York (Liberty Street Economics), Federal Reserve Board (FEDS Notes), European Central Bank. Titles are theirs, without the speaker's name. For US stocks, the dollar, metals, energy and crops, the price move is that of a fund that follows them.";
export const MANAGERS_CREDIT = "Managers: European Commission, business and consumer surveys, through Eurostat (CC BY 4.0); the place among earlier months is our own sum.";
