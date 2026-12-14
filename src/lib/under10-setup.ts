// Under $10 setup parts, risk flags, screens and the wide list's forward record (u10explode stage B, 2026-12-13; owner
// 2026-12-12: "lets also try to upgrade our stocks under 10 and our explosive tab"). Pure: no server, database or
// bundler imports.
//
// The rules here are register entry 2026-12-13-under10-setup-forward, written before this file (family rules:
// 2026-12-12-u10explode-ground-rules). Each part is shown on its own with its fact; the row's line is a COUNT of parts
// ("3 for, 1 against, 2 not read"), never a blended score. Nothing here is a tested signal until that entry passes:
// every part, the count, the avoid flag and every screen carry "untested" on the page.
//
// What the store holds for the wide list, and what it does not (said on the page, not hidden):
//   - business, runway and share count: the growth card's SEC figures (once the SEC step has read the company);
//   - trend: stored daily closes (closes_daily), about 2,400 stocks with a year of them; no volume history is stored
//     for most stocks, so nothing here says "on volume";
//   - squeeze fuel, a report ahead, insider buying, filings risks: only for the stocks those steps read (the squeeze
//     watch's list, the catalyst index, the Under $10 context store), so many rows read "not read".
import { comparableShares, type WideRow } from "./under10-wide.ts";
import { neweyWestT } from "./explosive-today.ts";
import type { PlainLine } from "./plain/say.ts";
import { trustFor } from "./plain/trust.ts";

export const SETUP_ID = "2026-12-13-under10-setup-forward";
export const SETUP_RULES_ID = "2026-12-12-u10explode-ground-rules";
export const SETUP_VIEW_KEY = "under10-setup-view";
export const SETUP_KIND = "under10-setup-day";
export const SETUP_FIRST_DAY = "2026-12-14";
export const SETUP_SEED = 20261213;
/** A name is in the record's arms with at least this many parts read. */
export const MIN_READ = 3;
/** The squeeze watch's own watch line (squeeze.ts WATCH_MIN). */
export const SQUEEZE_FOR = 2.5;
/** Calendar days after the session inside which a report counts as "ahead" (about 20 sessions). */
export const REPORT_DAYS = 28;

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

// ------------------------------------------------------------------ the stored inputs per stock

/** Trend facts from stored closes (adjusted), worked out on the server. */
export type TrendFacts = {
  /** Stored closes used (up to 252). */
  n: number;
  /** The newest stored close's session and its adjusted value. */
  day: string;
  last: number;
  m50: number | null;
  m200: number | null;
  /** Highest close of the last 252 stored (the newest included). */
  hi252: number;
  /** Highest close of the 60 stored before the newest; null under 61 closes. */
  hi60: number | null;
  /** Sessions in a row, ending with the newest, whose close AS TRADED (not adjusted) was under $1. */
  under1: number;
};

/** Filings risks the Under $10 context store has read for the stock; null when it has not read it. */
export type FilingRisks = {
  concern: string | null;
  listingNotice: string | null;
  offerings365: number | null;
  reverseSplit: string | null;
};

export type SetupInputs = {
  /** null: fewer than 200 closes, or the newest is more than 5 sessions old (see trendRead). */
  trend: TrendFacts | null;
  /** The squeeze watch's setup score; undefined when the watch has not scored the stock. */
  squeeze?: number | null;
  /** A report date and whether it was a stored date ("stored") or the usual filing time ("usual"); null when none is known. */
  report: { date: string; basis: "stored" | "usual"; late: boolean } | null;
  reportRead: boolean;
  insider: { buys: number; sells: number } | null;
  filings: FilingRisks | null;
};

/** The compact form kept in kv "under10-setup-view" for each symbol (short keys keep 2,000 rows small). */
export type SetupCompact = {
  t?: [n: number, day: string, last: number, m50: number | null, m200: number | null, hi252: number, hi60: number | null, under1: number];
  q?: number;
  r?: [date: string, basis: "s" | "u", late: 0 | 1];
  rr?: 1;
  i?: [buys: number, sells: number];
  k?: [concern: string | null, listingNotice: string | null, offerings365: number | null, reverseSplit: string | null];
};

const r4 = (x: number | null) => (x == null ? null : Number(x.toPrecision(5)));

export function compactOf(x: SetupInputs): SetupCompact {
  const c: SetupCompact = {};
  if (x.trend) c.t = [x.trend.n, x.trend.day, r4(x.trend.last)!, r4(x.trend.m50), r4(x.trend.m200), r4(x.trend.hi252)!, r4(x.trend.hi60), x.trend.under1];
  if (fin(x.squeeze)) c.q = Math.round(x.squeeze * 100) / 100;
  if (x.report) c.r = [x.report.date, x.report.basis === "stored" ? "s" : "u", x.report.late ? 1 : 0];
  if (x.reportRead) c.rr = 1;
  if (x.insider) c.i = [x.insider.buys, x.insider.sells];
  if (x.filings) c.k = [x.filings.concern, x.filings.listingNotice, x.filings.offerings365, x.filings.reverseSplit];
  return c;
}

export function inputsOf(c: SetupCompact | null | undefined): SetupInputs {
  const t = c?.t;
  return {
    trend: t ? { n: t[0], day: t[1], last: t[2], m50: t[3], m200: t[4], hi252: t[5], hi60: t[6], under1: t[7] } : null,
    squeeze: fin(c?.q) ? c!.q : undefined,
    report: c?.r ? { date: c.r[0], basis: c.r[1] === "s" ? "stored" : "usual", late: c.r[2] === 1 } : null,
    reportRead: c?.rr === 1,
    insider: c?.i ? { buys: c.i[0], sells: c.i[1] } : null,
    filings: c?.k ? { concern: c.k[0], listingNotice: c.k[1], offerings365: c.k[2], reverseSplit: c.k[3] } : null,
  };
}

/**
 * Trend facts from a stock's stored closes (ascending; `adj` is close x adj_factor, `raw` the close as traded).
 * Null under 200 closes (the register's rule: the part is then "not read").
 */
export function trendFacts(days: readonly string[], adj: readonly number[], raw: readonly number[]): TrendFacts | null {
  const n0 = Math.min(days.length, adj.length, raw.length);
  if (n0 < 200) return null;
  const a = adj.slice(n0 - Math.min(n0, 252), n0);
  const w = raw.slice(n0 - a.length, n0);
  if (!a.every((x) => fin(x) && x > 0)) return null;
  const mean = (k: number) => (a.length >= k ? a.slice(-k).reduce((s, x) => s + x, 0) / k : null);
  const last = a[a.length - 1];
  let under1 = 0;
  for (let i = w.length - 1; i >= 0 && w[i] < 1; i--) under1++;
  return {
    n: a.length, day: days[n0 - 1], last,
    m50: mean(50), m200: mean(200),
    hi252: Math.max(...a),
    hi60: a.length >= 61 ? Math.max(...a.slice(-61, -1)) : null,
    under1,
  };
}

// ------------------------------------------------------------------ the page's stored view

export type SetupView = {
  v: 1;
  /** The wide list's session and the wide view's build time this was built from. */
  day: string;
  wideAt: string;
  builtAt: string;
  rows: Record<string, SetupCompact>;
  /** How many rows each source covered, for the page's "what was read" line. */
  read: { trend: number; squeeze: number; report: number; insider: number; filings: number; members: number };
  tally: SetupTally | null;
};

// ------------------------------------------------------------------ the six parts

export type PartState = "for" | "against" | "neutral" | "unread";
export type PartKey = "business" | "dilution" | "trend" | "squeeze" | "report" | "insider";
export const PART_KEYS: readonly PartKey[] = ["business", "dilution", "trend", "squeeze", "report", "insider"];
export const PART_LABEL: Record<PartKey, string> = {
  business: "Business",
  dilution: "Share count",
  trend: "Price trend",
  squeeze: "Squeeze fuel",
  report: "Report ahead",
  insider: "Insider buying",
};
/** The rule of each part, in one line each (the register's words). */
export const PART_RULE: Record<PartKey, string> = {
  business: "For: revenue up 10% or more on a year ago and cash for 4 quarters or no cash burn. Against: revenue down 10% or more, or cash for under 4 quarters.",
  dilution: "For: shares outstanding up 2% or less in a year. Against: up 20% or more.",
  trend: "For: the last close is above its 50-day and 200-day averages. Against: below both. Needs 200 stored closes.",
  squeeze: "For: the squeeze watch's setup score is 2.5 or more (its own watch line). Never against.",
  report: "For: a report is due within 28 days (a stored date or the usual filing time). Never against.",
  insider: "For: insiders bought shares on the market in the last 91 days. Never against.",
};
/** Coverage and sentiment: the seventh part, left empty until its owner's columns land. */
export const SENTIMENT_SLOT = "Coverage and sentiment: not landed yet, so not counted";

export type Part = { key: PartKey; state: PartState; fact: string };

const pct0 = (x: number) => `${x >= 0 ? "+" : "−"}${Math.round(Math.abs(x) * 100)}%`;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

type RowLike = Pick<WideRow, "st" | "yoy" | "hasRev" | "runway" | "noBurn" | "shares" | "sharesOdd">;

export function businessPart(r: RowLike): Part {
  const key = "business" as const;
  const yoy = fin(r.yoy) ? r.yoy : null;
  const runway = fin(r.runway) ? r.runway : null;
  if (r.st !== "ok" || (yoy == null && runway == null && !r.noBurn)) return { key, state: "unread", fact: r.st === "unread" ? "SEC figures not read yet" : "no usable quarters on file" };
  const cash = r.noBurn ? "no cash burn" : runway != null ? `cash for about ${runway < 1 ? "under 1" : Math.round(runway)} quarter${runway >= 1 && Math.round(runway) === 1 ? "" : "s"}` : "runway not known";
  const rev = yoy != null ? `revenue ${pct0(yoy)} on a year ago` : r.hasRev ? "no year-ago quarter" : "no revenue";
  const fact = `${rev}, ${cash}`;
  const funded = r.noBurn || (runway != null && runway >= 4);
  const short = !r.noBurn && runway != null && runway < 4;
  if (yoy != null && yoy >= 0.1 && funded) return { key, state: "for", fact };
  if ((yoy != null && yoy <= -0.1) || short) return { key, state: "against", fact };
  return { key, state: "neutral", fact };
}

export function dilutionPart(r: RowLike): Part {
  const key = "dilution" as const;
  const g = comparableShares(r.shares);
  if (g == null) return { key, state: "unread", fact: r.sharesOdd ? "share counts not comparable (a split or a change of units)" : "share count not read" };
  const fact = Math.abs(g) < 0.005 ? "shares outstanding unchanged in a year" : `shares outstanding ${pct0(g)} in a year`;
  return { key, state: g <= 0.02 ? "for" : g >= 0.2 ? "against" : "neutral", fact };
}

export function trendPart(t: TrendFacts | null): Part {
  const key = "trend" as const;
  if (!t || t.m50 == null || t.m200 == null) return { key, state: "unread", fact: "fewer than 200 stored closes" };
  const a50 = t.last > t.m50;
  const a200 = t.last > t.m200;
  const off = t.hi252 > 0 ? t.last / t.hi252 - 1 : null;
  const fact = `${a50 ? "above" : "below"} its 50-day and ${a200 ? "above" : "below"} its 200-day average${off != null && off < -0.005 ? `; ${Math.round(-off * 100)}% under its year high` : "; at its year high"}`;
  return { key, state: a50 && a200 ? "for" : !a50 && !a200 ? "against" : "neutral", fact };
}

export function squeezePart(score: number | null | undefined): Part {
  const key = "squeeze" as const;
  if (!fin(score)) return { key, state: "unread", fact: "not on the squeeze watch's list" };
  return { key, state: score >= SQUEEZE_FOR ? "for" : "neutral", fact: `squeeze setup score ${score.toFixed(1)} of 6` };
}

export function reportPart(x: Pick<SetupInputs, "report" | "reportRead">, day: string): Part {
  const key = "report" as const;
  if (!x.reportRead && !x.report) return { key, state: "unread", fact: "no report date or quarter on file" };
  const rep = x.report;
  if (!rep || rep.late) return { key, state: "neutral", fact: rep?.late ? `a report was due ${rep.date} and is not on file` : "no report date known" };
  const inside = rep.date > day && rep.date <= addDays(day, REPORT_DAYS);
  const when = `${rep.basis === "stored" ? "" : "~"}${rep.date}${rep.basis === "stored" ? "" : " (usual filing time)"}`;
  return { key, state: inside ? "for" : "neutral", fact: inside ? `report due ${when}` : `next report ${when}` };
}

export function insiderPart(i: SetupInputs["insider"]): Part {
  const key = "insider" as const;
  if (!i) return { key, state: "unread", fact: "Form 4 filings not read" };
  if (i.buys > 0) return { key, state: "for", fact: `insiders bought on the market ${i.buys} time${i.buys === 1 ? "" : "s"} in 91 days` };
  return { key, state: "neutral", fact: i.sells > 0 ? `insiders sold ${i.sells} time${i.sells === 1 ? "" : "s"}, no market buys in 91 days` : "no insider market trades in 91 days" };
}

// ------------------------------------------------------------------ risk flags and the avoid flag

export type DilutionWord = "buys back" | "rare" | "occasional" | "regular" | "serial";
/** A fixed word for the year's share-count change (display rule; untested as a signal). */
export function dilutionWord(g: number | null | undefined): DilutionWord | null {
  const x = comparableShares(g);
  if (x == null) return null;
  return x <= -0.02 ? "buys back" : x < 0.05 ? "rare" : x < 0.2 ? "occasional" : x < 0.5 ? "regular" : "serial";
}

export type Flag = { key: "dilution" | "runway" | "concern" | "notice" | "offerings" | "reverse" | "under1"; text: string; avoid: boolean };

/** Risk facts as first-class flags. `avoid` marks the four the register's avoid flag is made of. */
export function riskFlags(r: RowLike, x: SetupInputs): Flag[] {
  const out: Flag[] = [];
  const g = comparableShares(r.shares);
  const w = dilutionWord(g);
  if (g != null && (w === "regular" || w === "serial")) out.push({ key: "dilution", text: `${w} diluter: shares ${pct0(g)} in a year`, avoid: g >= 0.5 });
  if (r.st === "ok" && !r.noBurn && fin(r.runway) && r.runway < 4) out.push({ key: "runway", text: `cash for ${r.runway < 1 ? "under 1 quarter" : `about ${r.runway.toFixed(1)} quarters`}`, avoid: r.runway < 2 });
  const f = x.filings;
  if (f?.concern) out.push({ key: "concern", text: `"going concern" doubt in its reports (newest ${f.concern})`, avoid: true });
  if (f?.listingNotice) out.push({ key: "notice", text: `exchange listing notice filed ${f.listingNotice}`, avoid: true });
  if (f && fin(f.offerings365) && f.offerings365 > 0) out.push({ key: "offerings", text: `${f.offerings365} share-offering paper${f.offerings365 === 1 ? "" : "s"} filed in a year`, avoid: false });
  if (f?.reverseSplit) out.push({ key: "reverse", text: `reverse split ${f.reverseSplit}`, avoid: false });
  if (x.trend && x.trend.under1 > 0) out.push({ key: "under1", text: `closed under $1 for ${x.trend.under1} session${x.trend.under1 === 1 ? "" : "s"} in a row`, avoid: false });
  return out;
}

/**
 * The register's avoid flag: true when any of its four facts holds; false when none holds and at least the share
 * count or the business part was read; null when neither was read (the row cannot be judged).
 */
export function avoidOf(r: RowLike, x: SetupInputs, flags: readonly Flag[]): boolean | null {
  if (flags.some((f) => f.avoid)) return true;
  const read = comparableShares(r.shares) != null || businessPart(r).state !== "unread";
  return read ? false : null;
}

// ------------------------------------------------------------------ one row's setup

export type Setup = { parts: Part[]; nFor: number; nAgainst: number; nRead: number; net: number; flags: Flag[]; avoid: boolean | null };

export function setupOf(r: RowLike, x: SetupInputs, day: string): Setup {
  const parts = [businessPart(r), dilutionPart(r), trendPart(x.trend), squeezePart(x.squeeze), reportPart(x, day), insiderPart(x.insider)];
  const nFor = parts.filter((p) => p.state === "for").length;
  const nAgainst = parts.filter((p) => p.state === "against").length;
  const nRead = parts.filter((p) => p.state !== "unread").length;
  const flags = riskFlags(r, x);
  return { parts, nFor, nAgainst, nRead, net: nFor - nAgainst, flags, avoid: avoidOf(r, x, flags) };
}

/** "3 for, 1 against, 2 not read" (the row's line; never a blended score). */
export function countLine(s: Pick<Setup, "nFor" | "nAgainst" | "nRead">): string {
  const unread = PART_KEYS.length - s.nRead;
  const neutral = s.nRead - s.nFor - s.nAgainst;
  const bits = [`${s.nFor} for`, `${s.nAgainst} against`];
  if (neutral) bits.push(`${neutral} neutral`);
  if (unread) bits.push(`${unread} not read`);
  return bits.join(", ");
}

/** The drawer's three strongest facts and three biggest risks, in a fixed order (parts first, then flags). */
export function summaryOf(s: Setup): { strong: string[]; risks: string[] } {
  const strong = s.parts.filter((p) => p.state === "for").map((p) => `${PART_LABEL[p.key]}: ${p.fact}`).slice(0, 3);
  const flagged = new Set(s.flags.map((f) => f.key as string));
  const risks = [
    ...s.flags.filter((f) => f.avoid).map((f) => f.text),
    ...s.parts.filter((p) => p.state === "against" && !flagged.has(p.key === "business" ? "runway" : p.key)).map((p) => `${PART_LABEL[p.key]}: ${p.fact}`),
    ...s.flags.filter((f) => !f.avoid).map((f) => f.text),
  ];
  return { strong, risks: [...new Set(risks)].slice(0, 3) };
}

// ------------------------------------------------------------------ screens (filters, not tested lists)

export type ScreenKey = "funded" | "squeeze" | "report" | "breakout" | "beaten" | "avoid";
export type ScreenRow = { row: RowLike & Pick<WideRow, "above">; setup: Setup; inputs: SetupInputs };
/** Each screen: its label, its rule in words, and a test that answers true, false, or null (cannot judge). */
export const SCREENS: ReadonlyArray<{ key: ScreenKey; label: string; rule: string; test: (x: ScreenRow) => boolean | null }> = [
  {
    key: "funded", label: "Growing and funded", rule: "Revenue up 10% or more on a year ago, cash for 4 quarters or more (or no cash burn), shares up 2% or less in a year.",
    test: ({ row: r }) => {
      const g = comparableShares(r.shares);
      if (r.st !== "ok" || !fin(r.yoy) || g == null || (!r.noBurn && !fin(r.runway))) return null;
      return r.yoy >= 0.1 && (r.noBurn || (r.runway as number) >= 4) && g <= 0.02;
    },
  },
  {
    key: "squeeze", label: "Squeeze candidates", rule: "The squeeze watch scored it 2.5 or more of 6 (its own watch line).",
    test: ({ inputs }) => (fin(inputs.squeeze) ? inputs.squeeze >= SQUEEZE_FOR : null),
  },
  {
    key: "report", label: "Report inside 20 sessions", rule: "A report is due within 28 days: a stored date, or the usual filing time after the last quarter.",
    test: ({ setup }) => { const p = setup.parts.find((q) => q.key === "report")!; return p.state === "unread" ? null : p.state === "for"; },
  },
  {
    key: "breakout", label: "Breaking out", rule: "The last close is the highest of the last 61 stored closes and above its 50-day average. Volume history is not stored for most stocks, so this screen cannot say \"on volume\".",
    test: ({ inputs: { trend: t } }) => (!t || t.hi60 == null || t.m50 == null ? null : t.last > t.hi60 && t.last > t.m50),
  },
  {
    key: "beaten", label: "Beaten down, insiders buying", rule: "40% or more under its year high, and insiders bought on the market in the last 91 days.",
    test: ({ inputs }) => (!inputs.trend || !inputs.insider ? null : inputs.trend.last <= 0.6 * inputs.trend.hi252 && inputs.insider.buys > 0),
  },
  {
    key: "avoid", label: "Avoid: heavy diluters, going concern", rule: "Shares up 50% or more in a year, going-concern doubt, cash for under 2 quarters, or a listing notice on file.",
    test: ({ setup }) => setup.avoid,
  },
];

export type ScreenCount = { key: ScreenKey; match: number; unjudged: number };
export function screenCounts(rows: readonly ScreenRow[]): ScreenCount[] {
  return SCREENS.map((s) => {
    let match = 0;
    let unjudged = 0;
    for (const r of rows) {
      const v = s.test(r);
      if (v === true) match++;
      else if (v == null) unjudged++;
    }
    return { key: s.key, match, unjudged };
  });
}

// ------------------------------------------------------------------ the forward record (2026-12-13-under10-setup-forward)

/** One stored name: symbol, formation close (as traded), part states (f/a/n/u in PART_KEYS order), net, avoid (1/0/null). */
export type SetupRecRow = [s: string, close: number, states: string, net: number, avoid: 0 | 1 | null];
export type SetupRec = { day: string; v: 1; members: number; rows: SetupRecRow[] };

const CODE: Record<PartState, string> = { for: "f", against: "a", neutral: "n", unread: "u" };

/** FNV-1a over "seed|day|symbol": the record's fixed tie-break and the placebo's order. */
export function setupHash(day: string, s: string, seed: number = SETUP_SEED): number {
  let h = 0x811c9dc5;
  const t = `${seed}|${day}|${s}`;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function setupRecord(day: string, rows: ReadonlyArray<{ s: string; close: number; above: boolean; setup: Setup }>): SetupRec {
  const out: SetupRecRow[] = [];
  for (const r of rows) {
    if (r.above || !fin(r.close) || !(r.close > 0) || !(r.close < 10)) continue;
    out.push([r.s, r.close, r.setup.parts.map((p) => CODE[p.state]).join(""), r.setup.net, r.setup.avoid == null ? null : r.setup.avoid ? 1 : 0]);
  }
  out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { day, v: 1, members: rows.length, rows: out };
}

const readOf = (states: string) => [...states].filter((c) => c !== "u").length;

/** Arm A's groups: eligible names (3+ parts read) by net, ties by hash; the top ceil(20%) and the rest; and the placebo fifth. */
export function armGroups(rec: SetupRec): { top: string[]; rest: string[]; random: string[]; randomRest: string[] } {
  const el = rec.rows.filter((r) => readOf(r[2]) >= MIN_READ);
  const byNet = el.slice().sort((a, b) => b[3] - a[3] || setupHash(rec.day, a[0]) - setupHash(rec.day, b[0]) || (a[0] < b[0] ? -1 : 1));
  const k = Math.ceil(el.length * 0.2);
  const byHash = el.slice().sort((a, b) => setupHash(rec.day, a[0]) - setupHash(rec.day, b[0]) || (a[0] < b[0] ? -1 : 1));
  return { top: byNet.slice(0, k).map((r) => r[0]), rest: byNet.slice(k).map((r) => r[0]), random: byHash.slice(0, k).map((r) => r[0]), randomRest: byHash.slice(k).map((r) => r[0]) };
}

/** Arm B's groups: eligible names with the share-count or business part read; avoid-flagged and the others. */
export function avoidGroups(rec: SetupRec): { avoid: string[]; other: string[] } {
  const el = rec.rows.filter((r) => readOf(r[2]) >= MIN_READ && (r[2][0] !== "u" || r[2][1] !== "u") && r[4] != null);
  return { avoid: el.filter((r) => r[4] === 1).map((r) => r[0]), other: el.filter((r) => r[4] === 0).map((r) => r[0]) };
}

/**
 * Whether horizon `h` of a record is due (dataaudit10 F5). The nightly scan counts as done at 80% of the universe and
 * its close store is time-boxed, so the rest of a session's closes arrive a night later: grading the moment ANY stock has
 * session h would grade every name still missing it, once and for good, on an earlier close as "stopped". So a horizon is
 * due only once the store reaches SETTLE_SESSIONS sessions past it.
 */
export const SETTLE_SESSIONS = 2;
export function setupDue(h: number, sessions: readonly string[], newest: string, settle = SETTLE_SESSIONS): boolean {
  const at = sessions[h - 1 + settle];
  return at != null && at <= newest;
}

export const costOf = (close: number) => (close < 2 ? 0.01 : 0.005);

/** One name's labels from its stored closes after formation (ascending sessions; `sessions` = the NYSE sessions after the formation day). */
export type NameLabel = { r20: number | null; r60: number | null; fell25: 0 | 1 | null; stopped20: boolean; stopped60: boolean };
export function labelOf(formation: number | null, closes: ReadonlyMap<string, number>, sessions: readonly string[], formClose: number): NameLabel {
  if (!fin(formation) || !(formation > 0)) return { r20: null, r60: null, fell25: null, stopped20: false, stopped60: false };
  const at = (h: number): { r: number | null; stopped: boolean } => {
    if (sessions.length < h) return { r: null, stopped: false };
    const exact = closes.get(sessions[h - 1]);
    if (fin(exact)) return { r: exact / formation - 1 - costOf(formClose), stopped: false };
    for (let i = h - 2; i >= 0; i--) {
      const c = closes.get(sessions[i]);
      if (fin(c)) return { r: c / formation - 1 - costOf(formClose), stopped: true };
    }
    return { r: null, stopped: false };
  };
  const a20 = at(20);
  const a60 = at(60);
  let fell25: 0 | 1 | null = null;
  if (sessions.length >= 20) {
    let seen = false;
    let lo = Infinity;
    for (const d of sessions.slice(0, 20)) {
      const c = closes.get(d);
      if (fin(c)) {
        seen = true;
        lo = Math.min(lo, c);
      }
    }
    fell25 = seen ? (lo <= 0.75 * formation ? 1 : 0) : null;
  }
  return { r20: a20.r, r60: a60.r, fell25, stopped20: a20.stopped, stopped60: a60.stopped };
}

export type GroupStat = { n: number; mean: number | null };
export type SetupGrade = {
  h20?: { gradedAt: string; top: GroupStat; rest: GroupStat; random: GroupStat; randomRest: GroupStat; avoid: GroupStat; other: GroupStat; stopped: number; unlabelled: number };
  h60?: { gradedAt: string; top: GroupStat; rest: GroupStat; stopped: number; unlabelled: number };
};

const statOf = (ids: readonly string[], val: (s: string) => number | null): GroupStat => {
  let n = 0;
  let sum = 0;
  for (const s of ids) {
    const v = val(s);
    if (fin(v)) {
      n++;
      sum += v;
    }
  }
  return { n, mean: n ? sum / n : null };
};

export function gradeH20(rec: SetupRec, labels: ReadonlyMap<string, NameLabel>, at: string): NonNullable<SetupGrade["h20"]> {
  const g = armGroups(rec);
  const b = avoidGroups(rec);
  const r20 = (s: string) => labels.get(s)?.r20 ?? null;
  const f25 = (s: string) => labels.get(s)?.fell25 ?? null;
  const all = new Set([...g.top, ...g.rest]);
  let stopped = 0;
  let unlabelled = 0;
  for (const s of all) {
    const l = labels.get(s);
    if (!l || l.r20 == null) unlabelled++;
    else if (l.stopped20) stopped++;
  }
  return { gradedAt: at, top: statOf(g.top, r20), rest: statOf(g.rest, r20), random: statOf(g.random, r20), randomRest: statOf(g.randomRest, r20), avoid: statOf(b.avoid, f25), other: statOf(b.other, f25), stopped, unlabelled };
}

export function gradeH60(rec: SetupRec, labels: ReadonlyMap<string, NameLabel>, at: string): NonNullable<SetupGrade["h60"]> {
  const g = armGroups(rec);
  const r60 = (s: string) => labels.get(s)?.r60 ?? null;
  let stopped = 0;
  let unlabelled = 0;
  for (const s of [...g.top, ...g.rest]) {
    const l = labels.get(s);
    if (!l || l.r60 == null) unlabelled++;
    else if (l.stopped60) stopped++;
  }
  return { gradedAt: at, top: statOf(g.top, r60), rest: statOf(g.rest, r60), stopped, unlabelled };
}

export type CellTally = { sessions: number; names: number; meanA: number | null; meanB: number | null; d: number | null; t: number | null };
export type SetupTally = { at: string; written: number; firstDay: string | null; lastDay: string | null; eligible: number | null; a20: CellTally; a60: CellTally; b20: CellTally; placebo20: CellTally };

function cell(days: ReadonlyArray<{ a: GroupStat; b: GroupStat } | null>, lag: number, minB = 1): CellTally {
  const ds: number[] = [];
  let names = 0;
  let sa = 0;
  let na = 0;
  let sb = 0;
  let nb = 0;
  for (const x of days) {
    if (!x || x.a.mean == null || x.b.mean == null || x.a.n < minB) continue;
    ds.push(x.a.mean - x.b.mean);
    names += x.a.n;
    sa += x.a.mean * x.a.n;
    na += x.a.n;
    sb += x.b.mean * x.b.n;
    nb += x.b.n;
  }
  return { sessions: ds.length, names, meanA: na ? sa / na : null, meanB: nb ? sb / nb : null, d: ds.length ? ds.reduce((p, q) => p + q, 0) / ds.length : null, t: neweyWestT(ds, lag) };
}

export function setupTally(days: ReadonlyArray<{ rec: SetupRec; grade: SetupGrade | null }>, at: string): SetupTally {
  const last = days[days.length - 1]?.rec ?? null;
  return {
    at, written: days.length, firstDay: days[0]?.rec.day ?? null, lastDay: last?.day ?? null,
    eligible: last ? last.rows.filter((r) => readOf(r[2]) >= MIN_READ).length : null,
    a20: cell(days.map((d) => (d.grade?.h20 ? { a: d.grade.h20.top, b: d.grade.h20.rest } : null)), 19),
    a60: cell(days.map((d) => (d.grade?.h60 ? { a: d.grade.h60.top, b: d.grade.h60.rest } : null)), 59),
    b20: cell(days.map((d) => (d.grade?.h20 ? { a: d.grade.h20.avoid, b: d.grade.h20.other } : null)), 19, 10),
    placebo20: cell(days.map((d) => (d.grade?.h20 ? { a: d.grade.h20.random, b: d.grade.h20.randomRest } : null)), 19),
  };
}

/** The record's one plain line: counts first, no rate before 30 graded sessions. */
export function setupTallyLine(t: SetupTally | null): string {
  if (!t || !t.written) return `Nothing written yet: the record starts with the ${SETUP_FIRST_DAY} session.`;
  const a = t.a20;
  if (a.sessions < 30) return `${t.written} session${t.written === 1 ? "" : "s"} written since ${t.firstDay}; ${a.sessions} graded at 20 sessions. Too few to tell.`;
  const p = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`);
  return `${a.sessions} sessions graded at 20 sessions: the top fifth by count returned ${p(a.meanA)} after costs, the rest ${p(a.meanB)} (t ${a.t == null ? "–" : a.t.toFixed(1)}). Not judged until 60 sessions; the bar is t above 3.`;
}

// ------------------------------------------------------------------ the plain three-part lines (plain-reading kit)

/** The plain record line, in trading days. */
export function plainSetupTally(t: SetupTally | null): string {
  if (!t || !t.written) return `The record starts with the ${SETUP_FIRST_DAY} close.`;
  if (t.a20.sessions < 30) return `${t.written} day${t.written === 1 ? "" : "s"} written so far. Too few to tell.`;
  return `${t.a20.sessions} days graded so far. Not judged until 60.`;
}

/** The drawer's Simple line for one stock. */
export function setupLine(name: string, s: Setup, tally: SetupTally | null, testId: string): PlainLine {
  const unread = PART_KEYS.length - s.nRead;
  const sum = summaryOf(s);
  const best = sum.strong[0] ? ` Strongest: ${sum.strong[0]}.` : "";
  const worst = sum.risks[0] ? ` Biggest risk: ${sum.risks[0]}.` : "";
  return {
    says: `${name}: ${s.nFor} of 6 parts read in its favour and ${s.nAgainst} against${unread ? `; ${unread} not read` : ""}.`,
    means: `It is a count of plain facts, not a score.${best}${worst}${s.avoid ? " It carries an avoid flag." : ""}`,
    scale: null,
    scaleLabel: null,
    trust: trustFor("untested", { what: "", record: plainSetupTally(tally), testId }),
  };
}

/** The line under the table, for Simple. */
export function setupNoteLine(view: Pick<SetupView, "day" | "read" | "tally">, testId: string): PlainLine {
  const n = (x: number) => x.toLocaleString("en-US");
  return {
    says: `Each stock gets six parts: business, share count, price trend, short sellers, report ahead and insider buying.`,
    means: `Each part reads for, against, neutral or not read, by a fixed rule. The parts are counted, never blended. Price trend was read for ${n(view.read.trend)} of ${n(view.read.members)} stocks on ${view.day}.`,
    scale: null,
    scaleLabel: null,
    trust: trustFor("untested", { what: "", record: plainSetupTally(view.tally), testId }),
  };
}
