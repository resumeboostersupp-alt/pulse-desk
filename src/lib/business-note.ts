// What the page says about one company's business, for display only. It reads the same stored figures as the growth
// lists (cheap-growth.ts) but never decides which stocks a list flags: the registered arms are untouched.
//
// Why it exists: the source (Nasdaq's public company pages) is sometimes wrong, and the old one-line summary repeated
// it as fact. Seen on 2026-12-02: a company whose quarters read $0.17 million, $43.8 million, $9.1 million, (one
// missing), $2.2 million, described as "revenue up 1153% on a year ago"; and a company with no sales yet but $64
// million of cash described as "no quarterly figures on file". So this module (1) checks the figures for signs the
// source is unreliable and then gives NO growth figure, saying why; (2) describes a company with no revenue from its
// cash instead of saying there is nothing; (3) says cash use over four quarters, not one, before quoting a runway;
// and (4) states amounts in dollars so a reader can check them against the company's own report.
import { readHeadline } from "./headline-relevance.ts";
import { secView, type SecFacts } from "./outside/sec-facts.ts";
import { GROWTH_RULE, computeFacts, daysBetween, newsLean, type Figures, type Lean, type NewsItem, type QuarterFig } from "./cheap-growth.ts";

export type QuarterFlow = { end: string; cash: number | null; shortTerm: number | null; ocf: number | null; debt?: number | null; grossProfit?: number | null };
/** Stored figures; `flows` (every statement quarter's cash and operating cash flow) is present on reads from 2026-12-02 on. */
export type NoteFigures = Figures & { flows?: QuarterFlow[] };

export type NoteStatus = "ok" | "doubt" | "no-revenue" | "stale" | "none" | "unread" | "problem" | "error";
export type BusinessNote = {
  symbol: string;
  status: NoteStatus;
  /** Sector, industry and size, or null when the company is not in the list. */
  what: string | null;
  revenue: string;
  cash: string | null;
  /** Reasons the figures should not be trusted; when any is present no growth figure is given. */
  cautions: string[];
  headlines: Array<{ title: string; url: string; date: string }>;
  headlineLean: string;
  age: string | null;
  /** When the site last read the company's figures. */
  readAt: string | null;
  /** What the company's own filing with the SEC says about the same quarter; null when it has not been read. */
  check: string | null;
};

/**
 * How closely the SEC's revenue agrees with the shown figure. "Matches" only when the two are within half a percent;
 * otherwise "within N%" with both figures (dataaudit M14: "the revenue figure matches" for $21.7M against $21.0M).
 */
export function agreementWords(secRevenue: number, shown: number): string {
  const gap = Math.abs(secRevenue / shown - 1) * 100;
  if (gap < 0.5) return "the revenue figure matches.";
  // One decimal more than dollars() gives, or the two figures can read the same while 3% apart.
  const fine = (x: number) => (Math.abs(x) >= 1e9 ? `$${(x / 1e9).toFixed(2)} billion` : Math.abs(x) >= 1e6 ? `$${(x / 1e6).toFixed(1)} million` : dollars(x));
  return `the revenue figure agrees within ${gap.toFixed(1)}% (${fine(secRevenue)} filed, ${fine(shown)} shown here).`;
}

export function dollars(x: number): string {
  const a = Math.abs(x);
  const sign = x < 0 ? "−" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(a >= 1e10 ? 0 : 1)} billion`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)} million`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3).toLocaleString("en-US")},000`;
  return `${sign}$${Math.round(a)}`;
}

const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
const consecutive = (a: string, b: string) => {
  const gap = daysBetween(a, b);
  return gap >= 75 && gap <= 105;
};

/** How far out of line one quarter must be with BOTH its neighbours to be doubted. */
export const SPIKE = 4;

/**
 * Signs that the source's revenue figures are wrong, over the five quarters the summary would quote. Empty when
 * none. A steady ramp (each quarter a multiple of the last) is not doubted: only a quarter out of line with the
 * quarters on both sides of it, or a missing quarter.
 */
export function figureDoubts(figs: Figures, day: string): string[] {
  const out: string[] = [];
  const qs = figs.quarters.filter((q) => q.end <= day).slice(-6);
  const recent = qs.filter((q) => daysBetween(q.end, day) <= 365 + 200);
  for (let k = 1; k < recent.length; k++) {
    const gap = daysBetween(recent[k - 1].end, recent[k].end);
    if (gap > 105) {
      out.push(`the source has no figures for a quarter between ${recent[k - 1].end} and ${recent[k].end}`);
      break;
    }
  }
  const rev = (q: QuarterFig | undefined) => (q?.revenue && q.revenue.lo > 0 ? q.revenue.lo : null);
  for (let k = 1; k < qs.length - 1; k++) {
    const a = rev(qs[k - 1]);
    const b = rev(qs[k]);
    const c = rev(qs[k + 1]);
    if (a == null || b == null || c == null) continue;
    if (b > SPIKE * a && b > SPIKE * c) {
      out.push(`the quarter to ${qs[k].end} is shown as ${dollars(b)}, several times the quarters on either side (${dollars(a)} and ${dollars(c)}), which usually means a yearly figure has been filed as a quarter`);
      break;
    }
    if (b * SPIKE < a && b * SPIKE < c) {
      out.push(`the quarter to ${qs[k].end} is shown as ${dollars(b)}, a fraction of the quarters on either side (${dollars(a)} and ${dollars(c)})`);
      break;
    }
  }
  if (figs.problem) out.push(figs.problem);
  return out;
}

function cashLine(figs: NoteFigures, day: string): string | null {
  const flows = (figs.flows ?? (figs.balance ? [figs.balance] : [])).filter((f) => f.end <= day).sort((a, b) => (a.end < b.end ? -1 : 1));
  const last = flows[flows.length - 1];
  if (!last || last.cash == null) return null;
  const cash = last.cash + (last.shortTerm ?? 0);
  const held = `${dollars(cash)} of cash${last.shortTerm ? " and short-term investments" : ""} at ${last.end}`;
  if (last.ocf == null) return `${held}; no cash-flow figure.`;
  // Four consecutive quarters ending at the newest, when the source has them.
  const four = flows.slice(-4);
  const haveYear = four.length === 4 && four.every((f, i) => f.ocf != null && (i === 0 || consecutive(four[i - 1].end, f.end)));
  const year = haveYear ? four.reduce((s, f) => s + (f.ocf as number), 0) : null;
  const q = last.ocf;
  if (q >= 0) return `${held}. The business brought in ${dollars(q)} of cash in that quarter${year != null ? (year >= 0 ? ` and ${dollars(year)} over the last four` : `, but used ${dollars(-year)} over the last four`) : ""}.`;
  if (year != null && year >= 0) return `${held}. The business used ${dollars(-q)} of cash in that quarter but brought in ${dollars(year)} over the last four, so one quarter's use says little about how long the cash lasts.`;
  const runway = cash / -q;
  const lasts = runway < 1 ? "less than one quarter" : runway > 40 ? "more than 40 quarters" : `about ${Math.round(runway)} quarter${Math.round(runway) === 1 ? "" : "s"}`;
  return `${held}. The business used ${dollars(-q)} of cash in that quarter${year != null ? ` and ${dollars(-year)} over the last four` : ""}; at the latest quarter's rate the cash covers ${lasts}.`;
}

function revenueLine(figs: NoteFigures, day: string): { text: string; status: NoteStatus; age: string | null } {
  const f = computeFacts(figs, day);
  if (!f) {
    const n = figs.quarters.filter((q) => q.end <= day).length;
    return { text: `No revenue is shown in any of the ${n} quarter${n === 1 ? "" : "s"} on file. That is usual for a company still developing its product, but the source also leaves the figure blank when it simply does not have it.`, status: "no-revenue", age: figs.balance ? `Figures for the quarter to ${figs.balance.end}, ${daysBetween(figs.balance.end, day)} days old.` : null };
  }
  const age = `Figures for the quarter to ${f.latestEnd}, ${f.ageDays} days old.`;
  if (f.ageDays > GROWTH_RULE.maxFigureAgeDays) return { text: `The newest revenue figure is for the quarter to ${f.latestEnd}, more than ${GROWTH_RULE.maxFigureAgeDays} days ago, so it is too old to describe the business now.`, status: "stale", age };
  const doubts = figureDoubts(figs, day);
  if (doubts.length) return { text: "The source's revenue figures look unreliable, so no growth figure is given.", status: figs.problem ? "problem" : "doubt", age };
  const about = f.exact ? "" : "about ";
  let text = f.revenue <= 0 ? `No revenue in the quarter to ${f.latestEnd}` : `Revenue of ${about}${dollars(f.revenue)} in the quarter to ${f.latestEnd}`;
  if (f.firstRevenue) text += ", the first revenue the company has reported in the last four quarters";
  else if (f.yoy != null && f.yearAgo != null && f.yearAgo > 0) {
    // A rounded ("$3(m)") quarter makes the change a range; f.yoy alone is the low-over-low end, the most generous one
    // when the year-ago figure was rounded down. Say both ends when they differ, as the Under $10 summary does.
    const lo = f.yoyLo, hi = f.yoyHi;
    const ranged = !f.exact && lo != null && hi != null && Number.isFinite(lo) && Number.isFinite(hi) && pct(lo) !== pct(hi);
    const ago = `on a year earlier (${about}${dollars(f.yearAgo)})`;
    if (ranged && lo >= 0.005) text += `, up ${pct(lo)} to ${pct(hi)} ${ago}`;
    else if (ranged && hi <= -0.005) text += `, down ${pct(hi)} to ${pct(lo)} ${ago}`;
    else if (ranged) text += `, between down ${pct(lo)} and up ${pct(hi)} ${ago}`;
    else text += Math.abs(f.yoy) < 0.005 ? ", level with a year earlier" : `, ${f.yoy > 0 ? "up" : "down"} ${about}${pct(f.yoy)} on a year earlier (${dollars(f.yearAgo)})`;
  }
  else if (f.yearAgo === 0) text += ", up from nothing a year earlier";
  else text += "; the source has no year-earlier quarter to compare";
  const rose = f.risesLo != null && f.risesHi != null && f.risesLo !== f.risesHi ? `${f.risesLo} to ${f.risesHi}` : `${f.rises}`;
  if (f.rises != null && f.steps > 0) text += `. It rose in ${rose} of the last ${f.steps} quarter${f.steps === 1 ? "" : "s"}`;
  return { text: `${text}.`, status: "ok", age };
}

const leanWords = (lean: Lean | null): string =>
  !lean ? "Headlines have not been read yet." : lean.count === 0 ? "No headlines naming the company in the last 14 days." : `${lean.count} headline${lean.count === 1 ? "" : "s"} naming the company in the last 14 days; by a crude count of good and bad words they lean ${lean.lean === "positive" ? "positive" : lean.lean === "negative" ? "negative" : "neither way"}.`;

const SUFFIX = /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|sa|nv|ag|holdings?|group|class [a-c]|common stock|ordinary shares|american depositary shares|the)\b\.?/gi;

/**
 * Whether a headline names the company: its ticker as a whole word in capitals, or the first distinctive word of its
 * name. Yahoo's company feed also carries stories that only mention the company in passing, or not at all.
 */
export function namesCompany(title: string, symbol: string, name: string | null): boolean {
  if (new RegExp(`(^|[^A-Za-z])${symbol.replace(/[^A-Z]/g, "")}([^A-Za-z]|$)`).test(title)) return true;
  if (!name) return false;
  const words = name.replace(SUFFIX, " ").replace(/[^A-Za-z0-9&' ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  // A short or very common first word needs the second word too ("B&G Foods", "New Fortress").
  const key = words[0].length >= 5 || words.length === 1 ? words[0] : `${words[0]} ${words[1]}`;
  return new RegExp(`(^|[^A-Za-z0-9])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9]|$)`, "i").test(title);
}

export type NoteInput = {
  symbol: string;
  name?: string | null;
  day: string;
  market: { sec: string; ind: string; cap: number } | null;
  stored: { readAt: string; status: "ok" | "none" | "error"; figures: NoteFigures | null } | null;
  /** The SEC's copy of the company's quarterly revenue, when it has been read. */
  sec?: SecFacts | null;
  news: { readAt: string; items: NewsItem[] } | null;
};

export function businessNote(input: NoteInput): BusinessNote {
  const { symbol, day, market, stored, news } = input;
  const what = market ? [market.sec, market.ind].filter((s) => s && s !== "n/a").join(" · ") + (market.cap > 0 ? `${market.sec || market.ind ? " · " : ""}worth about ${dollars(market.cap * 1e6)}` : "") : null;
  // Only headlines that name the company are counted and shown here. (The registered good-news list keeps its own count.)
  // About the company itself (headline-relevance.ts): a roundup, a comparison or another company's story is left out.
  const about = news ? news.items.filter((i) => (input.name ? readHeadline(i.title, symbol, input.name).relevance === "about" : namesCompany(i.title, symbol, null))) : [];
  const lean = news ? newsLean(about, news.readAt) : null;
  const headlines = [...about].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 2);
  const base = { symbol, what: what || null, headlines, headlineLean: leanWords(lean), readAt: stored?.readAt ?? null };
  const sec = input.sec ? secView(input.sec, day) : null;
  const secUsable = sec != null && sec.ageDays <= GROWTH_RULE.maxFigureAgeDays;
  /** The revenue sentence written from the SEC's figures, for when the usual source has nothing sound to offer. */
  const fromSec = (): string => {
    const v = sec!;
    const cmp = v.yoy != null && v.yearAgo != null ? (Math.abs(v.yoy) < 0.005 ? ", level with a year earlier" : `, ${v.yoy > 0 ? "up" : "down"} ${pct(v.yoy)} on a year earlier (${dollars(v.yearAgo)})`) : "; no year-earlier quarter is on file to compare";
    return `From the company's own filings with the SEC: revenue of ${dollars(v.revenue)} in the quarter to ${v.end}${cmp}.${v.filed ? ` Filed ${v.filed}.` : ""}`;
  };
  const secAge = sec ? `Figures for the quarter to ${sec.end}, ${sec.ageDays} days old.` : null;
  if (!stored) return secUsable ? { ...base, status: "ok", revenue: fromSec(), cash: null, cautions: [], age: secAge, check: null } : { ...base, status: "unread", revenue: "The company's figures have not been read yet. Flagged stocks are read first, a few at each half-hourly pass.", cash: null, cautions: [], age: null, check: null };
  if (!stored.figures) {
    if (secUsable) return { ...base, status: "ok", revenue: fromSec(), cash: null, cautions: [], age: secAge, check: null };
    return stored.status === "error"
      ? { ...base, status: "error", revenue: "The source did not answer for this company; it is tried again within a day.", cash: null, cautions: [], age: null, check: null }
      : { ...base, status: "none", revenue: "The source has no quarterly statements for this company. That is common for a company based abroad that reports twice a year.", cash: null, cautions: [], age: null, check: null };
  }
  const r = revenueLine(stored.figures, day);
  const cautions = r.status === "doubt" || r.status === "problem" ? figureDoubts(stored.figures, day) : [];
  if (stored.status === "error") cautions.push("the last attempt to re-read these figures failed, so they are from an earlier read");
  const cash = cashLine(stored.figures, day);
  // The usual source is doubted, stale or shows no revenue, and the SEC has a recent quarter: the SEC's figures are shown instead.
  if (r.status !== "ok" && secUsable && sec!.revenue > 0) {
    const why = cautions.length ? ` Nasdaq's page was not used: ${cautions.join("; ")}.` : "";
    return { ...base, status: "ok", revenue: fromSec(), cash, cautions: [], age: secAge, check: why.trim() || null };
  }
  let check: string | null = null;
  let status = r.status;
  const f = r.status === "ok" ? computeFacts(stored.figures, day) : null;
  if (f && sec && Math.abs(daysBetween(sec.end, f.latestEnd)) <= 10 && f.revenue > 0 && sec.revenue > 0) {
    // Nasdaq cuts large figures to the million, so a figure is taken to match within 3% or within its cut.
    const agrees = Math.abs(sec.revenue / f.revenue - 1) <= 0.03 || (!f.exact && Math.abs(sec.revenue - f.revenue) <= 1e6);
    if (agrees) check = `Checked against the company's own filing with the SEC${sec.filed ? `, filed ${sec.filed}` : ""}: ${agreementWords(sec.revenue, f.revenue)}`;
    else {
      status = "doubt";
      cautions.push(`the company's own filing with the SEC shows ${dollars(sec.revenue)} for this quarter, not ${dollars(f.revenue)}`);
      return { ...base, status, revenue: fromSec(), cash, cautions, age: r.age, check: "The two sources disagree, so the SEC's figure is shown." };
    }
  } else if (f && input.sec !== undefined) check = input.sec && sec ? `The SEC's newest filed quarter is to ${sec.end}, so this quarter could not be checked against it.` : "No quarterly filing with the SEC was found to check this against.";
  return { ...base, status, revenue: r.text, cash, cautions, age: r.age, check };
}

/** One sentence for a table cell. */
export const noteSentence = (n: BusinessNote): string => [n.revenue, n.cautions.length ? `Why: ${n.cautions.join("; ")}.` : "", n.cash ?? ""].filter(Boolean).join(" ");
